import { createHash, createPublicKey } from "node:crypto";

const VERSION = "LOGIN-PROOF-V1";
const OPAQUE_ID = /^[A-Za-z0-9_-]{16,128}$/u;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const SHA256_HEX = /^[0-9a-f]{64}$/u;
const TRANSPORTS = new Set(["ble", "cable", "hybrid", "internal", "nfc", "smart-card", "usb"]);
const CEREMONY_FIELDS = Object.freeze([
  "ceremonyId", "challenge", "ceremonyDigest", "expiresAtMs", "consumedAtMs",
]);
const CREDENTIAL_FIELDS = Object.freeze([
  "credentialId", "actorId", "devicePublicKeySha256", "devicePublicKeyJwkJson",
  "publicKey", "counter", "newCounter",
]);
const PROOF_FIELDS = Object.freeze([
  "version", "issuer", "audience", "proofId", "actorId", "devicePublicKeySha256",
  "issuedAtMs", "expiresAtMs", "ceremonyId", "ceremonyDigest",
]);
const READ_FIELDS = Object.freeze(["ceremonyId", "credentialId", "assertionSha256"]);
const REJECTED = Object.freeze({ outcome: "rejected", proof: null });
const UNAVAILABLE = Object.freeze({ outcome: "unavailable", proof: null });

const READ_LOGIN_STATE = [
  "SELECT c.ceremony_id,c.issuer,c.actor_id,c.device_id,c.challenge,c.ceremony_digest,",
  "       c.expires_at_ms,c.consumed_at_ms,c.session_epoch,c.actor_epoch,c.device_key_epoch,",
  "       w.credential_id,w.public_key_cose,w.counter,w.transports_json,w.active,",
  "       w.device_public_key_sha256,w.session_epoch AS credential_session_epoch,",
  "       w.actor_epoch AS credential_actor_epoch,w.device_key_epoch AS credential_device_key_epoch,",
  "       b.person_id,a.session_epoch AS current_session_epoch,a.actor_epoch AS current_actor_epoch,",
  "       a.revoked_at_ms AS actor_revoked_at_ms,d.person_id AS device_person_id,",
  "       d.device_key_epoch AS current_device_key_epoch,d.revoked_at_ms AS device_revoked_at_ms,",
  "       d.public_key_jwk_json,p.proof_id,p.proof_version,p.issuer AS proof_issuer,",
  "       p.audience AS proof_audience,p.actor_id AS proof_actor_id,",
  "       p.device_public_key_sha256 AS proof_device_public_key_sha256,",
  "       p.issued_at_ms AS proof_issued_at_ms,p.expires_at_ms AS proof_expires_at_ms,",
  "       p.ceremony_id AS proof_ceremony_id,p.ceremony_digest AS proof_ceremony_digest",
  "FROM gameplay_identity_login_ceremonies c",
  "LEFT JOIN gameplay_identity_login_credentials w",
  "  ON w.credential_id=c.credential_id AND w.credential_id=?",
  "  AND w.issuer=c.issuer AND w.actor_id=c.actor_id AND w.device_id=c.device_id",
  "LEFT JOIN gameplay_identity_auth_actor_bindings b",
  "  ON b.issuer=c.issuer AND b.actor_id=c.actor_id",
  "LEFT JOIN gameplay_identity_actor_security a ON a.person_id=b.person_id",
  "LEFT JOIN gameplay_identity_devices d ON d.device_id=c.device_id AND d.person_id=b.person_id",
  "LEFT JOIN gameplay_identity_login_proof_issuances p",
  "  ON p.ceremony_id=c.ceremony_id AND p.assertion_sha256=?",
  "WHERE c.ceremony_id=? AND c.issuer=?",
  "LIMIT 2",
].join("\n");

const READ_PROOF_BY_CEREMONY = [
  "SELECT proof_id,proof_version,issuer,audience,actor_id,device_public_key_sha256,",
  "       issued_at_ms,expires_at_ms,ceremony_id,ceremony_digest,assertion_sha256",
  "FROM gameplay_identity_login_proof_issuances WHERE ceremony_id=? LIMIT 2",
].join("\n");

