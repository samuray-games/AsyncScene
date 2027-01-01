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
//   1. apply() requires a non-null effect { npcId, delta } and stores it atomically with the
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
//   P2.3 — null effect is rejected (EFFECT_REQUIRED) before any Map lookup; a null apply can
//           no longer consume the effect slot and block a later valid delivery.
//   P2.4 — canonical domain validation: effectType must be 'verified_outcome'; IDs must pass
//           validId(); knowledgeKey wireKind must be VERIFIED_FACT (the only kind that pairs
//           with an effectKey per wire.buildKeys); npcId must equal recipientId (wire.buildKeys
//           invariant); relay must be null (VERIFIED_FACT pairs with no relay).
//
// Remaining invariant corrections (coordinator source inspection):
//   C1 — EFFECT_REQUIRED: apply() and importLedgerState() reject null/missing effect.
//        A null apply no longer occupies the effectKey slot and blocks a later valid delivery.
//   C2 — Canonical serialization: parseEffectKey and parseKnowledgeKey re-serialize the parsed
//        array and reject the input if it differs, preventing equivalent-but-distinct JSON
//        strings from producing duplicate Map entries for the same logical key.
//   C3 — Wire-derived identity/kind binding: knowledgeKey wireKind restricted to VERIFIED_FACT,
//        relay enforced null, and npcId === recipientId enforced — matching wire.buildKeys.
//   C4 — Payload detachment: effect objects are deep-copied on apply, import, export, and in
//        conflict results. Caller mutation cannot alter validated relationship state.
//   C5 — Input boundary trust contract: the complete caller-supplied call surface is normalized
//        before any value is read. apply() normalizes its outer argument before destructuring.
//        importLedgerState() normalizes its root argument and entries collection before iteration.
//        Every effect and entry object is also normalized individually. All normalization uses
//        Object.getOwnPropertyDescriptor to read values without invoking caller-controlled code.
//        Rejects Proxy objects, accessor descriptors, wrong prototypes and non-dense arrays
//        (including custom own Symbol.iterator) at every boundary.
//
// No relationship policy is invented: delta values are provided by callers.
// Not anti-rollback: a caller who restores from an earlier exported snapshot loses entries
// that were applied after that snapshot. No external persistence or D1 guarantee is provided.
// This is a synthetic offline model only — no production economy tables.

import { types } from 'node:util';
import { validId, WIRE_KINDS } from './wire.mjs';

const LEDGER_VERSION = 'chat07b-effect-ledger/v1';

// Canonical effectKey: JSON.stringify(['npc-relationship-effect/v1', npcId, sourceSystem, eventId, effectType])
// C2: re-serializes and rejects non-canonical strings. P2.4: ID namespace and effectType domain.
function parseEffectKey(ek) {
  if (typeof ek !== 'string' || ek.length === 0) return null;
  let arr;
  try { arr = JSON.parse(ek); } catch { return null; }
  if (!Array.isArray(arr) || arr.length !== 5) return null;
  if (arr[0] !== 'npc-relationship-effect/v1') return null;
  if (arr.slice(1).some(e => typeof e !== 'string' || e.length === 0)) return null;
  if (!validId(arr[1]) || !validId(arr[2]) || !validId(arr[3])) return null;
  if (arr[4] !== 'verified_outcome') return null;
  if (JSON.stringify(arr) !== ek) return null; // C2: canonical serialization guard
  return { npcId: arr[1], sourceSystem: arr[2], eventId: arr[3], effectType: arr[4] };
}

