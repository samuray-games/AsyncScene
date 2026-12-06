const FORMAT = "INVITED-REGISTRATION-SNAPSHOT-V2";
const AUTHORITY = "trusted-gameplay-d1";
const CONSISTENCY = "single-transaction";
const OPAQUE_ID = /^[A-Za-z0-9_-]{16,128}$/;
const CONFIG_TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;

const ROOT_FIELDS = Object.freeze([
  "format", "authority", "consistency", "snapshotId", "intent", "nowMs",
  "proof", "invite", "actor", "device",
]);
const PROOF_FIELDS = Object.freeze([
  "snapshotId", "verified", "inviteDigestSha256", "issuer", "actorId",
  "deviceId", "publicKeySha256", "verifiedAtMs",
]);
const INVITE_FIELDS = Object.freeze([
  "snapshotId", "digestSha256", "issuedAtMs", "expiresAtMs", "revokedAtMs",
  "consumedAtMs", "consumedIssuer", "consumedActorId", "consumedPersonId",
  "consumedDeviceId", "consumedPublicKeySha256", "consumedSessionEpoch",
  "consumedActorEpoch", "consumedDeviceKeyEpoch",
]);
const ACTOR_FIELDS = Object.freeze([
  "snapshotId", "issuer", "actorId", "personId", "actorEpoch",
  "sessionEpoch", "revokedAtMs",
]);
const DEVICE_FIELDS = Object.freeze([
  "snapshotId", "deviceId", "personId", "publicKeySha256",
  "deviceKeyEpoch", "revokedAtMs",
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
    && value.trim() === value
    && !/[\u0000-\u001f\u007f]/u.test(value);
}

function isUnusedInvite(invite) {
  return invite.consumedAtMs === null
    && invite.consumedIssuer === null
    && invite.consumedActorId === null
    && invite.consumedPersonId === null
    && invite.consumedDeviceId === null
    && invite.consumedPublicKeySha256 === null
    && invite.consumedSessionEpoch === null
    && invite.consumedActorEpoch === null
    && invite.consumedDeviceKeyEpoch === null;
}

function hasCompleteConsumptionEvidence(invite) {
  return isTimestamp(invite.consumedAtMs)
    && invite.consumedIssuer !== null
    && invite.consumedActorId !== null
    && invite.consumedPersonId !== null
    && invite.consumedDeviceId !== null
    && invite.consumedPublicKeySha256 !== null
    && invite.consumedSessionEpoch !== null
    && invite.consumedActorEpoch !== null
    && invite.consumedDeviceKeyEpoch !== null;
}

/**
 * Pure fail-closed decision guard. Only a trusted internal gameplay registrar
 * may supply an exact snapshot from one consistent transaction. The authority
 * and consistency markers are labels, not authentication; never accept this
 * object from a browser or other untrusted caller.
 *
 * First use needs only a verified invite proof and current unused invite. Actor
 * and device rows may both be absent, and no login session is required. The
 * candidate does not create a person, device, session, consume the invite, or
 * grant access. A later authoritative registration transaction creates the
 * records and persists the initial epochs from its canonical actor/device
 * state in the invite consumption evidence.
 *
 * Replay requires the consumed invite's exact issuer, actor, person, device,
 * independently verified public-key digest, and persisted actor/session/device
 * epochs to match the current verified proof and active actor/device state.
 * Device-key digest verification is supplied by the trusted authority; this
 * function does not hash or canonicalize a JWK. Replay inputs map the pinned
 * R724 actor-security columns actor_epoch/session_epoch and device column
 * device_key_epoch to the matching persisted consumed_* baseline. No login
 * session row is needed.
 * The result exposes only an outcome.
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
    const actor = input.actor === null
      ? null
      : snapshotExactDataFields(input.actor, ACTOR_FIELDS);
    const device = input.device === null
      ? null
      : snapshotExactDataFields(input.device, DEVICE_FIELDS);
    if (proof === null || invite === null
        || (input.actor !== null && actor === null)
        || (input.device !== null && device === null)) {
      return REJECTED;
    }

    const records = [proof, invite, actor, device].filter(value => value !== null);
    if (records.some(item => item.snapshotId !== input.snapshotId)) {
      return REJECTED;
    }

    if (proof.verified !== true
        || !isDigest(proof.inviteDigestSha256)
        || !isDigest(invite.digestSha256)
        || proof.inviteDigestSha256 !== invite.digestSha256
        || !isConfigToken(proof.issuer)
        || !isOpaqueId(proof.actorId)
        || !isOpaqueId(proof.deviceId)
        || !isDigest(proof.publicKeySha256)
        || !isTimestamp(proof.verifiedAtMs)
        || proof.verifiedAtMs > input.nowMs
        || !isTimestamp(invite.issuedAtMs)
        || !isTimestamp(invite.expiresAtMs)
        || invite.expiresAtMs <= invite.issuedAtMs
        || !isNullableTimestamp(invite.revokedAtMs)
        || invite.revokedAtMs !== null
        || !isNullableTimestamp(invite.consumedAtMs)) {
      return REJECTED;
    }

    if (input.intent === "first_use") {
      if (actor !== null
          || device !== null
          || !isUnusedInvite(invite)
          || input.nowMs < invite.issuedAtMs
          || input.nowMs >= invite.expiresAtMs
          || proof.verifiedAtMs < invite.issuedAtMs
          || proof.verifiedAtMs >= invite.expiresAtMs) {
        return REJECTED;
      }
      return CANDIDATE;
    }

    if (actor === null || device === null
        || !hasCompleteConsumptionEvidence(invite)
        || invite.consumedAtMs < invite.issuedAtMs
        || invite.consumedAtMs >= invite.expiresAtMs
        || invite.consumedAtMs > input.nowMs
        || invite.consumedIssuer !== proof.issuer
        || invite.consumedActorId !== proof.actorId
        || invite.consumedDeviceId !== proof.deviceId
        || invite.consumedPublicKeySha256 !== proof.publicKeySha256
        || !isPersonId(invite.consumedPersonId)
        || actor.issuer !== proof.issuer
        || actor.actorId !== proof.actorId
        || actor.personId !== invite.consumedPersonId
        || device.deviceId !== proof.deviceId
        || device.personId !== invite.consumedPersonId) {
      return REJECTED;
    }

    if (!isNullableTimestamp(actor.revokedAtMs)
        || actor.revokedAtMs !== null
        || !isNullableTimestamp(device.revokedAtMs)
        || device.revokedAtMs !== null
        || !isTimestamp(actor.actorEpoch)
        || !isTimestamp(actor.sessionEpoch)
        || !isTimestamp(device.deviceKeyEpoch)
        || !isTimestamp(invite.consumedActorEpoch)
        || !isTimestamp(invite.consumedSessionEpoch)
        || !isTimestamp(invite.consumedDeviceKeyEpoch)
        || actor.actorEpoch !== invite.consumedActorEpoch
        || actor.sessionEpoch !== invite.consumedSessionEpoch
        || device.deviceKeyEpoch !== invite.consumedDeviceKeyEpoch) {
      return REJECTED;
    }

    return ALREADY_REGISTERED;
  } catch {
    return REJECTED;
  }
}
