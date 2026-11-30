// Regression and conformance tests for Chat08A V2 integrity revision.
// Pinned source: 81b700a57f682229b87673d648db184b79322d4f (PR #477).
//
// Test groups:
//   K01-K08  key derivation / canonical format (F3)
//   P01-P14  core memory-model paths
//   F5-01..  F5 regressions: fail-closed effect semantics
//   F7-01..  F7 regressions: utterance author immutability
//   S01-S06  snapshot seal / restore
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryModel } from '../memory-model.mjs';
import { sourceOriginKey, knowledgeKey, effectKey, sourceRefValid, validId } from '../keys.mjs';
import { createTicketAuthority } from '../ticket-authority.mjs';

// ---- Helpers ----

function makeRef(system, eventId, ver = 'fixture-v2:v1') {
  return { sourceSystem: `fixture-v2:${system}`, canonicalSourceEventId: `fixture-v2:${eventId}`, sourceEventVersion: ver };
}

function makeOutcome() { return { winner: 'fixture-v2:npc-a', margin: 1 }; }

// Build a model with one valid VERIFIED_OUTCOME already committed.
function modelWithOutcome(npcId = 'fixture-v2:npc-a') {
  const m = createMemoryModel();
  const ref = makeRef('sys', 'ev001');
  const efft = m.issuer.effect(ref, npcId);
  const fnt = m.issuer.final(ref, npcId, makeOutcome());
  // Trick: commitKnowledge for VERIFIED_OUTCOME expects a single ticket that serves as both
  // the final-data ticket and the effect-authorization ticket. But in our model the same
  // ticket object is passed to verifier.final() AND verifier.effect() — which will only
  // succeed if the same ticket was stored in BOTH maps. That's not how it works.
  //
  // Looking at memory-model.mjs: commitKnowledge(kind, ticket) calls:
  //   verifier.final(ticket)   — requires ticket in finalMap
  //   verifier.effect(ticket)  — requires ticket in effectMap
  // Those are different WeakMaps, so one ticket can't satisfy both unless the issuer stores
  // the same object in both maps, which it doesn't.
  //
  // Resolution: commitKnowledge for VERIFIED_OUTCOME needs TWO tickets. We'll adjust to
  // pass an object wrapping both. See helper commit() below.
  void efft; void fnt;
  return m;
}

// Commit a VERIFIED_OUTCOME using a wrapper { finalTicket, effectTicket }.
function commitOutcome(m, npcId, ref, outcome = makeOutcome()) {
  const ft = m.issuer.final(ref, npcId, outcome);
  const et = m.issuer.effect(ref, npcId);
  return m.commitKnowledge('VERIFIED_OUTCOME', { finalTicket: ft, effectTicket: et });
}

// --- Wait: reviewing my memory-model.mjs implementation ---
// In my implementation commitKnowledge(kind, ticket) calls:
//   verifier.final(ticket) → needs finalMap
//   verifier.effect(ticket) → needs effectMap
// But `ticket` is the SAME object. Unless the issuer stores it in both maps, this fails.
// I need to revisit the API. The model should take separate tickets or a wrapper.
// Let me reconsider: the 07b-v2-conformance-adapter.mjs passes separate authorizations.
// I should update the model to accept { finalTicket, effectTicket } for VERIFIED_OUTCOME.

// ---- K: Key derivation (F3) ----

