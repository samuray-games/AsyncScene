import { createHash, createPublicKey, randomBytes } from "node:crypto";
import { verifyAuthenticationResponse } from "@simplewebauthn/server";
import {
  COSEALG,
  decodeCredentialPublicKey,
} from "@simplewebauthn/server/helpers";

const VERSION = "LOGIN-PROOF-V1";
const OPAQUE_ID = /^[A-Za-z0-9_-]{16,128}$/u;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const SHA256_HEX = /^[0-9a-f]{64}$/u;
const BASE64URL = /^[A-Za-z0-9_-]+$/u;
const PROOF_FIELDS = Object.freeze([
  "version", "issuer", "audience", "proofId", "actorId",
  "devicePublicKeySha256", "issuedAtMs", "expiresAtMs", "ceremonyId", "ceremonyDigest",
]);
const INPUT_FIELDS = Object.freeze(["version", "ceremonyId", "assertionBytes"]);
const CEREMONY_FIELDS = Object.freeze([
  "ceremonyId", "challenge", "ceremonyDigest", "expiresAtMs", "consumedAtMs",
]);
const CREDENTIAL_FIELDS = Object.freeze([
  "credentialId", "actorId", "publicKey", "counter", "transports", "active",
]);
const TRANSPORTS = new Set(["ble", "cable", "hybrid", "internal", "nfc", "smart-card", "usb"]);
const REJECTED = Object.freeze({ outcome: "rejected" });
const UNAVAILABLE = Object.freeze({ outcome: "unavailable" });

function isRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactSnapshot(value, fields) {
  if (!isRecord(value)) return null;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== fields.length
      || keys.some(key => typeof key !== "string" || !fields.includes(key))) return null;
  const snapshot = Object.create(null);
  for (const field of fields) {
    const descriptor = Object.getOwnPropertyDescriptor(value, field);
    if (!descriptor || !Object.hasOwn(descriptor, "value")
        || descriptor.get !== undefined || descriptor.set !== undefined) return null;
    Object.defineProperty(snapshot, field, { value: descriptor.value, enumerable: true });
  }
  return Object.freeze(snapshot);
}

function token(value) {
  return typeof value === "string" && TOKEN.test(value);
}

function validCredentialIdentifier(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 2048;
}

function validOrigin(origin, rpId) {
  if (typeof origin !== "string" || origin.length > 512
      || typeof rpId !== "string" || rpId.length < 1 || rpId.length > 253
      || rpId !== rpId.toLowerCase()) return false;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === "https:"
      && parsed.origin === origin
      && parsed.username === ""
      && parsed.password === ""
      && parsed.pathname === "/"
      && parsed.search === ""
      && parsed.hash === ""
      && parsed.hostname.toLowerCase() === rpId;
  } catch {
    return false;
  }
}

function bytes(value) {
  return value instanceof Uint8Array
    && value.buffer instanceof ArrayBuffer
    && value.byteLength > 0;
}

function decodeBase64url(value) {
  if (typeof value !== "string" || !BASE64URL.test(value)) throw new TypeError("invalid assertion encoding");
  const decoded = Buffer.from(value, "base64url");
  if (decoded.toString("base64url") !== value) throw new TypeError("non-canonical assertion encoding");
  return decoded;
}

function validInput(value, maxAssertionBytes) {
  const input = exactSnapshot(value, INPUT_FIELDS);
  if (!input || input.version !== VERSION || !OPAQUE_ID.test(input.ceremonyId)
      || !bytes(input.assertionBytes) || input.assertionBytes.byteLength > maxAssertionBytes) return null;
  const assertionBytes = new Uint8Array(input.assertionBytes.byteLength);
  assertionBytes.set(input.assertionBytes);
  return Object.freeze({ version: input.version, ceremonyId: input.ceremonyId, assertionBytes });
}

