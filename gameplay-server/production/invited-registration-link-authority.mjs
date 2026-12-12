import { createHash, createPublicKey, randomBytes } from "node:crypto";
import { createInvitedCredentialCanonicalStore } from "./invited-credential-canonical-store.mjs";
import { createInvitedRegistrationAuthority } from "./invited-registration-authority.mjs";
import { issueInvitedGameKeyChallenge, verifyInvitedGameKeyChallenge } from "./invited-game-key-challenge.mjs";

const LINK_VERSION = "INVITED-REGISTRATION-LINK-V1";
const BEGIN_VERSION = "INVITED-REGISTRATION-BEGIN-V1";
const PROOF_VERSION = "INVITED-REGISTRATION-PROOF-V1";
const DEVICE_PROOF_VERSION = "INVITED-DEVICE-PROOF-V1";
const ENROLLMENT_VERSION = "INVITED-PASSKEY-ENROLLMENT-V1";
const CANONICAL_ENROLLMENT_VERSION = "INVITED-CREDENTIAL-ENROLLMENT-CANDIDATE-V1";
const TOKEN = /^[A-Za-z0-9_-]{43}$/u;
const ID = /^[A-Za-z0-9_-]{16,128}$/u;
const HASH = /^[0-9a-f]{64}$/u;
const SIGNATURE = /^[A-Za-z0-9_-]{86}$/u;
const REJECTED = Object.freeze({ outcome: "rejected" });
const UNAVAILABLE = Object.freeze({ outcome: "unavailable" });
const VERIFICATION_FIELDS = Object.freeze([
  "verified", "context", "inviteDigestSha256", "issuer", "actorId", "publicKeySha256", "verifiedAtMs",
]);
const WEBAUTHN_FIELDS = Object.freeze([
  "verified", "issuer", "actorId", "origin", "rpId", "userVerified", "credentialId",
  "publicKeyCose", "counter", "challengeBytes",
]);

function record(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function exact(value, fields) {
  return record(value) && Reflect.ownKeys(value).length === fields.length
    && Reflect.ownKeys(value).every(key => typeof key === "string" && fields.includes(key));
}
function snapshot(value, fields) {
  if (!exact(value, fields)) return null;
  const copy = Object.create(null);
  for (const field of fields) {
    const descriptor = Object.getOwnPropertyDescriptor(value, field);
    if (!descriptor || !Object.hasOwn(descriptor, "value") || descriptor.get !== undefined || descriptor.set !== undefined) return null;
    Object.defineProperty(copy, field, { value: descriptor.value, enumerable: true });
  }
  return Object.freeze(copy);
}
function safeTime(value) { return Number.isSafeInteger(value) && value >= 0; }
function digest(bytes) { return createHash("sha256").update(bytes).digest("hex"); }
function b64url(bytes) { return Buffer.from(bytes).toString("base64url"); }
function decodeB64url(value, length) {
  if (typeof value !== "string" || !TOKEN.test(value) && !SIGNATURE.test(value)) return null;
  try {
    const bytes = Buffer.from(value, "base64url");
    return bytes.toString("base64url") === value && (length === undefined || bytes.length === length) ? bytes : null;
  } catch { return null; }
}
function publicKeyInfo(jwk) {
  if (!exact(jwk, ["kty", "crv", "x", "y"]) || jwk.kty !== "EC" || jwk.crv !== "P-256"
      || typeof jwk.x !== "string" || !/^[A-Za-z0-9_-]{43}$/u.test(jwk.x)
      || typeof jwk.y !== "string" || !/^[A-Za-z0-9_-]{43}$/u.test(jwk.y)) return null;
  try {
    const key = createPublicKey({ key: jwk, format: "jwk" });
    return Object.freeze({ key, jwk: Object.freeze({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }),
      sha256: digest(key.export({ type: "spki", format: "der" })) });
  } catch { return null; }
}
function actorIdForInvite(inviteDigestSha256) {
  return `invite_${inviteDigestSha256}`;
}
function sameBytes(left, right) {
  if (!(left instanceof Uint8Array) || !(right instanceof Uint8Array) || left.byteLength !== right.byteLength) return false;
  let mismatch = 0;
  for (let index = 0; index < left.byteLength; index += 1) mismatch |= left[index] ^ right[index];
  return mismatch === 0;
}
function canonicalOrigin(value) {
  if (typeof value !== "string") return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && parsed.origin === value && parsed.username === "" && parsed.password === "";
  } catch { return false; }
}
function boundedWebauthnResult(value, expected) {
  const result = snapshot(value, WEBAUTHN_FIELDS);
  if (!result || result.verified !== true || result.issuer !== expected.issuer
      || result.actorId !== expected.actorId || result.origin !== expected.origin || result.rpId !== expected.rpId
      || result.userVerified !== true || typeof result.credentialId !== "string"
      || !/^[A-Za-z0-9_-]{16,1024}$/u.test(result.credentialId)
      || !(result.publicKeyCose instanceof Uint8Array) || result.publicKeyCose.byteLength === 0
      || result.publicKeyCose.byteLength > 8192 || !safeTime(result.counter)
      || !(result.challengeBytes instanceof Uint8Array) || !sameBytes(result.challengeBytes, expected.challengeBytes)) return null;
  return result;
}

