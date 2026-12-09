import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync, sign, verify, webcrypto } from "node:crypto";
import { createInvitedCredentialEnrollmentCandidate } from "./invited-credential-enrollment.mjs";
import { issueInvitedGameKeyChallenge } from "./invited-game-key-challenge.mjs";

if (!globalThis.crypto) Object.defineProperty(globalThis, "crypto", { value: webcrypto });

const NOW = 1_900_000_000_000;
const ISSUER = "trusted-issuer-v1";
const CONTEXT = "game-registration-v1";
const INVITE = "a".repeat(64);
const ACTOR = "actor_000000000001";
const PERSON = "person_000000000001";
const DEVICE = "device_000000000001";
const CEREMONY = "ceremony_000000000001";
const CREDENTIAL = "credential_id_000000001";
const COSE = Uint8Array.of(0xa1, 0x01, 0x02);
const WEB_CHALLENGE = Uint8Array.of(5, 4, 3, 2, 1);

async function harness(overrides = {}) {
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = pair.publicKey.export({ format: "jwk" });
  const issued = await issueInvitedGameKeyChallenge({
    version: "INVITED-GAME-KEY-CHALLENGE-V1",
    purpose: "registration",
    publicJwk: jwk,
  });
  assert.equal(issued.outcome, "issued");

  let commits = 0;
  let commitInput = null;
  const { commitAtomicEnrollment: commitOverride, ...restOverrides } = overrides;
  const options = {
    expectedIssuer: ISSUER,
    expectedContext: CONTEXT,
    expectedOrigin: "https://vote.example",
    expectedRpId: "vote.example",
    now: () => NOW,
    verifyInviteProof: async (_proof, expected) => {
      assert.equal(expected.expectedIssuer, ISSUER);
      assert.equal(expected.expectedContext, CONTEXT);
      return { verified: true, context: CONTEXT, inviteDigestSha256: INVITE,
        issuer: ISSUER, actorId: ACTOR, verifiedAtMs: NOW - 10 };
    },
    resolveAuthorizedRegistration: async expected => ({
      status: "authorized", inviteDigestSha256: expected.inviteDigestSha256,
      issuer: expected.issuer, actorId: expected.actorId, personId: PERSON, deviceId: DEVICE,
      devicePublicKeyJwk: jwk, sessionEpoch: 2, actorEpoch: 3, deviceKeyEpoch: 4,
      actorRevokedAtMs: null, deviceRevokedAtMs: null,
    }),
    readPendingCeremony: async () => ({
      status: "pending", expiresAtMs: NOW + 1000, consumedAtMs: null,
      webauthnChallengeBytes: WEB_CHALLENGE, deviceKeyChallengeBytes: issued.challengeBytes,
    }),
    verifyWebAuthnRegistration: async (_credential, expected) => ({
      verified: true, issuer: expected.expectedIssuer, actorId: expected.expectedActorId,
      origin: expected.expectedOrigin, rpId: expected.expectedRpId, userVerified: true,
      credentialId: CREDENTIAL, publicKeyCose: COSE, counter: 0,
      challengeBytes: expected.expectedChallengeBytes,
    }),
    verifyVotingKeyProof: async (proof, expected) => ({
      verified: verify("sha256", Buffer.from(expected.expectedChallengeBytes),
        pair.publicKey, proof.signature),
      issuer: expected.expectedIssuer, actorId: expected.expectedActorId,
      deviceId: expected.expectedDeviceId, inviteDigestSha256: INVITE,
      challengeBytes: expected.expectedChallengeBytes,
    }),
    commitAtomicEnrollment: async input => {
      commits += 1;
      commitInput = input;
      if (commitOverride) return commitOverride(input);
      return {
        outcome: "committed", inviteDigestSha256: input.invitation.inviteDigestSha256,
        issuer: input.invitation.issuer, actorId: input.invitation.actorId,
        personId: input.registration.personId, deviceId: input.registration.deviceId,
        credentialId: input.credential.credentialId,
        devicePublicKeySha256: input.credential.devicePublicKeySha256,
        sessionEpoch: input.credential.sessionEpoch, actorEpoch: input.credential.actorEpoch,
        deviceKeyEpoch: input.credential.deviceKeyEpoch,
      };
    },
    ...restOverrides,
  };
  const candidate = createInvitedCredentialEnrollmentCandidate(options);
  const proof = {
    signature: sign("sha256", Buffer.from(issued.challengeBytes), pair.privateKey),
  };
  const input = {
    proofEnvelope: Object.freeze({ synthetic: "verified invite fixture" }),
    ceremonyId: CEREMONY,
    credentialEnvelope: Object.freeze({ synthetic: "verified WebAuthn fixture" }),
    votingKeyProofEnvelope: proof,
  };
  return { candidate, input, issued, pair, options, get commits() { return commits; },
    get commitInput() { return commitInput; } };
}