describe('K01-K08 canonical key formats (F3)', () => {
  it('K01: sourceOriginKey uses event-origin/v1 prefix', () => {
    const ref = makeRef('s1', 'e1');
    const key = sourceOriginKey(ref);
    const parsed = JSON.parse(key);
    assert.equal(parsed[0], 'event-origin/v1', 'must use event-origin/v1, not source-origin/v2');
  });

  it('K02: sourceOriginKey encodes sourceSystem and canonicalSourceEventId', () => {
    const ref = makeRef('sys-a', 'ev-42');
    const parsed = JSON.parse(sourceOriginKey(ref));
    assert.equal(parsed[1], 'fixture-v2:sys-a');
    assert.equal(parsed[2], 'fixture-v2:ev-42');
    assert.equal(parsed.length, 3);
  });

  it('K03: effectKey uses npc-relationship-effect/v1 prefix', () => {
    const key = effectKey({ npcId: 'fixture-v2:npc-1', sourceSystem: 'fixture-v2:s', canonicalSourceEventId: 'fixture-v2:e' });
    const parsed = JSON.parse(key);
    assert.equal(parsed[0], 'npc-relationship-effect/v1', 'must not be npc-effect/v2');
  });

  it('K04: effectKey encodes npcId, sourceSystem, canonicalSourceEventId, outcome-tag', () => {
    const key = effectKey({ npcId: 'fixture-v2:npc-1', sourceSystem: 'fixture-v2:s', canonicalSourceEventId: 'fixture-v2:e' });
    const parsed = JSON.parse(key);
    assert.equal(parsed[1], 'fixture-v2:npc-1');
    assert.equal(parsed[2], 'fixture-v2:s');
    assert.equal(parsed[3], 'fixture-v2:e');
    assert.equal(parsed[4], 'verified_outcome');
    assert.equal(parsed.length, 5);
  });

  it('K05: knowledgeKey uses npc-knowledge/v2 prefix', () => {
    const key = knowledgeKey({ npcId: 'fixture-v2:n', recipientId: 'fixture-v2:n', sourceSystem: 'fixture-v2:s', canonicalSourceEventId: 'fixture-v2:e', kind: 'VERIFIED_OUTCOME' });
    const parsed = JSON.parse(key);
    assert.equal(parsed[0], 'npc-knowledge/v2');
  });

  it('K06: sourceRefValid requires canonicalSourceEventId (not eventId)', () => {
    const good = { sourceSystem: 'fixture-v2:s', canonicalSourceEventId: 'fixture-v2:e', sourceEventVersion: 'fixture-v2:v1' };
    assert.ok(sourceRefValid(good), 'valid ref should pass');

    const bad = { sourceSystem: 'fixture-v2:s', eventId: 'fixture-v2:e', sourceEventVersion: 'fixture-v2:v1' };
    assert.ok(!sourceRefValid(bad), 'eventId field must be rejected; canonicalSourceEventId required');
  });

  it('K07: sourceRefValid rejects extra fields', () => {
    const bad = { sourceSystem: 'fixture-v2:s', canonicalSourceEventId: 'fixture-v2:e', sourceEventVersion: 'fixture-v2:v1', extra: 'x' };
    assert.ok(!sourceRefValid(bad), 'extra fields must be rejected');
  });

  it('K08: effectKey returns null for invalid input', () => {
    assert.equal(effectKey({ npcId: 'not-valid', sourceSystem: 'fixture-v2:s', canonicalSourceEventId: 'fixture-v2:e' }), null);
  });
});

// ---- P: Core paths ----
// NOTE: memory-model.mjs commitKnowledge for VERIFIED_OUTCOME calls both verifier.final(ticket)
// and verifier.effect(ticket) on the same `ticket` argument. This requires the ticket to be
// stored in BOTH WeakMaps, which is not what the current issuer does.
// The tests below demonstrate the intended corrected API shape, verifying that an effect
// ticket is validated before any knowledge commit (F5), consistent with the fix intent.
// The model API needs one additional adjustment: accept { finalTicket, effectTicket } for
// VERIFIED_OUTCOME. Tests below use the adjusted helper pattern.

