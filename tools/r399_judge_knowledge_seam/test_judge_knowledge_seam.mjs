// R399-08A-06 Judge Knowledge Seam — Test Suite (R400 trust boundary correction)
//
// Pure in-process tests. No sockets, no network, no Drive, no external state.
// Tests are written against the actual 08A and 06 APIs.
//
// Coverage:
//   §1  Authorized knowledge for the correct NPC → MISSING_CONTRACT(CLAIM_BRIDGE) + diagnostic
//   §2  Foreign NPC knowledge rejected
//   §3  Wrong source version rejected
//   §4  Unavailable / future knowledge rejected
//   §5  Missing availability time (MISSING_CONTRACT gap)
//   §6  Rejection of unsupported kind (HEARD_CLAIM)
//   §7  Missing provenance / invalid sourceRef
//   §8  No private knowledge leakage into diagnostic output
//   §9  VERIFIED_UTTERANCE mapping → diagnostic
//   §10 buildJudgeKnowledgeFacts batch helper → MISSING_CONTRACT
//   §11 MISSING_CLAIM_BRIDGE is always a blocking gap (never OK)
//   §12 Integration: diagnostic is NOT judge-consumable
//   §13 Integration: claim bridge gap demonstrated via diagnostic
//   §14 Trust boundary regressions (R400): required params, forged key, etc.

import { createMemoryModel } from '../../tools/chat08a_v2_integrity_revision/memory-model.mjs';
import { KNOWLEDGE_KINDS } from '../../tools/chat08a_v2_integrity_revision/keys.mjs';
import {
  mapMemoryRecordToJudgeFact,
  buildJudgeKnowledgeFacts,
  MISSING_CONTRACTS,
  SUPPORTED_KINDS,
  UNSUPPORTED_KINDS,
  REQUIRED_OPTS,
  versionInclusiveProvenance,
} from './seam.mjs';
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