/**
 * Server-side owner-link and first-passkey composition. Keep this object inside a trusted
 * server constructor: issueOwnerInvite is an owner-only capability, not an HTTP endpoint.
 * It reuses the canonical invite/pending tables and the existing atomic registration writer.
 * The configured WebAuthn verifier must be the deployment's trusted verifier; no verifier
 * or issuer/origin/RP defaults are supplied here.
 */
// WebAuthn remains scoped to the origin; the one-time link must open the game path.
export function invitedViewerHref(origin, token) {
  const page = origin === "https://samuray-games.github.io" ? "/AsyncScene/" : "/";
  return `${origin}${page}#invite=${token}`;
}

function ownerInviteWriter({ canonicalStore, expectedOrigin, maxInviteLifetimeMs, authorizeOwnerIssuance, now }) {
  return async function issueOwnerInvite(input) {
    const request = snapshot(input, ["expiresInMs"]);
    if (!request || !safeTime(request.expiresInMs) || request.expiresInMs <= 0
        || request.expiresInMs > maxInviteLifetimeMs) return REJECTED;
    let nowMs;
    try { nowMs = now(); } catch { return UNAVAILABLE; }
    if (!safeTime(nowMs) || request.expiresInMs > Number.MAX_SAFE_INTEGER - nowMs) return UNAVAILABLE;
    let ownerAuthorized = false;
    try { ownerAuthorized = await authorizeOwnerIssuance(Object.freeze({ nowMs, expiresInMs: request.expiresInMs })); }
    catch { return UNAVAILABLE; }
    if (ownerAuthorized !== true) return REJECTED;
    const issued = await canonicalStore.issueRegistrationInvite({
      issuedAtMs: nowMs, expiresAtMs: nowMs + request.expiresInMs,
    });
    if (issued?.outcome !== "issued" || !TOKEN.test(issued.token)) return UNAVAILABLE;
    // The opaque token stays in the fragment, so it is not sent in HTTP request URLs or referrers.
    return Object.freeze({ outcome: "issued", href: invitedViewerHref(expectedOrigin, issued.token),
      expiresAtMs: issued.expiresAtMs, contractVersion: LINK_VERSION });
  };
}

/** Use the single canonical invitation writer from an internal, authenticated caller. */
export function createInvitedOwnerLinkIssuer({ db, expectedIssuer, expectedOrigin,
  maxInviteLifetimeMs, authorizeOwnerIssuance, now } = {}) {
  if (!canonicalOrigin(expectedOrigin) || !safeTime(maxInviteLifetimeMs)
      || maxInviteLifetimeMs < 1 || maxInviteLifetimeMs > 31_536_000_000
      || typeof authorizeOwnerIssuance !== "function" || typeof now !== "function") {
    throw new TypeError("Strict owner invitation configuration is required");
  }
  const canonicalStore = createInvitedCredentialCanonicalStore({ db, expectedIssuer });
  return ownerInviteWriter({ canonicalStore, expectedOrigin, maxInviteLifetimeMs, authorizeOwnerIssuance, now });
}