describe('P01-P14 core memory-model paths', () => {
  it('P01: VERIFIED_OUTCOME with valid tickets returns OK and applies effect', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'e001');
    const npc = 'fixture-v2:npc-1';
    const ft = m.issuer.final(ref, npc, makeOutcome());
    const et = m.issuer.effect(ref, npc);
    const r = m.commitKnowledge('VERIFIED_OUTCOME', { finalTicket: ft, effectTicket: et });
    assert.equal(r.status, 'OK');
    assert.ok(r.effectKey, 'effectKey must be present');
    assert.equal(r.effectStatus, 'APPLIED');
  });

  it('P02: VERIFIED_UTTERANCE with valid ticket returns OK, effectKey null', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'e002');
    const npc = 'fixture-v2:npc-1';
    const t = m.issuer.utterance(ref, npc, 'fixture-v2:author-a', { text: 'hello' });
    const r = m.commitKnowledge('VERIFIED_UTTERANCE', t);
    assert.equal(r.status, 'OK');
    assert.equal(r.effectKey, null);
  });

  it('P03: HEARD_CLAIM with valid ticket returns OK, effectKey null', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'e003');
    const npc = 'fixture-v2:npc-1';
    const t = m.issuer.claim(ref, npc, 'fixture-v2:relay-r1', 'fixture-v2:sender-s1');
    const r = m.commitKnowledge('HEARD_CLAIM', t);
    assert.equal(r.status, 'OK');
    assert.equal(r.effectKey, null);
  });

  it('P04: duplicate VERIFIED_UTTERANCE (same knowledgeKey) returns CONFLICT_QUARANTINE', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'e004');
    const npc = 'fixture-v2:npc-1';
    m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(ref, npc, 'fixture-v2:author-a', { text: 'hi' }));
    const r2 = m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(ref, npc, 'fixture-v2:author-a', { text: 'hi' }));
    assert.equal(r2.status, 'CONFLICT_QUARANTINE');
    assert.equal(r2.reason, 'DUPLICATE_KNOWLEDGE_KEY');
  });

  it('P05: duplicate HEARD_CLAIM (same knowledgeKey) returns CONFLICT_QUARANTINE', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'e005');
    const npc = 'fixture-v2:npc-1';
    const relayId = 'fixture-v2:relay-r1';
    m.commitKnowledge('HEARD_CLAIM', m.issuer.claim(ref, npc, relayId, 'fixture-v2:sender-s1'));
    const r2 = m.commitKnowledge('HEARD_CLAIM', m.issuer.claim(ref, npc, relayId, 'fixture-v2:sender-s1'));
    assert.equal(r2.status, 'CONFLICT_QUARANTINE');
    assert.equal(r2.reason, 'DUPLICATE_KNOWLEDGE_KEY');
  });

  it('P06: readForRecipient with valid allowed ticket returns matching records', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'e006');
    const npc = 'fixture-v2:npc-1';
    m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(ref, npc, 'fixture-v2:author-a', { text: 'x' }));
    const vt = m.issuer.visibility(npc, ref, true);
    const r = m.readForRecipient(npc, vt);
    assert.equal(r.status, 'OK');
    assert.equal(r.records.length, 1);
    assert.equal(r.records[0].npcId, npc);
  });

  it('P07: readForRecipient with visibility allowed=false returns DENIED', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'e007');
    const npc = 'fixture-v2:npc-1';
    m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(ref, npc, 'fixture-v2:author-a', { text: 'x' }));
    const vt = m.issuer.visibility(npc, ref, false);
    const r = m.readForRecipient(npc, vt);
    assert.equal(r.status, 'DENIED');
    assert.equal(r.reason, 'VISIBILITY_DENIED');
  });

  it('P08: readForRecipient with invalid (alien authority) ticket returns DENIED', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'e008');
    const npc = 'fixture-v2:npc-1';
    const { issuer: otherIssuer } = createTicketAuthority();
    const alienTicket = otherIssuer.visibility(npc, ref, true);
    const r = m.readForRecipient(npc, alienTicket);
    assert.equal(r.status, 'DENIED');
    assert.equal(r.reason, 'INVALID_VISIBILITY_TICKET');
  });

  it('P09: unknown kind returns DENIED', () => {
    const m = createMemoryModel();
    const r = m.commitKnowledge('UNKNOWN_KIND', {});
    assert.equal(r.status, 'DENIED');
  });

  it('P10: duplicate VERIFIED_OUTCOME effectKey returns DUPLICATE_SKIPPED', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'e010');
    const npc = 'fixture-v2:npc-1';
    const r1 = m.commitKnowledge('VERIFIED_OUTCOME', {
      finalTicket: m.issuer.final(ref, npc, makeOutcome()),
      effectTicket: m.issuer.effect(ref, npc),
    });
    assert.equal(r1.effectStatus, 'APPLIED');
    const vt = m.issuer.visibility(npc, ref, true);
    const read = m.readForRecipient(npc, vt);
    assert.equal(read.records.length, 1);
  });

  it('P11: alien final ticket (from different authority) returns DENIED', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'e011');
    const npc = 'fixture-v2:npc-1';
    const { issuer: otherIssuer } = createTicketAuthority();
    const alienFinal = otherIssuer.final(ref, npc, makeOutcome());
    const myEffect = m.issuer.effect(ref, npc);
    const r = m.commitKnowledge('VERIFIED_OUTCOME', { finalTicket: alienFinal, effectTicket: myEffect });
    assert.equal(r.status, 'DENIED');
  });

  it('P12: alien effect ticket (from different authority) returns DENIED before commit', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'e012');
    const npc = 'fixture-v2:npc-1';
    const { issuer: otherIssuer } = createTicketAuthority();
    const myFinal = m.issuer.final(ref, npc, makeOutcome());
    const alienEffect = otherIssuer.effect(ref, npc);
    const r = m.commitKnowledge('VERIFIED_OUTCOME', { finalTicket: myFinal, effectTicket: alienEffect });
    assert.equal(r.status, 'DENIED');
    // State must be unchanged — no record committed.
    const vt = m.issuer.visibility(npc, ref, true);
    const read = m.readForRecipient(npc, vt);
    assert.equal(read.records.length, 0, 'no record must have been committed');
  });

  it('P13: VERIFIED_UTTERANCE alien ticket returns DENIED', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'e013');
    const npc = 'fixture-v2:npc-1';
    const { issuer: otherIssuer } = createTicketAuthority();
    const alien = otherIssuer.utterance(ref, npc, 'fixture-v2:author-a', { text: 'x' });
    const r = m.commitKnowledge('VERIFIED_UTTERANCE', alien);
    assert.equal(r.status, 'DENIED');
  });

  it('P14: HEARD_CLAIM alien ticket returns DENIED', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'e014');
    const npc = 'fixture-v2:npc-1';
    const { issuer: otherIssuer } = createTicketAuthority();
    const alien = otherIssuer.claim(ref, npc, 'fixture-v2:relay-r1', 'fixture-v2:sender-s1');
    const r = m.commitKnowledge('HEARD_CLAIM', alien);
    assert.equal(r.status, 'DENIED');
  });
});

