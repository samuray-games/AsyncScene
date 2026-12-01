import test from 'node:test';
import assert from 'node:assert/strict';
import { createIssuerAdapter, createSyntheticTestAuthority, IssuerAdapterError } from '../issuer.mjs';
import { evaluateRoster, toPublicResult } from '../../../chat06-judge-fixtures/judge.mjs';
import { GOLDEN_JUDGES } from '../../../chat06-judge-fixtures/fixtures.mjs';
import { FINALIZED_AT, SNAPSHOT_AT, makeAuthority, makeRecord } from '../fixtures.mjs';

const binding = { battleId: 'battle_issuer_001', eventId: 'event_final_001', version: 7 };
const setup = (record = makeRecord(), minimumValidJudges = 2) => {
  const authority = makeAuthority([record]);
  return { authority, adapter: createIssuerAdapter(authority, { minimumValidJudges }), ticket: authority.issueTicketForTest(binding) };
};
const expectCode = (fn, code) => assert.throws(fn, error => error instanceof IssuerAdapterError && error.code === code);

test('opaque ticket resolves only to exact synthetic FINAL and preserves evaluator public projections', () => {
  const { adapter, ticket } = setup();
  const result = adapter.consumeFinalTicket(ticket, binding);
  const record = makeRecord();
  const expected = evaluateRoster(record.input, record.judgeSnapshots, { minimum: 2 });
  assert.deepEqual(result.judgeResults, expected.votes.map(toPublicResult));
  assert.equal(result.authorized, true);
  assert.equal(result.evaluatorVersion, 'CHAT06-JUDGE-V1');
  assert.equal(result.validJudgeCount, 3);
  assert.equal(result.rejectedJudgeCount, 0);
  assert.equal(result.battleId, binding.battleId);
  assert.equal(result.eventId, binding.eventId);
  assert.equal(result.version, binding.version);
  assert.equal(result.snapshotAt, SNAPSHOT_AT);
  assert.equal(result.finalizedAt, FINALIZED_AT);
  assert.equal(Object.hasOwn(result, 'snapshotDigest'), false);
  assert.equal(Object.hasOwn(result, 'recognizedOutcome'), false);
  assert.equal(Object.hasOwn(result, 'socialOutcome'), false);
  assert.equal(Object.hasOwn(result, 'totalVotes'), false);
  assert.equal(JSON.stringify(result).includes('claim_A1_fact_01'), false);
  assert.equal(JSON.stringify(result).includes('synthetic_fixture_source_A1'), false);
});

test('ticket JSON is opaque and contains no battle snapshot, roster, or knowledge payload', () => {
  const { ticket } = setup();
  const parsed = JSON.parse(ticket);
  assert.deepEqual(Object.keys(parsed).sort(), ['issuerId', 'schemaVersion', 'signature', 'ticketId'].sort());
  assert.equal(parsed.ticketId.length, 32);
});

test('forged or altered serialized ticket cannot establish issuer authority', () => {
  const { adapter, ticket } = setup();
  const altered = JSON.parse(ticket);
  altered.ticketId = '0'.repeat(32);
  expectCode(() => adapter.consumeFinalTicket(JSON.stringify(altered), binding), 'INVALID_TICKET_SIGNATURE');
  altered.signature = JSON.parse(ticket).signature;
  expectCode(() => adapter.consumeFinalTicket(JSON.stringify(altered), binding), 'INVALID_TICKET_SIGNATURE');
  const unknown = JSON.stringify({ schemaVersion: 1, issuerId: 'synthetic-chat06-issuer-v1', ticketId: '1'.repeat(32), signature: '0'.repeat(64) });
  expectCode(() => adapter.consumeFinalTicket(unknown, binding), 'INVALID_TICKET_SIGNATURE');
});

test('valid ticket cannot be substituted across battle, event, or version context', () => {
  const recordA = makeRecord();
  const recordB = makeRecord({ battleId: 'battle_other', eventId: 'event_other', version: 7 });
  const authority = makeAuthority([recordA, recordB]);
  const adapter = createIssuerAdapter(authority, { minimumValidJudges: 2 });
  const ticketA = authority.issueTicketForTest(binding);
  expectCode(() => adapter.consumeFinalTicket(ticketA, { ...binding, battleId: 'battle_other' }), 'CONTEXT_BINDING_MISMATCH');
  expectCode(() => adapter.consumeFinalTicket(ticketA, { ...binding, eventId: 'event_other' }), 'CONTEXT_BINDING_MISMATCH');
  expectCode(() => adapter.consumeFinalTicket(ticketA, { ...binding, version: 8 }), 'CONTEXT_BINDING_MISMATCH');
});

