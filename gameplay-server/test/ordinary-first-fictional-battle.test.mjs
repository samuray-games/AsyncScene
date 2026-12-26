import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {initOrdinaryStorageDraft,readOrdinaryStorageDraft,settleOrdinaryStorageDraft} from './fixtures/ordinary-progress/ordinary-storage-draft.local.mjs';
import {planOrdinaryD1Batch} from '../src/ordinary-progress/ordinary-d1-batch-plan.mjs';
import {isOrdinaryRepEmitter} from '../src/ordinary-progress/ordinary-progress-plan.mjs';
await import('../../docs/conflict/tactical-resolver.js');
await import('../../docs/conflict/tactical-lifecycle.js');
const lifecycle=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const seed=JSON.parse(readFileSync(new URL('./ordinary-new-fictional-world.seed.json',import.meta.url),'utf8'));
const config=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8')).config;
const id='fictional-first-battle',A='fictional_new_citizen',B='npc_weak',nowMs=1798000000000;
const selectionA={attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'citizen'};
const selectionB={attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'C',role:'crowd'};
function nativeResult(){let r=lifecycle.createBattle({battleId:id,deadlineAt:nowMs+60000,participants:{A:{id:A,role:'citizen'},B:{id:B,role:'crowd'}},nowMs});assert.ok(r.ok);let state=r.state;
 for(const [type,actor,selection] of [['commit',A,selectionA],['commit',B,selectionB],['reveal','system',null],['finalize','system',null]]){
 const cmd={type,actorId:actor,participantId:actor==='system'?null:actor,commandId:type+':'+actor,expectedVersion:state.version};
 if(selection)cmd.selection=selection;if(type==='finalize'){assert.equal(state.socialOutcome,'NONE');cmd.recognizedOutcome=state.mechanicalOutcome;}
 r=lifecycle.execute(state,cmd,nowMs);assert.ok(r.ok,JSON.stringify(r));state=r.state;}
 return state;}
const player=(snapshot,id)=>snapshot.players.find(r=>r.actorId===id);
function readState(path){const db=new DatabaseSync(path,{readOnly:true});try{return JSON.parse(db.prepare('SELECT state_json FROM stand_round WHERE battle_id=?').get(id).state_json);}finally{db.close();}}
test('first ordinary citizen battle from canonical fictional seed',()=>{const dir=mkdtempSync(join(tmpdir(),'polemia-first-fictional-')),path=join(dir,'first.sqlite');try{
 initOrdinaryStorageDraft(path,seed);const baseline=readOrdinaryStorageDraft(path);assert.deepEqual(baseline.snapshot,seed);assert.deepEqual(baseline.results,[]);
 const state=nativeResult();assert.equal(state.phase,'final');assert.equal(state.recognizedOutcome,'A_WIN');
 const db=new DatabaseSync(path);try{db.exec('CREATE TABLE stand_round(battle_id TEXT PRIMARY KEY,state_json TEXT NOT NULL)');db.prepare('INSERT INTO stand_round VALUES (?,?)').run(id,JSON.stringify(state));}finally{db.close();}
 const savedState=readState(path);assert.deepEqual(savedState,state);const first=settleOrdinaryStorageDraft(path,savedState,null,{...config,nowMs});assert.equal(first.kind,'saved');
 const after=readOrdinaryStorageDraft(path);assert.deepEqual(after.snapshot,first.snapshot);assert.equal(after.results.length,1);assert.equal(after.results[0].winnerId,A);assert.equal(after.results[0].citizenWinnerId,A);
 assert.equal(player(after.snapshot,A).points,12);assert.equal(player(after.snapshot,B).points,8);assert.equal(player(after.snapshot,A).wins,1);
 assert.equal(player(after.snapshot,A).rep,1);assert.equal(player(after.snapshot,B).rep,0);
 assert.equal(player(after.snapshot,'crowd_pool').rep,1000);assert.equal(player(after.snapshot,'daily_pool').rep,1000);
 assert.deepEqual(after.snapshot.ledger.filter(e=>e.field==='rep').map(({source,receiver,amount,reason})=>({source,receiver,amount,reason})),[{source:'crowd_pool',receiver:A,amount:1,reason:'rep_battle_win_delta'}]);
 assert.equal(player(after.snapshot,A).influence,0);assert.equal(player(after.snapshot,B).influence,1);assert.deepEqual(player(after.snapshot,'npc_sad'),player(seed,'npc_sad'));
 const replay=settleOrdinaryStorageDraft(path,readState(path),null,{...config,nowMs});assert.equal(replay.kind,'replayed');assert.deepEqual(readOrdinaryStorageDraft(path),after);
 console.log('FIRST_ORDINARY_SEED_NATIVE_RESULT',JSON.stringify({phase:savedState.phase,winner:savedState.recognizedOutcome,before:baseline,after,replay:replay.kind}));
 }finally{rmSync(dir,{recursive:true,force:true});}});

