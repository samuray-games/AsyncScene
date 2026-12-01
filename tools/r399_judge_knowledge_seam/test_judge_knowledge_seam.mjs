// R399-08A-06 Judge Knowledge Seam — Test Suite
//
// Pure in-process tests. No sockets, no network, no Drive, no external state.
// Tests are written against the actual 08A and 06 APIs.
//
// Coverage:
//   §1  Authorized knowledge for the correct NPC
//   §2  Foreign NPC knowledge rejected
//   §3  Wrong source version rejected
//   §4  Unavailable / future knowledge rejected
//   §5  Missing availability time (MISSING_CONTRACT gap)
//   §6  Rejection of unsupported kind (HEARD_CLAIM)
//   §7  Missing provenance / invalid sourceRef
//   §8  No private knowledge leakage into public judge output
//   §9  VERIFIED_UTTERANCE mapping
//   §10 buildJudgeKnowledgeFacts batch helper
//   §11 MISSING_CLAIM_BRIDGE gap documentation present in OK results
//   §12 Integration: mapped facts accepted by judge evaluator (structural fit)
//   §13 Integration: mapped facts rejected by judge (semantic gap, claim bridge)

import { createMemoryModel } from '../../tools/chat08a_v2_integrity_revision/memory-model.mjs';
import { KNOWLEDGE_KINDS } from '../../tools/chat08a_v2_integrity_revision/keys.mjs';
import { mapMemoryRecordToJudgeFact, buildJudgeKnowledgeFacts, MISSING_CONTRACTS, SUPPORTED_KINDS, UNSUPPORTED_KINDS } from './seam.mjs';
import { evaluateJudge } from '../../chat06-judge-fixtures/judge.mjs';
import { FIXTURE_INPUT, GOLDEN_JUDGES } from '../../chat06-judge-fixtures/fixtures.mjs';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let passed = 0;
let failed = 0;

function assert(cond, label) {
  if (cond) {
    console.log(`  PASS [${passed + failed + 1}] ${label}`);
    passed++;
  } else {
    console.error(`  FAIL [${passed + failed + 1}] ${label}`);
    failed++;
  }
}

function assertEquals(actual, expected, label) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) console.error(`    actual:   ${JSON.stringify(actual)}\n    expected: ${JSON.stringify(expected)}`);
  assert(ok, label);
}

// Canonical fixture IDs using the fixture-v2: prefix required by validId.
const SYS = 'fixture-v2:npc-sys-01';
const EVENT_ID = 'fixture-v2:battle-event-npc-01';
const VERSION_1 = 'fixture-v2:v1';
const VERSION_2 = 'fixture-v2:v2';
const NPC_A = 'fixture-v2:npc-judge-alpha';
const NPC_B = 'fixture-v2:npc-judge-beta';
const RELAY_ID = 'fixture-v2:relay-01';
const SENDER_ID = 'fixture-v2:sender-01';
const AVAILABLE_AT = '2026-01-01T12:00:00.000Z';
const SNAPSHOT_AT = '2026-01-02T00:00:00.000Z';

function makeSourceRef(sys = SYS, eventId = EVENT_ID, ver = VERSION_1) {
  return { sourceSystem: sys, canonicalSourceEventId: eventId, sourceEventVersion: ver };
}

/** Seed a full VERIFIED_OUTCOME record into a fresh memory model and return it. */
function seedOutcomeRecord(npcId, sourceRef, outcome = { winner: 'player-A' }, battleId = 'fixture-v2:battle-01') {
  const model = createMemoryModel();
  const { issuer } = model;
  const finalTicket = issuer.final(sourceRef, npcId, outcome, battleId);
  const effectTicket = issuer.effect(sourceRef, npcId);
  model.commitKnowledge('VERIFIED_OUTCOME', { finalTicket, effectTicket });
  const visTicket = issuer.visibility(npcId, sourceRef, true);
  const result = model.readForRecipient(npcId, visTicket);
  return { model, result, record: result.records[0] };
}

