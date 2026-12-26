// Same ordinary local D1 draft owner; all participants are fictional.
// No Worker/real profile or migration. Uses existing normal native lifecycle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync,rmSync,readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { initOrdinaryStorageDraft,readOrdinaryStorageDraft } from './fixtures/ordinary-progress/ordinary-storage-draft.local.mjs';
import { planOrdinaryNewFictionalCitizen,planOrdinaryD1Batch,applyOrdinaryD1Batch } from '../src/ordinary-progress/ordinary-d1-batch-plan.mjs';
await import('../../docs/conflict/tactical-resolver.js');
await import('../../docs/conflict/tactical-lifecycle.js');
const lifecycle=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const seed=JSON.parse(readFileSync(new URL('./ordinary-new-fictional-world.seed.json',import.meta.url),'utf8'));
const config=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8')).config;
const nowMs=1798000000000,A='fictional_new_citizen',C='fictional_second_citizen',B='npc_weak';
const readRevision=path=>{const db=new DatabaseSync(path,{readOnly:true});try{return db.prepare('SELECT revision FROM ordinary_draft_revision WHERE singleton=1').get().revision;}finally{db.close();}};
function binding(path){
 // Existing D1 draft plan applied as one temporary SQLite fixture transaction.
 // This is not actual workerd, nor production integration.
 return {prepare(sql){return{bind(...args){return {sql,args};}}},async batch(steps){
  const db=new DatabaseSync(path);
  try{db.exec('PRAGMA foreign_keys=ON');db.exec('BEGIN IMMEDIATE');try{for(const {sql,args} of steps)db.prepare(sql).run(...args);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}
  finally{db.close();}
 }};
}
function nativeWin(id,citizen){
 const choices=[{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'citizen'},
                {attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'C',role:'crowd'}];
 let r=lifecycle.createBattle({battleId:id,deadlineAt:nowMs+60000,participants:{A:{id:citizen,role:'citizen'},B:{id:B,role:'crowd'}},nowMs});
 assert.ok(r.ok);let state=r.state;
 for(const [type,actor,selection] of [['commit',citizen,choices[0]],['commit',B,choices[1]],['reveal','system',null],['finalize','system',null]]){
  const cmd={type,actorId:actor,participantId:actor==='system'?null:actor,commandId:type+':'+actor,expectedVersion:state.version};
  if(selection)cmd.selection=selection;
  if(type==='finalize'){assert.equal(state.socialOutcome,'NONE');cmd.recognizedOutcome=state.mechanicalOutcome;}
  r=lifecycle.execute(state,cmd,nowMs);assert.ok(r.ok,JSON.stringify(r));state=r.state;
 }
 assert.equal(state.phase,'final');assert.equal(state.recognizedOutcome,'A_WIN');return state;
}
const p=(view,id)=>view.snapshot.players.find(x=>x.actorId===id);
const readChild=path=>JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('./fixtures/ordinary-progress/ordinary-storage-draft.local.mjs',import.meta.url)),'read-fixture',path],{encoding:'utf8'}));

test('incremental fictional citizen uses one native progress owner, re-init after two completed rounds is read-only',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ordinary-new-profile-')),path=join(dir,'world.sqlite');
 try{
  initOrdinaryStorageDraft(path,seed);
  const db=new DatabaseSync(path);try{db.exec(readFileSync(new URL('./fixtures/ordinary-progress/ordinary-d1-revision-draft.sql',import.meta.url),'utf8'));}finally{db.close();}
  const writer=binding(path);
  async function settle(state){
   const view=readOrdinaryStorageDraft(path);
   return applyOrdinaryD1Batch(writer,planOrdinaryD1Batch(state,null,view.snapshot,readRevision(path),{...config,nowMs}));
  }
  async function initialize(id){
   const view=readOrdinaryStorageDraft(path),revision=readRevision(path);
   return applyOrdinaryD1Batch(writer,planOrdinaryNewFictionalCitizen(view.snapshot,revision,id));
  }
  const round1=nativeWin('fictional_existing_first',A);assert.equal(await settle(round1),'saved');
  const before=readOrdinaryStorageDraft(path);assert.equal(readRevision(path),1);assert.equal(p(before,A).points,12);assert.equal(p(before,A).rep,1);
  // Incremental admission happens after an actual previous result, not on an empty world.
  assert.equal(await initialize(C),'saved');
  const admitted=readOrdinaryStorageDraft(path);assert.equal(readRevision(path),2);
  assert.deepEqual(admitted,{snapshot:{...before.snapshot,
   players:[...before.snapshot.players,{actorId:C,role:'citizen',points:10,rep:0,wins:0,influence:0}],
   localWeekly:{...before.snapshot.localWeekly,[C]:0},
   localWeekStart:{...before.snapshot.localWeekStart,[C]:0},
   localWinAwards:{...before.snapshot.localWinAwards,[C]:[]}},results:before.results});
  assert.deepEqual(readChild(path),admitted);
  assert.equal(await initialize(C),'already_present');assert.equal(readRevision(path),2);assert.deepEqual(readOrdinaryStorageDraft(path),admitted);
  const round2=nativeWin('fictional_second_first',C);assert.equal(await settle(round2),'saved');
  const after=readOrdinaryStorageDraft(path);assert.equal(readRevision(path),3);
  assert.equal(p(after,C).points,12);assert.equal(p(after,C).rep,1);assert.equal(p(after,C).wins,1);
  assert.deepEqual(p(after,A),p(before,A));assert.deepEqual(after.snapshot.ledger.slice(0,before.snapshot.ledger.length),before.snapshot.ledger);
  assert.deepEqual(after.results[0],before.results[0]);assert.equal(after.results.length,2);assert.equal(p(after,'crowd_pool').rep,1000);
  assert.deepEqual(readChild(path),after);
  assert.equal(await initialize(A),'already_present');assert.equal(await initialize(C),'already_present');
  assert.equal(await settle(round2),'replayed');assert.equal(readRevision(path),3);assert.deepEqual(readChild(path),after);
  assert.equal(after.snapshot.players.filter(x=>x.actorId===C).length,1);
  console.log('INCREMENTAL_FICTIONAL_CITIZEN_NATIVE_WIN_PRESERVED',JSON.stringify({created:p(admitted,C),after:p(after,C),prior:p(after,A),revision:readRevision(path),resultCount:after.results.length,ledgerCount:after.snapshot.ledger.length}));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
