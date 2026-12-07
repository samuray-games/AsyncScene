const LOGIN_PROOF_VERSION = "LOGIN-PROOF-V1";
const CONFIG_TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const OPAQUE_ID = /^[A-Za-z0-9_-]{16,128}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;

const PENDING_FIELDS = Object.freeze([
  "ceremonyId",
  "ceremonyDigest",
  "devicePublicKeySha256",
  "assertionBytes",
]);
const PROOF_FIELDS = Object.freeze([
  "version",
  "issuer",
  "audience",
  "proofId",
  "actorId",
  "devicePublicKeySha256",
  "issuedAtMs",
  "expiresAtMs",
  "ceremonyId",
  "ceremonyDigest",
]);
const COMMIT_FIELDS = Object.freeze([
  "outcome",
  "proofId",
  "actorId",
  "ceremonyId",
  "ceremonyDigest",
  "devicePublicKeySha256",
]);
const FIRST_COMMIT_FIELDS = Object.freeze([...COMMIT_FIELDS, "sessionId"]);

const REJECTED = Object.freeze({ outcome: "rejected" });
const UNAVAILABLE = Object.freeze({ outcome: "unavailable" });
const ALREADY_COMMITTED = Object.freeze({ outcome: "already_committed" });

function firstCommitSuccess(sessionId) {
  return Object.freeze({ outcome: "committed", sessionId });
}

function isPlainRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function snapshotExactDataFields(value, fields) {
  if (!isPlainRecord(value)) return null;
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

function hasExactDataFields(value, fields) {
  return snapshotExactDataFields(value, fields) !== null;
}

function isBoundedToken(value) {
  return typeof value === "string" && CONFIG_TOKEN.test(value);
}

function isActorId(value) {
  return typeof value === "string"
    && value.length > 0
    && value.length <= 128
    && value.trim() === value
    && !/[\u0000-\u001f\u007f]/u.test(value);
}

function validPendingCeremony(value, maxAssertionBytes) {
  if (!hasExactDataFields(value, PENDING_FIELDS)) return null;
  if (typeof value.ceremonyId !== "string" || !OPAQUE_ID.test(value.ceremonyId)
      || typeof value.ceremonyDigest !== "string" || !SHA256_HEX.test(value.ceremonyDigest)
      || typeof value.devicePublicKeySha256 !== "string"
      || !SHA256_HEX.test(value.devicePublicKeySha256)) {
    return null;
  }
  const inputBytes = value.assertionBytes;
  if (!(inputBytes instanceof Uint8Array)
      || !(inputBytes.buffer instanceof ArrayBuffer)
      || inputBytes.byteLength === 0
      || inputBytes.byteLength > maxAssertionBytes) {
    return null;
  }

  const assertionBytes = new Uint8Array(inputBytes.byteLength);
  assertionBytes.set(inputBytes);
  return Object.freeze({
    ceremonyId: value.ceremonyId,
    ceremonyDigest: value.ceremonyDigest,
    devicePublicKeySha256: value.devicePublicKeySha256,
    assertionBytes,
  });
}

function validLoginProof(proof, pending, expected, nowMs) {
  if (!hasExactDataFields(proof, PROOF_FIELDS)) return false;
  if (proof.version !== LOGIN_PROOF_VERSION
      || proof.issuer !== expected.issuer
      || proof.audience !== expected.audience
      || typeof proof.proofId !== "string" || !OPAQUE_ID.test(proof.proofId)
      || !isActorId(proof.actorId)
      || proof.devicePublicKeySha256 !== pending.devicePublicKeySha256
      || proof.ceremonyId !== pending.ceremonyId
      || proof.ceremonyDigest !== pending.ceremonyDigest
      || !Number.isSafeInteger(proof.issuedAtMs) || proof.issuedAtMs <= 0
      || !Number.isSafeInteger(proof.expiresAtMs) || proof.expiresAtMs <= proof.issuedAtMs) {
    return false;
  }
  return proof.issuedAtMs <= nowMs + expected.maxClockSkewMs
    && proof.expiresAtMs > nowMs
    && proof.expiresAtMs - proof.issuedAtMs <= expected.maxProofLifetimeMs;
}

function normalizedProof(proof) {
  return Object.freeze({
    version: proof.version,
    issuer: proof.issuer,
    audience: proof.audience,
    proofId: proof.proofId,
    actorId: proof.actorId,
    devicePublicKeySha256: proof.devicePublicKeySha256,
    issuedAtMs: proof.issuedAtMs,
    expiresAtMs: proof.expiresAtMs,
    ceremonyId: proof.ceremonyId,
    ceremonyDigest: proof.ceremonyDigest,
  });
}

function matchesCommitContext(result, proof) {
  return result.proofId === proof.proofId
    && result.actorId === proof.actorId
    && result.ceremonyId === proof.ceremonyId
    && result.ceremonyDigest === proof.ceremonyDigest
    && result.devicePublicKeySha256 === proof.devicePublicKeySha256;
}

function confirmsFirstCommit(result, proof) {
  const snapshot = snapshotExactDataFields(result, FIRST_COMMIT_FIELDS);
  if (snapshot === null
      || snapshot.outcome !== "committed"
      || typeof snapshot.sessionId !== "string"
      || !OPAQUE_ID.test(snapshot.sessionId)
      || !matchesCommitContext(snapshot, proof)) {
    return null;
  }
  return snapshot.sessionId;
}

function confirmsReplay(result, proof) {
  const snapshot = snapshotExactDataFields(result, COMMIT_FIELDS);
  return snapshot !== null
    && snapshot.outcome === "replayed"
    && matchesCommitContext(snapshot, proof);
}

/**
 * Create a receiving adapter for the fixed LOGIN-PROOF-V1 internal port.
 *
 * authBinding.finishInvitedLoginV1 must be a trusted private service binding,
 * not a URL or public fetch adapter. It receives the server ceremony ID and
 * bounded assertion bytes, loads the pending challenge from its trusted state,
 * verifies the authenticated WebAuthn challenge, and derives the returned
 * device-key digest from those verified bytes (never from a supplied digest).
 * It returns the exact LOGIN-PROOF-V1 record, with a proofId stable for a
 * verified ceremony. This module validates that record; it is not the issuer
 * or a WebAuthn verifier.
 *
 * gameplayAuthority.commitVerifiedInviteLoginV1 must atomically recheck current
 * security/device state, consume proofId once, and create at most one durable
 * gameplay session. A first durable commit returns the exact existing proof,
 * actor, ceremony and device matches plus one bounded opaque sessionId. A
 * same-proof replay returns the exact replay receipt without sessionId. This
 * adapter forwards only { outcome: "committed", sessionId } to its trusted
 * in-process caller for a first commit, or { outcome: "already_committed" }
 * for replay; it never returns proof, actor, device or ceremony evidence.
 */
export function createInviteAuthBinding({
  authBinding,
  gameplayAuthority,
  issuer,
  audience,
  maxAssertionBytes,
  maxProofLifetimeMs,
  maxClockSkewMs,
  now,
} = {}) {
  if (!isPlainRecord(authBinding)
      || typeof authBinding.finishInvitedLoginV1 !== "function") {
    throw new TypeError("The trusted private finishInvitedLoginV1 binding is required");
  }
  if (!isPlainRecord(gameplayAuthority)
      || typeof gameplayAuthority.commitVerifiedInviteLoginV1 !== "function") {
    throw new TypeError("The trusted atomic gameplay session authority is required");
  }
  if (!isBoundedToken(issuer) || !isBoundedToken(audience)) {
    throw new TypeError("Fixed LOGIN-PROOF-V1 issuer and audience are required");
  }
  if (!Number.isSafeInteger(maxAssertionBytes) || maxAssertionBytes <= 0
      || !Number.isSafeInteger(maxProofLifetimeMs) || maxProofLifetimeMs <= 0
      || !Number.isSafeInteger(maxClockSkewMs) || maxClockSkewMs <= 0) {
    throw new TypeError("Assertion, proof lifetime, and clock-skew bounds are required");
  }
  if (typeof now !== "function") {
    throw new TypeError("An injected clock is required");
  }

  const expected = Object.freeze({
    issuer,
    audience,
    maxProofLifetimeMs,
    maxClockSkewMs,
  });
  const callAuthBinding = authBinding.finishInvitedLoginV1.bind(authBinding);
  const commitSession = gameplayAuthority.commitVerifiedInviteLoginV1.bind(gameplayAuthority);

  return async function finishInvitedLoginV1(pendingCeremony) {
    let pending;
    try {
      pending = validPendingCeremony(pendingCeremony, maxAssertionBytes);
    } catch {
      return REJECTED;
    }
    if (!pending) return REJECTED;

    let loginProof;
    try {
      loginProof = await callAuthBinding(Object.freeze({
        version: LOGIN_PROOF_VERSION,
        ceremonyId: pending.ceremonyId,
        assertionBytes: pending.assertionBytes,
      }));
    } catch {
      return UNAVAILABLE;
    }

    let nowMs;
    try {
      nowMs = now();
    } catch {
      return UNAVAILABLE;
    }
    if (!Number.isSafeInteger(nowMs) || nowMs < 0
        || !validLoginProof(loginProof, pending, expected, nowMs)) {
      return REJECTED;
    }

    const proof = normalizedProof(loginProof);
    let commitResult;
    try {
      commitResult = await commitSession(proof);
    } catch {
      return UNAVAILABLE;
    }
    try {
      const committedSessionId = confirmsFirstCommit(commitResult, proof);
      if (committedSessionId !== null) {
        return firstCommitSuccess(committedSessionId);
      }
      if (confirmsReplay(commitResult, proof)) return ALREADY_COMMITTED;
    } catch {
      return UNAVAILABLE;
    }
    return UNAVAILABLE;
  };
}