/** Seed a VERIFIED_UTTERANCE record and return it. */
function seedUtteranceRecord(npcId, sourceRef, authorId = 'fixture-v2:author-01', utterance = { text: 'example' }) {
  const model = createMemoryModel();
  const { issuer } = model;
  const uttTicket = issuer.utterance(sourceRef, npcId, authorId, utterance);
  model.commitKnowledge('VERIFIED_UTTERANCE', uttTicket);
  const visTicket = issuer.visibility(npcId, sourceRef, true);
  const result = model.readForRecipient(npcId, visTicket);
  return { model, result, record: result.records[0] };
}

/** Seed a HEARD_CLAIM record and return it. */
function seedClaimRecord(npcId, sourceRef, relayId = RELAY_ID, senderId = SENDER_ID) {
  const model = createMemoryModel();
  const { issuer } = model;
  const claimTicket = issuer.claim(sourceRef, npcId, relayId, senderId);
  model.commitKnowledge('HEARD_CLAIM', claimTicket);
  const visTicket = issuer.visibility(npcId, sourceRef, true);
  const result = model.readForRecipient(npcId, visTicket);
  return { model, result, record: result.records[0] };
}

// ---------------------------------------------------------------------------
// §1 Authorized knowledge for the correct NPC
// ---------------------------------------------------------------------------

console.log('\n§1 Authorized knowledge for the correct NPC');
{
  const sourceRef = makeSourceRef();
  const { record } = seedOutcomeRecord(NPC_A, sourceRef);

  const r = mapMemoryRecordToJudgeFact(record, {
    expectedNpcId: NPC_A,
    expectedSourceSystem: SYS,
    expectedCanonicalSourceEventId: EVENT_ID,
    expectedSourceEventVersion: VERSION_1,
    availableAt: AVAILABLE_AT,
    referenceTime: SNAPSHOT_AT,
  });

  assert(r.status === 'OK', '1a: correct NPC VERIFIED_OUTCOME → status OK');
  assert(r.fact && typeof r.fact.claimId === 'string' && r.fact.claimId.length > 0, '1b: fact.claimId is a non-empty string');
  assert(r.fact && typeof r.fact.provenance === 'string' && r.fact.provenance.length > 0, '1c: fact.provenance is a non-empty string');
  assert(r.fact && r.fact.availableAt === AVAILABLE_AT, '1d: fact.availableAt matches supplied timestamp');
  assert(r.fact && Object.isFrozen(r.fact), '1e: fact is frozen (no mutation)');
  // claimId is the knowledgeKey
  assert(r.fact && r.fact.claimId === record.knowledgeKey, '1f: claimId equals record.knowledgeKey');
  // provenance is the sourceOriginKey — event-origin/v1 tuple
  const expectedProv = JSON.stringify(['event-origin/v1', SYS, EVENT_ID]);
  assert(r.fact && r.fact.provenance === expectedProv, '1g: provenance equals sourceOriginKey (event-origin/v1 tuple)');
}

// ---------------------------------------------------------------------------
// §2 Foreign NPC knowledge rejected
// ---------------------------------------------------------------------------

console.log('\n§2 Foreign NPC knowledge rejected');
{
  const sourceRef = makeSourceRef();
  const { record } = seedOutcomeRecord(NPC_A, sourceRef);

  // Record is for NPC_A but we ask with expectedNpcId = NPC_B.
  const r = mapMemoryRecordToJudgeFact(record, {
    expectedNpcId: NPC_B,
    availableAt: AVAILABLE_AT,
  });

  assert(r.status === 'DENIED', '2a: foreign NPC record → DENIED');
  assert(r.code === 'FOREIGN_NPC_KNOWLEDGE', '2b: code is FOREIGN_NPC_KNOWLEDGE');
}

// ---------------------------------------------------------------------------
// §3 Wrong source version rejected
// ---------------------------------------------------------------------------

