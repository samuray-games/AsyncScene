// Judge Knowledge Seam — R399-08A-06 / R400 trust boundary correction
//
// Maps accepted 08A NPC memory records (readForRecipient output) to accepted
// 06 judge knownFacts / permittedKnowledgeByJudge entries.
//
// Read-only dependencies (not modified):
//   tools/chat08a_v2_integrity_revision/**   (08A memory model, keys)
//   tools/chat06_trusted_final_issuer/**     (06 issuer adapter)
//   chat06-judge-fixtures/**                 (judge evaluator)
//
// R400 trust boundary: ALL authority parameters are REQUIRED.
// Omitting any allows unauthorized knowledge through the trust boundary.
//
// MISSING CONTRACT — AVAILABILITY_TIME:
//   08A records carry addedAt (logical clock integer), not wall-clock time.
//   Caller MUST supply availableAt (canonical UTC ISO string) per record.
//   Omitting it causes this seam to return MISSING_CONTRACT.
//
// MISSING CONTRACT — CLAIM_BRIDGE:
//   This seam produces candidateClaimId = record.knowledgeKey (08A composite key).
//   These IDs do not match battle line claimIds. No bridge contract is defined.
//   Judge-consumable facts are NEVER emitted while this bridge contract is absent.
//   The seam returns diagnostic-only results (explicitly NOT judge-consumable).
//
// No implementation changes to 08A, 06, or judge fixtures.
// No production authority, shared server, D1, deployment, or Mac dependency.

import {
  sourceRefValid,
  validId,
  KNOWLEDGE_KINDS,
} from '../chat08a_v2_integrity_revision/keys.mjs';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const SUPPORTED_KINDS = Object.freeze(['VERIFIED_OUTCOME', 'VERIFIED_UTTERANCE']);
export const UNSUPPORTED_KINDS = Object.freeze(['HEARD_CLAIM']);

/**
 * All five parameters are required. Omitting any allows unauthorized knowledge
 * through the trust boundary.
 */
export const REQUIRED_OPTS = Object.freeze([
  'expectedNpcId',
  'expectedSourceSystem',
  'expectedCanonicalSourceEventId',
  'expectedSourceEventVersion',
  'referenceTime',
]);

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
      'No defined mapping from 08A npc-knowledge/v2 composite keys to battle line claimIds.',
      'candidateClaimId is a JSON-encoded npc-knowledge/v2 key; it will not match battle',
      'line claimIds without a separate authorized bridge contract.',
      'Judge-consumable facts are NOT emitted while this bridge contract is absent.',
    ].join(' '),
  }),
});

// ---------------------------------------------------------------------------
// Exported utility: version-inclusive provenance
// ---------------------------------------------------------------------------

/**
 * Derives version-inclusive provenance from a sourceRef.
 * Unlike sourceOriginKey (which omits sourceEventVersion), this binds the
 * provenance to the exact version so records with the same event but different
 * versions produce distinct provenances.
 */
