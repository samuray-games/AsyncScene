import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {insertFictionalProfileSession,signedProfileFixtureRequest} from './fixtures/ordinary-progress/ordinary-profile-signing-fixture.mjs';
import vm from 'node:vm';
import {createOrdinaryChallengeDraft} from '../src/ordinary-progress/ordinary-challenge-draft.mjs';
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
 for(const name of ['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql'])sql.exec(read('./fixtures/ordinary-progress/'+name));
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

test('established fictional ordinary profiles use one real signed beginner challenge; no pilot or duplicate fight',async()=>{
 const {db,sql}=open();
 try{
  await import('../../docs/conflict/tactical-resolver.js');
  await import('../../docs/conflict/tactical-lifecycle.js');
  const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
  const box={Game:{}};box.window=box;
  vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  assert.equal(box.Game.OrdinaryTerritory.defaultZone('y'),'pond');
  const identity=tag=>insertFictionalProfileSession(db,{personId:'fictional_challenge_'+tag,tag:'challenge_'+tag,now,origin});
  const a=await identity('alpha'),b=await identity('bravo'),c=await identity('charlie'),pilot=await identity('pilot');
  const metadata=new Map([a,b,c].map((id,i)=>[id.personId,{personId:id.personId,displayName:'Fictional '+i,role:'citizen'}]));
  const ownerArgs={db,expectedDestinationOrigin:origin,approvedSettings:settings,now:()=>now,resolveOrdinaryAdmission:id=>metadata.get(id)};
  const profileOwner=createOrdinaryProfileAdmissionDraft(ownerArgs);
  const available=new Set([a.personId+':'+b.personId,b.personId+':'+a.personId,a.personId+':'+c.personId]);
  const challenge=createOrdinaryChallengeDraft({...ownerArgs,
    isOrdinaryPairAvailable:(x,y)=>available.has(x+':'+y),
    checkPair:box.Game.OrdinaryTerritory.checkPair,
    buildGenesis({participants,createdAt}){const r=lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+60000});return r.ok?r.state:null;}
  });
  // Promise explicitly awaited so the same native verifier receives Request.
  for(const [id,n] of [[a,1],[b,2],[c,3]])assert.equal((await profileOwner.enter(await signedProfileFixtureRequest(id,{n,now,origin}))).status,200);
  const send=async(id,opponent,n,operation)=>challenge(await signedProfileFixtureRequest(id,{n,origin,now,path:'/v1/battles',body:JSON.stringify({opponentActorId:opponent.personId,clientOperationId:operation})}));
  const count=()=>sql.prepare('SELECT COUNT(*) AS n FROM gameplay_battles').get().n;
  assert.equal((await send(a,pilot,4,'invalid-pilot')).status,404);assert.equal(count(),0);
  assert.equal((await send(pilot,b,5,'invalid-pilot')).status,404);assert.equal(count(),0);
  // An existing profile outside this fixture game owner's available pair is not a challengeable opponent.
  assert.equal((await send(c,b,6,'unavailable')).status,404);assert.equal(count(),0);
  sql.prepare("UPDATE ordinary_draft_profile_admission SET territory_id='yard' WHERE person_id=?").run(b.personId);
  assert.equal((await send(a,b,7,'away')).status,404);assert.equal(count(),0);
  sql.prepare("UPDATE ordinary_draft_profile_admission SET territory_id='pond' WHERE person_id=?").run(b.personId);
  sql.prepare('UPDATE ordinary_draft_progress SET influence=6 WHERE actor_id=?').run('ordinary-network-'+b.personId);
  assert.equal((await send(a,b,13,'orange')).status,404);assert.equal(count(),0);
  assert.equal(sql.prepare('SELECT territory_id FROM ordinary_draft_profile_admission WHERE person_id=?').get(b.personId).territory_id,'pond');
  sql.prepare('UPDATE ordinary_draft_progress SET influence=0 WHERE actor_id=?').run('ordinary-network-'+b.personId);
  const before=await readOrdinaryProgressSnapshot(db);
  const created=await send(a,b,8,'challenge-1');assert.equal(created.status,201,await created.clone().text());
  const receipt=await created.json();assert.equal(receipt.replayed,false);assertValid('createBattleResponse',receipt);
  assert.equal(count(),1);
  const battle=sql.prepare('SELECT phase,state_json FROM gameplay_battles WHERE battle_id=?').get(receipt.battleId);
  const native=JSON.parse(battle.state_json);assert.equal(battle.phase,'created');
  assert.equal(native.participants.A.id,a.personId);assert.equal(native.participants.B.id,b.personId);
  assert.ok(sql.prepare('SELECT 1 FROM ordinary_draft_battle_scope WHERE battle_id=?').get(receipt.battleId));
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM gameplay_battle_persons WHERE battle_id=?').get(receipt.battleId).n,2);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),before);
  const repeated=await send(a,b,9,'challenge-1');assert.equal(repeated.status,200);
  assert.deepEqual(await repeated.json(),{battleId:receipt.battleId,replayed:true});assert.equal(count(),1);
  assert.equal((await send(a,c,10,'challenge-1')).status,409);assert.equal(count(),1);
  assert.equal((await send(b,a,11,'busy-peer')).status,409);assert.equal(count(),1);
  assert.equal((await send(a,c,12,'busy-self')).status,409);assert.equal(count(),1);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),before);
  console.log('ORDINARY_SIGNED_CHALLENGE_DRAFT_PASS');
 }finally{sql.close()}
});

test('ordinary equal-rank pairs use existing territories and preserve their original game conditions',async()=>{
 const {createOrdinarySignedStartupDraft}=await import('../src/ordinary-progress/ordinary-signed-startup-draft.mjs');
 await import('../../docs/conflict/tactical-resolver.js');
 await import('../../docs/conflict/tactical-lifecycle.js');
 const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
 const box={Game:{}};box.window=box;
 vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
 const cases=[['pond',0,'y'],['yard',5,'y'],['yard',6,'o'],['district',14,'o'],['district',15,'r'],['center',25,'r']];
 for(const [zone,influence,color] of cases){
  const {db,sql}=open();
  try{
   const fixture=tag=>insertFictionalProfileSession(db,{personId:'fictional_equal_'+tag,tag:'equal_'+tag,now,origin});
   const a=await fixture('a'),b=await fixture('b');
   const metadata=new Map([a,b].map((x,i)=>[x.personId,{personId:x.personId,role:'citizen',displayName:'Fictional '+i}]));
   const args={db,expectedDestinationOrigin:origin,approvedSettings:settings,now:()=>now,resolveOrdinaryAdmission:id=>metadata.get(id),isOrdinaryPairAvailable:(x,y)=>x!==y&&metadata.has(x)&&metadata.has(y),checkPair:box.Game.OrdinaryTerritory.checkPair};
   const admission=createOrdinaryProfileAdmissionDraft(args),startup=createOrdinarySignedStartupDraft(args);
   for(const [id,n] of [[a,1],[b,2]]){
    assert.equal((await admission.enter(await signedProfileFixtureRequest(id,{n,now,origin}))).status,200);
    // Progress is supplied by the fictional test owner. Territory is
    // selected by the normal signed ordinary profile operation.
    sql.prepare('UPDATE ordinary_draft_progress SET influence=? WHERE actor_id=?').run(influence,'ordinary-network-'+id.personId);
    const moved=await admission.enter(await signedProfileFixtureRequest(id,{n:n+10,now,origin,body:JSON.stringify({action:'move-territory',territoryId:zone})}));
    assert.equal(moved.status,200,await moved.clone().text());
    const movedView=await moved.json();assert.equal(movedView.ordinaryTerritoryId,zone);assert.equal(movedView.ordinaryProgress.progress.points,10);
    assertValid('meResponse',movedView);
   }
   const list=await startup.read({scope:'challengeable',identity:{actorId:a.personId}});
   assert.deepEqual(list.players.map(x=>x.actorId),[b.personId]);
   const challenge=createOrdinaryChallengeDraft({...args,buildGenesis({participants,createdAt}){return lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+60000}).state;}});
   const response=await challenge(await signedProfileFixtureRequest(a,{n:3,now,origin,path:'/v1/battles',body:JSON.stringify({opponentActorId:b.personId,clientOperationId:'same-tier'})}));
   assert.equal(response.status,201,await response.clone().text());
   const {battleId}=await response.json();
   const stored=sql.prepare('SELECT b.state_json,s.territory_id FROM gameplay_battles b JOIN ordinary_draft_battle_scope s ON s.battle_id=b.battle_id WHERE b.battle_id=?').get(battleId);
   assert.equal(stored.territory_id,zone);
   const state=JSON.parse(stored.state_json);
   assert.equal(state.participants.A.ordinaryColor,color);assert.equal(state.participants.B.ordinaryColor,color);
   const select={attackColor:color,defenseColor:color,attackType:'N',defenseType:'C',role:'citizen'};
   const first=lc.execute(state,{type:'commit',commandId:'a',actorId:a.personId,participantId:a.personId,selection:select,expectedVersion:state.version},now+1);
   assert.equal(first.ok,true,JSON.stringify(first));
   const second=lc.execute(first.state,{type:'commit',commandId:'b',actorId:b.personId,participantId:b.personId,selection:select,expectedVersion:first.state.version},now+2);
   assert.equal(second.ok,true,JSON.stringify(second));
   assert.equal(second.state.phase,'committed');

   assert.deepEqual((await startup.read({scope:'challengeable',identity:{actorId:a.personId}})).players,[]);
   const blocked=await admission.enter(await signedProfileFixtureRequest(a,{n:22,now,origin,body:JSON.stringify({action:'move-territory',territoryId:zone==='pond'?'yard':'pond'})}));
   assert.equal(blocked.status,403);
   const existing=await admission.readOwn(await signedProfileFixtureRequest(a,{n:23,now,origin,method:'GET',path:'/v1/me'}));
   assert.equal((await existing.json()).ordinaryTerritoryId,zone);

  }finally{sql.close();}
 }
 console.log('ORDINARY_EQUAL_TERRITORY_CREATES_6_PASS');
});

