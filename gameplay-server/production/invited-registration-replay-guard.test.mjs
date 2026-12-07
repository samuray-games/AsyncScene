import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { decideInvitedRegistration } from "./invited-registration-replay-guard.mjs";

const NOW = 1_900_000_000_000;
const SNAPSHOT_ID = "trusted_snapshot_0001";
const INVITE_DIGEST = "a".repeat(64);
const PUBLIC_KEY_DIGEST = "b".repeat(64);
const ISSUER = "trusted-identity-provider-v1";
const ACTOR_ID = "opaque_actor_00000001";
const DEVICE_ID = "opaque_device_00000001";
const PERSON_ID = "canonical_person_01";

function evidence(overrides = {}) {
  return {
    format: "INVITED-REGISTRATION-SNAPSHOT-V2",
    authority: "trusted-gameplay-d1",
    consistency: "single-transaction",
    snapshotId: SNAPSHOT_ID,
    intent: "first_use",
    nowMs: NOW,
    proof: {
      snapshotId: SNAPSHOT_ID,
      verified: true,
      inviteDigestSha256: INVITE_DIGEST,
      issuer: ISSUER,
      actorId: ACTOR_ID,
      deviceId: DEVICE_ID,
      publicKeySha256: PUBLIC_KEY_DIGEST,
      verifiedAtMs: NOW - 100,
    },
    invite: {
      snapshotId: SNAPSHOT_ID,
      digestSha256: INVITE_DIGEST,
      issuedAtMs: NOW - 1_000,
      expiresAtMs: NOW + 10_000,
      revokedAtMs: null,
      consumedAtMs: null,
      consumedIssuer: null,
      consumedActorId: null,
      consumedPersonId: null,
      consumedDeviceId: null,
      consumedPublicKeySha256: null,
      consumedSessionEpoch: null,
      consumedActorEpoch: null,
      consumedDeviceKeyEpoch: null,
    },
    actor: null,
    device: null,
    ...overrides,
  };
}

function replayEvidence(overrides = {}) {
  const base = evidence();
  const personId = PERSON_ID;
  return {
    ...base,
    intent: "replay",
    invite: {
      ...base.invite,
      consumedAtMs: NOW - 500,
      consumedIssuer: ISSUER,
      consumedActorId: ACTOR_ID,
      consumedPersonId: personId,
      consumedDeviceId: DEVICE_ID,
      consumedPublicKeySha256: PUBLIC_KEY_DIGEST,
      consumedSessionEpoch: 8,
      consumedActorEpoch: 4,
      consumedDeviceKeyEpoch: 3,
    },
    actor: {
      snapshotId: SNAPSHOT_ID,
      issuer: ISSUER,
      actorId: ACTOR_ID,
      personId,
      actorEpoch: 4,
      sessionEpoch: 8,
      revokedAtMs: null,
    },
    device: {
      snapshotId: SNAPSHOT_ID,
      deviceId: DEVICE_ID,
      personId,
      publicKeySha256: PUBLIC_KEY_DIGEST,
      deviceKeyEpoch: 3,
      revokedAtMs: null,
    },
    ...overrides,
  };
}

test("first-use candidate accepts a verified new player without device or session rows", () => {
  const input = evidence();
  assert.deepEqual(input.actor, null);
  assert.deepEqual(input.device, null);
  const result = decideInvitedRegistration(input);
  assert.deepEqual(result, { outcome: "candidate" });
  assert.deepEqual(Reflect.ownKeys(result), ["outcome"]);
  assert.equal(Object.hasOwn(result, "personId"), false);
  assert.equal(Object.hasOwn(result, "sessionId"), false);
  assert.equal(Object.hasOwn(result, "credential"), false);
});

test("exact unchanged replay reports already_registered without identifiers", () => {
  const snapshot = replayEvidence();
  const first = decideInvitedRegistration(snapshot);
  const second = decideInvitedRegistration(snapshot);
  assert.deepEqual(first, { outcome: "already_registered" });
  assert.deepEqual(second, first);
  assert.deepEqual(Reflect.ownKeys(second), ["outcome"]);
  assert.equal(Object.hasOwn(second, "personId"), false);
  assert.equal(Object.hasOwn(second, "sessionId"), false);
});

test("rejects invite, issuer, actor, device, person, key, and epoch mismatches", () => {
  const base = replayEvidence();
  const cases = [
    replayEvidence({ proof: { ...base.proof, inviteDigestSha256: "c".repeat(64) } }),
    replayEvidence({ proof: { ...base.proof, issuer: "other-provider-v1" } }),
    replayEvidence({ proof: { ...base.proof, actorId: "other_actor_00000001" } }),
    replayEvidence({ proof: { ...base.proof, deviceId: "other_device_00000001" } }),
    replayEvidence({ proof: { ...base.proof, publicKeySha256: "c".repeat(64) } }),
    replayEvidence({ actor: { ...base.actor, personId: "other_person_01" } }),
    replayEvidence({ device: { ...base.device, personId: "other_person_01" } }),
    replayEvidence({ invite: { ...base.invite, consumedActorEpoch: 5 } }),
    replayEvidence({ invite: { ...base.invite, consumedSessionEpoch: 9 } }),
    replayEvidence({ invite: { ...base.invite, consumedDeviceKeyEpoch: 4 } }),
    replayEvidence({ actor: { ...base.actor, actorEpoch: 5 } }),
    replayEvidence({ actor: { ...base.actor, sessionEpoch: 9 } }),
    replayEvidence({ device: { ...base.device, deviceKeyEpoch: 4 } }),
    replayEvidence({ invite: { ...base.invite, consumedAtMs: NOW + 1 } }),
  ];
  for (const snapshot of cases) {
    assert.deepEqual(decideInvitedRegistration(snapshot), { outcome: "rejected" });
  }
});

