const LOGIN_PROOF_VERSION = "LOGIN-PROOF-V1";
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
const RECEIPT_FIELDS = Object.freeze([
  "proof_id",
  "proof_version",
  "issuer",
  "audience",
  "actor_id",
  "person_id",
  "device_id",
  "device_public_key_sha256",
  "issued_at_ms",
  "expires_at_ms",
  "ceremony_id",
  "ceremony_digest",
  "session_id",
  "created_at_ms",
]);
const CONTEXT_FIELDS = Object.freeze([
  "issuer",
  "actor_id",
  "person_id",
  "session_epoch",
  "actor_epoch",
  "actor_revoked_at_ms",
  "device_id",
  "device_person_id",
  "device_key_epoch",
  "device_revoked_at_ms",
  "public_key_jwk_json",
]);
const SESSION_READ_FIELDS = Object.freeze([
  "session_id",
  "person_id",
  "device_id",
  "api_origin",
  "session_epoch",
  "actor_epoch",
  "device_key_epoch",
  "issued_at_ms",
  "expires_at_ms",
  "revoked_at_ms",
  "current_session_epoch",
  "current_actor_epoch",
  "actor_revoked_at_ms",
  "current_device_key_epoch",
  "device_revoked_at_ms",
  "bound_issuer",
  "bound_actor_id",
]);
const OPAQUE_ID = /^[A-Za-z0-9_-]{16,128}$/u;
const PERSON_ID = /^[A-Za-z0-9_-]{1,128}$/u;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const SHA256_HEX = /^[0-9a-f]{64}$/u;
const BASE64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const JWK_ALLOWED_FIELDS = Object.freeze(["kty", "crv", "x", "y", "ext", "key_ops", "use", "alg"]);
const JWK_REQUIRED_FIELDS = Object.freeze(["kty", "crv", "x", "y"]);

const REJECTED = Object.freeze({ outcome: "rejected" });
const UNAVAILABLE = Object.freeze({ outcome: "unavailable" });

const READ_RECEIPT = [
  "SELECT proof_id,proof_version,issuer,audience,actor_id,person_id,device_id,",
  "       device_public_key_sha256,issued_at_ms,expires_at_ms,ceremony_id,",
  "       ceremony_digest,session_id,created_at_ms",
  "FROM gameplay_identity_login_proof_receipts WHERE proof_id=? LIMIT 2",
].join("\n");

const READ_CONTEXT = [
  "SELECT b.issuer,b.actor_id,b.person_id,",
  "       a.session_epoch,a.actor_epoch,a.revoked_at_ms AS actor_revoked_at_ms,",
  "       d.device_id,d.person_id AS device_person_id,d.device_key_epoch,",
  "       d.revoked_at_ms AS device_revoked_at_ms,d.public_key_jwk_json",
  "FROM gameplay_identity_auth_actor_bindings b",
  "JOIN gameplay_identity_actor_security a ON a.person_id=b.person_id",
  "JOIN gameplay_identity_devices d ON d.person_id=b.person_id",
  "WHERE b.issuer=? AND b.actor_id=?",
  "LIMIT 65",
].join("\n");

const READ_SESSION = [
  "SELECT s.session_id,s.person_id,s.device_id,s.api_origin,",
  "       s.session_epoch,s.actor_epoch,s.device_key_epoch,",
  "       s.issued_at_ms,s.expires_at_ms,s.revoked_at_ms,",
  "       a.session_epoch AS current_session_epoch,",
  "       a.actor_epoch AS current_actor_epoch,",
  "       a.revoked_at_ms AS actor_revoked_at_ms,",
  "       d.device_key_epoch AS current_device_key_epoch,",
  "       d.revoked_at_ms AS device_revoked_at_ms,",
  "       b.issuer AS bound_issuer,b.actor_id AS bound_actor_id",
  "FROM gameplay_identity_sessions s",
  "JOIN gameplay_identity_actor_security a ON a.person_id=s.person_id",
  "JOIN gameplay_identity_devices d",
  "  ON d.person_id=s.person_id AND d.device_id=s.device_id",
  "JOIN gameplay_identity_auth_actor_bindings b ON b.person_id=s.person_id",
  "WHERE s.session_id=? AND s.person_id=? AND s.device_id=?",
  "  AND b.issuer=? AND b.actor_id=?",
  "LIMIT 2",
].join("\n");

