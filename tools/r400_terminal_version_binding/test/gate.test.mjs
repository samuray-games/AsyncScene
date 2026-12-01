import test from "node:test";
import assert from "node:assert/strict";
import {initial} from "../../chat10b_v129_terminal_regression/fixtures/pr478/vendor/v128/product-model.mjs";
import {applyVersionBoundTerminal} from "../gate.mjs";

function fixture() {
  const state = initial();
  state.battle.tenantId = "tenant-1";
  state.battle.pairAttemptId = "attempt-1";
  state.battle.participants = [
    {personId:"P1",participantId:"actor-1",generation:7},
    {personId:"P2",participantId:"actor-2",generation:4},
  ];
  const request = {tenantId:"tenant-1",battleId:"B1",pairAttemptId:"attempt-1",
    participants:structuredClone(state.battle.participants),expectedVersion:3,
    terminalKind:"TERMINAL_FINAL",terminalReceiptId:"receipt-1"};
  let terminalReads = 0;
  const activeContextResolver = {async readActiveContext(){return {
    tenantId:"tenant-1",battleId:"B1",pairAttemptId:"attempt-1",confirmedBattleVersion:3,
    participants:structuredClone(state.battle.participants),
  };}};
  const terminalResolver = {async readCommittedTerminal(){terminalReads++;return {
    committed:true,uniqueTerminal:true,tenantId:"tenant-1",battleId:"B1",pairAttemptId:"attempt-1",
    terminalReceiptId:"receipt-1",participants:structuredClone(state.battle.participants),
  };}};
  return {state,request,activeContextResolver,terminalResolver,get terminalReads(){return terminalReads;}};
}

async function rejectsUnchanged(setup, expected) {
  const before = structuredClone(setup.state);
  const result = await applyVersionBoundTerminal(setup);
  assert.equal(result.outcome,expected);
  assert.deepEqual(result.state,before);
  assert.deepEqual(setup.state,before);
}

test("missing and malformed expectedVersion fail without mutation",async()=>{
  for (const value of [undefined,-1,1.5,Number.MAX_SAFE_INTEGER+1]) {
    const s=fixture(); if(value===undefined) delete s.request.expectedVersion; else s.request.expectedVersion=value;
    await rejectsUnchanged(s,"DENY_EXPECTED_VERSION_REQUIRED");
    assert.equal(s.terminalReads,0);
  }
});

test("wrong expectedVersion fails against trusted active context",async()=>{
  const s=fixture(); s.request.expectedVersion=4;
  await rejectsUnchanged(s,"CONFLICT_EXPECTED_VERSION"); assert.equal(s.terminalReads,0);
});

test("wrong tenant and battle are rejected",async()=>{
  let s=fixture(); s.request.tenantId="foreign";
  await rejectsUnchanged(s,"CONFLICT_TENANT");
  s=fixture(); s.request.battleId="foreign";
  await rejectsUnchanged(s,"CONFLICT_WRONG_BATTLE");
});

test("wrong pair attempt and foreign participant bindings are rejected",async()=>{
  let s=fixture(); s.request.pairAttemptId="old-attempt";
  await rejectsUnchanged(s,"CONFLICT_PAIR_ATTEMPT");
  s=fixture(); s.request.participants[0].participantId="foreign-actor";
  await rejectsUnchanged(s,"CONFLICT_PARTICIPANTS");
});

test("stale occupancy generation fails closed",async()=>{
  const s=fixture(); s.state.occupied.P1.generation=6;
  await rejectsUnchanged(s,"CONFLICT_STALE_OCCUPANCY_GENERATION");
});

test("missing K2-to-bridge version evidence refuses unchanged",async()=>{
  const s=fixture();
  await rejectsUnchanged(s,"DENY_VERSION_BINDING_UNSUPPORTED");
  assert.equal(s.terminalReads,1);
});

test("exact receipt replay remains fail-closed and unchanged",async()=>{
  const s=fixture(); s.state.battle.status="FINAL"; s.state.battle.receipt={id:"receipt-1"};
  assert.equal(s.request.terminalReceiptId,s.state.battle.receipt.id);
  await rejectsUnchanged(s,"CONFLICT_TERMINAL_REPLAY"); assert.equal(s.terminalReads,0);
});

test("terminal receipt identity mismatch fails unchanged",async()=>{
  const s=fixture(); s.terminalResolver.readCommittedTerminal=async()=>({committed:true,uniqueTerminal:true,
    tenantId:"tenant-1",battleId:"B1",pairAttemptId:"attempt-1",terminalReceiptId:"other",
    participants:s.request.participants,expectedVersion:3});
  await rejectsUnchanged(s,"CONFLICT_TERMINAL_IDENTITY");
});

test("matching raw version fields remain insufficient to invoke the imported consumer",async()=>{
  const s=fixture();
  s.terminalResolver.readCommittedTerminal=async()=>({committed:true,uniqueTerminal:true,
    tenantId:"tenant-1",battleId:"B1",pairAttemptId:"attempt-1",terminalReceiptId:"receipt-1",
    participants:s.request.participants,expectedVersion:3});
  await rejectsUnchanged(s,"DENY_VERSION_BINDING_UNSUPPORTED");
  assert.equal(s.state.battle.status,"ACTIVE");
});
