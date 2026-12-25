import {DatabaseSync} from 'node:sqlite';
import {readdirSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createOrdinaryNetworkEntry} from '../src/ordinary-progress/ordinary-network-entry.mjs';
import {readOrdinaryProgressSnapshot} from '../src/ordinary-progress/ordinary-progress-store.mjs';
import {createOrdinaryScopedBattlePersistence} from '../src/ordinary-progress/ordinary-scoped-battle-persistence.mjs';
await import('../../docs/conflict/tactical-resolver.js');
await import('../../docs/conflict/tactical-lifecycle.js');
const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const {config}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
const sqlite=new DatabaseSync(':memory:');
const now=1798000000000;
const migrationDir=new URL('../migrations/',import.meta.url);
try {
 for(const f of readdirSync(migrationDir).sort()) sqlite.exec(readFileSync(new URL(f,migrationDir),'utf8'));
 const schema=()=>sqlite.prepare("SELECT name,type,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
 const beforeSchema=schema();
 for(const name of ['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql'])sqlite.exec(readFileSync(new URL('./fixtures/ordinary-progress/'+name,import.meta.url),'utf8'));
 sqlite.exec(readFileSync(new URL('./fixtures/ordinary-progress/ordinary-battle-scope-proposed.sql',import.meta.url),'utf8'));
 assert.deepEqual(schema().filter(x=>!x.name.startsWith('ordinary_draft_')),beforeSchema);
 function bind(sql,args=[]){return {sql,args,bind(...v){return bind(sql,v)},run(){const r=sqlite.prepare(sql).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},all(){return {success:true,results:sqlite.prepare(sql).all(...args).map(row=>({...row}))}},first(){const r=sqlite.prepare(sql).get(...args);return r?{...r}:null}}}
 const db={prepare(sql){return bind(sql)},async batch(stmts){sqlite.exec('BEGIN');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.sql)?s.all():s.run());sqlite.exec('COMMIT');return out}catch(e){sqlite.exec('ROLLBACK');throw e}}};
 const personA='a2000000-0000-4000-8000-000000000001',personB='a2000000-0000-4000-8000-000000000002';
 const a=createOrdinaryNetworkEntry(db,{personId:personA}),b=createOrdinaryNetworkEntry(db,{personId:personB});
 const A=(await a.enterNewOrdinaryProfile()).profile.actorId,B=(await b.enterNewOrdinaryProfile()).profile.actorId;
 const rawPersonState=process.env.ORDINARY_NATIVE_PERSON_STATE==='1';
 const nativeA=rawPersonState?personA:A,nativeB=rawPersonState?personB:B;
 const persistence=createOrdinaryScopedBattlePersistence(db,config);
 for(const id of [personA,personB]) await db.prepare('INSERT INTO gameplay_persons(person_id,created_at_ms) VALUES (?,?)').bind(id,now).run();
 const initial=await readOrdinaryProgressSnapshot(db);
 function create(id,first=nativeA,second=nativeB){const result=lc.createBattle({battleId:id,deadlineAt:now+60000,createdAt:now,participants:{A:{id:first,role:'citizen'},B:{id:second,role:'citizen'}}});assert.ok(result.ok);return result.state;}
 // Actual existing native genesis SQL on a disposable test DB; the
 // remaining participant moves are native lifecycle fixture states, not HTTP.
 function nativeGenesis(s){return [db.prepare('INSERT INTO gameplay_create_battle (battle_id,initial_state_json,creation_event_json,trusted_now_ms) VALUES (?,?,?,?)').bind(s.battleId,JSON.stringify(s),JSON.stringify(s.events[0]),now),db.prepare('INSERT INTO gameplay_battle_persons (battle_id,side,person_id) VALUES (?,?,?)').bind(s.battleId,'A',personA),db.prepare('INSERT INTO gameplay_battle_persons (battle_id,side,person_id) VALUES (?,?,?)').bind(s.battleId,'B',personB)];}
 async function assertGenesis(s){const row=await db.prepare('SELECT phase,version FROM gameplay_battles WHERE battle_id=?').bind(s.battleId).first();assert.deepEqual(row,{phase:'created',version:0});const count=await db.prepare('SELECT COUNT(*) AS n FROM gameplay_battle_persons WHERE battle_id=?').bind(s.battleId).first();assert.equal(count.n,2);const people=await db.prepare('SELECT side,person_id FROM gameplay_battle_persons WHERE battle_id=? ORDER BY side').bind(s.battleId).all();assert.deepEqual(people.results,[{side:'A',person_id:personA},{side:'B',person_id:personB}]);const outbox=await db.prepare('SELECT COUNT(*) AS n FROM gameplay_event_outbox WHERE battle_id=?').bind(s.battleId).first();assert.equal(outbox.n,1);}
 function final(s){
  for(const [type,actor,selection] of [['commit',s.participants.A.id,{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'citizen'}],['commit',s.participants.B.id,{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'C',role:'citizen'}],['reveal','system',null],['finalize','system',null]]){
   const cmd={type,actorId:actor,participantId:actor==='system'?null:actor,commandId:type+':'+actor,expectedVersion:s.version};
   if(selection)cmd.selection=selection;
   if(type==='finalize'){assert.equal(s.socialOutcome,'NONE');cmd.recognizedOutcome=s.mechanicalOutcome;}
   const r=lc.execute(s,cmd,now);assert.ok(r.ok,JSON.stringify(r));s=r.state;
  }
  assert.equal(s.recognizedOutcome,'A_WIN');return s;
 }
 function write(s){return db.prepare('UPDATE gameplay_battles SET version=?,phase=?,state_json=?,updated_at_ms=? WHERE battle_id=?').bind(s.version,s.phase,JSON.stringify(s),now,s.battleId);}
 const old=create('a1000000-0000-4000-8000-000000000001');await db.batch(nativeGenesis(old));await assertGenesis(old);
 const oldFinal=final(old);await persistence.runNativeTransition(write(oldFinal),oldFinal,now);
 assert.deepEqual(await readOrdinaryProgressSnapshot(db),initial);
 assert.equal((await db.prepare('SELECT phase FROM gameplay_battles WHERE battle_id=?').bind(oldFinal.battleId).first()).phase,'final');
 const newBattle=create('a1000000-0000-4000-8000-000000000002');
 await persistence.runOrdinaryCreation(nativeGenesis(newBattle),newBattle);await assertGenesis(newBattle);
 assert.ok(await db.prepare('SELECT battle_id FROM ordinary_draft_battle_scope WHERE battle_id=?').bind(newBattle.battleId).first());
 const state=final(newBattle);await persistence.runNativeTransition(write(state),state,now);
 const saved=await readOrdinaryProgressSnapshot(db);
 assert.equal(saved.revision,initial.revision+1);
 assert.equal(saved.snapshot.settled.length,1);assert.equal(saved.snapshot.settled[0],state.battleId);
 const winner=(await a.readOwnOrdinaryProfile()).ordinaryProgress.progress;
 const loser=(await b.readOwnOrdinaryProfile()).ordinaryProgress.progress;
 assert.equal(winner.points,12);assert.equal(loser.points,8);assert.equal(winner.wins,1);
 assert.equal(winner.weekly.startAt,now);
 await persistence.runNativeTransition(write(state),state,now+1000);
 assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
 assert.equal((await db.prepare('SELECT phase FROM gameplay_battles WHERE battle_id=?').bind(state.battleId).first()).phase,'final');
 const nativeSaved=JSON.parse((await db.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').bind(state.battleId).first()).state_json);
 assert.equal(nativeSaved.participants.A.id,nativeA);assert.equal(nativeSaved.participants.B.id,nativeB);
 assert.equal((await db.prepare('SELECT winner_id FROM ordinary_draft_result WHERE battle_id=?').bind(state.battleId).first()).winner_id,A);
 assert.ok(saved.snapshot.players.every(p=>![personA,personB].includes(p.actorId)));
 if(rawPersonState){
  const mismatched=create('a1000000-0000-4000-8000-000000000004',personB,personA);
  await persistence.runOrdinaryCreation(nativeGenesis(mismatched),mismatched);
  const invalid=final(mismatched);
  await assert.rejects(persistence.runNativeTransition(write(invalid),invalid,now),/Ordinary citizen side binding mismatch/);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
  await assertGenesis(mismatched);
  console.log('ORDINARY_NATIVE_PERSON_ACCOUNTING_DIRECT_PASS');
 }
 console.log('ORDINARY_SCOPE_DRAFT_FIXTURE',JSON.stringify({oldFinal:oldFinal.recognizedOutcome,oldAccountingUnchanged:true,nativeGenesis:true,separateOrdinaryProgress:true,nativePersonState:rawPersonState,distinctGameActorsAndPersons:!rawPersonState,previousSchemaObjects:beforeSchema.length,newFinal:state.recognizedOutcome,winner,loser,receiptCount:saved.snapshot.settled.length,revision:saved.revision}));
}finally{sqlite.close()}
