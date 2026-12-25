import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {initOrdinaryStorageDraft,readOrdinaryStorageDraft,settleOrdinaryStorageDraft} from './fixtures/ordinary-progress/ordinary-storage-draft.local.mjs';
import {projectOrdinaryPlayerProgress} from '../src/ordinary-progress/ordinary-progress-view.local.mjs';
await import('../../docs/conflict/tactical-resolver.js');
await import('../../docs/conflict/tactical-lifecycle.js');
const lifecycle=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const seed=JSON.parse(readFileSync(new URL('./ordinary-new-fictional-world.seed.json',import.meta.url),'utf8'));
const config=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8')).config;
const nowMs=1798000000000,A='fictional_new_citizen',B='npc_weak';
function nativeWin(){
 const battleId='fictional-projection-round';
 let r=lifecycle.createBattle({battleId,deadlineAt:nowMs+60000,participants:{A:{id:A,role:'citizen'},B:{id:B,role:'crowd'}},nowMs});
 assert.ok(r.ok);let state=r.state;
 for(const [type,actor,selection] of [['commit',A,{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'citizen'}],
 ['commit',B,{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'C',role:'crowd'}],['reveal','system',null],['finalize','system',null]]){
  const cmd={type,actorId:actor,participantId:actor==='system'?null:actor,commandId:type+':'+actor,expectedVersion:state.version};
  if(selection)cmd.selection=selection;
  if(type==='finalize'){assert.equal(state.socialOutcome,'NONE');cmd.recognizedOutcome=state.mechanicalOutcome;}
  r=lifecycle.execute(state,cmd,nowMs);assert.ok(r.ok,JSON.stringify(r));state=r.state;
 }
 assert.equal(state.recognizedOutcome,'A_WIN');return state;
}
const readChild=path=>JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('./fixtures/ordinary-progress/ordinary-storage-draft.local.mjs',import.meta.url)),'read-fixture',path],{encoding:'utf8'}));
const own=(snapshot,id)=>{const p=snapshot.players.find(row=>row.actorId===id);return {points:p.points,rep:p.rep,wins:p.wins,influence:p.influence,weekly:{gained:snapshot.localWeekly[id],startAt:snapshot.localWeekStart[id]}};};
// Read-only fixture seam mimics the data-source selection in a future existing
// topbar, not an implemented browser integration. Local field map matches
// ui-core.js: S.me.points/S.rep/S.me.wins/S.me.influence.
// No writes to local state or canonical persisted values.
function indicatorFixture(mode,canonical,local){
 if(mode==='server-owned')return canonical.kind==='available'?canonical.progress:null;
 return {points:local.me.points,rep:local.rep,wins:local.me.wins,influence:local.me.influence};
}
test('ordinary persisted progress projection is selected for server-owned display without touching local values',()=>{
 const dir=mkdtempSync(join(tmpdir(),'ordinary-progress-view-')),path=join(dir,'fictional.sqlite');
 try{
  initOrdinaryStorageDraft(path,seed);
  const state=nativeWin(),applied=settleOrdinaryStorageDraft(path,state,null,{...config,nowMs});
  assert.equal(applied.kind,'saved');
  const reopened=readChild(path),snapshot=reopened.snapshot;
  assert.deepEqual(reopened,readOrdinaryStorageDraft(path));assert.equal(reopened.results[0].winnerId,A);
  const a=projectOrdinaryPlayerProgress(snapshot,A),b=projectOrdinaryPlayerProgress(snapshot,B);
  assert.deepEqual(a,{kind:'available',progress:own(snapshot,A)});assert.deepEqual(b,{kind:'available',progress:own(snapshot,B)});
  assert.equal(a.progress.points,12);assert.equal(a.progress.rep,1);assert.equal(a.progress.wins,1);
  assert.equal(b.progress.points,8);assert.equal(b.progress.rep,0);assert.equal(b.progress.influence,1);
  const local={me:{points:10,wins:0,influence:0},rep:0},unchanged=structuredClone(local);
  assert.deepEqual(indicatorFixture('ordinary-local',a,local),{points:10,rep:0,wins:0,influence:0});
  assert.deepEqual(indicatorFixture('server-owned',a,local),a.progress);
  assert.deepEqual(indicatorFixture('server-owned',b,local),b.progress);
  const unknown=projectOrdinaryPlayerProgress(snapshot,'fictional_unknown');
  assert.deepEqual(unknown,{kind:'unavailable'});assert.equal(indicatorFixture('server-owned',unknown,local),null);
  assert.deepEqual(projectOrdinaryPlayerProgress(snapshot,'crowd_pool'),{kind:'unavailable'});
  const partial=structuredClone(snapshot);delete partial.players.find(row=>row.actorId===A).rep;
  assert.deepEqual(projectOrdinaryPlayerProgress(partial,A),{kind:'unavailable'});
  const duplicate=structuredClone(snapshot);duplicate.players.push({...duplicate.players[0]});
  assert.deepEqual(projectOrdinaryPlayerProgress(duplicate,A),{kind:'unavailable'});
  const legacy=structuredClone(snapshot);delete legacy.localWeekStart[A];
  assert.deepEqual(projectOrdinaryPlayerProgress(legacy,A),{kind:'available',progress:{...a.progress,weekly:null}});
  assert.deepEqual(local,unchanged);assert.deepEqual(readChild(path),reopened);
  console.log('OWN_ORDINARY_READ_MODEL_FROM_REOPENED_NATIVE_RESULT',JSON.stringify({A:a.progress,B:b.progress,unknown:unknown.kind,local:unchanged}));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
