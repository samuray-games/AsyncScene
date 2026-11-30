// Corrected NPC memory model for Chat08A V2 integrity revision.
// Pinned source: 81b700a57f682229b87673d648db184b79322d4f (PR #477).
//
// Corrections:
//   F3 — canonical key formats via keys.mjs (event-origin/v1, npc-relationship-effect/v1,
//          canonicalSourceEventId)
//   F5 — fail-closed effect semantics: effectAuthorization validated BEFORE knowledge commit
//   F7 — utterance author immutability: first authorId per sourceOriginKey is locked
//
// Not addressed (open owner decisions):
//   F4 — contradiction-propagation policy
//   F6 — durable effectKey constraint (process-local set only; not anti-rollback)
import { createHash } from 'node:crypto';
import {
  copyJsonData, stableJson, sourceRefValid, validId,
  sourceOriginKey, knowledgeKey, effectKey, KNOWLEDGE_KINDS,
} from './keys.mjs';
import { createTicketAuthority } from './ticket-authority.mjs';

export function createMemoryModel() {
  const { issuer, verifier } = createTicketAuthority();

  // Core state.
  let clock = 0;
  const knowledge = [];           // { knowledgeKey, kind, sourceRef, ...kind-specific }
  const effectApplied = new Set(); // process-local deduplication only (F6 open)

  // F7: First authorId committed per sourceOriginKey is locked.
  const authorBySourceOrigin = new Map();

  function failClosed(reason) { return { status: 'DENIED', reason }; }
  function conflict(reason) { return { status: 'CONFLICT_QUARANTINE', reason }; }
  function ok(extra) { return { status: 'OK', ...extra }; }

  function stateDigest() {
    const payload = stableJson({ clock, knowledge });
    return createHash('sha256').update(payload).digest('hex');
  }

  function cloneRef(ref) {
    return Object.freeze({ sourceSystem: ref.sourceSystem, canonicalSourceEventId: ref.canonicalSourceEventId, sourceEventVersion: ref.sourceEventVersion });
  }

  // --- Public API ---

  function commitKnowledge(kind, ticket) {
    if (!KNOWLEDGE_KINDS.includes(kind)) return failClosed('UNKNOWN_KIND');

    if (kind === 'VERIFIED_OUTCOME') {
      // ticket is { finalTicket, effectTicket } — two separate opaque objects since they are
      // stored in different WeakMaps by ticket-authority and cannot be forged as one.
      const { finalTicket, effectTicket } = (ticket != null && typeof ticket === 'object') ? ticket : {};
      const data = verifier.final(finalTicket);
      if (!data) return failClosed('INVALID_TICKET');
      if (!sourceRefValid(data.sourceRef)) return failClosed('INVALID_SOURCE_REF');

      // F5: Validate effectAuthorization ticket BEFORE any knowledge commit.
      const eKey = effectKey({ npcId: data.npcId, sourceSystem: data.sourceRef.sourceSystem, canonicalSourceEventId: data.sourceRef.canonicalSourceEventId });
      if (!eKey) return failClosed('INVALID_EFFECT_KEY');

      const kKey = knowledgeKey({ npcId: data.npcId, recipientId: data.npcId, sourceSystem: data.sourceRef.sourceSystem, canonicalSourceEventId: data.sourceRef.canonicalSourceEventId, kind: 'VERIFIED_OUTCOME' });

      if (knowledge.some(r => r.knowledgeKey === kKey)) return conflict('DUPLICATE_KNOWLEDGE_KEY');

      // F5 fix: validate effectAuthorization before writing the record.
      // Bind to complete exact sourceRef including sourceEventVersion.
      const effectAuth = verifier.effect(effectTicket);
      if (!effectAuth) return failClosed('INVALID_EFFECT_AUTHORIZATION');
      if (effectAuth.npcId !== data.npcId
        || effectAuth.sourceRef.sourceSystem !== data.sourceRef.sourceSystem
        || effectAuth.sourceRef.canonicalSourceEventId !== data.sourceRef.canonicalSourceEventId
        || effectAuth.sourceRef.sourceEventVersion !== data.sourceRef.sourceEventVersion) {
        return failClosed('EFFECT_AUTHORIZATION_MISMATCH');
      }

      clock++;
      const record = Object.freeze({ knowledgeKey: kKey, kind: 'VERIFIED_OUTCOME', sourceRef: cloneRef(data.sourceRef), npcId: data.npcId, outcome: copyJsonData(data.outcome), battleId: data.battleId, addedAt: clock });
      knowledge.push(record);

      // Apply relationship effect (idempotent via process-local set).
      let effectStatus;
      if (effectApplied.has(eKey)) {
        effectStatus = 'DUPLICATE_SKIPPED';
      } else {
        effectApplied.add(eKey);
        effectStatus = 'APPLIED';
      }

      return ok({ knowledgeKey: kKey, effectKey: eKey, effectStatus });
    }

    if (kind === 'VERIFIED_UTTERANCE') {
      const data = verifier.utterance(ticket);
      if (!data) return failClosed('INVALID_TICKET');
      if (!sourceRefValid(data.sourceRef)) return failClosed('INVALID_SOURCE_REF');

      const kKey = knowledgeKey({ npcId: data.npcId, recipientId: data.npcId, sourceSystem: data.sourceRef.sourceSystem, canonicalSourceEventId: data.sourceRef.canonicalSourceEventId, kind: 'VERIFIED_UTTERANCE' });

      // F7: Author check fires BEFORE duplicate-knowledge check.
      const sok = sourceOriginKey(data.sourceRef);
      const existingAuthor = authorBySourceOrigin.get(sok);
      if (existingAuthor !== undefined && existingAuthor !== data.authorId) {
        return conflict('UTTERANCE_AUTHOR_CONFLICT');
      }

      if (knowledge.some(r => r.knowledgeKey === kKey)) return conflict('DUPLICATE_KNOWLEDGE_KEY');

      clock++;
      const record = Object.freeze({ knowledgeKey: kKey, kind: 'VERIFIED_UTTERANCE', sourceRef: cloneRef(data.sourceRef), npcId: data.npcId, authorId: data.authorId, utterance: copyJsonData(data.utterance), addedAt: clock });
      knowledge.push(record);
      authorBySourceOrigin.set(sok, data.authorId);

      return ok({ knowledgeKey: kKey, effectKey: null, effectStatus: null });
    }

    if (kind === 'HEARD_CLAIM') {
      const data = verifier.claim(ticket);
      if (!data) return failClosed('INVALID_TICKET');
      if (!sourceRefValid(data.sourceRef)) return failClosed('INVALID_SOURCE_REF');
      if (!validId(data.relayReceiptId)) return failClosed('INVALID_RELAY_RECEIPT_ID');

      const kKey = knowledgeKey({ npcId: data.npcId, recipientId: data.npcId, sourceSystem: data.sourceRef.sourceSystem, canonicalSourceEventId: data.sourceRef.canonicalSourceEventId, kind: 'HEARD_CLAIM', relayReceiptId: data.relayReceiptId });

      if (knowledge.some(r => r.knowledgeKey === kKey)) return conflict('DUPLICATE_KNOWLEDGE_KEY');

      clock++;
      const record = Object.freeze({ knowledgeKey: kKey, kind: 'HEARD_CLAIM', sourceRef: cloneRef(data.sourceRef), npcId: data.npcId, relayReceiptId: data.relayReceiptId, senderId: data.senderId, addedAt: clock });
      knowledge.push(record);

      return ok({ knowledgeKey: kKey, effectKey: null, effectStatus: null });
    }

    return failClosed('UNKNOWN_KIND');
  }

  function readForRecipient(npcId, visibilityTicket) {
    if (!validId(npcId)) return failClosed('INVALID_NPC_ID');
    const vis = verifier.visibility(visibilityTicket);
    if (!vis) return failClosed('INVALID_VISIBILITY_TICKET');
    // Recipient binding: ticket must be issued for this exact npcId.
    if (vis.npcId !== npcId) return failClosed('VISIBILITY_RECIPIENT_MISMATCH');
    if (!vis.allowed) return failClosed('VISIBILITY_DENIED');
    // Per-record enforcement: return only records matching the ticket's exact sourceRef.
    const { sourceSystem, canonicalSourceEventId, sourceEventVersion } = vis.sourceRef;
    const records = knowledge
      .filter(r => r.npcId === npcId
        && r.sourceRef.sourceSystem === sourceSystem
        && r.sourceRef.canonicalSourceEventId === canonicalSourceEventId
        && r.sourceRef.sourceEventVersion === sourceEventVersion)
      .map(r => Object.freeze({ ...r }));

    return { status: 'OK', records };
  }

  // Process-local snapshot: HMAC ticket, NOT anti-rollback, NOT persisted.
  function sealState() {
    const digest = stateDigest();
    const ticket = issuer.snapshot(digest);
    return { ticket, digest };
  }

  function restoreState(sealedTicket, clockSnapshot, knowledgeSnapshot) {
    const entry = verifier.snapshot(sealedTicket);
    if (!entry) return failClosed('INVALID_SNAPSHOT_TICKET');

    const expectedDigest = createHash('sha256')
      .update(stableJson({ clock: clockSnapshot, knowledge: knowledgeSnapshot }))
      .digest('hex');
    if (entry.stateDigest !== expectedDigest) return failClosed('SNAPSHOT_DIGEST_MISMATCH');

    // Replace state.
    clock = clockSnapshot;
    knowledge.length = 0;
    effectApplied.clear();
    authorBySourceOrigin.clear();
    for (const r of knowledgeSnapshot) {
      const copy = copyJsonData(r);
      knowledge.push(Object.freeze(copy));
      // Rebuild author index.
      if (copy.kind === 'VERIFIED_UTTERANCE') {
        const sok = sourceOriginKey(copy.sourceRef);
        if (!authorBySourceOrigin.has(sok)) authorBySourceOrigin.set(sok, copy.authorId);
      }
      // Rebuild effect set.
      if (copy.kind === 'VERIFIED_OUTCOME' && copy.knowledgeKey) {
        const eKey = effectKey({ npcId: copy.npcId, sourceSystem: copy.sourceRef.sourceSystem, canonicalSourceEventId: copy.sourceRef.canonicalSourceEventId });
        if (eKey) effectApplied.add(eKey);
      }
    }
    return ok({ clock, recordCount: knowledge.length });
  }

  // Expose issuer so callers can construct typed tickets.
  return Object.freeze({ commitKnowledge, readForRecipient, sealState, restoreState, issuer });
}
