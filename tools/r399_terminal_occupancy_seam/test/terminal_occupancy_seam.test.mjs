import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import test from 'node:test';
import { initial, applyCommitted05CTerminal } from '../../chat10b_v129_terminal_regression/fixtures/pr478/terminal-bridge.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const terminalRecord = JSON.parse(process.env.K2_TERMINAL_RECORD ?? 'null');
assert.ok(terminalRecord, 'run the Python fixture and set K2_TERMINAL_RECORD');

function state() {
  const s = initial();
  s.battle.tenantId = 'SYNTHETIC-TENANT';
  s.battle.pairAttemptId = 'SYNTHETIC-PAIR-1';
  s.history.pairAttempts.push('SYNTHETIC-PAIR-1');
  s.battle.participants = [
    { participantId: 'SYNTHETIC-P1', personId: 'P1', generation: 7 },
    { participantId: 'SYNTHETIC-P2', personId: 'P2', generation: 4 },
  ];
  s.occupied = {
    P1: { battleId: 'B1', generation: 7 },
    P2: { battleId: 'B1', generation: 4 },
  };
  return s;
}

// Explicitly synthetic authority fixture, not derived from K2 for issuer,
// tenant, commit fence, participants or verification. It binds only the
// battle/version values to real K2 output. The receipt-hash-to-terminalReceiptId
// and canonicalEventId-to-sourceEventId mappings below are hypothetical only.
function command(record = terminalRecord, changes = {}) {
  return {
    battleId: record.battleId,
    terminalKind: 'TERMINAL_FINAL', // hypothetical mapping; K2 does not define it
    terminalReceiptId: record.v129ReceiptSha256, // hypothetical mapping only
    pairAttemptId: 'SYNTHETIC-PAIR-1',
    participants: [
      { participantId: 'SYNTHETIC-P1', personId: 'P1', generation: 7 },
      { participantId: 'SYNTHETIC-P2', personId: 'P2', generation: 4 },
    ],
    ...changes,
  };
}

function authority(record = terminalRecord, overrides = {}) {
  const calls = [];
  const fact = {
    sourceSystem: '05C', committed: true, uniqueTerminal: true,
    commitFence: 'SYNTHETIC-COMMIT-FENCE',
    sourceEventId: record.canonicalEventId,
    issuerId: 'SYNTHETIC-ISSUER',
    tenantId: 'SYNTHETIC-TENANT',
    battleId: record.battleId,
    terminalReceiptId: record.v129ReceiptSha256, // hypothetical mapping only
    terminalKind: 'TERMINAL_FINAL',
    pairAttemptId: 'SYNTHETIC-PAIR-1',
    participants: command(record).participants,
    expectedVersion: record.expectedVersion,
    ...overrides,
  };
  return { calls, fact, readCommittedTerminal(query) {
    calls.push(query);
    return fact;
  }};
}

const snapshot = s => JSON.stringify(s);

test('real K2 terminal output has no occupancy authority contract fields', () => {
  assert.deepEqual(Object.keys(terminalRecord).sort(), [
    'battleId','canonicalEventId','expectedVersion','finalScore',
    'mechanicalOutcome','recognizedOutcome','sidecarDigest','snapshotSha256',
    'socialOutcome','terminalKind','v129ReceiptSha256','voteId',
  ].sort());
  for (const field of ['issuerId','tenantId','pairAttemptId','participants',
    'commitFence','terminalReceiptId','committed','uniqueTerminal','occupancyGeneration'])
    assert.equal(Object.hasOwn(terminalRecord, field), false, field);
  assert.equal(terminalRecord.terminalKind, 'K2_DRAW_VOTE_FINAL');
  assert.equal(terminalRecord.expectedVersion, 3);
});

test('imported consumer completes FINAL only with explicit synthetic authority', async () => {
  const s = state(), resolver = authority();
  const result = await applyCommitted05CTerminal(s, command(), resolver);
  assert.equal(result.outcome, 'TERMINAL_FINAL_NO_SETTLEMENT_SIMULATED');
  assert.equal(result.state.battle.status, 'FINAL');
  assert.equal(result.state.terminalCount, 1);
  assert.equal(result.state.occupied.P1, undefined);
  assert.equal(result.state.occupied.P2, undefined);
  assert.equal(resolver.calls.length, 1);
  assert.equal(result.state.battle.receipt.sourceSystem, '05C');
  assert.equal(result.state.battle.receipt.commitFence, 'SYNTHETIC-COMMIT-FENCE');
});

test('wrong battle is rejected before resolver access with no state mutation', async () => {
  const s = state(), before = snapshot(s), resolver = authority();
  const result = await applyCommitted05CTerminal(
    s, command(terminalRecord, { battleId: 'B2' }), resolver);
  assert.equal(result.outcome, 'CONFLICT_WRONG_BATTLE');
  assert.equal(snapshot(s), before);
  assert.equal(resolver.calls.length, 0);
});

test('foreign receipt fact is rejected without state mutation', async () => {
  const s = state(), before = snapshot(s), resolver = authority();
  const result = await applyCommitted05CTerminal(
    s, command(terminalRecord, { terminalReceiptId: 'FOREIGN-RECEIPT' }), resolver);
  assert.equal(result.outcome, 'CONFLICT_05C_BINDING');
  assert.equal(snapshot(s), before);
});

test('stale occupancy generation rejects K2-derived terminal without mutation', async () => {
  const s = state();
  s.occupied.P1 = { battleId: 'B2', generation: 8 };
  const before = snapshot(s);
  const result = await applyCommitted05CTerminal(s, command(), authority());
  assert.equal(result.outcome, 'CONFLICT_OCCUPANCY');
  assert.equal(snapshot(s), before);
});

test('same terminal replay preserves later occupancy generations', async () => {
  const resolver = authority(), request = command();
  const first = await applyCommitted05CTerminal(state(), request, resolver);
  assert.equal(first.outcome, 'TERMINAL_FINAL_NO_SETTLEMENT_SIMULATED');
  const s = first.state;
  s.occupied = {
    P1: { battleId: 'B2', generation: 8 },
    P2: { battleId: 'B2', generation: 5 },
  };
  const afterNextOccupancy = snapshot(s);
  const replay = await applyCommitted05CTerminal(s, request, resolver);
  assert.equal(replay.outcome, 'REUSED');
  assert.equal(snapshot(s), afterNextOccupancy);
});

test('wrong expected version is not bound by the imported 10B consumer', async () => {
  const s = state();
  const resolver = authority(terminalRecord, {
    expectedVersion: terminalRecord.expectedVersion + 1,
  });
  const result = await applyCommitted05CTerminal(s, command(), resolver);
  // This accepted mismatch is evidence of a missing cross-component contract.
  assert.equal(result.outcome, 'TERMINAL_FINAL_NO_SETTLEMENT_SIMULATED');
  assert.equal(resolver.calls.length, 1);
  assert.deepEqual(Object.keys(resolver.calls[0]).sort(),
    ['battleId','tenantId','terminalReceiptId']);
});

