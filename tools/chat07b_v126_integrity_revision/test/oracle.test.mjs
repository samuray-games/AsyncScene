// Integrity revision test suite: ports V126 (838a7686) + adds F1/F2/F5 regression tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFixtureAuthority } from '../fixture-authority.mjs';
import { createOracle } from '../typed-oracle.mjs';
import { buildKeys, canonical, digest, FIELDS, WIRE_KINDS } from '../wire.mjs';
import { createEffectLedger } from '../effect-ledger.mjs';

const id = s => `fixture-v2:${s}`;
const finalRef = () => ({ sourceSystem: id('05c-final'), canonicalSourceEventId: id('fight-17'), sourceEventVersion: id('schema-3') });
const actionRef = () => ({ sourceSystem: id('08b-action'), canonicalSourceEventId: id('support-17'), sourceEventVersion: id('schema-2') });
const newSource = s => ({ sourceSystem: id('05c-final'), canonicalSourceEventId: id(s), sourceEventVersion: id('schema-3') });

function setup({ scopes = ['public_outcome', 'public_utterance', 'public_claim'], recipient = id('npc-a') } = {}) {
  const { issuer, verifier } = createFixtureAuthority();
  const grant = issuer.grant(recipient, scopes);
  const final = issuer.finalize({ sourceRef: finalRef(), battleId: id('battle-17'), outcomeCode: id('winner-a'), proofDigest: 'd'.repeat(64) });
  const action = issuer.publicAction({ sourceRef: actionRef(), actionId: id('support-17'), speakerId: id('speaker-a'), utteranceCode: id('said-a-won'), textDigest: 'a'.repeat(64), causalRootRef: finalRef() });
  const oracle = createOracle(verifier);
  return { issuer, verifier, grant, final, action, oracle, recipient };
}
function outcome(c, other = {}) {
  const observation = c.issuer.observe({ sourceRef: finalRef(), recipientId: c.recipient, fieldScope: 'public_outcome' });
  return { npcId: c.recipient, recipientId: c.recipient, knowledgeKind: 'VERIFIED_OUTCOME', sourceRef: finalRef(), binding: c.verifier.currentBinding(c.recipient), sourceReceiptId: c.final.sourceReceiptId, proofDigest: c.final.proofDigest, observationProofId: observation.proofId, ...other };
}
function utterance(c, other = {}) {
  const observation = c.issuer.observe({ sourceRef: actionRef(), recipientId: c.recipient, fieldScope: 'public_utterance' });
  return { npcId: c.recipient, recipientId: c.recipient, knowledgeKind: 'VERIFIED_UTTERANCE', sourceRef: actionRef(), binding: c.verifier.currentBinding(c.recipient), sourceReceiptId: c.action.committedActionReceiptId, proofDigest: c.action.textDigest, observationProofId: observation.proofId, ...other };
}
function claim(c, suffix = 'one', other = {}) {
  const sourceRef = actionRef(), receiptId = id(`relay-${suffix}`);
  const claimCode = id('reported-a-won'), claimDigest = digest({ claimCode, claimOrigin: sourceRef, speakerId: id('speaker-b') });
  const receipt = c.issuer.relay({ sourceRef, receiptId, recipientId: c.recipient, speakerId: id('speaker-b'), claimCode, claimDigest });
  return { npcId: c.recipient, recipientId: c.recipient, knowledgeKind: 'HEARD_CLAIM', sourceRef, binding: c.verifier.currentBinding(c.recipient), relayReceiptId: receipt.receiptId, speakerId: receipt.speakerId, claimCode, claimDigest, ...other };
}
const status = (response, expected) => assert.equal(response.status, expected, `${response.status} ${response.reason}`);

// ── Wire key ──────────────────────────────────────────────────────────────────
test('W01 source origin exact V125 JSON-array wire', () => {
  const k = buildKeys({ npcId: id('npc-a'), recipientId: id('npc-a'), kind: 'VERIFIED_OUTCOME', sourceRef: finalRef() });
  assert.equal(k.sourceOriginKey, JSON.stringify(['event-origin/v1', id('05c-final'), id('fight-17')]));
});
test('W02 verified outcome maps to V125 VERIFIED_FACT and effect candidate', () => {
  const k = buildKeys({ npcId: id('npc-a'), recipientId: id('npc-a'), kind: 'VERIFIED_OUTCOME', sourceRef: finalRef() });
  assert.equal(k.knowledgeKey, JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('05c-final'), id('fight-17'), 'VERIFIED_FACT', null]));
  assert.equal(k.effectKey, JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('05c-final'), id('fight-17'), 'verified_outcome']));
  assert.equal(WIRE_KINDS.VERIFIED_OUTCOME, 'VERIFIED_FACT');
  // F6: v125CandidateEffectKey footgun removed from buildKeys return
  assert.equal('v125CandidateEffectKey' in k, false);
});
test('W03 utterance wire is not outcome and carries no effect permission', () => {
  const k = buildKeys({ npcId: id('npc-a'), recipientId: id('npc-a'), kind: 'VERIFIED_UTTERANCE', sourceRef: actionRef() });
  assert.equal(k.knowledgeKey, JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('08b-action'), id('support-17'), 'VERIFIED_UTTERANCE', null]));
  assert.equal(k.effectKey, null);
});
test('W04 two relay receipt IDs create two knowledge identities, not two origins', () => {
  const input = { npcId: id('npc-a'), recipientId: id('npc-a'), kind: 'HEARD_CLAIM', sourceRef: actionRef() };
  const a = buildKeys({ ...input, relayReceiptId: id('relay-a') });
  const b = buildKeys({ ...input, relayReceiptId: id('relay-b') });
  assert.equal(a.sourceOriginKey, b.sourceOriginKey); assert.notEqual(a.knowledgeKey, b.knowledgeKey); assert.equal(a.effectKey, null);
});
test('W05 no text/speaker/digest in knowledge key', () => {
  const k = buildKeys({ npcId: id('npc-a'), recipientId: id('npc-a'), kind: 'HEARD_CLAIM', sourceRef: actionRef(), relayReceiptId: id('relay-a') });
  assert.equal(k.knowledgeKey.includes('claimCode'), false); assert.equal(k.knowledgeKey.includes('speaker'), false);
});
test('W06 wrong recipient binding rejected before keys', () => assert.throws(() => buildKeys({ npcId: id('npc-a'), recipientId: id('npc-b'), kind: 'VERIFIED_OUTCOME', sourceRef: finalRef() }), /BAD_KEY_INPUT/));
test('W07 relay receipt mandatory only for HEARD_CLAIM', () => {
  assert.throws(() => buildKeys({ npcId: id('npc-a'), recipientId: id('npc-a'), kind: 'HEARD_CLAIM', sourceRef: actionRef() }), /BAD_RELAY_KEY/);
  assert.throws(() => buildKeys({ npcId: id('npc-a'), recipientId: id('npc-a'), kind: 'VERIFIED_UTTERANCE', sourceRef: actionRef(), relayReceiptId: id('r') }), /BAD_RELAY_KEY/);
});
test('W08 unapproved namespace and malformed event rejected', () => assert.throws(() => buildKeys({ npcId: id('npc-a'), recipientId: id('npc-a'), kind: 'VERIFIED_OUTCOME', sourceRef: { ...finalRef(), canonicalSourceEventId: 'human:text' } }), /BAD_KEY_INPUT/));

