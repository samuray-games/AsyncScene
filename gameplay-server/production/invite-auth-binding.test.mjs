import assert from "node:assert/strict";
import test from "node:test";
import { createInviteAuthBinding } from "./invite-auth-binding.mjs";

const NOW = 1_800_000_000_000;
const ISSUER = "trusted-auth-service-v1";
const AUDIENCE = "gameplay-session-authority-v1";
const CEREMONY_ID = "pending_ceremony_0001";
const CEREMONY_DIGEST = "a".repeat(64);
const DEVICE_KEY_HASH = "b".repeat(64);
const SESSION_ID = "opaque_session_id_0001";
const ASSERTION = new TextEncoder().encode("synthetic passkey assertion bytes");

function pending(overrides = {}) {
  return {
    ceremonyId: CEREMONY_ID,
    ceremonyDigest: CEREMONY_DIGEST,
    devicePublicKeySha256: DEVICE_KEY_HASH,
    assertionBytes: ASSERTION,
    ...overrides,
  };
}

function proof(overrides = {}) {
  return {
    version: "LOGIN-PROOF-V1",
    issuer: ISSUER,
    audience: AUDIENCE,
    proofId: "opaque_proof_id_0001",
    actorId: "server_actor_0001",
    devicePublicKeySha256: DEVICE_KEY_HASH,
    issuedAtMs: NOW - 100,
    expiresAtMs: NOW + 900,
    ceremonyId: CEREMONY_ID,
    ceremonyDigest: CEREMONY_DIGEST,
    ...overrides,
  };
}

function receipt(outcome, loginProof, overrides = {}) {
  return {
    outcome,
    proofId: loginProof.proofId,
    actorId: loginProof.actorId,
    ceremonyId: loginProof.ceremonyId,
    ceremonyDigest: loginProof.ceremonyDigest,
    devicePublicKeySha256: loginProof.devicePublicKeySha256,
    ...(outcome === "committed" ? { sessionId: SESSION_ID } : {}),
    ...overrides,
  };
}

function makeAdapter({
  authResult = proof(),
  authCall = null,
  commitResult = null,
  commitCall = null,
  config = {},
} = {}) {
  let authCalls = 0;
  let commitCalls = 0;
  const authBinding = {
    async finishInvitedLoginV1(input) {
      authCalls++;
      if (authCall) return authCall(input);
      return authResult;
    },
  };
  const gameplayAuthority = {
    async commitVerifiedInviteLoginV1(input) {
      commitCalls++;
      if (commitCall) return commitCall(input);
      return commitResult ?? receipt("committed", input);
    },
  };
  const finish = createInviteAuthBinding({
    authBinding,
    gameplayAuthority,
    issuer: ISSUER,
    audience: AUDIENCE,
    maxAssertionBytes: 4096,
    maxProofLifetimeMs: 1500,
    maxClockSkewMs: 200,
    now: () => NOW,
    ...config,
  });
  return {
    finish,
    get authCalls() { return authCalls; },
    get commitCalls() { return commitCalls; },
  };
}

test("hands only a bounded pending ceremony to one private method and commits normalized evidence", async () => {
  let authInput;
  let commitInput;
  const adapter = makeAdapter({
    authCall: async input => { authInput = input; return proof(); },
    commitCall: async input => { commitInput = input; return receipt("committed", input); },
  });
  const source = pending();
  const result = await adapter.finish(source);

  assert.deepEqual(result, { outcome: "committed", sessionId: SESSION_ID });
  assert.equal(adapter.authCalls, 1);
  assert.equal(adapter.commitCalls, 1);
  assert.deepEqual(Reflect.ownKeys(authInput), [
    "version", "ceremonyId", "assertionBytes",
  ]);
  assert.equal(authInput.version, "LOGIN-PROOF-V1");
  assert.equal(authInput.ceremonyId, source.ceremonyId);
  assert.equal(Object.hasOwn(authInput, "ceremonyDigest"), false);
  assert.equal(Object.hasOwn(authInput, "devicePublicKeySha256"), false);
  assert.notEqual(authInput.assertionBytes, source.assertionBytes);
  assert.deepEqual(authInput.assertionBytes, ASSERTION);
  assert.equal(Object.hasOwn(authInput, "actorId"), false);
  assert.deepEqual(Reflect.ownKeys(commitInput), [
    "version", "issuer", "audience", "proofId", "actorId", "devicePublicKeySha256",
    "issuedAtMs", "expiresAtMs", "ceremonyId", "ceremonyDigest",
  ]);
  assert.equal(Object.hasOwn(commitInput, "assertionBytes"), false);
  assert.equal(Object.hasOwn(result, "actorId"), false);
  assert.equal(Object.hasOwn(result, "proofId"), false);
  assert.deepEqual(Reflect.ownKeys(result), ["outcome", "sessionId"]);
  assert.equal(result.sessionId, SESSION_ID);
});