test("rejects missing, extra, unverified, and cross-snapshot evidence", () => {
  const base = replayEvidence();
  const missingProof = replayEvidence({ proof: null });
  const missingConsumed = replayEvidence({
    invite: { ...base.invite, consumedDeviceId: null },
  });
  const missingActor = replayEvidence({ actor: null });
  const missingDevice = replayEvidence({ device: null });
  const extra = replayEvidence({ proof: { ...base.proof, unexpected: true } });
  const unverified = replayEvidence({ proof: { ...base.proof, verified: false } });
  const crossSnapshot = replayEvidence({
    device: { ...base.device, snapshotId: "other_snapshot_0001" },
  });
  for (const snapshot of [missingProof, missingConsumed, missingActor, missingDevice, extra, unverified, crossSnapshot]) {
    assert.deepEqual(decideInvitedRegistration(snapshot), { outcome: "rejected" });
  }
});

test("rejects invite, actor, device revocation and expired first-use", () => {
  const base = replayEvidence();
  assert.deepEqual(decideInvitedRegistration(replayEvidence({
    invite: { ...base.invite, revokedAtMs: NOW - 10 },
  })), { outcome: "rejected" });
  assert.deepEqual(decideInvitedRegistration(replayEvidence({
    actor: { ...base.actor, revokedAtMs: NOW - 10 },
  })), { outcome: "rejected" });
  assert.deepEqual(decideInvitedRegistration(replayEvidence({
    device: { ...base.device, revokedAtMs: NOW - 10 },
  })), { outcome: "rejected" });
  assert.deepEqual(decideInvitedRegistration(evidence({
    nowMs: NOW + 20_000,
  })), { outcome: "rejected" });
});

test("rejects partial or contradictory consumption evidence", () => {
  const base = evidence();
  assert.deepEqual(decideInvitedRegistration(evidence({
    invite: { ...base.invite, consumedAtMs: NOW - 1 },
  })), { outcome: "rejected" });
  assert.deepEqual(decideInvitedRegistration(evidence({
    invite: { ...base.invite, consumedPublicKeySha256: PUBLIC_KEY_DIGEST },
  })), { outcome: "rejected" });
  assert.deepEqual(decideInvitedRegistration(replayEvidence({
    invite: { ...replayEvidence().invite, revokedAtMs: NOW - 1 },
  })), { outcome: "rejected" });
});

test("rejects expired or future invite proof and disallows first-use for a consumed invite", () => {
  const base = evidence();
  assert.deepEqual(decideInvitedRegistration(evidence({ nowMs: NOW + 20_000 })), { outcome: "rejected" });
  assert.deepEqual(decideInvitedRegistration(evidence({
    proof: { ...base.proof, verifiedAtMs: NOW + 1 },
  })), { outcome: "rejected" });
  assert.deepEqual(decideInvitedRegistration(replayEvidence({
    intent: "first_use",
  })), { outcome: "rejected" });
});

test("rejects accessor evidence and snapshots Proxy properties once", () => {
  const withGetter = replayEvidence();
  Object.defineProperty(withGetter.proof, "verified", {
    enumerable: true,
    get() { return true; },
  });
  assert.deepEqual(decideInvitedRegistration(withGetter), { outcome: "rejected" });

  const base = replayEvidence();
  let propertyReads = 0;
  const changingProof = new Proxy(base.proof, {
    get(target, key, receiver) {
      if (key === "actorId") {
        propertyReads++;
        return "other_actor_00000001";
      }
      return Reflect.get(target, key, receiver);
    },
  });
  assert.deepEqual(decideInvitedRegistration({
    ...base,
    proof: changingProof,
  }), { outcome: "already_registered" });
  assert.equal(propertyReads, 0);
});

test("unnumbered schema persists one-way identity, device, digest, and epoch evidence", () => {
  const schema = readFileSync(new URL("./invited-identity-enrollment-schema.sql", import.meta.url), "utf8");
  assert.match(schema, /consumed_device_id TEXT/);
  assert.match(schema, /consumed_public_key_sha256 TEXT/);
  assert.match(schema, /consumed_session_epoch INTEGER/);
  assert.match(schema, /consumed_actor_epoch INTEGER/);
  assert.match(schema, /consumed_device_key_epoch INTEGER/);
  assert.match(schema, /gameplay_identity_devices\(device_id, person_id\)/);
  assert.match(schema, /NEW\.consumed_public_key_sha256 IS NOT OLD\.consumed_public_key_sha256/);
  assert.match(schema, /consumed_session_epoch IS NULL[\s\S]*consumed_actor_epoch IS NULL[\s\S]*consumed_device_key_epoch IS NULL/);
  assert.match(schema, /consumed_session_epoch IS NOT NULL[\s\S]*consumed_actor_epoch IS NOT NULL[\s\S]*consumed_device_key_epoch IS NOT NULL/);
  assert.doesNotMatch(schema, /consumed_(?:device_id|public_key_sha256|session_epoch|actor_epoch|device_key_epoch)\s+[^,]*DEFAULT/i);
  assert.match(schema, /consumption_epoch_guard[\s\S]*NEW\.consumed_session_epoch = a\.session_epoch[\s\S]*NEW\.consumed_actor_epoch = a\.actor_epoch[\s\S]*NEW\.consumed_device_key_epoch = d\.device_key_epoch/);
  assert.match(schema, /AND a\.revoked_at_ms IS NULL[\s\S]*AND d\.revoked_at_ms IS NULL/);
});
