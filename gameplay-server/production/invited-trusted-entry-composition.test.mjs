import assert from "node:assert/strict";
import test from "node:test";
import { createTrustedInvitedEntryComposition } from "./invited-trusted-entry-composition.mjs";

const registrationInput = {
  proofEnvelope: { synthetic: "opaque-proof-envelope", bytes: Uint8Array.of(7, 8) },
  gameKey: "trusted-game-key",
  credentialEnrollmentEnvelope: {
    proofEnvelope: { synthetic: "opaque-enrollment-proof" },
    ceremonyId: "ceremony_000000000001",
    credentialEnvelope: { response: { authenticatorData: new Uint8Array([1, 2, 3]) } },
    votingKeyProofEnvelope: { signature: Buffer.from([4, 5, 6]) },
  },
};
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
  const result = entry.registerInvitedViewer(registrationInput);
  assert.deepEqual(Object.keys(calls[0]).sort(), ["credentialEnrollmentEnvelope", "gameKey", "proofEnvelope"]);
  assert.notEqual(calls[0].proofEnvelope, registrationInput.proofEnvelope);
  assert.notEqual(calls[0].credentialEnrollmentEnvelope, registrationInput.credentialEnrollmentEnvelope);
  assert.notEqual(calls[0].credentialEnrollmentEnvelope.credentialEnvelope.response.authenticatorData,
    registrationInput.credentialEnrollmentEnvelope.credentialEnvelope.response.authenticatorData);
  assert.notEqual(calls[0].credentialEnrollmentEnvelope.votingKeyProofEnvelope.signature,
    registrationInput.credentialEnrollmentEnvelope.votingKeyProofEnvelope.signature);
  assert.deepEqual([...calls[0].proofEnvelope.bytes], [7, 8]);
  assert.deepEqual([...calls[0].credentialEnrollmentEnvelope.credentialEnvelope.response.authenticatorData], [1, 2, 3]);
  assert.deepEqual([...calls[0].credentialEnrollmentEnvelope.votingKeyProofEnvelope.signature], [4, 5, 6]);
  registrationInput.proofEnvelope.bytes[0] = 99;
  registrationInput.credentialEnrollmentEnvelope.credentialEnvelope.response.authenticatorData[0] = 99;
  registrationInput.credentialEnrollmentEnvelope.votingKeyProofEnvelope.signature[0] = 99;
  assert.deepEqual([...calls[0].proofEnvelope.bytes], [7, 8]);
  assert.deepEqual([...calls[0].credentialEnrollmentEnvelope.credentialEnvelope.response.authenticatorData], [1, 2, 3]);
  assert.deepEqual([...calls[0].credentialEnrollmentEnvelope.votingKeyProofEnvelope.signature], [4, 5, 6]);
  assert.equal(calls[0].gameKey, "trusted-game-key");
  assert.equal(Object.hasOwn(calls[0], "actorId"), false);
  assert.deepEqual(await result, { outcome: "registered" });
  assert.deepEqual(await entry.registerInvitedViewer({ ...registrationInput, actorId: "client-claimed" }),
    { outcome: "rejected" });
  assert.equal(calls.length, 1);
  assert.deepEqual(await entry.registerInvitedViewer({
    proofEnvelope: registrationInput.proofEnvelope,
    gameKey: registrationInput.gameKey,
  }), { outcome: "registered" });
});

