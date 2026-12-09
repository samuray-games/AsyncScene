import { createHash, createPublicKey } from "node:crypto";
import { verifyInvitedGameKeyChallenge } from "./invited-game-key-challenge.mjs";

const VERSION = "INVITED-CREDENTIAL-ENROLLMENT-CANDIDATE-V1";
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const ID = /^[A-Za-z0-9_-]{16,128}$/u;
const CREDENTIAL = /^[A-Za-z0-9_-]{16,1024}$/u;
const HASH = /^[0-9a-f]{64}$/u;
const FIELDS = Object.freeze({
  invite: ["verified", "context", "inviteDigestSha256", "issuer", "actorId", "verifiedAtMs"],
  registration: ["status", "inviteDigestSha256", "issuer", "actorId", "personId", "deviceId",
    "devicePublicKeyJwk", "sessionEpoch", "actorEpoch", "deviceKeyEpoch", "actorRevokedAtMs", "deviceRevokedAtMs"],
  ceremony: ["status", "expiresAtMs", "consumedAtMs", "webauthnChallengeBytes", "deviceKeyChallengeBytes"],
  webauthn: ["verified", "issuer", "actorId", "origin", "rpId", "userVerified", "credentialId", "publicKeyCose", "counter", "challengeBytes"],
  deviceProof: ["verified", "issuer", "actorId", "deviceId", "inviteDigestSha256", "challengeBytes"],
  receipt: ["outcome", "inviteDigestSha256", "issuer", "actorId", "personId", "deviceId",
    "credentialId", "devicePublicKeySha256", "sessionEpoch", "actorEpoch", "deviceKeyEpoch"],
});
const REJECTED = Object.freeze({ outcome: "rejected" });
const UNAVAILABLE = Object.freeze({ outcome: "unavailable" });
const ENROLLED = Object.freeze({ outcome: "enrolled" });

function isRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function snapshot(value, fields) {
  if (!isRecord(value)) return null;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== fields.length || keys.some(k => typeof k !== "string" || !fields.includes(k))) return null;
  const out = Object.create(null);
  for (const key of fields) {
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (!d || !Object.hasOwn(d, "value") || d.get !== undefined || d.set !== undefined) return null;
    Object.defineProperty(out, key, { value: d.value, enumerable: true });
  }
  return Object.freeze(out);
}
function bytes(value) {
  if (value instanceof Uint8Array && value.buffer instanceof ArrayBuffer && value.byteLength > 0) return new Uint8Array(value);
  if (value instanceof ArrayBuffer && value.byteLength > 0) return new Uint8Array(value.slice(0));
  return null;
}
function sameBytes(a, b) {
  if (a.byteLength !== b.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < a.byteLength; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}
function canonicalJwk(value) {
  if (!isRecord(value)) return null;
  const allowed = ["kty", "crv", "x", "y", "ext", "key_ops", "use", "alg"];
  const keys = Reflect.ownKeys(value);
  if (keys.some(k => typeof k !== "string" || !allowed.includes(k))
      || ["kty", "crv", "x", "y"].some(k => !Object.hasOwn(value, k))
      || Object.hasOwn(value, "d")) return null;
  const fields = ["kty", "crv", "x", "y", ...keys.filter(k => ["ext", "key_ops", "use", "alg"].includes(k))];
  const jwk = snapshot(value, fields);
  if (!jwk || jwk.kty !== "EC" || jwk.crv !== "P-256"
      || typeof jwk.x !== "string" || typeof jwk.y !== "string") return null;
  try {
    const key = createPublicKey({ key: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }, format: "jwk" });
    return {
      jwk: Object.freeze({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }),
      digest: createHash("sha256").update(key.export({ type: "spki", format: "der" })).digest("hex"),
    };
  } catch { return null; }
}
function time(value) { return Number.isSafeInteger(value) && value >= 0; }
function validOptions(o) {
  if (!isRecord(o) || typeof o.expectedIssuer !== "string" || !TOKEN.test(o.expectedIssuer)
      || typeof o.expectedContext !== "string" || !TOKEN.test(o.expectedContext)
      || typeof o.expectedOrigin !== "string" || typeof o.expectedRpId !== "string"
      || !/^[A-Za-z0-9.-]{1,253}$/u.test(o.expectedRpId)) return false;
  try {
    const origin = new URL(o.expectedOrigin);
    if (origin.protocol !== "https:" || origin.origin !== o.expectedOrigin
        || (origin.hostname !== o.expectedRpId && !origin.hostname.endsWith("."+o.expectedRpId))) return false;
  } catch { return false; }
  return ["verifyInviteProof", "resolveAuthorizedRegistration", "readPendingCeremony",
    "verifyWebAuthnRegistration", "verifyVotingKeyProof", "commitAtomicEnrollment", "now"]
    .every(k => typeof o[k] === "function");
}

