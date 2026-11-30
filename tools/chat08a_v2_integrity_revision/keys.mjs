// Canonical key utilities for Chat08A V2 integrity revision.
// Pinned source: 81b700a57f682229b87673d648db184b79322d4f (PR #477).
// Key format changes from V123: source-origin/v2 → event-origin/v1 (F3);
// field name: eventId → canonicalSourceEventId (F3).
import { types as nodeTypes } from 'node:util';

export const KNOWLEDGE_KINDS = Object.freeze(['VERIFIED_OUTCOME', 'VERIFIED_UTTERANCE', 'HEARD_CLAIM']);

export const validId = s => typeof s === 'string' && /^fixture-v2:[a-z0-9][a-z0-9:._-]{0,127}$/i.test(s);

export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

export function copyJsonData(value, active = new WeakSet()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || Object.is(value, -0)) throw new TypeError('NON_CANONICAL_NUMBER');
    return value;
  }
  if (typeof value !== 'object') throw new TypeError('NON_JSON_DATA');
  if (nodeTypes.isProxy(value)) throw new TypeError('PROXY_JSON_DATA');
  if (active.has(value)) throw new TypeError('CYCLIC_JSON_DATA');
  active.add(value);
  try {
    if (Array.isArray(value)) {
      if (Object.getPrototypeOf(value) !== Array.prototype) throw new TypeError('NON_PLAIN_ARRAY');
      const ownKeys = Reflect.ownKeys(value).filter(k => k !== 'length');
      if (ownKeys.length !== value.length || ownKeys.some((k, i) => k !== String(i))) throw new TypeError('NON_DENSE_ARRAY');
      const copy = [];
      for (let i = 0; i < value.length; i++) {
        const d = Object.getOwnPropertyDescriptor(value, i);
        if (!d || !d.enumerable || !Object.hasOwn(d, 'value')) throw new TypeError('ACCESSOR_OR_HIDDEN_ITEM');
        copy.push(copyJsonData(d.value, active));
      }
      return copy;
    }
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) throw new TypeError('NON_PLAIN_OBJECT');
    const copy = {};
    for (const k of Reflect.ownKeys(value)) {
      if (typeof k !== 'string') throw new TypeError('SYMBOL_KEY');
      const d = Object.getOwnPropertyDescriptor(value, k);
      if (!d || !d.enumerable || !Object.hasOwn(d, 'value')) throw new TypeError('ACCESSOR_OR_HIDDEN_FIELD');
      copy[k] = copyJsonData(d.value, active);
    }
    return copy;
  } finally { active.delete(value); }
}

export function stableJson(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || Object.is(value, -0)) throw new TypeError('NON_CANONICAL_NUMBER');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    if (Reflect.ownKeys(value).filter(k => k !== 'length').length !== value.length) throw new TypeError('NON_DENSE_ARRAY');
    return `[${value.map(stableJson).join(',')}]`;
  }
  if (!isRecord(value)) throw new TypeError('NON_JSON_RECORD');
  return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stableJson(value[k])}`).join(',')}}`;
}

// F3: sourceRef uses canonicalSourceEventId (not eventId); sourceOriginKey uses event-origin/v1.
export function sourceRefValid(ref) {
  return isRecord(ref)
    && Object.keys(ref).sort().join(',') === 'canonicalSourceEventId,sourceEventVersion,sourceSystem'
    && validId(ref.sourceSystem)
    && validId(ref.canonicalSourceEventId)
    && validId(ref.sourceEventVersion);
}

// F3: canonical tuple uses event-origin/v1, not source-origin/v2.
export function sourceOriginKey(ref) {
  if (!sourceRefValid(ref)) throw new TypeError('INVALID_SOURCE_ORIGIN');
  return JSON.stringify(['event-origin/v1', ref.sourceSystem, ref.canonicalSourceEventId]);
}

// F3: npc-knowledge/v2 with canonical field ordering (npcId × recipientId × sourceSystem × eventId × kind × relay).
export function knowledgeKey({ npcId, recipientId, sourceSystem, canonicalSourceEventId, kind, relayReceiptId = null }) {
  if (!validId(npcId) || npcId !== recipientId || !validId(sourceSystem) || !validId(canonicalSourceEventId)
    || !KNOWLEDGE_KINDS.includes(kind)) throw new TypeError('INVALID_KNOWLEDGE_KEY_INPUT');
  if ((kind === 'HEARD_CLAIM') !== (relayReceiptId !== null) || (relayReceiptId !== null && !validId(relayReceiptId))) {
    throw new TypeError('RELAY_RECEIPT_REQUIRED_FOR_CLAIM');
  }
  return JSON.stringify(['npc-knowledge/v2', npcId, recipientId, sourceSystem, canonicalSourceEventId, kind, relayReceiptId]);
}

// F3: npc-relationship-effect/v1, not npc-effect/v2.
export function effectKey({ npcId, sourceSystem, canonicalSourceEventId }) {
  if (!validId(npcId) || !validId(sourceSystem) || !validId(canonicalSourceEventId)) return null;
  return JSON.stringify(['npc-relationship-effect/v1', npcId, sourceSystem, canonicalSourceEventId, 'verified_outcome']);
}