// ── Core positive paths ───────────────────────────────────────────────────────
test('P01 genuine finalized 05C + witness + current grant commits VERIFIED_OUTCOME', () => {
  const c = setup(), r = c.oracle.commit(outcome(c)); status(r, 'NEW_KNOWLEDGE'); assert.equal(r.receipt.kind, 'VERIFIED_OUTCOME'); assert.ok(r.receipt.effectKey); assert.equal(c.oracle.stats().knowledgeCount, 1);
});
test('P02 no 05C final issuer means no VERIFIED_OUTCOME', () => {
  const c = setup(), i = outcome(c); i.sourceRef = actionRef(); status(c.oracle.commit(i), 'DENIED'); assert.equal(c.oracle.stats().knowledgeCount, 0);
});
test('P03 forged 05C sourceReceiptId quarantined', () => {
  const c = setup(), i = outcome(c); i.sourceReceiptId = id('forged'); status(c.oracle.commit(i), 'CONFLICT_QUARANTINE');
});
test('P04 tampered final digest quarantined', () => {
  const c = setup(), i = outcome(c); i.proofDigest = 'b'.repeat(64); status(c.oracle.commit(i), 'CONFLICT_QUARANTINE');
});
test('P05 no genuine observation proof denies final', () => {
  const c = setup(), i = outcome(c); i.observationProofId = id('fake-observation'); status(c.oracle.commit(i), 'DENIED');
});
test('P06 a committed 08B public action with authorized observation is VERIFIED_UTTERANCE only', () => {
  const c = setup(), r = c.oracle.commit(utterance(c)); status(r, 'NEW_KNOWLEDGE'); assert.equal(r.receipt.kind, 'VERIFIED_UTTERANCE'); assert.equal(r.receipt.effectKey, null);
  const view = c.oracle.readForRecipient({ recipientId: c.recipient, knowledgeKey: r.receipt.knowledgeKey, binding: c.verifier.currentBinding(c.recipient) });
  status(view, 'AUTHORIZED_READ'); assert.equal(view.receipt.effectEligible, false); assert.equal(view.receipt.proactiveEligible, false); assert.deepEqual(Object.keys(view.receipt.authorizedFields).sort(), ['speakerId', 'utteranceCode']);
});
test('P07 action final causalRoot does not verify a new outcome', () => {
  const c = setup(), i = utterance(c); i.knowledgeKind = 'VERIFIED_OUTCOME'; status(c.oracle.commit(i), 'DENIED');
});
test('P08 uncommitted/unknown 08B action is not trusted', () => {
  const c = setup(), i = utterance(c); i.sourceRef = { ...i.sourceRef, canonicalSourceEventId: id('made-up') }; status(c.oracle.commit(i), 'DENIED');
});
test('P09 swapped 08B source receipt quarantined', () => {
  const c = setup(), i = utterance(c); i.sourceReceiptId = id('fake-action-receipt'); status(c.oracle.commit(i), 'CONFLICT_QUARANTINE');
});
test('P10 altered action immutable text digest quarantined', () => {
  const c = setup(), i = utterance(c); i.proofDigest = '0'.repeat(64); status(c.oracle.commit(i), 'CONFLICT_QUARANTINE');
});
test('P11 unobserved action cannot be learned by public URL alone', () => {
  const c = setup(), i = utterance(c); i.observationProofId = id('public-url'); status(c.oracle.commit(i), 'DENIED');
});
test('P12 granted relay is HEARD_CLAIM and never battle outcome', () => {
  const c = setup(), r = c.oracle.commit(claim(c)); status(r, 'NEW_KNOWLEDGE'); assert.equal(r.receipt.kind, 'HEARD_CLAIM'); assert.equal(r.receipt.effectKey, null);
  const view = c.oracle.readForRecipient({ recipientId: c.recipient, knowledgeKey: r.receipt.knowledgeKey, binding: c.verifier.currentBinding(c.recipient) });
  status(view, 'AUTHORIZED_READ'); assert.equal(view.receipt.effectEligible, false); assert.equal(view.receipt.proactiveEligible, false);
});
test('P13 two valid distinct relay receipts preserve separate claims, not effects', () => {
  const c = setup(), a = c.oracle.commit(claim(c, 'one')), b = c.oracle.commit(claim(c, 'two')); status(a, 'NEW_KNOWLEDGE'); status(b, 'NEW_KNOWLEDGE');
  assert.equal(c.oracle.stats().knowledgeCount, 2); assert.equal(c.oracle.stats().receiptCount, 2);
  assert.notEqual(a.receipt.knowledgeKey, b.receipt.knowledgeKey); assert.equal(a.receipt.sourceOriginKey, b.receipt.sourceOriginKey);
});
test('P14 altered digest under existing trusted relay quarantined', () => {
  const c = setup(), i = claim(c); i.claimDigest = 'e'.repeat(64); status(c.oracle.commit(i), 'CONFLICT_QUARANTINE'); assert.equal(c.oracle.stats().knowledgeCount, 0);
});
test('P15 altered speaker under existing trusted relay quarantined', () => {
  const c = setup(), i = claim(c); i.speakerId = id('different-speaker'); status(c.oracle.commit(i), 'CONFLICT_QUARANTINE');
});
test('P16 unknown relay ID denied', () => {
  const c = setup(), i = claim(c); i.relayReceiptId = id('no-such-receipt'); status(c.oracle.commit(i), 'DENIED');
});
// F2 behavioral change: HEARD_CLAIM now requires sourceRef to be a registered action (to look up its causalRootRef).
// A relay about a non-action sourceRef (e.g. a battle final) is now DENIED — RELAY_ACTION_NOT_FOUND.
test('P17 relay about non-action sourceRef denied (F2: needs action to check causal root)', () => {
  const c = setup(), s = newSource('nonexistent-final'), g = c.verifier.currentBinding(c.recipient);
  const claimCode = id('rumored'), speakerId = id('speaker-z'), claimDigest = 'f'.repeat(64), relayReceiptId = id('relay-rumor');
  c.issuer.relay({ sourceRef: s, receiptId: relayReceiptId, recipientId: c.recipient, speakerId, claimCode, claimDigest });
  const r = c.oracle.commit({ npcId: c.recipient, recipientId: c.recipient, knowledgeKind: 'HEARD_CLAIM', sourceRef: s, binding: g, relayReceiptId, speakerId, claimCode, claimDigest });
  // V126: status was NEW_KNOWLEDGE. Integrity revision: DENIED (relay_action_not_found — F2 fix).
  status(r, 'DENIED');
});
test('P18 relay ID reuse with changed canonical digest rejected by issuer', () => {
  const c = setup(); claim(c); assert.throws(() => c.issuer.relay({ sourceRef: actionRef(), receiptId: id('relay-one'), recipientId: c.recipient, speakerId: id('speaker-b'), claimCode: id('reported-a-won'), claimDigest: 'f'.repeat(64) }), /IMMUTABLE_RELAY_CONFLICT/);
});

// ── Authorization ─────────────────────────────────────────────────────────────
test('A01 recipient mismatch must fail, no cross-NPC leakage', () => {
  const c = setup(), i = outcome(c); i.recipientId = id('npc-other'); status(c.oracle.commit(i), 'DENIED');
});
test('A02 mismatched grantId denied', () => {
  const c = setup(), i = outcome(c); i.binding.grantId = id('wrong-grant'); status(c.oracle.commit(i), 'DENIED');
});
test('A03 incorrect grantGeneration denied', () => {
  const c = setup(), i = outcome(c); i.binding.grantGeneration += 1; status(c.oracle.commit(i), 'DENIED');
});
test('A04 accessEpoch mismatch denied', () => {
  const c = setup(), i = outcome(c); i.binding.accessEpoch += 1; status(c.oracle.commit(i), 'DENIED');
});
test('A05 fieldScope missing outcome denies before observation', () => {
  const c = setup({ scopes: ['public_claim'] }), i = { npcId: c.recipient, recipientId: c.recipient, knowledgeKind: 'VERIFIED_OUTCOME', sourceRef: finalRef(), binding: c.verifier.currentBinding(c.recipient), sourceReceiptId: c.final.sourceReceiptId, proofDigest: c.final.proofDigest, observationProofId: id('fake') };
  status(c.oracle.commit(i), 'DENIED');
});
test('A06 fieldScope missing public utterance denies', () => {
  const c = setup({ scopes: ['public_claim'] }), i = { npcId: c.recipient, recipientId: c.recipient, knowledgeKind: 'VERIFIED_UTTERANCE', sourceRef: actionRef(), binding: c.verifier.currentBinding(c.recipient), sourceReceiptId: c.action.committedActionReceiptId, proofDigest: c.action.textDigest, observationProofId: id('fake') };
  status(c.oracle.commit(i), 'DENIED');
});
test('A07 revoke-before-commit denies knowledge and keeps count zero', () => {
  const c = setup(), i = outcome(c); c.issuer.revoke(c.recipient); status(c.oracle.commit(i), 'DENIED'); assert.equal(c.oracle.stats().knowledgeCount, 0);
});
test('A08 revoke-before-commit rejects queued utterance intent', () => {
  const c = setup(), i = utterance(c); c.issuer.revoke(c.recipient); status(c.oracle.commit(i), 'DENIED');
});
test('A09 revoke-before-commit rejects queued relay intent', () => {
  const c = setup(), i = claim(c); c.issuer.revoke(c.recipient); status(c.oracle.commit(i), 'DENIED');
});
test('A10 revoke then regrant invalidates old generation and old relay epoch', () => {
  const c = setup(), i = claim(c); c.issuer.revoke(c.recipient); c.issuer.regrant(c.recipient);
  i.binding = c.verifier.currentBinding(c.recipient); status(c.oracle.commit(i), 'DENIED'); assert.equal(c.oracle.stats().knowledgeCount, 0);
});
test('A11 revoke then regrant old observation still rejected despite fresh binding', () => {
  const c = setup(), i = utterance(c); c.issuer.revoke(c.recipient); c.issuer.regrant(c.recipient);
  i.binding = c.verifier.currentBinding(c.recipient); status(c.oracle.commit(i), 'DENIED');
});
test('A12 no post-revoke delivery of previously lawful knowledge', () => {
  const c = setup(), r = c.oracle.commit(utterance(c)); status(r, 'NEW_KNOWLEDGE'); const binding = c.verifier.currentBinding(c.recipient);
  status(c.oracle.readForRecipient({ recipientId: c.recipient, knowledgeKey: r.receipt.knowledgeKey, binding }), 'AUTHORIZED_READ');
  c.issuer.revoke(c.recipient); status(c.oracle.readForRecipient({ recipientId: c.recipient, knowledgeKey: r.receipt.knowledgeKey, binding }), 'DENIED'); assert.equal(c.oracle.stats().knowledgeCount, 1);
});
test('A13 visibility revoked before observation is not learnable', () => {
  const c = setup(); c.issuer.setVisibility(actionRef(), false); assert.throws(() => c.issuer.observe({ sourceRef: actionRef(), recipientId: c.recipient, fieldScope: 'public_utterance' }), /NOT_AUTHORIZED/);
});
test('A14 visibility changes after observation before commit deny', () => {
  const c = setup(), i = utterance(c); c.issuer.setVisibility(actionRef(), false); status(c.oracle.commit(i), 'DENIED');
});
test('A15 visibility revision changes without becoming new action', () => {
  const c = setup(), i = utterance(c); c.issuer.setVisibility(actionRef(), true); status(c.oracle.commit(i), 'DENIED'); assert.equal(c.oracle.stats().knowledgeCount, 0);
});
test('A16 visibility revoked after commit suppresses fresh read', () => {
  const c = setup(), r = c.oracle.commit(utterance(c)); c.issuer.setVisibility(actionRef(), false);
  status(c.oracle.readForRecipient({ recipientId: c.recipient, knowledgeKey: r.receipt.knowledgeKey, binding: c.verifier.currentBinding(c.recipient) }), 'DENIED');
});
test('A17 relay for revoked visible action is rejected at issuer', () => {
  const c = setup(); c.issuer.setVisibility(actionRef(), false);
  assert.throws(() => claim(c), /UNAUTHORIZED_RELAY/);
});
test('A18 delayed claim cannot commit after action visibility revoke', () => {
  const c = setup(), i = claim(c); c.issuer.setVisibility(actionRef(), false); status(c.oracle.commit(i), 'DENIED');
});
test('A19 old lawful claim is not re-delivered after public visibility revoke', () => {
  const c = setup(), r = c.oracle.commit(claim(c)); c.issuer.setVisibility(actionRef(), false);
  status(c.oracle.readForRecipient({ recipientId: c.recipient, knowledgeKey: r.receipt.knowledgeKey, binding: c.verifier.currentBinding(c.recipient) }), 'DENIED');
});