console.log('\n§3 Wrong source version rejected');
{
  const sourceRef = makeSourceRef(SYS, EVENT_ID, VERSION_1);
  const { record } = seedOutcomeRecord(NPC_A, sourceRef);

  // Expect VERSION_2 but record has VERSION_1.
  const r = mapMemoryRecordToJudgeFact(record, {
    expectedNpcId: NPC_A,
    expectedSourceEventVersion: VERSION_2,
    availableAt: AVAILABLE_AT,
  });

  assert(r.status === 'DENIED', '3a: wrong source version → DENIED');
  assert(r.code === 'WRONG_SOURCE_VERSION', '3b: code is WRONG_SOURCE_VERSION');

  // Correct version passes.
  const r2 = mapMemoryRecordToJudgeFact(record, {
    expectedNpcId: NPC_A,
    expectedSourceEventVersion: VERSION_1,
    availableAt: AVAILABLE_AT,
  });
  assert(r2.status === 'OK', '3c: matching source version → OK');
}

// ---------------------------------------------------------------------------
// §4 Unavailable / future knowledge rejected
// ---------------------------------------------------------------------------

console.log('\n§4 Unavailable / future knowledge rejected');
{
  const sourceRef = makeSourceRef();
  const { record } = seedOutcomeRecord(NPC_A, sourceRef);

  // availableAt is after referenceTime (snapshot).
  const futureAt = '2026-12-01T00:00:00.000Z';
  const earlyRef = '2026-01-01T00:00:00.000Z';

  const r = mapMemoryRecordToJudgeFact(record, {
    expectedNpcId: NPC_A,
    availableAt: futureAt,
    referenceTime: earlyRef,
  });

  assert(r.status === 'DENIED', '4a: future availableAt vs referenceTime → DENIED');
  assert(r.code === 'FUTURE_KNOWLEDGE', '4b: code is FUTURE_KNOWLEDGE');

  // availableAt equal to referenceTime is accepted.
  const r2 = mapMemoryRecordToJudgeFact(record, {
    expectedNpcId: NPC_A,
    availableAt: earlyRef,
    referenceTime: earlyRef,
  });
  assert(r2.status === 'OK', '4c: availableAt equal to referenceTime → OK');
}

// ---------------------------------------------------------------------------
// §5 Missing availability time (MISSING_CONTRACT gap)
// ---------------------------------------------------------------------------

console.log('\n§5 Missing availability time — MISSING_CONTRACT gap');
{
  const sourceRef = makeSourceRef();
  const { record } = seedOutcomeRecord(NPC_A, sourceRef);

  // No availableAt supplied.
  const r = mapMemoryRecordToJudgeFact(record, { expectedNpcId: NPC_A });

  assert(r.status === 'MISSING_CONTRACT', '5a: no availableAt → MISSING_CONTRACT');
  assert(r.gap === MISSING_CONTRACTS.AVAILABILITY_TIME.gap, '5b: gap is MISSING_AVAILABILITY_TIME');
  assert(typeof r.description === 'string' && r.description.length > 0, '5c: description is non-empty string');

  // null availableAt is also missing.
  const r2 = mapMemoryRecordToJudgeFact(record, { expectedNpcId: NPC_A, availableAt: null });
  assert(r2.status === 'MISSING_CONTRACT', '5d: null availableAt → MISSING_CONTRACT');

  // Invalid ISO string.
  const r3 = mapMemoryRecordToJudgeFact(record, { expectedNpcId: NPC_A, availableAt: 'not-a-timestamp' });
  assert(r3.status === 'DENIED', '5e: non-ISO availableAt → DENIED');
  assert(r3.code === 'INVALID_AVAILABILITY_TIME', '5f: code is INVALID_AVAILABILITY_TIME');
}

// ---------------------------------------------------------------------------
// §6 Rejection of unsupported kind — HEARD_CLAIM
// ---------------------------------------------------------------------------

