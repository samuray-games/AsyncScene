// Judge Knowledge Seam — R399-08A-06
//
// Maps accepted 08A NPC memory records (readForRecipient output) to accepted
// 06 judge knownFacts / permittedKnowledgeByJudge entries.
//
// Read-only dependencies (not modified):
//   tools/chat08a_v2_integrity_revision/**   (08A memory model, keys)
//   tools/chat06_trusted_final_issuer/**     (06 issuer adapter)
//   chat06-judge-fixtures/**                 (judge evaluator)
//
// Supported kinds:   VERIFIED_OUTCOME, VERIFIED_UTTERANCE
// Unsupported kind:  HEARD_CLAIM  — rumors cannot be mapped to confirmed judge facts
//
// MISSING CONTRACT — AVAILABILITY_TIME:
//   08A records carry addedAt (logical clock integer), not wall-clock time.
//   Caller MUST supply availableAt (canonical UTC ISO string) per record.
//   Omitting it causes this seam to fail closed with MISSING_CONTRACT.
//
// MISSING CONTRACT — CLAIM_BRIDGE:
//   This seam produces claimId = record.knowledgeKey (08A composite key).
//   These claimIds will NOT match battle line claimIds unless the battle input
//   was explicitly constructed to reference these composite key strings.
//   No defined bridge between 08A knowledgeKeys and battle line claimIds exists.
//   This gap is documented here and must not be papered over by inference.
//
// No implementation changes to 08A, 06, or judge fixtures.
// No production authority, shared server, D1, deployment, or Mac dependency.

import {
  sourceOriginKey,
  sourceRefValid,
  validId,
  KNOWLEDGE_KINDS,
} from '../chat08a_v2_integrity_revision/keys.mjs';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const SUPPORTED_KINDS = Object.freeze(['VERIFIED_OUTCOME', 'VERIFIED_UTTERANCE']);
export const UNSUPPORTED_KINDS = Object.freeze(['HEARD_CLAIM']);

/** Enumeration of missing contracts this seam surfaces when failing closed. */
export const MISSING_CONTRACTS = Object.freeze({
  AVAILABILITY_TIME: Object.freeze({
    gap: 'MISSING_AVAILABILITY_TIME',
    description: [
      '08A memory records carry addedAt (logical clock integer), not wall-clock time.',
      'Caller must supply availableAt (canonical UTC ISO string) for each mapping.',
      'Without it the seam cannot populate the required knownFacts.availableAt field.',
    ].join(' '),
  }),
  CLAIM_BRIDGE: Object.freeze({
    gap: 'MISSING_CLAIM_BRIDGE',
    description: [
      'This seam produces claimId = record.knowledgeKey (08A npc-knowledge/v2 composite key).',
      'These IDs will not match battle line claimIds unless the battle was explicitly',
      'constructed with these composite keys as claimIds.',
      'No defined mapping contract from 08A knowledgeKeys to battle line claimIds exists.',
    ].join(' '),
  }),
});

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function failClosed(code, reason) {
  return Object.freeze({ status: 'DENIED', code, reason });
}

function missingContract(gapKey) {
  const { gap, description } = MISSING_CONTRACTS[gapKey];
  return Object.freeze({ status: 'MISSING_CONTRACT', gap, description });
}

function unsupportedKind(kind) {
  return Object.freeze({
    status: 'UNSUPPORTED_KIND',
    kind,
    reason: `${kind} records cannot be mapped to judge knownFacts; only VERIFIED_OUTCOME and VERIFIED_UTTERANCE are supported`,
  });
}

function parseIso(str, label) {
  if (typeof str !== 'string' || str.length === 0) return { error: `${label} must be a non-empty string` };
  const ms = Date.parse(str);
  if (!Number.isFinite(ms)) return { error: `${label} must be a valid ISO timestamp` };
  if (new Date(ms).toISOString() !== str) return { error: `${label} must be a canonical UTC ISO timestamp (e.g. 2026-01-01T00:00:00.000Z)` };
  return { ms };
}

