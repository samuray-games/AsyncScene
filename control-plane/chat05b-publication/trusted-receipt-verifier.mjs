import {
  REPOSITORY,
  PULL_REQUEST_NUMBER,
  SCOPE_ID,
  TRUSTED_AUTHORITY_ISSUER,
  digestRequest,
  stableStringify
} from "./authority.mjs";

export const RECEIPT_DOMAIN = "asynchronia.chat05b.publisher-receipt.v1\n";
export const MAX_RECEIPT_AGE_MS = 15 * 60 * 1000;
const OPERATIONS = Object.freeze([
  "reserve",
  "begin-publish",
  "mark-ambiguous",
  "acknowledge-publish",
  "invalidate"
]);
const BASE_PAYLOAD_KEYS = Object.freeze([
  "version", "scopeId", "repository", "pullRequestNumber", "operation",
  "requestDigest", "signerId", "keyId", "purpose", "issuedAtMs",
  "expiresAtMs", "proof"
]);
const REQUEST_KEYS = Object.freeze({
  reserve: [
    "scopeId", "repository", "pullRequestNumber", "taskId", "commandId",
    "reservationId", "successorId", "expectedGeneration", "writePaths",
    "changedPaths", "baseSha", "headSha", "mainSha", "pullRequestBaseSha",
    "pullRequestHeadSha", "pullRequestState", "pullRequestHeadRepository",
    "stableReadDigests", "sourceCheckpointDigest", "checkpointReceiptId",
    "target", "permittedOperation", "expiresAtMs"
  ],
  "begin-publish": [
    "commandId", "reservationId", "operationId", "expectedGeneration",
    "baseSha", "headSha", "targetWorkerId", "targetDatabaseId",
    "artifactDigest", "changedPaths"
  ],
  "mark-ambiguous": ["commandId", "operationId", "reservationId", "expectedGeneration"],
  "acknowledge-publish": ["commandId", "operationId", "reservationId", "expectedGeneration"],
  invalidate: ["commandId", "reservationId", "expectedGeneration", "reason"]
});
const PROOF_KEYS = Object.freeze({
  reserve: [
    "evidenceId", "scopeId", "repository", "pullRequestNumber", "taskId",
    "baseSha", "headSha", "writePaths", "changedPaths", "stableReadDigests",
    "sourceCheckpointDigest", "checkpointReceiptId", "target", "permittedOperation",
    "expiresAtMs", "historicalClaimPreserved", "r56Disposition", "r56EvidenceId",
    "ownerAuthorizationId", "successionDecisionId", "preservationReceiptId",
    "writerExclusionReceiptId", "sourceProofId"
  ],
  "begin-publish": [
    "evidenceId", "publisherAdmissionId", "writerExclusionReceiptId",
    "reservationId", "generation", "operationId", "artifactDigest",
    "targetWorkerId", "targetDatabaseId", "baseSha", "headSha", "changedPaths"
  ],
  "mark-ambiguous": ["evidenceId", "operationId", "generation", "ambiguityReceiptId"],
  "acknowledge-publish": [
    "evidenceId", "operationId", "generation", "artifactDigest",
    "targetWorkerId", "targetDatabaseId", "baseSha", "headSha", "outcome"
  ],
  invalidate: ["evidenceId", "reservationId", "generation", "invalidationDecisionId"]
});
const SHA256 = /^[0-9a-f]{64}$/;
const B64URL = /^[A-Za-z0-9_-]{86}$/;

function plainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function exactKeys(value, expected) {
  if (!plainObject(value)) return false;
  const actual = Object.keys(value).sort();
  const sorted = [...expected].sort();
  return actual.length === sorted.length && actual.every((key, i) => key === sorted[i]);
}
function validJson(value, seen = new Set()) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "object" || seen.has(value)) return false;
  seen.add(value);
  let ok;
  if (Array.isArray(value)) ok = value.every((item) => validJson(item, seen));
  else if (plainObject(value)) ok = Object.keys(value).every((key) => validJson(value[key], seen));
  else ok = false;
  seen.delete(value);
  return ok;
}
function snapshot(value) {
  if (!validJson(value)) throw new TypeError("not plain JSON");
  return JSON.parse(JSON.stringify(value));
}
function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
function safeTime(value) {
  return Number.isSafeInteger(value) && value >= 0;
}
function requestShapeIsValid(operation, request) {
  if (!OPERATIONS.includes(operation) || !exactKeys(request, REQUEST_KEYS[operation])) return false;
  // The fixed scope/repository/PR are explicit request fields only for acquisition.
  // Later transition requests are scoped by the reservation and the signed payload.
  return operation !== "reserve" ||
    (request.scopeId === SCOPE_ID &&
     request.repository === REPOSITORY &&
     request.pullRequestNumber === PULL_REQUEST_NUMBER);
}
function proofShapeIsValid(operation, proof) {
  if (operation === "acknowledge-publish" && plainObject(proof) &&
      proof.outcome === "deployed") {
    return exactKeys(proof, [...PROOF_KEYS[operation], "deploymentVersionId"]);
  }
  return exactKeys(proof, PROOF_KEYS[operation]);
}
function nonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0;
}
function sameJson(left, right) {
  try { return stableStringify(left) === stableStringify(right); }
  catch { return false; }
}
function proofClaimsValid(operation, proof, request) {
  if (!nonEmpty(proof.evidenceId)) return false;
  if (operation === "reserve") {
    return proof.scopeId === request.scopeId &&
      proof.repository === request.repository &&
      proof.pullRequestNumber === request.pullRequestNumber &&
      proof.taskId === request.taskId &&
      proof.baseSha === request.baseSha &&
      proof.headSha === request.headSha &&
      sameJson(proof.writePaths, request.writePaths) &&
      sameJson(proof.changedPaths, request.changedPaths) &&
      sameJson(proof.stableReadDigests, request.stableReadDigests) &&
      proof.sourceCheckpointDigest === request.sourceCheckpointDigest &&
      proof.checkpointReceiptId === request.checkpointReceiptId &&
      sameJson(proof.target, request.target) &&
      proof.permittedOperation === request.permittedOperation &&
      proof.expiresAtMs === request.expiresAtMs &&
      proof.historicalClaimPreserved === true &&
      ["resolved", "scope-recorded-nonoverlap"].includes(proof.r56Disposition) &&
      ["r56EvidenceId", "ownerAuthorizationId", "successionDecisionId",
        "preservationReceiptId", "writerExclusionReceiptId", "sourceProofId"]
        .every((key) => nonEmpty(proof[key]));
  }
  if (operation === "begin-publish") {
    return Number.isSafeInteger(proof.generation) && proof.generation === request.expectedGeneration &&
      proof.reservationId === request.reservationId &&
      proof.operationId === request.operationId &&
      proof.artifactDigest === request.artifactDigest &&
      proof.targetWorkerId === request.targetWorkerId &&
      proof.targetDatabaseId === request.targetDatabaseId &&
      proof.baseSha === request.baseSha && proof.headSha === request.headSha &&
      sameJson(proof.changedPaths, request.changedPaths) &&
      nonEmpty(proof.publisherAdmissionId) && nonEmpty(proof.writerExclusionReceiptId);
  }
  if (operation === "mark-ambiguous") {
    return Number.isSafeInteger(proof.generation) && proof.generation === request.expectedGeneration &&
      proof.operationId === request.operationId && proof.ambiguityReceiptId === proof.evidenceId;
  }
  if (operation === "acknowledge-publish") {
    return Number.isSafeInteger(proof.generation) && proof.generation === request.expectedGeneration &&
      proof.operationId === request.operationId &&
      ["deployed", "not-applied"].includes(proof.outcome) &&
      (proof.outcome !== "deployed" || nonEmpty(proof.deploymentVersionId));
  }
  if (operation === "invalidate") {
    return Number.isSafeInteger(proof.generation) && proof.generation === request.expectedGeneration &&
      proof.reservationId === request.reservationId && nonEmpty(proof.invalidationDecisionId);
  }
  return false;
}
function decodeSignature(value) {
  if (typeof value !== "string" || !B64URL.test(value)) return null;
  try {
    const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/") + "==");
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    if (bytes.length !== 64) return null;
    const encoded = btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    return encoded === value ? bytes : null;
  } catch {
    return null;
  }
}
function exactRegistryKeyShape(key) {
  return exactKeys(key, [
    "keyId", "signerId", "publicJwk", "allowedOperations",
    "status", "notBeforeMs", "notAfterMs"
  ]) &&
    typeof key.keyId === "string" && key.keyId.length > 0 &&
    typeof key.signerId === "string" && key.signerId.length > 0 &&
    plainObject(key.publicJwk) &&
    ["kty", "crv", "x", "y"].every((field) => Object.hasOwn(key.publicJwk, field)) &&
    Object.keys(key.publicJwk).every((field) =>
      ["kty", "crv", "x", "y", "ext", "key_ops", "alg"].includes(field)) &&
    (key.publicJwk.ext === undefined || key.publicJwk.ext === true) &&
    (key.publicJwk.key_ops === undefined ||
      (Array.isArray(key.publicJwk.key_ops) && key.publicJwk.key_ops.length === 1 &&
       key.publicJwk.key_ops[0] === "verify")) &&
    (key.publicJwk.alg === undefined || key.publicJwk.alg === "ES256") &&
    key.publicJwk.kty === "EC" && key.publicJwk.crv === "P-256" &&
    typeof key.publicJwk.x === "string" && /^[A-Za-z0-9_-]{43}$/.test(key.publicJwk.x) &&
    typeof key.publicJwk.y === "string" && /^[A-Za-z0-9_-]{43}$/.test(key.publicJwk.y) &&
    Array.isArray(key.allowedOperations) && key.allowedOperations.length > 0 &&
    key.allowedOperations.every((op) => OPERATIONS.includes(op)) &&
    new Set(key.allowedOperations).size === key.allowedOperations.length &&
    key.status === "active" && safeTime(key.notBeforeMs) &&
    safeTime(key.notAfterMs) && key.notAfterMs > key.notBeforeMs;
}
function sameKey(left, right) {
  try {
    return stableStringify(left) === stableStringify(right);
  } catch {
    return false;
  }
}
async function verifySignature(payload, signatureText, keyRecord, cryptoProvider) {
  const signature = decodeSignature(signatureText);
  if (!signature) return false;
  const jwk = {
    kty: "EC",
    crv: "P-256",
    x: keyRecord.publicJwk.x,
    y: keyRecord.publicJwk.y,
    ext: true,
    key_ops: ["verify"]
  };
  const key = await cryptoProvider.subtle.importKey(
    "jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]
  );
  const bytes = new TextEncoder().encode(RECEIPT_DOMAIN + stableStringify(payload));
  return cryptoProvider.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" }, key, signature, bytes
  );
}