console.log('\n§6 Rejection of unsupported kind (HEARD_CLAIM)');
{
  const sourceRef = makeSourceRef();
  const { record } = seedClaimRecord(NPC_A, sourceRef);

  assert(record.kind === 'HEARD_CLAIM', '6a: seeded a HEARD_CLAIM record');

  const r = mapMemoryRecordToJudgeFact(record, {
    expectedNpcId: NPC_A,
    availableAt: AVAILABLE_AT,
  });

  assert(r.status === 'UNSUPPORTED_KIND', '6b: HEARD_CLAIM → UNSUPPORTED_KIND');
  assert(r.kind === 'HEARD_CLAIM', '6c: unsupported kind name preserved');
  assert(typeof r.reason === 'string', '6d: reason is a string');
  // Verify UNSUPPORTED_KINDS constant.
  assert(UNSUPPORTED_KINDS.includes('HEARD_CLAIM'), '6e: HEARD_CLAIM listed in UNSUPPORTED_KINDS');
  assert(!SUPPORTED_KINDS.includes('HEARD_CLAIM'), '6f: HEARD_CLAIM not in SUPPORTED_KINDS');
}

// ---------------------------------------------------------------------------
// §7 Missing provenance / invalid sourceRef
// ---------------------------------------------------------------------------

console.log('\n§7 Missing provenance / invalid sourceRef');
{
  // Construct a record-shaped object with a broken sourceRef.
  const badRecord = {
    knowledgeKey: 'fixture-key',
    kind: 'VERIFIED_OUTCOME',
    sourceRef: { sourceSystem: 'bad', canonicalSourceEventId: 'bad', sourceEventVersion: 'bad' },
    npcId: NPC_A,
    addedAt: 1,
  };

  const r = mapMemoryRecordToJudgeFact(badRecord, {
    expectedNpcId: NPC_A,
    availableAt: AVAILABLE_AT,
  });
  assert(r.status === 'DENIED', '7a: invalid sourceRef (non fixture-v2 IDs) → DENIED');

  // Completely missing sourceRef.
  const badRecord2 = { knowledgeKey: 'fixture-key', kind: 'VERIFIED_OUTCOME', sourceRef: null, npcId: NPC_A, addedAt: 1 };
  const r2 = mapMemoryRecordToJudgeFact(badRecord2, { expectedNpcId: NPC_A, availableAt: AVAILABLE_AT });
  assert(r2.status === 'DENIED', '7b: null sourceRef → DENIED');

  // Not an object at all.
  const r3 = mapMemoryRecordToJudgeFact(null, { expectedNpcId: NPC_A, availableAt: AVAILABLE_AT });
  assert(r3.status === 'DENIED', '7c: null record → DENIED');
}

// ---------------------------------------------------------------------------
// §8 No private knowledge leakage into public judge output
// ---------------------------------------------------------------------------

console.log('\n§8 No private knowledge leakage');
{
  const sourceRef = makeSourceRef();
  const { record } = seedOutcomeRecord(NPC_A, sourceRef, { winner: 'player-A', secret: 'private-data' });

  const r = mapMemoryRecordToJudgeFact(record, {
    expectedNpcId: NPC_A,
    availableAt: AVAILABLE_AT,
  });

  assert(r.status === 'OK', '8a: mapping succeeds');
  // fact must have only claimId, provenance, availableAt.
  const factKeys = Object.keys(r.fact).sort();
  assertEquals(factKeys, ['availableAt', 'claimId', 'provenance'], '8b: fact has only claimId, provenance, availableAt');
  // No NPC-private fields (npcId, outcome, authorId, etc.) in fact.
  assert(!('npcId' in r.fact), '8c: npcId not in fact');
  assert(!('outcome' in r.fact), '8d: outcome not in fact');
  assert(!('addedAt' in r.fact), '8e: addedAt not in fact');
  assert(!('kind' in r.fact), '8f: kind not in fact');
}

// ---------------------------------------------------------------------------
// §9 VERIFIED_UTTERANCE mapping
// ---------------------------------------------------------------------------

