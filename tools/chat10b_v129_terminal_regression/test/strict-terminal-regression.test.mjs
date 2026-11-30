import test from 'node:test';
import assert from 'node:assert/strict';
import { initial, clone, applyCommitted05CTerminal } from '../fixtures/pr478/terminal-bridge.mjs';

function state() {
  const s = initial();
  s.battle.id = 'B1';
  s.battle.tenantId = 'TENANT-SYNTHETIC';
  s.battle.pairAttemptId = 'P1:P2:B1';
  s.battle.people = [
    { id: 'P1', generation: 7 },
    { id: 'P2', generation: 4 }
  ];
  s.battle.participants = [
    { participantId: 'B1-A', personId: 'P1', generation: 7 },
    { participantId: 'B1-B', personId: 'P2', generation: 4 }
  ];
  s.occupied = {
    P1: { battleId: 'B1', generation: 7 },
    P2: { battleId: 'B1', generation: 4 }
  };
  if (!s.history.pairAttempts.includes(s.battle.pairAttemptId)) {
    s.history.pairAttempts.push(s.battle.pairAttemptId);
  }
  return s;
}

function request(s, terminalKind) {
  const isCancel = terminalKind === 'TERMINAL_CANCELLED';
  return {
    battleId: s.battle.id,
    terminalReceiptId: isCancel ? 'C-B1-1' : 'F-B1-1',
    terminalKind,
    pairAttemptId: s.battle.pairAttemptId,
    participants: clone(s.battle.participants)
  };
}

function committedFact(s, r) {
  const isCancel = r.terminalKind === 'TERMINAL_CANCELLED';
  return {
    sourceSystem: '05C',
    committed: true,
    uniqueTerminal: true,
    issuerId: 'SYNTHETIC-ISSUER',
    sourceEventId: 'EVENT-' + r.terminalReceiptId,
    commitFence: 'FENCE-' + r.terminalReceiptId,
    tenantId: s.battle.tenantId,
    battleId: r.battleId,
    terminalReceiptId: r.terminalReceiptId,
    terminalKind: r.terminalKind,
    pairAttemptId: r.pairAttemptId,
    participants: clone(s.battle.participants),
    combatResult: isCancel ? 'NO_COMBAT_RESULT' : 'WIN-FIXTURE',
    rewardDisposition: isCancel ? 'NO_REWARD' : 'EXTERNAL_ISSUER_ONLY',
    settlementIntent: null
  };
}

function authority(fact, calls = []) {
  return {
    async readCommittedTerminal(locator) {
      calls.push(clone(locator));
      return clone(fact);
    }
  };
}

async function assertRejectedUnchanged(s, r, resolver, expectedOutcome) {
  const beforeState = clone(s);
  const beforeRequest = clone(r);
  const result = await applyCommitted05CTerminal(s, r, resolver);
  assert.equal(result.outcome, expectedOutcome);
  assert.deepEqual(result.state, beforeState);
  assert.deepEqual(s, beforeState);
  assert.deepEqual(r, beforeRequest);
  return result;
}

// Adapted from PR479 V127-09B-10 to the strict PR478 V129 terminal interface.
// The legacy V123 command/receipt shape is deliberately not executed here.
test('wrong FINAL battle is denied before querying the synthetic 05C resolver', async () => {
  const s = state();
  const r = request(s, 'TERMINAL_FINAL');
  r.battleId = 'B2';
  const calls = [];
  await assertRejectedUnchanged(s, r, authority(committedFact(s, r), calls), 'CONFLICT_WRONG_BATTLE');
  assert.deepEqual(calls, []);
});