export function createTrustedReceiptVerifier({
  lookupReceipt,
  lookupKey,
  maxReceiptAgeMs,
  now = () => Date.now(),
  cryptoProvider = globalThis.crypto
} = {}) {
  const configured = typeof lookupReceipt === "function" &&
    typeof lookupKey === "function" &&
    Number.isSafeInteger(maxReceiptAgeMs) &&
    maxReceiptAgeMs > 0 && maxReceiptAgeMs <= MAX_RECEIPT_AGE_MS &&
    cryptoProvider?.subtle &&
    typeof cryptoProvider.subtle.digest === "function" &&
    typeof cryptoProvider.subtle.importKey === "function" &&
    typeof cryptoProvider.subtle.verify === "function" &&
    typeof now === "function";

  return Object.freeze({
    async verify(input) {
      if (!configured || !plainObject(input) ||
          !["scopeId", "operation", "requestDigest", "request"].every((k) =>
            Object.hasOwn(input, k)) ||
          Object.keys(input).some((k) =>
            !["scopeId", "operation", "requestDigest", "request"].includes(k))) return null;

      let request;
      let expectedDigest;
      try {
        request = snapshot(input.request);
        if (input.scopeId !== SCOPE_ID || !requestShapeIsValid(input.operation, request) ||
            typeof input.requestDigest !== "string" || !SHA256.test(input.requestDigest)) return null;
        expectedDigest = await digestRequest(input.operation, request, cryptoProvider);
      } catch {
        return null;
      }
      if (expectedDigest !== input.requestDigest) return null;

      let record;
      try {
        record = snapshot(await lookupReceipt({
          scopeId: SCOPE_ID,
          operation: input.operation,
          requestDigest: expectedDigest
        }));
      } catch {
        return null;
      }
      if (!exactKeys(record, ["payload", "signature"]) ||
          !exactKeys(record.payload, BASE_PAYLOAD_KEYS) ||
          !proofShapeIsValid(input.operation, record.payload.proof) ||
          typeof record.signature !== "string" ||
          !proofClaimsValid(input.operation, record.payload.proof, request)) return null;

      const payload = record.payload;
      if (payload.version !== 1 || payload.scopeId !== SCOPE_ID ||
          payload.repository !== REPOSITORY || payload.pullRequestNumber !== PULL_REQUEST_NUMBER ||
          payload.operation !== input.operation || payload.requestDigest !== expectedDigest ||
          typeof payload.signerId !== "string" || payload.signerId.length === 0 ||
          typeof payload.keyId !== "string" || payload.keyId.length === 0 ||
          payload.purpose !== `chat05b:${input.operation}` ||
          !safeTime(payload.issuedAtMs) || !safeTime(payload.expiresAtMs) ||
          payload.expiresAtMs <= payload.issuedAtMs ||
          payload.expiresAtMs - payload.issuedAtMs > maxReceiptAgeMs) return null;
      if (input.operation === "acknowledge-publish" &&
          payload.proof.outcome === "deployed" &&
          (typeof payload.proof.deploymentVersionId !== "string" ||
           payload.proof.deploymentVersionId.trim().length === 0)) return null;

      let currentTime;
      try {
        currentTime = now();
      } catch {
        return null;
      }
      if (!safeTime(currentTime) || payload.issuedAtMs > currentTime ||
          payload.expiresAtMs <= currentTime ||
          currentTime - payload.issuedAtMs > maxReceiptAgeMs) return null;

      let keyRecord;
      try {
        keyRecord = snapshot(await lookupKey(payload.keyId));
      } catch {
        return null;
      }
      if (!exactRegistryKeyShape(keyRecord) ||
          keyRecord.keyId !== payload.keyId ||
          keyRecord.signerId !== payload.signerId ||
          !keyRecord.allowedOperations.includes(input.operation) ||
          payload.issuedAtMs < keyRecord.notBeforeMs ||
          payload.expiresAtMs > keyRecord.notAfterMs ||
          currentTime < keyRecord.notBeforeMs || currentTime >= keyRecord.notAfterMs) return null;

      let signatureValid = false;
      try {
        signatureValid = await verifySignature(payload, record.signature, keyRecord, cryptoProvider);
      } catch {
        return null;
      }
      if (!signatureValid) return null;

      // Re-read status at acceptance so a revoked/rotated key fails closed.
      let latestKey;
      try {
        latestKey = snapshot(await lookupKey(payload.keyId));
      } catch {
        return null;
      }
      let acceptedAt;
      try {
        acceptedAt = now();
      } catch {
        return null;
      }
      if (!exactRegistryKeyShape(latestKey) || !sameKey(keyRecord, latestKey) ||
          !safeTime(acceptedAt) || payload.issuedAtMs > acceptedAt ||
          payload.expiresAtMs <= acceptedAt ||
          acceptedAt - payload.issuedAtMs > maxReceiptAgeMs ||
          acceptedAt < latestKey.notBeforeMs || acceptedAt >= latestKey.notAfterMs) return null;

      const mappedProof = snapshot(payload.proof);
      return deepFreeze({
        ...mappedProof,
        verified: true,
        issuer: TRUSTED_AUTHORITY_ISSUER,
        operation: input.operation,
        requestDigest: expectedDigest
      });
    }
  });
}
