import { createHash } from "node:crypto";

const ID = /^[A-Za-z0-9_-]{16,128}$/u;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const HASH = /^[0-9a-f]{64}$/u;
const BASE64URL = /^[A-Za-z0-9_-]+$/u;
const UNAVAILABLE = Object.freeze({ outcome: "unavailable" });
const CONTEXT_FIELDS = Object.freeze([
  "outcome", "inviteDigestSha256", "issuer", "actorId", "deviceId",
  "credentialId", "devicePublicKeySha256", "sessionEpoch", "actorEpoch", "deviceKeyEpoch",
]);
const CEREMONY_FIELDS = Object.freeze([
  "ceremonyId", "issuer", "actorId", "deviceId", "credentialId", "challenge",
  "ceremonyDigest", "expiresAtMs", "consumedAtMs",
  "sessionEpoch", "actorEpoch", "deviceKeyEpoch",
]);
const INPUT_FIELDS = Object.freeze(["eligibleContext", "ceremony"]);
const ROW_FIELDS = Object.freeze([
  "ceremony_id", "issuer", "actor_id", "device_id", "credential_id",
  "challenge", "ceremony_digest", "expires_at_ms", "consumed_at_ms",
  "session_epoch", "actor_epoch", "device_key_epoch",
]);

const INSERT_IF_CURRENT = [
  "INSERT INTO gameplay_identity_login_ceremonies",
  " (ceremony_id,issuer,actor_id,device_id,credential_id,challenge,ceremony_digest,",
  "  expires_at_ms,consumed_at_ms,session_epoch,actor_epoch,device_key_epoch)",
  " SELECT ?,?,?,?,?,?,?,?,NULL,?,?,?",
  " WHERE EXISTS (",
  "   SELECT 1 FROM gameplay_identity_registration_invites i",
  "   JOIN gameplay_identity_login_credentials w ON w.credential_id=?",
  "   JOIN gameplay_identity_auth_actor_bindings b",
  "     ON b.issuer=w.issuer AND b.actor_id=w.actor_id AND b.person_id=w.person_id",
  "   JOIN gameplay_identity_actor_security a ON a.person_id=b.person_id",
  "   JOIN gameplay_identity_devices d ON d.device_id=w.device_id AND d.person_id=b.person_id",
  "   WHERE i.invite_digest_sha256=? AND i.issued_at_ms<=? AND i.expires_at_ms>?",
  "     AND i.revoked_at_ms IS NULL AND i.consumed_at_ms IS NULL",
  "     AND w.issuer=? AND w.actor_id=? AND w.device_id=? AND w.credential_id=?",
  "     AND w.active=1 AND w.session_epoch=? AND w.actor_epoch=? AND w.device_key_epoch=?",
  "     AND w.device_public_key_sha256=?",
  "     AND a.session_epoch=? AND a.actor_epoch=? AND a.revoked_at_ms IS NULL",
  "     AND d.device_key_epoch=? AND d.revoked_at_ms IS NULL",
  " )",
].join("\n");

const READ_BACK = [
  "SELECT ceremony_id,issuer,actor_id,device_id,credential_id,challenge,ceremony_digest,",
  "       expires_at_ms,consumed_at_ms,session_epoch,actor_epoch,device_key_epoch",
  "FROM gameplay_identity_login_ceremonies WHERE ceremony_id=? LIMIT 2",
].join("\n");

function isRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function snapshot(value, fields, requireFrozen) {
  if (!isRecord(value) || requireFrozen && !Object.isFrozen(value)) return null;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== fields.length
      || keys.some(key => typeof key !== "string" || !fields.includes(key))) return null;
  const copy = Object.create(null);
  for (const field of fields) {
    const descriptor = Object.getOwnPropertyDescriptor(value, field);
    if (!descriptor || !Object.hasOwn(descriptor, "value")
        || descriptor.get !== undefined || descriptor.set !== undefined) return null;
    copy[field] = descriptor.value;
  }
  return Object.freeze(copy);
}

