// Positive NPC-only test of existing native Worker scheduler on an ephemeral
// SQLite fixture. No network requests, auth changes, real data or live deploy.
// Participants' moves are prepared by the actual game lifecycle in the fixture.
import { DatabaseSync } from 'node:sqlite';
import { readdirSync,readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createGameplayWorker } from '../src/worker.js';
import { registerScopedOrdinaryFixture } from '../src/ordinary-progress/ordinary-joint-draft.local.mjs';
import { createOrdinaryNetworkEntry } from '../src/ordinary-progress/ordinary-network-entry.mjs';
import { readOrdinaryProgressSnapshot } from '../src/ordinary-progress/ordinary-progress-store.mjs';
import { createOrdinaryScopedBattlePersistence } from '../src/ordinary-progress/ordinary-scoped-battle-persistence.mjs';
const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const {config}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
const sqlite=new DatabaseSync(':memory:');
let clock=Date.now();const initialNow=clock;
const migrations=new URL('../migrations/',import.meta.url);
try{
 for(const f of readdirSync(migrations).sort())sqlite.exec(readFileSync(new URL(f,migrations),'utf8'));
 for(const name of ['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql'])sqlite.exec(readFileSync(new URL('./fixtures/ordinary-progress/'+name,import.meta.url),'utf8'));
 sqlite.exec(readFileSync(new URL('./fixtures/ordinary-progress/ordinary-battle-scope-proposed.sql',import.meta.url),'utf8'));
 function bind(sql,args=[]){return {sql,args,bind(...v){return bind(sql,v)},run(){const r=sqlite.prepare(sql).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},all(){return {success:true,results:sqlite.prepare(sql).all(...args).map(row=>({...row}))}},first(){const r=sqlite.prepare(sql).get(...args);return r?{...r}:null}}}
 const db={prepare(sql){return bind(sql)},async batch(stmts){sqlite.exec('BEGIN');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.sql)?s.all():s.run());sqlite.exec('COMMIT');return out}catch(e){sqlite.exec('ROLLBACK');throw e}}};
 const personA='a2000000-0000-4000-8000-000000000001',personB='a2000000-0000-4000-8000-000000000002';
 const a=createOrdinaryNetworkEntry(db,{personId:personA}),b=createOrdinaryNetworkEntry(db,{personId:personB});
 const A=(await a.enterNewOrdinaryProfile()).profile.actorId,B=(await b.enterNewOrdinaryProfile()).profile.actorId;
 const persistence=createOrdinaryScopedBattlePersistence(db,config);
 registerScopedOrdinaryFixture(db,persistence,()=>clock);
 const battleId='a1000000-0000-4000-8000-000000000003';
 let state=lc.createBattle({battleId,createdAt:clock,deadlineAt:clock+600000,participants:{A:{id:A,role:'citizen'},B:{id:B,role:'citizen'}}}).state;
 // Existing native creation statement + both fictional person rows in
 // the same ordinary genesis batch; no HTTP or remote account operation.
 for(const id of [personA,personB]) await db.prepare('INSERT INTO gameplay_persons(person_id,created_at_ms) VALUES (?,?)').bind(id,clock).run();
 await persistence.runOrdinaryCreation([
   db.prepare('INSERT INTO gameplay_create_battle (battle_id,initial_state_json,creation_event_json,trusted_now_ms) VALUES (?,?,?,?)').bind(battleId,JSON.stringify(state),JSON.stringify(state.events[0]),clock),
   db.prepare('INSERT INTO gameplay_battle_persons (battle_id,side,person_id) VALUES (?,?,?)').bind(battleId,'A',personA),
   db.prepare('INSERT INTO gameplay_battle_persons (battle_id,side,person_id) VALUES (?,?,?)').bind(battleId,'B',personB)
 ],state);
 const genesis=await db.prepare('SELECT version,phase FROM gameplay_battles WHERE battle_id=?').bind(battleId).first();assert.deepEqual(genesis,{version:0,phase:'created'});
 const scope=await db.prepare('SELECT battle_id FROM ordinary_draft_battle_scope WHERE battle_id=?').bind(battleId).first();assert.equal(scope.battle_id,battleId);
 const persons=await db.prepare('SELECT COUNT(*) AS n FROM gameplay_battle_persons WHERE battle_id=?').bind(battleId).first();assert.equal(persons.n,2);
 const people=await db.prepare('SELECT side,person_id FROM gameplay_battle_persons WHERE battle_id=? ORDER BY side').bind(battleId).all();assert.deepEqual(people.results,[{side:'A',person_id:personA},{side:'B',person_id:personB}]);
 for(const id of [A,B]){
  const result=lc.execute(state,{type:'commit',commandId:id+'-move',actorId:id,participantId:id,selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'citizen'},expectedVersion:state.version},clock+1);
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
 clock=vote.deadline_at_ms+1;
 await worker.scheduled({},env);
 const close=await db.prepare('SELECT status,human_count,npc_count,count_a,count_b,final_choice FROM gameplay_social_vote_deadlines WHERE vote_id=?').bind(vote.vote_id).first();
 assert.equal(close.status,'closed');assert.equal(close.human_count,0);assert.equal(close.npc_count,7);
 const saved=await readOrdinaryProgressSnapshot(db);
 const recognized=await db.prepare('SELECT recognized_outcome FROM gameplay_closed_draw_recognition WHERE battle_id=?').bind(battleId).first();
 assert.equal(recognized?.recognized_outcome,close.final_choice+"_WIN");
 const winner=close.final_choice==='A'?a:b,loser=close.final_choice==='A'?b:a;
 assert.equal((await winner.readOwnOrdinaryProfile()).ordinaryProgress.progress.points,12);
 assert.equal((await loser.readOwnOrdinaryProfile()).ordinaryProgress.progress.points,8);
 assert.equal(saved.snapshot.settled.length,1);assert.equal(saved.snapshot.settled[0],battleId);
 assert.equal(saved.revision,3);
 await worker.scheduled({},env);assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
 console.log('ORDINARY_SCOPED_NATIVE_NPC_VOTE',JSON.stringify({nativeGenesis:true,distinctGameActorsAndPersons:true,nativeVote:close,recognized,revision:saved.revision,receiptCount:saved.snapshot.settled.length,initialNow,clock}));
}finally{sqlite.close()}