async function openNpcEntryFixture(ready=false,vote=false,persistForReopen=false){
 if(process.env.ORDINARY_PLAYER_NPC_ENTRY_D1!=='1'){
  const {db,sql}=open();
  if(ready)for(const f of ['../production/owner-battle-pair-schema.sql','../production/chat-battle-create-effect.sql','../production/chat-battle-commit-effect.sql','./fixtures/ordinary-progress/ordinary-signed-move-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-ready-draft.sql'])sql.exec(readFileSync(new URL(f,import.meta.url),'utf8'));
  if(vote)for(const f of ['ordinary-named-judge-fixture.sql','ordinary-authored-draw-recognition-draft.sql','ordinary-player-npc-vote-draft.sql'])sql.exec(readFileSync(new URL('./fixtures/ordinary-progress/'+f,import.meta.url),'utf8'));
  return {db,dispose:()=>sql.close()};
 }
 const {getPlatformProxy}=await import('wrangler');
 const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {execFileSync}=await import('node:child_process');
 const dir=mkdtempSync(join(tmpdir(),'ordinary-player-npc-entry-')),cfg=join(dir,'wrangler.json');
 writeFileSync(join(dir,'fixture.mjs'),'export default {fetch(){return new Response("fixture")}};');
 writeFileSync(cfg,JSON.stringify({name:'ordinary-player-npc-entry-local',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-npc-entry',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
 let proxy;
 try{
  const openProxy=()=>getPlatformProxy({configPath:cfg,persist:persistForReopen?{path:join(dir,'d1')}:false,remoteBindings:false});
  proxy=await openProxy();const db=persistForReopen?{prepare(sql){return proxy.env.DB.prepare(sql)},batch(stmts){return proxy.env.DB.batch(stmts)}}:proxy.env.DB;
  const files=[...readdirSync(new URL('../migrations/',import.meta.url)).sort().map(f=>new URL('../migrations/'+f,import.meta.url)),
   new URL('../production/identity-session-schema.sql',import.meta.url),
   ...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql'].map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url)),
   ...(ready?['../production/owner-battle-pair-schema.sql','../production/chat-battle-create-effect.sql','../production/chat-battle-commit-effect.sql','./fixtures/ordinary-progress/ordinary-signed-move-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-ready-draft.sql'].map(f=>new URL(f,import.meta.url)):[]),
   ...(vote?['ordinary-named-judge-fixture.sql','ordinary-authored-draw-recognition-draft.sql','ordinary-player-npc-vote-draft.sql'].map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url)):[])];
  for(const file of files){
   const script=readFileSync(file,'utf8');
   const statements=JSON.parse(execFileSync('python3',['-c',`import sys,sqlite3,json
buffer='';out=[]
for char in sys.stdin.read():
 buffer+=char
 if char==';' and sqlite3.complete_statement(buffer):
  out.append(buffer);buffer=''
if buffer.strip() and not all(x.strip().startswith('--') or not x.strip() for x in buffer.splitlines()):raise ValueError("incomplete SQL")
print(json.dumps(out))`],{input:script,encoding:'utf8'}));
   for(const st of statements){const effective=st.replace(/^\s*(?:--[^\n]*\n\s*)*/,'').trim();if(/^PRAGMA foreign_keys\s*=\s*ON\s*;$/i.test(effective))continue;await db.prepare(st).run();}
  }
  return {db,async reopen(){assert.equal(persistForReopen,true);await proxy.dispose();proxy=await openProxy();},async dispose(){await proxy.dispose();rmSync(dir,{recursive:true,force:true});}};
 }catch(error){if(proxy)await proxy.dispose();rmSync(dir,{recursive:true,force:true});throw error;}
}

test('isolated signed ordinary player can create and read one typed equal-rank NPC encounter without an NPC person',async()=>{
 const {db,dispose}=await openNpcEntryFixture();
 try{
  const {createOrdinarySignedStartupDraft}=await import('../src/ordinary-progress/ordinary-signed-startup-draft.mjs');
  const {ordinarySignedBattleLoader}=await import('../src/ordinary-progress/ordinary-signed-move-draft.mjs');
  const {prepareSignedChatBattleReadForWorker,prepareNativeChatCatalogForWorker}=await import('../src/worker.js');
  const {playerLine}=await import('../production/first-battle-existing-lines.mjs');
  await import('../../docs/conflict/tactical-resolver.js');await import('../../docs/conflict/tactical-lifecycle.js');
  const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
  const box={Game:{}};box.window=box;vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  const a=await insertFictionalProfileSession(db,{personId:'fictional_player_npc_a',tag:'player_npc_a',now,origin});
  const b=await insertFictionalProfileSession(db,{personId:'fictional_player_npc_b',tag:'player_npc_b',now,origin});
  const map=new Map([[a.personId,{personId:a.personId,role:'citizen',displayName:'Fictional A'}],[b.personId,{personId:b.personId,role:'citizen',displayName:'Fictional B'}]]);
  const args={db,expectedDestinationOrigin:origin,approvedSettings:settings,now:()=>now,resolveOrdinaryAdmission:id=>map.get(id),
   isOrdinaryPairAvailable:()=>false,checkPair:box.Game.OrdinaryTerritory.checkPair};
  const roster=[{id:'npc_weak',role:'crowd',npc:true},{id:'npc_hot',role:'crowd',npc:true},{id:'npc_villain',role:'crowd',npc:true}];
  for(const [id,influence] of [['npc_weak',1],['npc_hot',7],['npc_villain',1]])await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,?)").bind(id,influence).run();
  const startup=createOrdinarySignedStartupDraft({...args,ordinaryNpcRoster:roster});
  const owner=createOrdinaryProfileAdmissionDraft({...args,readOrdinaryStartup:startup.read});
  const makeChallenge=ordinaryNpcRoster=>createOrdinaryChallengeDraft({...args,ordinaryNpcRoster,
   ensureCatalog:prepareNativeChatCatalogForWorker({DB:db},playerLine,{allowTypedOrdinaryNpc:!!ordinaryNpcRoster}),
   buildGenesis({participants,createdAt}){const r=lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+60000});return r.ok?r.state:null;}});
  const challenge=makeChallenge(roster),disabled=makeChallenge(null);
  const req=(person,n,method,path,body)=>signedProfileFixtureRequest(person,{n,now,origin,method,path,body});
  for(const [person,n] of [[a,51],[b,52]])assert.equal((await owner.enter(await req(person,n,'POST','/v1/ordinary-profile','{"action":"enter"}'))).status,200);
  const readStartup=async(person,n,path)=>(await owner.readOwn(await req(person,n,'GET',path))).json();
  const available=await readStartup(a,53,'/v1/players?scope=challengeable');
  assert.deepEqual(available.players,[{actorId:'npc_weak',displayName:'Слабак'}]);assertValid('playersResponse',available);
  const send=async(handler,person,n,opponentActorId,clientOperationId)=>handler(await req(person,n,'POST','/v1/battles',JSON.stringify({opponentActorId,clientOperationId})));
  const count=async()=> (await db.prepare('SELECT COUNT(*) n FROM gameplay_battles').first()).n;
  assert.equal((await send(disabled,a,54,'npc_weak','disabled-npc')).status,404);
  assert.equal((await send(challenge,a,55,'npc_hot','rank-protected')).status,404);
  assert.equal((await send(challenge,a,56,'npc_villain','special-disabled')).status,404);
  assert.equal(await count(),0);
  const initial=await readOrdinaryProgressSnapshot(db);
  const made=await send(challenge,a,57,'npc_weak','typed-npc-1');assert.equal(made.status,201,await made.clone().text());
  const receipt=await made.json();assertValid('createBattleResponse',receipt);
  const native=JSON.parse((await db.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').bind(receipt.battleId).first()).state_json);
  assert.deepEqual(native.participants,{A:{id:a.personId,role:'citizen',ordinaryColor:'y'},B:{id:'npc_weak',role:'crowd'}});
  assert.deepEqual((await db.prepare('SELECT side,person_id FROM gameplay_battle_persons WHERE battle_id=?').bind(receipt.battleId).all()).results.map(x=>({...x})),[{side:'A',person_id:a.personId}]);
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM gameplay_persons WHERE person_id='npc_weak'").first()).n,0);
  const seen=await readStartup(a,58,'/v1/battles?scope=mine');assert.equal(seen.battles[0].opponentName,'Слабак');assert.equal(seen.awaitingMyAction,1);
  const other=await readStartup(b,59,'/v1/battles?scope=mine');assert.deepEqual(other.battles,[]);
  const read=prepareSignedChatBattleReadForWorker({DB:db,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'1024'},()=>now,ordinarySignedBattleLoader(args.resolveOrdinaryAdmission,roster));
  const path='/v1/battles/'+receipt.battleId;
  const view=await read(await req(a,60,'GET',path),receipt.battleId);
  assert.equal(view.participantNames.opponent,'Слабак');assert.equal(view.selfSide,'A');assert.ok(view.readyTextOffers.offers.length);
  assert.equal(await read(await req(b,61,'GET',path),receipt.battleId),null);
  const defaultRead=prepareSignedChatBattleReadForWorker({DB:db,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'1024'},()=>now,ordinarySignedBattleLoader(args.resolveOrdinaryAdmission));
  assert.equal(await defaultRead(await req(a,64,'GET',path),receipt.battleId),null);
  const replay=await send(challenge,a,62,'npc_weak','typed-npc-1');assert.equal(replay.status,200);assert.deepEqual(await replay.json(),{battleId:receipt.battleId,replayed:true});
  assert.equal((await send(challenge,b,63,'npc_weak','npc-busy')).status,409);
  assert.equal(await count(),1);assert.deepEqual(await readOrdinaryProgressSnapshot(db),initial);
  console.log(process.env.ORDINARY_PLAYER_NPC_ENTRY_D1==='1'?'ORDINARY_SIGNED_PLAYER_NPC_CREATE_READ_D1_PASS':'ORDINARY_SIGNED_PLAYER_NPC_CREATE_READ_PASS');
 }finally{await dispose();}
});