// ---------------------------------------------------------------------------
// Core: map one 08A record to one judge fact entry
// ---------------------------------------------------------------------------

/**
 * Maps a single record from readForRecipient.records to a judge knownFacts entry.
 *
 * Arguments:
 *   record — one element of readForRecipient({ status:'OK', records:[...] }).records
 *   opts:
 *     expectedNpcId                 — required; must equal record.npcId
 *     expectedSourceSystem          — optional; if supplied must equal record.sourceRef.sourceSystem
 *     expectedCanonicalSourceEventId — optional; if supplied must equal the field
 *     expectedSourceEventVersion    — optional; if supplied must equal the field (wrong version → DENIED)
 *     availableAt                   — required (not in 08A record); canonical UTC ISO string
 *     referenceTime                 — optional; if supplied, availableAt must be ≤ referenceTime
 *
 * Returns one of:
 *   { status:'OK',                fact: { claimId, provenance, availableAt } }
 *   { status:'DENIED',            code, reason }
 *   { status:'UNSUPPORTED_KIND',  kind, reason }
 *   { status:'MISSING_CONTRACT',  gap, description }
 */
export function mapMemoryRecordToJudgeFact(record, opts = {}) {
  const {
    expectedNpcId,
    expectedSourceSystem,
    expectedCanonicalSourceEventId,
    expectedSourceEventVersion,
    availableAt,
    referenceTime,
  } = opts;

  // --- record shape ---
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    return failClosed('INVALID_RECORD', 'record must be a non-null plain object');
  }

  // --- kind validation ---
  if (!KNOWLEDGE_KINDS.includes(record.kind)) {
    return failClosed('UNKNOWN_KIND', `unrecognised kind: ${record.kind}`);
  }
  if (!SUPPORTED_KINDS.includes(record.kind)) {
    // HEARD_CLAIM — explicit unsupported kind
    return unsupportedKind(record.kind);
  }

  // --- recipient / npcId ---
  if (!validId(record.npcId)) {
    return failClosed('INVALID_NPC_ID', 'record.npcId is not a valid fixture-v2 identifier');
  }
  if (expectedNpcId !== undefined) {
    if (record.npcId !== expectedNpcId) {
      return failClosed(
        'FOREIGN_NPC_KNOWLEDGE',
        `record.npcId (${record.npcId}) does not match expectedNpcId (${expectedNpcId}); foreign NPC records must not enter this judge's knowledge`,
      );
    }
  }

  // --- sourceRef / provenance ---
  if (!sourceRefValid(record.sourceRef)) {
    return failClosed('INVALID_SOURCE_REF', 'record.sourceRef is missing or malformed; provenance cannot be derived');
  }

  // --- source identity / version checks ---
  if (expectedSourceSystem !== undefined && record.sourceRef.sourceSystem !== expectedSourceSystem) {
    return failClosed(
      'SOURCE_SYSTEM_MISMATCH',
      `record sourceSystem (${record.sourceRef.sourceSystem}) ≠ expected (${expectedSourceSystem})`,
    );
  }
  if (expectedCanonicalSourceEventId !== undefined && record.sourceRef.canonicalSourceEventId !== expectedCanonicalSourceEventId) {
    return failClosed(
      'SOURCE_EVENT_MISMATCH',
      `record canonicalSourceEventId (${record.sourceRef.canonicalSourceEventId}) ≠ expected (${expectedCanonicalSourceEventId})`,
    );
  }
  if (expectedSourceEventVersion !== undefined && record.sourceRef.sourceEventVersion !== expectedSourceEventVersion) {
    return failClosed(
      'WRONG_SOURCE_VERSION',
      `record sourceEventVersion (${record.sourceRef.sourceEventVersion}) ≠ expected (${expectedSourceEventVersion}); stale or future version rejected`,
    );
  }

  // --- availability time (MISSING_CONTRACT gap if not supplied) ---
  if (availableAt === null || availableAt === undefined) {
    return missingContract('AVAILABILITY_TIME');
  }
  const { ms: availableAtMs, error: availableAtError } = parseIso(availableAt, 'availableAt');
  if (availableAtError) {
    return failClosed('INVALID_AVAILABILITY_TIME', availableAtError);
  }

  // --- reference time constraint ---
  if (referenceTime !== null && referenceTime !== undefined) {
    const { ms: referenceMs, error: referenceError } = parseIso(referenceTime, 'referenceTime');
    if (referenceError) return failClosed('INVALID_REFERENCE_TIME', referenceError);
    if (availableAtMs > referenceMs) {
      return failClosed(
        'FUTURE_KNOWLEDGE',
        `availableAt (${availableAt}) is after referenceTime (${referenceTime}); knowledge was not available at the judge snapshot`,
      );
    }
  }

  // --- derive claimId and provenance from record ---
  // claimId: the canonical 08A knowledgeKey (npc-knowledge/v2 composite key).
  //   NOTE (MISSING_CONTRACT CLAIM_BRIDGE): this ID will not match battle line
  //   claimIds unless the battle was explicitly built to reference these composite keys.
  const claimId = record.knowledgeKey;

  // provenance: sourceOriginKey from sourceRef (event-origin/v1 canonical tuple).
  const provenance = sourceOriginKey(record.sourceRef);

  return Object.freeze({
    status: 'OK',
    fact: Object.freeze({ claimId, provenance, availableAt }),
    // Surface the claim-bridge gap in every successful mapping so callers
    // are not surprised when these claimIds fail to match battle input claims.
    claimBridgeGap: MISSING_CONTRACTS.CLAIM_BRIDGE,
  });
}

