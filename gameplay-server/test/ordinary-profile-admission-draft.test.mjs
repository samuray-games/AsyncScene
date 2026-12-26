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

async function openNpcEntryFixture(){
 if(process.env.ORDINARY_PLAYER_NPC_ENTRY_D1!=='1'){
  const {db,sql}=open();return {db,dispose:()=>sql.close()};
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
  proxy=await getPlatformProxy({configPath:cfg,persist:false,remoteBindings:false});const db=proxy.env.DB;
  const files=[...readdirSync(new URL('../migrations/',import.meta.url)).sort().map(f=>new URL('../migrations/'+f,import.meta.url)),
   new URL('../production/identity-session-schema.sql',import.meta.url),
   ...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql'].map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url))];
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
  return {db,async dispose(){await proxy.dispose();rmSync(dir,{recursive:true,force:true});}};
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