// ── Restore / replay ──────────────────────────────────────────────────────────
test('R01 replay exact outcome is idempotent, firstLearnedAt immutable', () => {
  const c = setup(), i = outcome(c), first = c.oracle.commit(i), second = c.oracle.commit(i);
  status(first, 'NEW_KNOWLEDGE'); status(second, 'IDEMPOTENT_REPLAY'); assert.deepEqual(second.receipt, first.receipt); assert.equal(c.oracle.stats().clock, 1);
});
test('R02 repeated action observation receipt idempotent, no effect', () => {
  const c = setup(), i = utterance(c), a = c.oracle.commit(i), b = c.oracle.commit(i); status(b, 'IDEMPOTENT_REPLAY'); assert.equal(a.receipt.effectKey, null); assert.equal(c.oracle.stats().knowledgeCount, 1);
});
test('R03 different lawful observation receipts same action do not mint second knowledge', () => {
  const c = setup(), i = utterance(c), a = c.oracle.commit(i);
  i.observationProofId = c.issuer.observe({ sourceRef: actionRef(), recipientId: c.recipient, fieldScope: 'public_utterance' }).proofId;
  const b = c.oracle.commit(i); status(b, 'IDEMPOTENT_REPLAY'); assert.equal(a.receipt.firstLearnedAtServer, b.receipt.firstLearnedAtServer);
});
test('R04 repeated same relay receipt is idempotent', () => {
  const c = setup(), i = claim(c), a = c.oracle.commit(i), b = c.oracle.commit(i); status(b, 'IDEMPOTENT_REPLAY'); assert.deepEqual(a.receipt, b.receipt); assert.equal(c.oracle.stats().receiptCount, 1);
});
test('R05 same knowledge key with altered immutable final signature quarantined', () => {
  const c = setup(), i = outcome(c); c.oracle.commit(i); i.proofDigest = 'b'.repeat(64); status(c.oracle.commit(i), 'CONFLICT_QUARANTINE'); assert.equal(c.oracle.stats().knowledgeCount, 1);
});
test('R06 same relay receipt with altered claim payload quarantined, not a new key', () => {
  const c = setup(), i = claim(c); c.oracle.commit(i); i.claimCode = id('different'); status(c.oracle.commit(i), 'CONFLICT_QUARANTINE'); assert.equal(c.oracle.stats().knowledgeCount, 1);
});
test('R07 serialized restart same trusted authority preserves firstLearnedAt and receipts', () => {
  const c = setup(), i = outcome(c), a = c.oracle.commit(i), snap = c.oracle.exportCheckpoint();
  const restored = createOracle(c.verifier, snap), b = restored.commit(i);
  status(b, 'IDEMPOTENT_REPLAY'); assert.equal(b.receipt.firstLearnedAtServer, a.receipt.firstLearnedAtServer); assert.equal(restored.stats().knowledgeCount, 1);
});
test('R08 restart with two relay receipts retains distinct record IDs', () => {
  const c = setup(), a = claim(c, 'one'), b = claim(c, 'two'); c.oracle.commit(a); c.oracle.commit(b);
  const restored = createOracle(c.verifier, c.oracle.exportCheckpoint()); status(restored.commit(a), 'IDEMPOTENT_REPLAY'); status(restored.commit(b), 'IDEMPOTENT_REPLAY'); assert.equal(restored.stats().receiptCount, 2);
});
test('R09 lost success ACK then retry does not repeat commit', () => {
  const c = setup(), i = utterance(c); c.oracle.commit(i); const r = c.oracle.commit(i);
  status(r, 'IDEMPOTENT_REPLAY'); assert.equal(c.oracle.stats().knowledgeCount, 1);
});
test('R10 tampered stored checkpoint cannot restore', () => {
  const c = setup(), i = outcome(c); c.oracle.commit(i); const cp = c.oracle.exportCheckpoint(); cp.body.clock += 9;
  assert.throws(() => createOracle(c.verifier, cp), /UNTRUSTED_SNAPSHOT/);
});
test('R11 other fixture authority cannot verify snapshot MAC', () => {
  const c = setup(); c.oracle.commit(outcome(c)); const cp = c.oracle.exportCheckpoint();
  const other = createFixtureAuthority(); assert.throws(() => createOracle(other.verifier, cp), /UNTRUSTED_SNAPSHOT/);
});
test('R12 timestamps anchored at knowledge commit and repeat does not advance', () => {
  const c = setup(), i = claim(c), a = c.oracle.commit(i); assert.equal(a.receipt.firstLearnedAtServer, '2026-11-11T00:00:01.000Z');
  c.oracle.commit(i); assert.equal(c.oracle.stats().clock, 1);
});
test('R13 distinct NPC gets separate typed knowledge and bound grant', () => {
  const c = setup(); const other = id('npc-b'); c.issuer.grant(other);
  const obs = c.issuer.observe({ sourceRef: finalRef(), recipientId: other, fieldScope: 'public_outcome' });
  const i = { ...outcome(c), npcId: other, recipientId: other, binding: c.verifier.currentBinding(other), observationProofId: obs.proofId };
  status(c.oracle.commit(i), 'NEW_KNOWLEDGE'); assert.equal(c.oracle.stats().knowledgeCount, 1);
});
test('R14 forged getter rejected without executing getter', () => {
  const c = setup(), i = outcome(c); let ran = false; Object.defineProperty(i, 'recipientId', { enumerable: true, get() { ran = true; throw Error('EXECUTED') } });
  status(c.oracle.commit(i), 'DENIED'); assert.equal(ran, false);
});
test('R15 Proxy payload is rejected without running proxy traps', () => {
  const c = setup(), i = outcome(c); let ran = false; const p = new Proxy(i, { get() { ran = true; throw Error('TRAP') } });
  status(c.oracle.commit(p), 'DENIED'); assert.equal(ran, false);
});
test('R16 caller cannot relabel a relay as a direct final by claimant-supplied issuerClass', () => {
  const c = setup(), i = claim(c); i.knowledgeKind = 'VERIFIED_OUTCOME'; i.issuerClass = 'BATTLE_TERMINAL_FINAL'; status(c.oracle.commit(i), 'DENIED');
});
test('R17 direct verified action cannot be relabeled to HEARD_CLAIM without relay receipt', () => {
  const c = setup(), i = utterance(c); i.knowledgeKind = 'HEARD_CLAIM'; status(c.oracle.commit(i), 'DENIED');
});
test('R18 two distinct final IDs for same battle denied by synthetic final issuer', () => {
  const c = setup(); assert.throws(() => c.issuer.finalize({ sourceRef: newSource('final-alias'), battleId: id('battle-17'), outcomeCode: id('winner-a'), proofDigest: 'd'.repeat(64) }), /DUPLICATE_05C_FINAL/);
});

// ── F1 regression: exact sourceRef version binding ───────────────────────────
test('F1-01 wrong sourceEventVersion for final → denied (3-part key returns null)', () => {
  const c = setup();
  const wrongVersionRef = { ...finalRef(), sourceEventVersion: id('schema-99') };
  const obs = c.issuer.observe({ sourceRef: finalRef(), recipientId: c.recipient, fieldScope: 'public_outcome' });
  const i = { npcId: c.recipient, recipientId: c.recipient, knowledgeKind: 'VERIFIED_OUTCOME', sourceRef: wrongVersionRef, binding: c.verifier.currentBinding(c.recipient), sourceReceiptId: c.final.sourceReceiptId, proofDigest: c.final.proofDigest, observationProofId: obs.proofId };
  // Wrong version → verifier.source() returns null → NO_05C_TRUSTED_FINAL
  status(c.oracle.commit(i), 'DENIED');
});
test('F1-02 wrong sourceEventVersion for action → denied', () => {
  const c = setup();
  const wrongVersionRef = { ...actionRef(), sourceEventVersion: id('schema-99') };
  const obs = c.issuer.observe({ sourceRef: actionRef(), recipientId: c.recipient, fieldScope: 'public_utterance' });
  const i = { npcId: c.recipient, recipientId: c.recipient, knowledgeKind: 'VERIFIED_UTTERANCE', sourceRef: wrongVersionRef, binding: c.verifier.currentBinding(c.recipient), sourceReceiptId: c.action.committedActionReceiptId, proofDigest: c.action.textDigest, observationProofId: obs.proofId };
  status(c.oracle.commit(i), 'DENIED');
});
test('F1-03 same eventId different version cannot overwrite committed knowledge item', () => {
  // knowledgeKey is 2-part (sourceSystem + eventId) by design — knowledge identity is about
  // "which event did the NPC learn about", not "which schema version carried it".
  // Two different-versioned finals for the same eventId produce the same knowledgeKey.
  // Once committed, the second should CONFLICT_QUARANTINE (different contentDigest due to
  // different sourceRef in causalRootRef), proving the 3-part credential key plus same()
  // guard prevents silent slot-replacement.
  const c = setup();
  const r1 = c.oracle.commit(outcome(c)); status(r1, 'NEW_KNOWLEDGE');
  // Register a second credential for the same eventId with different version
  const v2Ref = { sourceSystem: id('05c-final'), canonicalSourceEventId: id('fight-17'), sourceEventVersion: id('schema-4') };
  const final2 = c.issuer.finalize({ sourceRef: v2Ref, battleId: id('battle-99'), outcomeCode: id('winner-b'), proofDigest: 'c'.repeat(64) });
  const obs2 = c.issuer.observe({ sourceRef: v2Ref, recipientId: c.recipient, fieldScope: 'public_outcome' });
  const i2 = { npcId: c.recipient, recipientId: c.recipient, knowledgeKind: 'VERIFIED_OUTCOME', sourceRef: v2Ref, binding: c.verifier.currentBinding(c.recipient), sourceReceiptId: final2.sourceReceiptId, proofDigest: final2.proofDigest, observationProofId: obs2.proofId };
  // Same knowledgeKey, different contentDigest (different version → different sourceRef in frozen) → conflict
  status(c.oracle.commit(i2), 'CONFLICT_QUARANTINE');
  assert.equal(c.oracle.stats().knowledgeCount, 1);
});

// ── F2 regression: causal-root battle visibility ──────────────────────────────
test('F2-01 utterance commit fails if causal-root battle is hidden', () => {
  const c = setup();
  c.issuer.setVisibility(finalRef(), false);
  status(c.oracle.commit(utterance(c)), 'DENIED');
});
test('F2-02 utterance succeeds when battle visible, then read blocked when battle hidden', () => {
  const c = setup();
  const r = c.oracle.commit(utterance(c)); status(r, 'NEW_KNOWLEDGE');
  c.issuer.setVisibility(finalRef(), false);
  status(c.oracle.readForRecipient({ recipientId: c.recipient, knowledgeKey: r.receipt.knowledgeKey, binding: c.verifier.currentBinding(c.recipient) }), 'DENIED');
});
test('F2-03 battle visibility restored allows read again', () => {
  const c = setup();
  const r = c.oracle.commit(utterance(c)); status(r, 'NEW_KNOWLEDGE');
  c.issuer.setVisibility(finalRef(), false);
  status(c.oracle.readForRecipient({ recipientId: c.recipient, knowledgeKey: r.receipt.knowledgeKey, binding: c.verifier.currentBinding(c.recipient) }), 'DENIED');
  c.issuer.setVisibility(finalRef(), true);
  status(c.oracle.readForRecipient({ recipientId: c.recipient, knowledgeKey: r.receipt.knowledgeKey, binding: c.verifier.currentBinding(c.recipient) }), 'AUTHORIZED_READ');
});
test('F2-04 claim commit fails if action causal-root battle is hidden', () => {
  const c = setup();
  c.issuer.setVisibility(finalRef(), false);
  const i = claim(c); // relay already set before visibility change
  status(c.oracle.commit(i), 'DENIED');
});
test('F2-05 claim succeeds when battle visible, then read blocked when battle hidden', () => {
  const c = setup();
  const r = c.oracle.commit(claim(c)); status(r, 'NEW_KNOWLEDGE');
  c.issuer.setVisibility(finalRef(), false);
  status(c.oracle.readForRecipient({ recipientId: c.recipient, knowledgeKey: r.receipt.knowledgeKey, binding: c.verifier.currentBinding(c.recipient) }), 'DENIED');
});
test('F2-06 causalRootRef stored in knowledge record survives checkpoint restore', () => {
  const c = setup();
  const r = c.oracle.commit(utterance(c)); status(r, 'NEW_KNOWLEDGE');
  const snap = c.oracle.exportCheckpoint();
  const restored = createOracle(c.verifier, snap);
  // After restore: battle hidden → read blocked (causalRootRef still enforced)
  c.issuer.setVisibility(finalRef(), false);
  status(restored.readForRecipient({ recipientId: c.recipient, knowledgeKey: r.receipt.knowledgeKey, binding: c.verifier.currentBinding(c.recipient) }), 'DENIED');
});
test('F2-07 VERIFIED_OUTCOME read is unaffected by causal-root check (sourceRef IS the battle)', () => {
  const c = setup();
  const r = c.oracle.commit(outcome(c)); status(r, 'NEW_KNOWLEDGE');
  // Hiding the battle final affects VERIFIED_OUTCOME only via its own sourceRef visibility check, not via a separate causalRootRef
  c.issuer.setVisibility(finalRef(), false);
  status(c.oracle.readForRecipient({ recipientId: c.recipient, knowledgeKey: r.receipt.knowledgeKey, binding: c.verifier.currentBinding(c.recipient) }), 'DENIED');
});

