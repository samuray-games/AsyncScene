const BALLOT_PATH = /^\/v1\/battles\/([^/]+)\/votes$/;
const CANONICAL_BATTLE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SESSION_ID = /^[A-Za-z0-9_-]{16,128}$/;
const NONCE = /^[A-Za-z0-9_-]{16,64}$/;
const BODY_SHA256 = /^[0-9a-f]{64}$/;
const CHOICE_BODY = /^[ \t\r\n]*\{[ \t\r\n]*"choice"[ \t\r\n]*:[ \t\r\n]*"(A|B)"[ \t\r\n]*\}[ \t\r\n]*$/;
const MAX_BODY_BYTES = 1024;

const VERIFICATION_FIELDS = Object.freeze([
  "scheme", "sessionId", "actorId", "sessionEpoch", "actorEpoch",
  "deviceKeyEpoch", "method", "path", "destinationOrigin", "nonce",
  "timestampMs", "bodySha256",
]);

const SAFE_REJECTIONS = Object.freeze({
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  PARTICIPANT_CANNOT_VOTE: 409,
  NOT_ELIGIBLE: 409,
  VOTE_NOT_OPEN: 409,
  VOTE_CLOSED: 409,
  BALLOT_IMMUTABLE: 409,
});

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function errorResponse(code, status) {
  return jsonResponse({ error: code }, status);
}

function isCanonicalHttpsOrigin(value) {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:"
      && url.origin === value
      && url.username === ""
      && url.password === "";
  } catch {
    return false;
  }
}

function isIdentity(value) {
  return typeof value === "string"
    && value.length > 0
    && value.length <= 128
    && value.trim() === value
    && !/[\u0000-\u001f\u007f]/u.test(value);
}

function validProofResult(result, { path, destinationOrigin }) {
  if (!isRecord(result) || result.ok !== true || !isRecord(result.verifiedRequest)) return false;
  if (Object.keys(result).length !== 2
      || !Object.hasOwn(result, "verifiedRequest")
      || Object.keys(result.verifiedRequest).length !== VERIFICATION_FIELDS.length
      || VERIFICATION_FIELDS.some(field => !Object.hasOwn(result.verifiedRequest, field))) {
    return false;
  }
  const proof = result.verifiedRequest;
  return proof.scheme === "K1-SIG-V1"
    && typeof proof.sessionId === "string" && SESSION_ID.test(proof.sessionId)
    && isIdentity(proof.actorId)
    && Number.isSafeInteger(proof.sessionEpoch) && proof.sessionEpoch >= 0
    && Number.isSafeInteger(proof.actorEpoch) && proof.actorEpoch >= 0
    && Number.isSafeInteger(proof.deviceKeyEpoch) && proof.deviceKeyEpoch >= 0
    && proof.method === "POST"
    && proof.path === path
    && proof.destinationOrigin === destinationOrigin
    && typeof proof.nonce === "string" && NONCE.test(proof.nonce)
    && Number.isSafeInteger(proof.timestampMs) && proof.timestampMs > 0
    && typeof proof.bodySha256 === "string" && BODY_SHA256.test(proof.bodySha256);
}

async function readVerifiedChoice(request, expectedBodyHash, cryptoProvider) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return { ok: false, code: "INVALID_INPUT" };
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    if (!/^(0|[1-9][0-9]*)$/u.test(contentLength)) {
      return { ok: false, code: "INVALID_INPUT" };
    }
    const declaredLength = Number(contentLength);
    if (!Number.isSafeInteger(declaredLength) || declaredLength > MAX_BODY_BYTES) {
      return { ok: false, code: "INVALID_INPUT" };
    }
  }

  let clone;
  try {
    clone = request.clone();
  } catch {
    return { ok: false, code: "INVALID_JSON" };
  }

  const chunks = [];
  let totalBytes = 0;
  if (clone.body) {
    const reader = clone.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!(value instanceof Uint8Array)) {
          void reader.cancel().catch(() => {});
          return { ok: false, code: "INVALID_JSON" };
        }
        if (value.byteLength > MAX_BODY_BYTES - totalBytes) {
          // The parsed clone is disposable; keep the original request branch unread.
          void reader.cancel().catch(() => {});
          return { ok: false, code: "INVALID_INPUT" };
        }
        chunks.push(value);
        totalBytes += value.byteLength;
      }
    } catch {
      return { ok: false, code: "INVALID_JSON" };
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // A failed or cancelled clone is not reused.
      }
    }
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let bodyHash;
  try {
    const digest = new Uint8Array(await cryptoProvider.subtle.digest("SHA-256", bytes));
    bodyHash = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    return { ok: false, code: "unavailable" };
  }
  if (bodyHash !== expectedBodyHash) return { ok: false, code: "unauthorized" };

  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, code: "INVALID_JSON" };
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, code: "INVALID_JSON" };
  }
  if (!isRecord(parsed)
      || Object.keys(parsed).length !== 1
      || !Object.hasOwn(parsed, "choice")
      || !/^[ \t\r\n]*\{[ \t\r\n]*"choice"[ \t\r\n]*:[ \t\r\n]*"(A|B)"[ \t\r\n]*\}[ \t\r\n]*$/.test(text)) {
    return { ok: false, code: "INVALID_INPUT" };
  }
  return { ok: true, choice: parsed.choice };
}

