// Test environment only. One disposable ordinary world and fixed fictional own
// profile per caller. Uses exact existing native lifecycle + normalized storage.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {initOrdinaryStorageDraft,readOrdinaryStorageDraft,settleOrdinaryStorageDraft} from '../gameplay-server/test/fixtures/ordinary-progress/ordinary-storage-draft.local.mjs';
import {projectOrdinaryPlayerProgress} from '../gameplay-server/src/ordinary-progress/ordinary-progress-view.local.mjs';
await import('../docs/conflict/tactical-resolver.js');
await import('../docs/conflict/tactical-lifecycle.js');
const lifecycle=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const seed=JSON.parse(readFileSync(new URL('../gameplay-server/test/ordinary-new-fictional-world.seed.json',import.meta.url),'utf8'));
const config=JSON.parse(readFileSync(new URL('../gameplay-server/test/ordinary-progress-plan-fictional.json',import.meta.url),'utf8')).config;
const nowMs=1798000000000,A='fictional_new_citizen',B='npc_weak';
function nativeWin(){
 const battleId='fictional-topbar-progress-round';
 let r=lifecycle.createBattle({battleId,deadlineAt:nowMs+60000,participants:{A:{id:A,role:'citizen'},B:{id:B,role:'crowd'}},nowMs});assert.ok(r.ok);let state=r.state;
 for(const [type,actor,selection] of [['commit',A,{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'citizen'}],['commit',B,{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'C',role:'crowd'}],['reveal','system',null],['finalize','system',null]]){
  const cmd={type,actorId:actor,participantId:actor==='system'?null:actor,commandId:type+':'+actor,expectedVersion:state.version};if(selection)cmd.selection=selection;
  if(type==='finalize'){assert.equal(state.socialOutcome,'NONE');cmd.recognizedOutcome=state.mechanicalOutcome;}
  r=lifecycle.execute(state,cmd,nowMs);assert.ok(r.ok);state=r.state;
 }
 assert.equal(state.phase,'final');assert.equal(state.recognizedOutcome,'A_WIN');return state;
}
export function openFictionalProgressFixture(side){
 assert.ok(['A','B'].includes(side));const actorId=side==='A'?A:B;
 const dir=mkdtempSync(join(tmpdir(),'fictional-own-progress-')),file=join(dir,'ordinary.sqlite');
 initOrdinaryStorageDraft(file,seed);let online=true;
 return Object.freeze({
  read:()=>readOrdinaryStorageDraft(file),
  settle:()=>settleOrdinaryStorageDraft(file,nativeWin(),null,{...config,nowMs}),
  setAvailable:value=>{online=value===true;},
  close:()=>rmSync(dir,{recursive:true,force:true}),
  // Sole test-only read response. Fictional actor fixed in closure; no user
  // supplied ID or account selection; no database changes from a read.
  respond(req,res){
   if(req.method!=='GET'||req.url!=='/__fictional-own-progress')return false;
   res.writeHead(online?200:503,{'Content-Type':'application/json','Cache-Control':'no-store'});
   res.end(JSON.stringify(online?projectOrdinaryPlayerProgress(readOrdinaryStorageDraft(file).snapshot,actorId):{kind:'unavailable'}));return true;
  }
 });
}
