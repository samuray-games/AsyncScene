// Opaque-ticket authority for Chat08A V2 integrity revision.
// Replaces forgeable fixtureSeal with process-local WeakMap-backed tickets.
// Pinned source: 81b700a57f682229b87673d648db184b79322d4f (PR #477).
//
// Design rationale:
//   fixtureSeal produced a deterministic string anyone holding the domain/issuerId/value
//   could construct. WeakMap keys are object identity — they cannot be serialized,
//   deserialized, or forged from JSON input.
//
// Scope: process-local only. Tickets do not survive restarts, serialization, or
// cross-process transfer. HMAC on snapshot seals is also process-local: it is not
// anti-rollback and does not provide native D1 or any external persistence guarantee.
import { createHmac, randomBytes } from 'node:crypto';
import { copyJsonData, sourceRefValid, validId } from './keys.mjs';

const mkTicket = () => Object.freeze(Object.create(null));

function cloneSourceRef(ref) {
  return Object.freeze({ sourceSystem: ref.sourceSystem, canonicalSourceEventId: ref.canonicalSourceEventId, sourceEventVersion: ref.sourceEventVersion });
}

export function createTicketAuthority() {
  const finalMap = new WeakMap();
  const utteranceMap = new WeakMap();
  const claimMap = new WeakMap();
  const effectMap = new WeakMap();
  const visibilityMap = new WeakMap();
  const snapshotMap = new WeakMap();
  const snapshotKey = randomBytes(32);

  const issuer = Object.freeze({
    // Authorization ticket for a confirmed battle outcome record.
    final(sourceRef, npcId, outcome, battleId = null) {
      if (!sourceRefValid(sourceRef)) throw new TypeError('INVALID_SOURCE_REF');
      if (!validId(npcId)) throw new TypeError('INVALID_NPC_ID');
      const t = mkTicket();
      finalMap.set(t, { sourceRef: cloneSourceRef(sourceRef), npcId, outcome: copyJsonData(outcome), battleId });
      return t;
    },
    // Authorization ticket for a confirmed utterance record.
    utterance(sourceRef, npcId, authorId, utterance) {
      if (!sourceRefValid(sourceRef)) throw new TypeError('INVALID_SOURCE_REF');
      if (!validId(npcId) || !validId(authorId)) throw new TypeError('INVALID_ID');
      const t = mkTicket();
      utteranceMap.set(t, { sourceRef: cloneSourceRef(sourceRef), npcId, authorId, utterance: copyJsonData(utterance) });
      return t;
    },
    // Authorization ticket for a heard-claim (relay) record.
    claim(sourceRef, npcId, relayReceiptId, senderId) {
      if (!sourceRefValid(sourceRef)) throw new TypeError('INVALID_SOURCE_REF');
      if (!validId(npcId) || !validId(relayReceiptId) || !validId(senderId)) throw new TypeError('INVALID_ID');
      const t = mkTicket();
      claimMap.set(t, { sourceRef: cloneSourceRef(sourceRef), npcId, relayReceiptId, senderId });
      return t;
    },
    // Authorization ticket for a relationship effect application.
    effect(sourceRef, npcId) {
      if (!sourceRefValid(sourceRef)) throw new TypeError('INVALID_SOURCE_REF');
      if (!validId(npcId)) throw new TypeError('INVALID_NPC_ID');
      const t = mkTicket();
      effectMap.set(t, { sourceRef: cloneSourceRef(sourceRef), npcId });
      return t;
    },
    // Authorization ticket for a visibility grant (read authorization).
    // Binds to exact recipient npcId and exact sourceRef (all three fields).
    visibility(npcId, sourceRef, allowed) {
      if (!validId(npcId)) throw new TypeError('INVALID_NPC_ID');
      if (!sourceRefValid(sourceRef)) throw new TypeError('INVALID_SOURCE_REF');
      if (typeof allowed !== 'boolean') throw new TypeError('INVALID_ALLOWED');
      const t = mkTicket();
      visibilityMap.set(t, { sourceRef: cloneSourceRef(sourceRef), npcId, allowed });
      return t;
    },
    // Process-local HMAC snapshot seal ticket. NOT anti-rollback; NOT persisted.
    snapshot(stateDigest) {
      if (typeof stateDigest !== 'string' || stateDigest.length === 0) throw new TypeError('INVALID_DIGEST');
      const mac = createHmac('sha256', snapshotKey).update(stateDigest).digest('hex');
      const t = mkTicket();
      snapshotMap.set(t, { stateDigest, mac });
      return t;
    },
  });

  const verifier = Object.freeze({
    final(ticket) { return finalMap.get(ticket) ?? null; },
    utterance(ticket) { return utteranceMap.get(ticket) ?? null; },
    claim(ticket) { return claimMap.get(ticket) ?? null; },
    effect(ticket) { return effectMap.get(ticket) ?? null; },
    visibility(ticket) { return visibilityMap.get(ticket) ?? null; },
    snapshot(ticket) {
      const entry = snapshotMap.get(ticket);
      if (!entry) return null;
      const expected = createHmac('sha256', snapshotKey).update(entry.stateDigest).digest('hex');
      if (expected !== entry.mac) return null;
      return { stateDigest: entry.stateDigest };
    },
  });

  return Object.freeze({ issuer, verifier });
}
