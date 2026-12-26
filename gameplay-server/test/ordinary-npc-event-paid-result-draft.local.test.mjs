import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {planOrdinaryNpcEventPaidResult} from '../src/ordinary-progress/ordinary-npc-event-paid-result-draft.mjs';
await import('../../docs/conflict/tactical-resolver.js');
await import('../../docs/conflict/tactical-lifecycle.js');
const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const names=['npc_rin','npc_weak','npc_meme','npc_sad','npc_hot','npc_veteran','npc_troll','npc_yuna','npc_queen'];
const at=1798000000000,id='c1000000-0000-4000-8000-000000000001';
let state=lc.createBattle({battleId:id,createdAt:at,deadlineAt:at+3600000,participants:{A:{id:names[0],role:'crowd'},B:{id:names[1],role:'crowd'}}}).state;
for(const actorId of names.slice(0,2)){
 const r=lc.execute(state,{type:'commit',actorId,participantId:actorId,commandId:actorId,expectedVersion:state.version,selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'crowd'}},at);
 assert.ok(r.ok);state=r.state;
}
const r=lc.execute(state,{type:'reveal',actorId:'system',commandId:id+':reveal',expectedVersion:state.version},at);
assert.ok(r.ok);state=r.state;assert.equal(state.mechanicalOutcome,'DRAW');
const config={...JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8')).config,nowMs:at};
function previous(bank){
 return {players:names.map((actorId,i)=>({actorId,role:'crowd',points:i===2?25:10,rep:3,wins:0,influence:0})).concat([{actorId:'worldBank',role:'fixture-pool',points:bank,rep:0,wins:0,influence:0}]),
 ledger:[],settled:[],localWeekly:{},localWeekStart:{},localWinAwards:{},localRecognizedWins:{}};
}
const votes=winner=>names.slice(2).map((npcId,i)=>({npcId,choice:i<4?winner:winner==='A'?'B':'A'}));
const recorded=winner=>({battleId:id,version:state.version,phase:'final',recognizedOutcome:winner+'_WIN'});
for(const bank of [0,19,20])for(const winner of ['A','B']){
 const p=previous(bank),before=structuredClone(p);
 const x=planOrdinaryNpcEventPaidResult(state,recorded(winner),p,config,votes(winner));
 assert.equal(x.kind,'planned');assert.deepEqual(p,before);
 assert.equal(x.receipts.length,7);
 assert.deepEqual(x.receipts[0],{npcId:names[2],side:winner,gross:2,tax:bank<20?1:0,net:bank<20?1:2});
 const l=x.result.nativeLog,firstBattle=l.findIndex(e=>e.reason==='battle_win_take');
 assert.ok(firstBattle>0);
 assert.equal(l.filter(e=>e.reason==='rep_crowd_vote_participation').length,7);
 assert.equal(l.filter(e=>e.reason==='rep_crowd_vote_majority').length,4);
 assert.equal(l.filter(e=>e.reason==='rep_crowd_vote_minority').length,3);
 assert.ok(l.slice(firstBattle).every(e=>!e.reason.startsWith('crowd_vote_')&&!e.reason.startsWith('rep_crowd_vote_')));
 assert.ok(!l.some(e=>['crowd_vote_pool_init','crowd_vote_loser_penalty','crowd_vote_remainder_win'].includes(e.reason)));
 const pool=x.result.newCrowdPool;
 assert.equal(l.reduce((n,e)=>n+(e.targetId===pool?e.amount:0)-(e.sourceId===pool?e.amount:0),0),0);
 assert.equal(l.find(e=>e.reason==='battle_win_take').targetId,winner==='A'?names[0]:names[1]);
 if(bank===19&&winner==='A')assert.deepEqual(x.result.nativeProgress.map(r=>[r.actorId,r.points,r.rep]),[[names[0],14,4],[names[1],9,2]]);
 if(bank===19&&winner==='B')assert.deepEqual(x.result.nativeProgress.map(r=>[r.actorId,r.points,r.rep]),[[names[0],9,2],[names[1],14,4]]);
}
const p=previous(19),v=votes('A'),rec=recorded('A');
for(const bad of [v.slice(0,6),[...v.slice(0,6),v[0]],[...v.slice(0,6),{npcId:names[0],choice:'A'}],[...v.slice(0,6),{npcId:names[8],choice:'invalid'}]])
 assert.equal(planOrdinaryNpcEventPaidResult(state,rec,p,config,bad).kind,'unavailable');
assert.equal(planOrdinaryNpcEventPaidResult(state,recorded('B'),p,config,v).kind,'unavailable');
const poor=structuredClone(p);poor.players.find(r=>r.actorId===names[2]).points=0;
assert.equal(planOrdinaryNpcEventPaidResult(state,rec,poor,config,v).kind,'unavailable');
assert.equal(planOrdinaryNpcEventPaidResult(state,rec,{...p,settled:[id]},config,v).kind,'replayed');
console.log('ORDINARY_NPC_EVENT_PAID_RESULT_PLAN_PASS');