const INSERT_SESSION = [
  "INSERT INTO gameplay_identity_sessions",
  " (session_id,person_id,device_id,api_origin,session_epoch,actor_epoch,",
  "  device_key_epoch,issued_at_ms,expires_at_ms,revoked_at_ms)",
  "SELECT ?,?,?,?,?,?,?,?, ?,NULL",
  "WHERE EXISTS (",
  " SELECT 1 FROM gameplay_identity_auth_actor_bindings b",
  " JOIN gameplay_identity_actor_security a ON a.person_id=b.person_id",
  " JOIN gameplay_identity_devices d ON d.person_id=b.person_id",
  " WHERE b.issuer=? AND b.actor_id=? AND b.person_id=?",
  "   AND a.session_epoch=? AND a.actor_epoch=? AND a.revoked_at_ms IS NULL",
  "   AND d.device_id=? AND d.person_id=? AND d.device_key_epoch=?",
  "   AND d.revoked_at_ms IS NULL AND d.public_key_jwk_json=?",
  ")",
  "AND NOT EXISTS (",
  " SELECT 1 FROM gameplay_identity_login_proof_receipts WHERE proof_id=?",
  ")",
].join("\n");

const INSERT_RECEIPT = [
  "INSERT INTO gameplay_identity_login_proof_receipts",
  " (proof_id,proof_version,issuer,audience,actor_id,person_id,device_id,",
  "  device_public_key_sha256,issued_at_ms,expires_at_ms,ceremony_id,",
  "  ceremony_digest,session_id,created_at_ms)",
  " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
].join("\n");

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

function snapshotAllowedDataFields(value, allowed, required) {
  if (!isPlainRecord(value)) return null;
  const keys = Reflect.ownKeys(value);
  if (keys.some(key => typeof key !== "string" || !allowed.includes(key))
      || required.some(key => !keys.includes(key))) return null;
  const copy = Object.create(null);
  for (const field of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, field);
    if (!descriptor || !Object.hasOwn(descriptor, "value")
        || descriptor.get !== undefined || descriptor.set !== undefined) return null;
    Object.defineProperty(copy, field, { value: descriptor.value, enumerable: true });
  }
  return Object.freeze(copy);
}

function boundedActorId(value) {
  return typeof value === "string" && OPAQUE_ID.test(value);
}

function validApiOrigin(value) {
  if (typeof value !== "string" || value.length > 512) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:"
      && parsed.origin === value
      && parsed.username === ""
      && parsed.password === ""
      && parsed.pathname === "/"
      && parsed.search === ""
      && parsed.hash === "";
  } catch {
    return false;
  }
}

