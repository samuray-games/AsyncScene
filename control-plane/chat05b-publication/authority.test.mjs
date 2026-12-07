import { registerHooks } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
import {
  REPOSITORY, PULL_REQUEST_NUMBER, SCOPE_ID, WRITE_PATHS, STABLE_READ_IDS,
  applyTransition, createInitialState, stableStringify
} from "./authority.mjs";

const DIGEST = "a".repeat(64);
const SHA = "1".repeat(40);
let counter = 0;

function request(overrides = {}) {
  const changedPaths = [WRITE_PATHS[0]];
  return {
    scopeId: SCOPE_ID,
    repository: REPOSITORY,
    pullRequestNumber: PULL_REQUEST_NUMBER,
    taskId: "R840-CHAT05B-PUBLISH-AUTHORITY",
    commandId: `cmd-${++counter}`,
    reservationId: `reservation-${counter}`,
    successorId: "successor-r840",
    expectedGeneration: 0,
    writePaths: [...WRITE_PATHS],
    changedPaths,
    baseSha: SHA,
    headSha: "2".repeat(40),
    mainSha: SHA,
    pullRequestBaseSha: SHA,
    pullRequestHeadSha: "2".repeat(40),
    pullRequestState: "open",
    pullRequestHeadRepository: REPOSITORY,
    stableReadDigests: Object.fromEntries([...STABLE_READ_IDS].sort().map((key) => [key, DIGEST])),
    sourceCheckpointDigest: DIGEST,
    checkpointReceiptId: "checkpoint-840",
    target: { workerId: "named-worker", databaseId: "dedicated-db" },
    permittedOperation: "source-and-publish",
    expiresAtMs: 100_000,
    ...overrides
  };
}
function proof(op, extra = {}) {
  return {
    verified: true, issuer: "R333_TRUSTED_AUTHORITY", operation: op,
    requestDigest: DIGEST, evidenceId: `evidence-${++counter}`, ...extra
  };
}
function reserve(state, req = request(), p = null, now = 1_000) {
  const pr = p || proof("reserve", {
    scopeId: req.scopeId, repository: req.repository, pullRequestNumber: req.pullRequestNumber,
    taskId: req.taskId, baseSha: req.baseSha, headSha: req.headSha,
    writePaths: req.writePaths, changedPaths: req.changedPaths,
    stableReadDigests: req.stableReadDigests,
    sourceCheckpointDigest: req.sourceCheckpointDigest, checkpointReceiptId: req.checkpointReceiptId,
    target: req.target, permittedOperation: req.permittedOperation, expiresAtMs: req.expiresAtMs,
    historicalClaimPreserved: true, r56Disposition: "scope-recorded-nonoverlap", r56EvidenceId: "r56-proof",
    ownerAuthorizationId: "owner-auth", successionDecisionId: "successor-decision",
    preservationReceiptId: "preservation", writerExclusionReceiptId: "writers", sourceProofId: "source-proof"
  });
  return applyTransition(state, "reserve", req, pr, DIGEST, now);
}

test("missing, stale, wrong-scope and wrong-ref evidence fail without state mutation", () => {
  const initial = createInitialState();
  assert.equal(reserve(initial, request(), proof("reserve"), 1_000).accepted, false);
  assert.equal(reserve(initial, request({ expectedGeneration: 1 }), null, 1_000).code, "STALE_GENERATION");
  assert.equal(reserve(initial, request({ pullRequestNumber: 462 }), null, 1_000).code, "WRONG_SCOPE");
  assert.equal(reserve(initial, request({ headSha: "3".repeat(40) }), null, 1_000).code, "STALE_SOURCE_REF");
  assert.equal(initial.generation, 0);
});

test("same-generation racers have one winner", () => {
  const initial = createInitialState();
  const firstReq = request(), secondReq = request();
  secondReq.expectedGeneration = 0;
  const first = reserve(initial, firstReq);
  const second = reserve(first.state, secondReq);
  assert.equal(first.accepted, true);
  assert.equal(second.accepted, false);
  assert.equal(second.code, "STALE_GENERATION");
  assert.equal(first.state.generation, 1);
});

