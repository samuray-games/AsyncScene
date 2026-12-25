import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {insertFictionalProfileSession,signedProfileFixtureRequest} from './fixtures/ordinary-progress/ordinary-profile-signing-fixture.mjs';
import {createOrdinaryProfileAdmissionDraft} from '../src/ordinary-progress/ordinary-profile-admission-draft.mjs';
import {readOrdinaryProgressSnapshot} from '../src/ordinary-progress/ordinary-progress-store.mjs';
import {assertValid} from '../../tools/social_wire_schema.mjs';

const origin='https://ordinary-admission.example';
const now=Date.now(),settings={maxClockSkewMs:60000,maxBodyBytes:1024};
function open(){
 const sql=new DatabaseSync(':memory:');
 sql.exec('PRAGMA foreign_keys=ON');
 const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
 for(const name of readdirSync(new URL('../migrations/',import.meta.url)).sort())sql.exec(read('../migrations/'+name));
 sql.exec(read('../production/identity-session-schema.sql'));
 for(const name of ['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql'])sql.exec(read('./fixtures/ordinary-progress/'+name));
 const bind=(s,args=[])=>({s,args,bind(...v){return bind(s,v)},run(){const r=sql.prepare(s).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},first(){return sql.prepare(s).get(...args)??null},all(){return {success:true,results:sql.prepare(s).all(...args)}}});
 const db={prepare(s){return bind(s)},async batch(stmts){sql.exec('BEGIN IMMEDIATE');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.s)?s.all():s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
 return {db,sql};
}
test('existing signed person explicitly enters a separate ordinary draft; read and retries never reset progress',async()=>{
 const {db,sql}=open();
 try{
  const identity=tag=>insertFictionalProfileSession(db,{personId:'fictional_person_'+tag,tag,now,origin});
  const request=(id,n,method,body)=>signedProfileFixtureRequest(id,{n,method,body,now,origin});
  const a=await identity('alpha'),b=await identity('bravo'),pilot=await identity('pilot');
  const metadata=new Map([[a.personId,{personId:a.personId,displayName:'Fictional A',role:'citizen'}],[b.personId,{personId:b.personId,displayName:'Fictional B',role:'citizen'}]]);
  const owner=createOrdinaryProfileAdmissionDraft({db,expectedDestinationOrigin:origin,approvedSettings:settings,now:()=>now,resolveOrdinaryAdmission:id=>metadata.get(id)});
  // Prior raw identity could have legacy progress; never import or mutate it.
  sql.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'citizen',31,5,7,3)").run(a.personId);
  const before=await readOrdinaryProgressSnapshot(db);
  assert.equal((await owner.readOwn(await request(a,1,'GET'))).status,503);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),before);
  assert.equal((await owner.enter(await request(pilot,2))).status,403);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),before);
  assert.equal((await owner.enter(await request(a,3,'POST',JSON.stringify({action:'enter',actorId:b.personId})))).status,400);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),before);
  const first=await owner.enter(await request(a,4));
  assert.equal(first.status,200);const profile=await first.json();assertValid('meResponse',profile);
  assert.equal(profile.actorId,a.personId);
  assert.deepEqual(profile.ordinaryProgress.progress,{points:10,rep:0,wins:0,influence:0,weekly:{gained:0,startAt:0}});
  const initial=await readOrdinaryProgressSnapshot(db);assert.equal(initial.revision,1);
  assert.deepEqual(initial.snapshot.players[0],before.snapshot.players[0]);
  assert.equal(initial.snapshot.players[1].actorId,'ordinary-network-'+a.personId);
  assert.equal((await owner.enter(await request(a,4))).status,403);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),initial);
  // Genuine second explicit signed request is idempotent, not an import/reset.
  const second=await owner.enter(await request(a,5));assert.equal(second.status,200);
  assert.deepEqual(await second.json(),profile);assert.deepEqual(await readOrdinaryProgressSnapshot(db),initial);
  assert.equal((await owner.readOwn(await request(b,6,'GET'))).status,503);
  const other=await owner.enter(await request(b,7));assert.equal(other.status,200);assert.equal((await other.json()).actorId,b.personId);
  assert.equal((await owner.readOwn(await request(a,8,'GET'))).status,200);
  const done=await readOrdinaryProgressSnapshot(db);assert.equal(done.revision,2);assert.equal(done.snapshot.players.length,3);
  assert.equal(done.snapshot.ledger.length,0);
  // A person with an established login but without ordinary admission is still
  // unable to create a profile. Failed storage write rolls back the nonce too.
  metadata.set(pilot.personId,{personId:pilot.personId,displayName:'Fictional P',role:'citizen'});
  const priorNonces=sql.prepare('SELECT COUNT(*) AS n FROM gameplay_identity_consumed_nonces').get().n;
  sql.exec('DELETE FROM ordinary_draft_revision');
  assert.equal((await owner.enter(await request(pilot,9))).status,403);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM gameplay_identity_consumed_nonces').get().n,priorNonces);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_profile_admission WHERE person_id=?').get(pilot.personId).n,0);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_progress WHERE actor_id=?').get('ordinary-network-'+pilot.personId).n,0);
  sql.prepare('INSERT INTO ordinary_draft_revision VALUES (1,?)').run(done.revision);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),done);
  const recovered=await owner.enter(await request(pilot,9));assert.equal(recovered.status,200);
  metadata.delete(pilot.personId);
  assert.equal((await owner.readOwn(await request(pilot,10,'GET'))).status,503);

  console.log('ORDINARY_PROFILE_ADMISSION_DRAFT_PASS');
 }finally{sql.close()}
});