// ── F5 regression: effect-ledger idempotent deduplication ────────────────────
test('F5-01 effect-ledger applies effectKey exactly once', () => {
  const ledger = createEffectLedger();
  const effectKey = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('05c-final'), id('fight-17'), 'verified_outcome']);
  const knowledgeKey = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('05c-final'), id('fight-17'), 'VERIFIED_FACT', null]);
  const eff = { npcId: id('npc-a'), delta: 1 };
  const a = ledger.apply({ effectKey, knowledgeKey, effect: eff }); assert.equal(a.status, 'APPLIED');
  const b = ledger.apply({ effectKey, knowledgeKey, effect: eff }); assert.equal(b.status, 'DUPLICATE_SKIPPED');
  assert.equal(ledger.stats().appliedCount, 1);
});
test('F5-02 checkpoint restore then re-commit returns NEW_KNOWLEDGE; effect-ledger deduplicates', () => {
  // Simulate: oracle committed successfully, checkpoint saved, then restored.
  // On restore the oracle has no knowledge → commit returns NEW_KNOWLEDGE again.
  // The downstream effect-ledger must deduplicate by effectKey.
  const c = setup();
  const r1 = c.oracle.commit(outcome(c)); status(r1, 'NEW_KNOWLEDGE'); assert.ok(r1.receipt.effectKey);
  const ledger = createEffectLedger();
  const eff = { npcId: c.recipient, delta: 1 };
  const apply1 = ledger.apply({ effectKey: r1.receipt.effectKey, knowledgeKey: r1.receipt.knowledgeKey, effect: eff });
  assert.equal(apply1.status, 'APPLIED');
  // Restore oracle without prior knowledge (simulates checkpoint loss)
  const freshOracle = createOracle(c.verifier);
  // Re-commit on fresh oracle → NEW_KNOWLEDGE again (oracle doesn't know)
  const r2 = freshOracle.commit(outcome(c)); status(r2, 'NEW_KNOWLEDGE');
  assert.equal(r2.receipt.effectKey, r1.receipt.effectKey);
  // Downstream ledger deduplicates
  const apply2 = ledger.apply({ effectKey: r2.receipt.effectKey, knowledgeKey: r2.receipt.knowledgeKey, effect: eff });
  assert.equal(apply2.status, 'DUPLICATE_SKIPPED');
  assert.equal(ledger.stats().appliedCount, 1);
});
test('F5-03 null effectKey (utterance/claim) is not passed to ledger', () => {
  const c = setup();
  const r = c.oracle.commit(utterance(c)); status(r, 'NEW_KNOWLEDGE'); assert.equal(r.receipt.effectKey, null);
  const ledger = createEffectLedger();
  assert.throws(() => ledger.apply({ effectKey: r.receipt.effectKey, knowledgeKey: r.receipt.knowledgeKey }), /INVALID_EFFECT_KEY/);
});
test('F5-04 two distinct outcome effectKeys are both applied independently', () => {
  const c = setup();
  // First battle
  const r1 = c.oracle.commit(outcome(c)); status(r1, 'NEW_KNOWLEDGE');
  // Second battle
  const ref2 = { sourceSystem: id('05c-final'), canonicalSourceEventId: id('fight-18'), sourceEventVersion: id('schema-3') };
  c.issuer.finalize({ sourceRef: ref2, battleId: id('battle-18'), outcomeCode: id('winner-b'), proofDigest: 'e'.repeat(64) });
  const obs2 = c.issuer.observe({ sourceRef: ref2, recipientId: c.recipient, fieldScope: 'public_outcome' });
  const final2 = c.verifier.source(ref2, 'VERIFIED_OUTCOME');
  const i2 = { npcId: c.recipient, recipientId: c.recipient, knowledgeKind: 'VERIFIED_OUTCOME', sourceRef: ref2, binding: c.verifier.currentBinding(c.recipient), sourceReceiptId: final2.sourceReceiptId, proofDigest: final2.proofDigest, observationProofId: obs2.proofId };
  const r2 = c.oracle.commit(i2); status(r2, 'NEW_KNOWLEDGE');
  assert.notEqual(r1.receipt.effectKey, r2.receipt.effectKey);
  const ledger = createEffectLedger();
  assert.equal(ledger.apply({ effectKey: r1.receipt.effectKey, knowledgeKey: r1.receipt.knowledgeKey, effect: { npcId: c.recipient, delta: 1 } }).status, 'APPLIED');
  assert.equal(ledger.apply({ effectKey: r2.receipt.effectKey, knowledgeKey: r2.receipt.knowledgeKey, effect: { npcId: c.recipient, delta: 1 } }).status, 'APPLIED');
  assert.equal(ledger.stats().appliedCount, 2);
});

// ── EL regression: exportable/restorable effect ledger ───────────────────────
// Addresses reviewer finding [P2]: createEffectLedger() always starts with an
// empty Map. The same effectKey returns APPLIED again after ledger recreation,
// violating the at-most-once claim across checkpoint restores.
// EL tests show that exportState() / createEffectLedger(savedState) preserves
// the dedup set across restart, retry, and rollback scenarios.

import { importLedgerState } from '../effect-ledger.mjs';

test('EL-01 exportState returns version and entries including deep-copied effect', () => {
  const ledger = createEffectLedger();
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev1'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev1'), 'VERIFIED_FACT', null]);
  ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId: id('npc-a'), delta: 5 } });
  const snap = ledger.exportState();
  assert.equal(snap.version, 'chat07b-effect-ledger/v1');
  assert.equal(snap.entries.length, 1);
  assert.equal(snap.entries[0].effectKey, ek);
  assert.equal(snap.entries[0].knowledgeKey, kk);
  assert.ok(typeof snap.entries[0].appliedAt === 'number');
  assert.deepEqual(snap.entries[0].effect, { npcId: id('npc-a'), delta: 5 });
});

test('EL-02 exportState of empty ledger has zero entries', () => {
  const snap = createEffectLedger().exportState();
  assert.equal(snap.version, 'chat07b-effect-ledger/v1');
  assert.deepEqual(snap.entries, []);
});

test('EL-03 restored ledger deduplicates same effectKey (restart scenario)', () => {
  // Simulates: effect applied → snapshot → ledger recreated → same effectKey redelivered.
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev2'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev2'), 'VERIFIED_FACT', null]);

  const ledger1 = createEffectLedger();
  const a1 = ledger1.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId: id('npc-a'), delta: 1 } });
  assert.equal(a1.status, 'APPLIED');
  const snap = ledger1.exportState();

  // Restart: recreate ledger from snapshot.
  const ledger2 = createEffectLedger(snap);
  assert.ok(ledger2.has(ek), 'restored ledger must have the effectKey');
  assert.equal(ledger2.stats().appliedCount, 1);

  // Re-delivery after restart → DUPLICATE_SKIPPED, not APPLIED.
  const a2 = ledger2.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId: id('npc-a'), delta: 1 } });
  assert.equal(a2.status, 'DUPLICATE_SKIPPED', 'must be DUPLICATE_SKIPPED after restart — not APPLIED again');
  assert.equal(a2.reason, 'ALREADY_APPLIED');
});

test('EL-04 restored ledger accepts new effectKey not in snapshot', () => {
  const ek1 = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev3'), 'verified_outcome']);
  const ek2 = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev4'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev3'), 'VERIFIED_FACT', null]);
  const kk2 = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev4'), 'VERIFIED_FACT', null]);

  const ledger1 = createEffectLedger();
  ledger1.apply({ effectKey: ek1, knowledgeKey: kk, effect: { npcId: id('npc-a'), delta: 1 } });
  const snap = ledger1.exportState();

  const ledger2 = createEffectLedger(snap);
  const a = ledger2.apply({ effectKey: ek2, knowledgeKey: kk2, effect: { npcId: id('npc-a'), delta: 1 } });
  assert.equal(a.status, 'APPLIED', 'new effectKey not in snapshot must be APPLIED');
  assert.equal(ledger2.stats().appliedCount, 2);
});

test('EL-05 oracle + ledger round-trip: apply, export both, restore both, retry deduplicates', () => {
  // Full oracle+ledger checkpoint cycle:
  // 1. Commit to oracle → get effectKey
  // 2. Apply to ledger
  // 3. Save oracle state + ledger export
  // 4. Restore oracle from saved state
  // 5. Restore ledger from export
  // 6. Re-commit to oracle → NEW_KNOWLEDGE (oracle has no knowledge after restore without prior save)
  // 7. Re-apply same effectKey to restored ledger → DUPLICATE_SKIPPED
  const c = setup();
  const r1 = c.oracle.commit(outcome(c)); status(r1, 'NEW_KNOWLEDGE');
  const ek = r1.receipt.effectKey;
  const kk = r1.receipt.knowledgeKey;
  assert.ok(ek);

  const ledger = createEffectLedger();
  assert.equal(ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId: c.recipient, delta: 1 } }).status, 'APPLIED');
  const ledgerSnap = ledger.exportState();

  // Simulate restart: fresh oracle (no saved state), restored ledger.
  const freshOracle = createOracle(c.verifier);
  const restoredLedger = createEffectLedger(ledgerSnap);

  // Re-commit on fresh oracle (oracle has no knowledge → NEW_KNOWLEDGE).
  const r2 = freshOracle.commit(outcome(c)); status(r2, 'NEW_KNOWLEDGE');
  assert.equal(r2.receipt.effectKey, ek, 'effectKey must be deterministic');

  // Ledger deduplicates because it was restored from snapshot.
  const a2 = restoredLedger.apply({ effectKey: r2.receipt.effectKey, knowledgeKey: r2.receipt.knowledgeKey, effect: { npcId: c.recipient, delta: 1 } });
  assert.equal(a2.status, 'DUPLICATE_SKIPPED', 'restored ledger must deduplicate the re-delivered effectKey');
  assert.equal(restoredLedger.stats().appliedCount, 1);
});

