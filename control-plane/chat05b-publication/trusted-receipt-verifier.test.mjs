import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  REPOSITORY, PULL_REQUEST_NUMBER, SCOPE_ID, STABLE_READ_IDS, WRITE_PATHS,
  digestRequest, stableStringify, TRUSTED_AUTHORITY_ISSUER
} from "./authority.mjs";
import { createTrustedReceiptVerifier, RECEIPT_DOMAIN } from "./trusted-receipt-verifier.mjs";

const clock = 1_000_000;
const digestText = "a".repeat(64);
const sha = "1".repeat(40);
const signingKeys = await webcrypto.subtle.generateKey(
  { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]
);
const publicJwk = await webcrypto.subtle.exportKey("jwk", signingKeys.publicKey);

function makeRequest(overrides = {}) {
  return {
    scopeId: SCOPE_ID,
    repository: REPOSITORY,
    pullRequestNumber: PULL_REQUEST_NUMBER,
    taskId: "R845-CHAT05B-OUT-OF-BAND-RECEIPT-VERIFY",
    commandId: "cmd-r845-1",
    reservationId: "reservation-r845-1",
    successorId: "successor-r845",
    expectedGeneration: 0,
    writePaths: [...WRITE_PATHS],
    changedPaths: [WRITE_PATHS[0]],
    baseSha: sha,
    headSha: "2".repeat(40),
    mainSha: sha,
    pullRequestBaseSha: sha,
    pullRequestHeadSha: "2".repeat(40),
    pullRequestState: "open",
    pullRequestHeadRepository: REPOSITORY,
    stableReadDigests: Object.fromEntries([...STABLE_READ_IDS].sort().map((id) => [id, digestText])),
    sourceCheckpointDigest: digestText,
    checkpointReceiptId: "checkpoint-r845",
    target: { workerId: "worker-r845", databaseId: "db-r845" },
    permittedOperation: "source-and-publish",
    expiresAtMs: clock + 120_000,
    ...overrides
  };
}

function reserveProof() {
  return {
    evidenceId: "receipt-evidence-r845",
    scopeId: SCOPE_ID,
    repository: REPOSITORY,
    pullRequestNumber: PULL_REQUEST_NUMBER,
    taskId: "R845-CHAT05B-OUT-OF-BAND-RECEIPT-VERIFY",
    baseSha: sha,
    headSha: "2".repeat(40),
    writePaths: [...WRITE_PATHS],
    changedPaths: [WRITE_PATHS[0]],
    stableReadDigests: Object.fromEntries([...STABLE_READ_IDS].sort().map((id) => [id, digestText])),
    sourceCheckpointDigest: digestText,
    checkpointReceiptId: "checkpoint-r845",
    target: { workerId: "worker-r845", databaseId: "db-r845" },
    permittedOperation: "source-and-publish",
    expiresAtMs: clock + 120_000,
    historicalClaimPreserved: true,
    r56Disposition: "scope-recorded-nonoverlap",
    r56EvidenceId: "r56-evidence-r845",
    ownerAuthorizationId: "owner-auth-r845",
    successionDecisionId: "succession-r845",
    preservationReceiptId: "preservation-r845",
    writerExclusionReceiptId: "writer-exclusion-r845",
    sourceProofId: "source-proof-r845"
  };
}

function makePayload(request, requestDigest, overrides = {}) {
  return {
    version: 1,
    scopeId: SCOPE_ID,
    repository: REPOSITORY,
    pullRequestNumber: PULL_REQUEST_NUMBER,
    operation: "reserve",
    requestDigest,
    signerId: "signer-test",
    keyId: "key-test",
    purpose: "chat05b:reserve",
    issuedAtMs: clock - 1_000,
    expiresAtMs: clock + 30_000,
    proof: reserveProof(),
    ...overrides
  };
}

async function sign(payload) {
  const bytes = new TextEncoder().encode(RECEIPT_DOMAIN + stableStringify(payload));
  const sig = new Uint8Array(await webcrypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, signingKeys.privateKey, bytes
  ));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function harness({ payloadChange, lookupKeyChange, lookupReceipt = null, lookupKeyOverride = null, maxReceiptAgeMs = 60_000 } = {}) {
  const request = makeRequest();
  const requestDigest = await digestRequest("reserve", request, webcrypto);
  let payload = makePayload(request, requestDigest);
  if (payloadChange) payload = payloadChange(payload);
  const signature = await sign(payload);
  const record = lookupReceipt || { payload, signature };
  let keyReads = 0;
  const keyValue = {
    keyId: "key-test",
    signerId: "signer-test",
    publicJwk,
    allowedOperations: ["reserve", "begin-publish", "mark-ambiguous", "acknowledge-publish", "invalidate"],
    status: "active",
    notBeforeMs: 0,
    notAfterMs: clock + 1_000_000
  };
  const verifier = createTrustedReceiptVerifier({
    lookupReceipt: async (query) => {
      assert.deepEqual(query, { scopeId: SCOPE_ID, operation: "reserve", requestDigest });
      return record;
    },
    lookupKey: lookupKeyOverride || (async () => {
      keyReads++;
      const value = lookupKeyChange ? lookupKeyChange(keyValue, keyReads) : keyValue;
      return value;
    }),
    maxReceiptAgeMs,
    now: () => clock,
    cryptoProvider: webcrypto
  });
  return { verifier, request, requestDigest, signature, payload, getKeyReads: () => keyReads };
}