console.log('\n§9 VERIFIED_UTTERANCE mapping');
{
  const sourceRef = makeSourceRef();
  const { record } = seedUtteranceRecord(NPC_A, sourceRef);

  assert(record.kind === 'VERIFIED_UTTERANCE', '9a: seeded VERIFIED_UTTERANCE record');

  const r = mapMemoryRecordToJudgeFact(record, {
    expectedNpcId: NPC_A,
    availableAt: AVAILABLE_AT,
  });

  assert(r.status === 'OK', '9b: VERIFIED_UTTERANCE → OK');
  assert(r.fact && r.fact.claimId === record.knowledgeKey, '9c: claimId = knowledgeKey');
  assert(r.fact && typeof r.fact.provenance === 'string', '9d: provenance is string');
  assert(r.fact && r.fact.availableAt === AVAILABLE_AT, '9e: availableAt preserved');
  // No private utterance content in fact.
  assert(!('utterance' in r.fact), '9f: utterance content not in fact');
  assert(!('authorId' in r.fact), '9g: authorId not in fact');
}

// ---------------------------------------------------------------------------
// §10 buildJudgeKnowledgeFacts batch helper
// ---------------------------------------------------------------------------

console.log('\n§10 buildJudgeKnowledgeFacts batch helper');
{
  const model = createMemoryModel();
  const { issuer } = model;

  // Commit one VERIFIED_OUTCOME and one HEARD_CLAIM for the same NPC.
  const sourceRef1 = makeSourceRef(SYS, EVENT_ID, VERSION_1);
  const sourceRef2 = makeSourceRef(SYS, 'fixture-v2:event-02', VERSION_1);
  const sourceRef3 = makeSourceRef(SYS, 'fixture-v2:event-03', VERSION_1);

  model.commitKnowledge('VERIFIED_OUTCOME', {
    finalTicket: issuer.final(sourceRef1, NPC_A, { winner: 'x' }, 'fixture-v2:b1'),
    effectTicket: issuer.effect(sourceRef1, NPC_A),
  });
  model.commitKnowledge('VERIFIED_UTTERANCE', issuer.utterance(sourceRef2, NPC_A, 'fixture-v2:author-01', { text: 't' }));
  model.commitKnowledge('HEARD_CLAIM', issuer.claim(sourceRef3, NPC_A, RELAY_ID, SENDER_ID));

  // Read all three records.
  // We need separate visibility tickets for each sourceRef.
  // But readForRecipient returns ALL records matching the ticket's exact sourceRef.
  // To get all records we need separate reads.
  const vis1 = issuer.visibility(NPC_A, sourceRef1, true);
  const vis2 = issuer.visibility(NPC_A, sourceRef2, true);
  const vis3 = issuer.visibility(NPC_A, sourceRef3, true);
  const r1 = model.readForRecipient(NPC_A, vis1);
  const r2 = model.readForRecipient(NPC_A, vis2);
  const r3 = model.readForRecipient(NPC_A, vis3);

  // Build a combined records array for batch testing.
  const combined = { status: 'OK', records: [...r1.records, ...r2.records, ...r3.records] };
  assert(combined.records.length === 3, '10a: 3 records total (OUTCOME, UTTERANCE, CLAIM)');

  const batch = buildJudgeKnowledgeFacts(combined, {
    expectedNpcId: NPC_A,
    availableAt: AVAILABLE_AT,
  });

  assert(batch.status === 'OK', '10b: batch status OK');
  assert(batch.facts.length === 2, '10c: 2 supported facts (OUTCOME + UTTERANCE)');
  assert(batch.gaps.length === 1, '10d: 1 gap (HEARD_CLAIM unsupported)');
  assert(batch.gaps[0].kind === 'HEARD_CLAIM', '10e: gap is for HEARD_CLAIM');
  assert(batch.gaps[0].result.status === 'UNSUPPORTED_KIND', '10f: gap result is UNSUPPORTED_KIND');

  // No availableAt — should trigger MISSING_CONTRACT gap.
  const batch2 = buildJudgeKnowledgeFacts(
    { status: 'OK', records: [r1.records[0]] },
    { expectedNpcId: NPC_A },
  );
  assert(batch2.status === 'OK', '10g: batch with missing availableAt still returns OK envelope');
  assert(batch2.facts.length === 0, '10h: no facts (all fail to MISSING_CONTRACT)');
  assert(batch2.gaps.length === 1, '10i: 1 gap from MISSING_CONTRACT');
  assert(batch2.missingContractGaps.includes('MISSING_AVAILABILITY_TIME'), '10j: MISSING_AVAILABILITY_TIME in missingContractGaps');

  // Invalid memoryResult.
  const batch3 = buildJudgeKnowledgeFacts({ status: 'DENIED', reason: 'test' }, {});
  assert(batch3.status === 'DENIED', '10k: denied memoryResult → DENIED');
}