test('EL-06 retry boundary: without restore, recreated ledger re-applies same effectKey (baseline gap)', () => {
  // Proves that the gap F5-02 caught with same-instance is real when ledger is recreated.
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev5'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev5'), 'VERIFIED_FACT', null]);

  const ledger1 = createEffectLedger();
  assert.equal(ledger1.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId: id('npc-a'), delta: 1 } }).status, 'APPLIED');

  // No export/restore: fresh ledger has empty state.
  const ledger2 = createEffectLedger(); // no savedState
  const a2 = ledger2.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId: id('npc-a'), delta: 1 } });
  assert.equal(a2.status, 'APPLIED', 'without restore, fresh ledger re-applies — this is the gap the EL revision fixes');
  assert.equal(ledger2.stats().appliedCount, 1, 'each ledger has an independent map');
});

test('EL-07 rollback: restoring older snapshot loses entries added after checkpoint', () => {
  // Not anti-rollback: a caller who restores an earlier snapshot loses later entries.
  // This test documents the boundary — it is expected behavior, not a bug.
  const ek1 = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev6'), 'verified_outcome']);
  const ek2 = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev7'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev6'), 'VERIFIED_FACT', null]);
  const kk2 = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev7'), 'VERIFIED_FACT', null]);

  const ledger = createEffectLedger();
  ledger.apply({ effectKey: ek1, knowledgeKey: kk, effect: { npcId: id('npc-a'), delta: 1 } });
  const checkpoint = ledger.exportState(); // snapshot after first effect only

  ledger.apply({ effectKey: ek2, knowledgeKey: kk2, effect: { npcId: id('npc-a'), delta: 2 } });
  assert.equal(ledger.stats().appliedCount, 2, 'live ledger has both entries');

  // Restore to checkpoint — ek2 is lost (this is expected, not a bug).
  const rollback = createEffectLedger(checkpoint);
  assert.equal(rollback.stats().appliedCount, 1, 'rollback ledger has only entries from the checkpoint');
  assert.ok(!rollback.has(ek2), 'ek2 must not be present after rollback to earlier checkpoint');
  assert.ok(rollback.has(ek1), 'ek1 from before checkpoint is present');
});

test('EL-08 importLedgerState rejects wrong version', () => {
  assert.throws(
    () => importLedgerState({ version: 'chat07b-effect-ledger/v0', entries: [] }),
    /LEDGER_VERSION_MISMATCH/
  );
});

test('EL-09 importLedgerState rejects duplicate effectKey entries', () => {
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev8'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev8'), 'VERIFIED_FACT', null]);
  const eff = { npcId: id('npc-a'), delta: 1 };
  assert.throws(
    () => importLedgerState({ version: 'chat07b-effect-ledger/v1', entries: [
      { effectKey: ek, knowledgeKey: kk, appliedAt: 1, effect: eff },
      { effectKey: ek, knowledgeKey: kk, appliedAt: 2, effect: eff },
    ]}),
    /DUPLICATE_ENTRY_IN_IMPORT/
  );
});

test('EL-10 duplicate delivery across oracle restarts: idempotent with restored ledger', () => {
  // Three-phase scenario mirroring production retry:
  //   Phase 1: oracle commit + ledger apply (success)
  //   Phase 2: oracle restored (empty), ledger restored from phase-1 snapshot
  //   Phase 3: same delivery retried → oracle returns NEW_KNOWLEDGE, ledger DUPLICATE_SKIPPED
  //   Phase 4: second retry → same DUPLICATE_SKIPPED
  const c = setup();
  const r1 = c.oracle.commit(outcome(c)); status(r1, 'NEW_KNOWLEDGE');
  const ek = r1.receipt.effectKey; const kk = r1.receipt.knowledgeKey;

  const phase1Ledger = createEffectLedger();
  phase1Ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId: c.recipient, delta: 1 } });
  const snap = phase1Ledger.exportState();

  for (let retry = 0; retry < 2; retry++) {
    const restoredLedger = createEffectLedger(snap);
    const freshOracle = createOracle(c.verifier);
    const rRetry = freshOracle.commit(outcome(c)); status(rRetry, 'NEW_KNOWLEDGE');
    assert.equal(rRetry.receipt.effectKey, ek);
    const a = restoredLedger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId: c.recipient, delta: 1 } });
    assert.equal(a.status, 'DUPLICATE_SKIPPED', `retry ${retry + 1} must be DUPLICATE_SKIPPED`);
  }
});

// ── EL relationship-effect + format validation (addresses P2 reviewer findings) ─────────────

test('EL-11 apply() rejects malformed effectKey (not canonical JSON array)', () => {
  const ledger = createEffectLedger();
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev1'), 'VERIFIED_FACT', null]);
  assert.throws(() => ledger.apply({ effectKey: 'not-an-array', knowledgeKey: kk }), /INVALID_EFFECT_KEY_FORMAT/);
  assert.throws(() => ledger.apply({ effectKey: JSON.stringify(['wrong-prefix/v1', id('npc-a'), id('sys'), id('ev1'), 'verified_outcome']), knowledgeKey: kk }), /INVALID_EFFECT_KEY_FORMAT/);
  assert.throws(() => ledger.apply({ effectKey: JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys')]), knowledgeKey: kk }), /INVALID_EFFECT_KEY_FORMAT/);
});

test('EL-12 apply() rejects malformed knowledgeKey (not canonical JSON array)', () => {
  const ledger = createEffectLedger();
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev1'), 'verified_outcome']);
  assert.throws(() => ledger.apply({ effectKey: ek, knowledgeKey: 'not-an-array' }), /INVALID_KNOWLEDGE_KEY_FORMAT/);
  assert.throws(() => ledger.apply({ effectKey: ek, knowledgeKey: JSON.stringify(['wrong-prefix/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev1'), 'VERIFIED_FACT', null]) }), /INVALID_KNOWLEDGE_KEY_FORMAT/);
  assert.throws(() => ledger.apply({ effectKey: ek, knowledgeKey: JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys')]) }), /INVALID_KNOWLEDGE_KEY_FORMAT/);
});

test('EL-13 apply() rejects effectKey/knowledgeKey with mismatched npcId', () => {
  const ledger = createEffectLedger();
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev1'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-b'), id('npc-b'), id('sys'), id('ev1'), 'VERIFIED_FACT', null]);
  assert.throws(() => ledger.apply({ effectKey: ek, knowledgeKey: kk }), /KEY_IDENTITY_MISMATCH/);
});

test('EL-14 apply() rejects effectKey/knowledgeKey with mismatched sourceSystem or eventId', () => {
  const ledger = createEffectLedger();
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys-x'), id('ev1'), 'verified_outcome']);
  const kkDiffSource = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys-y'), id('ev1'), 'VERIFIED_FACT', null]);
  assert.throws(() => ledger.apply({ effectKey: ek, knowledgeKey: kkDiffSource }), /KEY_IDENTITY_MISMATCH/);
  const kkDiffEvent = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys-x'), id('ev2'), 'VERIFIED_FACT', null]);
  assert.throws(() => ledger.apply({ effectKey: ek, knowledgeKey: kkDiffEvent }), /KEY_IDENTITY_MISMATCH/);
});

test('EL-15 importLedgerState rejects invalid appliedAt (non-number, zero, object)', () => {
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev1'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev1'), 'VERIFIED_FACT', null]);
  const base = { version: 'chat07b-effect-ledger/v1' };
  assert.throws(() => importLedgerState({ ...base, entries: [{ effectKey: ek, knowledgeKey: kk, appliedAt: null }] }), /INVALID_ENTRY_APPLIED_AT/);
  assert.throws(() => importLedgerState({ ...base, entries: [{ effectKey: ek, knowledgeKey: kk, appliedAt: 0 }] }), /INVALID_ENTRY_APPLIED_AT/);
  assert.throws(() => importLedgerState({ ...base, entries: [{ effectKey: ek, knowledgeKey: kk, appliedAt: {} }] }), /INVALID_ENTRY_APPLIED_AT/);
  assert.throws(() => importLedgerState({ ...base, entries: [{ effectKey: ek, knowledgeKey: kk, appliedAt: Infinity }] }), /INVALID_ENTRY_APPLIED_AT/);
});

test('EL-16 importLedgerState rejects mismatched identity binding between effectKey and knowledgeKey', () => {
  const ekNpcA = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev1'), 'verified_outcome']);
  const kkNpcB = JSON.stringify(['npc-knowledge/v2', id('npc-b'), id('npc-b'), id('sys'), id('ev1'), 'VERIFIED_FACT', null]);
  assert.throws(
    () => importLedgerState({ version: 'chat07b-effect-ledger/v1', entries: [{ effectKey: ekNpcA, knowledgeKey: kkNpcB, appliedAt: 1 }] }),
    /ENTRY_IDENTITY_MISMATCH/
  );
  const kkDiffEvent = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev2'), 'VERIFIED_FACT', null]);
  assert.throws(
    () => importLedgerState({ version: 'chat07b-effect-ledger/v1', entries: [{ effectKey: ekNpcA, knowledgeKey: kkDiffEvent, appliedAt: 1 }] }),
    /ENTRY_IDENTITY_MISMATCH/
  );
});