test('first native result uses the same emitter semantics in normalized D1 batch plan',()=>{
 const dir=mkdtempSync(join(tmpdir(),'polemia-first-emitter-batch-')),path=join(dir,'fictional.sqlite');
 try{
  initOrdinaryStorageDraft(path,seed);const state=nativeResult();
  const revision=readFileSync(new URL('./fixtures/ordinary-progress/ordinary-d1-revision-draft.sql',import.meta.url),'utf8');
  const db=new DatabaseSync(path);try{
   db.exec(revision);
   const plan=planOrdinaryD1Batch(state,null,readOrdinaryStorageDraft(path).snapshot,0,{...config,nowMs});assert.equal(plan.kind,'planned');
   db.exec('BEGIN IMMEDIATE');try{for(const {sql,args} of plan.steps)db.prepare(sql).run(...args);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
  }finally{db.close();}
  const after=readOrdinaryStorageDraft(path);
  assert.equal(player(after.snapshot,A).points,12);assert.equal(player(after.snapshot,B).points,8);
  assert.equal(player(after.snapshot,A).rep,1);assert.equal(player(after.snapshot,'crowd_pool').rep,1000);assert.equal(player(after.snapshot,'daily_pool').rep,1000);
  assert.deepEqual(after.snapshot.ledger.filter(e=>e.field==='rep').map(({source,receiver,amount,reason})=>({source,receiver,amount,reason})),[{source:'crowd_pool',receiver:A,amount:1,reason:'rep_battle_win_delta'}]);
  assert.equal(after.results.length,1);assert.equal(after.results[0].winnerId,A);
  assert.equal(planOrdinaryD1Batch(state,null,after.snapshot,1,{...config,nowMs}).kind,'replayed');assert.deepEqual(readOrdinaryStorageDraft(path),after);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('REP emitter is source-only and excludes finite daily and points accounts',()=>{
 assert.equal(isOrdinaryRepEmitter('rep_emitter','rep'),true);
 assert.equal(isOrdinaryRepEmitter('crowd_pool','rep'),true);
 assert.equal(isOrdinaryRepEmitter('daily_pool','rep'),false);
 assert.equal(isOrdinaryRepEmitter('crowd_pool','points'),false);
 assert.equal(isOrdinaryRepEmitter(A,'rep'),false);
 // Native loser with nonzero REP pays a penalty into the existing crowd pool.
 // This is a new fictional match with an already confirmed one REP, not a real account.
 const dir=mkdtempSync(join(tmpdir(),'ordinary-penalty-')),path=join(dir,'fictional.sqlite');
 try{
  const seeded=structuredClone(seed);player(seeded,B).rep=1;
  initOrdinaryStorageDraft(path,seeded);const saved=settleOrdinaryStorageDraft(path,nativeResult(),null,{...config,nowMs});
  assert.equal(saved.kind,'saved');
  assert.equal(player(saved.snapshot,A).rep,1);assert.equal(player(saved.snapshot,B).rep,0);
  assert.equal(player(saved.snapshot,'crowd_pool').rep,1001);assert.equal(player(saved.snapshot,'daily_pool').rep,1000);
  assert.equal(saved.snapshot.ledger.filter(e=>e.field==='rep'&&e.receiver==='crowd_pool').length,1);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