for(const recoverLoss of [false,true])test('typed ordinary NPC ready action and signed citizen '+(recoverLoss?'direct loss recovered after interrupted finalization':'direct victory settle once'),async()=>{
 const {db,dispose}=await openNpcEntryFixture(true);
 try{
  const {createOrdinaryStagingCompositionDraft}=await import('../src/ordinary-progress/ordinary-staging-composition-draft.mjs');
  const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
  const box={Game:{}};box.window=box;vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  let clock=Date.now()+(recoverLoss?-30000:1000);
  const a=await insertFictionalProfileSession(db,{personId:'fictional_ready_player_a',tag:'ready_player_a',now:clock,origin});
  const b=await insertFictionalProfileSession(db,{personId:'fictional_ready_player_b',tag:'ready_player_b',now:clock,origin});
  const roster=[{id:'npc_weak',role:'crowd',npc:true}];
  for(const [id,role,points,inf] of [['npc_weak','crowd',10,1],['worldBank','fixture-pool',0,0],['sink','fixture-pool',0,0],['crowd_pool','fixture-pool',0,0]])await db.prepare('INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,?,?,0,0,?)').bind(id,role,points,inf).run();
  const config=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8')).config;
  const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
  const make=()=>createOrdinaryStagingCompositionDraft({env,fixturePeople:[{personId:a.personId,displayName:'Fictional A',role:'citizen'},{personId:b.personId,displayName:'Fictional B',role:'citizen'}],now:()=>clock,
   checkPair:box.Game.OrdinaryTerritory.checkPair,isOrdinaryPairAvailable:()=>false,namedJudgeRoster:roster,config,playerNpcDraft:true,playerNpcReadyDraft:true,
   pickNpcReady:values=>values.includes('N')?'N':'C',buildGenesis({participants,createdAt}){const r=lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+60000});return r.ok?r.state:null;}});
  let app=make();
  const req=(person,n,method,path,body)=>signedProfileFixtureRequest(person,{n,now:clock,origin,method,path,body});
  const request=async(person,n,method,path,body)=>app.fetch(await req(person,n,method,path,body));
  for(const [person,n] of [[a,80],[b,81]])assert.equal((await request(person,n,'POST','/v1/ordinary-profile','{"action":"enter"}')).status,200);
  const createBody=JSON.stringify({opponentActorId:'npc_weak',clientOperationId:'mixed-npc-ready'});
  const made=await request(a,82,'POST','/v1/battles',createBody);assert.equal(made.status,201,await made.clone().text());
  const {battleId}=await made.json(),path='/v1/battles/'+battleId;
  const state=JSON.parse((await db.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').bind(battleId).first()).state_json);
  assert.equal(state.phase,'waiting');assert.equal(state.commits.B.selection.attackType,'N');assert.equal(state.commits.B.selection.defenseType,'C');
  const ready=await db.prepare('SELECT side,ordinary_npc_id,signed_session_id,signed_nonce,attack_offer_id,defense_offer_id,attack_words_edited,defense_words_edited FROM gameplay_battle_text_commits WHERE battle_id=?').bind(battleId).first();
  assert.deepEqual({...ready},{side:'B',ordinary_npc_id:'npc_weak',signed_session_id:null,signed_nonce:null,attack_offer_id:'attack_N',defense_offer_id:'defense_C',attack_words_edited:0,defense_words_edited:0});
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_npc_ready_effect').first()).n,0);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_battle_capabilities WHERE battle_id=?').bind(battleId).first()).n,0);
  const hidden=await (await request(a,83,'GET',path)).json();assert.equal(hidden.opponentCommitted,true);assert.equal(hidden.committedTexts,undefined);
  assert.equal((await request(b,84,'GET',path)).status,404);
  app=make();const replay=await request(a,85,'POST','/v1/battles',createBody);assert.equal(replay.status,200);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_battle_text_commits WHERE battle_id=?').bind(battleId).first()).n,1);
  clock=recoverLoss?clock+1000:Date.now()+1000;
  const attackType=recoverLoss?'P':'N',defenseType=recoverLoss?'C':'S';
  const body=JSON.stringify({commandId:'citizen-ready',selection:{attackColor:'y',defenseColor:'y',attackType,defenseType,role:'citizen'},textIntent:{attack:{offerId:'attack_'+attackType},defense:{offerId:'defense_'+defenseType}}});
  const committed=await request(a,86,'POST',path+'/commit',body);assert.equal(committed.status,200,await committed.clone().text());
  if(recoverLoss){
   const pending=await (await request(a,101,'GET',path)).json();assert.equal(pending.phase,'revealed');assert.equal(pending.recognizedOutcome,'PENDING');
   assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_result WHERE battle_id=?').bind(battleId).first()).n,0);
   clock=Date.now()+1000;app=make();await app.scheduled({});
  }
  const final=await (await request(a,87,'GET',path)).json();
  assert.equal(final.phase,'final');assert.equal(final.recognizedOutcome,recoverLoss?'B_WIN':'A_WIN');assert.deepEqual(Object.keys(final.committedTexts).sort(),['A','B']);
  const expectedActor='ordinary-network-'+a.personId,saved=await readOrdinaryProgressSnapshot(db);
  const owner=saved.snapshot.players.find(x=>x.actorId===expectedActor),npc=saved.snapshot.players.find(x=>x.actorId==='npc_weak');
  assert.deepEqual([owner.points,owner.rep,owner.wins,npc.points],recoverLoss?[8,0,0,12]:[12,1,1,8]);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_result WHERE battle_id=?').bind(battleId).first()).n,1);
  const ownHistory=await (await request(a,89,'GET','/v1/battles?scope=public')).json();
  assert.equal(ownHistory.ordinaryHistory.length,1);assert.equal(ownHistory.ordinaryHistory[0].battleId,battleId);
  assert.deepEqual(ownHistory.ordinaryHistory[0].participants,{A:'Fictional A',B:'Слабак'});
  assert.equal(ownHistory.ordinaryHistory[0].recognizedOutcome,recoverLoss?'B_WIN':'A_WIN');assert.equal(ownHistory.ordinaryHistory[0].voteId,null);
  const otherHistory=await (await request(b,99,'GET','/v1/battles?scope=public')).json();
  assert.equal(otherHistory.ordinaryHistory.length,0);
  app=make();assert.equal((await request(a,88,'POST',path+'/commit',body)).status,200);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM gameplay_persons WHERE person_id='npc_weak'").first()).n,0);
  if(recoverLoss){await app.scheduled({});assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);}
  console.log('ORDINARY_SIGNED_PLAYER_NPC_'+(recoverLoss?'RECOVERY_LOSS':'DIRECT')+(process.env.ORDINARY_PLAYER_NPC_ENTRY_D1==='1'?'_D1_PASS':'_SQLITE_PASS'));
 }finally{await dispose();}
});