test('ticket for a real alternate version fails exact expected-version binding', () => {
  const record = makeRecord({ version: 8 });
  const authority = makeAuthority([record]);
  const adapter = createIssuerAdapter(authority, { minimumValidJudges: 2 });
  const ticket = authority.issueTicketForTest({ ...binding, version: 8 });
  expectCode(() => adapter.consumeFinalTicket(ticket, binding), 'CONTEXT_BINDING_MISMATCH');
});

test('superseded authority snapshot invalidates a previously issued ticket', () => {
  const { authority, adapter, ticket } = setup();
  const next = makeRecord({ version: 8 });
  authority.replaceCurrentRecordForTest(next);
  expectCode(() => adapter.consumeFinalTicket(ticket, binding), 'STALE_AUTHORITY');
});

test('unauthorized knowledge cannot enter the trusted judge projection', () => {
  const record = makeRecord();
  record.judgeSnapshots[0].knownFacts.push({ claimId: 'secret_claim', provenance: 'private_source', availableAt: '2026-12-01T02:00:00.000Z' });
  expectCode(() => makeAuthority([record]), 'UNAUTHORIZED_KNOWLEDGE');
  const { adapter, ticket } = setup();
  const injected = JSON.parse(ticket);
  injected.knownFacts = [{ claimId: 'secret_claim' }];
  expectCode(() => adapter.consumeFinalTicket(JSON.stringify(injected), binding), 'MALFORMED_TICKET');
});

test('judge snapshots are bound to the exact authority snapshot time', () => {
  const record = makeRecord();
  record.judgeSnapshots[0].snapshotAt = '2026-11-30T23:59:00.000Z';
  expectCode(() => makeAuthority([record]), 'SNAPSHOT_TIME_MISMATCH');
});

test('malformed tickets and expected bindings fail closed', () => {
  const { adapter, ticket } = setup();
  expectCode(() => adapter.consumeFinalTicket('{', binding), 'MALFORMED_TICKET');
  expectCode(() => adapter.consumeFinalTicket(null, binding), 'MALFORMED_TICKET');
  expectCode(() => adapter.consumeFinalTicket(ticket, { ...binding, extra: true }), 'MALFORMED_INPUT');
  expectCode(() => adapter.consumeFinalTicket(ticket, { ...binding, version: '7' }), 'MALFORMED_INPUT');
  const extra = JSON.parse(ticket);
  extra.payload = { battleId: binding.battleId };
  expectCode(() => adapter.consumeFinalTicket(JSON.stringify(extra), binding), 'MALFORMED_TICKET');
});

test('exact in-process replay returns the same evaluator output and marks replay', () => {
  const { adapter, ticket } = setup();
  const first = adapter.consumeFinalTicket(ticket, binding);
  const replay = adapter.consumeFinalTicket(ticket, binding);
  assert.equal(first.replayed, false);
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.judgeResults, first.judgeResults);
  assert.equal(replay.validJudgeCount, first.validJudgeCount);
});

test('invalid judges are skipped by the accepted evaluator; no vote is fabricated', () => {
  const snapshots = structuredClone(GOLDEN_JUDGES);
  snapshots[0].profile.aggressionCalm = 9;
  const record = makeRecord({ judgeSnapshots: snapshots });
  const { adapter, ticket } = setup(record, 2);
  const result = adapter.consumeFinalTicket(ticket, binding);
  assert.equal(result.validJudgeCount, 2);
  assert.equal(result.rejectedJudgeCount, 1);
  assert.equal(result.judgeResults.length, 2);
  assert.equal(result.judgeResults.some(row => row.judgeId === 'judge_01'), false);
});

test('insufficient valid judge snapshots reject without synthesizing missing results', () => {
  const snapshots = structuredClone(GOLDEN_JUDGES).slice(0, 2);
  snapshots[0].profile.aggressionCalm = 9;
  const record = makeRecord({ judgeSnapshots: snapshots });
  const { adapter, ticket } = setup(record, 2);
  expectCode(() => adapter.consumeFinalTicket(ticket, binding), 'INSUFFICIENT_VALID_JUDGES');
});

test('only FINAL status can be ticketed and JSON cannot impersonate a trusted authority', () => {
  const record = makeRecord();
  record.status = 'OPEN';
  expectCode(() => makeAuthority([record]), 'AUTHORITY_NOT_FINAL');
  const { authority } = setup();
  expectCode(() => createIssuerAdapter(JSON.parse(JSON.stringify(authority)), { minimumValidJudges: 1 }), 'UNTRUSTED_AUTHORITY');
});

test('adapter requires an explicitly configured minimum, avoiding an invented roster policy', () => {
  const authority = makeAuthority();
  expectCode(() => createIssuerAdapter(authority), 'MALFORMED_INPUT');
});
