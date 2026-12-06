const FORMAT = "INVITED-REGISTRATION-SNAPSHOT-V1";
const AUTHORITY = "trusted-gameplay-d1";
const CONSISTENCY = "single-transaction";
const OPAQUE_ID = /^[A-Za-z0-9_-]{16,128}$/;
const CONFIG_TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;

const ROOT_FIELDS = Object.freeze([
  "format", "authority", "consistency", "snapshotId", "intent", "nowMs",
  "proof", "invite", "actor", "device", "sessionEvidence",
]);
const PROOF_FIELDS = Object.freeze([
  "snapshotId", "verified", "inviteDigestSha256", "issuer", "actorId",
  "deviceId", "verifiedAtMs",
]);
const INVITE_FIELDS = Object.freeze([
  "snapshotId", "digestSha256", "issuedAtMs", "expiresAtMs", "revokedAtMs",
  "consumedAtMs", "consumedIssuer", "consumedActorId", "consumedPersonId",
]);
const ACTOR_FIELDS = Object.freeze([
  "snapshotId", "issuer", "actorId", "personId", "actorEpoch",
  "sessionEpoch", "revokedAtMs",
]);
const DEVICE_FIELDS = Object.freeze([
  "snapshotId", "deviceId", "personId", "deviceKeyEpoch", "revokedAtMs",
]);
const SESSION_FIELDS = Object.freeze([
  "snapshotId", "personId", "deviceId", "sessionEpoch", "actorEpoch",
  "deviceKeyEpoch", "issuedAtMs", "expiresAtMs", "revokedAtMs",
]);

const CANDIDATE = Object.freeze({ outcome: "candidate" });
const ALREADY_REGISTERED = Object.freeze({ outcome: "already_registered" });
const REJECTED = Object.freeze({ outcome: "rejected" });

function snapshotExactDataFields(value, fields) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return null;

  const keys = Reflect.ownKeys(value);
  if (keys.length !== fields.length
      || keys.some(key => typeof key !== "string" || !fields.includes(key))) {
    return null;
  }

  const snapshot = Object.create(null);
  for (const field of fields) {
    const descriptor = Object.getOwnPropertyDescriptor(value, field);
    if (descriptor === undefined
        || !Object.hasOwn(descriptor, "value")
        || descriptor.get !== undefined
        || descriptor.set !== undefined) {
      return null;
    }
    Object.defineProperty(snapshot, field, {
      value: descriptor.value,
      enumerable: true,
    });
  }
  return Object.freeze(snapshot);
}