for(const {authored,configuredRecovery} of [{authored:false,configuredRecovery:false},{authored:true,configuredRecovery:false},{authored:true,configuredRecovery:true}])test('typed ordinary NPC '+(authored?'authored decisive reply'+(configuredRecovery?' with configured recovery':''):'draw')+' closes with seven distinct ordinary NPC votes and one canonical payout',async()=>{
 const {db:actualDb,dispose}=await openNpcEntryFixture(true,true);
 // Only this fictional test seam interrupts one reveal batch after the real
 // signed move has already committed. SQLite/D1 otherwise execute unchanged.
 const voteWrite=new WeakSet();let interruptReveal=false,interrupted=0;
 const db={prepare(sql){
   const statement=actualDb.prepare(sql);
   return /^\s*INSERT INTO gameplay_social_votes\b/.test(sql)?{bind(...args){const bound=statement.bind(...args);voteWrite.add(bound);return bound;}}:statement;
  },async batch(statements){
   if(interruptReveal&&statements.some(x=>voteWrite.has(x))){interruptReveal=false;interrupted++;throw Error('fictional reveal interruption');}
   return actualDb.batch(statements);
  }};
 try{
  const {createOrdinaryStagingCompositionDraft}=await import('../src/ordinary-progress/ordinary-staging-composition-draft.mjs');
  const {npcNames}=await import('../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs');
  const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
  const box={Game:{}};box.window=box;vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  let clock=Date.now()+1000;
  const a=await insertFictionalProfileSession(db,{personId:'fictional_draw_player_a',tag:'draw_player_a',now:clock,origin});
  const b=await insertFictionalProfileSession(db,{personId:'fictional_draw_player_b',tag:'draw_player_b',now:clock,origin});
  const roster=Object.keys(npcNames).map(id=>({id,role:'crowd',npc:true}));
  for(const npc of roster)await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,1)").bind(npc.id).run();
  for(const id of ['worldBank','sink','crowd_pool'])await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id).run();
  const config=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8')).config;
  const env={DB:db,...(configuredRecovery?{ADMIN_CONTROL_TOKEN:'fixture-only-local-scheduler-control'.padEnd(40,'_')}:{}),ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
  const make=()=>createOrdinaryStagingCompositionDraft({env,fixturePeople:[{personId:a.personId,displayName:'Fictional A',role:'citizen'},{personId:b.personId,displayName:'Fictional B',role:'citizen'}],now:()=>clock,
   checkPair:box.Game.OrdinaryTerritory.checkPair,isOrdinaryPairAvailable:()=>false,namedJudgeRoster:roster,config,playerNpcDraft:true,playerNpcReadyDraft:true,playerNpcVoteDraft:true,
   pickNpcReady:values=>values.includes('N')?'N':'C',buildGenesis({participants,createdAt}){const r=lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+60000});return r.ok?r.state:null;}});
  let app=make();
  const request=async(person,n,method,path,body)=>app.fetch(await signedProfileFixtureRequest(person,{n,now:clock,origin,method,path,body}));
  for(const [person,n] of [[a,90],[b,91]])assert.equal((await request(person,n,'POST','/v1/ordinary-profile','{"action":"enter"}')).status,200);
  const made=await request(a,92,'POST','/v1/battles',JSON.stringify({opponentActorId:'npc_weak',clientOperationId:'mixed-npc-draw'}));assert.equal(made.status,201,await made.clone().text());
  const {battleId}=await made.json(),path='/v1/battles/'+battleId;
  clock=Date.now()+1000;
  const ownText='Я готов обсудить факты и ответить за свои слова.';
  const defenseType=authored?'S':'C';
  const body=JSON.stringify({commandId:'citizen-draw',selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType,role:'citizen'},textIntent:{attack:{offerId:'attack_N',...(authored?{finalText:ownText}:{})},defense:{offerId:'defense_'+defenseType}}});
  interruptReveal=authored;
  const committed=await request(a,93,'POST',path+'/commit',body);assert.equal(committed.status,200,await committed.clone().text());
  if(authored){
   assert.equal(interrupted,1);
   assert.equal((await db.prepare('SELECT phase FROM gameplay_battles WHERE battle_id=?').bind(battleId).first()).phase,'committed');
   assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_social_votes WHERE battle_id=?').bind(battleId).first()).n,0);
   app=make();await app.scheduled({});
  }
  const native=JSON.parse((await db.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').bind(battleId).first()).state_json);
  assert.equal(native.phase,'revealed');assert.equal(native.mechanicalOutcome,authored?'A_WIN':'DRAW');assert.equal(native.socialVoteTrigger,authored?'AUTHORED_TEXT':'DRAW');
  const vote=await db.prepare('SELECT v.vote_id,d.deadline_at_ms,d.quorum,d.status FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?').bind(battleId).first();
  assert.ok(vote);assert.equal(vote.quorum,7);assert.equal(vote.status,'open');
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_result WHERE battle_id=?').bind(battleId).first()).n,0);
  const directory=await (await request(b,95,'GET','/v1/battles?scope=public')).json();assert.ok(!directory.battles.some(x=>x.battleId===battleId));
  assert.equal((await request(b,96,'GET',path)).status,404);
  assert.equal((await (await request(b,97,'GET',path+'/votes')).json()).eligible,false);
  const cast=await request(b,98,'POST',path+'/votes',JSON.stringify({choice:'A'}));assert.ok(cast.status>=400);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_battle_spectator_capabilities WHERE battle_id=?').bind(battleId).first()).n,0);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_social_ballots WHERE vote_id=?').bind(vote.vote_id).first()).n,0);
  clock=vote.deadline_at_ms+1;
  app=make();await app.scheduled({});
  const result=await db.prepare('SELECT status,final_choice,count_a,count_b,human_count,npc_count FROM gameplay_social_vote_deadlines WHERE vote_id=?').bind(vote.vote_id).first();
  assert.equal(result.status,'closed');assert.equal(result.count_a+result.count_b,7);assert.equal(result.npc_count,7);assert.equal(result.human_count,0);
  const ballots=(await db.prepare('SELECT ordinary_npc_id,choice FROM gameplay_social_npc_ballots WHERE vote_id=?').bind(vote.vote_id).all()).results;
  assert.equal(new Set(ballots.map(x=>x.ordinary_npc_id)).size,7);assert.ok(ballots.every(x=>x.ordinary_npc_id!=='npc_weak'&&Object.hasOwn(npcNames,x.ordinary_npc_id)));
  const final=await (await request(a,94,'GET',path)).json();assert.equal(final.phase,'final');assert.equal(final.recognizedOutcome,result.final_choice+'_WIN');assert.deepEqual(Object.keys(final.committedTexts).sort(),['A','B']);
  if(authored)assert.equal(final.committedTexts.A.attack.text,ownText);
  const persisted=await db.prepare('SELECT recognized_outcome,winner_id FROM ordinary_draft_result WHERE battle_id=?').bind(battleId).first();
  assert.equal(persisted.recognized_outcome,final.recognizedOutcome);assert.equal(persisted.winner_id,result.final_choice==='A'?'ordinary-network-'+a.personId:'npc_weak');
  const saved=await readOrdinaryProgressSnapshot(db);assert.equal(saved.snapshot.settled.length,1);
  const ledger=(await db.prepare('SELECT source_id,target_id,amount,reason,currency FROM ordinary_draft_ledger WHERE battle_id=?').bind(battleId).all()).results;
  const costs=ledger.filter(x=>x.reason==='crowd_vote_cost'),refunds=ledger.filter(x=>x.reason==='crowd_vote_refund_majority');
  assert.equal(costs.length,7);assert.ok(costs.every(x=>x.amount===1&&x.target_id==='sink'&&ballots.some(y=>y.ordinary_npc_id===x.source_id)));
  assert.equal(refunds.length,result.final_choice==='A'?result.count_a:result.count_b);assert.ok(refunds.every(x=>x.amount===1&&ballots.some(y=>y.ordinary_npc_id===x.target_id&&y.choice===result.final_choice)));
  assert.equal(ledger.filter(x=>x.reason==='crowd_vote_loser_penalty'&&x.amount===2).length,1);
  assert.equal(saved.snapshot.players.reduce((total,p)=>total+p.points,0),110);
  const owner=saved.snapshot.players.find(x=>x.actorId==='ordinary-network-'+a.personId);
  assert.equal(owner.wins,result.final_choice==='A'?1:0);
  const ownHistory=await (await request(a,99,'GET','/v1/battles?scope=public')).json();
  assert.equal(ownHistory.ordinaryHistory.length,1);assert.equal(ownHistory.ordinaryHistory[0].battleId,battleId);
  assert.deepEqual(ownHistory.ordinaryHistory[0].participants,{A:'Fictional A',B:'Слабак'});
  assert.equal(ownHistory.ordinaryHistory[0].recognizedOutcome,final.recognizedOutcome);assert.equal(ownHistory.ordinaryHistory[0].voteId,vote.vote_id);
  const otherHistory=await (await request(b,100,'GET','/v1/battles?scope=public')).json();assert.equal(otherHistory.ordinaryHistory.length,0);
  if(!authored)for(const ballot of ballots){
   const fact=await app.readOwnNpcWitnessFact(ballot.ordinary_npc_id);
   assert.equal(fact.eventId,'ordinary-result:'+battleId);
   const names={A:'Fictional A',B:'Слабак'};
   assert.equal(fact.statement,'мой голос был за @'+names[ballot.choice]+', итог — победа @'+names[result.final_choice]);
  }
  assert.equal(await app.readOwnNpcWitnessFact('npc_weak'),null);
  for(const npc of roster.filter(x=>!ballots.some(y=>y.ordinary_npc_id===x.id)))assert.equal(await app.readOwnNpcWitnessFact(npc.id),null);
  if(!authored)console.log(process.env.ORDINARY_PLAYER_NPC_ENTRY_D1==='1'?'ORDINARY_PLAYER_NPC_HISTORY_WITNESS_D1_PASS':'ORDINARY_PLAYER_NPC_HISTORY_WITNESS_SQLITE_PASS');
  await app.scheduled({});assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_persons WHERE person_id=?').bind('npc_weak').first()).n,0);
  console.log('ORDINARY_SIGNED_PLAYER_NPC_'+(authored?(configuredRecovery?'AUTHORED_CONFIGURED_RECOVERY':'AUTHORED'):'DRAW')+(process.env.ORDINARY_PLAYER_NPC_ENTRY_D1==='1'?'_D1_PASS':'_SQLITE_PASS'));
 }finally{await dispose();}
});