function safeTime(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function validProof(proof, config, nowMs) {
  if (proof.version !== LOGIN_PROOF_VERSION
      || proof.issuer !== config.issuer
      || proof.audience !== config.audience
      || !OPAQUE_ID.test(proof.proofId)
      || !boundedActorId(proof.actorId)
      || !SHA256_HEX.test(proof.devicePublicKeySha256)
      || !OPAQUE_ID.test(proof.ceremonyId)
      || !SHA256_HEX.test(proof.ceremonyDigest)
      || !Number.isSafeInteger(proof.issuedAtMs) || proof.issuedAtMs <= 0
      || !Number.isSafeInteger(proof.expiresAtMs) || proof.expiresAtMs <= proof.issuedAtMs) return false;
  return proof.issuedAtMs <= nowMs + config.maxClockSkewMs
    && proof.expiresAtMs > nowMs
    && proof.expiresAtMs - proof.issuedAtMs <= config.maxProofLifetimeMs;
}

function resultRows(result, maximum) {
  if (!result || result.success !== true || !Array.isArray(result.results)
      || result.results.length > maximum) return null;
  return result.results;
}

function validReceiptRow(row) {
  const value = snapshotExactDataFields(row, RECEIPT_FIELDS);
  if (!value
      || !OPAQUE_ID.test(value.proof_id)
      || value.proof_version !== LOGIN_PROOF_VERSION
      || !TOKEN.test(value.issuer)
      || !TOKEN.test(value.audience)
      || !boundedActorId(value.actor_id)
      || !PERSON_ID.test(value.person_id)
      || !OPAQUE_ID.test(value.device_id)
      || !SHA256_HEX.test(value.device_public_key_sha256)
      || !Number.isSafeInteger(value.issued_at_ms)
      || !Number.isSafeInteger(value.expires_at_ms)
      || value.issued_at_ms <= 0
      || value.expires_at_ms <= value.issued_at_ms
      || !OPAQUE_ID.test(value.ceremony_id)
      || !SHA256_HEX.test(value.ceremony_digest)
      || !OPAQUE_ID.test(value.session_id)
      || !safeTime(value.created_at_ms)) return null;
  return value;
}

function receiptMatchesProof(receipt, proof) {
  return receipt.proof_id === proof.proofId
    && receipt.proof_version === proof.version
    && receipt.issuer === proof.issuer
    && receipt.audience === proof.audience
    && receipt.actor_id === proof.actorId
    && receipt.device_public_key_sha256 === proof.devicePublicKeySha256
    && receipt.issued_at_ms === proof.issuedAtMs
    && receipt.expires_at_ms === proof.expiresAtMs
    && receipt.ceremony_id === proof.ceremonyId
    && receipt.ceremony_digest === proof.ceremonyDigest;
}

function proofResult(proof, outcome, sessionId) {
  const result = {
    outcome,
    proofId: proof.proofId,
    actorId: proof.actorId,
    ceremonyId: proof.ceremonyId,
    ceremonyDigest: proof.ceremonyDigest,
    devicePublicKeySha256: proof.devicePublicKeySha256,
  };
  if (sessionId !== undefined) result.sessionId = sessionId;
  return Object.freeze(result);
}

function canonicalP256Coordinate(value) {
  if (typeof value !== "string" || value.length !== 43) return false;
  let accumulator = 0;
  let bitCount = 0;
  let byteCount = 0;
  for (const character of value) {
    const digit = BASE64URL.indexOf(character);
    if (digit < 0) return false;
    accumulator = (accumulator << 6) | digit;
    bitCount += 6;
    if (bitCount >= 8) {
      bitCount -= 8;
      byteCount += 1;
      accumulator &= bitCount === 0 ? 0 : (1 << bitCount) - 1;
    }
  }
  return byteCount === 32 && bitCount === 2 && accumulator === 0;
}

function validPublicP256Jwk(value) {
  const jwk = snapshotAllowedDataFields(value, JWK_ALLOWED_FIELDS, JWK_REQUIRED_FIELDS);
  if (!jwk || jwk.kty !== "EC" || jwk.crv !== "P-256"
      || !canonicalP256Coordinate(jwk.x) || !canonicalP256Coordinate(jwk.y)
      || Object.hasOwn(jwk, "ext") && jwk.ext !== true
      || Object.hasOwn(jwk, "key_ops")
        && (!Array.isArray(jwk.key_ops) || jwk.key_ops.length !== 1 || jwk.key_ops[0] !== "verify")
      || Object.hasOwn(jwk, "use") && jwk.use !== "sig"
      || Object.hasOwn(jwk, "alg") && jwk.alg !== "ES256") return null;
  return jwk;
}

async function publicKeyDigest(jwk, cryptoProvider) {
  const subtle = cryptoProvider?.subtle;
  if (!subtle || typeof subtle.importKey !== "function"
      || typeof subtle.exportKey !== "function" || typeof subtle.digest !== "function") {
    return { outcome: "unavailable" };
  }
  try {
    const key = await subtle.importKey(
      "jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"],
    );
    const spkiDer = await subtle.exportKey("spki", key);
    if (!(spkiDer instanceof ArrayBuffer) || spkiDer.byteLength === 0) {
      return { outcome: "rejected" };
    }
    const digest = await subtle.digest("SHA-256", spkiDer);
    if (!(digest instanceof ArrayBuffer) || digest.byteLength !== 32) {
      return { outcome: "unavailable" };
    }
    const hex = Array.from(new Uint8Array(digest),
      byte => byte.toString(16).padStart(2, "0")).join("");
    return { outcome: "digest", hex };
  } catch {
    return { outcome: "rejected" };
  }
}