const READ_PRIVATE_PROOF_BY_ID = [
  "SELECT p.proof_id,p.proof_version,p.issuer,p.audience,p.actor_id,",
  "       p.device_public_key_sha256,p.issued_at_ms,p.expires_at_ms,",
  "       p.ceremony_id,p.ceremony_digest",
  "FROM gameplay_identity_login_proof_issuances p",
  "JOIN gameplay_identity_login_ceremonies c",
  "  ON c.ceremony_id=p.ceremony_id AND c.issuer=p.issuer",
  "  AND c.actor_id=p.actor_id AND c.ceremony_digest=p.ceremony_digest",
  "WHERE p.proof_id=? AND p.issuer=? AND c.consumed_at_ms IS NOT NULL",
  "  AND c.consumed_at_ms<=p.issued_at_ms AND c.expires_at_ms>p.issued_at_ms",
  "LIMIT 2",
].join("\n");

const PRIVATE_PROOF_ROW_FIELDS = Object.freeze([
  "proof_id", "proof_version", "issuer", "audience", "actor_id",
  "device_public_key_sha256", "issued_at_ms", "expires_at_ms",
  "ceremony_id", "ceremony_digest",
]);

const TRUSTED_CURRENT_STATE = [
  "SELECT 1 FROM gameplay_identity_login_ceremonies c",
  "JOIN gameplay_identity_login_credentials w",
  "  ON w.credential_id=? AND w.issuer=c.issuer AND w.actor_id=c.actor_id AND w.device_id=c.device_id",
  "  AND w.credential_id=c.credential_id",
  "JOIN gameplay_identity_auth_actor_bindings b ON b.issuer=c.issuer AND b.actor_id=c.actor_id",
  "JOIN gameplay_identity_actor_security a ON a.person_id=b.person_id",
  "JOIN gameplay_identity_devices d ON d.device_id=c.device_id AND d.person_id=b.person_id",
  "WHERE c.ceremony_id=? AND c.issuer=? AND c.actor_id=? AND c.device_id=w.device_id",
  "  AND c.challenge=? AND c.ceremony_digest=? AND c.expires_at_ms=? AND c.expires_at_ms>?",
  "  AND c.session_epoch=a.session_epoch AND c.actor_epoch=a.actor_epoch",
  "  AND c.device_key_epoch=d.device_key_epoch",
  "  AND w.session_epoch=a.session_epoch AND w.actor_epoch=a.actor_epoch",
  "  AND w.device_key_epoch=d.device_key_epoch AND w.device_public_key_sha256=?",
  "  AND w.counter=? AND w.public_key_cose=? AND w.active=1",
  "  AND a.revoked_at_ms IS NULL AND d.revoked_at_ms IS NULL",
  "  AND d.public_key_jwk_json=?",
].join("\n");

const CONSUME_CEREMONY = [
  "UPDATE gameplay_identity_login_ceremonies SET consumed_at_ms=?",
  "WHERE ceremony_id=? AND issuer=? AND actor_id=? AND challenge=? AND ceremony_digest=?",
  "  AND expires_at_ms=? AND consumed_at_ms IS NULL AND EXISTS (", TRUSTED_CURRENT_STATE, ")",
].join("\n");

const ADVANCE_COUNTER = [
  "UPDATE gameplay_identity_login_credentials SET counter=?",
  "WHERE credential_id=? AND issuer=? AND actor_id=? AND device_public_key_sha256=?",
  "  AND counter=? AND public_key_cose=? AND active=1",
  "  AND EXISTS (SELECT 1 FROM gameplay_identity_login_ceremonies c",
  "    JOIN gameplay_identity_auth_actor_bindings b ON b.issuer=c.issuer AND b.actor_id=c.actor_id",
  "    JOIN gameplay_identity_actor_security a ON a.person_id=b.person_id",
  "    JOIN gameplay_identity_devices d ON d.device_id=c.device_id AND d.person_id=b.person_id",
  "    WHERE c.ceremony_id=? AND c.issuer=? AND c.actor_id=? AND c.device_id=gameplay_identity_login_credentials.device_id",
  "      AND c.credential_id=gameplay_identity_login_credentials.credential_id",
  "      AND c.challenge=? AND c.ceremony_digest=? AND c.expires_at_ms=? AND c.consumed_at_ms=?",
  "      AND c.session_epoch=a.session_epoch AND c.actor_epoch=a.actor_epoch",
  "      AND c.device_key_epoch=d.device_key_epoch AND a.revoked_at_ms IS NULL AND d.revoked_at_ms IS NULL",
  "      AND gameplay_identity_login_credentials.session_epoch=a.session_epoch",
  "      AND gameplay_identity_login_credentials.actor_epoch=a.actor_epoch",
  "      AND gameplay_identity_login_credentials.device_key_epoch=d.device_key_epoch",
  "      AND d.public_key_jwk_json=?)",
].join("\n");