// ---------------------------------------------------------------------------
// §11 MISSING_CLAIM_BRIDGE gap documented in OK results
// ---------------------------------------------------------------------------

console.log('\n§11 MISSING_CLAIM_BRIDGE gap documentation');
{
  const sourceRef = makeSourceRef();
  const { record } = seedOutcomeRecord(NPC_A, sourceRef);

  const r = mapMemoryRecordToJudgeFact(record, {
    expectedNpcId: NPC_A,
    availableAt: AVAILABLE_AT,
  });

  assert(r.status === 'OK', '11a: OK result');
  assert(r.claimBridgeGap !== undefined, '11b: claimBridgeGap present in OK result');
  assert(r.claimBridgeGap.gap === MISSING_CONTRACTS.CLAIM_BRIDGE.gap, '11c: claimBridgeGap.gap is MISSING_CLAIM_BRIDGE');
  assert(typeof r.claimBridgeGap.description === 'string', '11d: claimBridgeGap.description is string');

  // buildJudgeKnowledgeFacts also includes it.
  const batch = buildJudgeKnowledgeFacts(
    { status: 'OK', records: [record] },
    { expectedNpcId: NPC_A, availableAt: AVAILABLE_AT },
  );
  assert(batch.missingContractGaps.includes('MISSING_CLAIM_BRIDGE'), '11e: MISSING_CLAIM_BRIDGE in batch missingContractGaps');
}

// ---------------------------------------------------------------------------
// §12 Integration: mapped facts accepted structurally by judge evaluator
// ---------------------------------------------------------------------------

console.log('\n§12 Integration: judge evaluator accepts facts from seam (structural)');
{
  // Build 08A records for NPC_A using seam-compatible sourceRefs.
  const sourceRef = makeSourceRef();
  const { record } = seedOutcomeRecord(NPC_A, sourceRef);

  const seamResult = mapMemoryRecordToJudgeFact(record, {
    expectedNpcId: NPC_A,
    availableAt: AVAILABLE_AT,
  });
  assert(seamResult.status === 'OK', '12a: seam produces OK fact');

  const seamFact = seamResult.fact;

  // Build a judge snapshot that includes the seam-produced fact in knownFacts.
  // The fact's claimId (a npc-knowledge/v2 key) will not match any claim in
  // FIXTURE_INPUT lines — this is the CLAIM_BRIDGE gap.
  const baseSnapshot = { ...GOLDEN_JUDGES[0] };
  const seamSnapshot = {
    ...baseSnapshot,
    knownFacts: [seamFact],
  };

  // Judge evaluator should accept this structurally valid snapshot without throwing.
  let evalResult = null;
  let evalError = null;
  try {
    evalResult = evaluateJudge(FIXTURE_INPUT, seamSnapshot);
  } catch (err) {
    evalError = err;
  }

  assert(evalError === null, '12b: judge evaluator accepts seam-produced knownFacts structurally');
  assert(evalResult !== null && evalResult.schemaVersion === 1, '12c: evaluator returns valid result');

  // The seam-based judge should produce LOWER confirmed support (claim bridge gap):
  // seamFact.claimId does not match FIXTURE_INPUT line claimIds, so no support counted.
  // Compare to golden judge with factKnowledge that DOES match.
  const goldenResult = evaluateJudge(FIXTURE_INPUT, GOLDEN_JUDGES[0]);
  // Golden judge scores may differ because knownFacts affect support counting.
  // Just verify both return valid results — this test demonstrates structural fit.
  assert(evalResult && typeof evalResult.winnerId === 'string', '12d: seam-based judge has winnerId');
  assert(goldenResult && typeof goldenResult.winnerId === 'string', '12e: golden judge has winnerId');
}