async function readReceipt(db, proofId) {
  try {
    const row = await db.prepare(READ_RECEIPT).bind(proofId).first();
    if (row === null || row === undefined) return { outcome: "missing" };
    const receipt = validReceiptRow(row);
    return receipt ? { outcome: "found", receipt } : { outcome: "unavailable" };
  } catch {
    return { outcome: "unavailable" };
  }
}

async function readActorDeviceContext(db, proof, cryptoProvider) {
  let results;
  try {
    results = await db.batch([
      db.prepare(READ_CONTEXT).bind(proof.issuer, proof.actorId),
    ]);
  } catch {
    return { outcome: "unavailable" };
  }
  if (!Array.isArray(results) || results.length !== 1) return { outcome: "unavailable" };
  const rows = resultRows(results[0], 64);
  if (!rows) return { outcome: "unavailable" };
  if (rows.length === 0) return { outcome: "missing" };
  if (rows.length >= 64) return { outcome: "unavailable" };

  let actor = null;
  const matchingDevices = [];
  for (const row of rows) {
    const value = snapshotExactDataFields(row, CONTEXT_FIELDS);
    if (!value
        || value.issuer !== proof.issuer
        || value.actor_id !== proof.actorId
        || !PERSON_ID.test(value.person_id)
        || !Number.isSafeInteger(value.session_epoch) || value.session_epoch < 0
        || !Number.isSafeInteger(value.actor_epoch) || value.actor_epoch < 0
        || value.actor_revoked_at_ms !== null
          && (!Number.isSafeInteger(value.actor_revoked_at_ms) || value.actor_revoked_at_ms < 0)
        || !OPAQUE_ID.test(value.device_id)
        || value.device_person_id !== value.person_id
        || !Number.isSafeInteger(value.device_key_epoch) || value.device_key_epoch < 0
        || value.device_revoked_at_ms !== null
          && (!Number.isSafeInteger(value.device_revoked_at_ms) || value.device_revoked_at_ms < 0)
        || typeof value.public_key_jwk_json !== "string") return { outcome: "unavailable" };

    const currentActor = {
      issuer: value.issuer,
      actorId: value.actor_id,
      personId: value.person_id,
      sessionEpoch: value.session_epoch,
      actorEpoch: value.actor_epoch,
      revokedAtMs: value.actor_revoked_at_ms,
    };
    if (actor && (actor.personId !== currentActor.personId
        || actor.sessionEpoch !== currentActor.sessionEpoch
        || actor.actorEpoch !== currentActor.actorEpoch
        || actor.revokedAtMs !== currentActor.revokedAtMs)) return { outcome: "unavailable" };
    actor = currentActor;

    if (value.device_revoked_at_ms !== null || value.actor_revoked_at_ms !== null) continue;
    let parsed;
    try { parsed = JSON.parse(value.public_key_jwk_json); }
    catch { return { outcome: "unavailable" }; }
    const jwk = validPublicP256Jwk(parsed);
    if (!jwk) return { outcome: "unavailable" };
    const digest = await publicKeyDigest(jwk, cryptoProvider);
    if (digest.outcome === "unavailable") return { outcome: "unavailable" };
    if (digest.outcome === "rejected") return { outcome: "unavailable" };
    if (digest.hex === proof.devicePublicKeySha256) {
      matchingDevices.push(Object.freeze({
        deviceId: value.device_id,
        personId: value.person_id,
        deviceKeyEpoch: value.device_key_epoch,
        publicKeyJwkJson: value.public_key_jwk_json,
      }));
    }
  }

  if (!actor) return { outcome: "missing" };
  if (actor.revokedAtMs !== null) return { outcome: "rejected" };
  if (matchingDevices.length === 0) return { outcome: "rejected" };
  if (matchingDevices.length !== 1) return { outcome: "unavailable" };
  return {
    outcome: "matched",
    actor: Object.freeze(actor),
    device: matchingDevices[0],
  };
}

