// Idempotent downstream effect-key ledger for F5.
// V126 acknowledged that checkpoint restore can re-emit the same effectKey from oracle.commit()
// returning NEW_KNOWLEDGE again (since the restored oracle no longer has the knowledge row).
// This ledger sits downstream of the oracle and deduplicates by effectKey, ensuring the
// relationship-effect is applied exactly once regardless of how many times NEW_KNOWLEDGE arrives.
//
// EL revision: adds exportState() / createEffectLedger(savedState) so the dedup set survives
// a process restart or ledger recreation. Without export/restore, createEffectLedger() always
// starts with an empty Map — the same effectKey returns APPLIED again after recreation,
// violating the at-most-once claim across checkpoint restores.
//
// Relationship-effect revision (addresses P2 reviewer findings):
//   1. apply() accepts an optional effect { npcId, delta } and stores it atomically with the
//      dedup marker (single Map.set). The relationship state is always derived from the entries
//      Map, never stored separately, so marker and effect are always consistent.
//   2. importLedgerState() validates canonical effectKey/knowledgeKey formats and enforces that
//      npcId, sourceSystem, and eventId match between the two keys (identity binding). appliedAt
//      is validated as a positive finite number. Mismatched or malformed imported snapshots are
//      rejected before the ledger is created.
//   3. apply() returns CONFLICT_MISMATCH when the same effectKey arrives with a different
//      knowledgeKey (mismatched duplicate).
//   4. apply() accepts a _fault injection parameter for atomic-write failure testing.
//
// P2 reviewer findings (second independent review):
//   P2.1 — same effectKey + same knowledgeKey + changed effect payload now returns
//           CONFLICT_MISMATCH EFFECT_PAYLOAD_CONFLICT instead of silently DUPLICATE_SKIPPED.
//   P2.2 — effect.npcId must equal the npcId encoded in the effectKey; rejected in both
//           apply() and importLedgerState() with EFFECT_NPC_IDENTITY_MISMATCH.
//   P2.3 — marker-only (effect=null) and effect-bearing (effect≠null) records for the same
//           effectKey are now treated as a CONFLICT_MISMATCH EFFECT_PAYLOAD_CONFLICT, preventing
//           a marker-only record from silently consuming the effect slot.
//   P2.4 — canonical domain validation: effectType must be 'verified_outcome'; npcId, sourceSystem,
//           eventId must pass validId(); wireKind must be a known WIRE_KINDS value; relay/kind
//           pairing is enforced (VERIFIED_FACT and VERIFIED_UTTERANCE require null relay,
//           HEARD_CLAIM requires a non-null validId relay).
//
// No relationship policy is invented: delta values are provided by callers.
// Not anti-rollback: a caller who restores from an earlier exported snapshot loses entries
// that were applied after that snapshot. No external persistence or D1 guarantee is provided.
// This is a synthetic offline model only — no production economy tables.

import { validId, WIRE_KINDS } from './wire.mjs';

const LEDGER_VERSION = 'chat07b-effect-ledger/v1';
const KNOWN_WIRE_KINDS = new Set(Object.values(WIRE_KINDS));
// VERIFIED_FACT and VERIFIED_UTTERANCE require null relay; HEARD_CLAIM requires non-null relay.
const NULL_RELAY_WIRE_KINDS = new Set([WIRE_KINDS.VERIFIED_OUTCOME, WIRE_KINDS.VERIFIED_UTTERANCE]);

// Canonical effectKey: JSON.stringify(['npc-relationship-effect/v1', npcId, sourceSystem, eventId, effectType])
// P2.4: validates canonical ID namespace and effectType domain.
function parseEffectKey(ek) {
  if (typeof ek !== 'string' || ek.length === 0) return null;
  let arr;
  try { arr = JSON.parse(ek); } catch { return null; }
  if (!Array.isArray(arr) || arr.length !== 5) return null;
  if (arr[0] !== 'npc-relationship-effect/v1') return null;
  if (arr.slice(1).some(e => typeof e !== 'string' || e.length === 0)) return null;
  if (!validId(arr[1]) || !validId(arr[2]) || !validId(arr[3])) return null;
  if (arr[4] !== 'verified_outcome') return null;
  return { npcId: arr[1], sourceSystem: arr[2], eventId: arr[3], effectType: arr[4] };
}