test("rejects malformed, oversized and caller-extended pending context before service calls", async () => {
  const adapter = makeAdapter();
  assert.deepEqual(await adapter.finish(pending({ actorId: "caller-controlled" })), { outcome: "rejected" });
  assert.deepEqual(await adapter.finish(pending({ ceremonyDigest: "not-a-digest" })), { outcome: "rejected" });
  assert.deepEqual(await adapter.finish(pending({ assertionBytes: new Uint8Array(4097) })), { outcome: "rejected" });
  assert.deepEqual(await adapter.finish(pending({ assertionBytes: new Uint8Array(0) })), { outcome: "rejected" });
  assert.equal(adapter.authCalls, 0);
  assert.equal(adapter.commitCalls, 0);
});

test("requires both trusted ports and explicit timing, size, issuer and audience configuration", () => {
  assert.throws(() => createInviteAuthBinding({}), /private finishInvitedLoginV1 binding/);
  const authBinding = { finishInvitedLoginV1() {} };
  const gameplayAuthority = { commitVerifiedInviteLoginV1() {} };
  const common = { authBinding, gameplayAuthority, issuer: ISSUER, audience: AUDIENCE, now: () => NOW };
  assert.throws(() => createInviteAuthBinding(common), /bounds are required/);
  assert.throws(() => createInviteAuthBinding({
    ...common, issuer: undefined, audience: undefined,
    maxAssertionBytes: 4096, maxProofLifetimeMs: 1500, maxClockSkewMs: 200,
  }), /issuer and audience are required/);
  assert.throws(() => createInviteAuthBinding({
    ...common, audience: "https://public.example", maxAssertionBytes: 4096,
    maxProofLifetimeMs: 1500, maxClockSkewMs: 200,
  }), /issuer and audience are required/);
  assert.throws(() => createInviteAuthBinding({
    ...common, maxAssertionBytes: 4096, maxProofLifetimeMs: 1500, maxClockSkewMs: 200,
    now: undefined,
  }), /injected clock is required/);
});

test("rejects wrong version, issuer, audience, ceremony, device digest and expired proofs", async () => {
  const cases = [
    proof({ version: "LOGIN-PROOF-V2" }),
    proof({ issuer: "other-auth-service-v1" }),
    proof({ audience: "other-session-authority-v1" }),
    proof({ ceremonyId: "pending_ceremony_other" }),
    proof({ ceremonyDigest: "c".repeat(64) }),
    proof({ devicePublicKeySha256: "d".repeat(64) }),
    proof({ expiresAtMs: NOW - 1 }),
    proof({ expiresAtMs: NOW + 5000 }),
  ];
  for (const response of cases) {
    const adapter = makeAdapter({ authResult: response });
    assert.deepEqual(await adapter.finish(pending()), { outcome: "rejected" });
    assert.equal(adapter.authCalls, 1);
    assert.equal(adapter.commitCalls, 0);
  }
});

test("rejects proof records with extra fields instead of forwarding unnormalized evidence", async () => {
  const adapter = makeAdapter({ authResult: proof({ sessionId: "must-not-escape" }) });
  assert.deepEqual(await adapter.finish(pending()), { outcome: "rejected" });
  assert.equal(adapter.commitCalls, 0);
});

