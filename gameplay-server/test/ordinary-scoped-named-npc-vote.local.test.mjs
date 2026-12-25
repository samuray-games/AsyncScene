// Positive NPC-only test of existing native Worker scheduler on an ephemeral
// SQLite fixture. No network requests, auth changes, real data or live deploy.
// Participants' moves are prepared by the actual game lifecycle in the fixture.
import { DatabaseSync } from 'node:sqlite';
import {readdirSync,readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {ordinaryCharacterJudgeIds} from '../src/ordinary-progress/ordinary-npc-style-judges.local.mjs';
import { createGameplayWorker } from '../src/worker.js';
import { registerScopedOrdinaryFixture } from '../src/ordinary-progress/ordinary-joint-draft.local.mjs';
import { createOrdinaryNetworkEntry } from '../src/ordinary-progress/ordinary-network-entry.mjs';
import { readOrdinaryProgressSnapshot } from '../src/ordinary-progress/ordinary-progress-store.mjs';
import { createOrdinaryScopedBattlePersistence } from '../src/ordinary-progress/ordinary-scoped-battle-persistence.mjs';
const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const {config}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
import {createOrdinaryProfileAdmissionDraft} from '../src/ordinary-progress/ordinary-profile-admission-draft.mjs';
import {insertFictionalProfileSession,signedProfileFixtureRequest} from './fixtures/ordinary-progress/ordinary-profile-signing-fixture.mjs';
const signedAdmission=process.env.ORDINARY_SIGNED_ADMISSION==='1';
const useD1=process.env.ORDINARY_NAMED_WORKERD==='1';
const insufficient=process.env.ORDINARY_NAMED_INSUFFICIENT==='1';
const paidPersonal=process.env.ORDINARY_PAID_PERSONAL==='1';
const paidFault=process.env.ORDINARY_PAID_PERSONAL_FAULT==='1';
const sqlite=useD1?null:new DatabaseSync(':memory:');
let platform=null,tmp=null;
let clock=Date.now();const initialNow=clock;
const migrations=new URL('../migrations/',import.meta.url);
try{
 const files=[...readdirSync(migrations).sort().map(f=>new URL(f,migrations)),
 ...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-named-judge-fixture.sql'].map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url))];
 if(signedAdmission)files.push(new URL('../production/identity-session-schema.sql',import.meta.url),new URL('./fixtures/ordinary-progress/ordinary-profile-admission-draft.sql',import.meta.url));
 function bind(sql,args=[]){return {sql,args,bind(...v){return bind(sql,v)},run(){const r=sqlite.prepare(sql).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},all(){return {success:true,results:sqlite.prepare(sql).all(...args).map(row=>({...row}))}},first(){const r=sqlite.prepare(sql).get(...args);return r?{...r}:null}}}
 let db;
 if(useD1){
  const {getPlatformProxy}=await import('wrangler');
  tmp=mkdtempSync(join(tmpdir(),'ordinary-named-d1-'));
  const configPath=join(tmp,'wrangler.json');
  writeFileSync(join(tmp,'fixture.mjs'),'export default {fetch(){return new Response("disposable ordinary named fixture")}};');
  writeFileSync(configPath,JSON.stringify({name:'ordinary-named-judge-fixture',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-named-judges',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
  platform=await getPlatformProxy({configPath,persist:false});
  db=platform.env.DB;
  // Use sqlite's parser only to split complete statements (including trigger bodies).
  // D1 executes every unchanged migration statement on a disposable local instance.
  for(const file of files){
   const sql=readFileSync(file,'utf8');
   const statements=JSON.parse(execFileSync('python3',['-c',`import sys,sqlite3,json
buffer=''; out=[]
for line in sys.stdin:
 for char in line:
  buffer+=char
  if char==';' and sqlite3.complete_statement(buffer):
   out.append(buffer);buffer=''
if buffer.strip() and not all(x.strip().startswith('--') or not x.strip() for x in buffer.splitlines()):raise ValueError("incomplete SQL")
print(json.dumps(out))
`],{input:sql,encoding:'utf8'}));
   for(const statement of statements){
    const effective=statement.replace(/^\s*(?:--[^\n]*\n\s*)*/,'').trim();
    // D1 has foreign key checks enabled by default; no change to this constraint.
    if(/^PRAGMA foreign_keys\s*=\s*ON\s*;$/i.test(effective))continue;
    await db.prepare(statement).run();
   }
  }
 }else{
  for(const file of files)sqlite.exec(readFileSync(file,'utf8'));
  db={prepare(sql){return bind(sql)},async batch(stmts){sqlite.exec('BEGIN');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.sql)?s.all():s.run());sqlite.exec('COMMIT');return out}catch(e){sqlite.exec('ROLLBACK');throw e}}};
 }
 const personA='a2000000-0000-4000-8000-000000000001',personB='a2000000-0000-4000-8000-000000000002';
 const a=createOrdinaryNetworkEntry(db,{personId:personA}),b=createOrdinaryNetworkEntry(db,{personId:personB});
 let signedOwner=null,sessions=null,sign=null;
 let A,B;
 if(signedAdmission){
  assert.equal(process.env.ORDINARY_NATIVE_PERSON_STATE,'1');
  const origin='https://ordinary-admission.example';
  sessions=await Promise.all([personA,personB].map((personId,i)=>insertFictionalProfileSession(db,{personId,tag:'battle_'+i,now:clock,origin})));
  const eligible=new Map([personA,personB].map((personId,i)=>[personId,{personId,role:'citizen',displayName:'Fictional '+i}]));
  signedOwner=createOrdinaryProfileAdmissionDraft({db,expectedDestinationOrigin:origin,approvedSettings:{maxClockSkewMs:60000,maxBodyBytes:1024},now:()=>clock,resolveOrdinaryAdmission:id=>eligible.get(id)});
  sign=(i,n,method)=>signedProfileFixtureRequest(sessions[i],{n,method,now:clock,origin});
  for(const i of [0,1]){
   assert.equal((await signedOwner.readOwn(await sign(i,1,'GET'))).status,503);
   const response=await signedOwner.enter(await sign(i,2));
   assert.equal(response.status,200);
   assert.equal((await response.json()).ordinaryProgress.progress.points,10);
  }
  A=(await a.readOwnOrdinaryProfile()).actorId;B=(await b.readOwnOrdinaryProfile()).actorId;
 }else{
  A=(await a.enterNewOrdinaryProfile()).profile.actorId;B=(await b.enterNewOrdinaryProfile()).profile.actorId;
 }
 const rawPersonState=process.env.ORDINARY_NATIVE_PERSON_STATE==='1';
 const nativeA=rawPersonState?personA:A,nativeB=rawPersonState?personB:B;
 const persistence=createOrdinaryScopedBattlePersistence(db,config);
 const ctx={Game:{__S:{players:{}},Data:{}},setTimeout:()=>0,console};ctx.window=ctx;vm.createContext(ctx);
 vm.runInContext(readFileSync(new URL('../../AsyncScene/Web/npcs.js',import.meta.url),'utf8'),ctx);
 ctx.Game.NPC.seedPlayers(ctx.Game.__S);const fullRoster=ctx.Game.NPC.getAll();
 const namedJudgeRoster=insufficient&&!paidPersonal?fullRoster.filter(p=>p.role==='crowd').slice(0,6):fullRoster;
 if(paidPersonal){
  const unfunded=new Set(insufficient?fullRoster.filter(p=>p.role==='crowd').slice(0,3).map(p=>p.id):[]);
  const seed=fullRoster.map(p=>db.prepare('INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,?,?,?,?,?)').bind(p.id,p.role,unfunded.has(p.id)?0:p.points,p.rep??0,p.wins??0,p.influence));
  for(const id of paidFault?['worldBank']:['sink','worldBank'])seed.push(db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id));
  await db.batch(seed);
 }
 registerScopedOrdinaryFixture(db,persistence,()=>clock,{namedJudgeRoster,paidPersonal});
 const battleId='a1000000-0000-4000-8000-000000000003';
 let state=lc.createBattle({battleId,createdAt:clock,deadlineAt:clock+600000,participants:{A:{id:nativeA,role:'citizen'},B:{id:nativeB,role:'citizen'}}}).state;
 // Existing native creation statement + both fictional person rows in
 // the same ordinary genesis batch; no HTTP or remote account operation.
 if(!signedAdmission)for(const id of [personA,personB]) await db.prepare('INSERT INTO gameplay_persons(person_id,created_at_ms) VALUES (?,?)').bind(id,clock).run();
 await persistence.runOrdinaryCreation([
   db.prepare('INSERT INTO gameplay_create_battle (battle_id,initial_state_json,creation_event_json,trusted_now_ms) VALUES (?,?,?,?)').bind(battleId,JSON.stringify(state),JSON.stringify(state.events[0]),clock),
   db.prepare('INSERT INTO gameplay_battle_persons (battle_id,side,person_id) VALUES (?,?,?)').bind(battleId,'A',personA),
   db.prepare('INSERT INTO gameplay_battle_persons (battle_id,side,person_id) VALUES (?,?,?)').bind(battleId,'B',personB)
 ],state);
 const genesis=await db.prepare('SELECT version,phase FROM gameplay_battles WHERE battle_id=?').bind(battleId).first();assert.deepEqual(genesis,{version:0,phase:'created'});
 const scope=await db.prepare('SELECT battle_id FROM ordinary_draft_battle_scope WHERE battle_id=?').bind(battleId).first();assert.equal(scope.battle_id,battleId);
 const persons=await db.prepare('SELECT COUNT(*) AS n FROM gameplay_battle_persons WHERE battle_id=?').bind(battleId).first();assert.equal(persons.n,2);
 const people=await db.prepare('SELECT side,person_id FROM gameplay_battle_persons WHERE battle_id=? ORDER BY side').bind(battleId).all();assert.deepEqual(people.results,[{side:'A',person_id:personA},{side:'B',person_id:personB}]);
 for(const id of [nativeA,nativeB]){
  const result=lc.execute(state,{type:'commit',commandId:id+'-move',actorId:id,participantId:id,selection:{attackColor:'y',defenseColor:'y',attackType:id===nativeA?'N':'T',defenseType:id===nativeA?'C':'S',role:'citizen'},expectedVersion:state.version},clock+1);
  assert.ok(result.ok);state=result.state;
 }
 assert.equal(state.phase,'committed');
 await db.prepare('UPDATE gameplay_battles SET version=?,phase=?,state_json=?,updated_at_ms=? WHERE battle_id=?').bind(state.version,state.phase,JSON.stringify(state),clock,battleId).run();
 const worker=createGameplayWorker({voteClosure:{db,now:()=>clock}});
 const env={DB:db,ALLOWED_ORIGIN:'https://fictional.example',ADMIN_CONTROL_TOKEN:'fictional-test-only'.padEnd(32,'_'),COMMIT_WINDOW_MS:'60000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
 await worker.scheduled({},env);
 const vote=await db.prepare('SELECT v.vote_id,v.status,d.deadline_at_ms,d.quorum FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?').bind(battleId).first();
 assert.ok(vote,'existing scheduler must open actual native vote');
 assert.equal(vote.status,'open');assert.equal(vote.quorum,7);
 const preClose=await readOrdinaryProgressSnapshot(db);
 clock=vote.deadline_at_ms+1;
 await worker.scheduled({},env);
 const close=await db.prepare('SELECT status,human_count,npc_count,count_a,count_b,final_choice FROM gameplay_social_vote_deadlines WHERE vote_id=?').bind(vote.vote_id).first();
 if(insufficient||paidFault){
  assert.equal(close.status,'open');assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gameplay_social_npc_ballots WHERE vote_id=?').bind(vote.vote_id).first()).n,0);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),preClose);
  if(paidPersonal)console.log(paidFault?(useD1?'ORDINARY_PAID_PERSONAL_D1_FAULT_PASS':'ORDINARY_PAID_PERSONAL_SQLITE_FAULT_PASS'):(useD1?'ORDINARY_PAID_PERSONAL_D1_INSUFFICIENT_PASS':'ORDINARY_PAID_PERSONAL_SQLITE_INSUFFICIENT_PASS'));
  if(rawPersonState)console.log(useD1?'ORDINARY_NATIVE_PERSON_WORKERD_INSUFFICIENT_PASS':'ORDINARY_NATIVE_PERSON_SQLITE_INSUFFICIENT_PASS');
  console.log(useD1?'ORDINARY_NAMED_WORKERD_INSUFFICIENT_PASS':'ORDINARY_NAMED_SQLITE_INSUFFICIENT_PASS');
 }else{
 assert.equal(close.status,'closed');assert.equal(close.human_count,0);assert.equal(close.npc_count,7);
 const named=await db.prepare('SELECT ordinary_npc_id,ordinary_judge_version,choice FROM gameplay_social_npc_ballots WHERE vote_id=? ORDER BY fixture_slot').bind(vote.vote_id).all();
 assert.equal(named.results.length,7);assert.deepEqual(new Set(named.results.map(r=>r.ordinary_npc_id)),new Set(ordinaryCharacterJudgeIds));
 assert.ok(named.results.every(r=>r.ordinary_judge_version==='ordinary_style_v1'));
 assert.equal(named.results.find(r=>r.ordinary_npc_id==='npc_rin').choice,'A');assert.equal(named.results.find(r=>r.ordinary_npc_id==='npc_meme').choice,'B');
 const saved=await readOrdinaryProgressSnapshot(db);
 const recognized=await db.prepare('SELECT recognized_outcome FROM gameplay_closed_draw_recognition WHERE battle_id=?').bind(battleId).first();
 assert.equal(recognized?.recognized_outcome,close.final_choice+"_WIN");
 const winner=close.final_choice==='A'?a:b,loser=close.final_choice==='A'?b:a;
 const expectedWinner=paidPersonal?15:12,expectedLoser=paidPersonal?7:8;
 assert.equal((await winner.readOwnOrdinaryProfile()).ordinaryProgress.progress.points,expectedWinner);
 assert.equal((await loser.readOwnOrdinaryProfile()).ordinaryProgress.progress.points,expectedLoser);
 assert.equal(saved.snapshot.settled.length,1);assert.equal(saved.snapshot.settled[0],battleId);
 assert.equal(saved.revision,3);
 if(paidPersonal){
  assert.equal(close.final_choice,'B');
  const byId=new Map(saved.snapshot.players.map(p=>[p.actorId,p]));
  for(const row of named.results)assert.equal(byId.get(row.ordinary_npc_id).points,row.choice==='B'?10:9);
  assert.equal(byId.get('crowd:'+battleId).points,0);assert.equal(byId.get('sink').points,0);
  assert.equal(saved.snapshot.players.reduce((n,p)=>n+p.points,0),preClose.snapshot.players.reduce((n,p)=>n+p.points,0));
  const ledger=saved.snapshot.ledger;
  assert.equal(ledger.filter(x=>x.reason==='crowd_vote_cost').length,7);
  assert.equal(ledger.filter(x=>x.reason==='crowd_vote_refund_majority').length,5);
  assert.equal(ledger.filter(x=>x.reason==='crowd_vote_loser_penalty').length,1);
  console.log(useD1?'ORDINARY_PAID_PERSONAL_D1_PASS':'ORDINARY_PAID_PERSONAL_SQLITE_PASS');
 }
 const nativeSaved=JSON.parse((await db.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').bind(battleId).first()).state_json);
 assert.equal(nativeSaved.participants.A.id,nativeA);assert.equal(nativeSaved.participants.B.id,nativeB);
 assert.equal((await db.prepare('SELECT winner_id FROM ordinary_draft_result WHERE battle_id=?').bind(battleId).first()).winner_id,close.final_choice==='A'?A:B);
 assert.ok(saved.snapshot.players.every(p=>![personA,personB].includes(p.actorId)));
 await worker.scheduled({},env);assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
 if(signedAdmission){
  for(const i of [0,1]){
   const expected=([personA,personB][i]=== (close.final_choice==='A'?personA:personB))?expectedWinner:expectedLoser;
   const profileResponse=await signedOwner.readOwn(await sign(i,3,'GET'));
   assert.equal(profileResponse.status,200);const profile=await profileResponse.json();
   assert.equal(profile.actorId,[personA,personB][i]);assert.equal(profile.ordinaryProgress.progress.points,expected);
   const reentered=await signedOwner.enter(await sign(i,4));assert.equal(reentered.status,200);
   assert.deepEqual(await reentered.json(),profile);
  }
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
  console.log(useD1?'ORDINARY_SIGNED_ADMISSION_D1_PASS':'ORDINARY_SIGNED_ADMISSION_SQLITE_PASS');
 }
 assert.deepEqual((await db.prepare('SELECT ordinary_npc_id,ordinary_judge_version,choice FROM gameplay_social_npc_ballots WHERE vote_id=? ORDER BY fixture_slot').bind(vote.vote_id).all()).results,named.results);
 console.log('ORDINARY_NAMED_FIXTURE_ROWS',JSON.stringify(named.results));
 console.log(useD1?'ORDINARY_NAMED_WORKERD_D1_PASS':'ORDINARY_NAMED_SQLITE_PASS');
 if(rawPersonState)console.log(useD1?'ORDINARY_NATIVE_PERSON_WORKERD_PASS':'ORDINARY_NATIVE_PERSON_SQLITE_PASS');
 console.log('ORDINARY_SCOPED_NATIVE_NPC_VOTE',JSON.stringify({nativeGenesis:true,separateOrdinaryProgress:true,nativePersonState:rawPersonState,distinctGameActorsAndPersons:!rawPersonState,nativeVote:close,recognized,revision:saved.revision,receiptCount:saved.snapshot.settled.length,initialNow,clock}));
 }
}finally{
 try{if(platform)await platform.dispose();}finally{if(tmp)rmSync(tmp,{recursive:true,force:true});if(sqlite)sqlite.close();}
}