function proofFailure(result) {
  if (isRecord(result) && result.ok === false && result.reason === "unauthorized") {
    return errorResponse("UNAUTHORIZED", 401);
  }
  return errorResponse("COMMIT_REJECTED", 503);
}

/**
 * Creates the POST /v1/battles/{battleId}/votes adapter.
 *
 * verifyProof must be a trusted adapter around the approved R719
 * createK1RequestVerifier contract. It receives the original Request and
 * expected method/path/origin, and returns the exact R719 result shape.
 * voteTransaction.castVote is the sole authoritative mutation interface. It
 * must atomically recheck session/revocation/eligibility, consume the signed
 * nonce with the ballot effect, and return an authoritative commit/replay or
 * safe rejection. This module performs no SQL, pre-read, or alternate auth.
 */
export function createCastVoteRoute({
  expectedDestinationOrigin,
  verifyProof,
  voteTransaction,
  cryptoProvider = globalThis.crypto,
} = {}) {
  if (!isCanonicalHttpsOrigin(expectedDestinationOrigin)) {
    throw new TypeError("A canonical HTTPS destination origin is required");
  }
  if (typeof verifyProof !== "function") {
    throw new TypeError("The trusted K1 proof verifier is required");
  }
  if (!isRecord(voteTransaction) || typeof voteTransaction.castVote !== "function") {
    throw new TypeError("The authoritative vote transaction service is required");
  }
  if (!cryptoProvider?.subtle || typeof cryptoProvider.subtle.digest !== "function") {
    throw new TypeError("A Web Crypto digest provider is required");
  }

  return async function handleCastVote(request) {
    if (!request || typeof request.url !== "string" || !request.headers) {
      return errorResponse("NOT_FOUND", 404);
    }

    let url;
    try {
      url = new URL(request.url);
    } catch {
      return errorResponse("NOT_FOUND", 404);
    }

    const match = BALLOT_PATH.exec(url.pathname);
    if (!match) return null;
    if (request.method !== "POST") return errorResponse("METHOD_NOT_ALLOWED", 405);
    if (url.search !== "" || url.origin !== expectedDestinationOrigin) {
      return errorResponse("NOT_FOUND", 404);
    }

    const battleId = match[1];
    if (!CANONICAL_BATTLE_ID.test(battleId)) return errorResponse("NOT_FOUND", 404);
    if (request.headers.has("Cookie")) return errorResponse("UNAUTHORIZED", 401);

    const path = url.pathname;
    const proofContext = Object.freeze({
      expectedMethod: "POST",
      expectedPath: path,
      expectedDestinationOrigin,
    });

    let proofResult;
    try {
      // R719 verifies this exact clone; the original remains available to the
      // authoritative transaction for its own atomic request/session checks.
      proofResult = await verifyProof(request.clone(), proofContext);
    } catch {
      return errorResponse("COMMIT_REJECTED", 503);
    }
    if (!validProofResult(proofResult, { path, destinationOrigin: expectedDestinationOrigin })) {
      return proofFailure(proofResult);
    }

    const parsed = await readVerifiedChoice(request, proofResult.verifiedRequest.bodySha256, cryptoProvider);
    if (!parsed.ok) {
      if (parsed.code === "unauthorized") return errorResponse("UNAUTHORIZED", 401);
      if (parsed.code === "unavailable") return errorResponse("COMMIT_REJECTED", 503);
      return errorResponse(parsed.code, 400);
    }
    if (request.bodyUsed) return errorResponse("COMMIT_REJECTED", 503);

    let transactionResult;
    try {
      transactionResult = await voteTransaction.castVote({
        request,
        battleId,
        choice: parsed.choice,
        verifiedRequest: proofResult.verifiedRequest,
      });
    } catch {
      return errorResponse("COMMIT_REJECTED", 503);
    }

    if (!isRecord(transactionResult)) return errorResponse("COMMIT_REJECTED", 503);
    if (transactionResult.outcome === "committed" || transactionResult.outcome === "replayed") {
      if (transactionResult.choice !== parsed.choice) return errorResponse("COMMIT_REJECTED", 503);
      return jsonResponse({
        choice: transactionResult.choice,
        replayed: transactionResult.outcome === "replayed",
      });
    }
    if (transactionResult.outcome === "rejected"
        && Object.hasOwn(SAFE_REJECTIONS, transactionResult.code)) {
      return errorResponse(
        transactionResult.code,
        SAFE_REJECTIONS[transactionResult.code],
      );
    }
    return errorResponse("COMMIT_REJECTED", 503);
  };
}