function isTimestamp(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function isNullableTimestamp(value) {
  return value === null || isTimestamp(value);
}

function isOpaqueId(value) {
  return typeof value === "string" && OPAQUE_ID.test(value);
}

function isConfigToken(value) {
  return typeof value === "string" && CONFIG_TOKEN.test(value);
}

function isDigest(value) {
  return typeof value === "string" && SHA256_HEX.test(value);
}

function isPersonId(value) {
  return typeof value === "string"
    && value.length >= 1
    && value.length <= 64
    && value.trim() === value;
}

function hasNoConsumedInviteEvidence(invite) {
  return invite.consumedAtMs === null
    && invite.consumedIssuer === null
    && invite.consumedActorId === null
    && invite.consumedPersonId === null;
}

/**
 * Pure fail-closed decision guard. Only a trusted internal gameplay authority
 * may supply this exact snapshot, assembled from one consistent transaction.
 * The authority/consistency markers are evidence labels, not authentication:
 * never accept this object from a browser or other untrusted caller.
 *
 * Required inputs are verified invite proof, current invite/actor/device state,
 * and a persisted gameplay_identity_sessions row plus its actor/device bindings
 * from the same snapshot. The session row supplies the enrollment epoch baseline;
 * no derived device-key digest or additional store is assumed. For first_use,
 * the invite must be unconsumed and unexpired; the result is only a candidate
 * for a separate atomic registration writer. For replay, consumption evidence
 * must match the exact issuer, actor, and person, while the current actor/device epochs must still match that persisted session.
 *
 * The authority must recheck the candidate in its own atomic write transaction.
 * This function does not encode/hash, read/write, create identities or grant
 * access. Its result contains only an outcome, never an identity or credential.
 */
export function decideInvitedRegistration(snapshot) {
  try {
    const input = snapshotExactDataFields(snapshot, ROOT_FIELDS);
    if (input === null
        || input.format !== FORMAT
        || input.authority !== AUTHORITY
        || input.consistency !== CONSISTENCY
        || !isOpaqueId(input.snapshotId)
        || !isTimestamp(input.nowMs)
        || (input.intent !== "first_use" && input.intent !== "replay")) {
      return REJECTED;
    }

    const proof = snapshotExactDataFields(input.proof, PROOF_FIELDS);
    const invite = snapshotExactDataFields(input.invite, INVITE_FIELDS);
    const actor = snapshotExactDataFields(input.actor, ACTOR_FIELDS);
    const device = snapshotExactDataFields(input.device, DEVICE_FIELDS);
    const sessionEvidence = snapshotExactDataFields(input.sessionEvidence, SESSION_FIELDS);
    if (proof === null || invite === null || actor === null
        || device === null || sessionEvidence === null) {
      return REJECTED;
    }

    const snapshotId = input.snapshotId;
    if ([proof, invite, actor, device, sessionEvidence]
      .some(item => item.snapshotId !== snapshotId)) {
      return REJECTED;
    }

    if (proof.verified !== true
        || !isDigest(proof.inviteDigestSha256)
        || !isDigest(invite.digestSha256)
        || proof.inviteDigestSha256 !== invite.digestSha256
        || !isConfigToken(proof.issuer)
        || proof.issuer !== actor.issuer
        || !isOpaqueId(proof.actorId)
        || proof.actorId !== actor.actorId
        || !isOpaqueId(proof.deviceId)
        || proof.deviceId !== device.deviceId
        || proof.deviceId !== sessionEvidence.deviceId
        || !isPersonId(actor.personId)
        || actor.personId !== device.personId
        || actor.personId !== sessionEvidence.personId) {
      return REJECTED;
    }

    if (!isTimestamp(invite.issuedAtMs)
        || !isTimestamp(invite.expiresAtMs)
        || invite.expiresAtMs <= invite.issuedAtMs
        || !isNullableTimestamp(invite.revokedAtMs)
        || !isNullableTimestamp(invite.consumedAtMs)
        || !isTimestamp(proof.verifiedAtMs)
        || proof.verifiedAtMs > input.nowMs
        || proof.verifiedAtMs < sessionEvidence.issuedAtMs
        || proof.verifiedAtMs >= sessionEvidence.expiresAtMs
        || !isNullableTimestamp(actor.revokedAtMs)
        || actor.revokedAtMs !== null
        || !isTimestamp(sessionEvidence.issuedAtMs)
        || !isTimestamp(sessionEvidence.expiresAtMs)
        || sessionEvidence.expiresAtMs <= sessionEvidence.issuedAtMs
        || !isNullableTimestamp(sessionEvidence.revokedAtMs)
        || sessionEvidence.revokedAtMs !== null
        || input.nowMs < sessionEvidence.issuedAtMs
        || input.nowMs >= sessionEvidence.expiresAtMs
        || !isNullableTimestamp(device.revokedAtMs)
        || device.revokedAtMs !== null
        || invite.revokedAtMs !== null
        || !isTimestamp(actor.actorEpoch)
        || !isTimestamp(actor.sessionEpoch)
        || !isTimestamp(device.deviceKeyEpoch)
        || !isTimestamp(sessionEvidence.actorEpoch)
        || !isTimestamp(sessionEvidence.sessionEpoch)
        || !isTimestamp(sessionEvidence.deviceKeyEpoch)
        || actor.actorEpoch !== sessionEvidence.actorEpoch
        || actor.sessionEpoch !== sessionEvidence.sessionEpoch
        || device.deviceKeyEpoch !== sessionEvidence.deviceKeyEpoch) {
      return REJECTED;
    }

    if (input.intent === "first_use") {
      if (!hasNoConsumedInviteEvidence(invite)
          || input.nowMs < invite.issuedAtMs
          || input.nowMs >= invite.expiresAtMs
          || proof.verifiedAtMs < invite.issuedAtMs
          || proof.verifiedAtMs >= invite.expiresAtMs) {
        return REJECTED;
      }
      return CANDIDATE;
    }

    if (invite.consumedAtMs === null
        || invite.consumedAtMs < invite.issuedAtMs
        || invite.consumedAtMs >= invite.expiresAtMs
        || invite.consumedIssuer !== proof.issuer
        || invite.consumedActorId !== proof.actorId
        || invite.consumedPersonId !== actor.personId) {
      return REJECTED;
    }
    return ALREADY_REGISTERED;
  } catch {
    return REJECTED;
  }
}