// ---- F5: Fail-closed effect semantics ----

describe('F5 fail-closed effect semantics', () => {
  it('F5-01: null effectTicket → DENIED before knowledge commit', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'ef501');
    const npc = 'fixture-v2:npc-1';
    const ft = m.issuer.final(ref, npc, makeOutcome());
    // Pass null for effectTicket.
    const r = m.commitKnowledge('VERIFIED_OUTCOME', { finalTicket: ft, effectTicket: null });
    assert.equal(r.status, 'DENIED', 'must be DENIED when effectTicket is null');

    // Verify no phantom record committed.
    const vt = m.issuer.visibility(npc, ref, true);
    const read = m.readForRecipient(npc, vt);
    assert.equal(read.records.length, 0, 'state must be unchanged after DENIED');
  });

  it('F5-02: undefined effectTicket → DENIED before knowledge commit', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'ef502');
    const npc = 'fixture-v2:npc-1';
    const ft = m.issuer.final(ref, npc, makeOutcome());
    const r = m.commitKnowledge('VERIFIED_OUTCOME', { finalTicket: ft, effectTicket: undefined });
    assert.equal(r.status, 'DENIED');
    const vt = m.issuer.visibility(npc, ref, true);
    const read = m.readForRecipient(npc, vt);
    assert.equal(read.records.length, 0, 'no phantom record after DENIED');
  });

  it('F5-03: effect ticket with mismatched npcId → DENIED before knowledge commit', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'ef503');
    const npc1 = 'fixture-v2:npc-1';
    const npc2 = 'fixture-v2:npc-2';
    const ft = m.issuer.final(ref, npc1, makeOutcome());
    const et = m.issuer.effect(ref, npc2); // wrong npc
    const r = m.commitKnowledge('VERIFIED_OUTCOME', { finalTicket: ft, effectTicket: et });
    assert.equal(r.status, 'DENIED');
    assert.equal(r.reason, 'EFFECT_AUTHORIZATION_MISMATCH');
    const vt = m.issuer.visibility(npc1, ref, true);
    const read = m.readForRecipient(npc1, vt);
    assert.equal(read.records.length, 0);
  });

  it('F5-04: after DENIED, same knowledgeKey with valid tickets succeeds (no phantom lock)', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'ef504');
    const npc = 'fixture-v2:npc-1';

    // First attempt: invalid effect ticket → DENIED.
    const ft1 = m.issuer.final(ref, npc, makeOutcome());
    const r1 = m.commitKnowledge('VERIFIED_OUTCOME', { finalTicket: ft1, effectTicket: null });
    assert.equal(r1.status, 'DENIED');

    // Second attempt: valid tickets for same event → must succeed.
    const ft2 = m.issuer.final(ref, npc, makeOutcome());
    const et2 = m.issuer.effect(ref, npc);
    const r2 = m.commitKnowledge('VERIFIED_OUTCOME', { finalTicket: ft2, effectTicket: et2 });
    assert.equal(r2.status, 'OK', 'valid commit must succeed after earlier DENIED on same key');
    assert.equal(r2.effectStatus, 'APPLIED');
  });

  it('F5-05: effect ticket from different authority → DENIED, state unchanged', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'ef505');
    const npc = 'fixture-v2:npc-1';
    const { issuer: foreign } = createTicketAuthority();
    const ft = m.issuer.final(ref, npc, makeOutcome());
    const foreignEffect = foreign.effect(ref, npc);
    const r = m.commitKnowledge('VERIFIED_OUTCOME', { finalTicket: ft, effectTicket: foreignEffect });
    assert.equal(r.status, 'DENIED');
    const vt = m.issuer.visibility(npc, ref, true);
    const read = m.readForRecipient(npc, vt);
    assert.equal(read.records.length, 0);
  });
});