test('fictional entrypoint explicitly composes isolated personal NPC ready and seven-vote flow',async()=>{
 const {db,dispose}=await openNpcEntryFixture(true,true);
 try{
  const {createOrdinaryFictionalEntrypoint}=await import('../staging/ordinary-fictional-entrypoint-draft.mjs');
  const {npcNames}=await import('../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs');
  let clock=Date.now()+1000;
  const app=createOrdinaryFictionalEntrypoint({now:()=>clock});
  const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ORDINARY_STAGING_DATASET:'disposable-fictional-personal-npc-v3',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
  const status=async config=>(await app.fetch(new Request(origin+'/v1/me'),config)).status;
  assert.equal(await status(env),503); // no valid roster yet
  assert.equal(await status({...env,ORDINARY_STAGING_DATASET:'unknown'}),503);
  const roster=Object.keys(npcNames);
  for(const id of roster)await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,1)").bind(id).run();
  for(const id of ['worldBank','sink','crowd_pool'])await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id).run();
  const a=await insertFictionalProfileSession(db,{personId:'a2000000-0000-4000-8000-000000000001',tag:'entrypoint_personal_a',now:clock,origin});
  const b=await insertFictionalProfileSession(db,{personId:'a2000000-0000-4000-8000-000000000002',tag:'entrypoint_personal_b',now:clock,origin});
  const request=async(person,n,method,path,body,config=env)=>app.fetch(await signedProfileFixtureRequest(person,{n,now:clock,origin,method,path,body}),config);
  assert.equal(await status({...env,ORDINARY_STAGING_ONLY:'wrong'}),503);
  await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES ('fixture_foreign_crowd','crowd',10,0,0,1)").run();
  assert.equal(await status(env),503);
  await db.prepare("DELETE FROM ordinary_draft_progress WHERE actor_id='fixture_foreign_crowd'").run();
  for(const [person,n] of [[a,1],[b,2]])assert.equal((await request(person,n,'POST','/v1/ordinary-profile','{"action":"enter"}')).status,200);
  const v1Directory=await request(a,10,'GET','/v1/players?scope=challengeable',undefined,{...env,ORDINARY_STAGING_DATASET:'disposable-fictional-v1'});assert.equal(v1Directory.status,200);
  const nativeOpponent=(await v1Directory.json()).players.find(p=>p.actorId===b.personId);assert.ok(nativeOpponent,'existing v1 returns admitted native actor, not its wallet ID');
  const typedDirectory=await (await request(a,11,'GET','/v1/players?scope=challengeable')).json();
  assert.ok(typedDirectory.players.some(p=>p.actorId==='npc_weak'));assert.ok(!typedDirectory.players.some(p=>[nativeOpponent.actorId,'ordinary-network-'+b.personId].includes(p.actorId)));
  const noHuman=await request(a,3,'POST','/v1/battles',JSON.stringify({opponentActorId:nativeOpponent.actorId,clientOperationId:'personal-fixture-no-pair'}));assert.equal(noHuman.status,404);
  const noWallet=await request(a,12,'POST','/v1/battles',JSON.stringify({opponentActorId:'ordinary-network-'+b.personId,clientOperationId:'personal-fixture-no-wallet-pair'}));assert.equal(noWallet.status,404);
  const made=await request(a,4,'POST','/v1/battles',JSON.stringify({opponentActorId:'npc_weak',clientOperationId:'entrypoint-personal'}));
  assert.equal(made.status,201,await made.clone().text());const {battleId}=await made.json(),path='/v1/battles/'+battleId;
  const row=await db.prepare("SELECT ordinary_npc_id,signed_session_id FROM gameplay_battle_text_commits WHERE battle_id=? AND side='B'").bind(battleId).first();
  assert.deepEqual({...row},{ordinary_npc_id:'npc_weak',signed_session_id:null});
  const ownText='Я готов обсудить факты и ответить за свои слова.';
  const body=JSON.stringify({commandId:'entrypoint-personal-commit',selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'citizen'},textIntent:{attack:{offerId:'attack_N',finalText:ownText},defense:{offerId:'defense_S'}}});
  clock=Date.now()+1000;const committed=await request(a,5,'POST',path+'/commit',body);
  assert.equal(committed.status,200,await committed.clone().text());
  const vote=await db.prepare('SELECT v.vote_id,d.deadline_at_ms,d.quorum,d.status FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?').bind(battleId).first();
  assert.equal(vote?.quorum,7);assert.equal(vote.status,'open');
  assert.equal((await request(b,6,'GET',path)).status,404);
  assert.equal((await (await request(b,7,'GET',path+'/votes')).json()).eligible,false);
  clock=vote.deadline_at_ms+1;await app.scheduled({},env);
  const result=await db.prepare('SELECT status,final_choice,count_a,count_b,human_count,npc_count FROM gameplay_social_vote_deadlines WHERE vote_id=?').bind(vote.vote_id).first();
  assert.equal(result.status,'closed');assert.equal(result.count_a+result.count_b,7);assert.equal(result.human_count,0);assert.equal(result.npc_count,7);
  const final=await (await request(a,8,'GET',path)).json();assert.equal(final.phase,'final');assert.equal(final.recognizedOutcome,result.final_choice+'_WIN');assert.equal(final.committedTexts.A.attack.text,ownText);
  const saved=await readOrdinaryProgressSnapshot(db);assert.equal(saved.snapshot.settled.length,1);await app.scheduled({},env);assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
  const history=await (await request(a,9,'GET','/v1/battles?scope=public')).json();
  assert.equal(history.ordinaryHistory.length,1);assert.equal(history.ordinaryHistory[0].battleId,battleId);
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM gameplay_persons WHERE person_id='npc_weak'").first()).n,0);
  console.log(process.env.ORDINARY_PLAYER_NPC_ENTRY_D1==='1'?'ORDINARY_FICTIONAL_PERSONAL_NPC_ENTRYPOINT_D1_PASS':'ORDINARY_FICTIONAL_PERSONAL_NPC_ENTRYPOINT_SQLITE_PASS');
 }finally{await dispose();}
});

test('fictional entrypoint explicitly rejects a complete legacy roster without typed schema',async()=>{
 const {db,dispose}=await openNpcEntryFixture();
 try{
  const {createOrdinaryFictionalEntrypoint}=await import('../staging/ordinary-fictional-entrypoint-draft.mjs');
  const {npcNames}=await import('../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs');
  for(const id of Object.keys(npcNames))await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,1)").bind(id).run();
  const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ORDINARY_STAGING_DATASET:'disposable-fictional-personal-npc-v3',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096'};
  const app=createOrdinaryFictionalEntrypoint();
  assert.equal((await app.fetch(new Request(origin+'/v1/me'),env)).status,503);
  await app.scheduled({},env);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_battles').first()).n,0);
  console.log(process.env.ORDINARY_PLAYER_NPC_ENTRY_D1==='1'?'ORDINARY_FICTIONAL_PERSONAL_NPC_SCHEMA_GUARD_D1_PASS':'ORDINARY_FICTIONAL_PERSONAL_NPC_SCHEMA_GUARD_SQLITE_PASS');
 }finally{await dispose();}
});

test('fictional entrypoint explicitly closes typed fixture containing an unrelated synthetic person',async()=>{
 const {db,dispose}=await openNpcEntryFixture(true,true);
 try{
  const {createOrdinaryFictionalEntrypoint}=await import('../staging/ordinary-fictional-entrypoint-draft.mjs');
  const {npcNames}=await import('../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs');
  for(const id of Object.keys(npcNames))await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,1)").bind(id).run();
  const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ORDINARY_STAGING_DATASET:'disposable-fictional-personal-npc-v3',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096'};
  const app=createOrdinaryFictionalEntrypoint(),request=()=>new Request(origin+'/v1/me');
  assert.notEqual((await app.fetch(request(),env)).status,503);
  await db.prepare('INSERT INTO gameplay_persons VALUES (?,?)').bind('fixture_unrelated_person',Date.now()).run();
  assert.equal((await app.fetch(request(),env)).status,503);await app.scheduled({},env);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_battles').first()).n,0);
  console.log(process.env.ORDINARY_PLAYER_NPC_ENTRY_D1==='1'?'ORDINARY_FICTIONAL_PERSONAL_NPC_FOREIGN_GUARD_D1_PASS':'ORDINARY_FICTIONAL_PERSONAL_NPC_FOREIGN_GUARD_SQLITE_PASS');
 }finally{await dispose();}
});