// ---------------------------------------------------------------------------
// Batch helper: build full knownFacts list from readForRecipient output
// ---------------------------------------------------------------------------

/**
 * Builds a judge knownFacts array from all records in a readForRecipient result.
 *
 * Returns:
 *   { status:'OK', facts:[...], gaps:[...], missingContractGaps:[string,...] }
 *   { status:'DENIED', code, reason }
 *
 * gaps: array of { kind, knowledgeKey, result } for every record that did not map.
 * missingContractGaps: deduplicated list of gap identifiers encountered.
 */
export function buildJudgeKnowledgeFacts(memoryResult, opts = {}) {
  if (!memoryResult || typeof memoryResult !== 'object') {
    return failClosed('INVALID_MEMORY_RESULT', 'memoryResult must be a non-null object');
  }
  if (memoryResult.status !== 'OK') {
    return failClosed('DENIED_MEMORY_RESULT', `readForRecipient returned status ${memoryResult.status}: ${memoryResult.reason ?? '(no reason)'}`);
  }
  if (!Array.isArray(memoryResult.records)) {
    return failClosed('INVALID_MEMORY_RESULT', 'memoryResult.records must be an array');
  }

  const facts = [];
  const gaps = [];
  const contractGapSet = new Set();

  for (const record of memoryResult.records) {
    const result = mapMemoryRecordToJudgeFact(record, opts);
    if (result.status === 'OK') {
      facts.push(result.fact);
      // Always note the claim-bridge gap present in every OK result.
      contractGapSet.add(MISSING_CONTRACTS.CLAIM_BRIDGE.gap);
    } else {
      const kind = record && typeof record === 'object' ? record.kind : '(unknown)';
      const knowledgeKey = record && typeof record === 'object' ? record.knowledgeKey : '(unknown)';
      gaps.push(Object.freeze({ kind, knowledgeKey, result }));
      if (result.status === 'MISSING_CONTRACT') contractGapSet.add(result.gap);
    }
  }

  return Object.freeze({
    status: 'OK',
    facts: Object.freeze(facts),
    gaps: Object.freeze(gaps),
    missingContractGaps: Object.freeze([...contractGapSet]),
  });
}