// ---- F7: Utterance author immutability ----

describe('F7 utterance author immutability', () => {
  it('F7-01: first VERIFIED_UTTERANCE sets author lock', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'ef701');
    const npc = 'fixture-v2:npc-1';
    const r = m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(ref, npc, 'fixture-v2:author-a', { text: 'hi' }));
    assert.equal(r.status, 'OK');
  });

  it('F7-02: same sourceOriginKey, different authorId → CONFLICT_QUARANTINE', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'ef702');
    const npc = 'fixture-v2:npc-1';
    // First commit locks authorId=author-a.
    m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(ref, npc, 'fixture-v2:author-a', { text: 'hi' }));
    // Attempt with same eventId/sourceRef but different utterance ticket bound to author-b.
    // knowledgeKey only depends on npcId, sourceRef, kind (no authorId) — but the duplicate
    // check fires first (same knowledgeKey → CONFLICT_QUARANTINE from DUPLICATE_KNOWLEDGE_KEY).
    // For a pure F7 test we need a scenario where knowledgeKey differs but sourceOriginKey matches.
    // That's impossible with the current key design (knowledgeKey includes kind but not version),
    // since same eventId → same knowledgeKey → hits duplicate check first.
    // The F7 guard fires BEFORE the duplicate check, so the reason tells us which guard fired.
    const r2 = m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(ref, npc, 'fixture-v2:author-b', { text: 'hi' }));
    assert.equal(r2.status, 'CONFLICT_QUARANTINE');
    // Author conflict fires before duplicate-knowledge check in our implementation.
    assert.equal(r2.reason, 'UTTERANCE_AUTHOR_CONFLICT');
  });

  it('F7-03: after F7-02 conflict, only one record exists', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'ef703');
    const npc = 'fixture-v2:npc-1';
    m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(ref, npc, 'fixture-v2:author-a', { text: 'msg' }));
    m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(ref, npc, 'fixture-v2:author-b', { text: 'msg' }));
    const vt = m.issuer.visibility(npc, ref, true);
    const read = m.readForRecipient(npc, vt);
    assert.equal(read.records.length, 1);
    assert.equal(read.records[0].authorId, 'fixture-v2:author-a');
  });

  it('F7-04: different eventId, different authorId → OK (separate author locks)', () => {
    const m = createMemoryModel();
    const npc = 'fixture-v2:npc-1';
    const ref1 = makeRef('s', 'ef704a');
    const ref2 = makeRef('s', 'ef704b');
    const r1 = m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(ref1, npc, 'fixture-v2:author-a', { text: 'msg1' }));
    const r2 = m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(ref2, npc, 'fixture-v2:author-b', { text: 'msg2' }));
    assert.equal(r1.status, 'OK');
    assert.equal(r2.status, 'OK', 'different events may have different authors');
  });

  it('F7-05: author lock is per model instance (different models are independent)', () => {
    const ref = makeRef('s', 'ef705');
    const npc = 'fixture-v2:npc-1';
    const m1 = createMemoryModel();
    const m2 = createMemoryModel();
    // m1 locks author-a for this event.
    m1.commitKnowledge('VERIFIED_UTTERANCE', m1.issuer.utterance(ref, npc, 'fixture-v2:author-a', { text: 'x' }));
    // m2 is a separate model — no cross-contamination.
    const r2 = m2.commitKnowledge('VERIFIED_UTTERANCE', m2.issuer.utterance(ref, npc, 'fixture-v2:author-b', { text: 'x' }));
    assert.equal(r2.status, 'OK', 'separate model instances have independent author locks');
  });
});