test("valid canonical signed receipt maps only authenticated reserve proof claims", async () => {
  const h = await harness();
  const result = await h.verifier.verify({
    scopeId: SCOPE_ID, operation: "reserve", requestDigest: h.requestDigest, request: h.request
  });
  assert.equal(result.verified, true);
  assert.equal(result.issuer, TRUSTED_AUTHORITY_ISSUER);
  assert.equal(result.operation, "reserve");
  assert.equal(result.requestDigest, h.requestDigest);
  assert.equal(result.evidenceId, "receipt-evidence-r845");
  assert.equal(result.ownerAuthorizationId, "owner-auth-r845");
  assert.equal(Object.hasOwn(result, "privateKey"), false);
  assert.equal(h.getKeyReads(), 2);
});

test("wrong scope, purpose, operation, or digest is rejected even when signed", async () => {
  for (const payloadChange of [
    (p) => ({ ...p, scopeId: "chat09a" }),
    (p) => ({ ...p, purpose: "chat05b:invalidate" }),
    (p) => ({ ...p, operation: "invalidate" }),
    (p) => ({ ...p, requestDigest: "b".repeat(64) })
  ]) {
    const h = await harness({ payloadChange });
    const result = await h.verifier.verify({
      scopeId: SCOPE_ID, operation: "reserve", requestDigest: h.requestDigest, request: h.request
    });
    assert.equal(result, null);
  }
});

test("existing begin-publish RPC request shape verifies without acquisition-only fields", async () => {
  const request = {
    commandId: "cmd-publish-1",
    reservationId: "reservation-r845-1",
    operationId: "publish-r845-1",
    expectedGeneration: 1,
    baseSha: sha,
    headSha: "2".repeat(40),
    targetWorkerId: "worker-r845",
    targetDatabaseId: "db-r845",
    artifactDigest: digestText,
    changedPaths: [WRITE_PATHS[0]]
  };
  const requestDigest = await digestRequest("begin-publish", request, webcrypto);
  const proof = {
    evidenceId: "publish-evidence-r845",
    publisherAdmissionId: "admission-r845",
    writerExclusionReceiptId: "writers-r845",
    reservationId: request.reservationId,
    generation: request.expectedGeneration,
    operationId: request.operationId,
    artifactDigest: request.artifactDigest,
    targetWorkerId: request.targetWorkerId,
    targetDatabaseId: request.targetDatabaseId,
    baseSha: request.baseSha,
    headSha: request.headSha,
    changedPaths: request.changedPaths
  };
  const payload = {
    version: 1, scopeId: SCOPE_ID, repository: REPOSITORY,
    pullRequestNumber: PULL_REQUEST_NUMBER, operation: "begin-publish",
    requestDigest, signerId: "signer-test", keyId: "key-test",
    purpose: "chat05b:begin-publish", issuedAtMs: clock - 1_000,
    expiresAtMs: clock + 30_000, proof
  };
  const signature = await sign(payload);
  const verifier = createTrustedReceiptVerifier({
    lookupReceipt: async (query) => {
      assert.deepEqual(query, { scopeId: SCOPE_ID, operation: "begin-publish", requestDigest });
      return { payload, signature };
    },
    lookupKey: async () => ({
      keyId: "key-test", signerId: "signer-test", publicJwk,
      allowedOperations: ["reserve", "begin-publish", "mark-ambiguous", "acknowledge-publish", "invalidate"],
      status: "active", notBeforeMs: 0, notAfterMs: clock + 1_000_000
    }),
    maxReceiptAgeMs: 60_000,
    now: () => clock,
    cryptoProvider: webcrypto
  });
  const result = await verifier.verify({
    scopeId: SCOPE_ID, operation: "begin-publish", requestDigest, request
  });
  assert.equal(result.verified, true);
  assert.equal(result.operation, "begin-publish");
  assert.equal(result.operationId, "publish-r845-1");
});

test("stale or expired receipt is rejected", async () => {
  const h = await harness({
    payloadChange: (p) => ({
      ...p, issuedAtMs: clock - 60_001, expiresAtMs: clock - 1
    })
  });
  assert.equal(await h.verifier.verify({
    scopeId: SCOPE_ID, operation: "reserve", requestDigest: h.requestDigest, request: h.request
  }), null);
});

test("key revoked between lookup and acceptance is rejected", async () => {
  const h = await harness({
    lookupKeyChange: (key, read) => read === 1 ? key : { ...key, status: "revoked" }
  });
  assert.equal(await h.verifier.verify({
    scopeId: SCOPE_ID, operation: "reserve", requestDigest: h.requestDigest, request: h.request
  }), null);
  assert.equal(h.getKeyReads(), 2);
});

test("unavailable dependencies and lookup failures fail closed", async () => {
  assert.equal(await createTrustedReceiptVerifier().verify({}), null);
  const h = await harness({
    lookupKeyOverride: async () => { throw new Error("registry unavailable"); }
  });
  assert.equal(await h.verifier.verify({
    scopeId: SCOPE_ID, operation: "reserve", requestDigest: h.requestDigest, request: h.request
  }), null);
});

test("noncanonical signature encodings and unknown proof properties are rejected", async () => {
  const h = await harness({ lookupReceipt: { payload: null, signature: "A".repeat(86) } });
  h.verifier.verify;
  assert.equal(await h.verifier.verify({
    scopeId: SCOPE_ID, operation: "reserve", requestDigest: h.requestDigest, request: h.request
  }), null);
  const extra = await harness({ payloadChange: (p) => ({
    ...p, proof: { ...p.proof, verified: true }
  }) });
  assert.equal(await extra.verifier.verify({
    scopeId: SCOPE_ID, operation: "reserve", requestDigest: extra.requestDigest, request: extra.request
  }), null);
});