// Canonical knowledgeKey: JSON.stringify(['npc-knowledge/v2', npcId, recipientId, sourceSystem, eventId, wireKind, relayReceiptId])
// P2.4: validates canonical ID namespace, wireKind domain, and relay/kind pairing.
function parseKnowledgeKey(kk) {
  if (typeof kk !== 'string' || kk.length === 0) return null;
  let arr;
  try { arr = JSON.parse(kk); } catch { return null; }
  if (!Array.isArray(arr) || arr.length !== 7) return null;
  if (arr[0] !== 'npc-knowledge/v2') return null;
  if (arr.slice(1, 6).some(e => typeof e !== 'string' || e.length === 0)) return null;
  if (arr[6] !== null && (typeof arr[6] !== 'string' || arr[6].length === 0)) return null;
  if (!validId(arr[1]) || !validId(arr[2]) || !validId(arr[3]) || !validId(arr[4])) return null;
  if (!KNOWN_WIRE_KINDS.has(arr[5])) return null;
  if (NULL_RELAY_WIRE_KINDS.has(arr[5]) && arr[6] !== null) return null;
  if (!NULL_RELAY_WIRE_KINDS.has(arr[5]) && arr[6] === null) return null;
  if (arr[6] !== null && !validId(arr[6])) return null;
  return { npcId: arr[1], recipientId: arr[2], sourceSystem: arr[3], eventId: arr[4], wireKind: arr[5], relayReceiptId: arr[6] };
}

function identityMatches(ek, kk) {
  return ek.npcId === kk.npcId && ek.sourceSystem === kk.sourceSystem && ek.eventId === kk.eventId;
}

// P2.1 + P2.3: deep equality for effect payloads; null/non-null mismatch returns false.
function effectsEqual(a, b) {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  return a.npcId === b.npcId && a.delta === b.delta;
}

export function importLedgerState(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new TypeError('INVALID_LEDGER_STATE');
  if (raw.version !== LEDGER_VERSION) throw new TypeError('LEDGER_VERSION_MISMATCH');
  if (!Array.isArray(raw.entries)) throw new TypeError('INVALID_LEDGER_ENTRIES');
  const map = new Map();
  for (const entry of raw.entries) {
    if (entry === null || typeof entry !== 'object') throw new TypeError('INVALID_LEDGER_ENTRY');
    if (typeof entry.effectKey !== 'string' || entry.effectKey.length === 0) throw new TypeError('INVALID_ENTRY_EFFECT_KEY');
    if (typeof entry.knowledgeKey !== 'string' || entry.knowledgeKey.length === 0) throw new TypeError('INVALID_ENTRY_KNOWLEDGE_KEY');
    if (typeof entry.appliedAt !== 'number' || !Number.isFinite(entry.appliedAt) || entry.appliedAt <= 0)
      throw new TypeError('INVALID_ENTRY_APPLIED_AT');
    const ek = parseEffectKey(entry.effectKey);
    if (!ek) throw new TypeError('INVALID_ENTRY_EFFECT_KEY_FORMAT');
    const kk = parseKnowledgeKey(entry.knowledgeKey);
    if (!kk) throw new TypeError('INVALID_ENTRY_KNOWLEDGE_KEY_FORMAT');
    if (!identityMatches(ek, kk)) throw new TypeError('ENTRY_IDENTITY_MISMATCH');
    if (map.has(entry.effectKey)) throw new TypeError('DUPLICATE_ENTRY_IN_IMPORT');
    const effect = (entry.effect !== null && entry.effect !== undefined) ? entry.effect : null;
    if (effect !== null) {
      if (typeof effect.npcId !== 'string' || effect.npcId.length === 0 ||
          typeof effect.delta !== 'number' || !Number.isFinite(effect.delta))
        throw new TypeError('INVALID_ENTRY_EFFECT');
      // P2.2: effect.npcId must match the npcId encoded in the effectKey.
      if (effect.npcId !== ek.npcId) throw new TypeError('EFFECT_NPC_IDENTITY_MISMATCH');
    }
    map.set(entry.effectKey, { effectKey: entry.effectKey, knowledgeKey: entry.knowledgeKey, appliedAt: entry.appliedAt, effect });
  }
  return map;
}