test('fictional entrypoint explicitly releases a typed personal NPC after the existing deadline',async()=>{
 const {db:rawDb,dispose}=await openNpcEntryFixture(true,true);
 const holdFinal=process.env.ORDINARY_PLAYER_NPC_ENTRY_D1==='1';
 const statements=new WeakMap();let hold=null;
 const track=(native,sql)=>{
  const view={bind(...args){return track(native.bind(...args),sql)},first(...args){return native.first(...args)},all(...args){return native.all(...args)},run(...args){return native.run(...args)}};
  statements.set(view,{native,sql});return view;
 };
 const db=holdFinal?{
  prepare(sql){return track(rawDb.prepare(sql),sql)},
  async batch(items){
   const actual=items.map(x=>statements.get(x));assert.ok(actual.every(Boolean));
   if(hold&&actual.some(x=>/UPDATE gameplay_social_vote_deadlines\s+SET status='closed'/.test(x.sql))&&actual.some(x=>x.sql.includes('INSERT INTO ordinary_draft_result('))){
    const h=hold;hold=null;
    h.reached();await h.release;
   }
   return rawDb.batch(actual.map(x=>x.native));
  }
 }:rawDb;
 const realNow=Date.now;
 try{
  const {createOrdinaryFictionalEntrypoint}=await import('../staging/ordinary-fictional-entrypoint-draft.mjs');
  const {npcNames}=await import('../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs');
  let clock=realNow();const app=createOrdinaryFictionalEntrypoint({now:()=>clock});
  const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ORDINARY_STAGING_DATASET:'disposable-fictional-personal-npc-v3',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
  for(const id of Object.keys(npcNames))await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,1)").bind(id).run();
  for(const id of ['worldBank','sink','crowd_pool'])await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id).run();
  const a=await insertFictionalProfileSession(db,{personId:'a2000000-0000-4000-8000-000000000001',tag:'expiry_personal_a',now:clock,origin});
  const b=await insertFictionalProfileSession(db,{personId:'a2000000-0000-4000-8000-000000000002',tag:'expiry_personal_b',now:clock,origin});
  const request=async(person,n,method,path,body)=>app.fetch(await signedProfileFixtureRequest(person,{n,now:clock,origin,method,path,body}),env);
  const list=async(person,n)=>(await (await request(person,n,'GET','/v1/players?scope=challengeable')).json()).players;
  const challenge=(person,n,operation)=>request(person,n,'POST','/v1/battles',JSON.stringify({opponentActorId:'npc_weak',clientOperationId:operation}));
  for(const [person,n] of [[a,1],[b,2]])assert.equal((await request(person,n,'POST','/v1/ordinary-profile','{"action":"enter"}')).status,200);
  const before=await readOrdinaryProgressSnapshot(db);
  assert.ok((await list(b,3)).some(p=>p.actorId==='npc_weak'));
  const created=await challenge(a,4,'personal-expiry-one');assert.equal(created.status,201);const {battleId}=await created.json(),path='/v1/battles/'+battleId;
  const state=async()=>JSON.parse((await db.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').bind(battleId).first()).state_json);
  const waiting=await state();assert.equal(waiting.phase,'waiting');assert.ok(waiting.commits.B);assert.equal(waiting.commits.A,undefined);
  assert.ok(!(await list(b,5)).some(p=>p.actorId==='npc_weak'));
  const busy=await challenge(b,6,'personal-expiry-busy');assert.equal(busy.status,409,await busy.clone().text());
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),before);
  // The fake clock applies to this local process only. Test the actual existing
  // scheduler just before and exactly after its unchanged native deadline.
  clock=waiting.deadlineAt-1;Date.now=()=>clock;await app.scheduled({},env);
  assert.equal((await state()).phase,'waiting');assert.ok(!(await list(b,7)).some(p=>p.actorId==='npc_weak'));
  clock=waiting.deadlineAt+1;await app.scheduled({},env);
  const expired=await state();assert.equal(expired.phase,'expired');assert.equal(expired.version,waiting.version+1);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),before);
  const own=await (await request(a,8,'GET','/v1/battles?scope=mine')).json();
  const old=own.battles.find(x=>x.battleId===battleId);assert.equal(old?.phase,'expired');assert.equal(old.awaitingMyAction,false);
  assert.equal((await (await request(a,9,'GET','/v1/battles?scope=public')).json()).ordinaryHistory.length,0);
  const late=await request(a,10,'POST',path+'/commit',JSON.stringify({commandId:'personal-expiry-late',selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'citizen'},textIntent:{attack:{offerId:'attack_N'},defense:{offerId:'defense_S'}}}));
  assert.ok(late.status>=400);await app.scheduled({},env);assert.deepEqual(await state(),expired);assert.deepEqual(await readOrdinaryProgressSnapshot(db),before);
  assert.ok((await list(a,11)).some(p=>p.actorId==='npc_weak'));assert.ok((await list(b,12)).some(p=>p.actorId==='npc_weak'));
  const next=await challenge(b,13,'personal-expiry-two');assert.equal(next.status,201,await next.clone().text());assert.notEqual((await next.json()).battleId,battleId);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_battles').first()).n,2);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_result').first()).n,0);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_social_votes').first()).n,0);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),before);
  const second=(await db.prepare("SELECT battle_id FROM gameplay_battles WHERE battle_id<>?").bind(battleId).first()).battle_id, secondPath='/v1/battles/'+second;
  const ownText='Я готов обсудить факты и ответить за свои слова.';
  const committed=await request(b,14,'POST',secondPath+'/commit',JSON.stringify({commandId:'personal-second-commit',selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'citizen'},textIntent:{attack:{offerId:'attack_N',finalText:ownText},defense:{offerId:'defense_S'}}}));
  assert.equal(committed.status,200,await committed.clone().text());
  const pending=await db.prepare('SELECT d.vote_id,d.deadline_at_ms FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?').bind(second).first();assert.ok(pending);
  assert.ok(!(await list(a,15)).some(p=>p.actorId==='npc_weak'));
  clock=pending.deadline_at_ms+1;
  let beforeFinal=null;
  if(holdFinal){
   beforeFinal=await readOrdinaryProgressSnapshot(db);
   let reached,release;
   const atBatch=new Promise(r=>reached=r),continueBatch=new Promise(r=>release=r);
   hold={reached,release:continueBatch};
   const scheduled=app.scheduled({},env);
   try{
    await Promise.race([atBatch,scheduled.then(()=>{throw Error('expected genuine native close+result batch')})]);
    // This is a second signed request, not a prediction from snapshot.
    assert.equal((await db.prepare('SELECT status FROM gameplay_social_vote_deadlines WHERE vote_id=?').bind(pending.vote_id).first()).status,'open');
    assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_result WHERE battle_id=?').bind(second).first()).n,0);
    assert.ok(!(await list(a,19)).some(p=>p.actorId==='npc_weak'));
    const deniedOther=await challenge(a,20,'personal-atomic-release-other');assert.equal(deniedOther.status,409,await deniedOther.clone().text());
    const denied=await challenge(b,21,'personal-atomic-release-retry');assert.equal(denied.status,409,await denied.clone().text());
    assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_battles').first()).n,2);
    assert.equal((await db.prepare("SELECT COUNT(*) n FROM ordinary_draft_chat_battle_creates WHERE operation_id IN ('personal-atomic-release-retry','personal-atomic-release-other')").first()).n,0);
    assert.deepEqual(await readOrdinaryProgressSnapshot(db),beforeFinal);
   }finally{release();await scheduled;}
  }else await app.scheduled({},env);
  const final=await (await request(b,16,'GET',secondPath)).json();assert.equal(final.phase,'final');
  const saved=await readOrdinaryProgressSnapshot(db);assert.deepEqual(saved.snapshot.settled,[second]);await app.scheduled({},env);assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
  assert.deepEqual(await state(),expired);
  assert.ok((await list(a,17)).some(p=>p.actorId==='npc_weak'));assert.ok((await list(b,18)).some(p=>p.actorId==='npc_weak'));
  if(holdFinal){
   // A was unrelated to the held old vote. B is the exact old participant
   // requesting the same NPC, under this existing typed fixture's rules.
   const aWallet='ordinary-network-'+a.personId;
   const unrelated=beforeFinal.snapshot.players.find(x=>x.actorId===aWallet);assert.ok(unrelated);
   assert.deepEqual(saved.snapshot.players.find(x=>x.actorId===aWallet),unrelated);
   const resultRows=()=>db.prepare('SELECT * FROM ordinary_draft_result WHERE battle_id=?').bind(second).all();
   const eventRows=()=>db.prepare('SELECT * FROM gameplay_event_outbox WHERE battle_id=? ORDER BY event_id').bind(second).all();
   const oldResult=(await resultRows()).results,oldEvents=(await eventRows()).results;
   assert.equal(oldResult.length,1);assert.ok(oldEvents.length>0);
   const recognition=()=>db.prepare('SELECT * FROM gameplay_closed_draw_recognition WHERE battle_id=?').bind(second).all();
   const oldRecognition=(await recognition()).results;assert.equal(oldRecognition.length,1);
   const after=await challenge(b,22,'personal-atomic-release-retry');assert.equal(after.status,201,await after.clone().text());
   const created=await after.json();assert.notEqual(created.battleId,second);
   const snapshotAfter=await readOrdinaryProgressSnapshot(db);
   const replay=await challenge(b,23,'personal-atomic-release-retry');assert.equal(replay.status,200,await replay.clone().text());
   assert.deepEqual(await replay.json(),{battleId:created.battleId,replayed:true});
   assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_battles').first()).n,3);
   assert.deepEqual((await db.prepare("SELECT battle_id FROM ordinary_draft_chat_battle_creates WHERE operation_id='personal-atomic-release-retry'").all()).results,[{battle_id:created.battleId}]);
   assert.deepEqual((await resultRows()).results,oldResult);assert.deepEqual((await eventRows()).results,oldEvents);
   await app.scheduled({},env);
   assert.deepEqual((await resultRows()).results,oldResult);assert.deepEqual((await eventRows()).results,oldEvents);
   assert.deepEqual((await recognition()).results,oldRecognition);
   assert.deepEqual(await readOrdinaryProgressSnapshot(db),snapshotAfter);
   assert.deepEqual(snapshotAfter.snapshot.players.find(x=>x.actorId===aWallet),unrelated);
   console.log('ORDINARY_ATOMIC_FINAL_OCCUPANCY_RELEASE_D1_PASS');
  }
  console.log(process.env.ORDINARY_PLAYER_NPC_ENTRY_D1==='1'?'ORDINARY_FICTIONAL_PERSONAL_NPC_EXPIRY_RELEASE_D1_PASS':'ORDINARY_FICTIONAL_PERSONAL_NPC_EXPIRY_RELEASE_SQLITE_PASS');
  console.log(process.env.ORDINARY_PLAYER_NPC_ENTRY_D1==='1'?'ORDINARY_FICTIONAL_PERSONAL_NPC_TERMINAL_RELEASE_D1_PASS':'ORDINARY_FICTIONAL_PERSONAL_NPC_TERMINAL_RELEASE_SQLITE_PASS');
 }finally{Date.now=realNow;await dispose();}
});