function receiptValues(receipt) {
  return [
    receipt.proof_id,
    receipt.proof_version,
    receipt.issuer,
    receipt.audience,
    receipt.actor_id,
    receipt.person_id,
    receipt.device_id,
    receipt.device_public_key_sha256,
    receipt.issued_at_ms,
    receipt.expires_at_ms,
    receipt.ceremony_id,
    receipt.ceremony_digest,
    receipt.session_id,
    receipt.created_at_ms,
  ];
}

function sessionInsertValues(session, proof, context) {
  return [
    session.sessionId,
    session.personId,
    session.deviceId,
    session.apiOrigin,
    session.sessionEpoch,
    session.actorEpoch,
    session.deviceKeyEpoch,
    session.issuedAtMs,
    session.expiresAtMs,
    proof.issuer,
    proof.actorId,
    context.actor.personId,
    context.actor.sessionEpoch,
    context.actor.actorEpoch,
    context.device.deviceId,
    context.device.personId,
    context.device.deviceKeyEpoch,
    context.device.publicKeyJwkJson,
    proof.proofId,
  ];
}

function buildReceipt(proof, context, session, createdAtMs) {
  return Object.freeze({
    proof_id: proof.proofId,
    proof_version: proof.version,
    issuer: proof.issuer,
    audience: proof.audience,
    actor_id: proof.actorId,
    person_id: context.actor.personId,
    device_id: context.device.deviceId,
    device_public_key_sha256: proof.devicePublicKeySha256,
    issued_at_ms: proof.issuedAtMs,
    expires_at_ms: proof.expiresAtMs,
    ceremony_id: proof.ceremonyId,
    ceremony_digest: proof.ceremonyDigest,
    session_id: session.sessionId,
    created_at_ms: createdAtMs,
  });
}

function buildSessionReadValues(receipt, proof) {
  return [receipt.session_id, receipt.person_id, receipt.device_id, proof.issuer, proof.actorId];
}

function rowMatchesReceiptSession(row, receipt, config, requireCurrent) {
  const session = snapshotExactDataFields(row, SESSION_READ_FIELDS);
  if (!session
      || session.session_id !== receipt.session_id
      || session.person_id !== receipt.person_id
      || session.device_id !== receipt.device_id
      || session.api_origin !== config.apiOrigin
      || !Number.isSafeInteger(session.session_epoch) || session.session_epoch < 0
      || !Number.isSafeInteger(session.actor_epoch) || session.actor_epoch < 0
      || !Number.isSafeInteger(session.device_key_epoch) || session.device_key_epoch < 0
      || !Number.isSafeInteger(session.issued_at_ms) || session.issued_at_ms < 0
      || !Number.isSafeInteger(session.expires_at_ms) || session.expires_at_ms <= session.issued_at_ms
      || session.bound_issuer !== receipt.issuer
      || session.bound_actor_id !== receipt.actor_id) return null;
  if (requireCurrent
      && (session.revoked_at_ms !== null
        || session.actor_revoked_at_ms !== null
        || session.device_revoked_at_ms !== null
        || session.current_session_epoch !== session.session_epoch
        || session.current_actor_epoch !== session.actor_epoch
        || session.current_device_key_epoch !== session.device_key_epoch)) return null;
  return session;
}