test("accepts supported byte forms at the bound and rejects unsupported or oversized DTO shapes", async () => {
  const calls = [];
  const entry = createTrustedInvitedEntryComposition({
    registrationAuthority: authority(async input => {
      calls.push(input);
      return Object.freeze({ outcome: "registered" });
    }),
    loginComposition: login(async () => Object.freeze({ outcome: "rejected" })),
  });
  const maxBytes = new Uint8Array(65_536);
  const accepted = await entry.registerInvitedViewer({
    proofEnvelope: { bytes: maxBytes.buffer },
    gameKey: Buffer.from([9, 10]),
  });
  assert.deepEqual(accepted, { outcome: "registered" });
  assert.equal(calls[0].proofEnvelope.bytes.byteLength, 65_536);
  assert.deepEqual([...calls[0].gameKey], [9, 10]);
  assert.notEqual(calls[0].proofEnvelope.bytes, maxBytes.buffer);

  const backingBytes = Uint8Array.of(99, 3, 4, 5, 88);
  const byteView = backingBytes.subarray(1, 4);
  const acceptedView = await entry.registerInvitedViewer({
    proofEnvelope: { bytes: byteView }, gameKey: "trusted-game-key",
  });
  assert.deepEqual(acceptedView, { outcome: "registered" });
  assert.deepEqual([...calls[1].proofEnvelope.bytes], [3, 4, 5]);
  assert.notEqual(calls[1].proofEnvelope.bytes.buffer, backingBytes.buffer);
  backingBytes[1] = 42;
  assert.deepEqual([...calls[1].proofEnvelope.bytes], [3, 4, 5]);

  const oversized = await entry.registerInvitedViewer({
    proofEnvelope: { bytes: new Uint8Array(65_537) }, gameKey: "trusted-game-key",
  });
  const unsupportedBytes = await entry.registerInvitedViewer({
    proofEnvelope: { bytes: new Uint16Array([1, 2]) }, gameKey: "trusted-game-key",
  });
  const extraEnrollmentField = await entry.registerInvitedViewer({
    proofEnvelope: {}, gameKey: "trusted-game-key",
    credentialEnrollmentEnvelope: { ...registrationInput.credentialEnrollmentEnvelope, extra: true },
  });
  const tooDeep = {};
  let cursor = tooDeep;
  for (let i = 0; i < 17; i += 1) { cursor.child = {}; cursor = cursor.child; }
  const deep = await entry.registerInvitedViewer({ proofEnvelope: tooDeep, gameKey: "trusted-game-key" });
  const manyFields = {};
  for (let i = 0; i < 1_024; i += 1) manyFields[`field${i}`] = i;
  const tooManyNodes = await entry.registerInvitedViewer({ proofEnvelope: manyFields, gameKey: "trusted-game-key" });
  const accessor = {};
  Object.defineProperty(accessor, "proofEnvelope", { enumerable: true, get() { return {}; } });
  Object.defineProperty(accessor, "gameKey", { enumerable: true, value: "trusted-game-key" });
  const accessorResult = await entry.registerInvitedViewer(accessor);
  assert.deepEqual(oversized, { outcome: "rejected" });
  assert.deepEqual(unsupportedBytes, { outcome: "rejected" });
  assert.deepEqual(extraEnrollmentField, { outcome: "rejected" });
  assert.deepEqual(deep, { outcome: "rejected" });
  assert.deepEqual(tooManyNodes, { outcome: "rejected" });
  assert.deepEqual(accessorResult, { outcome: "rejected" });
  assert.equal(calls.length, 2);
});

test("passes only the bounded first-login ceremony supplied by the trusted registration authority", async () => {
  const suppliedCeremony = {
    ceremonyId: "ceremony_000000000001",
    challenge: "A".repeat(43),
    ceremonyDigest: "c".repeat(64),
    expiresAtMs: 1_900_000_300_000,
  };
  const entry = createTrustedInvitedEntryComposition({
    registrationAuthority: authority(async () =>
      Object.freeze({ outcome: "registered", loginCeremony: suppliedCeremony })),
    loginComposition: login(async () => Object.freeze({ outcome: "rejected" })),
  });

  const result = await entry.registerInvitedViewer(registrationInput);
  assert.deepEqual(result, { outcome: "registered", loginCeremony: {
    ceremonyId: suppliedCeremony.ceremonyId,
    challenge: suppliedCeremony.challenge,
    ceremonyDigest: suppliedCeremony.ceremonyDigest,
    expiresAtMs: suppliedCeremony.expiresAtMs,
  } });
  assert.notEqual(result.loginCeremony, suppliedCeremony);
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.loginCeremony));
  assert.deepEqual(Object.keys(result.loginCeremony).sort(),
    ["ceremonyDigest", "ceremonyId", "challenge", "expiresAtMs"]);
  assert.equal(Object.hasOwn(result.loginCeremony, "credentialId"), false);

  suppliedCeremony.challenge = "B".repeat(43);
  assert.equal(result.loginCeremony.challenge, "A".repeat(43));
});

test("rejects malformed, expanded, or retry ceremony handoff results", async () => {
  const valid = {
    ceremonyId: "ceremony_000000000001",
    challenge: "A".repeat(43),
    ceremonyDigest: "c".repeat(64),
    expiresAtMs: 1_900_000_300_000,
  };
  const malformedResults = [
    { outcome: "registered", loginCeremony: { ...valid, credentialId: "credential_0000000001" } },
    { outcome: "registered", loginCeremony: { ...valid, challenge: "not-canonical" } },
    { outcome: "registered", loginCeremony: { ...valid, ceremonyDigest: "z".repeat(64) } },
    { outcome: "registered", loginCeremony: { ...valid, expiresAtMs: Number.MAX_SAFE_INTEGER + 1 } },
    { outcome: "already_registered", loginCeremony: valid },
  ];
  for (const authorityResult of malformedResults) {
    const entry = createTrustedInvitedEntryComposition({
      registrationAuthority: authority(async () => Object.freeze(authorityResult)),
      loginComposition: login(async () => Object.freeze({ outcome: "rejected" })),
    });
    assert.deepEqual(await entry.registerInvitedViewer(registrationInput), { outcome: "unavailable" });
  }
  const unchangedDefault = createTrustedInvitedEntryComposition({
    registrationAuthority: authority(async () => Object.freeze({ outcome: "registered" })),
    loginComposition: login(async () => Object.freeze({ outcome: "rejected" })),
  });
  assert.deepEqual(await unchangedDefault.registerInvitedViewer(registrationInput), { outcome: "registered" });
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