export function versionInclusiveProvenance(sourceRef) {
  return JSON.stringify([
    'event-origin/v1',
    sourceRef.sourceSystem,
    sourceRef.canonicalSourceEventId,
    sourceRef.sourceEventVersion,
  ]);
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function failClosed(code, reason) {
  return Object.freeze({ status: 'DENIED', code, reason });
}

function missingContract(gapKey, extraFields = {}) {
  const { gap, description } = MISSING_CONTRACTS[gapKey];
  return Object.freeze({ status: 'MISSING_CONTRACT', gap, description, ...extraFields });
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

/**
 * Validates that record.knowledgeKey encodes the same fields as the actual record.
 * Format: JSON.stringify(['npc-knowledge/v2', npcId, recipientId, sourceSystem,
 *                         canonicalSourceEventId, kind, relayReceiptId])
 * Returns null if consistent, or an error code string if inconsistent.
 */
function validateKnowledgeKeyConsistency(record) {
  let parsed;
  try {
    parsed = JSON.parse(record.knowledgeKey);
  } catch {
    return 'NOT_JSON';
  }
  if (!Array.isArray(parsed) || parsed.length !== 7) return 'WRONG_STRUCTURE';
  if (parsed[0] !== 'npc-knowledge/v2') return 'WRONG_PREFIX';
  if (parsed[1] !== record.npcId) return 'NPC_ID_MISMATCH';
  if (parsed[2] !== record.npcId) return 'RECIPIENT_ID_MISMATCH'; // recipientId must equal npcId for self-knowledge
  if (parsed[3] !== record.sourceRef.sourceSystem) return 'SOURCE_SYSTEM_MISMATCH';
  if (parsed[4] !== record.sourceRef.canonicalSourceEventId) return 'EVENT_ID_MISMATCH';
  if (parsed[5] !== record.kind) return 'KIND_MISMATCH';
  // For VERIFIED_OUTCOME and VERIFIED_UTTERANCE, relayReceiptId must be null.
  if (record.kind !== 'HEARD_CLAIM' && parsed[6] !== null) return 'UNEXPECTED_RELAY_RECEIPT';
  return null;
}

// ---------------------------------------------------------------------------
// Core: map one 08A record to one judge fact entry
// ---------------------------------------------------------------------------

/**
 * Maps a single record from readForRecipient.records toward a judge knownFacts
 * entry. Because no claim bridge contract is defined, this always returns
 * MISSING_CONTRACT(MISSING_CLAIM_BRIDGE) with a diagnostic payload when all
 * other checks pass. The diagnostic is NOT judge-consumable.
 *
 * Required opts (R400 trust boundary — all must be supplied):
 *   expectedNpcId                  — must equal record.npcId
 *   expectedSourceSystem           — must equal record.sourceRef.sourceSystem
 *   expectedCanonicalSourceEventId — must equal the field
 *   expectedSourceEventVersion     — must equal the field (wrong version → DENIED)
 *   referenceTime                  — canonical UTC ISO; availableAt must be ≤ this
 *
 * Also required (triggers MISSING_CONTRACT gap if absent, not programming error):
 *   availableAt                    — canonical UTC ISO; not in 08A record
 *
 * Returns one of:
 *   { status:'DENIED',            code, reason }
 *   { status:'UNSUPPORTED_KIND',  kind, reason }
 *   { status:'MISSING_CONTRACT',  gap:'MISSING_AVAILABILITY_TIME', description }
 *   { status:'MISSING_CONTRACT',  gap:'MISSING_CLAIM_BRIDGE', description,
 *     diagnostic:{ candidateClaimId, candidateProvenance, candidateAvailableAt, note } }
 *
 * NOTE: { status:'OK' } is never returned while MISSING_CLAIM_BRIDGE is unresolved.
 */
export function mapMemoryRecordToJudgeFact(record, opts = {}) {
  // --- Step 1: Record shape ---
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    return failClosed('INVALID_RECORD', 'record must be a non-null plain object');
  }

  // --- Step 2: Kind (checked before required params — kind is on the record itself) ---
  if (!KNOWLEDGE_KINDS.includes(record.kind)) {
    return failClosed('UNKNOWN_KIND', `unrecognised kind: ${record.kind}`);
  }
  if (!SUPPORTED_KINDS.includes(record.kind)) {
    return unsupportedKind(record.kind);
  }

  // --- Step 3: Required authority parameters (all five must be supplied) ---
  const {
    expectedNpcId,
    expectedSourceSystem,
    expectedCanonicalSourceEventId,
    expectedSourceEventVersion,
    availableAt,
    referenceTime,
  } = opts;

  for (const [name, val] of [
    ['expectedNpcId', expectedNpcId],
    ['expectedSourceSystem', expectedSourceSystem],
    ['expectedCanonicalSourceEventId', expectedCanonicalSourceEventId],
    ['expectedSourceEventVersion', expectedSourceEventVersion],
    ['referenceTime', referenceTime],
  ]) {
    if (val === null || val === undefined) {
      return failClosed(
        'REQUIRED_PARAMETER_MISSING',
        `${name} is required; omitting it allows unauthorized knowledge through the trust boundary`,
      );
    }
    if (typeof val !== 'string' || val.length === 0) {
      return failClosed('INVALID_PARAMETER', `${name} must be a non-empty string`);
    }
  }

  // --- Step 4: availableAt (missing = contract gap, not programming error) ---
  if (availableAt === null || availableAt === undefined) {
    return missingContract('AVAILABILITY_TIME');
  }
  if (typeof availableAt !== 'string' || availableAt.length === 0) {
    return failClosed('INVALID_AVAILABILITY_TIME', 'availableAt must be a non-empty string when provided');
  }

  // --- Step 5: NPC identity ---
  if (!validId(record.npcId)) {
    return failClosed('INVALID_NPC_ID', 'record.npcId is not a valid fixture-v2 identifier');
  }
  if (record.npcId !== expectedNpcId) {
    return failClosed(
      'FOREIGN_NPC_KNOWLEDGE',
      `record.npcId (${record.npcId}) does not match expectedNpcId (${expectedNpcId}); foreign NPC records must not enter this judge's knowledge`,
    );
  }

  // --- Step 6: sourceRef validity ---
  if (!sourceRefValid(record.sourceRef)) {
    return failClosed('INVALID_SOURCE_REF', 'record.sourceRef is missing or malformed; provenance cannot be derived');
  }

  // --- Step 7: Source identity and version (all required, all must match exactly) ---
  if (record.sourceRef.sourceSystem !== expectedSourceSystem) {
    return failClosed(
      'SOURCE_SYSTEM_MISMATCH',
      `record sourceSystem (${record.sourceRef.sourceSystem}) ≠ expected (${expectedSourceSystem})`,
    );
  }
  if (record.sourceRef.canonicalSourceEventId !== expectedCanonicalSourceEventId) {
    return failClosed(
      'SOURCE_EVENT_MISMATCH',
      `record canonicalSourceEventId (${record.sourceRef.canonicalSourceEventId}) ≠ expected (${expectedCanonicalSourceEventId})`,
    );
  }
  if (record.sourceRef.sourceEventVersion !== expectedSourceEventVersion) {
    return failClosed(
      'WRONG_SOURCE_VERSION',
      `record sourceEventVersion (${record.sourceRef.sourceEventVersion}) ≠ expected (${expectedSourceEventVersion}); stale or future version rejected`,
    );
  }

  // --- Step 8: knowledgeKey consistency (fields must match actual record fields) ---
  const keyError = validateKnowledgeKeyConsistency(record);
  if (keyError) {
    return failClosed(
      'KNOWLEDGE_KEY_INCONSISTENT',
      `knowledgeKey does not match actual record fields: ${keyError}`,
    );
  }

  // --- Step 9: Temporal validation (availableAt format + ≤ referenceTime) ---
  const { ms: availableAtMs, error: availableAtError } = parseIso(availableAt, 'availableAt');
  if (availableAtError) {
    return failClosed('INVALID_AVAILABILITY_TIME', availableAtError);
  }
  const { ms: referenceMs, error: referenceError } = parseIso(referenceTime, 'referenceTime');
  if (referenceError) {
    return failClosed('INVALID_REFERENCE_TIME', referenceError);
  }
  if (availableAtMs > referenceMs) {
    return failClosed(
      'FUTURE_KNOWLEDGE',
      `availableAt (${availableAt}) is after referenceTime (${referenceTime}); knowledge was not available at the judge snapshot`,
    );
  }

  // --- Step 10: MISSING_CLAIM_BRIDGE (always absent) ---
  // All prior checks passed. No claim bridge contract is defined, so we cannot
  // emit a judge-consumable fact. Return diagnostic-only result.
  const candidateClaimId = record.knowledgeKey;
  const candidateProvenance = versionInclusiveProvenance(record.sourceRef);

  return missingContract('CLAIM_BRIDGE', {
    diagnostic: Object.freeze({
      candidateClaimId,
      candidateProvenance,
      candidateAvailableAt: availableAt,
      note: 'Diagnostic only — NOT judge-consumable. candidateClaimId is a npc-knowledge/v2 composite key; it will not match battle line claimIds without a separate authorized bridge contract.',
    }),
  });
}

// ---------------------------------------------------------------------------
// Batch helper: build diagnostics list from readForRecipient output
// ---------------------------------------------------------------------------

/**
 * Processes all records in a readForRecipient result against the same opts.
 * Because MISSING_CLAIM_BRIDGE is always absent, this never returns
 * judge-consumable facts. It returns a full diagnostic report of all records.
 *
 * Required opts: same five as mapMemoryRecordToJudgeFact (all REQUIRED_OPTS).
 * Also requires availableAt (triggers MISSING_CONTRACT gaps if absent).
 *
 * Returns:
 *   { status:'DENIED',            code, reason }                — invalid input or missing required opts
 *   { status:'MISSING_CONTRACT',  diagnostics, gaps,            — when any contract gap encountered
 *                                 missingContractGaps }
 *   { status:'DENIED',            code:'NO_MAPPABLE_RECORDS',   — all records rejected/unsupported,
 *                                 gaps, missingContractGaps }     no contract gap
 *
 * NOTE: { status:'OK' } is never returned while MISSING_CLAIM_BRIDGE is unresolved.
 */
export function buildJudgeKnowledgeFacts(memoryResult, opts = {}) {
  if (!memoryResult || typeof memoryResult !== 'object') {
    return failClosed('INVALID_MEMORY_RESULT', 'memoryResult must be a non-null object');
  }
  if (memoryResult.status !== 'OK') {
    return failClosed(
      'DENIED_MEMORY_RESULT',
      `readForRecipient returned status ${memoryResult.status}: ${memoryResult.reason ?? '(no reason)'}`,
    );
  }
  if (!Array.isArray(memoryResult.records)) {
    return failClosed('INVALID_MEMORY_RESULT', 'memoryResult.records must be an array');
  }

  // Upfront validation: all required opts must be present for the batch.
  for (const name of REQUIRED_OPTS) {
    const val = opts[name];
    if (val === null || val === undefined) {
      return failClosed(
        'REQUIRED_PARAMETER_MISSING',
        `batch opts.${name} is required; omitting it allows unauthorized knowledge through the trust boundary`,
      );
    }
  }

  const diagnostics = [];
  const gaps = [];
  const contractGapSet = new Set();

  for (const record of memoryResult.records) {
    const result = mapMemoryRecordToJudgeFact(record, opts);
    const kind = record && typeof record === 'object' ? record.kind : '(unknown)';
    const knowledgeKey = record && typeof record === 'object' ? record.knowledgeKey : '(unknown)';

    gaps.push(Object.freeze({ kind, knowledgeKey, result }));

    if (result.status === 'MISSING_CONTRACT') {
      contractGapSet.add(result.gap);
      if (result.gap === MISSING_CONTRACTS.CLAIM_BRIDGE.gap && result.diagnostic) {
        diagnostics.push(Object.freeze({ kind, knowledgeKey, diagnostic: result.diagnostic }));
      }
    }
  }

  const missingContractGaps = Object.freeze([...contractGapSet]);

  if (contractGapSet.size > 0) {
    return Object.freeze({
      status: 'MISSING_CONTRACT',
      diagnostics: Object.freeze(diagnostics),
      gaps: Object.freeze(gaps),
      missingContractGaps,
    });
  }

  // All records were DENIED or UNSUPPORTED_KIND — no contract gap but no facts.
  return Object.freeze({
    status: 'DENIED',
    code: 'NO_MAPPABLE_RECORDS',
    reason: 'All records were rejected or unsupported; no knowledge produced',
    gaps: Object.freeze(gaps),
    missingContractGaps: Object.freeze([]),
  });
}