// Adapted from PR479 V127-09B-11. V129 already has the corresponding CANCEL
// foreign-battle resolver case; this adds the missing strict FINAL branch.
test('foreign FINAL fact for B2 cannot finalize B1', async () => {
  const s = state();
  const r = request(s, 'TERMINAL_FINAL');
  const foreign = committedFact(s, r);
  foreign.battleId = 'B2';
  const calls = [];
  await assertRejectedUnchanged(s, r, authority(foreign, calls), 'CONFLICT_05C_BINDING');
  assert.deepEqual(calls, [{
    tenantId: 'TENANT-SYNTHETIC',
    battleId: 'B1',
    terminalReceiptId: 'F-B1-1'
  }]);
});

// Adapted from PR479 V127-09B-12 and combined with a later synthetic
// occupancy generation. V129's isolated foreign-CANCEL case does not cover
// this post-terminal cross-contract state.
test('foreign CANCEL fact cannot disturb B2 occupancy after B1 is cancelled', async () => {
  const s = state();
  const r = request(s, 'TERMINAL_CANCELLED');
  const valid = committedFact(s, r);
  const completed = await applyCommitted05CTerminal(s, r, authority(valid));
  assert.equal(completed.outcome, 'TERMINAL_CANCELLED');

  const afterNextAdmission = clone(completed.state);
  afterNextAdmission.occupied = {
    P1: { battleId: 'B2', generation: 8 },
    P2: { battleId: 'B2', generation: 5 }
  };
  const retry = { ...r, terminalReceiptId: 'C-B2-1' };
  const foreign = committedFact(s, retry);
  foreign.battleId = 'B2';
  foreign.pairAttemptId = 'P1:P2:B2';
  foreign.participants = [
    { participantId: 'B2-A', personId: 'P1', generation: 8 },
    { participantId: 'B2-B', personId: 'P2', generation: 5 }
  ];
  const beforeState = clone(afterNextAdmission);
  const beforeRequest = clone(retry);
  const calls = [];
  const result = await applyCommitted05CTerminal(
    afterNextAdmission, retry, authority(foreign, calls)
  );
  assert.equal(result.outcome, 'CONFLICT_05C_BINDING');
  assert.deepEqual(result.state, beforeState);
  assert.deepEqual(afterNextAdmission, beforeState);
  assert.deepEqual(retry, beforeRequest);
  assert.equal(calls.length, 1);
});

// Adapted from PR479 V127-09B-06. V129's existing stale-generation case is
// CANCEL-focused; this checks the corresponding strict FINAL path.
test('newer B2 generations block stale FINAL release of B1', async () => {
  const s = state();
  s.occupied.P1 = { battleId: 'B2', generation: 8 };
  const r = request(s, 'TERMINAL_FINAL');
  const calls = [];
  await assertRejectedUnchanged(
    s, r, authority(committedFact(s, r), calls), 'CONFLICT_OCCUPANCY'
  );
  assert.equal(calls.length, 1);
});

// Extends PR479 V127-09B-07 and PR478 V129-19: a valid old CANCEL replay
// must not disturb a newer occupant generation that exists after the terminal.
test('same CANCEL replay remains idempotent after B2 occupies both people', async () => {
  const s = state();
  const r = request(s, 'TERMINAL_CANCELLED');
  const fact = committedFact(s, r);
  const calls = [];
  const resolver = authority(fact, calls);
  const first = await applyCommitted05CTerminal(s, r, resolver);
  assert.equal(first.outcome, 'TERMINAL_CANCELLED');

  const withNextGeneration = clone(first.state);
  withNextGeneration.occupied = {
    P1: { battleId: 'B2', generation: 8 },
    P2: { battleId: 'B2', generation: 5 }
  };
  const beforeState = clone(withNextGeneration);
  const beforeRequest = clone(r);
  const replay = await applyCommitted05CTerminal(withNextGeneration, r, resolver);
  assert.equal(replay.outcome, 'REUSED');
  assert.deepEqual(replay.state, beforeState);
  assert.deepEqual(withNextGeneration, beforeState);
  assert.deepEqual(r, beforeRequest);
  assert.equal(calls.length, 2);
});