async function readReceiptAndSession(db, proof, receipt, config, requireCurrent) {
  let results;
  try {
    results = await db.batch([
      db.prepare(READ_RECEIPT).bind(proof.proofId),
      db.prepare(READ_SESSION).bind(...buildSessionReadValues(receipt, proof)),
    ]);
  } catch {
    return { outcome: "unavailable" };
  }
  if (!Array.isArray(results) || results.length !== 2) return { outcome: "unavailable" };
  const receiptRows = resultRows(results[0], 1);
  const sessionRows = resultRows(results[1], 1);
  if (!receiptRows || !sessionRows
      || receiptRows.length !== 1 || sessionRows.length !== 1) return { outcome: "missing" };
  const stored = validReceiptRow(receiptRows[0]);
  if (!stored || !receiptMatchesProof(stored, proof)
      || stored.person_id !== receipt.person_id
      || stored.device_id !== receipt.device_id
      || stored.session_id !== receipt.session_id) return { outcome: "conflict" };
  const session = rowMatchesReceiptSession(sessionRows[0], stored, config, requireCurrent);
  if (!session) return { outcome: "unavailable" };
  return { outcome: "matched", receipt: stored, session };
}

function validBatchReceipt(results) {
  return Array.isArray(results)
    && results.length === 2
    && results.every(result => result?.success === true && result.meta?.changes === 1);
}

function committedResult(proof, sessionId) {
  return proofResult(proof, "committed", sessionId);
}

function replayResult(proof) {
  return proofResult(proof, "replayed");
}

/**
 * Create the server-only R862 commit authority.
 *
 * verifyPrivateProof receives only proofId. It must load the private original
 * proof from its trusted server-side source, verify its provenance/signature,
 * and return the exact ten public claims from that source. It must never accept
 * browser assertion bytes or treat caller-supplied claims as proof. This module
 * compares the returned claims byte-for-byte (field values) with the request.
 *
 * The D1 adapter is injected and must be the existing trusted D1 binding. The
 * two-write batch relies on the receipt trigger in this source extension to
 * abort unless the preceding conditional R724 session INSERT changed one row.
 */