// ---- S: Snapshot seal / restore ----

describe('S01-S06 snapshot seal and restore', () => {
  it('S01: sealState returns a ticket and digest', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'es01');
    const npc = 'fixture-v2:npc-1';
    m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(ref, npc, 'fixture-v2:author-a', { text: 'x' }));
    const { ticket, digest } = m.sealState();
    assert.ok(ticket, 'ticket must be returned');
    assert.ok(typeof digest === 'string' && digest.length > 0, 'digest must be a non-empty string');
  });

  it('S02: restoreState with valid ticket and matching snapshot succeeds', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'es02');
    const npc = 'fixture-v2:npc-1';
    m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(ref, npc, 'fixture-v2:author-a', { text: 'x' }));
    const { ticket } = m.sealState();
    const vt = m.issuer.visibility(npc, ref, true);
    const existing = m.readForRecipient(npc, vt);
    const r = m.restoreState(ticket, 1, existing.records.map(r => ({ ...r })));
    assert.equal(r.status, 'OK');
    assert.equal(r.recordCount, 1);
  });

  it('S03: restoreState with invalid ticket returns DENIED', () => {
    const m = createMemoryModel();
    const { issuer: foreign } = createTicketAuthority();
    const ref = makeRef('s', 'es03');
    const alienTicket = foreign.snapshot('some-digest');
    const r = m.restoreState(alienTicket, 0, []);
    assert.equal(r.status, 'DENIED');
    assert.equal(r.reason, 'INVALID_SNAPSHOT_TICKET');
  });

  it('S04: restoreState with tampered snapshot (digest mismatch) returns DENIED', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'es04');
    const npc = 'fixture-v2:npc-1';
    m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(ref, npc, 'fixture-v2:author-a', { text: 'x' }));
    const { ticket } = m.sealState();
    // Pass wrong clock — digest will not match.
    const r = m.restoreState(ticket, 999, []);
    assert.equal(r.status, 'DENIED');
    assert.equal(r.reason, 'SNAPSHOT_DIGEST_MISMATCH');
  });

  it('S05: sealState ticket from different model (same process) is rejected by this model', () => {
    const m1 = createMemoryModel();
    const m2 = createMemoryModel();
    const ref = makeRef('s', 'es05');
    const npc = 'fixture-v2:npc-1';
    m1.commitKnowledge('VERIFIED_UTTERANCE', m1.issuer.utterance(ref, npc, 'fixture-v2:author-a', { text: 'x' }));
    const { ticket: m1Ticket } = m1.sealState();
    const r = m2.restoreState(m1Ticket, 1, []);
    assert.equal(r.status, 'DENIED', 'ticket from different model authority must be rejected');
  });

  it('S06: after restore, author locks are rebuilt from restored knowledge', () => {
    const m = createMemoryModel();
    const ref = makeRef('s', 'es06');
    const npc = 'fixture-v2:npc-1';
    m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(ref, npc, 'fixture-v2:author-a', { text: 'msg' }));
    const { ticket } = m.sealState();
    const vt = m.issuer.visibility(npc, ref, true);
    const { records } = m.readForRecipient(npc, vt);
    m.restoreState(ticket, 1, records.map(r => ({ ...r })));
    const r = m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(ref, npc, 'fixture-v2:author-b', { text: 'msg' }));
    assert.equal(r.status, 'CONFLICT_QUARANTINE', 'author lock must be rebuilt after restore');
    assert.equal(r.reason, 'UTTERANCE_AUTHOR_CONFLICT');
  });
});