function parseAssertion(assertionBytes) {
  let assertion;
  try {
    assertion = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(assertionBytes));
  } catch {
    return null;
  }
  if (!isRecord(assertion)) return null;
  const allowed = new Set([
    "id", "rawId", "response", "type", "clientExtensionResults", "authenticatorAttachment", "transports",
  ]);
  if (Reflect.ownKeys(assertion).some(key => typeof key !== "string" || !allowed.has(key))
      || !validCredentialIdentifier(assertion.id)
      || assertion.rawId !== assertion.id
      || assertion.type !== "public-key"
      || assertion.authenticatorAttachment !== undefined
        && !["cross-platform", "platform"].includes(assertion.authenticatorAttachment)
      || assertion.transports !== undefined
        && (!Array.isArray(assertion.transports)
          || assertion.transports.some(item => !TRANSPORTS.has(item)))) return null;
  if (!isRecord(assertion.clientExtensionResults)) return null;
  if (!isRecord(assertion.response)) return null;
  const responseKeys = Reflect.ownKeys(assertion.response);
  const responseAllowed = new Set(["authenticatorData", "clientDataJSON", "signature", "userHandle"]);
  if (responseKeys.some(key => typeof key !== "string" || !responseAllowed.has(key))
      || !["authenticatorData", "clientDataJSON", "signature"].every(key =>
        typeof assertion.response[key] === "string")
      || assertion.response.userHandle !== undefined
        && assertion.response.userHandle !== null
        && typeof assertion.response.userHandle !== "string") return null;
  try {
    for (const field of ["authenticatorData", "clientDataJSON", "signature"]) {
      decodeBase64url(assertion.response[field]);
    }
    if (typeof assertion.response.userHandle === "string") decodeBase64url(assertion.response.userHandle);
  } catch {
    return null;
  }
  return assertion;
}

function validCeremony(value, ceremonyId, nowMs) {
  const ceremony = exactSnapshot(value, CEREMONY_FIELDS);
  if (!ceremony || ceremony.ceremonyId !== ceremonyId
      || typeof ceremony.challenge !== "string" || !BASE64URL.test(ceremony.challenge)
      || !SHA256_HEX.test(ceremony.ceremonyDigest)
      || !Number.isSafeInteger(ceremony.expiresAtMs) || ceremony.expiresAtMs <= nowMs
      || ceremony.consumedAtMs !== null
        && (!Number.isSafeInteger(ceremony.consumedAtMs) || ceremony.consumedAtMs < 0)) return null;
  return ceremony;
}

function validCredential(value, credentialId) {
  const credential = exactSnapshot(value, CREDENTIAL_FIELDS);
  if (!credential || credential.credentialId !== credentialId
      || !validCredentialIdentifier(credential.credentialId)
      || !OPAQUE_ID.test(credential.actorId)
      || !bytes(credential.publicKey) || credential.publicKey.byteLength > 8192
      || !Number.isSafeInteger(credential.counter) || credential.counter < 0
      || credential.active !== true
      || !Array.isArray(credential.transports)
      || credential.transports.some(item => !TRANSPORTS.has(item))) return null;
  const publicKey = new Uint8Array(credential.publicKey.byteLength);
  publicKey.set(credential.publicKey);
  return Object.freeze({ ...credential, publicKey });
}

function publicKeyDigest(publicKey) {
  const cose = decodeCredentialPublicKey(publicKey);
  if (cose.get(1) !== 2
      || cose.get(3) !== COSEALG.ES256
      || cose.get(-1) !== 1) throw new TypeError("unsupported credential key");
  const x = cose.get(-2);
  const y = cose.get(-3);
  if (!(x instanceof Uint8Array) || x.byteLength !== 32
      || !(y instanceof Uint8Array) || y.byteLength !== 32) throw new TypeError("invalid credential key");
  const jwk = {
    kty: "EC",
    crv: "P-256",
    x: Buffer.from(x).toString("base64url"),
    y: Buffer.from(y).toString("base64url"),
  };
  const spki = createPublicKey({ key: jwk, format: "jwk" }).export({ type: "spki", format: "der" });
  return createHash("sha256").update(spki).digest("hex");
}

function validProof(value, expected, context, nowMs) {
  const proof = exactSnapshot(value, PROOF_FIELDS);
  if (!proof || proof.version !== VERSION || proof.issuer !== expected.issuer
      || proof.audience !== expected.audience || !OPAQUE_ID.test(proof.proofId)
      || proof.actorId !== context.actorId
      || proof.devicePublicKeySha256 !== context.devicePublicKeySha256
      || proof.ceremonyId !== context.ceremonyId
      || proof.ceremonyDigest !== context.ceremonyDigest
      || !Number.isSafeInteger(proof.issuedAtMs) || proof.issuedAtMs <= 0
      || !Number.isSafeInteger(proof.expiresAtMs) || proof.expiresAtMs <= proof.issuedAtMs
      || proof.issuedAtMs > nowMs || proof.expiresAtMs <= nowMs
      || proof.expiresAtMs - proof.issuedAtMs > expected.maxProofLifetimeMs) return null;
  return Object.freeze({ ...proof });
}