// Canonical knowledgeKey: JSON.stringify(['npc-knowledge/v2', npcId, recipientId, sourceSystem, eventId, wireKind, relayReceiptId])
// C2: re-serializes and rejects non-canonical strings.
// C3: wireKind restricted to VERIFIED_FACT (the only kind paired with an effectKey by wire.buildKeys);
//     relay enforced null; npcId === recipientId enforced (wire.buildKeys invariant).
// P2.4: ID namespace validated.
function parseKnowledgeKey(kk) {
  if (typeof kk !== 'string' || kk.length === 0) return null;
  let arr;
  try { arr = JSON.parse(kk); } catch { return null; }
  if (!Array.isArray(arr) || arr.length !== 7) return null;
  if (arr[0] !== 'npc-knowledge/v2') return null;
  if (arr.slice(1, 6).some(e => typeof e !== 'string' || e.length === 0)) return null;
  if (arr[6] !== null) return null; // C3: VERIFIED_FACT always has null relay
  if (!validId(arr[1]) || !validId(arr[2]) || !validId(arr[3]) || !validId(arr[4])) return null;
  if (arr[5] !== WIRE_KINDS.VERIFIED_OUTCOME) return null; // C3: only VERIFIED_FACT wireKind
  if (arr[1] !== arr[2]) return null; // C3: npcId === recipientId (wire.buildKeys invariant)
  if (JSON.stringify(arr) !== kk) return null; // C2: canonical serialization guard
  return { npcId: arr[1], recipientId: arr[2], sourceSystem: arr[3], eventId: arr[4], wireKind: arr[5], relayReceiptId: null };
}

function identityMatches(ek, kk) {
  return ek.npcId === kk.npcId && ek.sourceSystem === kk.sourceSystem && ek.eventId === kk.eventId;
}

// P2.1: deep equality for effect payloads. Both are always non-null at call sites (C1 enforces this),
// but the null checks are kept as defense-in-depth.
function effectsEqual(a, b) {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  return a.npcId === b.npcId && a.delta === b.delta;
}

// C5: Extract stable primitive values from an effect object before any validation or Map access.
// Rejects Proxy objects, accessor descriptors and wrong prototypes without invoking
// caller-controlled behavior. Returns { npcId, delta } safe for repeated reads.
function normalizeEffect(raw) {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw Error('INVALID_EFFECT');
  if (types.isProxy(raw)) throw Error('UNSAFE_EFFECT');
  const proto = Object.getPrototypeOf(raw);
  if (proto !== Object.prototype && proto !== null) throw Error('UNSAFE_EFFECT');
  const dNpcId = Object.getOwnPropertyDescriptor(raw, 'npcId');
  const dDelta = Object.getOwnPropertyDescriptor(raw, 'delta');
  if (!dNpcId || !Object.hasOwn(dNpcId, 'value') ||
      !dDelta || !Object.hasOwn(dDelta, 'value'))
    throw Error('UNSAFE_EFFECT');
  return { npcId: dNpcId.value, delta: dDelta.value };
}

// C5: Extract stable values from a ledger entry object before any field validation.
// Rejects Proxy objects, accessor descriptors on required fields and wrong prototypes.
// Returns a plain object with effectKey, knowledgeKey, appliedAt, effect stable for validation.
function normalizeEntry(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new TypeError('INVALID_LEDGER_ENTRY');
  if (types.isProxy(raw)) throw new TypeError('UNSAFE_ENTRY');
  const proto = Object.getPrototypeOf(raw);
  if (proto !== Object.prototype && proto !== null) throw new TypeError('UNSAFE_ENTRY');
  const dEk = Object.getOwnPropertyDescriptor(raw, 'effectKey');
  const dKk = Object.getOwnPropertyDescriptor(raw, 'knowledgeKey');
  const dAt = Object.getOwnPropertyDescriptor(raw, 'appliedAt');
  const dEff = Object.getOwnPropertyDescriptor(raw, 'effect');
  if (!dEk || !Object.hasOwn(dEk, 'value') ||
      !dKk || !Object.hasOwn(dKk, 'value') ||
      !dAt || !Object.hasOwn(dAt, 'value'))
    throw new TypeError('UNSAFE_ENTRY');
  if (dEff && !Object.hasOwn(dEff, 'value')) throw new TypeError('UNSAFE_ENTRY');
  return {
    effectKey: dEk.value,
    knowledgeKey: dKk.value,
    appliedAt: dAt.value,
    effect: dEff ? dEff.value : undefined,
  };
}