const INSERT_PROOF = [
  "INSERT INTO gameplay_identity_login_proof_issuances",
  " (proof_id,proof_version,issuer,audience,actor_id,device_public_key_sha256,",
  "  issued_at_ms,expires_at_ms,ceremony_id,ceremony_digest,assertion_sha256)",
  "SELECT ?,?,?,?,?,?,?,?,?,?,?",
  "WHERE EXISTS (SELECT 1 FROM gameplay_identity_login_ceremonies c",
  "  JOIN gameplay_identity_login_credentials w",
  "    ON w.credential_id=? AND w.issuer=c.issuer AND w.actor_id=c.actor_id AND w.device_id=c.device_id",
  "    AND w.credential_id=c.credential_id",
  "  JOIN gameplay_identity_auth_actor_bindings b ON b.issuer=c.issuer AND b.actor_id=c.actor_id",
  "  JOIN gameplay_identity_actor_security a ON a.person_id=b.person_id",
  "  JOIN gameplay_identity_devices d ON d.device_id=c.device_id AND d.person_id=b.person_id",
  "  WHERE c.ceremony_id=? AND c.issuer=? AND c.actor_id=? AND c.challenge=? AND c.ceremony_digest=?",
  "    AND c.expires_at_ms=? AND c.consumed_at_ms=?",
  "    AND c.session_epoch=a.session_epoch AND c.actor_epoch=a.actor_epoch",
  "    AND c.device_key_epoch=d.device_key_epoch AND a.revoked_at_ms IS NULL AND d.revoked_at_ms IS NULL",
  "    AND w.active=1 AND w.counter=? AND w.public_key_cose=?",
  "    AND w.session_epoch=a.session_epoch AND w.actor_epoch=a.actor_epoch",
  "    AND w.device_key_epoch=d.device_key_epoch AND w.device_public_key_sha256=?",
  "    AND d.public_key_jwk_json=?)",
  "  AND NOT EXISTS (SELECT 1 FROM gameplay_identity_login_proof_issuances WHERE ceremony_id=?)",
  "  AND NOT EXISTS (SELECT 1 FROM gameplay_identity_login_proof_issuances WHERE proof_id=?)",
].join("\n");

const ASSERT_PREVIOUS_ONE_CHANGE = [
  "INSERT INTO gameplay_identity_login_credentials (credential_id)",
  "SELECT ? WHERE changes()<>1",
].join("\n");

function isRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactSnapshot(value, fields) {
  if (!isRecord(value)) return null;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== fields.length || keys.some(key => typeof key !== "string" || !fields.includes(key))) return null;
  const copy = Object.create(null);
  for (const field of fields) {
    const descriptor = Object.getOwnPropertyDescriptor(value, field);
    if (!descriptor || !Object.hasOwn(descriptor, "value") || descriptor.get !== undefined || descriptor.set !== undefined) return null;
    Object.defineProperty(copy, field, { value: descriptor.value, enumerable: true });
  }
  return Object.freeze(copy);
}

function validToken(value) { return typeof value === "string" && TOKEN.test(value); }
function validHash(value) { return typeof value === "string" && SHA256_HEX.test(value); }
function validId(value) { return typeof value === "string" && OPAQUE_ID.test(value); }
function validTime(value) { return Number.isSafeInteger(value) && value >= 0; }