test('EL-17 importLedgerState rejects malformed effectKey format in entry', () => {
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev1'), 'VERIFIED_FACT', null]);
  assert.throws(
    () => importLedgerState({ version: 'chat07b-effect-ledger/v1', entries: [{ effectKey: 'raw-string', knowledgeKey: kk, appliedAt: 1 }] }),
    /INVALID_ENTRY_EFFECT_KEY_FORMAT/
  );
  assert.throws(
    () => importLedgerState({ version: 'chat07b-effect-ledger/v1', entries: [{ effectKey: JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev1'), 'VERIFIED_FACT', null]), knowledgeKey: kk, appliedAt: 1 }] }),
    /INVALID_ENTRY_EFFECT_KEY_FORMAT/
  );
});

test('EL-18 importLedgerState rejects malformed knowledgeKey format in entry', () => {
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev1'), 'verified_outcome']);
  assert.throws(
    () => importLedgerState({ version: 'chat07b-effect-ledger/v1', entries: [{ effectKey: ek, knowledgeKey: 'raw-string', appliedAt: 1 }] }),
    /INVALID_ENTRY_KNOWLEDGE_KEY_FORMAT/
  );
  assert.throws(
    () => importLedgerState({ version: 'chat07b-effect-ledger/v1', entries: [{ effectKey: ek, knowledgeKey: JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev1'), 'verified_outcome']), appliedAt: 1 }] }),
    /INVALID_ENTRY_KNOWLEDGE_KEY_FORMAT/
  );
});

test('EL-19 apply() with invalid second-call knowledgeKey throws; first entry and state unchanged', () => {
  // wire.buildKeys never pairs an effectKey with HEARD_CLAIM wireKind; the ledger now enforces
  // wireKind=VERIFIED_FACT, so such a call throws at parse time rather than reaching the
  // KNOWLEDGE_KEY_MISMATCH check. The first entry is unaffected.
  const ledger = createEffectLedger();
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev9'), 'verified_outcome']);
  const kk1 = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev9'), 'VERIFIED_FACT', null]);
  ledger.apply({ effectKey: ek, knowledgeKey: kk1, effect: { npcId: id('npc-a'), delta: 1 } });

  const kkInvalid = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev9'), 'HEARD_CLAIM', id('relay-9')]);
  assert.throws(
    () => ledger.apply({ effectKey: ek, knowledgeKey: kkInvalid, effect: { npcId: id('npc-a'), delta: 1 } }),
    /INVALID_KNOWLEDGE_KEY_FORMAT/
  );
  // Original entry is unchanged.
  assert.equal(ledger.stats().appliedCount, 1);
  assert.ok(ledger.has(ek));
  assert.equal(ledger.relationshipState()[id('npc-a')], 1);
});

test('EL-20 apply() with effect records relationship mutation; relationshipState() reflects it', () => {
  const c = setup();
  const r1 = c.oracle.commit(outcome(c)); status(r1, 'NEW_KNOWLEDGE');
  const ek = r1.receipt.effectKey; const kk = r1.receipt.knowledgeKey;
  const npcId = c.recipient;

  const ledger = createEffectLedger();
  const a = ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId, delta: 1 } });
  assert.equal(a.status, 'APPLIED');

  const rs = ledger.relationshipState();
  assert.equal(rs[npcId], 1, 'relationship state must reflect applied effect delta');
  assert.equal(Object.keys(rs).length, 1);

  // Second apply for a different NPC must not change the first NPC's relationship state.
  const npcB = id('npc-b');
  const ek2 = JSON.stringify(['npc-relationship-effect/v1', npcB, id('sys2'), id('ev2'), 'verified_outcome']);
  const kk2 = JSON.stringify(['npc-knowledge/v2', npcB, npcB, id('sys2'), id('ev2'), 'VERIFIED_FACT', null]);
  ledger.apply({ effectKey: ek2, knowledgeKey: kk2, effect: { npcId: npcB, delta: 7 } });
  assert.equal(ledger.relationshipState()[npcId], 1, 'second entry for a different NPC must not alter first NPC state');
  assert.equal(ledger.relationshipState()[npcB], 7);
});

test('EL-21 fault before_write: nothing applied; retry succeeds and relationship state is correct', () => {
  const c = setup();
  const r1 = c.oracle.commit(outcome(c)); status(r1, 'NEW_KNOWLEDGE');
  const ek = r1.receipt.effectKey; const kk = r1.receipt.knowledgeKey;
  const npcId = c.recipient;

  const ledger = createEffectLedger();
  assert.throws(
    () => ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId, delta: 1 }, _fault: 'before_write' }),
    /INJECTED_FAULT_BEFORE_WRITE/
  );
  // Nothing was written — ledger is empty.
  assert.equal(ledger.stats().appliedCount, 0);
  assert.ok(!ledger.has(ek));
  assert.deepEqual(ledger.relationshipState(), {});

  // Retry without fault succeeds.
  const a = ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId, delta: 1 } });
  assert.equal(a.status, 'APPLIED');
  assert.equal(ledger.stats().appliedCount, 1);
  assert.equal(ledger.relationshipState()[npcId], 1);
});

test('EL-22 fault after_write: entry and effect recorded atomically; retry DUPLICATE_SKIPPED, state correct', () => {
  const c = setup();
  const r1 = c.oracle.commit(outcome(c)); status(r1, 'NEW_KNOWLEDGE');
  const ek = r1.receipt.effectKey; const kk = r1.receipt.knowledgeKey;
  const npcId = c.recipient;

  const ledger = createEffectLedger();
  assert.throws(
    () => ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId, delta: 1 }, _fault: 'after_write' }),
    /INJECTED_FAULT_AFTER_WRITE/
  );
  // Write happened before the fault — marker AND effect are recorded atomically.
  assert.equal(ledger.stats().appliedCount, 1);
  assert.ok(ledger.has(ek));
  assert.equal(ledger.relationshipState()[npcId], 1, 'effect must be present after after_write fault');

  // Retry returns DUPLICATE_SKIPPED, not APPLIED.
  const a = ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId, delta: 1 } });
  assert.equal(a.status, 'DUPLICATE_SKIPPED');
  assert.equal(ledger.stats().appliedCount, 1, 'count must not increase on DUPLICATE_SKIPPED');
  assert.equal(ledger.relationshipState()[npcId], 1, 'relationship state must not double-apply');
});

test('EL-23 relationship state preserved through JSON export/import round-trip', () => {
  const c = setup();
  const r1 = c.oracle.commit(outcome(c)); status(r1, 'NEW_KNOWLEDGE');
  const ek = r1.receipt.effectKey; const kk = r1.receipt.knowledgeKey;
  const npcId = c.recipient;

  const ledger = createEffectLedger();
  ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId, delta: 2 } });

  const snap = JSON.parse(JSON.stringify(ledger.exportState()));
  const restored = createEffectLedger(snap);

  assert.equal(restored.stats().appliedCount, 1);
  assert.ok(restored.has(ek));
  assert.equal(restored.relationshipState()[npcId], 2, 'relationship state must survive JSON round-trip');

  // Additional apply after restore accumulates correctly.
  const ek2 = JSON.stringify(['npc-relationship-effect/v1', npcId, id('sys2'), id('ev2'), 'verified_outcome']);
  const kk2 = JSON.stringify(['npc-knowledge/v2', npcId, npcId, id('sys2'), id('ev2'), 'VERIFIED_FACT', null]);
  restored.apply({ effectKey: ek2, knowledgeKey: kk2, effect: { npcId, delta: 3 } });
  assert.equal(restored.relationshipState()[npcId], 5, 'accumulated delta must be 2+3=5');
});

test('EL-24 genuine JSON restoration of both oracle checkpoint and ledger with effect; retry deduplicates', () => {
  // This test corrects the EL-05 gap: EL-05 restores only the ledger, using a fresh empty oracle.
  // This test JSON-round-trips both the oracle checkpoint and the ledger export, then retries the
  // original delivery. The oracle returns IDEMPOTENT_REPLAY (knowledge already known); the ledger
  // returns DUPLICATE_SKIPPED (marker already applied). The relationship state is preserved.
  const c = setup();
  const r1 = c.oracle.commit(outcome(c)); status(r1, 'NEW_KNOWLEDGE');
  const ek = r1.receipt.effectKey; const kk = r1.receipt.knowledgeKey;
  const npcId = c.recipient;

  const ledger = createEffectLedger();
  ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId, delta: 1 } });

  // JSON round-trip both oracle checkpoint and ledger.
  const oracleSnap = JSON.parse(JSON.stringify(c.oracle.exportCheckpoint()));
  const ledgerSnap = JSON.parse(JSON.stringify(ledger.exportState()));

  // Restore both from JSON.
  const restoredOracle = createOracle(c.verifier, oracleSnap);
  const restoredLedger = createEffectLedger(ledgerSnap);

  // Oracle has the knowledge row — retry returns IDEMPOTENT_REPLAY.
  const r2 = restoredOracle.commit(outcome(c)); status(r2, 'IDEMPOTENT_REPLAY');
  assert.equal(r2.receipt.effectKey, ek, 'effectKey must be deterministic across restore');

  // Ledger deduplicates — DUPLICATE_SKIPPED.
  const a2 = restoredLedger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId, delta: 1 } });
  assert.equal(a2.status, 'DUPLICATE_SKIPPED');

  // Relationship state is correctly restored.
  assert.equal(restoredLedger.relationshipState()[npcId], 1, 'relationship state must be preserved after JSON restore');
  assert.equal(restoredOracle.stats().knowledgeCount, 1, 'oracle must have exactly one knowledge row after restore');
});

// ── EL P2 findings — four independent review corrections ─────────────────────

test('EL-25 P2.1 same effectKey+knowledgeKey with changed delta returns CONFLICT_MISMATCH EFFECT_PAYLOAD_CONFLICT', () => {
  const ledger = createEffectLedger();
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-p'), id('sys'), id('ev25'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-p'), id('npc-p'), id('sys'), id('ev25'), 'VERIFIED_FACT', null]);
  ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId: id('npc-p'), delta: 1 } });
  const r = ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId: id('npc-p'), delta: 99 } });
  assert.equal(r.status, 'CONFLICT_MISMATCH');
  assert.equal(r.reason, 'EFFECT_PAYLOAD_CONFLICT');
  assert.deepEqual(r.storedEffect, { npcId: id('npc-p'), delta: 1 });
  assert.deepEqual(r.incomingEffect, { npcId: id('npc-p'), delta: 99 });
  assert.equal(ledger.stats().appliedCount, 1);
  assert.equal(ledger.relationshipState()[id('npc-p')], 1, 'stored delta must not be overwritten');
});

test('EL-26 P2.2 apply() rejects effect.npcId that differs from effectKey npcId', () => {
  const ledger = createEffectLedger();
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-p'), id('sys'), id('ev26'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-p'), id('npc-p'), id('sys'), id('ev26'), 'VERIFIED_FACT', null]);
  assert.throws(
    () => ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId: id('npc-other'), delta: 1 } }),
    /EFFECT_NPC_IDENTITY_MISMATCH/
  );
  assert.equal(ledger.stats().appliedCount, 0, 'nothing must be applied after identity mismatch');
});

test('EL-27 P2.2 importLedgerState rejects entry where effect.npcId differs from effectKey npcId', () => {
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-p'), id('sys'), id('ev27'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-p'), id('npc-p'), id('sys'), id('ev27'), 'VERIFIED_FACT', null]);
  assert.throws(
    () => importLedgerState({ version: 'chat07b-effect-ledger/v1', entries: [
      { effectKey: ek, knowledgeKey: kk, appliedAt: 1, effect: { npcId: id('npc-other'), delta: 5 } },
    ]}),
    /EFFECT_NPC_IDENTITY_MISMATCH/
  );
});