/**
 * Private candidate contract only; there is intentionally no production route or D1 writer.
 * The injected commitAtomicEnrollment adapter must bind invite consumption, canonical device
 * creation/association, credential insertion, and both ceremony consumptions in one transaction.
 */
export function createInvitedCredentialEnrollmentCandidate(options = {}) {
  if (!validOptions(options)) return Object.freeze({ async enroll() { return UNAVAILABLE; } });
  const {
    expectedIssuer, expectedContext, expectedOrigin, expectedRpId, now,
    verifyInviteProof, resolveAuthorizedRegistration, readPendingCeremony,
    verifyWebAuthnRegistration, verifyVotingKeyProof, commitAtomicEnrollment,
  } = options;

  async function enroll(input) {
    try {
      const request = snapshot(input, ["proofEnvelope", "ceremonyId", "credentialEnvelope", "votingKeyProofEnvelope"]);
      if (!request || !ID.test(request.ceremonyId) || !isRecord(request.proofEnvelope)
          || !isRecord(request.credentialEnvelope) || !isRecord(request.votingKeyProofEnvelope)) return REJECTED;
      const nowMs = now();
      if (!time(nowMs)) return UNAVAILABLE;

      const invite = snapshot(await verifyInviteProof(request.proofEnvelope,
        Object.freeze({ expectedIssuer, expectedContext, nowMs })), FIELDS.invite);
      if (!invite || invite.verified !== true || invite.context !== expectedContext
          || invite.issuer !== expectedIssuer || !HASH.test(invite.inviteDigestSha256)
          || !ID.test(invite.actorId) || !time(invite.verifiedAtMs) || invite.verifiedAtMs > nowMs) return REJECTED;

      const registration = snapshot(await resolveAuthorizedRegistration(Object.freeze({
        inviteDigestSha256: invite.inviteDigestSha256, issuer: invite.issuer, actorId: invite.actorId, nowMs,
      })), FIELDS.registration);
      if (!registration || registration.status !== "authorized"
          || registration.inviteDigestSha256 !== invite.inviteDigestSha256
          || registration.issuer !== invite.issuer || registration.actorId !== invite.actorId
          || !ID.test(registration.personId) || !ID.test(registration.deviceId)
          || !time(registration.sessionEpoch) || !time(registration.actorEpoch) || !time(registration.deviceKeyEpoch)
          || registration.actorRevokedAtMs !== null || registration.deviceRevokedAtMs !== null) return REJECTED;
      const device = canonicalJwk(registration.devicePublicKeyJwk);
      if (!device) return REJECTED;

      const ceremony = snapshot(await readPendingCeremony(Object.freeze({
        ceremonyId: request.ceremonyId, inviteDigestSha256: invite.inviteDigestSha256,
        issuer: invite.issuer, actorId: invite.actorId, deviceId: registration.deviceId, nowMs,
      })), FIELDS.ceremony);
      const webChallenge = ceremony && bytes(ceremony.webauthnChallengeBytes);
      const deviceChallenge = ceremony && bytes(ceremony.deviceKeyChallengeBytes);
      if (!ceremony || ceremony.status !== "pending" || ceremony.consumedAtMs !== null
          || !time(ceremony.expiresAtMs) || ceremony.expiresAtMs <= nowMs
          || !webChallenge || !deviceChallenge) return REJECTED;

      const webauthn = snapshot(await verifyWebAuthnRegistration(request.credentialEnvelope, Object.freeze({
        expectedIssuer: invite.issuer, expectedActorId: invite.actorId,
        expectedOrigin, expectedRpId, expectedChallengeBytes: new Uint8Array(webChallenge),
        requireUserVerification: true,
      })), FIELDS.webauthn);
      const cose = webauthn && bytes(webauthn.publicKeyCose);
      const verifiedWebChallenge = webauthn && bytes(webauthn.challengeBytes);
      if (!webauthn || webauthn.verified !== true || webauthn.issuer !== invite.issuer
          || webauthn.actorId !== invite.actorId || webauthn.origin !== expectedOrigin
          || webauthn.rpId !== expectedRpId || webauthn.userVerified !== true
          || typeof webauthn.credentialId !== "string" || !CREDENTIAL.test(webauthn.credentialId)
          || !cose || !time(webauthn.counter) || !verifiedWebChallenge
          || !sameBytes(verifiedWebChallenge, webChallenge)) return REJECTED;

      const deviceProof = snapshot(await verifyVotingKeyProof(request.votingKeyProofEnvelope, Object.freeze({
        expectedIssuer: invite.issuer, expectedActorId: invite.actorId,
        expectedDeviceId: registration.deviceId, expectedChallengeBytes: new Uint8Array(deviceChallenge),
        expectedDevicePublicJwk: device.jwk,
      })), FIELDS.deviceProof);
      const verifiedDeviceChallenge = deviceProof && bytes(deviceProof.challengeBytes);
      if (!deviceProof || deviceProof.verified !== true || deviceProof.issuer !== invite.issuer
          || deviceProof.actorId !== invite.actorId || deviceProof.deviceId !== registration.deviceId
          || deviceProof.inviteDigestSha256 !== invite.inviteDigestSha256
          || !verifiedDeviceChallenge || !sameBytes(verifiedDeviceChallenge, deviceChallenge)) return REJECTED;

      const binding = await verifyInvitedGameKeyChallenge({
        version: "INVITED-GAME-KEY-CHALLENGE-V1", purpose: "registration",
        publicJwk: device.jwk, verifiedCeremonyChallengeBytes: verifiedDeviceChallenge,
        expectedChallengeBytes: deviceChallenge,
      });
      if (binding?.outcome !== "matched" || binding.devicePublicKeySha256 !== device.digest) return REJECTED;

      const commitInput = Object.freeze({
        contractVersion: VERSION, consistency: "single-transaction",
        invitation: Object.freeze({
          inviteDigestSha256: invite.inviteDigestSha256, issuer: invite.issuer,
          actorId: invite.actorId, verifiedAtMs: invite.verifiedAtMs,
        }),
        registration: Object.freeze({
          personId: registration.personId, deviceId: registration.deviceId,
          devicePublicKeyJwk: device.jwk, devicePublicKeySha256: binding.devicePublicKeySha256,
          sessionEpoch: registration.sessionEpoch, actorEpoch: registration.actorEpoch,
          deviceKeyEpoch: registration.deviceKeyEpoch,
        }),
        credential: Object.freeze({
          credentialId: webauthn.credentialId, publicKeyCose: new Uint8Array(cose),
          counter: webauthn.counter, devicePublicKeySha256: binding.devicePublicKeySha256,
          sessionEpoch: registration.sessionEpoch, actorEpoch: registration.actorEpoch,
          deviceKeyEpoch: registration.deviceKeyEpoch,
        }),
        ceremony: Object.freeze({
          ceremonyId: request.ceremonyId, webauthnChallengeBytes: new Uint8Array(webChallenge),
          deviceKeyChallengeBytes: new Uint8Array(deviceChallenge),
        }),
        nowMs,
      });
      const receipt = snapshot(await commitAtomicEnrollment(commitInput), FIELDS.receipt);
      if (!receipt || receipt.outcome !== "committed"
          || receipt.inviteDigestSha256 !== invite.inviteDigestSha256
          || receipt.issuer !== invite.issuer || receipt.actorId !== invite.actorId
          || receipt.personId !== registration.personId || receipt.deviceId !== registration.deviceId
          || receipt.credentialId !== webauthn.credentialId
          || receipt.devicePublicKeySha256 !== binding.devicePublicKeySha256
          || receipt.sessionEpoch !== registration.sessionEpoch
          || receipt.actorEpoch !== registration.actorEpoch
          || receipt.deviceKeyEpoch !== registration.deviceKeyEpoch) return UNAVAILABLE;
      return ENROLLED;
    } catch { return UNAVAILABLE; }
  }
  return Object.freeze({ enroll });
}