test('fictional entrypoint explicitly shares ordinary occupancy across personal and NPC event modes',async()=>{
 const {db,dispose}=await openNpcEntryFixture(true,true);
 const realNow=Date.now;
 try{
  const {createOrdinaryStagingCompositionDraft}=await import('../src/ordinary-progress/ordinary-staging-composition-draft.mjs');
  const {npcNames}=await import('../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs');
  const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
  const box={Game:{}};box.window=box;vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  let clock=realNow();const ids=['fictional_cross_a','fictional_cross_b','fictional_cross_c'];
  const people=[];for(const personId of ids)people.push(await insertFictionalProfileSession(db,{personId,tag:personId,now:clock,origin}));
  const [a,b,c]=people,roster=Object.keys(npcNames).map(id=>({id,role:'crowd',npc:true}));
  for(const npc of roster)await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,1)").bind(npc.id).run();
  for(const id of ['worldBank','sink','crowd_pool'])await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id).run();
  const config=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8')).config;
  const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
  const make=()=>createOrdinaryStagingCompositionDraft({env,fixturePeople:people.map((p,i)=>({personId:p.personId,displayName:'Fictional '+i,role:'citizen'})),now:()=>clock,
   checkPair:box.Game.OrdinaryTerritory.checkPair,isOrdinaryPairAvailable:(x,y)=>ids.includes(x)&&ids.includes(y)&&x!==y,namedJudgeRoster:roster,config,playerNpcDraft:true,playerNpcReadyDraft:true,playerNpcVoteDraft:true,
   pickNpcReady:values=>values.includes('N')?'N':'C',buildGenesis({participants,createdAt}){const r=lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+60000});return r.ok?r.state:null;}});
  const app=make();
  const req=async(person,n,method,path,body)=>app.fetch(await signedProfileFixtureRequest(person,{n,now:clock,origin,method,path,body}));
  const challenge=(person,n,opponent,operation)=>req(person,n,'POST','/v1/battles',JSON.stringify({opponentActorId:opponent,clientOperationId:operation}));
  const list=async(person,n)=>(await (await req(person,n,'GET','/v1/players?scope=challengeable')).json()).players.map(p=>p.actorId);
  for(const [i,p] of people.entries())assert.equal((await req(p,i+1,'POST','/v1/ordinary-profile','{"action":"enter"}')).status,200);
  const before=await readOrdinaryProgressSnapshot(db);
  const personal=await challenge(a,4,'npc_weak','cross-personal');assert.equal(personal.status,201);const {battleId:personalId}=await personal.json();
  const personalState=JSON.parse((await db.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').bind(personalId).first()).state_json);
  assert.ok(personalState.commits.B);
  assert.ok(!(await list(b,5)).includes('npc_weak'));assert.ok(!(await list(b,6)).includes(a.personId));
  assert.equal((await challenge(b,7,'npc_weak','cross-busy-npc')).status,409);
  assert.equal((await challenge(b,8,a.personId,'cross-busy-citizen')).status,409);
  assert.equal(await app.selectOrdinaryNpcOpponent('npc_sad','npc_weak'),null);
  const refused=await app.runOrdinaryNpcDirectRound({battleId:crypto.randomUUID(),a:'npc_sad',b:'npc_weak',pick:()=>0});assert.equal(refused.kind,'npc_busy');
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),before);
  clock+=1000;
  const human=await challenge(b,9,c.personId,'cross-human-pair');assert.equal(human.status,201);const {battleId:humanId}=await human.json();
  const crowdId=crypto.randomUUID(),crowd=await app.runOrdinaryNpcDirectRound({battleId:crowdId,a:'npc_meme',b:'npc_rin',pick:()=>0});assert.equal(crowd.kind,'vote_pending');
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM gameplay_battles WHERE phase NOT IN ('final','expired')").first()).n,3);
  clock=personalState.deadlineAt+1;Date.now=()=>clock;await app.scheduled({});
  assert.equal((await db.prepare('SELECT phase FROM gameplay_battles WHERE battle_id=?').bind(personalId).first()).phase,'expired');
  assert.equal((await db.prepare('SELECT phase FROM gameplay_battles WHERE battle_id=?').bind(humanId).first()).phase,'created');
  const available=await list(a,10);assert.ok(available.includes('npc_weak'));for(const id of ['npc_meme','npc_rin',b.personId,c.personId])assert.ok(!available.includes(id));
  assert.equal((await challenge(a,11,'npc_meme','cross-event-busy')).status,409);
  assert.equal((await challenge(a,12,b.personId,'cross-human-busy')).status,409);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),before);
  clock=crowd.deadlineAt+1;const closed=await app.closeOrdinaryNpcEvent(crowdId,{random:()=>.25});assert.equal(closed.kind,'saved');assert.equal(closed.votes.length,7);
  const settled=await readOrdinaryProgressSnapshot(db);assert.deepEqual(settled.snapshot.settled,[crowdId]);
  assert.ok((await list(a,13)).includes('npc_meme'));
  // Competing signed creation and ordinary NPC event share one database guard.
  // At most one native row + scope may survive; losing creation adds no result.
  const raceId=crypto.randomUUID();const concurrent=await Promise.allSettled([challenge(a,14,'npc_meme','cross-race-personal'),app.runOrdinaryNpcDirectRound({battleId:raceId,a:'npc_meme',b:'npc_sad',pick:()=>0})]);
  const personalWon=concurrent[0].status==='fulfilled'&&concurrent[0].value.status===201;
  const crowdWon=concurrent[1].status==='fulfilled'&&concurrent[1].value.kind==='vote_pending';
  assert.notEqual(personalWon,crowdWon);
  const owned=await db.prepare(`SELECT COUNT(*) n FROM gameplay_battles g JOIN ordinary_draft_battle_scope sc ON sc.battle_id=g.battle_id
   WHERE g.phase NOT IN ('final','expired') AND (json_extract(g.state_json,'$.participants.A.id')='npc_meme' OR json_extract(g.state_json,'$.participants.B.id')='npc_meme')
   AND NOT EXISTS(SELECT 1 FROM ordinary_draft_result r WHERE r.battle_id=g.battle_id AND r.battle_version=g.version)`).first();assert.equal(owned.n,1);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_battles').first()).n,4);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_battle_scope').first()).n,4);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),settled);
  console.log(process.env.ORDINARY_PLAYER_NPC_ENTRY_D1==='1'?'ORDINARY_CROSS_MODE_OCCUPANCY_D1_PASS':'ORDINARY_CROSS_MODE_OCCUPANCY_SQLITE_PASS');
 }finally{Date.now=realNow;await dispose();}
});

test('fictional entrypoint explicitly preserves weaker-player outgoing adjacent NPC rule',async()=>{
 const {db,dispose}=await openNpcEntryFixture(true,true);
 const realNow=Date.now;
 try{
  const {createOrdinaryStagingCompositionDraft}=await import('../src/ordinary-progress/ordinary-staging-composition-draft.mjs');
  const {npcNames}=await import('../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs');
  const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
  const box={Game:{}};box.window=box;vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  let clock=realNow();const people=[];for(const personId of ['fictional_adjacent_y','fictional_adjacent_o'])people.push(await insertFictionalProfileSession(db,{personId,tag:personId,now:clock,origin}));
  const [a,b]=people,roster=Object.keys(npcNames).map(id=>({id,role:'crowd',npc:true}));
  for(const npc of roster)await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,?)").bind(npc.id,npc.id==='npc_hot'?7:npc.id==='npc_veteran'?15:1).run();
  for(const id of ['worldBank','sink','crowd_pool'])await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id).run();
  const config=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8')).config;
  const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
  const make=(enabled=false)=>createOrdinaryStagingCompositionDraft({env,fixturePeople:people.map((p,i)=>({personId:p.personId,displayName:'Fictional '+i,role:'citizen'})),now:()=>clock,
   checkPair:box.Game.OrdinaryTerritory.checkPair,isOrdinaryPairAvailable:()=>false,namedJudgeRoster:roster,config,playerNpcDraft:true,playerNpcReadyDraft:true,playerNpcVoteDraft:true,allowAdjacentNpcOutgoing:enabled,
   pickNpcReady:values=>values.includes('N')?'N':'C',buildGenesis({participants,createdAt}){const r=lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+60000});return r.ok?r.state:null;}});
  let app=make();
  const req=async(person,n,method,path,body)=>app.fetch(await signedProfileFixtureRequest(person,{n,now:clock,origin,method,path,body}));
  const list=async(person,n)=>(await (await req(person,n,'GET','/v1/players?scope=challengeable')).json()).players.map(p=>p.actorId);
  const challenge=(person,n,opponent,operation)=>req(person,n,'POST','/v1/battles',JSON.stringify({opponentActorId:opponent,clientOperationId:operation}));
  const move=(person,n,territoryId)=>req(person,n,'POST','/v1/ordinary-profile',JSON.stringify({action:'move-territory',territoryId}));
  for(const [i,p] of people.entries())assert.equal((await req(p,i+1,'POST','/v1/ordinary-profile','{"action":"enter"}')).status,200);
  await db.prepare('UPDATE ordinary_draft_progress SET influence=6 WHERE actor_id=?').bind('ordinary-network-'+b.personId).run();
  assert.equal((await move(a,3,'yard')).status,200);assert.equal((await move(b,4,'yard')).status,200);
  assert.ok(!(await list(a,5)).includes('npc_hot'));assert.equal((await challenge(a,6,'npc_hot','adjacent-default-off')).status,404);
  app=make(true);
  assert.equal((await move(a,22,'pond')).status,200);
  assert.ok(!(await list(a,23)).includes('npc_hot'));assert.equal((await challenge(a,24,'npc_hot','adjacent-wrong-zone')).status,404);
  assert.equal((await move(a,25,'yard')).status,200);
  assert.ok((await list(a,7)).includes('npc_hot'));assert.ok(!(await list(a,8)).includes('npc_veteran'));assert.ok(!(await list(b,9)).includes('npc_weak'));
  assert.equal((await challenge(b,10,'npc_weak','adjacent-strong-refused')).status,404);
  assert.equal((await challenge(a,11,'npc_veteran','adjacent-gap-refused')).status,404);
  assert.equal((await move(b,12,'district')).status,200);assert.ok((await list(b,13)).includes('npc_veteran'));
  const before=await readOrdinaryProgressSnapshot(db);
  const entries=[];
  for(const [p,n,npc,own,op] of [[a,14,'npc_hot','y','o'],[b,15,'npc_veteran','o','r']]){
   const made=await challenge(p,n,npc,'adjacent-'+own+op);assert.equal(made.status,201,await made.clone().text());const {battleId}=await made.json(),path='/v1/battles/'+battleId;
   const receipt=await db.prepare('SELECT npc_color,npc_adjacent_outgoing,genesis_json FROM ordinary_draft_chat_battle_creates WHERE battle_id=?').bind(battleId).first();
   assert.equal(receipt.npc_color,op);assert.equal(receipt.npc_adjacent_outgoing,1);assert.equal(JSON.parse(receipt.genesis_json).participants.A.ordinaryColor,own);
   const state=JSON.parse((await db.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').bind(battleId).first()).state_json);
   assert.equal(state.commits.B.selection.attackColor,op);assert.equal(state.commits.B.selection.defenseColor,op);
   entries.push({p,battleId,path,own,op});
  }
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),before);
  const ownText='Я готов обсудить факты и ответить за свои слова.';
  for(const [i,e] of entries.entries()){
   const body=color=>JSON.stringify({commandId:'adjacent-commit-'+color,selection:{attackColor:color,defenseColor:color,attackType:'N',defenseType:'S',role:'citizen'},textIntent:{attack:{offerId:'attack_N',finalText:ownText},defense:{offerId:'defense_S'}}});
   const wrong=await req(e.p,16+i,'POST',e.path+'/commit',body(e.op));assert.ok(wrong.status>=400);
   const committed=await req(e.p,18+i,'POST',e.path+'/commit',body(e.own));assert.equal(committed.status,200,await committed.clone().text());
   const vote=await db.prepare('SELECT v.vote_id,d.deadline_at_ms,d.quorum,d.status FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?').bind(e.battleId).first();assert.equal(vote.quorum,7);assert.equal(vote.status,'open');e.vote=vote;
  }
  clock=Math.max(...entries.map(e=>e.vote.deadline_at_ms))+1;Date.now=()=>clock;await app.scheduled({});
  const saved=await readOrdinaryProgressSnapshot(db);assert.equal(saved.snapshot.settled.length,2);assert.equal(saved.snapshot.players.reduce((s,p)=>s+p.points,0),before.snapshot.players.reduce((s,p)=>s+p.points,0));
  for(const [i,e] of entries.entries()){
   const vote=await db.prepare('SELECT status,human_count,npc_count,count_a,count_b,final_choice FROM gameplay_social_vote_deadlines WHERE vote_id=?').bind(e.vote.vote_id).first();assert.equal(vote.status,'closed');assert.equal(vote.human_count,0);assert.equal(vote.npc_count,7);assert.equal(vote.count_a+vote.count_b,7);
   const final=await (await req(e.p,20+i,'GET',e.path)).json();assert.equal(final.phase,'final');assert.equal(final.recognizedOutcome,vote.final_choice+'_WIN');assert.equal(final.committedTexts.A.attack.text,ownText);
  }
  await app.scheduled({});assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
  console.log(process.env.ORDINARY_PLAYER_NPC_ENTRY_D1==='1'?'ORDINARY_ADJACENT_WEAKER_NPC_OUTGOING_D1_PASS':'ORDINARY_ADJACENT_WEAKER_NPC_OUTGOING_SQLITE_PASS');
 }finally{Date.now=realNow;await dispose();}
});