function toBytes(value) {
  if (value instanceof Uint8Array && value.buffer instanceof ArrayBuffer && value.byteLength > 0) return new Uint8Array(value);
  if (value instanceof ArrayBuffer && value.byteLength > 0) return new Uint8Array(value.slice(0));
  // D1 returns BLOB columns as arrays of bytes.
  if (Array.isArray(value) && value.length > 0 && value.length <= 8192
      && Array.from(value).every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255)) {
    return Uint8Array.from(value);
  }
  return null;
}

function deviceKeyDigest(jwkJson) {
  if (typeof jwkJson !== "string" || jwkJson.length > 2048) return null;
  try {
    const jwk = JSON.parse(jwkJson);
    if (!isRecord(jwk) || jwk.kty !== "EC" || jwk.crv !== "P-256"
        || typeof jwk.x !== "string" || typeof jwk.y !== "string"
        || Object.hasOwn(jwk, "d")) return null;
    const spki = createPublicKey({ key: jwk, format: "jwk" }).export({ type: "spki", format: "der" });
    return createHash("sha256").update(spki).digest("hex");
  } catch {
    return null;
  }
}

function parseTransports(value) {
  if (typeof value !== "string" || value.length > 512) return null;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) && parsed.every(item => TRANSPORTS.has(item)) ? parsed : null;
  } catch {
    return null;
  }
}

function mapProof(row) {
  if (!row || !validId(row.proof_id) || row.proof_version !== VERSION
      || !validToken(row.proof_issuer) || !validToken(row.proof_audience)
      || !validId(row.proof_actor_id) || !validHash(row.proof_device_public_key_sha256)
      || !Number.isSafeInteger(row.proof_issued_at_ms) || row.proof_issued_at_ms <= 0
      || !Number.isSafeInteger(row.proof_expires_at_ms) || row.proof_expires_at_ms <= row.proof_issued_at_ms
      || !validId(row.proof_ceremony_id) || !validHash(row.proof_ceremony_digest)) return null;
  return Object.freeze({
    version: row.proof_version,
    issuer: row.proof_issuer,
    audience: row.proof_audience,
    proofId: row.proof_id,
    actorId: row.proof_actor_id,
    devicePublicKeySha256: row.proof_device_public_key_sha256,
    issuedAtMs: row.proof_issued_at_ms,
    expiresAtMs: row.proof_expires_at_ms,
    ceremonyId: row.proof_ceremony_id,
    ceremonyDigest: row.proof_ceremony_digest,
  });
}

function proofFromReceipt(row) {
  if (!row || !validId(row.proof_id) || row.proof_version !== VERSION
      || !validToken(row.issuer) || !validToken(row.audience)
      || !validId(row.actor_id) || !validHash(row.device_public_key_sha256)
      || !Number.isSafeInteger(row.issued_at_ms) || row.issued_at_ms <= 0
      || !Number.isSafeInteger(row.expires_at_ms) || row.expires_at_ms <= row.issued_at_ms
      || !validId(row.ceremony_id) || !validHash(row.ceremony_digest)
      || !validHash(row.assertion_sha256)) return null;
  return Object.freeze({
    version: row.proof_version,
    issuer: row.issuer,
    audience: row.audience,
    proofId: row.proof_id,
    actorId: row.actor_id,
    devicePublicKeySha256: row.device_public_key_sha256,
    issuedAtMs: row.issued_at_ms,
    expiresAtMs: row.expires_at_ms,
    ceremonyId: row.ceremony_id,
    ceremonyDigest: row.ceremony_digest,
  });
}

function privateProofFromRow(row, requestedProofId, issuer) {
  const value = exactSnapshot(row, PRIVATE_PROOF_ROW_FIELDS);
  if (!value || value.proof_id !== requestedProofId
      || value.proof_version !== VERSION || value.issuer !== issuer
      || !validToken(value.audience) || !validId(value.proof_id)
      || !validId(value.actor_id) || !validHash(value.device_public_key_sha256)
      || !Number.isSafeInteger(value.issued_at_ms) || value.issued_at_ms <= 0
      || !Number.isSafeInteger(value.expires_at_ms) || value.expires_at_ms <= value.issued_at_ms
      || !validId(value.ceremony_id) || !validHash(value.ceremony_digest)) return null;
  return Object.freeze({
    version: value.proof_version,
    issuer: value.issuer,
    audience: value.audience,
    proofId: value.proof_id,
    actorId: value.actor_id,
    devicePublicKeySha256: value.device_public_key_sha256,
    issuedAtMs: value.issued_at_ms,
    expiresAtMs: value.expires_at_ms,
    ceremonyId: value.ceremony_id,
    ceremonyDigest: value.ceremony_digest,
  });
}