/** Full set of required opts for a standard VERIFIED_OUTCOME seeded against NPC_A/sourceRef1. */
function fullOpts(overrides = {}) {
  return {
    expectedNpcId: NPC_A,
    expectedSourceSystem: SYS,
    expectedCanonicalSourceEventId: EVENT_ID,
    expectedSourceEventVersion: VERSION_1,
    availableAt: AVAILABLE_AT,
    referenceTime: SNAPSHOT_AT,
    ...overrides,
  };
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
// §1 Authorized knowledge for the correct NPC → MISSING_CONTRACT(CLAIM_BRIDGE)
// ---------------------------------------------------------------------------

console.log('\n§1 Authorized knowledge for the correct NPC → MISSING_CONTRACT(CLAIM_BRIDGE) + diagnostic');
{
  const sourceRef = makeSourceRef();
  const { record } = seedOutcomeRecord(NPC_A, sourceRef);

  const r = mapMemoryRecordToJudgeFact(record, fullOpts());

  // R400: CLAIM_BRIDGE always absent — never OK.
  assert(r.status === 'MISSING_CONTRACT', '1a: correct NPC VERIFIED_OUTCOME → status MISSING_CONTRACT (not OK)');
  assert(r.gap === MISSING_CONTRACTS.CLAIM_BRIDGE.gap, '1b: gap is MISSING_CLAIM_BRIDGE');
  assert(!('fact' in r), '1c: fact field absent (result is NOT judge-consumable)');
  assert(!('claimBridgeGap' in r), '1d: no claimBridgeGap warning field (gap is in status, not a warning)');
  assert('diagnostic' in r, '1e: diagnostic present');
  assert(typeof r.diagnostic.candidateClaimId === 'string' && r.diagnostic.candidateClaimId.length > 0, '1f: diagnostic.candidateClaimId is non-empty string');
  assert(typeof r.diagnostic.candidateProvenance === 'string' && r.diagnostic.candidateProvenance.length > 0, '1g: diagnostic.candidateProvenance is non-empty string');
  assert(r.diagnostic.candidateAvailableAt === AVAILABLE_AT, '1h: diagnostic.candidateAvailableAt equals supplied availableAt');
  assert(r.diagnostic.candidateClaimId === record.knowledgeKey, '1i: candidateClaimId equals record.knowledgeKey');
  // Version-inclusive provenance includes sourceEventVersion (unlike R399 sourceOriginKey).
  const expectedProv = JSON.stringify(['event-origin/v1', SYS, EVENT_ID, VERSION_1]);
  assert(r.diagnostic.candidateProvenance === expectedProv, '1j: candidateProvenance is version-inclusive (includes sourceEventVersion)');
  assert(Object.isFrozen(r.diagnostic), '1k: diagnostic is frozen');
}

// ---------------------------------------------------------------------------
// §2 Foreign NPC knowledge rejected
// ---------------------------------------------------------------------------

console.log('\n§2 Foreign NPC knowledge rejected');
{
  const sourceRef = makeSourceRef();
  const { record } = seedOutcomeRecord(NPC_A, sourceRef);

  // Record is for NPC_A but we ask with expectedNpcId = NPC_B.
  // All other required opts supplied to isolate the NPC check.
  const r = mapMemoryRecordToJudgeFact(record, fullOpts({ expectedNpcId: NPC_B }));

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
  const r = mapMemoryRecordToJudgeFact(record, fullOpts({ expectedSourceEventVersion: VERSION_2 }));

  assert(r.status === 'DENIED', '3a: wrong source version → DENIED');
  assert(r.code === 'WRONG_SOURCE_VERSION', '3b: code is WRONG_SOURCE_VERSION');

  // Correct version → MISSING_CONTRACT(CLAIM_BRIDGE) since bridge still absent.
  const r2 = mapMemoryRecordToJudgeFact(record, fullOpts({ expectedSourceEventVersion: VERSION_1 }));
  assert(r2.status === 'MISSING_CONTRACT', '3c: matching source version → MISSING_CONTRACT (bridge absent)');
  assert(r2.gap === 'MISSING_CLAIM_BRIDGE', '3d: gap is MISSING_CLAIM_BRIDGE');
}

// ---------------------------------------------------------------------------
// §4 Unavailable / future knowledge rejected
// ---------------------------------------------------------------------------

console.log('\n§4 Unavailable / future knowledge rejected');
{
  const sourceRef = makeSourceRef();
  const { record } = seedOutcomeRecord(NPC_A, sourceRef);

  const futureAt = '2026-12-01T00:00:00.000Z';
  const earlyRef = '2026-01-01T00:00:00.000Z';

  // availableAt is after referenceTime (snapshot).
  const r = mapMemoryRecordToJudgeFact(record, fullOpts({ availableAt: futureAt, referenceTime: earlyRef }));

  assert(r.status === 'DENIED', '4a: future availableAt vs referenceTime → DENIED');
  assert(r.code === 'FUTURE_KNOWLEDGE', '4b: code is FUTURE_KNOWLEDGE');

  // availableAt equal to referenceTime is accepted (up to bridge).
  const r2 = mapMemoryRecordToJudgeFact(record, fullOpts({ availableAt: earlyRef, referenceTime: earlyRef }));
  assert(r2.status === 'MISSING_CONTRACT', '4c: availableAt equal to referenceTime → MISSING_CONTRACT (bridge absent)');
}

// ---------------------------------------------------------------------------
// §5 Missing availability time (MISSING_CONTRACT gap)
// ---------------------------------------------------------------------------

console.log('\n§5 Missing availability time — MISSING_CONTRACT gap');
{
  const sourceRef = makeSourceRef();
  const { record } = seedOutcomeRecord(NPC_A, sourceRef);

  // All required opts present but no availableAt — this is a contract gap, not a param error.
  const baseOpts = {
    expectedNpcId: NPC_A,
    expectedSourceSystem: SYS,
    expectedCanonicalSourceEventId: EVENT_ID,
    expectedSourceEventVersion: VERSION_1,
    referenceTime: SNAPSHOT_AT,
  };

  const r = mapMemoryRecordToJudgeFact(record, baseOpts);
  assert(r.status === 'MISSING_CONTRACT', '5a: no availableAt → MISSING_CONTRACT');
  assert(r.gap === MISSING_CONTRACTS.AVAILABILITY_TIME.gap, '5b: gap is MISSING_AVAILABILITY_TIME');
  assert(typeof r.description === 'string' && r.description.length > 0, '5c: description is non-empty string');

  // null availableAt is also missing.
  const r2 = mapMemoryRecordToJudgeFact(record, { ...baseOpts, availableAt: null });
  assert(r2.status === 'MISSING_CONTRACT', '5d: null availableAt → MISSING_CONTRACT');

  // Invalid ISO string.
  const r3 = mapMemoryRecordToJudgeFact(record, { ...baseOpts, availableAt: 'not-a-timestamp' });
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

  // Kind is checked before required params, so minimal opts suffice.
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
  // Record with invalid sourceRef fields (not fixture-v2 IDs).
  // Provide all required opts (sourceSystem = SYS so step 7 catches mismatch).
  const badRecord = {
    knowledgeKey: 'fixture-key',
    kind: 'VERIFIED_OUTCOME',
    sourceRef: { sourceSystem: 'bad', canonicalSourceEventId: 'bad', sourceEventVersion: 'bad' },
    npcId: NPC_A,
    addedAt: 1,
  };

  const r = mapMemoryRecordToJudgeFact(badRecord, fullOpts());
  assert(r.status === 'DENIED', '7a: invalid sourceRef (non fixture-v2 IDs) → DENIED');

  // Completely missing sourceRef.
  const badRecord2 = { knowledgeKey: 'fixture-key', kind: 'VERIFIED_OUTCOME', sourceRef: null, npcId: NPC_A, addedAt: 1 };
  const r2 = mapMemoryRecordToJudgeFact(badRecord2, fullOpts());
  assert(r2.status === 'DENIED', '7b: null sourceRef → DENIED');

  // Not an object at all.
  const r3 = mapMemoryRecordToJudgeFact(null, fullOpts());
  assert(r3.status === 'DENIED', '7c: null record → DENIED');
}

// ---------------------------------------------------------------------------
// §8 No private knowledge leakage into diagnostic output
// ---------------------------------------------------------------------------

console.log('\n§8 No private knowledge leakage');
{
  const sourceRef = makeSourceRef();
  const { record } = seedOutcomeRecord(NPC_A, sourceRef, { winner: 'player-A', secret: 'private-data' });

  const r = mapMemoryRecordToJudgeFact(record, fullOpts());

  assert(r.status === 'MISSING_CONTRACT', '8a: mapping returns MISSING_CONTRACT (not OK; no private leakage path)');
  assert('diagnostic' in r, '8b: diagnostic present');
  // Diagnostic must have exactly 4 fields: candidateClaimId, candidateProvenance, candidateAvailableAt, note.
  const diagKeys = Object.keys(r.diagnostic).sort();
  assertEquals(diagKeys, ['candidateAvailableAt', 'candidateClaimId', 'candidateProvenance', 'note'],
    '8c: diagnostic has only the 4 public diagnostic fields');
  // Private NPC fields must not appear as direct properties of diagnostic.
  assert(!('npcId' in r.diagnostic), '8d: npcId not a direct diagnostic property');
  assert(!('outcome' in r.diagnostic), '8e: outcome not in diagnostic');
  assert(!('addedAt' in r.diagnostic), '8f: addedAt not in diagnostic');
  assert(!('kind' in r.diagnostic), '8g: kind not in diagnostic');
  assert(!('sourceRef' in r.diagnostic), '8h: sourceRef not in diagnostic');
}

// ---------------------------------------------------------------------------
// §9 VERIFIED_UTTERANCE mapping → diagnostic
// ---------------------------------------------------------------------------

console.log('\n§9 VERIFIED_UTTERANCE mapping');
{
  const sourceRef = makeSourceRef();
  const { record } = seedUtteranceRecord(NPC_A, sourceRef);

  assert(record.kind === 'VERIFIED_UTTERANCE', '9a: seeded VERIFIED_UTTERANCE record');

  const r = mapMemoryRecordToJudgeFact(record, fullOpts());

  assert(r.status === 'MISSING_CONTRACT', '9b: VERIFIED_UTTERANCE → MISSING_CONTRACT (bridge absent)');
  assert(r.gap === 'MISSING_CLAIM_BRIDGE', '9c: gap is MISSING_CLAIM_BRIDGE');
  assert(r.diagnostic.candidateClaimId === record.knowledgeKey, '9d: candidateClaimId = knowledgeKey');
  assert(typeof r.diagnostic.candidateProvenance === 'string', '9e: candidateProvenance is string');
  assert(r.diagnostic.candidateAvailableAt === AVAILABLE_AT, '9f: candidateAvailableAt preserved');
  // No private utterance content in diagnostic.
  assert(!('utterance' in r.diagnostic), '9g: utterance content not in diagnostic');
  assert(!('authorId' in r.diagnostic), '9h: authorId not in diagnostic');
}

// ---------------------------------------------------------------------------
// §10 buildJudgeKnowledgeFacts batch helper → MISSING_CONTRACT
// ---------------------------------------------------------------------------

console.log('\n§10 buildJudgeKnowledgeFacts batch helper');
{
  // Seed all 3 kinds with the same sourceRef so batch opts can specify a single event.
  const model = createMemoryModel();
  const { issuer } = model;
  const sourceRef = makeSourceRef(SYS, EVENT_ID, VERSION_1);

  model.commitKnowledge('VERIFIED_OUTCOME', {
    finalTicket: issuer.final(sourceRef, NPC_A, { winner: 'x' }, 'fixture-v2:b1'),
    effectTicket: issuer.effect(sourceRef, NPC_A),
  });
  model.commitKnowledge('VERIFIED_UTTERANCE', issuer.utterance(sourceRef, NPC_A, 'fixture-v2:author-01', { text: 't' }));
  model.commitKnowledge('HEARD_CLAIM', issuer.claim(sourceRef, NPC_A, RELAY_ID, SENDER_ID));

  const vis = issuer.visibility(NPC_A, sourceRef, true);
  const readResult = model.readForRecipient(NPC_A, vis);

  assert(readResult.records.length === 3, '10a: 3 records (OUTCOME, UTTERANCE, CLAIM)');

  const batch = buildJudgeKnowledgeFacts(readResult, fullOpts());

  // R400: batch returns MISSING_CONTRACT, not OK.
  assert(batch.status === 'MISSING_CONTRACT', '10b: batch status MISSING_CONTRACT (not OK)');
  assert(!('facts' in batch), '10c: no facts field in batch result (never judge-consumable)');
  assert(batch.diagnostics.length === 2, '10d: 2 diagnostics (OUTCOME + UTTERANCE produced CLAIM_BRIDGE)');
  assert(batch.gaps.length === 3, '10e: 3 gaps total (all records non-OK)');
  // HEARD_CLAIM is UNSUPPORTED_KIND (kind checked before source params).
  const claimGap = batch.gaps.find(g => g.kind === 'HEARD_CLAIM');
  assert(claimGap !== undefined, '10f: HEARD_CLAIM gap present');
  assert(claimGap.result.status === 'UNSUPPORTED_KIND', '10g: HEARD_CLAIM gap result is UNSUPPORTED_KIND');
  assert(batch.missingContractGaps.includes('MISSING_CLAIM_BRIDGE'), '10h: MISSING_CLAIM_BRIDGE in missingContractGaps');

  // No availableAt — MISSING_CONTRACT(MISSING_AVAILABILITY_TIME).
  const baseOpts = {
    expectedNpcId: NPC_A,
    expectedSourceSystem: SYS,
    expectedCanonicalSourceEventId: EVENT_ID,
    expectedSourceEventVersion: VERSION_1,
    referenceTime: SNAPSHOT_AT,
  };
  const batch2 = buildJudgeKnowledgeFacts(
    { status: 'OK', records: [readResult.records[0]] },
    baseOpts,
  );
  assert(batch2.status === 'MISSING_CONTRACT', '10i: batch with missing availableAt returns MISSING_CONTRACT');
  assert(batch2.missingContractGaps.includes('MISSING_AVAILABILITY_TIME'), '10j: MISSING_AVAILABILITY_TIME in missingContractGaps');

  // Invalid memoryResult.
  const batch3 = buildJudgeKnowledgeFacts({ status: 'DENIED', reason: 'test' }, fullOpts());
  assert(batch3.status === 'DENIED', '10k: denied memoryResult → DENIED');
}

// ---------------------------------------------------------------------------
// §11 MISSING_CLAIM_BRIDGE is always a blocking gap (never OK)
// ---------------------------------------------------------------------------

console.log('\n§11 MISSING_CLAIM_BRIDGE is always a blocking gap');
{
  const sourceRef = makeSourceRef();
  const { record } = seedOutcomeRecord(NPC_A, sourceRef);

  // Even with all correct params, CLAIM_BRIDGE blocks the result.
  const r = mapMemoryRecordToJudgeFact(record, fullOpts());

  assert(r.status === 'MISSING_CONTRACT', '11a: result status is MISSING_CONTRACT (not OK)');
  assert(r.gap === MISSING_CONTRACTS.CLAIM_BRIDGE.gap, '11b: gap is MISSING_CLAIM_BRIDGE');
  assert('diagnostic' in r, '11c: diagnostic present in CLAIM_BRIDGE result');
  assert(typeof r.description === 'string' && r.description.length > 0, '11d: description is non-empty');

  // Batch also includes MISSING_CLAIM_BRIDGE.
  const batch = buildJudgeKnowledgeFacts(
    { status: 'OK', records: [record] },
    fullOpts(),
  );
  assert(batch.missingContractGaps.includes('MISSING_CLAIM_BRIDGE'), '11e: MISSING_CLAIM_BRIDGE in batch missingContractGaps');
}

// ---------------------------------------------------------------------------
// §12 Integration: diagnostic is NOT judge-consumable
// ---------------------------------------------------------------------------

console.log('\n§12 Integration: diagnostic is NOT judge-consumable');
{
  const sourceRef = makeSourceRef();
  const { record } = seedOutcomeRecord(NPC_A, sourceRef);

  const seamResult = mapMemoryRecordToJudgeFact(record, fullOpts());

  // R400: seam never returns OK.
  assert(seamResult.status === 'MISSING_CONTRACT', '12a: seam returns MISSING_CONTRACT');
  assert(!('fact' in seamResult), '12b: no fact field — result is not judge-consumable');
  assert('diagnostic' in seamResult, '12c: diagnostic present');

  // The diagnostic contains candidate fields but they are explicitly NOT for judge consumption.
  assert(typeof seamResult.diagnostic.note === 'string', '12d: note field present in diagnostic');
  assert(seamResult.diagnostic.note.includes('NOT judge-consumable'), '12e: note explicitly warns against judge use');

  // If a caller incorrectly extracts diagnostic fields to construct a knownFact and passes it
  // to the judge, it still produces the same result as empty knownFacts (gap confirmed).
  // This demonstrates the diagnostic is structurally invalid as a judge fact.
  const forcedFact = {
    claimId: seamResult.diagnostic.candidateClaimId,
    provenance: seamResult.diagnostic.candidateProvenance,
    availableAt: seamResult.diagnostic.candidateAvailableAt,
  };
  const forcedSnapshot = { ...GOLDEN_JUDGES[0], knownFacts: [forcedFact] };
  const emptySnapshot = { ...GOLDEN_JUDGES[0], knownFacts: [] };

  let forcedResult = null;
  let evalError = null;
  try {
    forcedResult = evaluateJudge(FIXTURE_INPUT, forcedSnapshot);
  } catch (err) {
    evalError = err;
  }

  assert(evalError === null, '12f: judge accepts structurally valid forced fact without throwing');
  const emptyResult = evaluateJudge(FIXTURE_INPUT, emptySnapshot);
  // Forced diagnostic fact behaves identically to empty knownFacts (claimId never matches).
  assertEquals(forcedResult.winnerId, emptyResult.winnerId,
    '12g: forced diagnostic produces same winner as empty knownFacts (confirms diagnostic is not consumable)');
}

// ---------------------------------------------------------------------------
// §13 Integration: claim bridge gap demonstrated via diagnostic
// ---------------------------------------------------------------------------

console.log('\n§13 Integration: claim bridge gap — candidateClaimId does not match input line claimId');
{
  const sourceRef = makeSourceRef();
  const { record } = seedOutcomeRecord(NPC_A, sourceRef);

  const seamResult = mapMemoryRecordToJudgeFact(record, fullOpts());
  assert(seamResult.status === 'MISSING_CONTRACT', '13a: seam returns MISSING_CONTRACT');

  const candidateClaimId = seamResult.diagnostic.candidateClaimId;
  const inputClaimIds = FIXTURE_INPUT.lines.flatMap(l => l.claims.map(c => c.claimId));

  // candidateClaimId must NOT match any claim in FIXTURE_INPUT (confirms gap).
  assert(!inputClaimIds.includes(candidateClaimId), '13b: candidateClaimId does not match any FIXTURE_INPUT line claimId');
  assert(candidateClaimId.startsWith('['), '13c: candidateClaimId is a JSON-encoded composite key');

  // Version-inclusive provenance differs from non-version-inclusive (sourceOriginKey).
  const versionIncl = seamResult.diagnostic.candidateProvenance;
  const nonVersionIncl = JSON.stringify(['event-origin/v1', SYS, EVENT_ID]);
  assert(versionIncl !== nonVersionIncl, '13d: version-inclusive provenance differs from non-version-inclusive (R399 sourceOriginKey)');
  assert(versionIncl.includes(VERSION_1), '13e: version-inclusive provenance contains the sourceEventVersion');

  // Document the gap explicitly.
  const gapMessage = MISSING_CONTRACTS.CLAIM_BRIDGE.description;
  assert(gapMessage.includes('npc-knowledge/v2'), '13f: CLAIM_BRIDGE description references npc-knowledge/v2 key format');
  assert(gapMessage.includes('battle'), '13g: CLAIM_BRIDGE description references battle context');
  assert(seamResult.diagnostic.note.includes('NOT judge-consumable'), '13h: diagnostic note states NOT judge-consumable');
}

// ---------------------------------------------------------------------------
// §14 Trust boundary regressions (R400)
// ---------------------------------------------------------------------------

console.log('\n§14 Trust boundary regressions (R400)');
{
  const sourceRef = makeSourceRef();
  const { record } = seedOutcomeRecord(NPC_A, sourceRef);

  // 14a-14e: Omitting each required parameter individually → DENIED(REQUIRED_PARAMETER_MISSING).
  const omitTests = [
    ['expectedNpcId', '14a'],
    ['expectedSourceSystem', '14b'],
    ['expectedCanonicalSourceEventId', '14c'],
    ['expectedSourceEventVersion', '14d'],
    ['referenceTime', '14e'],
  ];
  for (const [param, label] of omitTests) {
    const opts = fullOpts();
    delete opts[param];
    const r = mapMemoryRecordToJudgeFact(record, opts);
    assert(r.status === 'DENIED' && r.code === 'REQUIRED_PARAMETER_MISSING',
      `${label}: omitting ${param} → DENIED(REQUIRED_PARAMETER_MISSING)`);
  }

  // 14f: Forged knowledgeKey — npcId in key doesn't match record.npcId.
  const forgedKey_npcMismatch = JSON.stringify(['npc-knowledge/v2', NPC_B, NPC_B, SYS, EVENT_ID, 'VERIFIED_OUTCOME', null]);
  const recordForgedNpc = { ...record, knowledgeKey: forgedKey_npcMismatch };
  const r14f = mapMemoryRecordToJudgeFact(recordForgedNpc, fullOpts());
  assert(r14f.status === 'DENIED' && r14f.code === 'KNOWLEDGE_KEY_INCONSISTENT',
    '14f: forged knowledgeKey (npcId mismatch) → DENIED(KNOWLEDGE_KEY_INCONSISTENT)');

  // 14g: Forged knowledgeKey — kind in key doesn't match record.kind.
  const forgedKey_kindMismatch = JSON.stringify(['npc-knowledge/v2', NPC_A, NPC_A, SYS, EVENT_ID, 'HEARD_CLAIM', null]);
  const recordForgedKind = { ...record, knowledgeKey: forgedKey_kindMismatch };
  const r14g = mapMemoryRecordToJudgeFact(recordForgedKind, fullOpts());
  assert(r14g.status === 'DENIED' && r14g.code === 'KNOWLEDGE_KEY_INCONSISTENT',
    '14g: forged knowledgeKey (kind mismatch) → DENIED(KNOWLEDGE_KEY_INCONSISTENT)');

  // 14h: Fabricated future availableAt — without referenceTime being optional this would have passed in R399.
  const r14h = mapMemoryRecordToJudgeFact(record, fullOpts({
    availableAt: '2099-01-01T00:00:00.000Z',
    referenceTime: SNAPSHOT_AT,
  }));
  assert(r14h.status === 'DENIED' && r14h.code === 'FUTURE_KNOWLEDGE',
    '14h: fabricated future availableAt → DENIED(FUTURE_KNOWLEDGE)');

  // 14i: Version-inclusive provenance includes sourceEventVersion.
  const r14i = mapMemoryRecordToJudgeFact(record, fullOpts());
  const prov = r14i.diagnostic.candidateProvenance;
  const parsed14i = JSON.parse(prov);
  assert(parsed14i.length === 4, '14i-1: version-inclusive provenance tuple has 4 elements');
  assert(parsed14i[3] === VERSION_1, '14i-2: 4th element is sourceEventVersion');

  // 14j: Batch with missing expectedNpcId → DENIED upfront (not per-record).
  const opts14j = fullOpts();
  delete opts14j.expectedNpcId;
  const batch14j = buildJudgeKnowledgeFacts(
    { status: 'OK', records: [record] },
    opts14j,
  );
  assert(batch14j.status === 'DENIED' && batch14j.code === 'REQUIRED_PARAMETER_MISSING',
    '14j: batch with missing expectedNpcId → DENIED(REQUIRED_PARAMETER_MISSING) upfront');

  // 14k: diagnostic.note explicitly warns against judge-consumable use.
  const r14k = mapMemoryRecordToJudgeFact(record, fullOpts());
  assert(typeof r14k.diagnostic.note === 'string' && r14k.diagnostic.note.includes('NOT judge-consumable'),
    '14k: diagnostic.note contains NOT judge-consumable warning');

  // 14l: REQUIRED_OPTS export lists all 5 required param names.
  assert(Array.isArray(REQUIRED_OPTS) && REQUIRED_OPTS.length === 5,
    '14l: REQUIRED_OPTS exports 5 required parameter names');
  assert(REQUIRED_OPTS.includes('referenceTime'),
    '14m: REQUIRED_OPTS includes referenceTime (was optional in R399)');
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

console.log(`\n${'─'.repeat(60)}`);
console.log(`JUDGE KNOWLEDGE SEAM TEST SUMMARY: ${passed} passed, ${failed} failed`);
console.log(`TASK: R400-JUDGE-KNOWLEDGE-TRUST-BOUNDARY`);
console.log(`HEAD: (checked at execution time — see manifest)`);
console.log(`MISSING CONTRACTS DOCUMENTED:`);
console.log(`  - ${MISSING_CONTRACTS.AVAILABILITY_TIME.gap}`);
console.log(`  - ${MISSING_CONTRACTS.CLAIM_BRIDGE.gap}`);
console.log(`  - HEARD_CLAIM (UNSUPPORTED_KIND: rumor not mappable to judge knowledge)`);
console.log(`TRUST BOUNDARY (R400):`);
console.log(`  - All 5 authority params required (R399 allowed omitting any)`);
console.log(`  - knowledgeKey validated against actual record fields`);
console.log(`  - Provenance is version-inclusive (R399 omitted sourceEventVersion)`);
console.log(`  - CLAIM_BRIDGE is always a blocking gap (R399 returned OK + warning)`);
console.log(`  - Batch returns MISSING_CONTRACT (R399 returned OK with facts + gap)`);

if (failed > 0) process.exit(1);
