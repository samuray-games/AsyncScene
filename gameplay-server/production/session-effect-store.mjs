const SESSION_ID_RE = /^[A-Za-z0-9_-]{16,128}$/u;
const NONCE_RE = /^[A-Za-z0-9_-]{16,64}$/u;
const METHOD_RE = /^[A-Z]{3,16}$/u;
const BODY_SHA256_RE = /^[0-9a-f]{64}$/u;
const MAX_SAFE_MS = Number.MAX_SAFE_INTEGER;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isSafeNonNegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function isPositiveBound(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function isIdentity(value) {
  return typeof value === "string"
    && value.length > 0
    && value.length <= 64
    && value.trim() === value
    && !/[\u0000-\u001f\u007f]/u.test(value);
}

function isHttpsOrigin(value) {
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

function isExpectedPath(value) {
  return typeof value === "string"
    && value.length > 0
    && value.length <= 2048
    && value.startsWith("/")
    && !value.startsWith("//")
    && !/[#\\]/u.test(value);
}

function isPreparedStatement(value) {
  return isRecord(value)
    && typeof value.bind === "function"
    && typeof value.run === "function"
    && typeof value.first === "function"
    && typeof value.all === "function";
}

function safeRevokedAt(...values) {
  for (const value of values) {
    if (value !== null) return value;
  }
  return null;
}

function unauthorized() {
  return Object.freeze({ ok: false, reason: "unauthorized" });
}

function unavailable() {
  return Object.freeze({ ok: false, reason: "unavailable" });
}

function validVerifiedRequest(value, config) {
  return isRecord(value)
    && value.scheme === "K1-SIG-V1"
    && typeof value.sessionId === "string"
    && SESSION_ID_RE.test(value.sessionId)
    && isIdentity(value.actorId)
    && value.method === config.expectedMethod
    && value.path === config.expectedPath
    && value.destinationOrigin === config.expectedDestinationOrigin
    && typeof value.nonce === "string"
    && NONCE_RE.test(value.nonce)
    && isSafeNonNegativeInteger(value.timestampMs)
    && value.timestampMs > 0
    && typeof value.bodySha256 === "string"
    && BODY_SHA256_RE.test(value.bodySha256)
    && isSafeNonNegativeInteger(value.sessionEpoch)
    && isSafeNonNegativeInteger(value.actorEpoch)
    && isSafeNonNegativeInteger(value.deviceKeyEpoch);
}

const TRUSTED_SESSION_SQL = `
SELECT
  s.session_id AS session_id,
  s.person_id AS person_id,
  s.api_origin AS api_origin,
  s.session_epoch AS session_epoch,
  a.session_epoch AS current_session_epoch,
  s.actor_epoch AS actor_epoch,
  a.actor_epoch AS current_actor_epoch,
  s.device_key_epoch AS device_key_epoch,
  d.device_key_epoch AS current_device_key_epoch,
  s.expires_at_ms AS expires_at_ms,
  s.revoked_at_ms AS session_revoked_at_ms,
  a.revoked_at_ms AS actor_revoked_at_ms,
  d.revoked_at_ms AS device_revoked_at_ms,
  d.public_key_jwk_json AS public_key_jwk_json
FROM gameplay_identity_sessions s
JOIN gameplay_persons p ON p.person_id = s.person_id
JOIN gameplay_identity_actor_security a ON a.person_id = s.person_id
JOIN gameplay_identity_devices d
  ON d.person_id = s.person_id
 AND d.device_id = s.device_id
WHERE s.session_id = ?
LIMIT 1
`;

const CONSUME_NONCE_SQL = `
INSERT INTO gameplay_identity_consumed_nonces (
  session_id,
  person_id,
  nonce,
  request_method,
  request_path,
  destination_origin,
  body_sha256,
  signature_timestamp_ms,
  verified_at_ms,
  max_clock_skew_ms,
  expires_at_ms,
  session_epoch,
  actor_epoch,
  device_key_epoch
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

const INSERT_EFFECT_GUARD_SQL = `
INSERT INTO gameplay_identity_effect_batch_guards (session_id, nonce)
VALUES (?, ?)
`;

const DELETE_EFFECT_GUARD_SQL = `
DELETE FROM gameplay_identity_effect_batch_guards
WHERE session_id = ? AND nonce = ?
`;

/**
 * Build the production D1 session/nonce transaction boundary for the R719 K1
 * proof verifier. The caller supplies the server-imported verifier factory;
 * it is bound here to the trusted session resolver and approved server config.
 *
 * The actorId used by K1 is the existing immutable gameplay_persons.person_id.
 * No client-supplied identity or SQL is accepted. The trusted route composes
 * one prepared authoritative effect statement; this module batches that
 * statement with current-state recheck and nonce insertion. A guard trigger
 * aborts the same batch unless the effect changes exactly one row.
 *
 * This factory does not issue sessions, create identities, authorize an
 * operation by itself, apply schema, or call Cloudflare. D1 batch is the
 * production atomicity boundary; tests may model its documented batch contract
 * with an offline SQLite adapter but do not claim native D1 execution.
 */
export function createSessionEffectStore({
  db,
  createK1Verifier,
  expectedDestinationOrigin,
  expectedMethod,
  expectedPath,
  approvedSettings,
  now = () => Date.now(),
} = {}) {
  const validConfig = isRecord(db)
    && typeof db.prepare === "function"
    && typeof db.batch === "function"
    && typeof createK1Verifier === "function"
    && isHttpsOrigin(expectedDestinationOrigin)
    && typeof expectedMethod === "string"
    && METHOD_RE.test(expectedMethod)
    && isExpectedPath(expectedPath)
    && isRecord(approvedSettings)
    && isPositiveBound(approvedSettings.maxClockSkewMs)
    && isPositiveBound(approvedSettings.maxBodyBytes)
    && typeof now === "function";

  if (!validConfig) {
    return Object.freeze({
      async resolveTrustedSession() {
        return null;
      },
      async applySignedRequest() {
        return unavailable();
      },
    });
  }

  const config = Object.freeze({
    expectedDestinationOrigin,
    expectedMethod,
    expectedPath,
    approvedSettings: Object.freeze({
      maxClockSkewMs: approvedSettings.maxClockSkewMs,
      maxBodyBytes: approvedSettings.maxBodyBytes,
    }),
    now,
  });
  const maxClockSkewMs = config.approvedSettings.maxClockSkewMs;

  async function resolveTrustedSession(sessionId) {
    if (typeof sessionId !== "string" || !SESSION_ID_RE.test(sessionId)) return null;
    try {
      const row = await db.prepare(TRUSTED_SESSION_SQL).bind(sessionId).first();
      if (!row || typeof row.public_key_jwk_json !== "string") return null;

      let devicePublicKeyJwk;
      try {
        devicePublicKeyJwk = JSON.parse(row.public_key_jwk_json);
      } catch {
        return null;
      }

      const revokedAt = safeRevokedAt(
        row.session_revoked_at_ms,
        row.device_revoked_at_ms,
        row.actor_revoked_at_ms,
      );
      return Object.freeze({
        sessionId: row.session_id,
        actorId: row.person_id,
        personId: row.person_id,
        active: true,
        revokedAt,
        apiOrigin: row.api_origin,
        expiresAtMs: row.expires_at_ms,
        sessionEpoch: row.session_epoch,
        currentSessionEpoch: row.current_session_epoch,
        actorEpoch: row.actor_epoch,
        currentActorEpoch: row.current_actor_epoch,
        deviceKeyEpoch: row.device_key_epoch,
        currentDeviceKeyEpoch: row.current_device_key_epoch,
        devicePublicKeyJwk: Object.freeze(devicePublicKeyJwk),
      });
    } catch {
      return null;
    }
  }

  let verifier;
  try {
    verifier = createK1Verifier({
      expectedDestinationOrigin,
      expectedMethod,
      expectedPath,
      approvedSettings: config.approvedSettings,
      resolveTrustedSession,
      now,
    });
  } catch {
    verifier = null;
  }

  async function applySignedRequest({ request, composeTrustedEffect } = {}) {
    if (typeof verifier !== "function"
        || typeof composeTrustedEffect !== "function"
        || !request
        || typeof request.clone !== "function") {
      return unavailable();
    }

    try {
      const verification = await verifier(request);
      if (!isRecord(verification)
          || verification.ok !== true
          || !validVerifiedRequest(verification.verifiedRequest, config)) {
        return unauthorized();
      }

      const proof = verification.verifiedRequest;
      const verifiedAtMs = now();
      const expiresAtMs = proof.timestampMs + maxClockSkewMs;
      if (!isSafeNonNegativeInteger(verifiedAtMs)
          || !Number.isSafeInteger(expiresAtMs)
          || expiresAtMs > MAX_SAFE_MS
          || Math.abs(verifiedAtMs - proof.timestampMs) > maxClockSkewMs) {
        return unauthorized();
      }

      const effectStatement = composeTrustedEffect(Object.freeze({
        request,
        actorId: proof.actorId,
        personId: proof.actorId,
        verifiedRequest: proof,
      }));
      if (!isPreparedStatement(effectStatement)
          || typeof effectStatement.then === "function") return unauthorized();

      const nonceStatement = db.prepare(CONSUME_NONCE_SQL).bind(
        proof.sessionId,
        proof.actorId,
        proof.nonce,
        proof.method,
        proof.path,
        proof.destinationOrigin,
        proof.bodySha256,
        proof.timestampMs,
        verifiedAtMs,
        maxClockSkewMs,
        expiresAtMs,
        proof.sessionEpoch,
        proof.actorEpoch,
        proof.deviceKeyEpoch,
      );
      const insertGuard = db.prepare(INSERT_EFFECT_GUARD_SQL)
        .bind(proof.sessionId, proof.nonce);
      const deleteGuard = db.prepare(DELETE_EFFECT_GUARD_SQL)
        .bind(proof.sessionId, proof.nonce);

      const results = await db.batch([
        nonceStatement,
        effectStatement,
        insertGuard,
        deleteGuard,
      ]);
      if (!Array.isArray(results)
          || results.length !== 4
          || results.some(result => !result || result.success !== true)
          // D1 counts trigger writes here; the SQL guard enforces one direct change.
          || !Number.isSafeInteger(results[1].meta?.changes)
          || results[1].meta.changes < 1
          || results[2].meta?.changes !== 1
          || results[3].meta?.changes !== 1) {
        return unavailable();
      }

      return Object.freeze({
        ok: true,
        effectApplied: true,
        nonceConsumed: true,
      });
    } catch {
      // D1 batch errors abort and roll back the nonce and effect together.
      return unauthorized();
    }
  }

  return Object.freeze({
    resolveTrustedSession,
    applySignedRequest,
  });
}
