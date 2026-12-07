export const SCOPE_ID = "chat05b";
export const REPOSITORY = "samuray-games/AsyncScene";
export const PULL_REQUEST_NUMBER = 461;
export const TRUSTED_AUTHORITY_ISSUER = "R333_TRUSTED_AUTHORITY";
export const WRITE_PATHS = Object.freeze([
  "gameplay-server/CHAT05B_CONTRACT.md",
  "gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql",
  "gameplay-server/src/worker.js",
  "gameplay-server/test/private_api_local_test.mjs",
  "gameplay-server/test/test_chat05a_vote_registry_sql.py"
]);
export const STABLE_READ_IDS = Object.freeze([
  "AGENTS.md",
  "AGENTS.override.md",
  "TASKS.md",
  "PROJECT_MEMORY.md",
  "ORCHESTRATION.md",
  ...WRITE_PATHS,
  "task-state",
  "owner-private:candidate-0012-checkpoint"
]);
export const MAX_AUDIT_ENTRIES = 10_000;
const SHA1 = /^[0-9a-f]{40}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const COMMAND_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;
const ACTIVE = new Set(["reserved", "publishing", "ambiguous"]);
const TERMINAL = new Set(["published", "failed"]);

function plainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function jsonValue(value, seen = new Set()) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "object" || seen.has(value)) return false;
  seen.add(value);
  let valid;
  if (Array.isArray(value)) {
    valid = value.every((item) => jsonValue(item, seen));
  } else if (plainObject(value)) {
    valid = Object.keys(value).every((key) => jsonValue(value[key], seen));
  } else {
    valid = false;
  }
  seen.delete(value);
  return valid;
}

export function stableStringify(value) {
  if (!jsonValue(value)) throw new TypeError("value must be plain JSON data");
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  if (!plainObject(value)) return JSON.stringify(value);
  const keys = Object.keys(value).sort();
  return "{" + keys.map((key) => JSON.stringify(key) + ":" + stableStringify(value[key])).join(",") + "}";
}