function proofId() {
  return randomBytes(24).toString("base64url");
}

/**
 * Create the private LOGIN-PROOF-V1 issuer used behind invite-auth-binding.mjs.
 *
 * store.readLoginState({ ceremonyId, credentialId, assertionSha256 }) must return
 * exactly { ceremony, credential, existingProof }. Ceremony has exactly
 * { ceremonyId, challenge, ceremonyDigest, expiresAtMs, consumedAtMs }; credential
 * has exactly { credentialId, actorId, publicKey, counter, transports, active }.
 * Both records come from server-owned state. existingProof is null or the exact
 * LOGIN-PROOF-V1 record persisted for this ceremony only when its stored
 * assertion hash exactly equals the supplied hash. The verifier validates that
 * proof against the current trusted credential before returning the same ID.
 *
 * store.commitVerifiedLoginV1({ proof, assertionSha256, expectedCeremony,
 * expectedCredential, nowMs }) receives expectedCeremony with the exact shape
 * above and expectedCredential with exactly { credentialId, actorId,
 * devicePublicKeySha256, publicKey, counter, newCounter }. It must re-read and atomically compare the current
 * server-owned ceremony/challenge and active credential/key/counter, consume the
 * ceremony, advance the counter, and persist one proof. It returns exactly
 * { outcome: "issued" | "replayed" | "rejected", proof }; "issued" uses the
 * proposed proof, "replayed" returns the one persisted same-assertion proof,
 * and "rejected" has proof: null. The ceremony ID is unique in the proof store.
 * A conflicting retry, stale state, disabled credential, or partial write must
 * fail closed and roll back. These are trusted private store-port requirements,
 * not implemented production persistence. This module never treats request
 * fields as identity, challenge, origin, RP ID, credential key/counter, issuer
 * or audience.
 */
