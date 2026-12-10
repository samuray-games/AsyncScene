import { createHash, randomBytes } from "node:crypto";

const ID = /^[A-Za-z0-9_-]{16,128}$/u;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const HASH = /^[0-9a-f]{64}$/u;
const FIELDS = ["outcome", "inviteDigestSha256", "issuer", "actorId", "deviceId",
  "credentialId", "devicePublicKeySha256", "sessionEpoch", "actorEpoch", "deviceKeyEpoch"];
const FAIL = Object.freeze({ outcome: "unavailable" });
const REJECT = Object.freeze({ outcome: "rejected" });

function record(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    && [Object.prototype, null].includes(Object.getPrototypeOf(v));
}
function exact(v, fields) {
  if (!record(v)) return null;
  const keys = Reflect.ownKeys(v);
  if (keys.length !== fields.length || keys.some(k => typeof k !== "string" || !fields.includes(k))) return null;
  const out = Object.create(null);
  for (const k of fields) {
    const d = Object.getOwnPropertyDescriptor(v, k);
    if (!d || !Object.hasOwn(d, "value") || d.get !== undefined || d.set !== undefined) return null;
    out[k] = d.value;
  }
  return Object.freeze(out);
}
function trusted(v, name) {
  if (!record(v) || !Object.isFrozen(v) || Reflect.ownKeys(v).length !== 1 || Reflect.ownKeys(v)[0] !== name) return false;
  const d = Object.getOwnPropertyDescriptor(v, name);
  return Boolean(d && Object.hasOwn(d, "value") && typeof d.value === "function" && !d.get && !d.set);
}
function context(v, issuer) {
  const c = exact(v, FIELDS);
  if (!c || c.outcome !== "eligible" || !HASH.test(c.inviteDigestSha256)
      || c.issuer !== issuer || !TOKEN.test(c.issuer)
      || !ID.test(c.actorId) || !ID.test(c.deviceId) || !ID.test(c.credentialId)
      || !HASH.test(c.devicePublicKeySha256)
      || !["sessionEpoch", "actorEpoch", "deviceKeyEpoch"].every(k => Number.isSafeInteger(c[k]) && c[k] >= 0)) return null;
  return c;
}

/**
 * resolveEligibleInvitedLogin verifies the server invitation proof and resolves
 * the current canonical credential and epochs. It must never trust identity,
 * credential, device, or epoch fields from the request.
 *
 * createLoginCeremony must atomically recheck the invite digest and canonical
 * credential/actor/device state, insert this exact ceremony including credentialId,
 * and return an exact readback receipt
 * {outcome:"persisted", ceremonyId, ceremonyDigest, credentialId} matching the
 * inserted row. The private finish reader must require the assertion-resolved
 * credentialId to equal this ceremony-bound credentialId before accepting proof.
 * It fails closed for races, stale state, partial writes, or ambiguous results.
 */
export function createInvitedLoginBeginAuthority({
  invitationResolver, ceremonyWriter, expectedIssuer, now,
  ceremonyLifetimeMs = 300_000,
} = {}) {
  if (!trusted(invitationResolver, "resolveEligibleInvitedLogin")
      || !trusted(ceremonyWriter, "createLoginCeremony")
      || typeof expectedIssuer !== "string" || !TOKEN.test(expectedIssuer)
      || typeof now !== "function" || !Number.isSafeInteger(ceremonyLifetimeMs)
      || ceremonyLifetimeMs <= 0 || ceremonyLifetimeMs > 300_000) {
    throw new TypeError("Trusted invitation resolver, atomic writer, issuer, clock, and bounded lifetime are required");
  }
  return Object.freeze({ async beginInvitedLoginV1(value) {
    try {
      const input = exact(value, ["proofEnvelope"]);
      if (!input || !record(input.proofEnvelope)) return REJECT;
      const nowMs = now();
      if (!Number.isSafeInteger(nowMs) || nowMs <= 0) return FAIL;
      const result = await invitationResolver.resolveEligibleInvitedLogin(Object.freeze({
        proofEnvelope: input.proofEnvelope, expectedIssuer, nowMs,
      }));
      if (!record(result) || typeof result.outcome !== "string") return FAIL;
      if (result.outcome === "rejected") return exact(result, ["outcome"]) ? REJECT : FAIL;
      if (result.outcome !== "eligible") return FAIL;
      const c = context(result, expectedIssuer);
      if (!c) return FAIL;
      const ceremonyId = randomBytes(24).toString("base64url");
      const challenge = randomBytes(32).toString("base64url");
      const expiresAtMs = nowMs + ceremonyLifetimeMs;
      if (!ID.test(ceremonyId) || !Number.isSafeInteger(expiresAtMs)) return FAIL;
      const ceremonyDigest = createHash("sha256").update(ceremonyId).update("\n")
        .update(challenge).update("\n").update(String(expiresAtMs)).digest("hex");
      const ceremony = Object.freeze({
        ceremonyId, issuer: c.issuer, actorId: c.actorId, deviceId: c.deviceId,
        credentialId: c.credentialId, challenge, ceremonyDigest, expiresAtMs, consumedAtMs: null,
        sessionEpoch: c.sessionEpoch, actorEpoch: c.actorEpoch, deviceKeyEpoch: c.deviceKeyEpoch,
      });
      const ack = exact(await ceremonyWriter.createLoginCeremony(Object.freeze({
        eligibleContext: c, ceremony,
      })), ["outcome", "ceremonyId", "ceremonyDigest", "credentialId"]);
      if (!ack || ack.outcome !== "persisted" || ack.ceremonyId !== ceremonyId
          || ack.ceremonyDigest !== ceremonyDigest || ack.credentialId !== c.credentialId) return FAIL;
      return Object.freeze({ outcome: "begun", ceremony: Object.freeze({
        ceremonyId, challenge, ceremonyDigest, expiresAtMs,
      }) });
    } catch { return FAIL; }
  } });
}