test('EL-28 P2.3 apply() rejects null effect with EFFECT_REQUIRED; slot not consumed by null', () => {
  // A null/missing effect is now rejected before any Map lookup.
  // The effectKey slot is never consumed, so a subsequent valid apply succeeds.
  const ledger = createEffectLedger();
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-p'), id('sys'), id('ev28'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-p'), id('npc-p'), id('sys'), id('ev28'), 'VERIFIED_FACT', null]);
  assert.throws(() => ledger.apply({ effectKey: ek, knowledgeKey: kk }), /EFFECT_REQUIRED/);
  assert.equal(ledger.stats().appliedCount, 0, 'nothing must be applied after EFFECT_REQUIRED');
  // The key is not consumed; a subsequent valid effect-bearing apply succeeds.
  const a = ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId: id('npc-p'), delta: 2 } });
  assert.equal(a.status, 'APPLIED');
  assert.equal(ledger.relationshipState()[id('npc-p')], 2);
});

test('EL-29 P2.3 valid effect-bearing apply succeeds; null-effect retry throws EFFECT_REQUIRED and preserves entry', () => {
  // A null retry throws EFFECT_REQUIRED before any existing-entry check.
  // The original entry and relationship state are unaffected.
  const ledger = createEffectLedger();
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-p'), id('sys'), id('ev29'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-p'), id('npc-p'), id('sys'), id('ev29'), 'VERIFIED_FACT', null]);
  ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId: id('npc-p'), delta: 3 } });
  assert.throws(() => ledger.apply({ effectKey: ek, knowledgeKey: kk }), /EFFECT_REQUIRED/);
  assert.equal(ledger.stats().appliedCount, 1);
  assert.equal(ledger.relationshipState()[id('npc-p')], 3, 'stored effect must not be altered by null retry');
});

test('EL-30 P2.4 apply() rejects effectKey with non-canonical effectType', () => {
  const ledger = createEffectLedger();
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-p'), id('npc-p'), id('sys'), id('ev30'), 'VERIFIED_FACT', null]);
  const ekBad = JSON.stringify(['npc-relationship-effect/v1', id('npc-p'), id('sys'), id('ev30'), 'some-other-type']);
  assert.throws(() => ledger.apply({ effectKey: ekBad, knowledgeKey: kk }), /INVALID_EFFECT_KEY_FORMAT/);
});

test('EL-31 P2.4 apply() rejects effectKey and knowledgeKey IDs not in fixture-v2 namespace', () => {
  const ledger = createEffectLedger();
  const ekBadId = JSON.stringify(['npc-relationship-effect/v1', 'bare-npc', id('sys'), id('ev31'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-p'), id('npc-p'), id('sys'), id('ev31'), 'VERIFIED_FACT', null]);
  assert.throws(() => ledger.apply({ effectKey: ekBadId, knowledgeKey: kk }), /INVALID_EFFECT_KEY_FORMAT/);

  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-p'), id('sys'), id('ev31'), 'verified_outcome']);
  const kkBadId = JSON.stringify(['npc-knowledge/v2', 'bare-npc', id('npc-p'), id('sys'), id('ev31'), 'VERIFIED_FACT', null]);
  assert.throws(() => ledger.apply({ effectKey: ek, knowledgeKey: kkBadId }), /INVALID_KNOWLEDGE_KEY_FORMAT/);
});

test('EL-32 P2.4 apply() rejects knowledgeKey with unknown wireKind', () => {
  const ledger = createEffectLedger();
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-p'), id('sys'), id('ev32'), 'verified_outcome']);
  const kkUnknown = JSON.stringify(['npc-knowledge/v2', id('npc-p'), id('npc-p'), id('sys'), id('ev32'), 'UNKNOWN_KIND', null]);
  assert.throws(() => ledger.apply({ effectKey: ek, knowledgeKey: kkUnknown }), /INVALID_KNOWLEDGE_KEY_FORMAT/);
});

test('EL-33 P2.4 apply() rejects VERIFIED_FACT with non-null relay and HEARD_CLAIM with null relay', () => {
  const ledger = createEffectLedger();
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-p'), id('sys'), id('ev33'), 'verified_outcome']);

  const kkFactWithRelay = JSON.stringify(['npc-knowledge/v2', id('npc-p'), id('npc-p'), id('sys'), id('ev33'), 'VERIFIED_FACT', id('relay-x')]);
  assert.throws(() => ledger.apply({ effectKey: ek, knowledgeKey: kkFactWithRelay }), /INVALID_KNOWLEDGE_KEY_FORMAT/);

  const kkClaimNoRelay = JSON.stringify(['npc-knowledge/v2', id('npc-p'), id('npc-p'), id('sys'), id('ev33'), 'HEARD_CLAIM', null]);
  assert.throws(() => ledger.apply({ effectKey: ek, knowledgeKey: kkClaimNoRelay }), /INVALID_KNOWLEDGE_KEY_FORMAT/);

  const kkUtteranceWithRelay = JSON.stringify(['npc-knowledge/v2', id('npc-p'), id('npc-p'), id('sys'), id('ev33'), 'VERIFIED_UTTERANCE', id('relay-y')]);
  assert.throws(() => ledger.apply({ effectKey: ek, knowledgeKey: kkUtteranceWithRelay }), /INVALID_KNOWLEDGE_KEY_FORMAT/);
});

test('EL-34 P2.4 importLedgerState rejects entries with invalid domain/relay/kind combinations', () => {
  const base = { version: 'chat07b-effect-ledger/v1' };

  // effectType not 'verified_outcome'
  const ekBadType = JSON.stringify(['npc-relationship-effect/v1', id('npc-p'), id('sys'), id('ev34a'), 'wrong-type']);
  const kkGood34a = JSON.stringify(['npc-knowledge/v2', id('npc-p'), id('npc-p'), id('sys'), id('ev34a'), 'VERIFIED_FACT', null]);
  assert.throws(
    () => importLedgerState({ ...base, entries: [{ effectKey: ekBadType, knowledgeKey: kkGood34a, appliedAt: 1 }] }),
    /INVALID_ENTRY_EFFECT_KEY_FORMAT/
  );

  // ID not in fixture-v2 namespace
  const ekBareId = JSON.stringify(['npc-relationship-effect/v1', 'bare-id', id('sys'), id('ev34b'), 'verified_outcome']);
  const kkGood34b = JSON.stringify(['npc-knowledge/v2', id('npc-p'), id('npc-p'), id('sys'), id('ev34b'), 'VERIFIED_FACT', null]);
  assert.throws(
    () => importLedgerState({ ...base, entries: [{ effectKey: ekBareId, knowledgeKey: kkGood34b, appliedAt: 1 }] }),
    /INVALID_ENTRY_EFFECT_KEY_FORMAT/
  );

  // Unknown wireKind in knowledgeKey
  const ekGood34c = JSON.stringify(['npc-relationship-effect/v1', id('npc-p'), id('sys'), id('ev34c'), 'verified_outcome']);
  const kkBadKind = JSON.stringify(['npc-knowledge/v2', id('npc-p'), id('npc-p'), id('sys'), id('ev34c'), 'BAD_KIND', null]);
  assert.throws(
    () => importLedgerState({ ...base, entries: [{ effectKey: ekGood34c, knowledgeKey: kkBadKind, appliedAt: 1 }] }),
    /INVALID_ENTRY_KNOWLEDGE_KEY_FORMAT/
  );

  // HEARD_CLAIM with null relay rejected
  const ekGood34d = JSON.stringify(['npc-relationship-effect/v1', id('npc-p'), id('sys'), id('ev34d'), 'verified_outcome']);
  const kkClaimNull = JSON.stringify(['npc-knowledge/v2', id('npc-p'), id('npc-p'), id('sys'), id('ev34d'), 'HEARD_CLAIM', null]);
  assert.throws(
    () => importLedgerState({ ...base, entries: [{ effectKey: ekGood34d, knowledgeKey: kkClaimNull, appliedAt: 1 }] }),
    /INVALID_ENTRY_KNOWLEDGE_KEY_FORMAT/
  );
});

// ── EL remaining invariant corrections ───────────────────────────────────────

test('EL-35 C2 non-canonical serialization (extra space) in effectKey or knowledgeKey is rejected', () => {
  const ledger = createEffectLedger();
  // JSON with extra space after '[' — valid JSON, parses to same array, but JSON.stringify re-serializes without it.
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev35'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev35'), 'VERIFIED_FACT', null]);

  const ekSpaced = ek.replace('[', '[ '); // adds space: '[ "npc-relationship-effect/v1",...'
  assert.throws(() => ledger.apply({ effectKey: ekSpaced, knowledgeKey: kk, effect: { npcId: id('npc-a'), delta: 1 } }), /INVALID_EFFECT_KEY_FORMAT/);

  const kkSpaced = kk.replace(',null]', ', null]'); // adds space before null
  assert.throws(() => ledger.apply({ effectKey: ek, knowledgeKey: kkSpaced, effect: { npcId: id('npc-a'), delta: 1 } }), /INVALID_KNOWLEDGE_KEY_FORMAT/);
});

test('EL-36 C3 npcId !== recipientId in knowledgeKey is rejected', () => {
  const ledger = createEffectLedger();
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev36'), 'verified_outcome']);
  const kkMismatch = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-b'), id('sys'), id('ev36'), 'VERIFIED_FACT', null]);
  assert.throws(() => ledger.apply({ effectKey: ek, knowledgeKey: kkMismatch, effect: { npcId: id('npc-a'), delta: 1 } }), /INVALID_KNOWLEDGE_KEY_FORMAT/);

  // importLedgerState rejects it too.
  assert.throws(
    () => importLedgerState({ version: 'chat07b-effect-ledger/v1', entries: [
      { effectKey: ek, knowledgeKey: kkMismatch, appliedAt: 1, effect: { npcId: id('npc-a'), delta: 1 } },
    ]}),
    /INVALID_ENTRY_KNOWLEDGE_KEY_FORMAT/
  );
});