export function createInvitedLoginProofVerifier({
  store,
  issuer,
  audience,
  expectedOrigin,
  expectedRPID,
  proofLifetimeMs,
  maxProofLifetimeMs,
  maxAssertionBytes,
  now,
} = {}) {
  if (store === null || typeof store !== "object" || Array.isArray(store)
      || typeof store.readLoginState !== "function"
      || typeof store.commitVerifiedLoginV1 !== "function") {
    throw new TypeError("The trusted atomic invited-login store is required");
  }
  if (!token(issuer) || !token(audience)) throw new TypeError("Fixed LOGIN-PROOF-V1 issuer and audience are required");
  if (!validOrigin(expectedOrigin, expectedRPID)) throw new TypeError("Trusted WebAuthn origin and RP ID are required");
  if (!Number.isSafeInteger(proofLifetimeMs) || proofLifetimeMs <= 0
      || !Number.isSafeInteger(maxProofLifetimeMs) || maxProofLifetimeMs <= 0
      || proofLifetimeMs > maxProofLifetimeMs
      || !Number.isSafeInteger(maxAssertionBytes) || maxAssertionBytes <= 0
      || typeof now !== "function") {
    throw new TypeError("Proof lifetime, assertion bound, and server clock are required");
  }

  const expected = Object.freeze({ issuer, audience, expectedOrigin, expectedRPID, proofLifetimeMs, maxProofLifetimeMs });
  const readLoginState = store.readLoginState.bind(store);
  const commitVerifiedLogin = store.commitVerifiedLoginV1.bind(store);

  async function finishInvitedLoginV1(value) {
    let input;
    try { input = validInput(value, maxAssertionBytes); }
    catch { return REJECTED; }
    if (!input) return REJECTED;

    let nowMs;
    try { nowMs = now(); }
    catch { return UNAVAILABLE; }
    if (!Number.isSafeInteger(nowMs) || nowMs <= 0) return UNAVAILABLE;

    let assertion;
    try { assertion = parseAssertion(input.assertionBytes); }
    catch { return REJECTED; }
    if (!assertion) return REJECTED;

    const assertionSha256 = createHash("sha256").update(input.assertionBytes).digest("hex");
    let state;
    try {
      state = await readLoginState({
        ceremonyId: input.ceremonyId,
        credentialId: assertion.id,
        assertionSha256,
      });
    } catch {
      return UNAVAILABLE;
    }
    const pair = exactSnapshot(state, ["ceremony", "credential", "existingProof"]);
    if (!pair) return state === null ? REJECTED : UNAVAILABLE;
    const ceremony = validCeremony(pair.ceremony, input.ceremonyId, nowMs);
    const credential = validCredential(pair.credential, assertion.id);
    if (!ceremony || !credential) return REJECTED;

    let keyDigest;
    try { keyDigest = publicKeyDigest(credential.publicKey); }
    catch { return REJECTED; }

    if (pair.existingProof !== null) {
      const replay = validProof(pair.existingProof, expected, {
        actorId: credential.actorId,
        devicePublicKeySha256: keyDigest,
        ceremonyId: ceremony.ceremonyId,
        ceremonyDigest: ceremony.ceremonyDigest,
      }, nowMs);
      if (!replay || ceremony.consumedAtMs === null) return UNAVAILABLE;
      return replay;
    }
    if (ceremony.consumedAtMs !== null) return REJECTED;

    let verified;
    try {
      verified = await verifyAuthenticationResponse({
        response: assertion,
        expectedChallenge: ceremony.challenge,
        expectedOrigin: expected.expectedOrigin,
        expectedRPID: expected.expectedRPID,
        expectedType: "webauthn.get",
        requireUserVerification: true,
        credential: {
          id: credential.credentialId,
          publicKey: credential.publicKey,
          counter: credential.counter,
          transports: credential.transports,
        },
      });
    } catch {
      return REJECTED;
    }
    const info = verified?.authenticationInfo;
    if (verified?.verified !== true || info?.userVerified !== true
        || info.credentialID !== credential.credentialId
        || info.origin !== expected.expectedOrigin || info.rpID !== expected.expectedRPID
        || !Number.isSafeInteger(info.newCounter) || info.newCounter < 0
        || credential.counter !== 0 && info.newCounter <= credential.counter) return REJECTED;

    let issuedAtMs;
    let expiresAtMs;
    try {
      issuedAtMs = now();
      expiresAtMs = issuedAtMs + expected.proofLifetimeMs;
    } catch {
      return UNAVAILABLE;
    }
    if (!Number.isSafeInteger(issuedAtMs) || issuedAtMs <= 0
        || issuedAtMs > nowMs || !Number.isSafeInteger(expiresAtMs) || expiresAtMs <= issuedAtMs) return UNAVAILABLE;

    const proof = Object.freeze({
      version: VERSION,
      issuer: expected.issuer,
      audience: expected.audience,
      proofId: proofId(),
      actorId: credential.actorId,
      devicePublicKeySha256: keyDigest,
      issuedAtMs,
      expiresAtMs,
      ceremonyId: ceremony.ceremonyId,
      ceremonyDigest: ceremony.ceremonyDigest,
    });
    let result;
    try {
      result = await commitVerifiedLogin(Object.freeze({
        proof,
        assertionSha256,
        expectedCeremony: ceremony,
        expectedCredential: Object.freeze({
          credentialId: credential.credentialId,
          actorId: credential.actorId,
          devicePublicKeySha256: keyDigest,
          publicKey: new Uint8Array(credential.publicKey),
          counter: credential.counter,
          newCounter: info.newCounter,
        }),
        nowMs: issuedAtMs,
      }));
    } catch {
      return UNAVAILABLE;
    }

    const outcome = exactSnapshot(result, ["outcome", "proof"]);
    if (!outcome || !["issued", "replayed", "rejected"].includes(outcome.outcome)) return UNAVAILABLE;
    if (outcome.outcome === "rejected") return REJECTED;
    const persistedProof = validProof(outcome.proof, expected, {
      actorId: credential.actorId,
      devicePublicKeySha256: keyDigest,
      ceremonyId: ceremony.ceremonyId,
      ceremonyDigest: ceremony.ceremonyDigest,
    }, issuedAtMs);
    if (!persistedProof || outcome.outcome === "issued" && persistedProof.proofId !== proof.proofId) return UNAVAILABLE;
    return persistedProof;
  }

  return Object.freeze({ finishInvitedLoginV1 });
}