// C5: Normalize the apply() outer argument before destructuring.
// Rejects Proxy objects, accessor descriptors and wrong prototypes without invoking
// caller-controlled behavior. Returns stable {effectKey, knowledgeKey, effect, _fault}.
function normalizeApplyArg(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw Error('INVALID_APPLY_ARG');
  if (types.isProxy(raw)) throw Error('UNSAFE_ARG');
  const proto = Object.getPrototypeOf(raw);
  if (proto !== Object.prototype && proto !== null) throw Error('UNSAFE_ARG');
  const dEk = Object.getOwnPropertyDescriptor(raw, 'effectKey');
  const dKk = Object.getOwnPropertyDescriptor(raw, 'knowledgeKey');
  const dEff = Object.getOwnPropertyDescriptor(raw, 'effect');
  const dFault = Object.getOwnPropertyDescriptor(raw, '_fault');
  if (dEk && !Object.hasOwn(dEk, 'value')) throw Error('UNSAFE_ARG');
  if (dKk && !Object.hasOwn(dKk, 'value')) throw Error('UNSAFE_ARG');
  if (dEff && !Object.hasOwn(dEff, 'value')) throw Error('UNSAFE_ARG');
  if (dFault && !Object.hasOwn(dFault, 'value')) throw Error('UNSAFE_ARG');
  return {
    effectKey: dEk ? dEk.value : undefined,
    knowledgeKey: dKk ? dKk.value : undefined,
    effect: dEff ? dEff.value : null,
    _fault: dFault ? dFault.value : null,
  };
}

// C5: Normalize the importLedgerState() root argument before any field access.
// Rejects Proxy objects, accessor descriptors and wrong prototypes.
// Returns {version, entries} with stable values for further validation.
function normalizeImportArg(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new TypeError('INVALID_LEDGER_STATE');
  if (types.isProxy(raw)) throw new TypeError('UNSAFE_STATE');
  const proto = Object.getPrototypeOf(raw);
  if (proto !== Object.prototype && proto !== null) throw new TypeError('UNSAFE_STATE');
  const dVersion = Object.getOwnPropertyDescriptor(raw, 'version');
  const dEntries = Object.getOwnPropertyDescriptor(raw, 'entries');
  if (dVersion && !Object.hasOwn(dVersion, 'value')) throw new TypeError('UNSAFE_STATE');
  if (dEntries && !Object.hasOwn(dEntries, 'value')) throw new TypeError('UNSAFE_STATE');
  return {
    version: dVersion ? dVersion.value : undefined,
    entries: dEntries ? dEntries.value : undefined,
  };
}

// C5: Validate and detach the entries collection.
// Requires a dense plain Array.prototype array with safe own data descriptors.
// Rejects Proxy-wrapped arrays, arrays with accessor-indexed elements, sparse arrays,
// and arrays with extra own properties (including overridden Symbol.iterator).
// Never invokes custom iterators or index getters.
function normalizeEntriesArray(arr) {
  if (!Array.isArray(arr)) throw new TypeError('INVALID_LEDGER_ENTRIES');
  if (types.isProxy(arr)) throw new TypeError('UNSAFE_ENTRIES');
  if (Object.getPrototypeOf(arr) !== Array.prototype) throw new TypeError('UNSAFE_ENTRIES');
  const dLen = Object.getOwnPropertyDescriptor(arr, 'length');
  if (!dLen || !Object.hasOwn(dLen, 'value') || typeof dLen.value !== 'number' || !Number.isFinite(dLen.value) || dLen.value < 0)
    throw new TypeError('UNSAFE_ENTRIES');
  const len = dLen.value;
  // All own keys except 'length' must be exactly the string indices '0'..'len-1'.
  // Symbol own keys (including an overridden own Symbol.iterator) are detected as extra keys.
  const ownKeys = Reflect.ownKeys(arr).filter(k => k !== 'length');
  if (ownKeys.length !== len) throw new TypeError('SPARSE_ENTRIES');
  const detached = [];
  for (let i = 0; i < len; i++) {
    if (ownKeys[i] !== String(i)) throw new TypeError('SPARSE_ENTRIES');
    const d = Object.getOwnPropertyDescriptor(arr, String(i));
    if (!d || !Object.hasOwn(d, 'value')) throw new TypeError('UNSAFE_ENTRIES');
    detached.push(d.value);
  }
  return detached;
}