test("unknown R56 history remains fail-closed", () => {
  const initial = createInitialState();
  const req = request();
  const p = proof("reserve", {
    scopeId: req.scopeId, repository: req.repository, pullRequestNumber: req.pullRequestNumber,
    taskId: req.taskId, baseSha: req.baseSha, headSha: req.headSha,
    writePaths: req.writePaths, changedPaths: req.changedPaths,
    stableReadDigests: req.stableReadDigests,
    sourceCheckpointDigest: req.sourceCheckpointDigest, checkpointReceiptId: req.checkpointReceiptId,
    target: req.target, permittedOperation: req.permittedOperation, expiresAtMs: req.expiresAtMs,
    historicalClaimPreserved: true, r56Disposition: "unknown", r56EvidenceId: "unknown-r56",
    ownerAuthorizationId: "owner-auth", successionDecisionId: "successor-decision",
    preservationReceiptId: "preservation", writerExclusionReceiptId: "writers", sourceProofId: "source-proof"
  });
  const result = reserve(initial, req, p, 1_000);
  assert.equal(result.accepted, false);
  assert.equal(result.code, "AUTHORIZATION_EVIDENCE_MISMATCH");
  assert.equal(result.state.generation, 0);
});

test("expiry denies a reservation", () => {
  const req = request({ expiresAtMs: 500 });
  const result = reserve(createInitialState(), req, null, 500);
  assert.equal(result.code, "RESERVATION_EXPIRED");
  assert.equal(result.state.generation, 0);
});

test("invalidate is required before reacquisition and generations are monotonic", () => {
  let result = reserve(createInitialState());
  assert.equal(result.accepted, true);
  const first = result.state.reservation;
  const invalidation = proof("invalidate", {
    reservationId: first.id, generation: 1, invalidationDecisionId: "invalidate-1"
  });
  result = applyTransition(result.state, "invalidate",
    { commandId: `cmd-${++counter}`, reservationId: first.id, expectedGeneration: 1, reason: "superseded" },
    invalidation, DIGEST, 2_000);
  assert.equal(result.code, "INVALIDATED");
  const nextReq = request({ expectedGeneration: 1, commandId: `cmd-${++counter}`, reservationId: "reservation-second" });
  result = reserve(result.state, nextReq, null, 3_000);
  assert.equal(result.code, "RESERVED");
  assert.equal(result.state.generation, 2);
});

function begin(state, commandId = `cmd-${++counter}`) {
  const reservation = state.reservation;
  const req = {
    commandId, reservationId: reservation.id, operationId: "publish-once",
    expectedGeneration: state.generation, baseSha: reservation.baseSha, headSha: reservation.headSha,
    targetWorkerId: reservation.target.workerId, targetDatabaseId: reservation.target.databaseId,
    artifactDigest: DIGEST, changedPaths: reservation.changedPaths
  };
  const p = proof("begin-publish", {
    publisherAdmissionId: "admit-1", writerExclusionReceiptId: "writers-1",
    reservationId: reservation.id, generation: state.generation, operationId: req.operationId,
    artifactDigest: req.artifactDigest, targetWorkerId: req.targetWorkerId,
    targetDatabaseId: req.targetDatabaseId, baseSha: req.baseSha, headSha: req.headSha,
    changedPaths: req.changedPaths
  });
  return applyTransition(state, "begin-publish", req, p, DIGEST, 4_000);
}

test("single-use admission prevents a second operation", () => {
  let r = reserve(createInitialState());
  r = begin(r.state);
  assert.equal(r.code, "PUBLISHING");
  const second = begin(r.state, `cmd-${++counter}`);
  assert.equal(second.accepted, false);
  assert.equal(second.code, "NO_PUBLISHABLE_RESERVATION");
});