test('EL-37 C4 mutating conflict-result or export effect object does not alter ledger state', () => {
  const ledger = createEffectLedger();
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev37'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev37'), 'VERIFIED_FACT', null]);
  ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId: id('npc-a'), delta: 1 } });

  // Mutate the effect in the conflict result — ledger state must be unchanged.
  const conflict = ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId: id('npc-a'), delta: 99 } });
  assert.equal(conflict.status, 'CONFLICT_MISMATCH');
  conflict.storedEffect.delta = 999;
  assert.equal(ledger.relationshipState()[id('npc-a')], 1, 'ledger state must not be mutated via conflict result');

  // Mutate the effect in the exportState output — ledger state must be unchanged.
  const snap = ledger.exportState();
  snap.entries[0].effect.delta = 888;
  assert.equal(ledger.relationshipState()[id('npc-a')], 1, 'ledger state must not be mutated via exportState');

  // Mutate the original caller-supplied effect object — ledger state must be unchanged.
  const callerEffect = { npcId: id('npc-a'), delta: 2 };
  const ek2 = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev37b'), 'verified_outcome']);
  const kk2 = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev37b'), 'VERIFIED_FACT', null]);
  ledger.apply({ effectKey: ek2, knowledgeKey: kk2, effect: callerEffect });
  callerEffect.delta = 777;
  assert.equal(ledger.relationshipState()[id('npc-a')], 3, 'ledger state must not be mutated by modifying caller-supplied object');
});

test('EL-38 C1 importLedgerState rejects null and missing effect in entries', () => {
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev38'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev38'), 'VERIFIED_FACT', null]);
  const base = { version: 'chat07b-effect-ledger/v1' };

  // null effect rejected.
  assert.throws(
    () => importLedgerState({ ...base, entries: [{ effectKey: ek, knowledgeKey: kk, appliedAt: 1, effect: null }] }),
    /EFFECT_REQUIRED/
  );
  // missing effect field rejected.
  assert.throws(
    () => importLedgerState({ ...base, entries: [{ effectKey: ek, knowledgeKey: kk, appliedAt: 1 }] }),
    /EFFECT_REQUIRED/
  );
});

// ── EL input boundary trust contract (C5) ───────────────────────────────────

test('EL-39 C5 apply() rejects effect with accessor getter; getter is never invoked; slot not consumed', () => {
  const ledger = createEffectLedger();
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev39'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev39'), 'VERIFIED_FACT', null]);

  let getterInvoked = false;
  const maliciousEffect = {};
  Object.defineProperty(maliciousEffect, 'npcId', {
    get() { getterInvoked = true; return id('npc-a'); },
    enumerable: true, configurable: true,
  });
  Object.defineProperty(maliciousEffect, 'delta', { value: 1, enumerable: true, configurable: true });

  assert.throws(() => ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: maliciousEffect }), /UNSAFE_EFFECT/);
  assert.equal(getterInvoked, false, 'getter must never be invoked during boundary check');
  assert.equal(ledger.stats().appliedCount, 0, 'slot must not be consumed by unsafe effect');
});

test('EL-40 C5 apply() rejects Proxy as effect object', () => {
  const ledger = createEffectLedger();
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev40'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev40'), 'VERIFIED_FACT', null]);

  const proxyEffect = new Proxy({ npcId: id('npc-a'), delta: 1 }, {});
  assert.throws(() => ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: proxyEffect }), /UNSAFE_EFFECT/);
  assert.equal(ledger.stats().appliedCount, 0, 'slot must not be consumed by proxy effect');
});

test('EL-41 C5 apply() rejects effect with non-Object/non-null prototype', () => {
  const ledger = createEffectLedger();
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev41'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev41'), 'VERIFIED_FACT', null]);

  const badProtoEffect = Object.create(Array.prototype);
  badProtoEffect.npcId = id('npc-a');
  badProtoEffect.delta = 1;
  assert.throws(() => ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: badProtoEffect }), /UNSAFE_EFFECT/);
  assert.equal(ledger.stats().appliedCount, 0, 'slot must not be consumed by wrong-prototype effect');
});

test('EL-42 C5 importLedgerState() rejects entry with accessor on required field', () => {
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev42'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev42'), 'VERIFIED_FACT', null]);
  const base = { version: 'chat07b-effect-ledger/v1' };

  const maliciousEntry = { knowledgeKey: kk, appliedAt: 1, effect: { npcId: id('npc-a'), delta: 1 } };
  Object.defineProperty(maliciousEntry, 'effectKey', {
    get() { return ek; },
    enumerable: true, configurable: true,
  });

  assert.throws(
    () => importLedgerState({ ...base, entries: [maliciousEntry] }),
    /UNSAFE_ENTRY/
  );
});

test('EL-43 C5 importLedgerState() rejects Proxy as entry object', () => {
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev43'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev43'), 'VERIFIED_FACT', null]);
  const base = { version: 'chat07b-effect-ledger/v1' };

  const proxyEntry = new Proxy(
    { effectKey: ek, knowledgeKey: kk, appliedAt: 1, effect: { npcId: id('npc-a'), delta: 1 } },
    {}
  );

  assert.throws(
    () => importLedgerState({ ...base, entries: [proxyEntry] }),
    /UNSAFE_ENTRY/
  );
});

// ── EL outer input boundary trust contract (C5 outer — R397) ─────────────────

test('EL-44 C5 apply() rejects outer arg with getter on effectKey; getter never invoked; slot not consumed', () => {
  const ledger = createEffectLedger();
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev44'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev44'), 'VERIFIED_FACT', null]);

  let getterInvoked = false;
  const maliciousArg = { knowledgeKey: kk, effect: { npcId: id('npc-a'), delta: 1 } };
  Object.defineProperty(maliciousArg, 'effectKey', {
    get() { getterInvoked = true; return ek; },
    enumerable: true, configurable: true,
  });

  assert.throws(() => ledger.apply(maliciousArg), /UNSAFE_ARG/);
  assert.equal(getterInvoked, false, 'getter must never be invoked');
  assert.equal(ledger.stats().appliedCount, 0, 'slot must not be consumed');
});

test('EL-45 C5 apply() rejects Proxy as outer argument', () => {
  const ledger = createEffectLedger();
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev45'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev45'), 'VERIFIED_FACT', null]);

  const proxyArg = new Proxy({ effectKey: ek, knowledgeKey: kk, effect: { npcId: id('npc-a'), delta: 1 } }, {});
  assert.throws(() => ledger.apply(proxyArg), /UNSAFE_ARG/);
  assert.equal(ledger.stats().appliedCount, 0, 'slot must not be consumed by proxy arg');
});

test('EL-46 C5 importLedgerState() rejects root object with getter on field or Proxy root', () => {
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev46'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev46'), 'VERIFIED_FACT', null]);
  const goodEntry = { effectKey: ek, knowledgeKey: kk, appliedAt: 1, effect: { npcId: id('npc-a'), delta: 1 } };

  // Getter on 'version' field of root object.
  const rawGetter = { entries: [goodEntry] };
  Object.defineProperty(rawGetter, 'version', {
    get() { return 'chat07b-effect-ledger/v1'; },
    enumerable: true, configurable: true,
  });
  assert.throws(() => importLedgerState(rawGetter), /UNSAFE_STATE/);

  // Proxy as root import argument.
  const proxyRaw = new Proxy({ version: 'chat07b-effect-ledger/v1', entries: [] }, {});
  assert.throws(() => importLedgerState(proxyRaw), /UNSAFE_STATE/);
});

test('EL-47 C5 importLedgerState() rejects root object with getter on entries field; getter never invoked', () => {
  let callCount = 0;
  const rawObj = { version: 'chat07b-effect-ledger/v1' };
  Object.defineProperty(rawObj, 'entries', {
    get() { callCount += 1; return callCount === 1 ? [] : [{ effectKey: 'different' }]; },
    enumerable: true, configurable: true,
  });
  assert.throws(() => importLedgerState(rawObj), /UNSAFE_STATE/);
  assert.equal(callCount, 0, 'entries getter must never be invoked');
});

test('EL-48 C5 importLedgerState() rejects entries array with accessor index element', () => {
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev48'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev48'), 'VERIFIED_FACT', null]);

  const arrWithGetter = [null]; // start as data, then redefine as accessor
  Object.defineProperty(arrWithGetter, '0', {
    get() { return { effectKey: ek, knowledgeKey: kk, appliedAt: 1, effect: { npcId: id('npc-a'), delta: 1 } }; },
    enumerable: true, configurable: true,
  });

  assert.throws(
    () => importLedgerState({ version: 'chat07b-effect-ledger/v1', entries: arrWithGetter }),
    /UNSAFE_ENTRIES/
  );
});

test('EL-49 C5 importLedgerState() rejects entries array with own Symbol.iterator property', () => {
  const arr = [{ effectKey: 'x', knowledgeKey: 'y', appliedAt: 1, effect: null }];
  Object.defineProperty(arr, Symbol.iterator, {
    value: function*() { yield { effectKey: 'malicious' }; },
    enumerable: false, configurable: true, writable: true,
  });

  assert.throws(
    () => importLedgerState({ version: 'chat07b-effect-ledger/v1', entries: arr }),
    /SPARSE_ENTRIES/
  );
});

test('EL-50 C5 importLedgerState() rejects sparse entries array and Proxy-wrapped array', () => {
  const base = { version: 'chat07b-effect-ledger/v1' };

  // Sparse array: index 1 missing, length is 3.
  const sparseArr = [{ effectKey: 'x' }];
  sparseArr[2] = { effectKey: 'y' };
  assert.throws(() => importLedgerState({ ...base, entries: sparseArr }), /SPARSE_ENTRIES/);

  // Proxy-wrapped array: Array.isArray passes through but types.isProxy detects it.
  const proxyArr = new Proxy([], {});
  assert.throws(() => importLedgerState({ ...base, entries: proxyArr }), /UNSAFE_ENTRIES/);
});

test('EL-51 C5 reentrancy via outer arg getter is rejected; getter never invoked; no state mutation', () => {
  const ledger = createEffectLedger();
  const ek = JSON.stringify(['npc-relationship-effect/v1', id('npc-a'), id('sys'), id('ev51'), 'verified_outcome']);
  const kk = JSON.stringify(['npc-knowledge/v2', id('npc-a'), id('npc-a'), id('sys'), id('ev51'), 'VERIFIED_FACT', null]);

  let getterInvoked = false;
  let reentrantApplied = false;
  const maliciousArg = { knowledgeKey: kk, effect: { npcId: id('npc-a'), delta: 1 } };
  Object.defineProperty(maliciousArg, 'effectKey', {
    get() {
      getterInvoked = true;
      try {
        ledger.apply({ effectKey: ek, knowledgeKey: kk, effect: { npcId: id('npc-a'), delta: 99 } });
        reentrantApplied = true;
      } catch {}
      return ek;
    },
    enumerable: true, configurable: true,
  });

  assert.throws(() => ledger.apply(maliciousArg), /UNSAFE_ARG/);
  assert.equal(getterInvoked, false, 'getter must never be invoked');
  assert.equal(reentrantApplied, false, 'reentrant apply must not succeed');
  assert.equal(ledger.stats().appliedCount, 0, 'slot must not be consumed by reentrancy attempt');
});