export function createEffectLedger(savedState = null) {
  const applied = savedState !== null ? importLedgerState(savedState) : new Map();

  function apply({ effectKey, knowledgeKey, effect = null, _fault = null }) {
    if (typeof effectKey !== 'string' || effectKey.length === 0) throw Error('INVALID_EFFECT_KEY');
    if (typeof knowledgeKey !== 'string' || knowledgeKey.length === 0) throw Error('INVALID_KNOWLEDGE_KEY');

    // Validate canonical formats and shared identity
    const ek = parseEffectKey(effectKey);
    if (!ek) throw Error('INVALID_EFFECT_KEY_FORMAT');
    const kk = parseKnowledgeKey(knowledgeKey);
    if (!kk) throw Error('INVALID_KNOWLEDGE_KEY_FORMAT');
    if (!identityMatches(ek, kk)) throw Error('KEY_IDENTITY_MISMATCH');

    if (effect !== null) {
      if (typeof effect.npcId !== 'string' || effect.npcId.length === 0 ||
          typeof effect.delta !== 'number' || !Number.isFinite(effect.delta))
        throw Error('INVALID_EFFECT');
      // P2.2: effect.npcId must match the npcId encoded in the effectKey.
      if (effect.npcId !== ek.npcId) throw Error('EFFECT_NPC_IDENTITY_MISMATCH');
    }

    const existing = applied.get(effectKey);
    if (existing) {
      if (existing.knowledgeKey !== knowledgeKey) {
        return { status: 'CONFLICT_MISMATCH', reason: 'KNOWLEDGE_KEY_MISMATCH', effectKey, storedKnowledgeKey: existing.knowledgeKey, incomingKnowledgeKey: knowledgeKey };
      }
      // P2.1 + P2.3: reject if the stored and incoming effect payloads differ (including null/non-null mismatch).
      if (!effectsEqual(existing.effect, effect)) {
        return { status: 'CONFLICT_MISMATCH', reason: 'EFFECT_PAYLOAD_CONFLICT', effectKey, storedEffect: existing.effect, incomingEffect: effect };
      }
      return { status: 'DUPLICATE_SKIPPED', reason: 'ALREADY_APPLIED', effectKey, knowledgeKey: existing.knowledgeKey };
    }

    // Fault injection — before atomic write.
    // After this throw neither the marker nor the effect has been applied.
    // A retry with the same arguments will succeed normally.
    if (_fault === 'before_write') throw Error('INJECTED_FAULT_BEFORE_WRITE');

    // Atomic: single Map.set records both the dedup marker and the relationship-effect data.
    // If this succeeds, both are durably recorded together.
    applied.set(effectKey, { effectKey, knowledgeKey, effect, appliedAt: Date.now() });

    // Fault injection — after atomic write.
    // After this throw the marker and effect ARE recorded.
    // A retry returns DUPLICATE_SKIPPED; relationshipState() reflects the applied effect.
    if (_fault === 'after_write') throw Error('INJECTED_FAULT_AFTER_WRITE');

    return { status: 'APPLIED', reason: 'FIRST_APPLICATION', effectKey, knowledgeKey };
  }

  function has(effectKey) {
    return applied.has(effectKey);
  }

  function stats() {
    return { appliedCount: applied.size };
  }

  // Relationship state derived on demand from the entries Map.
  // Always consistent with the dedup set — no separate mutable state.
  // No relationship policy is invented: delta values are set by callers.
  function relationshipState() {
    const state = new Map();
    for (const entry of applied.values()) {
      if (entry.effect !== null) {
        const current = state.get(entry.effect.npcId) ?? 0;
        state.set(entry.effect.npcId, current + entry.effect.delta);
      }
    }
    return Object.fromEntries(state);
  }

  // Returns a plain-JSON snapshot of the current dedup set, including effect data.
  // Create a new ledger from it via createEffectLedger(exportState()).
  // Not anti-rollback: restoring from an earlier snapshot loses later entries.
  function exportState() {
    return {
      version: LEDGER_VERSION,
      entries: Array.from(applied.values()).map(e => ({
        effectKey: e.effectKey,
        knowledgeKey: e.knowledgeKey,
        appliedAt: e.appliedAt,
        effect: e.effect,
      })),
    };
  }

  return Object.freeze({ apply, has, stats, relationshipState, exportState });
}