test("ambiguous outcome holds the fence until exact acknowledgment", () => {
  let r = reserve(createInitialState());
  r = begin(r.state);
  const flight = r.state.inFlight;
  const ambiguousProof = proof("mark-ambiguous", {
    operationId: flight.operationId, generation: flight.generation,
    ambiguityReceiptId: "ambiguous-receipt"
  });
  ambiguousProof.evidenceId = "ambiguous-receipt";
  r = applyTransition(r.state, "mark-ambiguous", {
    commandId: `cmd-${++counter}`, operationId: flight.operationId,
    reservationId: flight.reservationId, expectedGeneration: flight.generation
  }, ambiguousProof, DIGEST, 5_000);
  assert.equal(r.code, "OUTCOME_AMBIGUOUS_HOLD");

  const invalidate = proof("invalidate", {
    reservationId: flight.reservationId, generation: flight.generation,
    invalidationDecisionId: "invalidate-too-early"
  });
  const held = applyTransition(r.state, "invalidate", {
    commandId: `cmd-${++counter}`, reservationId: flight.reservationId,
    expectedGeneration: flight.generation, reason: "must hold"
  }, invalidate, DIGEST, 6_000);
  assert.equal(held.code, "IN_FLIGHT_OR_AMBIGUOUS_HOLD");

  const outcome = proof("acknowledge-publish", {
    operationId: flight.operationId, generation: flight.generation,
    artifactDigest: flight.artifactDigest, targetWorkerId: flight.targetWorkerId,
    targetDatabaseId: flight.targetDatabaseId, baseSha: flight.baseSha, headSha: flight.headSha,
    outcome: "not-applied"
  });
  r = applyTransition(r.state, "acknowledge-publish", {
    commandId: `cmd-${++counter}`, operationId: flight.operationId,
    reservationId: flight.reservationId, expectedGeneration: flight.generation
  }, outcome, DIGEST, 7_000);
  assert.equal(r.code, "PUBLISH_NOT_APPLIED");
  assert.equal(r.state.status, "failed");
});

// Exercise the real RPC wrapper without provisioning a database or Cloudflare service.
const cfWorkerModule = "data:text/javascript," + encodeURIComponent(
  "export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }"
);
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "cloudflare:workers") return { url: cfWorkerModule, shortCircuit: true };
    return nextResolve(specifier, context);
  }
});
let Chat05bAuthorityGate;
try {
  ({ Chat05bAuthorityGate } = await import("./gate-do.mjs"));
} finally {
  hooks.deregister();
}

function createStorageFixture({ initialBody = null, priorEvents = 0 } = {}) {
  let body = initialBody;
  let eventCount = priorEvents;
  return {
    snapshot() { return { body, eventCount }; },
    transactionSync(fn) {
      const before = { body, eventCount };
      try { return fn(); } catch (error) {
        ({ body, eventCount } = before);
        throw error;
      }
    },
    sql: {
      exec(query, ...args) {
        if (query.startsWith("CREATE TABLE IF NOT EXISTS ")) return {};
        if (query.startsWith("SELECT body FROM authority_state ")) {
          return { toArray: () => body === null ? [] : [{ body }] };
        }
        if (query.startsWith("SELECT 1 AS present FROM authority_events ")) {
          return { toArray: () => eventCount ? [{ present: 1 }] : [] };
        }
        if (query.startsWith("INSERT INTO authority_state ")) {
          assert.equal(body, null);
          body = args[1];
          return {};
        }
        if (query.startsWith("UPDATE authority_state ")) {
          assert.notEqual(body, null);
          body = args[0];
          return {};
        }
        if (query.startsWith("INSERT INTO authority_events ")) {
          eventCount++;
          return {};
        }
        throw new Error("Unexpected SQL in authority fixture");
      }
    }
  };
}

test("RPC gate refuses missing and failed verifiers without changing state", async () => {
  const storage = createStorageFixture();
  const missing = new Chat05bAuthorityGate({ storage }, {});
  const initial = storage.snapshot();
  assert.equal(JSON.parse(initial.body).generation, 0);
  assert.equal((await missing.transition("reserve", request())).accepted, false);
  const unavailable = new Chat05bAuthorityGate({ storage }, {
    R333_TRUSTED_AUTHORITY: { async verify() { throw new Error("unavailable"); } },
  });
  assert.deepEqual(await unavailable.transition("reserve", request()), {
    accepted: false, code: "TRUSTED_AUTHORITY_UNAVAILABLE",
  });
  assert.deepEqual(storage.snapshot(), initial);
});

test("RPC gate never recreates generation zero beside surviving audit history", async () => {
  const storage = createStorageFixture({ priorEvents: 1 });
  const gate = new Chat05bAuthorityGate({ storage }, {
    R333_TRUSTED_AUTHORITY: {
      async verify({ requestDigest }) { return { verified: true, requestDigest }; },
    },
  });
  assert.deepEqual(await gate.transition("reserve", request()), { accepted: false, code: "STATE_ROW_MISSING" });
  assert.deepEqual(storage.snapshot(), { body: null, eventCount: 1 });
});