function valid(input, expectedIssuer, nowMs) {
  const outer = snapshot(input, INPUT_FIELDS, true);
  if (!outer) return null;
  const context = snapshot(outer.eligibleContext, CONTEXT_FIELDS, true);
  const ceremony = snapshot(outer.ceremony, CEREMONY_FIELDS, true);
  if (!context || !ceremony || context.outcome !== "eligible"
      || context.issuer !== expectedIssuer || !TOKEN.test(context.issuer)
      || !HASH.test(context.inviteDigestSha256) || !ID.test(context.actorId)
      || !ID.test(context.deviceId) || !ID.test(context.credentialId)
      || !HASH.test(context.devicePublicKeySha256)
      || ![context.sessionEpoch, context.actorEpoch, context.deviceKeyEpoch]
        .every(value => Number.isSafeInteger(value) && value >= 0)
      || ceremony.issuer !== context.issuer || ceremony.actorId !== context.actorId
      || ceremony.deviceId !== context.deviceId || ceremony.credentialId !== context.credentialId
      || ceremony.sessionEpoch !== context.sessionEpoch || ceremony.actorEpoch !== context.actorEpoch
      || ceremony.deviceKeyEpoch !== context.deviceKeyEpoch
      || !ID.test(ceremony.ceremonyId) || typeof ceremony.challenge !== "string"
      || ceremony.challenge.length < 16 || ceremony.challenge.length > 1024
      || !BASE64URL.test(ceremony.challenge) || !HASH.test(ceremony.ceremonyDigest)
      || !Number.isSafeInteger(ceremony.expiresAtMs) || ceremony.expiresAtMs <= nowMs
      || ceremony.expiresAtMs - nowMs > 300_000 || ceremony.consumedAtMs !== null) return null;
  const digest = createHash("sha256").update(ceremony.ceremonyId).update("\n")
    .update(ceremony.challenge).update("\n").update(String(ceremony.expiresAtMs)).digest("hex");
  if (digest !== ceremony.ceremonyDigest) return null;
  return Object.freeze({ context, ceremony });
}

function matchesRow(value, ceremony) {
  const row = snapshot(value, ROW_FIELDS, false);
  if (!row) return false;
  return row.ceremony_id === ceremony.ceremonyId
    && row.issuer === ceremony.issuer
    && row.actor_id === ceremony.actorId
    && row.device_id === ceremony.deviceId
    && row.credential_id === ceremony.credentialId
    && row.challenge === ceremony.challenge
    && row.ceremony_digest === ceremony.ceremonyDigest
    && row.expires_at_ms === ceremony.expiresAtMs
    && row.consumed_at_ms === null
    && row.session_epoch === ceremony.sessionEpoch
    && row.actor_epoch === ceremony.actorEpoch
    && row.device_key_epoch === ceremony.deviceKeyEpoch;
}

/**
 * Build the unmounted D1 storage capability used by the begin authority.
 * Pass the same clock to this writer and the authority. One conditional INSERT
 * rechecks the invite and canonical credential/actor/device state atomically;
 * an exact readback is required before returning a persistence receipt.
 */
export function createInvitedLoginBeginD1Writer({ database, expectedIssuer, now = Date.now } = {}) {
  if (!database || typeof database.prepare !== "function"
      || typeof expectedIssuer !== "string" || !TOKEN.test(expectedIssuer)
      || typeof now !== "function") {
    throw new TypeError("D1 database, fixed issuer, and shared clock are required");
  }

  return Object.freeze({
    async createLoginCeremony(value) {
      try {
        const nowMs = now();
        if (!Number.isSafeInteger(nowMs) || nowMs <= 0) return UNAVAILABLE;
        const parsed = valid(value, expectedIssuer, nowMs);
        if (!parsed) return UNAVAILABLE;
        const { context, ceremony } = parsed;
        const result = await database.prepare(INSERT_IF_CURRENT).bind(
          ceremony.ceremonyId, ceremony.issuer, ceremony.actorId, ceremony.deviceId,
          ceremony.credentialId, ceremony.challenge, ceremony.ceremonyDigest,
          ceremony.expiresAtMs, ceremony.sessionEpoch, ceremony.actorEpoch,
          ceremony.deviceKeyEpoch,
          context.credentialId, context.inviteDigestSha256, nowMs, nowMs,
          context.issuer, context.actorId, context.deviceId, context.credentialId,
          context.sessionEpoch, context.actorEpoch, context.deviceKeyEpoch,
          context.devicePublicKeySha256, context.sessionEpoch, context.actorEpoch,
          context.deviceKeyEpoch,
        ).run();
        if (!result || result.success !== true || result.meta?.changes !== 1) return UNAVAILABLE;

        const row = await database.prepare(READ_BACK).bind(ceremony.ceremonyId).first();
        if (!matchesRow(row, ceremony)) return UNAVAILABLE;
        return Object.freeze({
          outcome: "persisted", ceremonyId: ceremony.ceremonyId,
          ceremonyDigest: ceremony.ceremonyDigest, credentialId: ceremony.credentialId,
        });
      } catch {
        return UNAVAILABLE;
      }
    },
  });
}
