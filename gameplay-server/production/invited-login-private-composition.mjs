import { createInvitedLoginProofVerifier } from "./invited-login-proof-verifier.mjs";
import { createInvitedLoginD1Store } from "./invited-login-d1-store.mjs";
import { createInviteAuthBinding } from "./invite-auth-binding.mjs";
import { createInviteLoginCommitAuthority } from "./invited-login-commit-authority.mjs";

const LOGIN_PROOF_VERSION = "LOGIN-PROOF-V1";
const OPAQUE_ID = /^[A-Za-z0-9_-]{16,128}$/u;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const SHA256_HEX = /^[0-9a-f]{64}$/u;
const PROOF_FIELDS = Object.freeze([
  "version", "issuer", "audience", "proofId", "actorId",
  "devicePublicKeySha256", "issuedAtMs", "expiresAtMs", "ceremonyId", "ceremonyDigest",
]);
const REJECTED = Object.freeze({ outcome: "rejected", proof: null });
const UNAVAILABLE = Object.freeze({ outcome: "unavailable", proof: null });

function isPlainRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function snapshotExactDataFields(value, fields) {
  if (!isPlainRecord(value)) return null;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== fields.length
      || keys.some(key => typeof key !== "string" || !fields.includes(key))) return null;

  const copy = Object.create(null);
  for (const field of fields) {
    const descriptor = Object.getOwnPropertyDescriptor(value, field);
    if (!descriptor || !Object.hasOwn(descriptor, "value")
        || descriptor.get !== undefined || descriptor.set !== undefined) return null;
    Object.defineProperty(copy, field, { value: descriptor.value, enumerable: true });
  }
  return Object.freeze(copy);
}

function validD1Binding(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && typeof value.prepare === "function" && typeof value.batch === "function";
}

function validStoredProof(value, proofId, config, nowMs) {
  const proof = snapshotExactDataFields(value, PROOF_FIELDS);
  if (!proof || proof.version !== LOGIN_PROOF_VERSION
      || proof.issuer !== config.issuer || proof.audience !== config.audience
      || proof.proofId !== proofId || !OPAQUE_ID.test(proof.proofId)
      || !OPAQUE_ID.test(proof.actorId)
      || !SHA256_HEX.test(proof.devicePublicKeySha256)
      || !OPAQUE_ID.test(proof.ceremonyId)
      || !SHA256_HEX.test(proof.ceremonyDigest)
      || !Number.isSafeInteger(proof.issuedAtMs) || proof.issuedAtMs <= 0
      || !Number.isSafeInteger(proof.expiresAtMs) || proof.expiresAtMs <= proof.issuedAtMs
      || proof.issuedAtMs > nowMs + config.maxClockSkewMs
      || proof.expiresAtMs <= nowMs
      || proof.expiresAtMs - proof.issuedAtMs > config.maxProofLifetimeMs) return null;
  return proof;
}

/**
 * Compose the existing verifier, private auth binding, and gameplay commit
 * authority. This module exposes only the private finish operation; it does
 * not expose the verifier, D1 store, or proof-reader port to a Worker route.
 *
 * proofDb and gameplayDb are explicit server-owned bindings. This source
 * neither infers that they are the same D1 nor grants approval to isolate them
 * in production. A future server composition must bind the approved stores
 * and keep this port server-only.
 */
export function createInvitedLoginPrivateComposition({
  proofDb,
  gameplayDb,
  issuer,
  audience,
  expectedOrigin,
  expectedRPID,
  apiOrigin,
  proofLifetimeMs,
  maxProofLifetimeMs,
  maxAssertionBytes,
  maxClockSkewMs,
  sessionLifetimeMs,
  now = () => Date.now(),
  allocateSessionId,
  cryptoProvider = globalThis.crypto,
} = {}) {
  if (!validD1Binding(proofDb) || !validD1Binding(gameplayDb)) {
    throw new TypeError("Explicit trusted proof and gameplay D1 bindings are required");
  }
  if (!TOKEN.test(issuer) || !TOKEN.test(audience)) {
    throw new TypeError("Fixed LOGIN-PROOF-V1 issuer and audience are required");
  }
  if (typeof now !== "function") throw new TypeError("A server clock is required");

  const config = Object.freeze({
    issuer,
    audience,
    maxClockSkewMs,
    maxProofLifetimeMs,
  });
  const proofStore = createInvitedLoginD1Store({ db: proofDb, issuer });
  const proofVerifier = createInvitedLoginProofVerifier({
    store: proofStore,
    issuer,
    audience,
    expectedOrigin,
    expectedRPID,
    proofLifetimeMs,
    maxProofLifetimeMs,
    maxAssertionBytes,
    now,
  });

  const authBinding = Object.freeze({
    async finishInvitedLoginV1(pendingCeremony) {
      let result;
      try {
        result = await proofVerifier.finishInvitedLoginV1(pendingCeremony);
      } catch {
        throw new Error("Private proof issuer unavailable");
      }
      if (result?.outcome === "unavailable" && result?.proof === null) {
        throw new Error("Private proof issuer unavailable");
      }
      if (result?.outcome === "rejected" && result?.proof === null) return null;
      return result;
    },
  });

  async function verifyPrivateProof(proofId) {
    if (typeof proofId !== "string" || !OPAQUE_ID.test(proofId)) return null;
    const stored = await proofStore.readPrivateProofByIdV1(proofId);
    let nowMs;
    try {
      nowMs = now();
    } catch {
      throw new Error("Private proof verification clock unavailable");
    }
    if (!Number.isSafeInteger(nowMs) || nowMs < 0) {
      throw new Error("Private proof verification clock unavailable");
    }
    return validStoredProof(stored, proofId, config, nowMs);
  }

  const gameplayAuthority = createInviteLoginCommitAuthority({
    db: gameplayDb,
    verifyPrivateProof,
    issuer,
    audience,
    maxProofLifetimeMs,
    maxClockSkewMs,
    apiOrigin,
    sessionLifetimeMs,
    now,
    allocateSessionId,
    cryptoProvider,
  });
  const finishInvitedLoginV1 = createInviteAuthBinding({
    authBinding,
    gameplayAuthority,
    issuer,
    audience,
    maxAssertionBytes,
    maxProofLifetimeMs,
    maxClockSkewMs,
    now,
  });

  return Object.freeze({ finishInvitedLoginV1 });
}
