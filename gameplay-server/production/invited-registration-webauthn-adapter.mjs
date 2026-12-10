import { verifyRegistrationResponse } from "@simplewebauthn/server";
import { createInvitedRegistrationLinkAuthority } from "./invited-registration-link-authority.mjs";

const ISSUER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const ACTOR_ID = /^invite_[0-9a-f]{64}$/u;
const CREDENTIAL_ID = /^[A-Za-z0-9_-]{16,1024}$/u;

function isRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function canonicalHttpsOrigin(value) {
  if (typeof value !== "string") return false;
  try {
    const origin = new URL(value);
    return origin.protocol === "https:" && origin.origin === value
      && origin.username === "" && origin.password === "";
  } catch { return false; }
}

function challengeBytes(value) {
  if (!(value instanceof Uint8Array) || value.byteLength !== 32
      || (typeof SharedArrayBuffer !== "undefined" && value.buffer instanceof SharedArrayBuffer)) return null;
  return new Uint8Array(value);
}

function validContext(value) {
  if (!isRecord(value)) return null;
  const expectedFields = ["expectedIssuer", "expectedActorId", "expectedOrigin", "expectedRpId",
    "expectedChallengeBytes", "requireUserVerification"];
  const keys = Reflect.ownKeys(value);
  if (keys.length !== expectedFields.length
      || keys.some(key => typeof key !== "string" || !expectedFields.includes(key))) return null;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (expectedFields.some(field => !Object.hasOwn(descriptors[field], "value"))) return null;

  const context = Object.fromEntries(expectedFields.map(field => [field, descriptors[field].value]));
  const challenge = challengeBytes(context.expectedChallengeBytes);
  if (typeof context.expectedIssuer !== "string" || !ISSUER.test(context.expectedIssuer)
      || typeof context.expectedActorId !== "string" || !ACTOR_ID.test(context.expectedActorId)
      || !canonicalHttpsOrigin(context.expectedOrigin)
      || typeof context.expectedRpId !== "string"
      || !/^[A-Za-z0-9.-]{1,253}$/u.test(context.expectedRpId)
      || !(new URL(context.expectedOrigin).hostname.toLowerCase() === context.expectedRpId.toLowerCase()
        || new URL(context.expectedOrigin).hostname.toLowerCase().endsWith(`.${context.expectedRpId.toLowerCase()}`))
      || context.requireUserVerification !== true || !challenge) return null;
  return Object.freeze({ ...context, expectedChallengeBytes: challenge });
}

function canonicalCredentialId(value) {
  if (typeof value !== "string" || !CREDENTIAL_ID.test(value)) return false;
  try {
    const bytes = Buffer.from(value, "base64url");
    return bytes.byteLength > 0 && bytes.toString("base64url") === value;
  } catch { return false; }
}

/**
 * Creates the verifier port used by invited-registration-link-authority.
 * The only trust inputs are the authority's server-owned issuer, actor, origin,
 * RP ID, and stored challenge. The browser response contributes no such values.
 */
export function createInvitedRegistrationWebAuthnVerifier() {
  return async function verifyWebAuthnRegistration(credentialEnvelope, untrustedContext) {
    const context = validContext(untrustedContext);
    if (!context || !isRecord(credentialEnvelope)) return null;
    try {
      // SimpleWebAuthn compares clientDataJSON.challenge to this canonical
      // unpadded base64url representation of the stored challenge bytes.
      const expectedChallenge = Buffer.from(context.expectedChallengeBytes).toString("base64url");
      const result = await verifyRegistrationResponse({
        response: credentialEnvelope,
        expectedChallenge,
        expectedOrigin: context.expectedOrigin,
        expectedRPID: context.expectedRpId,
        requireUserVerification: true,
      });
      if (result?.verified !== true) return null;
      const info = result.registrationInfo;
      const credential = info?.credential;
      if (!info || info.credentialType !== "public-key" || info.userVerified !== true
          || info.origin !== context.expectedOrigin || info.rpID !== context.expectedRpId
          || !credential || !canonicalCredentialId(credential.id)
          || !(credential.publicKey instanceof Uint8Array) || credential.publicKey.byteLength === 0
          || credential.publicKey.byteLength > 8192
          || !Number.isSafeInteger(credential.counter) || credential.counter < 0) return null;

      // The library does not return the checked challenge; retain only the
      // stored bytes whose canonical encoding it just verified.
      return Object.freeze({
        verified: true,
        issuer: context.expectedIssuer,
        actorId: context.expectedActorId,
        origin: info.origin,
        rpId: info.rpID,
        userVerified: info.userVerified,
        credentialId: credential.id,
        publicKeyCose: new Uint8Array(credential.publicKey),
        counter: credential.counter,
        challengeBytes: new Uint8Array(context.expectedChallengeBytes),
      });
    } catch {
      return null;
    }
  };
}

/**
 * Explicit Node/server-only construction path. The existing Worker and HTTP
 * adapter do not import this module, so deployment remains disabled by default.
 */
export function createInvitedRegistrationLinkAuthorityWithSimpleWebAuthn(options) {
  if (!isRecord(options) || Object.hasOwn(options, "verifyWebAuthnRegistration")) {
    throw new TypeError("Use the server-owned SimpleWebAuthn verifier factory");
  }
  return createInvitedRegistrationLinkAuthority({
    ...options,
    verifyWebAuthnRegistration: createInvitedRegistrationWebAuthnVerifier(),
  });
}