export function createInviteLoginCommitAuthority({
  db,
  verifyPrivateProof,
  issuer,
  audience,
  maxProofLifetimeMs,
  maxClockSkewMs,
  apiOrigin,
  sessionLifetimeMs,
  now = () => Date.now(),
  allocateSessionId,
  cryptoProvider = globalThis.crypto,
} = {}) {
  const configured = db !== null && typeof db === "object"
    && typeof db.prepare === "function" && typeof db.batch === "function"
    && typeof verifyPrivateProof === "function"
    && TOKEN.test(issuer) && TOKEN.test(audience)
    && Number.isSafeInteger(maxProofLifetimeMs) && maxProofLifetimeMs > 0
    && Number.isSafeInteger(maxClockSkewMs) && maxClockSkewMs > 0
    && validApiOrigin(apiOrigin)
    && Number.isSafeInteger(sessionLifetimeMs) && sessionLifetimeMs > 0
    && typeof now === "function"
    && (allocateSessionId === undefined || typeof allocateSessionId === "function");
  const config = Object.freeze({
    issuer, audience, maxProofLifetimeMs, maxClockSkewMs,
    apiOrigin, sessionLifetimeMs,
  });

  async function verifyStoredReceipt(dbBinding, proof, candidateReceipt, allowReplay) {
    if (!receiptMatchesProof(candidateReceipt, proof)) return { outcome: "conflict" };
    const result = await readReceiptAndSession(
      dbBinding, proof, candidateReceipt, config, !allowReplay,
    );
    return result;
  }

  async function commitVerifiedInviteLoginV1(proofInput) {
    if (!configured) return UNAVAILABLE;
    const input = snapshotExactDataFields(proofInput, PROOF_FIELDS);
    if (!input) return REJECTED;

    let nowMs;
    try { nowMs = now(); } catch { return UNAVAILABLE; }
    if (!safeTime(nowMs) || !validProof(input, config, nowMs)) return REJECTED;

    let verified;
    try { verified = await verifyPrivateProof(input.proofId); }
    catch { return UNAVAILABLE; }
    const privateProof = snapshotExactDataFields(verified, PROOF_FIELDS);
    if (!privateProof
        || PROOF_FIELDS.some(field => privateProof[field] !== input[field])
        || !validProof(privateProof, config, nowMs)) return REJECTED;

    const existing = await readReceipt(db, input.proofId);
    if (existing.outcome === "unavailable") return UNAVAILABLE;
    if (existing.outcome === "found") {
      const replay = await verifyStoredReceipt(db, input, existing.receipt, true);
      if (replay.outcome === "matched") return replayResult(input);
      if (replay.outcome === "conflict") return REJECTED;
      return UNAVAILABLE;
    }

    const context = await readActorDeviceContext(db, input, cryptoProvider);
    if (context.outcome === "unavailable") return UNAVAILABLE;
    if (context.outcome !== "matched") return REJECTED;

    let commitNow;
    try { commitNow = now(); } catch { return UNAVAILABLE; }
    if (!safeTime(commitNow) || !validProof(input, config, commitNow)) return REJECTED;
    const expiresAtMs = commitNow + sessionLifetimeMs;
    if (!Number.isSafeInteger(expiresAtMs) || expiresAtMs <= commitNow) return UNAVAILABLE;

    let sessionId;
    try {
      sessionId = allocateSessionId === undefined
        ? cryptoProvider?.randomUUID?.()
        : await allocateSessionId();
    } catch { return UNAVAILABLE; }
    if (!OPAQUE_ID.test(sessionId)) return UNAVAILABLE;

    const session = Object.freeze({
      sessionId,
      personId: context.actor.personId,
      deviceId: context.device.deviceId,
      apiOrigin,
      sessionEpoch: context.actor.sessionEpoch,
      actorEpoch: context.actor.actorEpoch,
      deviceKeyEpoch: context.device.deviceKeyEpoch,
      issuedAtMs: commitNow,
      expiresAtMs,
    });
    const receipt = buildReceipt(input, context, session, commitNow);

    let writes;
    try {
      writes = await db.batch([
        db.prepare(INSERT_SESSION).bind(...sessionInsertValues(session, input, context)),
        db.prepare(INSERT_RECEIPT).bind(...receiptValues(receipt)),
      ]);
    } catch {
      const afterFailure = await readReceipt(db, input.proofId);
      if (afterFailure.outcome === "found") {
        const replay = await verifyStoredReceipt(db, input, afterFailure.receipt, true);
        if (replay.outcome === "matched") return replayResult(input);
        if (replay.outcome === "conflict") return REJECTED;
      }
      return UNAVAILABLE;
    }

    if (!validBatchReceipt(writes)) {
      const afterAmbiguous = await readReceipt(db, input.proofId);
      if (afterAmbiguous.outcome === "found") {
        const replay = await verifyStoredReceipt(db, input, afterAmbiguous.receipt, true);
        if (replay.outcome === "matched") return replayResult(input);
        if (replay.outcome === "conflict") return REJECTED;
      }
      return UNAVAILABLE;
    }

    const confirmed = await readReceiptAndSession(db, input, receipt, config, true);
    if (confirmed.outcome === "matched"
        && confirmed.session.issued_at_ms === session.issuedAtMs
        && confirmed.session.expires_at_ms === session.expiresAtMs
        && confirmed.session.session_epoch === session.sessionEpoch
        && confirmed.session.actor_epoch === session.actorEpoch
        && confirmed.session.device_key_epoch === session.deviceKeyEpoch) {
      return committedResult(input, sessionId);
    }
    if (confirmed.outcome === "conflict") return REJECTED;
    return UNAVAILABLE;
  }

  return Object.freeze({ commitVerifiedInviteLoginV1 });
}