// ---------------------------------------------------------------------------
// §13 Integration: claim bridge gap demonstrated — seam claimId ≠ input line claimId
// ---------------------------------------------------------------------------

console.log('\n§13 Integration: claim bridge gap — seam claimId does not match input line claimId');
{
  const sourceRef = makeSourceRef();
  const { record } = seedOutcomeRecord(NPC_A, sourceRef);

  const seamResult = mapMemoryRecordToJudgeFact(record, {
    expectedNpcId: NPC_A,
    availableAt: AVAILABLE_AT,
  });
  assert(seamResult.status === 'OK', '13a: seam produces OK fact');

  const seamClaimId = seamResult.fact.claimId;
  const inputClaimIds = FIXTURE_INPUT.lines.flatMap(l => l.claims.map(c => c.claimId));

  // Seam claimId must NOT match any claim in FIXTURE_INPUT (this confirms the gap).
  assert(!inputClaimIds.includes(seamClaimId), '13b: seam claimId does not match any FIXTURE_INPUT line claimId');
  assert(seamClaimId.startsWith('['), '13c: seam claimId is a JSON-encoded composite key');

  // A judge snapshot where knownFacts only contains the seam fact scores the same as
  // a judge with empty knownFacts, because the claimId never matches.
  const seamSnapshot = { ...GOLDEN_JUDGES[0], knownFacts: [seamResult.fact] };
  const emptySnapshot = { ...GOLDEN_JUDGES[0], knownFacts: [] };

  const seamJudge = evaluateJudge(FIXTURE_INPUT, seamSnapshot);
  const emptyJudge = evaluateJudge(FIXTURE_INPUT, emptySnapshot);

  assertEquals(seamJudge.winnerId, emptyJudge.winnerId, '13d: seam knownFacts produce same winner as empty knownFacts (gap confirmed)');
  assertEquals(JSON.stringify(seamJudge.scores), JSON.stringify(emptyJudge.scores), '13e: seam knownFacts produce same scores as empty knownFacts (gap confirmed)');

  // Document the gap explicitly.
  const gapMessage = MISSING_CONTRACTS.CLAIM_BRIDGE.description;
  assert(gapMessage.includes('npc-knowledge/v2'), '13f: CLAIM_BRIDGE description references npc-knowledge/v2 composite key format');
  assert(gapMessage.includes('battle'), '13g: CLAIM_BRIDGE description references battle context');
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

console.log(`\n${'─'.repeat(60)}`);
console.log(`JUDGE KNOWLEDGE SEAM TEST SUMMARY: ${passed} passed, ${failed} failed`);
console.log(`REVIEWER: R399-08A-06`);
console.log(`HEAD: (checked at execution time — see manifest)`);
console.log(`MISSING CONTRACTS DOCUMENTED:`);
console.log(`  - ${MISSING_CONTRACTS.AVAILABILITY_TIME.gap}`);
console.log(`  - ${MISSING_CONTRACTS.CLAIM_BRIDGE.gap}`);
console.log(`  - HEARD_CLAIM (UNSUPPORTED_KIND: rumor not mappable to judge knowledge)`);

if (failed > 0) process.exit(1);