test("withholds success until exact trusted commit receipt and handles idempotent replay without a session", async () => {
  const pendingContext = pending();
  const adapter = makeAdapter({
    commitCall: async input => receipt("replayed", input),
  });
  const replayResult = await adapter.finish(pendingContext);
  assert.deepEqual(replayResult, { outcome: "already_committed" });
  assert.equal(Object.hasOwn(replayResult, "sessionId"), false);
  assert.equal(adapter.commitCalls, 1);

  const ambiguous = makeAdapter({ commitCall: async input => ({ ...receipt("committed", input), sessionId: "private" }) });
  assert.deepEqual(await ambiguous.finish(pendingContext), { outcome: "unavailable" });

  const mismatch = makeAdapter({ commitCall: async input => receipt("committed", input, { proofId: "other_proof_id_0001" }) });
  assert.deepEqual(await mismatch.finish(pendingContext), { outcome: "unavailable" });

  const missingSessionId = makeAdapter({
    commitCall: async input => {
      const { sessionId, ...withoutSessionId } = receipt("committed", input);
      return withoutSessionId;
    },
  });
  const missingResult = await missingSessionId.finish(pendingContext);
  assert.deepEqual(missingResult, { outcome: "unavailable" });
  assert.equal(Object.hasOwn(missingResult, "sessionId"), false);

  const replayWithSessionId = makeAdapter({
    commitCall: async input => ({ ...receipt("replayed", input), sessionId: SESSION_ID }),
  });
  assert.deepEqual(await replayWithSessionId.finish(pendingContext), { outcome: "unavailable" });

  const failure = makeAdapter({ commitCall: async () => { throw new Error("synthetic ambiguous commit"); } });
  assert.deepEqual(await failure.finish(pendingContext), { outcome: "unavailable" });
});

test("snapshots exact receipt data once before validating a changing Proxy", async () => {
  const changingReceipt = makeAdapter({
    commitCall: async input => {
      const target = receipt("committed", input);
      let sessionIdReads = 0;
      return new Proxy(target, {
        get(object, key, receiver) {
          if (key === "sessionId") {
            sessionIdReads++;
            return sessionIdReads === 1 ? SESSION_ID : "invalid-on-reread";
          }
          return Reflect.get(object, key, receiver);
        },
      });
    },
  });
  assert.deepEqual(await changingReceipt.finish(pending()), {
    outcome: "committed",
    sessionId: SESSION_ID,
  });
});

test("requires a bounded opaque session id for first-commit success", async () => {
  const invalidIds = ["short", "contains spaces", "x".repeat(129), 42, null];
  for (const sessionId of invalidIds) {
    const adapter = makeAdapter({
      commitCall: async input => receipt("committed", input, { sessionId }),
    });
    const result = await adapter.finish(pending());
    assert.deepEqual(result, { outcome: "unavailable" });
    assert.equal(Object.hasOwn(result, "sessionId"), false);
  }

  const extraFields = makeAdapter({
    commitCall: async input => ({ ...receipt("committed", input), secondSessionId: SESSION_ID }),
  });
  assert.deepEqual(await extraFields.finish(pending()), { outcome: "unavailable" });
});

test("keeps same-ceremony proof identity stable across retry and never creates a second session", async () => {
  const sessions = new Set();
  const adapter = makeAdapter({
    authResult: proof(),
    commitCall: async input => {
      if (sessions.has(input.proofId)) return receipt("replayed", input);
      sessions.add(input.proofId);
      return receipt("committed", input);
    },
  });
  assert.deepEqual(await adapter.finish(pending()), { outcome: "committed", sessionId: SESSION_ID });
  assert.deepEqual(await adapter.finish(pending()), { outcome: "already_committed" });
  assert.equal(adapter.authCalls, 2);
  assert.equal(adapter.commitCalls, 2);
  assert.equal(sessions.size, 1);
});

test("fails closed when the private issuer rejects or is unavailable", async () => {
  const rejected = makeAdapter({ authResult: null });
  assert.deepEqual(await rejected.finish(pending()), { outcome: "rejected" });
  assert.equal(rejected.commitCalls, 0);

  const unavailable = makeAdapter({ authCall: async () => { throw new Error("synthetic binding error"); } });
  assert.deepEqual(await unavailable.finish(pending()), { outcome: "unavailable" });
  assert.equal(unavailable.commitCalls, 0);
});