test("successful enrollment binds WebAuthn COSE/counter to the canonical invited device in one commit", async () => {
  const h = await harness();
  assert.deepEqual(await h.candidate.enroll(h.input), { outcome: "enrolled" });
  assert.equal(h.commits, 1);
  assert.equal(h.commitInput.consistency, "single-transaction");
  assert.equal(h.commitInput.registration.deviceId, DEVICE);
  assert.equal(h.commitInput.credential.credentialId, CREDENTIAL);
  assert.deepEqual(h.commitInput.credential.publicKeyCose, COSE);
  assert.equal(h.commitInput.credential.counter, 0);
  assert.equal(h.commitInput.credential.devicePublicKeySha256,
    h.commitInput.registration.devicePublicKeySha256);
  assert.equal(Object.hasOwn(h.commitInput.credential, "publicJwk"), false);
});

test("invalid voting-key proof fails closed before persistence", async () => {
  const h = await harness({
    verifyVotingKeyProof: async (_proof, expected) => ({
      verified: false, issuer: ISSUER, actorId: ACTOR, deviceId: DEVICE,
      inviteDigestSha256: INVITE, challengeBytes: expected.expectedChallengeBytes,
    }),
  });
  assert.deepEqual(await h.candidate.enroll(h.input), { outcome: "rejected" });
  assert.equal(h.commits, 0);
});

test("WebAuthn origin, RP, UV, and exact ceremony challenge are required", async () => {
  const h = await harness({
    verifyWebAuthnRegistration: async (_credential, expected) => ({
      verified: true, issuer: ISSUER, actorId: ACTOR, origin: "https://attacker.example",
      rpId: expected.expectedRpId, userVerified: false, credentialId: CREDENTIAL,
      publicKeyCose: COSE, counter: 0, challengeBytes: Uint8Array.of(9),
    }),
  });
  assert.deepEqual(await h.candidate.enroll(h.input), { outcome: "rejected" });
  assert.equal(h.commits, 0);
});

test("expired or consumed ceremony state cannot commit", async () => {
  for (const state of [
    { status: "pending", expiresAtMs: NOW, consumedAtMs: null,
      webauthnChallengeBytes: WEB_CHALLENGE, deviceKeyChallengeBytes: Uint8Array.of(1) },
    { status: "pending", expiresAtMs: NOW + 1000, consumedAtMs: NOW - 1,
      webauthnChallengeBytes: WEB_CHALLENGE, deviceKeyChallengeBytes: Uint8Array.of(1) },
  ]) {
    const h = await harness({ readPendingCeremony: async () => state });
    assert.deepEqual(await h.candidate.enroll(h.input), { outcome: "rejected" });
    assert.equal(h.commits, 0);
  }
});

test("a commit receipt for a different credential or epoch is not reported as enrolled", async () => {
  const h = await harness({
    commitAtomicEnrollment: async input => ({
      outcome: "committed", inviteDigestSha256: input.invitation.inviteDigestSha256,
      issuer: input.invitation.issuer, actorId: input.invitation.actorId,
      personId: input.registration.personId, deviceId: input.registration.deviceId,
      credentialId: "different_credential_0001",
      devicePublicKeySha256: input.credential.devicePublicKeySha256,
      sessionEpoch: input.credential.sessionEpoch + 1, actorEpoch: input.credential.actorEpoch,
      deviceKeyEpoch: input.credential.deviceKeyEpoch,
    }),
  });
  assert.deepEqual(await h.candidate.enroll(h.input), { outcome: "unavailable" });
  assert.equal(h.commits, 1);
});

test("malformed or client-only authorization data never reaches the transaction port", async () => {
  const h = await harness();
  assert.deepEqual(await h.candidate.enroll({ ...h.input, verified: true, actorId: ACTOR, deviceId: DEVICE }),
    { outcome: "rejected" });
  assert.equal(h.commits, 0);
  assert.deepEqual(await h.candidate.enroll({ ...h.input, proofEnvelope: null }),
    { outcome: "rejected" });
  assert.equal(h.commits, 0);
});

test("device-key proof cannot bind a different canonical device JWK", async () => {
  const other = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const otherJwk = other.publicKey.export({ format: "jwk" });
  const h = await harness({
    resolveAuthorizedRegistration: async expected => ({
      status: "authorized", inviteDigestSha256: expected.inviteDigestSha256,
      issuer: expected.issuer, actorId: expected.actorId, personId: PERSON, deviceId: DEVICE,
      devicePublicKeyJwk: otherJwk, sessionEpoch: 2, actorEpoch: 3, deviceKeyEpoch: 4,
      actorRevokedAtMs: null, deviceRevokedAtMs: null,
    }),
  });
  assert.deepEqual(await h.candidate.enroll(h.input), { outcome: "rejected" });
  assert.equal(h.commits, 0);
});
