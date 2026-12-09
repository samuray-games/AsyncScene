import assert from "node:assert/strict";
import test from "node:test";
import { createTrustedInvitedEntryComposition } from "./invited-trusted-entry-composition.mjs";

const registrationInput = Object.freeze({
  proofEnvelope: Object.freeze({ synthetic: "opaque-proof-envelope" }),
  gameKey: Object.freeze({ synthetic: "independently-matched-key" }),
  credentialEnrollmentEnvelope: Object.freeze({ synthetic: "verified-by-existing-enrollment-candidate" }),
});
const pendingLogin = Object.freeze({
  ceremonyId: "ceremony_000000000001",
  ceremonyDigest: "a".repeat(64),
  devicePublicKeySha256: "b".repeat(64),
  assertionBytes: Uint8Array.of(1, 2, 3),
});

function authority(register) { return Object.freeze({ register }); }
function login(finishInvitedLoginV1) { return Object.freeze({ finishInvitedLoginV1 }); }

test("requires the existing private registration and login capabilities", () => {
  assert.throws(() => createTrustedInvitedEntryComposition(), /Trusted registration and private login callbacks/);
  assert.throws(() => createTrustedInvitedEntryComposition({
    registrationAuthority: { register() {} },
    loginComposition: login(async () => ({ outcome: "committed", sessionId: "session_000000000001" })),
  }), /Trusted registration and private login callbacks/);
  assert.throws(() => createTrustedInvitedEntryComposition({
    registrationAuthority: authority(async () => ({ outcome: "registered" })),
    loginComposition: Object.freeze({ finishInvitedLoginV1() {}, unsafeProofIssuer() {} }),
  }), /Trusted registration and private login callbacks/);
});

test("forwards only server registration fields and returns a bounded outcome", async () => {
  const calls = [];
  const entry = createTrustedInvitedEntryComposition({
    registrationAuthority: authority(async input => {
      calls.push(input);
      return Object.freeze({ outcome: "registered" });
    }),
    loginComposition: login(async () => Object.freeze({ outcome: "rejected" })),
  });
  assert.deepEqual(Object.keys(entry).sort(), ["finishInvitedViewerLoginV1", "registerInvitedViewer"]);
  assert.deepEqual(await entry.registerInvitedViewer(registrationInput), { outcome: "registered" });
  assert.deepEqual(Object.keys(calls[0]).sort(), ["credentialEnrollmentEnvelope", "gameKey", "proofEnvelope"]);
  assert.equal(calls[0].proofEnvelope, registrationInput.proofEnvelope);
  assert.equal(calls[0].gameKey, registrationInput.gameKey);
  assert.equal(Object.hasOwn(calls[0], "actorId"), false);
  assert.deepEqual(await entry.registerInvitedViewer({ ...registrationInput, actorId: "client-claimed" }),
    { outcome: "rejected" });
  assert.equal(calls.length, 1);
  assert.deepEqual(await entry.registerInvitedViewer({
    proofEnvelope: registrationInput.proofEnvelope,
    gameKey: registrationInput.gameKey,
  }), { outcome: "registered" });
});

test("copies the exact trusted login ceremony and exposes only the session result", async () => {
  let received;
  const entry = createTrustedInvitedEntryComposition({
    registrationAuthority: authority(async () => Object.freeze({ outcome: "already_registered" })),
    loginComposition: login(async value => {
      received = value;
      return Object.freeze({ outcome: "committed", sessionId: "session_000000000001" });
    }),
  });
  const result = await entry.finishInvitedViewerLoginV1(pendingLogin);
  assert.deepEqual(result, { outcome: "committed", sessionId: "session_000000000001" });
  assert.notEqual(received.assertionBytes, pendingLogin.assertionBytes);
  assert.deepEqual(received.assertionBytes, pendingLogin.assertionBytes);
  assert.equal(Object.hasOwn(received, "actorId"), false);
  assert.deepEqual(await entry.finishInvitedViewerLoginV1({ ...pendingLogin, issuer: "client" }),
    { outcome: "rejected" });
  assert.deepEqual(await entry.finishInvitedViewerLoginV1({ ...pendingLogin, assertionBytes: new Uint8Array() }),
    { outcome: "rejected" });
});

test("fails closed on unavailable callbacks, exceptions, or malformed authority results", async () => {
  const entry = createTrustedInvitedEntryComposition({
    registrationAuthority: authority(async () => { throw new Error("private verifier unavailable"); }),
    loginComposition: login(async () => ({ outcome: "committed", sessionId: "bad", leaked: "proof" })),
  });
  assert.deepEqual(await entry.registerInvitedViewer(registrationInput), { outcome: "unavailable" });
  assert.deepEqual(await entry.finishInvitedViewerLoginV1(pendingLogin), { outcome: "unavailable" });
  const unavailable = createTrustedInvitedEntryComposition({
    registrationAuthority: authority(async () => Object.freeze({ outcome: "unavailable" })),
    loginComposition: login(async () => Object.freeze({ outcome: "already_committed" })),
  });
  assert.deepEqual(await unavailable.registerInvitedViewer(registrationInput), { outcome: "unavailable" });
  assert.deepEqual(await unavailable.finishInvitedViewerLoginV1(pendingLogin), { outcome: "already_committed" });
});
