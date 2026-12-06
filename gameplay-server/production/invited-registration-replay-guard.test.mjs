import assert from "node:assert/strict";
import test from "node:test";
import { decideInvitedRegistration } from "./invited-registration-replay-guard.mjs";

const NOW = 1_900_000_000_000;
const SNAPSHOT_ID = "trusted_snapshot_0001";
const INVITE_DIGEST = "a".repeat(64);
const ISSUER = "trusted-identity-provider-v1";
const ACTOR_ID = "opaque_actor_00000001";
const DEVICE_ID = "opaque_device_00000001";
const PERSON_ID = "canonical_person_01";

function evidence(overrides = {}) {
  return {
    format: "INVITED-REGISTRATION-SNAPSHOT-V1",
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
    },
    actor: {
      snapshotId: SNAPSHOT_ID,
      issuer: ISSUER,
      actorId: ACTOR_ID,
      personId: PERSON_ID,
      actorEpoch: 4,
      sessionEpoch: 8,
      revokedAtMs: null,
    },
    device: {
      snapshotId: SNAPSHOT_ID,
      deviceId: DEVICE_ID,
      personId: PERSON_ID,
      deviceKeyEpoch: 3,
      revokedAtMs: null,
    },
    sessionEvidence: {
      snapshotId: SNAPSHOT_ID,
      personId: PERSON_ID,
      deviceId: DEVICE_ID,
      sessionEpoch: 8,
      actorEpoch: 4,
      deviceKeyEpoch: 3,
      issuedAtMs: NOW - 2_000,
      expiresAtMs: NOW + 20_000,
      revokedAtMs: null,
    },
    ...overrides,
  };
}

function replayEvidence(overrides = {}) {
  const base = evidence();
  return {
    ...base,
    intent: "replay",
    invite: {
      ...base.invite,
      consumedAtMs: NOW - 500,
      consumedIssuer: ISSUER,
      consumedActorId: ACTOR_ID,
      consumedPersonId: PERSON_ID,
    },
    ...overrides,
  };
}

test("unused valid invite produces only a candidate", () => {
  const result = decideInvitedRegistration(evidence());
  assert.deepEqual(result, { outcome: "candidate" });
  assert.deepEqual(Reflect.ownKeys(result), ["outcome"]);
  assert.equal(Object.hasOwn(result, "personId"), false);
  assert.equal(Object.hasOwn(result, "sessionId"), false);
  assert.equal(Object.hasOwn(result, "credential"), false);
});

test("exact unchanged replay reports already_registered without a write or identifier", () => {
  const snapshot = replayEvidence();
  const first = decideInvitedRegistration(snapshot);
  const second = decideInvitedRegistration(snapshot);
  assert.deepEqual(first, { outcome: "already_registered" });
  assert.deepEqual(second, first);
  assert.deepEqual(Reflect.ownKeys(second), ["outcome"]);
  assert.equal(Object.hasOwn(second, "personId"), false);
  assert.equal(Object.hasOwn(second, "sessionId"), false);
});

test("rejects mismatched verified invite, issuer, actor, device, person, or key", () => {
  const base = evidence();
  const cases = [
    evidence({ proof: { ...base.proof, inviteDigestSha256: "c".repeat(64) } }),
    evidence({ proof: { ...base.proof, issuer: "other-provider-v1" } }),
    evidence({ proof: { ...base.proof, actorId: "other_actor_00000001" } }),
    evidence({ proof: { ...base.proof, deviceId: "other_device_00000001" } }),
    evidence({ device: { ...base.device, personId: "other_person_01" } }),
  ];
  for (const snapshot of cases) {
    assert.deepEqual(decideInvitedRegistration(snapshot), { outcome: "rejected" });
  }
});

test("rejects missing, extra, unverified, or cross-transaction evidence", () => {
  const missing = evidence();
  delete missing.device;
  const missingSession = evidence();
  delete missingSession.sessionEvidence;
  const base = evidence();
  const extra = evidence({ proof: { ...base.proof, unexpected: true } });
  const unverified = evidence({ proof: { ...base.proof, verified: false } });
  const crossSnapshot = evidence({
    sessionEvidence: { ...base.sessionEvidence, snapshotId: "other_snapshot_0001" },
  });
  assert.deepEqual(decideInvitedRegistration(missing), { outcome: "rejected" });
  assert.deepEqual(decideInvitedRegistration(missingSession), { outcome: "rejected" });
  assert.deepEqual(decideInvitedRegistration(extra), { outcome: "rejected" });
  assert.deepEqual(decideInvitedRegistration(unverified), { outcome: "rejected" });
  assert.deepEqual(decideInvitedRegistration(crossSnapshot), { outcome: "rejected" });
});

test("rejects revoked invite, actor, or device", () => {
  const base = evidence();
  assert.deepEqual(decideInvitedRegistration(evidence({
    invite: { ...base.invite, revokedAtMs: NOW - 10 },
  })), { outcome: "rejected" });
  assert.deepEqual(decideInvitedRegistration(evidence({
    actor: { ...base.actor, revokedAtMs: NOW - 10 },
  })), { outcome: "rejected" });
  assert.deepEqual(decideInvitedRegistration(evidence({
    device: { ...base.device, revokedAtMs: NOW - 10 },
  })), { outcome: "rejected" });
});

test("rejects revoked or expired persisted session evidence", () => {
  const base = evidence();
  assert.deepEqual(decideInvitedRegistration(evidence({
    sessionEvidence: { ...base.sessionEvidence, revokedAtMs: NOW - 10 },
  })), { outcome: "rejected" });
  assert.deepEqual(decideInvitedRegistration(evidence({
    nowMs: NOW + 30_000,
  })), { outcome: "rejected" });
});

test("rejects actor, session, or device epoch changes", () => {
  const base = evidence();
  assert.deepEqual(decideInvitedRegistration(evidence({
    actor: { ...base.actor, actorEpoch: 5 },
  })), { outcome: "rejected" });
  assert.deepEqual(decideInvitedRegistration(evidence({
    actor: { ...base.actor, sessionEpoch: 9 },
  })), { outcome: "rejected" });
  assert.deepEqual(decideInvitedRegistration(evidence({
    device: { ...base.device, deviceKeyEpoch: 4 },
  })), { outcome: "rejected" });
  assert.deepEqual(decideInvitedRegistration(evidence({
    sessionEvidence: { ...base.sessionEvidence, sessionEpoch: 9 },
  })), { outcome: "rejected" });
});

test("rejects expired unused invites and mismatched first-use/replay intent", () => {
  const base = evidence();
  assert.deepEqual(decideInvitedRegistration(evidence({
    nowMs: NOW + 20_000,
  })), { outcome: "rejected" });
  assert.deepEqual(decideInvitedRegistration(evidence({
    invite: { ...base.invite, consumedAtMs: NOW - 1 },
  })), { outcome: "rejected" });
  assert.deepEqual(decideInvitedRegistration(replayEvidence({
    intent: "first_use",
  })), { outcome: "rejected" });
});

test("rejects accessors and uses one descriptor snapshot for Proxy evidence", () => {
  const withGetter = evidence();
  Object.defineProperty(withGetter.proof, "verified", {
    enumerable: true,
    get() { return true; },
  });
  assert.deepEqual(decideInvitedRegistration(withGetter), { outcome: "rejected" });

  const base = evidence();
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
  }), { outcome: "candidate" });
  assert.equal(propertyReads, 0);
});