test('ordinary own history binds native provenance across territory move and D1 reopen',{skip:process.env.ORDINARY_PLAYER_NPC_ENTRY_D1!=='1'},async()=>{
 assert.equal(process.env.ORDINARY_PLAYER_NPC_ENTRY_D1,'1','Native local D1 only');
 const {db,dispose,reopen}=await openNpcEntryFixture(true,true,true);
 try{
  const {createOrdinaryStagingCompositionDraft}=await import('../src/ordinary-progress/ordinary-staging-composition-draft.mjs');
  const {npcNames}=await import('../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs');
  await import('../../docs/conflict/tactical-resolver.js');await import('../../docs/conflict/tactical-lifecycle.js');
  const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
  const box={Game:{}};box.window=box;vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  let clock=Date.now()+1000,nonce=300;
  const a=await insertFictionalProfileSession(db,{personId:'fictional_history_owner',tag:'history_owner',now:clock,origin});
  const roster=Object.keys(npcNames).map(id=>({id,role:'crowd',npc:true}));
  for(const npc of roster)await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,1)").bind(npc.id).run();
  for(const id of ['worldBank','sink','crowd_pool'])await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id).run();
  const config=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8')).config;
  const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
  const make=()=>createOrdinaryStagingCompositionDraft({env,fixturePeople:[{personId:a.personId,displayName:'Fictional History Owner',role:'citizen'},{personId:'fictional_unused_history_peer',displayName:'Fictional Unused Peer',role:'citizen'}],now:()=>clock,
   checkPair:box.Game.OrdinaryTerritory.checkPair,isOrdinaryPairAvailable:()=>false,namedJudgeRoster:roster,config,playerNpcDraft:true,playerNpcReadyDraft:true,playerNpcVoteDraft:true,
   pickNpcReady:values=>values.includes('N')?'N':'C',buildGenesis({participants,createdAt}){const r=lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+60000});return r.ok?r.state:null;}});
  let app=make();
  const request=async(method,path,body)=>app.fetch(await signedProfileFixtureRequest(a,{n:nonce++,now:clock,origin,method,path,body}));
  const send=async(method,path,value,status)=>{const r=await request(method,path,value===undefined?undefined:JSON.stringify(value));assert.equal(r.status,status,await r.clone().text());return r.json();};
  await send('POST','/v1/ordinary-profile',{action:'enter'},200);
  const makeBody=(npc,op)=>({opponentActorId:npc,clientOperationId:op});
  const directCreate=makeBody('npc_weak','history-direct'),drawCreate=makeBody('npc_hot','history-draw');
  const {battleId:directId}=await send('POST','/v1/battles',directCreate,201),directPath='/v1/battles/'+directId;
  clock=Date.now()+1000;
  const directCommit={commandId:'history-direct-commit',selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'citizen'},textIntent:{attack:{offerId:'attack_N'},defense:{offerId:'defense_S'}}};
  await send('POST',directPath+'/commit',directCommit,200);
  const directFinal=await send('GET',directPath,undefined,200);assert.equal(directFinal.phase,'final');assert.equal(directFinal.recognizedOutcome,'A_WIN');
  const first=await db.prepare("SELECT r.battle_version,r.recognized_outcome,s.territory_id,f.created_at_ms,f.event_id FROM ordinary_draft_result r JOIN ordinary_draft_battle_scope s ON s.battle_id=r.battle_id JOIN gameplay_event_outbox f ON f.battle_id=r.battle_id AND f.version=r.battle_version AND f.event_type='battle.finalized' WHERE r.battle_id=?").bind(directId).first();
  assert.equal(first.territory_id,'pond');assert.equal(first.event_id,directId+':final');assert.equal(first.recognized_outcome,'A_WIN');
  clock+=1000;
  const moved=await send('POST','/v1/ordinary-profile',{action:'move-territory',territoryId:'yard'},200);assert.equal(moved.ordinaryTerritoryId,'yard');
  const {battleId:drawId}=await send('POST','/v1/battles',drawCreate,201),drawPath='/v1/battles/'+drawId;assert.notEqual(drawId,directId);
  clock+=1000;
  const drawCommit={commandId:'history-draw-commit',selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'C',role:'citizen'},textIntent:{attack:{offerId:'attack_N'},defense:{offerId:'defense_C'}}};
  await send('POST',drawPath+'/commit',drawCommit,200);
  const waiting=await db.prepare('SELECT v.vote_id,d.deadline_at_ms,d.quorum,d.status FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?').bind(drawId).first();
  assert.equal(waiting.status,'open');assert.equal(waiting.quorum,7);
  clock=waiting.deadline_at_ms+1;app=make();await app.scheduled({});
  const closed=await db.prepare('SELECT status,final_choice,npc_count,human_count,closed_at_ms FROM gameplay_social_vote_deadlines WHERE vote_id=?').bind(waiting.vote_id).first();
  assert.equal(closed.status,'closed');assert.equal(closed.npc_count,7);assert.equal(closed.human_count,0);
  assert.equal((await db.prepare('SELECT COUNT(DISTINCT ordinary_npc_id) AS n FROM gameplay_social_npc_ballots WHERE vote_id=?').bind(waiting.vote_id).first()).n,7);
  const second=await db.prepare("SELECT r.battle_version,r.recognized_outcome,s.territory_id,f.event_id,rec.vote_id FROM ordinary_draft_result r JOIN ordinary_draft_battle_scope s ON s.battle_id=r.battle_id JOIN gameplay_closed_draw_recognition rec ON rec.battle_id=r.battle_id AND rec.battle_version=r.battle_version LEFT JOIN gameplay_event_outbox f ON f.battle_id=r.battle_id AND f.version=r.battle_version AND f.event_type='battle.finalized' WHERE r.battle_id=?").bind(drawId).first();
  assert.equal(second.territory_id,'yard');assert.equal(second.vote_id,waiting.vote_id);assert.equal(second.recognized_outcome,closed.final_choice+'_WIN');
  assert.notEqual(first.created_at_ms,closed.closed_at_ms);
  const expected=new Map([[directId,{eventId:'ordinary-result:'+directId,battleId:directId,battleVersion:first.battle_version,territoryId:'pond',completedAt:first.created_at_ms,provenance:'native-final-event',voteId:null,nativeFinalEventId:first.event_id,recognizedOutcome:first.recognized_outcome}],
   [drawId,{eventId:'ordinary-result:'+drawId,battleId:drawId,battleVersion:second.battle_version,territoryId:'yard',completedAt:closed.closed_at_ms,provenance:'native-vote-recognition',voteId:waiting.vote_id,nativeFinalEventId:second.event_id??null,recognizedOutcome:second.recognized_outcome}]]);
  const saved=await readOrdinaryProgressSnapshot(db);assert.equal(saved.snapshot.settled.length,2);
  async function checkHistory(){
   const directory=await send('GET','/v1/battles?scope=public',undefined,200);
   const actual=directory.ordinaryHistory;assert.equal(actual.length,2);assert.equal(new Set(actual.map(x=>x.battleId)).size,2);
   for(const fact of actual){const want=expected.get(fact.battleId);assert.ok(want);assert.deepEqual(Object.fromEntries(Object.keys(want).map(k=>[k,fact[k]])),want);}
   assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
   return new Map(actual.map(x=>[x.battleId,x]));
  }
  const facts=await checkHistory();
  await reopen();app=make();
  assert.deepEqual(await checkHistory(),facts);
  // Replay original signed commits; same canonical records, no new payout.
  await send('POST',directPath+'/commit',directCommit,200);await send('POST',drawPath+'/commit',drawCommit,200);
  await app.scheduled({});assert.deepEqual(await checkHistory(),facts);
  console.log('ORDINARY_PLAYER_NPC_HISTORY_PROVENANCE_TERRITORY_REOPEN_D1_PASS');
 }finally{await dispose();}
});