export function importLedgerState(raw) {
  const s = normalizeImportArg(raw);
  if (s.version !== LEDGER_VERSION) throw new TypeError('LEDGER_VERSION_MISMATCH');
  const entries = normalizeEntriesArray(s.entries);
  const map = new Map();
  for (const entry of entries) {
    // C5: normalize entry fields; entries is already detached from caller by normalizeEntriesArray.
    const e = normalizeEntry(entry);
    if (typeof e.effectKey !== 'string' || e.effectKey.length === 0) throw new TypeError('INVALID_ENTRY_EFFECT_KEY');
    if (typeof e.knowledgeKey !== 'string' || e.knowledgeKey.length === 0) throw new TypeError('INVALID_ENTRY_KNOWLEDGE_KEY');
    if (typeof e.appliedAt !== 'number' || !Number.isFinite(e.appliedAt) || e.appliedAt <= 0)
      throw new TypeError('INVALID_ENTRY_APPLIED_AT');
    const ek = parseEffectKey(e.effectKey);
    if (!ek) throw new TypeError('INVALID_ENTRY_EFFECT_KEY_FORMAT');
    const kk = parseKnowledgeKey(e.knowledgeKey);
    if (!kk) throw new TypeError('INVALID_ENTRY_KNOWLEDGE_KEY_FORMAT');
    if (!identityMatches(ek, kk)) throw new TypeError('ENTRY_IDENTITY_MISMATCH');
    if (map.has(e.effectKey)) throw new TypeError('DUPLICATE_ENTRY_IN_IMPORT');
    // C1: effect is required; null/missing entries are rejected.
    if (e.effect === null || e.effect === undefined) throw new TypeError('EFFECT_REQUIRED');
    // C5: normalize and detach effect before validation and storage.
    const safeEffect = normalizeEffect(e.effect);
    if (typeof safeEffect.npcId !== 'string' || safeEffect.npcId.length === 0 ||
        typeof safeEffect.delta !== 'number' || !Number.isFinite(safeEffect.delta))
      throw new TypeError('INVALID_ENTRY_EFFECT');
    // P2.2: effect.npcId must match the npcId encoded in the effectKey.
    if (safeEffect.npcId !== ek.npcId) throw new TypeError('EFFECT_NPC_IDENTITY_MISMATCH');
    map.set(e.effectKey, { effectKey: e.effectKey, knowledgeKey: e.knowledgeKey, appliedAt: e.appliedAt, effect: { npcId: safeEffect.npcId, delta: safeEffect.delta } });
  }
  return map;
}