function sameProof(left, right) {
  return PROOF_FIELDS.every(field => left[field] === right[field]);
}

function bind(db, sql, values) { return db.prepare(sql).bind(...values); }

async function allRows(query) {
  const result = await query.all();
  if (!result || result.success !== true || !Array.isArray(result.results)) throw new Error("D1 read failed");
  return result.results;
}

function proofParams(proof) {
  return [proof.proofId, proof.version, proof.issuer, proof.audience, proof.actorId,
    proof.devicePublicKeySha256, proof.issuedAtMs, proof.expiresAtMs,
    proof.ceremonyId, proof.ceremonyDigest];
}

function validStoreOptions(db, issuer) {
  return db !== null && typeof db === "object" && !Array.isArray(db)
    && typeof db.prepare === "function" && typeof db.batch === "function"
    && validToken(issuer);
}

/**
 * Bind the verifier's private store ports to the candidate D1 schema described
 * by invited-login-d1-store.test-schema.sql. That schema is test-only and is
 * not a production migration. The configured issuer is fixed server policy;
 * ceremony, credential, actor binding, device and epoch values are read only
 * from server-owned rows.
 */
export function createInvitedLoginD1Store({ db, issuer } = {}) {
  if (!validStoreOptions(db, issuer)) throw new TypeError("A trusted D1 binding and fixed issuer are required");

  async function readProof(ceremonyId) {
    const rows = await allRows(bind(db, READ_PROOF_BY_CEREMONY, [ceremonyId]));
    if (rows.length > 1) throw new Error("Duplicate proof rows for ceremony");
    if (rows.length === 0) return null;
    const proof = proofFromReceipt(rows[0]);
    if (!proof) throw new Error("Malformed stored proof");
    return { proof, assertionSha256: rows[0].assertion_sha256 };
  }

  async function readPrivateProofByIdV1(proofId) {
    if (!validId(proofId)) return null;
    const rows = await allRows(bind(db, READ_PRIVATE_PROOF_BY_ID, [proofId, issuer]));
    if (rows.length > 1) throw new Error("Ambiguous private proof rows");
    if (rows.length === 0) return null;
    const proof = privateProofFromRow(rows[0], proofId, issuer);
    if (!proof) throw new Error("Malformed stored private proof");
    return proof;
  }

  async function readLoginState(value) {
    const input = exactSnapshot(value, READ_FIELDS);
    if (!input || !validId(input.ceremonyId) || typeof input.credentialId !== "string"
        || input.credentialId.length < 1 || input.credentialId.length > 2048
        || !validHash(input.assertionSha256)) return null;
    const rows = await allRows(bind(db, READ_LOGIN_STATE, [input.credentialId,
      input.assertionSha256, input.ceremonyId, issuer]));
    if (rows.length === 0) return null;
    if (rows.length !== 1) throw new Error("Ambiguous server-owned login state");
    const row = rows[0];
    const ceremony = Object.freeze({
      ceremonyId: row.ceremony_id,
      challenge: row.challenge,
      ceremonyDigest: row.ceremony_digest,
      expiresAtMs: row.expires_at_ms,
      consumedAtMs: row.consumed_at_ms,
    });
    let credential = null;
    if (row.credential_id !== null && row.credential_id !== undefined) {
      const publicKey = toBytes(row.public_key_cose);
      const transports = parseTransports(row.transports_json);
      const currentDeviceDigest = deviceKeyDigest(row.public_key_jwk_json);
      const trusted = row.active === 1
        && row.actor_revoked_at_ms === null && row.device_revoked_at_ms === null
        && row.person_id === row.device_person_id
        && row.current_session_epoch === row.session_epoch
        && row.current_actor_epoch === row.actor_epoch
        && row.current_device_key_epoch === row.device_key_epoch
        && row.credential_session_epoch === row.current_session_epoch
        && row.credential_actor_epoch === row.current_actor_epoch
        && row.credential_device_key_epoch === row.current_device_key_epoch
        && currentDeviceDigest !== null
        && row.device_public_key_sha256 === currentDeviceDigest;
      credential = publicKey && transports
        ? Object.freeze({
          credentialId: row.credential_id,
          actorId: row.actor_id,
          devicePublicKeySha256: trusted ? currentDeviceDigest : null,
          devicePublicKeyJwkJson: trusted ? row.public_key_jwk_json : null,
          publicKey,
          counter: row.counter,
          transports: Object.freeze(transports),
          active: trusted,
        })
        : null;
    }
    let existingProof = row.proof_id === null || row.proof_id === undefined ? null : mapProof(row);
    if (row.proof_id !== null && row.proof_id !== undefined) {
      if (existingProof === null) throw new Error("Malformed stored proof");
      if (!credential?.active
          || existingProof.devicePublicKeySha256 !== credential.devicePublicKeySha256) {
        // A stale or rotated key mapping is a policy rejection, not a usable replay
        // and not a reason to reinterpret the persisted proof under a different key.
        existingProof = null;
      }
    }
    return Object.freeze({ ceremony, credential, existingProof });
  }

  async function readTrustedReplay(ceremonyId, credentialId, assertionSha256, expectedCredential) {
    const state = await readLoginState({ ceremonyId, credentialId, assertionSha256 });
    if (!state?.existingProof) return null;
    const current = state.credential;
    if (!current?.active || state.ceremony.consumedAtMs === null
        || current.devicePublicKeySha256 !== expectedCredential.devicePublicKeySha256
        || current.devicePublicKeyJwkJson !== expectedCredential.devicePublicKeyJwkJson
        || current.counter !== expectedCredential.newCounter) {
      throw new Error("Persisted proof no longer matches the trusted current login binding");
    }
    return Object.freeze({ proof: state.existingProof, assertionSha256 });
  }

  async function commitVerifiedLoginV1(value) {
    const input = exactSnapshot(value, ["proof", "assertionSha256", "expectedCeremony", "expectedCredential", "nowMs"]);
    const proof = input && exactSnapshot(input.proof, PROOF_FIELDS);
    const ceremony = input && exactSnapshot(input.expectedCeremony, CEREMONY_FIELDS);
    const credential = input && exactSnapshot(input.expectedCredential, CREDENTIAL_FIELDS);
    if (!input || !proof || !ceremony || !credential || !validHash(input.assertionSha256)
        || !validTime(input.nowMs) || !validId(proof.proofId) || proof.version !== VERSION
        || proof.issuer !== issuer || !validToken(proof.audience) || !validId(proof.actorId)
        || !validHash(proof.devicePublicKeySha256) || !Number.isSafeInteger(proof.issuedAtMs)
        || proof.issuedAtMs <= 0 || !Number.isSafeInteger(proof.expiresAtMs)
        || proof.expiresAtMs <= proof.issuedAtMs || !validId(proof.ceremonyId)
        || !validHash(proof.ceremonyDigest) || ceremony.consumedAtMs !== null
        || !validId(ceremony.ceremonyId) || !validHash(ceremony.ceremonyDigest)
        || typeof ceremony.challenge !== "string" || ceremony.challenge.length < 1
        || !Number.isSafeInteger(ceremony.expiresAtMs) || ceremony.expiresAtMs <= input.nowMs
        || proof.ceremonyId !== ceremony.ceremonyId || proof.ceremonyDigest !== ceremony.ceremonyDigest
        || !validId(credential.credentialId) || !validId(credential.actorId)
        || proof.actorId !== credential.actorId || proof.devicePublicKeySha256 !== credential.devicePublicKeySha256
        || !validHash(credential.devicePublicKeySha256)
        || typeof credential.devicePublicKeyJwkJson !== "string"
        || deviceKeyDigest(credential.devicePublicKeyJwkJson) !== credential.devicePublicKeySha256
        || !toBytes(credential.publicKey)
        || !Number.isSafeInteger(credential.counter) || credential.counter < 0
        || !Number.isSafeInteger(credential.newCounter) || credential.newCounter < 0
        || input.nowMs > proof.issuedAtMs || proof.expiresAtMs <= input.nowMs) return REJECTED;

    let current;
    try { current = await readProof(ceremony.ceremonyId); }
    catch { return UNAVAILABLE; }
    if (current) {
      if (current.assertionSha256 !== input.assertionSha256) return REJECTED;
      let replay;
      try {
        replay = await readTrustedReplay(ceremony.ceremonyId, credential.credentialId,
          input.assertionSha256, credential);
      } catch { return UNAVAILABLE; }
      return replay
        ? Object.freeze({ outcome: "replayed", proof: replay.proof })
        : REJECTED;
    }

    const publicKey = new Uint8Array(credential.publicKey);
    const trustValues = [credential.credentialId, ceremony.ceremonyId, issuer,
      credential.actorId, ceremony.challenge, ceremony.ceremonyDigest,
      ceremony.expiresAtMs, input.nowMs, credential.devicePublicKeySha256,
      credential.counter, publicKey, credential.devicePublicKeyJwkJson];
    const updates = [
      bind(db, CONSUME_CEREMONY, [input.nowMs, ceremony.ceremonyId, issuer, credential.actorId,
        ceremony.challenge, ceremony.ceremonyDigest, ceremony.expiresAtMs, ...trustValues]),
      bind(db, ASSERT_PREVIOUS_ONE_CHANGE, [credential.credentialId]),
      bind(db, ADVANCE_COUNTER, [credential.newCounter, credential.credentialId, issuer,
        credential.actorId, credential.devicePublicKeySha256, credential.counter, publicKey,
        ceremony.ceremonyId, issuer, credential.actorId, ceremony.challenge,
        ceremony.ceremonyDigest, ceremony.expiresAtMs, input.nowMs,
        credential.devicePublicKeyJwkJson]),
      bind(db, ASSERT_PREVIOUS_ONE_CHANGE, [credential.credentialId]),
      bind(db, INSERT_PROOF, [...proofParams(proof), input.assertionSha256,
        credential.credentialId, ceremony.ceremonyId, issuer, credential.actorId,
        ceremony.challenge, ceremony.ceremonyDigest, ceremony.expiresAtMs,
        input.nowMs, credential.newCounter, publicKey,
        credential.devicePublicKeySha256, credential.devicePublicKeyJwkJson,
        ceremony.ceremonyId, proof.proofId]),
      bind(db, ASSERT_PREVIOUS_ONE_CHANGE, [credential.credentialId]),
    ];
    try {
      const results = await db.batch(updates);
      const expectedChanges = [1, 0, 1, 0, 1, 0];
      if (!Array.isArray(results) || results.length !== updates.length
          || results.some((result, index) => !result || result.success !== true
            || !result.meta || !Number.isSafeInteger(result.meta.changes)
            || result.meta.changes !== expectedChanges[index])) {
        throw new Error("D1 batch returned unexpected mutation counts");
      }
    } catch (error) {
      let afterFailure;
      try { afterFailure = await readProof(ceremony.ceremonyId); }
      catch { return UNAVAILABLE; }
      if (afterFailure) {
        if (afterFailure.assertionSha256 !== input.assertionSha256) return REJECTED;
        let replay;
        try {
          replay = await readTrustedReplay(ceremony.ceremonyId, credential.credentialId,
            input.assertionSha256, credential);
        } catch { return UNAVAILABLE; }
        return replay
          ? Object.freeze({ outcome: "replayed", proof: replay.proof })
          : REJECTED;
      }
      return error instanceof Error && /constraint/i.test(error.message) ? REJECTED : UNAVAILABLE;
    }

    let persisted;
    try {
      persisted = await readTrustedReplay(ceremony.ceremonyId, credential.credentialId,
        input.assertionSha256, credential);
    } catch { return UNAVAILABLE; }
    if (!persisted) return UNAVAILABLE;
    return Object.freeze({ outcome: sameProof(persisted.proof, proof) ? "issued" : "replayed", proof: persisted.proof });
  }

  return Object.freeze({ readLoginState, commitVerifiedLoginV1, readPrivateProofByIdV1 });
}

