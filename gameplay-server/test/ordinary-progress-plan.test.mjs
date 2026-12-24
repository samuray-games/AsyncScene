// Portable product-only fixture: expected progress and ledger were checked against
// the earlier reviewed local native settlement (A/B and a saved local vote).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { planOrdinaryFinishedProgress,planOrdinaryClosedVoteProgress } from '../src/ordinary-progress/ordinary-progress-plan.mjs';
const {config,cases}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
for(const scenario of cases){
 test('ordinary product plan: '+scenario.kind+' '+scenario.state.battleId,()=>{
  const {state,recorded,previous,expected,after}=scenario;
  const copy=structuredClone(previous);
  const run=prior=>scenario.kind==='vote'?
    planOrdinaryClosedVoteProgress(state,recorded,prior,config):
    planOrdinaryFinishedProgress(state,prior,config);
  const plan=run(copy);
  assert.equal(plan.kind,'planned');
  assert.deepEqual(plan.result,expected);
  assert.deepEqual(copy,previous);
  for(const p of plan.result.nativeProgress)assert.deepEqual(after.players.find(x=>x.actorId===p.actorId),p);
  assert.deepEqual(after.ledger.filter(e=>e.relatedEvent===state.battleId).map(e=>({sourceId:e.source,targetId:e.receiver,amount:e.amount,reason:e.reason,currency:e.field})),
    plan.result.nativeLog.map(({battleId,...entry})=>entry));
  assert.deepEqual(after.localWeekly,{...previous.localWeekly,...plan.result.localWeekly});
  for(const [id,awards] of Object.entries(plan.result.localWinAwards))assert.deepEqual(after.localWinAwards[id],awards);
  for(const [id,winner] of Object.entries(plan.result.localRecognizedWins))assert.equal(after.localRecognizedWins[id],winner);
  assert.deepEqual(run(after),{kind:'replayed'});
 });
}