export function createInvitedRegistrationLinkAuthority(options = {}) {
  const {
    db, expectedIssuer, expectedContext, expectedOrigin, expectedRpId, rpName,
    maxInviteLifetimeMs, registrationLifetimeMs, webauthnTimeoutMs,
    verifyWebAuthnRegistration, authorizeOwnerIssuance, matchGameKey, allocateId, now,
  } = options;
  const rpHost = typeof expectedOrigin === "string" && canonicalOrigin(expectedOrigin)
    ? new URL(expectedOrigin).hostname.toLowerCase() : "";
  const valid = db && typeof db.prepare === "function" && typeof db.batch === "function"
    && typeof expectedIssuer === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(expectedIssuer)
    && typeof expectedContext === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(expectedContext)
    && canonicalOrigin(expectedOrigin) && typeof expectedRpId === "string"
    && (rpHost === expectedRpId.toLowerCase() || rpHost.endsWith(`.${expectedRpId.toLowerCase()}`))
    && typeof rpName === "string" && rpName.trim().length > 0 && rpName.length <= 64
    && safeTime(maxInviteLifetimeMs) && maxInviteLifetimeMs > 0 && maxInviteLifetimeMs <= 31_536_000_000
    && safeTime(registrationLifetimeMs) && registrationLifetimeMs > 0 && registrationLifetimeMs <= 600_000
    && safeTime(webauthnTimeoutMs) && webauthnTimeoutMs > 0 && webauthnTimeoutMs <= 600_000
    && typeof verifyWebAuthnRegistration === "function" && typeof authorizeOwnerIssuance === "function"
    && typeof matchGameKey === "function"
    && typeof allocateId === "function" && typeof now === "function";
  if (!valid) throw new TypeError("Strict invite, issuer, WebAuthn, and server authority configuration is required");

  const canonicalStore = createInvitedCredentialCanonicalStore({ db, expectedIssuer });

  const issueOwnerInvite = ownerInviteWriter({ canonicalStore, expectedOrigin, maxInviteLifetimeMs,
    authorizeOwnerIssuance, now });

  async function beginRegistration(input) {
    const request = snapshot(input, ["version", "inviteToken", "devicePublicJwk"]);
    if (!request || request.version !== BEGIN_VERSION || !TOKEN.test(request.inviteToken)) return REJECTED;
    const key = publicKeyInfo(request.devicePublicJwk);
    if (!key) return REJECTED;
    let nowMs;
    try { nowMs = now(); } catch { return UNAVAILABLE; }
    if (!safeTime(nowMs) || registrationLifetimeMs > Number.MAX_SAFE_INTEGER - nowMs) return UNAVAILABLE;
    const inviteDigestSha256 = digest(Buffer.from(request.inviteToken, "ascii"));
    const invite = await canonicalStore.readRegistrationInvite(inviteDigestSha256, nowMs);
    if (invite?.outcome !== "eligible") return REJECTED;
    const actorId = actorIdForInvite(inviteDigestSha256);
    if (!ID.test(actorId)) return UNAVAILABLE;
    let ceremonyId;
    try { ceremonyId = await allocateId("registration-ceremony"); } catch { return UNAVAILABLE; }
    if (typeof ceremonyId !== "string" || !ID.test(ceremonyId)) return UNAVAILABLE;
    const deviceChallenge = await issueInvitedGameKeyChallenge({
      version: "INVITED-GAME-KEY-CHALLENGE-V1", purpose: "registration", publicJwk: key.jwk,
    });
    if (deviceChallenge?.outcome !== "issued" || !(deviceChallenge.challengeBytes instanceof Uint8Array)) return UNAVAILABLE;
    const webauthnChallengeBytes = randomBytes(32);
    const expiresAtMs = Math.min(invite.expiresAtMs, nowMs + registrationLifetimeMs);
    if (expiresAtMs <= nowMs) return REJECTED;
    const pending = await canonicalStore.issuePendingRegistration({
      ceremonyId, inviteDigestSha256, issuer: expectedIssuer, actorId,
      devicePublicKeySha256: key.sha256, webauthnChallengeBytes,
      deviceKeyChallengeBytes: deviceChallenge.challengeBytes, issuedAtMs: nowMs, expiresAtMs,
    });
    if (pending?.outcome !== "pending") return REJECTED;
    const userId = Buffer.from(inviteDigestSha256, "hex").toString("base64url");
    return Object.freeze({
      outcome: "pending", contractVersion: LINK_VERSION, ceremonyId,
      devicePublicKeySha256: key.sha256, deviceKeyChallenge: b64url(deviceChallenge.challengeBytes), expiresAtMs,
      publicKey: Object.freeze({
        challenge: b64url(webauthnChallengeBytes), rp: Object.freeze({ id: expectedRpId, name: rpName }),
        user: Object.freeze({ id: userId, name: actorId, displayName: "Invited viewer" }),
        pubKeyCredParams: Object.freeze([Object.freeze({ type: "public-key", alg: -7 })]),
        timeout: webauthnTimeoutMs, attestation: "none",
        authenticatorSelection: Object.freeze({ residentKey: "required", requireResidentKey: true,
          userVerification: "required" }),
      }),
    });
  }

  // Only a successful verification can attach key material to this exact proof object.
  const verifiedKeys = new WeakMap();
  async function verifyRegistrationProof(input, authorityContext) {
    const proof = snapshot(input, ["version", "inviteToken", "ceremonyId", "devicePublicJwk", "deviceProofSignatureBase64url"]);
    if (!proof || proof.version !== PROOF_VERSION || !TOKEN.test(proof.inviteToken)
        || typeof proof.ceremonyId !== "string" || !ID.test(proof.ceremonyId)
        || typeof proof.deviceProofSignatureBase64url !== "string" || !SIGNATURE.test(proof.deviceProofSignatureBase64url)
        || authorityContext?.expectedIssuer !== expectedIssuer || authorityContext?.expectedContext !== expectedContext
        || !safeTime(authorityContext?.nowMs)) return null;
    const key = publicKeyInfo(proof.devicePublicJwk);
    const signature = decodeB64url(proof.deviceProofSignatureBase64url, 64);
    if (!key || !signature) return null;
    const inviteDigestSha256 = digest(Buffer.from(proof.inviteToken, "ascii"));
    const invite = await canonicalStore.readRegistrationInvite(inviteDigestSha256, authorityContext.nowMs);
    if (invite?.outcome !== "eligible") return null;
    const actorId = actorIdForInvite(inviteDigestSha256);
    const pending = await canonicalStore.readPendingRegistration(proof.ceremonyId, authorityContext.nowMs);
    if (!pending || pending.inviteDigestSha256 !== inviteDigestSha256 || pending.issuer !== expectedIssuer
        || pending.actorId !== actorId || pending.devicePublicKeySha256 !== key.sha256
        || pending.expiresAtMs > invite.expiresAtMs) return null;
    let signatureValid = false;
    try {
      const verificationKey = await globalThis.crypto.subtle.importKey(
        "jwk", key.jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"],
      );
      signatureValid = await globalThis.crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" }, verificationKey, signature, pending.deviceKeyChallengeBytes,
      );
    } catch { return null; }
    if (!signatureValid) return null;
    const binding = await verifyInvitedGameKeyChallenge({
      version: "INVITED-GAME-KEY-CHALLENGE-V1", purpose: "registration", publicJwk: key.jwk,
      verifiedCeremonyChallengeBytes: pending.deviceKeyChallengeBytes,
      expectedChallengeBytes: pending.deviceKeyChallengeBytes,
    });
    if (binding?.outcome !== "matched" || binding.devicePublicKeySha256 !== key.sha256) return null;
    const verified = Object.freeze({ verified: true, context: expectedContext, inviteDigestSha256,
      issuer: expectedIssuer, actorId, publicKeySha256: key.sha256, verifiedAtMs: authorityContext.nowMs });
    verifiedKeys.set(verified, key.jwk);
    return verified;
  }

  async function verifyCredentialEnrollment(input, context) {
    const envelope = snapshot(input, ["proofEnvelope", "ceremonyId", "credentialEnvelope", "votingKeyProofEnvelope"]);
    const innerProof = envelope && snapshot(envelope.proofEnvelope,
      ["version", "inviteToken", "ceremonyId", "devicePublicJwk", "deviceProofSignatureBase64url"]);
    const deviceProof = envelope && snapshot(envelope.votingKeyProofEnvelope, ["version", "signatureBase64url"]);
    if (!envelope || !innerProof || !deviceProof || deviceProof.version !== DEVICE_PROOF_VERSION
        || typeof envelope.ceremonyId !== "string" || !ID.test(envelope.ceremonyId)
        || typeof deviceProof.signatureBase64url !== "string"
        || deviceProof.signatureBase64url !== innerProof.deviceProofSignatureBase64url
        || innerProof.ceremonyId !== envelope.ceremonyId
        || !record(envelope.credentialEnvelope) || context?.expectedIssuer !== expectedIssuer
        || !safeTime(context?.nowMs) || !safeTime(context?.sessionEpoch) || !safeTime(context?.actorEpoch)
        || !safeTime(context?.deviceKeyEpoch)) return null;
    const verifiedInvite = await verifyRegistrationProof(innerProof, {
      expectedIssuer, expectedContext, nowMs: context.nowMs,
    });
    const key = publicKeyInfo(context.devicePublicKeyJwk);
    if (!verifiedInvite || verifiedInvite.inviteDigestSha256 !== context.invitation?.inviteDigestSha256
        || verifiedInvite.actorId !== context.invitation?.actorId || verifiedInvite.issuer !== expectedIssuer
        || verifiedInvite.publicKeySha256 !== context.devicePublicKeySha256
        || !key || key.sha256 !== verifiedInvite.publicKeySha256) return null;
    const pending = await canonicalStore.readPendingRegistration(envelope.ceremonyId, context.nowMs);
    if (!pending || pending.inviteDigestSha256 !== verifiedInvite.inviteDigestSha256
        || pending.issuer !== expectedIssuer || pending.actorId !== verifiedInvite.actorId
        || pending.devicePublicKeySha256 !== verifiedInvite.publicKeySha256) return null;
    let rawWebauthn;
    try {
      rawWebauthn = await verifyWebAuthnRegistration(envelope.credentialEnvelope, Object.freeze({
        expectedIssuer, expectedActorId: verifiedInvite.actorId, expectedOrigin, expectedRpId,
        expectedChallengeBytes: new Uint8Array(pending.webauthnChallengeBytes), requireUserVerification: true,
      }));
    } catch { return null; }
    const webauthn = boundedWebauthnResult(rawWebauthn, {
      issuer: expectedIssuer, actorId: verifiedInvite.actorId, origin: expectedOrigin, rpId: expectedRpId,
      challengeBytes: pending.webauthnChallengeBytes,
    });
    if (!webauthn) return null;
    return Object.freeze({
      contractVersion: CANONICAL_ENROLLMENT_VERSION, consistency: "single-transaction",
      invitation: Object.freeze({ inviteDigestSha256: verifiedInvite.inviteDigestSha256,
        issuer: expectedIssuer, actorId: verifiedInvite.actorId, verifiedAtMs: verifiedInvite.verifiedAtMs }),
      registration: Object.freeze({ personId: context.personId, deviceId: context.deviceId,
        devicePublicKeyJwk: key.jwk, devicePublicKeySha256: key.sha256,
        sessionEpoch: context.sessionEpoch, actorEpoch: context.actorEpoch, deviceKeyEpoch: context.deviceKeyEpoch }),
      credential: Object.freeze({ credentialId: webauthn.credentialId,
        publicKeyCose: new Uint8Array(webauthn.publicKeyCose), counter: webauthn.counter,
        devicePublicKeySha256: key.sha256, sessionEpoch: context.sessionEpoch,
        actorEpoch: context.actorEpoch, deviceKeyEpoch: context.deviceKeyEpoch }),
      ceremony: Object.freeze({ ceremonyId: envelope.ceremonyId,
        webauthnChallengeBytes: new Uint8Array(pending.webauthnChallengeBytes),
        deviceKeyChallengeBytes: new Uint8Array(pending.deviceKeyChallengeBytes) }), nowMs: context.nowMs,
    });
  }

  const registrationAuthority = createInvitedRegistrationAuthority({
    db, expectedIssuer, expectedContext, now, verifyRegistrationProof, matchGameKey, allocateId,
    readVerifiedDevicePublicJwk: verified => verifiedKeys.get(verified) ?? null,
    credentialEnrollmentStore: canonicalStore, verifyCredentialEnrollment,
  });
  const verificationPorts = Object.freeze({ verifyRegistrationProof, verifyCredentialEnrollment });
  return Object.freeze({ registrationAuthority, beginRegistration: Object.freeze(beginRegistration),
    issueOwnerInvite: Object.freeze(issueOwnerInvite), verificationPorts });
}

export const invitedRegistrationLinkContract = Object.freeze({
  linkVersion: LINK_VERSION,
  begin: Object.freeze({ method: "POST", path: "/v1/invited/registration/start",
    body: Object.freeze({ version: BEGIN_VERSION, inviteToken: "43-character-base64url-secret",
      devicePublicJwk: Object.freeze({ kty: "EC", crv: "P-256", x: "base64url", y: "base64url" }) }) }),
  finish: Object.freeze({ method: "POST", path: "/v1/invited/registration",
    body: Object.freeze({ version: ENROLLMENT_VERSION, inviteToken: "same-secret", ceremonyId: "server-issued",
      devicePublicJwk: "same-public-key", deviceProofSignatureBase64url: "P-256-SHA256-signature",
      credentialEnvelope: "WebAuthn PublicKeyCredential JSON" }) }),
  login: Object.freeze({ method: "POST", path: "/v1/invited/login",
    body: "first registration response.loginCeremony plus devicePublicKeySha256 and WebAuthn assertion" }),
});