export function createEffectLedger(savedState = null) {
  const applied = savedState !== null ? importLedgerState(savedState) : new Map();

  function apply(rawArg) {
    // C5: normalize outer argument before destructuring to prevent getter/Proxy attacks.
    const { effectKey, knowledgeKey, effect, _fault } = normalizeApplyArg(rawArg);
    if (typeof effectKey !== 'string' || effectKey.length === 0) throw Error('INVALID_EFFECT_KEY');
    if (typeof knowledgeKey !== 'string' || knowledgeKey.length === 0) throw Error('INVALID_KNOWLEDGE_KEY');

    // Validate canonical formats and shared identity
    const ek = parseEffectKey(effectKey);
    if (!ek) throw Error('INVALID_EFFECT_KEY_FORMAT');
    const kk = parseKnowledgeKey(knowledgeKey);
    if (!kk) throw Error('INVALID_KNOWLEDGE_KEY_FORMAT');
    if (!identityMatches(ek, kk)) throw Error('KEY_IDENTITY_MISMATCH');

    // C1: effect is required; null/missing effect is rejected before any Map lookup.
    if (effect === null || effect === undefined) throw Error('EFFECT_REQUIRED');
    // C5: normalize and detach effect once before any Map access, validation, or storage.
    // safeEffect values are stable primitives — no subsequent reads invoke caller-controlled code.
    const safeEffect = normalizeEffect(effect);
    if (typeof safeEffect.npcId !== 'string' || safeEffect.npcId.length === 0 ||
        typeof safeEffect.delta !== 'number' || !Number.isFinite(safeEffect.delta))
      throw Error('INVALID_EFFECT');
    // P2.2: effect.npcId must match the npcId encoded in the effectKey.
    if (safeEffect.npcId !== ek.npcId) throw Error('EFFECT_NPC_IDENTITY_MISMATCH');

    const existing = applied.get(effectKey);
    if (existing) {
      if (existing.knowledgeKey !== knowledgeKey) {
        return { status: 'CONFLICT_MISMATCH', reason: 'KNOWLEDGE_KEY_MISMATCH', effectKey, storedKnowledgeKey: existing.knowledgeKey, incomingKnowledgeKey: knowledgeKey };
      }
      // P2.1: reject if the stored and incoming effect payloads differ.
      if (!effectsEqual(existing.effect, safeEffect)) {
        // C4: deep-copy effect fields in conflict results so caller mutation cannot alter stored state.
        return { status: 'CONFLICT_MISMATCH', reason: 'EFFECT_PAYLOAD_CONFLICT', effectKey,
          storedEffect: { npcId: existing.effect.npcId, delta: existing.effect.delta },
          incomingEffect: { npcId: safeEffect.npcId, delta: safeEffect.delta } };
      }
      return { status: 'DUPLICATE_SKIPPED', reason: 'ALREADY_APPLIED', effectKey, knowledgeKey: existing.knowledgeKey };
    }

    // Fault injection — before atomic write.
    // After this throw neither the marker nor the effect has been applied.
    // A retry with the same arguments will succeed normally.
    if (_fault === 'before_write') throw Error('INJECTED_FAULT_BEFORE_WRITE');

    // Atomic: single Map.set records both the dedup marker and the relationship-effect data.
    // C4/C5: safeEffect is already a detached copy; store its primitive values directly.
    // If this succeeds, both are durably recorded together.
    applied.set(effectKey, { effectKey, knowledgeKey, effect: { npcId: safeEffect.npcId, delta: safeEffect.delta }, appliedAt: Date.now() });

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
  // All stored entries carry a non-null effect (C1 enforces this at apply/import time).
  function relationshipState() {
    const state = new Map();
    for (const entry of applied.values()) {
      const current = state.get(entry.effect.npcId) ?? 0;
      state.set(entry.effect.npcId, current + entry.effect.delta);
    }
    return Object.fromEntries(state);
  }

  // Returns a plain-JSON snapshot of the current dedup set, including effect data.
  // Create a new ledger from it via createEffectLedger(exportState()).
  // Not anti-rollback: restoring from an earlier snapshot loses later entries.
  // C4: effect objects are deep-copied so caller mutation cannot alter restored-ledger state.
  function exportState() {
    return {
      version: LEDGER_VERSION,
      entries: Array.from(applied.values()).map(e => ({
        effectKey: e.effectKey,
        knowledgeKey: e.knowledgeKey,
        appliedAt: e.appliedAt,
        effect: { npcId: e.effect.npcId, delta: e.effect.delta },
      })),
    };
  }

  return Object.freeze({ apply, has, stats, relationshipState, exportState });
}