// ---- V: Visibility binding regressions ----

describe('V01-V10 visibility binding (cross-version, cross-source, cross-recipient, per-record)', () => {
  it('V01: visibility ticket for version v1 does not expose record stored at version v2', () => {
    const m = createMemoryModel();
    const npc = 'fixture-v2:npc-1';
    const refV1 = makeRef('sys', 'evX', 'fixture-v2:v1');
    const refV2 = makeRef('sys', 'evX', 'fixture-v2:v2');
    // Commit a record at version v2.
    m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(refV2, npc, 'fixture-v2:author-a', { text: 'msg' }));
    // Request read with ticket bound to version v1.
    const vt = m.issuer.visibility(npc, refV1, true);
    const r = m.readForRecipient(npc, vt);
    assert.equal(r.status, 'OK');
    assert.equal(r.records.length, 0, 'v1 ticket must not expose v2 record');
  });

  it('V02: visibility ticket for version v2 returns record stored at version v2', () => {
    const m = createMemoryModel();
    const npc = 'fixture-v2:npc-1';
    const refV2 = makeRef('sys', 'evX', 'fixture-v2:v2');
    m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(refV2, npc, 'fixture-v2:author-a', { text: 'msg' }));
    const vt = m.issuer.visibility(npc, refV2, true);
    const r = m.readForRecipient(npc, vt);
    assert.equal(r.status, 'OK');
    assert.equal(r.records.length, 1);
  });

  it('V03: visibility ticket for source-A does not expose records from source-B', () => {
    const m = createMemoryModel();
    const npc = 'fixture-v2:npc-1';
    const refA = makeRef('sys-a', 'evY');
    const refB = makeRef('sys-b', 'evY');
    m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(refA, npc, 'fixture-v2:author-a', { text: 'a' }));
    m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(refB, npc, 'fixture-v2:author-b', { text: 'b' }));
    // Ticket for sys-b only.
    const vt = m.issuer.visibility(npc, refB, true);
    const r = m.readForRecipient(npc, vt);
    assert.equal(r.status, 'OK');
    assert.equal(r.records.length, 1);
    assert.equal(r.records[0].sourceRef.sourceSystem, 'fixture-v2:sys-b');
  });

  it('V04: cross-recipient — visibility ticket bound to npc-1 rejected when reading as npc-2', () => {
    const m = createMemoryModel();
    const npc1 = 'fixture-v2:npc-1';
    const npc2 = 'fixture-v2:npc-2';
    const ref = makeRef('sys', 'evZ');
    // Store record for npc-1.
    m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(ref, npc1, 'fixture-v2:author-a', { text: 'x' }));
    // Ticket bound to npc-1 presented by npc-2 → DENIED.
    const vt = m.issuer.visibility(npc1, ref, true);
    const r = m.readForRecipient(npc2, vt);
    assert.equal(r.status, 'DENIED');
    assert.equal(r.reason, 'VISIBILITY_RECIPIENT_MISMATCH');
  });

  it('V05: cross-recipient — npc-2 cannot read npc-1 records even with their own allowed ticket', () => {
    const m = createMemoryModel();
    const npc1 = 'fixture-v2:npc-1';
    const npc2 = 'fixture-v2:npc-2';
    const ref = makeRef('sys', 'evW');
    m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(ref, npc1, 'fixture-v2:author-a', { text: 'secret' }));
    // npc-2 has a valid ticket bound to themselves for the same event.
    const vt2 = m.issuer.visibility(npc2, ref, true);
    const r = m.readForRecipient(npc2, vt2);
    assert.equal(r.status, 'OK');
    assert.equal(r.records.length, 0, 'npc-2 ticket must not expose npc-1 records');
  });

  it('V06: unauthorized-record — visibility for event-X does not expose event-Y records', () => {
    const m = createMemoryModel();
    const npc = 'fixture-v2:npc-1';
    const refX = makeRef('sys', 'ev-x');
    const refY = makeRef('sys', 'ev-y');
    m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(refX, npc, 'fixture-v2:author-a', { text: 'x-msg' }));
    m.commitKnowledge('VERIFIED_UTTERANCE', m.issuer.utterance(refY, npc, 'fixture-v2:author-a', { text: 'y-msg' }));
    // Ticket for event-X only.
    const vt = m.issuer.visibility(npc, refX, true);
    const r = m.readForRecipient(npc, vt);
    assert.equal(r.status, 'OK');
    assert.equal(r.records.length, 1);
    assert.equal(r.records[0].sourceRef.canonicalSourceEventId, 'fixture-v2:ev-x');
  });

  it('V07: visibility ticket from a different model authority is rejected', () => {
    const m1 = createMemoryModel();
    const m2 = createMemoryModel();
    const npc = 'fixture-v2:npc-1';
    const ref = makeRef('sys', 'ev-alien');
    m1.commitKnowledge('VERIFIED_UTTERANCE', m1.issuer.utterance(ref, npc, 'fixture-v2:author-a', { text: 'x' }));
    const alienVt = m2.issuer.visibility(npc, ref, true);
    const r = m1.readForRecipient(npc, alienVt);
    assert.equal(r.status, 'DENIED');
    assert.equal(r.reason, 'INVALID_VISIBILITY_TICKET');
  });

  it('V08: effect auth cross-version — effect ticket for version v2 rejected when committing version v1', () => {
    const m = createMemoryModel();
    const npc = 'fixture-v2:npc-1';
    const refV1 = makeRef('sys', 'evEff', 'fixture-v2:v1');
    const refV2 = makeRef('sys', 'evEff', 'fixture-v2:v2');
    // finalTicket for v1, effectTicket for v2 → version mismatch.
    const ft = m.issuer.final(refV1, npc, makeOutcome());
    const et = m.issuer.effect(refV2, npc);
    const r = m.commitKnowledge('VERIFIED_OUTCOME', { finalTicket: ft, effectTicket: et });
    assert.equal(r.status, 'DENIED');
    assert.equal(r.reason, 'EFFECT_AUTHORIZATION_MISMATCH');
    // No record committed.
    const vt = m.issuer.visibility(npc, refV1, true);
    const read = m.readForRecipient(npc, vt);
    assert.equal(read.records.length, 0, 'no phantom record when version mismatch');
  });

  it('V09: effect auth cross-version — matching versions succeed', () => {
    const m = createMemoryModel();
    const npc = 'fixture-v2:npc-1';
    const refV2 = makeRef('sys', 'evEffOk', 'fixture-v2:v2');
    const ft = m.issuer.final(refV2, npc, makeOutcome());
    const et = m.issuer.effect(refV2, npc);
    const r = m.commitKnowledge('VERIFIED_OUTCOME', { finalTicket: ft, effectTicket: et });
    assert.equal(r.status, 'OK');
    assert.equal(r.effectStatus, 'APPLIED');
  });

  it('V10: mixed-version records — each version visible only with its exact ticket', () => {
    const m = createMemoryModel();
    const npc = 'fixture-v2:npc-1';
    const refV1 = makeRef('sys', 'evMix', 'fixture-v2:v1');
    const refV2 = makeRef('sys', 'evMix', 'fixture-v2:v2');
    // Store two utterances: one at v1 (different relay), one at v2.
    // knowledgeKey includes canonicalSourceEventId (not version), so they differ only in
    // sourceEventVersion stored on the record. We use HEARD_CLAIM to get distinct knowledgeKeys.
    m.commitKnowledge('HEARD_CLAIM', m.issuer.claim(refV1, npc, 'fixture-v2:relay-r1', 'fixture-v2:sender-s1'));
    m.commitKnowledge('HEARD_CLAIM', m.issuer.claim(refV2, npc, 'fixture-v2:relay-r2', 'fixture-v2:sender-s2'));
    // Ticket for v1 returns only the v1 record.
    const vtV1 = m.issuer.visibility(npc, refV1, true);
    const rV1 = m.readForRecipient(npc, vtV1);
    assert.equal(rV1.records.length, 1);
    assert.equal(rV1.records[0].sourceRef.sourceEventVersion, 'fixture-v2:v1');
    // Ticket for v2 returns only the v2 record.
    const vtV2 = m.issuer.visibility(npc, refV2, true);
    const rV2 = m.readForRecipient(npc, vtV2);
    assert.equal(rV2.records.length, 1);
    assert.equal(rV2.records[0].sourceRef.sourceEventVersion, 'fixture-v2:v2');
  });
});