export async function digestRequest(operation, request, cryptoProvider = globalThis.crypto) {
  if (!cryptoProvider || !cryptoProvider.subtle || typeof cryptoProvider.subtle.digest !== "function") {
    throw new Error("WebCrypto SHA-256 is required");
  }
  const bytes = new TextEncoder().encode(stableStringify({ operation, request }));
  const digest = await cryptoProvider.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function createInitialState() {
  return {
    schemaVersion: 1,
    scopeId: SCOPE_ID,
    historicalClaim: "UNKNOWN",
    status: "blocked",
    generation: 0,
    invalidatedGeneration: null,
    reservation: null,
    inFlight: null,
    lastOutcome: null,
    usedCommandIds: [],
    usedEvidenceIds: [],
    usedReservationIds: [],
    usedOperationIds: [],
    audit: []
  };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function validState(state) {
  if (!plainObject(state) || state.schemaVersion !== 1 || state.scopeId !== SCOPE_ID) return false;
  if (state.historicalClaim !== "UNKNOWN") return false;
  if (!Number.isSafeInteger(state.generation) || state.generation < 0) return false;
  if (state.invalidatedGeneration !== null &&
      (!Number.isSafeInteger(state.invalidatedGeneration) ||
       state.invalidatedGeneration < 1 ||
       state.invalidatedGeneration > state.generation)) return false;
  if (!["blocked", "reserved", "publishing", "ambiguous", "published", "failed"].includes(state.status)) return false;
  if (!Array.isArray(state.usedCommandIds) || !Array.isArray(state.usedEvidenceIds) ||
      !Array.isArray(state.usedReservationIds) || !Array.isArray(state.usedOperationIds) || !Array.isArray(state.audit)) return false;
  if (state.audit.length > MAX_AUDIT_ENTRIES) return false;
  if (ACTIVE.has(state.status)) {
    if (!plainObject(state.reservation) || state.reservation.generation !== state.generation) return false;
  }
  if (state.status === "publishing" || state.status === "ambiguous") {
    if (!plainObject(state.inFlight) || state.inFlight.generation !== state.generation) return false;
  } else if (state.inFlight !== null) {
    return false;
  }
  if (state.status === "blocked" && (state.reservation !== null || state.inFlight !== null)) return false;
  if (TERMINAL.has(state.status) && !plainObject(state.reservation)) return false;
  return true;
}

function reject(state, code) {
  return { accepted: false, code, state };
}

function nonEmpty(value, max = 240) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max &&
    !/[\u0000-\u001f\u007f]/.test(value);
}

function exactArray(actual, expected) {
  return Array.isArray(actual) && actual.length === expected.length &&
    actual.every((value, index) => value === expected[index]);
}

function uniqueSorted(values) {
  return Array.isArray(values) && values.every((value) => typeof value === "string") &&
    values.length === new Set(values).size &&
    values.every((value, index) => index === 0 || values[index - 1] < value);
}

function sameJson(left, right) {
  try {
    return stableStringify(left) === stableStringify(right);
  } catch {
    return false;
  }
}

function digestMapValid(map) {
  if (!plainObject(map)) return false;
  const keys = Object.keys(map).sort();
  const expected = [...STABLE_READ_IDS].sort();
  if (keys.length !== expected.length ||
      !keys.every((key, index) => key === expected[index])) return false;
  return keys.every((key) => SHA256.test(map[key]));
}

function sourceRequestValid(request, nowMs) {
  if (!plainObject(request) || request.scopeId !== SCOPE_ID ||
      request.repository !== REPOSITORY || request.pullRequestNumber !== PULL_REQUEST_NUMBER) return "WRONG_SCOPE";
  if (!nonEmpty(request.taskId) || !nonEmpty(request.commandId) || !COMMAND_ID.test(request.commandId) ||
      !nonEmpty(request.reservationId) || !nonEmpty(request.successorId)) return "INVALID_IDENTITY";
  if (!Number.isSafeInteger(request.expectedGeneration) || request.expectedGeneration < 0) return "INVALID_GENERATION";
  if (!exactArray(request.writePaths, WRITE_PATHS)) return "WRONG_WRITE_PATHS";
  if (!uniqueSorted(request.changedPaths) || request.changedPaths.length === 0 ||
      request.changedPaths.some((path) => !WRITE_PATHS.includes(path))) return "PATH_SCOPE_VIOLATION";
  if (!SHA1.test(request.baseSha) || !SHA1.test(request.headSha) ||
      !SHA1.test(request.mainSha) || !SHA1.test(request.pullRequestBaseSha) ||
      !SHA1.test(request.pullRequestHeadSha)) return "INVALID_SOURCE_REF";
  if (request.baseSha !== request.mainSha || request.baseSha !== request.pullRequestBaseSha ||
      request.headSha !== request.pullRequestHeadSha) return "STALE_SOURCE_REF";
  if (request.pullRequestState !== "open" || request.pullRequestHeadRepository !== REPOSITORY) {
    return "PULL_REQUEST_NOT_CURRENT";
  }
  if (!digestMapValid(request.stableReadDigests)) return "MISSING_STABLE_READ";
  if (!SHA256.test(request.sourceCheckpointDigest) || !nonEmpty(request.checkpointReceiptId)) {
    return "MISSING_CHECKPOINT";
  }
  if (!plainObject(request.target) || !nonEmpty(request.target.workerId) ||
      !nonEmpty(request.target.databaseId)) return "MISSING_TARGET";
  if (!nonEmpty(request.permittedOperation) || request.permittedOperation !== "source-and-publish") {
    return "UNAUTHORIZED_OPERATION";
  }
  if (!Number.isSafeInteger(request.expiresAtMs) || request.expiresAtMs <= nowMs) return "RESERVATION_EXPIRED";
  return null;
}

function proofBaseValid(proof, operation, expectedRequestDigest) {
  return plainObject(proof) &&
    proof.verified === true &&
    proof.issuer === TRUSTED_AUTHORITY_ISSUER &&
    proof.operation === operation &&
    SHA256.test(proof.requestDigest) &&
    proof.requestDigest === expectedRequestDigest &&
    nonEmpty(proof.evidenceId);
}

function proofIdsValid(proof, required) {
  return required.every((key) => nonEmpty(proof[key]));
}

function acquisitionProofMatches(request, proof) {
  if (!proofBaseValid(proof, "reserve", proof.requestDigest)) return false;
  if (proof.scopeId !== request.scopeId || proof.repository !== request.repository ||
      proof.pullRequestNumber !== request.pullRequestNumber || proof.taskId !== request.taskId ||
      proof.baseSha !== request.baseSha || proof.headSha !== request.headSha ||
      !exactArray(proof.writePaths, WRITE_PATHS) ||
      !sameJson(proof.changedPaths, request.changedPaths) ||
      !sameJson(proof.stableReadDigests, request.stableReadDigests) ||
      proof.sourceCheckpointDigest !== request.sourceCheckpointDigest ||
      proof.checkpointReceiptId !== request.checkpointReceiptId ||
      !sameJson(proof.target, request.target) ||
      proof.permittedOperation !== request.permittedOperation ||
      proof.expiresAtMs !== request.expiresAtMs ||
      proof.historicalClaimPreserved !== true) return false;
  if (!["resolved", "scope-recorded-nonoverlap"].includes(proof.r56Disposition) ||
      !nonEmpty(proof.r56EvidenceId)) return false;
  return proofIdsValid(proof, [
    "ownerAuthorizationId",
    "successionDecisionId",
    "preservationReceiptId",
    "writerExclusionReceiptId",
    "sourceProofId"
  ]);
}

function commandProofMatches(proof, operation, expectedRequestDigest) {
  return proofBaseValid(proof, operation, expectedRequestDigest);
}

function knownCommand(state, commandId, evidenceId) {
  return state.usedCommandIds.includes(commandId) || state.usedEvidenceIds.includes(evidenceId);
}

function appendAccepted(state, { commandId, evidenceId, event, atMs, reservationId = null, generation }) {
  if (state.audit.length >= MAX_AUDIT_ENTRIES) return null;
  if (state.usedCommandIds.length >= MAX_AUDIT_ENTRIES ||
      state.usedEvidenceIds.length >= MAX_AUDIT_ENTRIES ||
      state.usedReservationIds.length >= MAX_AUDIT_ENTRIES ||
      state.usedOperationIds.length >= MAX_AUDIT_ENTRIES) return null;
  const next = clone(state);
  next.usedCommandIds.push(commandId);
  next.usedEvidenceIds.push(evidenceId);
  next.audit.push({ event, commandId, evidenceId, atMs, generation, reservationId });
  return next;
}

function commandIdsValid(request) {
  return plainObject(request) && nonEmpty(request.commandId) && COMMAND_ID.test(request.commandId);
}

export function applyTransition(state, operation, request, proof, expectedRequestDigest, nowMs) {
  if (!validState(state)) return reject(state, "STATE_CORRUPT");
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) return reject(state, "INVALID_CLOCK");
  if (!commandIdsValid(request)) return reject(state, "INVALID_COMMAND");
  if (!proofBaseValid(proof, operation, expectedRequestDigest)) return reject(state, "TRUSTED_AUTHORITY_REQUIRED");
  if (knownCommand(state, request.commandId, proof.evidenceId)) return reject(state, "REPLAYED_COMMAND_OR_EVIDENCE");
  if (state.audit.length >= MAX_AUDIT_ENTRIES) return reject(state, "AUDIT_CAP_REACHED");

  if (operation === "reserve") {
    const inputError = sourceRequestValid(request, nowMs);
    if (inputError) return reject(state, inputError);
    if (!acquisitionProofMatches(request, proof)) return reject(state, "AUTHORIZATION_EVIDENCE_MISMATCH");
    if (request.expectedGeneration !== state.generation) return reject(state, "STALE_GENERATION");
    if (state.status !== "blocked" || state.reservation !== null || state.inFlight !== null) {
      return reject(state, "RESERVATION_ALREADY_ACTIVE");
    }
    if (state.usedReservationIds.includes(request.reservationId)) return reject(state, "REPLAYED_RESERVATION");
    const next = appendAccepted(state, {
      commandId: request.commandId,
      evidenceId: proof.evidenceId,
      event: "reservation-acquired",
      atMs: nowMs,
      reservationId: request.reservationId,
      generation: state.generation + 1
    });
    if (!next) return reject(state, "AUDIT_CAP_REACHED");
    next.generation = state.generation + 1;
    next.status = "reserved";
    next.invalidatedGeneration = state.invalidatedGeneration;
    next.usedReservationIds.push(request.reservationId);
    next.reservation = {
      id: request.reservationId,
      generation: next.generation,
      taskId: request.taskId,
      successorId: request.successorId,
      ownerAuthorizationId: proof.ownerAuthorizationId,
      successionDecisionId: proof.successionDecisionId,
      preservationReceiptId: proof.preservationReceiptId,
      writerExclusionReceiptId: proof.writerExclusionReceiptId,
      sourceProofId: proof.sourceProofId,
      r56Disposition: proof.r56Disposition,
      r56EvidenceId: proof.r56EvidenceId,
      repository: request.repository,
      pullRequestNumber: request.pullRequestNumber,
      baseSha: request.baseSha,
      headSha: request.headSha,
      writePaths: clone(request.writePaths),
      changedPaths: clone(request.changedPaths),
      stableReadDigests: clone(request.stableReadDigests),
      sourceCheckpointDigest: request.sourceCheckpointDigest,
      checkpointReceiptId: request.checkpointReceiptId,
      target: clone(request.target),
      permittedOperation: request.permittedOperation,
      issuedAtMs: nowMs,
      expiresAtMs: request.expiresAtMs
    };
    next.inFlight = null;
    next.lastOutcome = null;
    return { accepted: true, code: "RESERVED", state: next };
  }

  if (operation === "begin-publish") {
    if (!plainObject(request) || !nonEmpty(request.reservationId) ||
        !nonEmpty(request.operationId) || !COMMAND_ID.test(request.commandId)) return reject(state, "INVALID_PUBLISH_REQUEST");
    if (state.status !== "reserved" || !state.reservation || state.inFlight !== null) {
      return reject(state, "NO_PUBLISHABLE_RESERVATION");
    }
    if (request.expectedGeneration !== state.generation ||
        request.expectedGeneration !== state.reservation.generation ||
        request.reservationId !== state.reservation.id) return reject(state, "STALE_GENERATION");
    if (nowMs >= state.reservation.expiresAtMs) return reject(state, "RESERVATION_EXPIRED");
    if (request.baseSha !== state.reservation.baseSha || request.headSha !== state.reservation.headSha ||
        request.targetWorkerId !== state.reservation.target.workerId ||
        request.targetDatabaseId !== state.reservation.target.databaseId ||
        !SHA256.test(request.artifactDigest) ||
        !uniqueSorted(request.changedPaths) ||
        !sameJson(request.changedPaths, state.reservation.changedPaths)) {
      return reject(state, "PUBLISH_PROOF_MISMATCH");
    }
    if (!proofIdsValid(proof, ["publisherAdmissionId", "writerExclusionReceiptId"]) ||
        proof.reservationId !== state.reservation.id ||
        proof.generation !== state.generation ||
        proof.operationId !== request.operationId ||
        proof.artifactDigest !== request.artifactDigest ||
        proof.targetWorkerId !== state.reservation.target.workerId ||
        proof.targetDatabaseId !== state.reservation.target.databaseId ||
        proof.baseSha !== state.reservation.baseSha ||
        proof.headSha !== state.reservation.headSha ||
        !sameJson(proof.changedPaths, state.reservation.changedPaths)) {
      return reject(state, "PUBLISH_AUTHORIZATION_MISMATCH");
    }
    if (state.usedOperationIds.includes(request.operationId)) return reject(state, "REPLAYED_OPERATION");
    const next = appendAccepted(state, {
      commandId: request.commandId,
      evidenceId: proof.evidenceId,
      event: "publish-started",
      atMs: nowMs,
      reservationId: state.reservation.id,
      generation: state.generation
    });
    if (!next) return reject(state, "AUDIT_CAP_REACHED");
    next.usedOperationIds.push(request.operationId);
    next.status = "publishing";
    next.inFlight = {
      operationId: request.operationId,
      generation: state.generation,
      reservationId: state.reservation.id,
      artifactDigest: request.artifactDigest,
      targetWorkerId: request.targetWorkerId,
      targetDatabaseId: request.targetDatabaseId,
      baseSha: request.baseSha,
      headSha: request.headSha,
      changedPaths: clone(request.changedPaths),
      startedAtMs: nowMs
    };
    return { accepted: true, code: "PUBLISHING", state: next };
  }

  if (operation === "mark-ambiguous") {
    if (state.status !== "publishing" || !state.inFlight) return reject(state, "NO_IN_FLIGHT_OPERATION");
    if (request.operationId !== state.inFlight.operationId ||
        request.reservationId !== state.inFlight.reservationId ||
        request.expectedGeneration !== state.generation ||
        proof.operationId !== state.inFlight.operationId ||
        proof.generation !== state.generation ||
        proof.ambiguityReceiptId !== proof.evidenceId) return reject(state, "AMBIGUOUS_PROOF_MISMATCH");
    const next = appendAccepted(state, {
      commandId: request.commandId,
      evidenceId: proof.evidenceId,
      event: "publish-outcome-ambiguous",
      atMs: nowMs,
      reservationId: state.inFlight.reservationId,
      generation: state.generation
    });
    if (!next) return reject(state, "AUDIT_CAP_REACHED");
    next.status = "ambiguous";
    return { accepted: true, code: "OUTCOME_AMBIGUOUS_HOLD", state: next };
  }

  if (operation === "acknowledge-publish") {
    if (!["publishing", "ambiguous"].includes(state.status) || !state.inFlight) {
      return reject(state, "NO_UNRESOLVED_PUBLISH");
    }
    if (request.operationId !== state.inFlight.operationId ||
        request.reservationId !== state.inFlight.reservationId ||
        request.expectedGeneration !== state.generation ||
        proof.operationId !== state.inFlight.operationId ||
        proof.generation !== state.generation ||
        proof.artifactDigest !== state.inFlight.artifactDigest ||
        proof.targetWorkerId !== state.inFlight.targetWorkerId ||
        proof.targetDatabaseId !== state.inFlight.targetDatabaseId ||
        proof.baseSha !== state.inFlight.baseSha ||
        proof.headSha !== state.inFlight.headSha ||
        !["deployed", "not-applied"].includes(proof.outcome) ||
        (proof.outcome === "deployed" && !nonEmpty(proof.deploymentVersionId))) {
      return reject(state, "OUTCOME_PROOF_MISMATCH");
    }
    const next = appendAccepted(state, {
      commandId: request.commandId,
      evidenceId: proof.evidenceId,
      event: proof.outcome === "deployed" ? "publish-outcome-confirmed" : "publish-confirmed-not-applied",
      atMs: nowMs,
      reservationId: state.inFlight.reservationId,
      generation: state.generation
    });
    if (!next) return reject(state, "AUDIT_CAP_REACHED");
    next.status = proof.outcome === "deployed" ? "published" : "failed";
    next.lastOutcome = {
      operationId: state.inFlight.operationId,
      outcome: proof.outcome,
      deploymentVersionId: proof.outcome === "deployed" ? proof.deploymentVersionId : null,
      evidenceId: proof.evidenceId,
      atMs: nowMs
    };
    next.inFlight = null;
    return { accepted: true, code: proof.outcome === "deployed" ? "PUBLISH_CONFIRMED" : "PUBLISH_NOT_APPLIED", state: next };
  }

  if (operation === "invalidate") {
    if (state.status === "publishing" || state.status === "ambiguous" || state.inFlight !== null) {
      return reject(state, "IN_FLIGHT_OR_AMBIGUOUS_HOLD");
    }
    if (!state.reservation || !["reserved", "published", "failed"].includes(state.status)) {
      return reject(state, "NO_RESERVATION_TO_INVALIDATE");
    }
    if (request.reservationId !== state.reservation.id ||
        request.expectedGeneration !== state.generation ||
        proof.reservationId !== state.reservation.id ||
        proof.generation !== state.generation ||
        !nonEmpty(proof.invalidationDecisionId) ||
        !nonEmpty(request.reason)) return reject(state, "INVALIDATION_PROOF_MISMATCH");
    const next = appendAccepted(state, {
      commandId: request.commandId,
      evidenceId: proof.evidenceId,
      event: "reservation-invalidated",
      atMs: nowMs,
      reservationId: state.reservation.id,
      generation: state.generation
    });
    if (!next) return reject(state, "AUDIT_CAP_REACHED");
    next.invalidatedGeneration = state.generation;
    next.status = "blocked";
    next.reservation = null;
    next.inFlight = null;
    next.lastOutcome = null;
    return { accepted: true, code: "INVALIDATED", state: next };
  }

  return reject(state, "UNKNOWN_OPERATION");
}

export function stateFromJson(serialized) {
  let state;
  try {
    state = JSON.parse(serialized);
  } catch {
    return null;
  }
  return validState(state) ? state : null;
}

export function serializeState(state) {
  if (!validState(state)) throw new TypeError("cannot persist invalid authority state");
  return stableStringify(state);
}

export function authorityUnavailable() {
  return { accepted: false, code: "TRUSTED_AUTHORITY_UNBOUND" };
}
