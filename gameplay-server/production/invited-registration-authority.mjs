import { createHash, randomBytes } from "node:crypto";
import { decideInvitedRegistration } from "./invited-registration-replay-guard.mjs";

const OPAQUE_ID = /^[A-Za-z0-9_-]{16,128}$/u;
const PERSON_ID = /^[A-Za-z0-9_-]{1,64}$/u;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const SHA256 = /^[0-9a-f]{64}$/u;
const FIRST_LOGIN_CEREMONY_LIFETIME_MS = 300_000;
const ENROLLMENT_FIELDS = Object.freeze(["contractVersion", "consistency", "invitation", "registration", "credential", "ceremony", "nowMs"]);
const ENROLLMENT_CREDENTIAL_FIELDS = Object.freeze(["credentialId", "publicKeyCose", "counter", "devicePublicKeySha256", "sessionEpoch", "actorEpoch", "deviceKeyEpoch"]);
const VERIFIED_CREDENTIAL_ID = /^[A-Za-z0-9_-]{16,1024}$/u;
const VERIFIED_FIELDS = Object.freeze([
  "verified", "context", "inviteDigestSha256", "issuer",
  "actorId", "publicKeySha256", "verifiedAtMs",
]);
const JWK_FIELDS = Object.freeze(["kty", "crv", "x", "y"]);

const READ_INVITE = [
  "SELECT invite_digest_sha256, issued_at_ms, expires_at_ms, revoked_at_ms,",
  "       consumed_at_ms, consumed_issuer, consumed_actor_id, consumed_person_id,",
  "       consumed_device_id, consumed_public_key_sha256, consumed_session_epoch,",
  "       consumed_actor_epoch, consumed_device_key_epoch",
  "FROM gameplay_identity_registration_invites",
  "WHERE invite_digest_sha256 = ?",
  "LIMIT 2",
].join("\n");

const READ_ACTOR = [
  "SELECT b.issuer, b.actor_id, b.person_id,",
  "       a.session_epoch, a.actor_epoch, a.revoked_at_ms",
  "FROM gameplay_identity_auth_actor_bindings b",
  "LEFT JOIN gameplay_identity_actor_security a ON a.person_id = b.person_id",
  "WHERE b.issuer = ? AND b.actor_id = ?",
  "LIMIT 2",
].join("\n");

const READ_DEVICE = [
  "SELECT device_id, person_id, device_key_epoch, revoked_at_ms, public_key_jwk_json",
  "FROM gameplay_identity_devices",
  "WHERE device_id = ?",
  "LIMIT 2",
].join("\n");

const READ_RECEIPT = [
  "SELECT person_id",
  "FROM gameplay_person_registration_requests",
  "WHERE idempotency_key_sha256 = ?",
  "LIMIT 2",
].join("\n");

function isRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactData(value, fields) {
  if (!isRecord(value)) return null;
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

function resultRows(result) {
  if (!result || result.success !== true || !Array.isArray(result.results)
      || result.results.length > 2) return null;
  return result.results;
}

function readRows(results, index) {
  if (!Array.isArray(results) || !results[index]) return null;
  return resultRows(results[index]);
}

function mapInvite(row) {
  if (!row || typeof row !== "object") return null;
  return Object.freeze({
    snapshotId: row.snapshot_id,
    digestSha256: row.invite_digest_sha256,
    issuedAtMs: row.issued_at_ms,
    expiresAtMs: row.expires_at_ms,
    revokedAtMs: row.revoked_at_ms,
    consumedAtMs: row.consumed_at_ms,
    consumedIssuer: row.consumed_issuer,
    consumedActorId: row.consumed_actor_id,
    consumedPersonId: row.consumed_person_id,
    consumedDeviceId: row.consumed_device_id,
    consumedPublicKeySha256: row.consumed_public_key_sha256,
    consumedSessionEpoch: row.consumed_session_epoch,
    consumedActorEpoch: row.consumed_actor_epoch,
    consumedDeviceKeyEpoch: row.consumed_device_key_epoch,
  });
}

function normalizeJwk(value) {
  const jwk = exactData(value, JWK_FIELDS);
  if (!jwk || jwk.kty !== "EC" || jwk.crv !== "P-256"
      || typeof jwk.x !== "string" || !/^[A-Za-z0-9_-]{43}$/u.test(jwk.x)
      || typeof jwk.y !== "string" || !/^[A-Za-z0-9_-]{43}$/u.test(jwk.y)) return null;
  return Object.freeze({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y });
}

function createFirstLoginCeremony({ issuer, actorId, deviceId, credentialId, sessionEpoch, actorEpoch, deviceKeyEpoch, nowMs }) {
  if (!VERIFIED_CREDENTIAL_ID.test(credentialId) || !Number.isSafeInteger(nowMs) || nowMs < 0) return null;
  const ceremonyId = randomBytes(24).toString("base64url");
  const challenge = randomBytes(32).toString("base64url");
  const expiresAtMs = nowMs + FIRST_LOGIN_CEREMONY_LIFETIME_MS;
  if (!OPAQUE_ID.test(ceremonyId) || !Number.isSafeInteger(expiresAtMs)
      || expiresAtMs <= nowMs) return null;
  const ceremonyDigest = createHash("sha256").update(ceremonyId).update("\n")
    .update(challenge).update("\n").update(String(expiresAtMs)).digest("hex");
  return Object.freeze({
    ceremonyId, issuer, actorId, deviceId, credentialId, challenge, ceremonyDigest,
    expiresAtMs, consumedAtMs: null, sessionEpoch, actorEpoch, deviceKeyEpoch,
  });
}

function eligibleInviteSql() {
  return [
    "EXISTS (SELECT 1 FROM gameplay_identity_registration_invites i",
    " WHERE i.invite_digest_sha256 = ?",
    "   AND i.revoked_at_ms IS NULL",
    "   AND i.consumed_at_ms IS NULL",
    "   AND i.issued_at_ms <= ?",
    "   AND i.expires_at_ms > ?)",
  ].join("\n");
}

function makeStatements({ digest, issuer, actorId, personId, deviceId, jwkJson, publicKeySha256, nowMs, verifiedAtMs }) {
  const eligible = eligibleInviteSql();
  return [
    {
      sql: [
        "INSERT INTO gameplay_persons (person_id, created_at_ms)",
        "SELECT ?, ?",
        "WHERE " + eligible,
        "  AND NOT EXISTS (SELECT 1 FROM gameplay_identity_auth_actor_bindings b",
        "                  WHERE b.issuer = ? AND b.actor_id = ?)",
        "  AND NOT EXISTS (SELECT 1 FROM gameplay_identity_devices d",
        "                  WHERE d.device_id = ?)",
      ].join("\n"),
      values: [personId, nowMs, digest, verifiedAtMs, nowMs, issuer, actorId, deviceId],
    },
    {
      sql: [
        "INSERT INTO gameplay_identity_actor_security",
        "  (person_id, session_epoch, actor_epoch, revoked_at_ms, updated_at_ms)",
        "SELECT ?, 0, 0, NULL, ?",
        "WHERE EXISTS (SELECT 1 FROM gameplay_persons p WHERE p.person_id = ?)",
        "  AND " + eligible,
      ].join("\n"),
      values: [personId, nowMs, personId, digest, verifiedAtMs, nowMs],
    },
    {
      sql: [
        "INSERT INTO gameplay_identity_devices",
        "  (device_id, person_id, device_key_epoch, public_key_jwk_json, revoked_at_ms, created_at_ms)",
        "SELECT ?, ?, 0, ?, NULL, ?",
        "WHERE EXISTS (SELECT 1 FROM gameplay_persons p WHERE p.person_id = ?)",
        "  AND " + eligible,
      ].join("\n"),
      values: [deviceId, personId, jwkJson, nowMs, personId, digest, verifiedAtMs, nowMs],
    },
    {
      sql: [
        "INSERT INTO gameplay_identity_auth_actor_bindings (issuer, actor_id, person_id, linked_at_ms)",
        "SELECT ?, ?, ?, ?",
        "WHERE EXISTS (SELECT 1 FROM gameplay_persons p WHERE p.person_id = ?)",
        "  AND " + eligible,
      ].join("\n"),
      values: [issuer, actorId, personId, nowMs, personId, digest, verifiedAtMs, nowMs],
    },
    {
      sql: [
        "INSERT INTO gameplay_person_registration_requests",
        "  (idempotency_key_sha256, person_id, created_at_ms)",
        "SELECT ?, ?, ?",
        "WHERE EXISTS (SELECT 1 FROM gameplay_persons p WHERE p.person_id = ?)",
        "  AND " + eligible,
      ].join("\n"),
      values: [digest, personId, nowMs, personId, digest, verifiedAtMs, nowMs],
    },
    {
      sql: [
        "UPDATE gameplay_identity_registration_invites",
        "SET consumed_at_ms = ?, consumed_issuer = ?, consumed_actor_id = ?,",
        "    consumed_person_id = ?, consumed_device_id = ?,",
        "    consumed_public_key_sha256 = ?, consumed_session_epoch = 0,",
        "    consumed_actor_epoch = 0, consumed_device_key_epoch = 0",
        "WHERE invite_digest_sha256 = ?",
        "  AND revoked_at_ms IS NULL AND consumed_at_ms IS NULL",
        "  AND issued_at_ms <= ? AND expires_at_ms > ?",
        "  AND EXISTS (SELECT 1 FROM gameplay_persons p WHERE p.person_id = ?)",
        "  AND EXISTS (SELECT 1 FROM gameplay_identity_actor_security a",
        "              WHERE a.person_id = ? AND a.session_epoch = 0 AND a.actor_epoch = 0",
        "                AND a.revoked_at_ms IS NULL)",
        "  AND EXISTS (SELECT 1 FROM gameplay_identity_devices d",
        "              WHERE d.device_id = ? AND d.person_id = ?",
        "                AND d.device_key_epoch = 0 AND d.revoked_at_ms IS NULL)",
        "  AND EXISTS (SELECT 1 FROM gameplay_identity_auth_actor_bindings b",
        "              WHERE b.issuer = ? AND b.actor_id = ? AND b.person_id = ?)",
        "  AND EXISTS (SELECT 1 FROM gameplay_person_registration_requests r",
        "              WHERE r.idempotency_key_sha256 = ? AND r.person_id = ?)",
      ].join("\n"),
      values: [
        nowMs, issuer, actorId, personId, deviceId, publicKeySha256,
        digest, verifiedAtMs, nowMs, personId, personId, deviceId, personId,
        issuer, actorId, personId, digest, personId,
      ],
    },
  ];
}

async function firstRow(db, sql, values) {
  const row = await db.prepare(sql).bind(...values).first();
  return row ?? null;
}

async function loadSnapshot(db, { proof, snapshotId, deviceId }) {
  const results = await db.batch([
    db.prepare(READ_INVITE).bind(proof.inviteDigestSha256),
    db.prepare(READ_ACTOR).bind(proof.issuer, proof.actorId),
    db.prepare(READ_DEVICE).bind(deviceId),
    db.prepare(READ_RECEIPT).bind(proof.inviteDigestSha256),
  ]);
  if (!Array.isArray(results) || results.length !== 4) return null;
  const inviteRows = readRows(results, 0);
  const actorRows = readRows(results, 1);
  const deviceRows = readRows(results, 2);
  const receiptRows = readRows(results, 3);
  if (!inviteRows || inviteRows.length !== 1
      || !actorRows || actorRows.length > 1
      || !deviceRows || deviceRows.length > 1
      || !receiptRows || receiptRows.length > 1) return null;

  const row = inviteRows[0];
  const invite = mapInvite({ ...row, snapshot_id: snapshotId });
  const actorRow = actorRows[0];
  const deviceRow = deviceRows[0];
  const actor = actorRow ? Object.freeze({
    snapshotId,
    issuer: actorRow.issuer,
    actorId: actorRow.actor_id,
    personId: actorRow.person_id,
    actorEpoch: actorRow.actor_epoch,
    sessionEpoch: actorRow.session_epoch,
    revokedAtMs: actorRow.revoked_at_ms,
  }) : null;
  const device = deviceRow ? Object.freeze({
    snapshotId,
    deviceId: deviceRow.device_id,
    personId: deviceRow.person_id,
    publicKeySha256: proof.publicKeySha256,
    deviceKeyEpoch: deviceRow.device_key_epoch,
    revokedAtMs: deviceRow.revoked_at_ms,
  }) : null;

  return Object.freeze({
    snapshot: Object.freeze({
      format: "INVITED-REGISTRATION-SNAPSHOT-V2",
      authority: "trusted-gameplay-d1",
      consistency: "single-transaction",
      snapshotId,
      intent: row.consumed_at_ms === null ? "first_use" : "replay",
      nowMs: proof.nowMs,
      proof: proof.decisionProof,
      invite,
      actor,
      device,
    }),
    inviteRow: row,
    deviceRow,
    receiptRow: receiptRows[0] ?? null,
  });
}

async function readSnapshot(db, proof, snapshotId, deviceId) {
  try {
    return await loadSnapshot(db, { proof, snapshotId, deviceId });
  } catch {
    return null;
  }
}

function matchesRegistrationReceipt(snapshot, digest) {
  return snapshot?.receiptRow
    && snapshot.receiptRow.person_id === snapshot.inviteRow.consumed_person_id
    && snapshot.inviteRow.consumed_person_id !== null
    && digest === snapshot.inviteRow.invite_digest_sha256;
}

function validBatchReceipt(results, expectedLength = 6, hasEnrollmentGuard = false) {
  return Array.isArray(results) && results.length === expectedLength
    // D1 includes the guard's trigger deletion; SQLite fixtures report only its insert.
    && results.every((result, index) => result?.success === true
      && (result.meta?.changes === 1
        || (hasEnrollmentGuard && index === expectedLength - 1 && result.meta?.changes === 2)));
}

/**
 * Internal-only first-use registration boundary. The caller must be a trusted
 * server-side composition that supplies an already verified proof envelope and
 * an independently checked game key. Never pass a browser identity, raw invite,
 * request/session credential, API key, or secret to this module.
 *
 * R724/R785 schemas are source contracts only; this module neither applies them
 * nor issues sessions. D1 batch is the atomic write boundary. Conditional first
 * insertion anchors all later writes to a new server-allocated canonical person;
 * D1 errors roll back the batch, and zero-row branches stay no-op throughout.
 */
export function createInvitedRegistrationAuthority({
  db,
  verifyRegistrationProof,
  matchGameKey,
  readVerifiedDevicePublicJwk = null,
  allocateId,
  expectedIssuer,
  expectedContext,
  now = () => Date.now(),
  credentialEnrollmentStore = null,
  verifyCredentialEnrollment = null,
} = {}) {
  const validConfig = db !== null && typeof db === "object"
    && typeof db.prepare === "function"
    && typeof db.batch === "function"
    && typeof verifyRegistrationProof === "function"
    && typeof matchGameKey === "function"
    && (readVerifiedDevicePublicJwk === null || typeof readVerifiedDevicePublicJwk === "function")
    && typeof allocateId === "function"
    && typeof now === "function"
    && typeof expectedIssuer === "string" && TOKEN.test(expectedIssuer)
    && typeof expectedContext === "string" && TOKEN.test(expectedContext)
    && ((credentialEnrollmentStore === null && verifyCredentialEnrollment === null)
      || (credentialEnrollmentStore && typeof credentialEnrollmentStore.prepareEnrollmentStatements === "function"
        && typeof credentialEnrollmentStore.verifyEnrollmentReceipt === "function"
        && typeof credentialEnrollmentStore.verifyExistingEnrollment === "function"
        && typeof verifyCredentialEnrollment === "function"));

  if (!validConfig) {
    return Object.freeze({
      async register() { return Object.freeze({ outcome: "unavailable" }); },
    });
  }

  async function prove(input) {
    if (!isRecord(input) || !Object.hasOwn(input, "proofEnvelope")
        || !Object.hasOwn(input, "gameKey")) return null;
    const hasCredentialEnrollment = Object.hasOwn(input, "credentialEnrollmentEnvelope");
    if (hasCredentialEnrollment && (!credentialEnrollmentStore || !verifyCredentialEnrollment)) return null;
    let nowMs;
    try { nowMs = now(); } catch { return null; }
    if (!Number.isSafeInteger(nowMs) || nowMs < 0) return null;

    let rawProof;
    try {
      rawProof = await verifyRegistrationProof(input.proofEnvelope, Object.freeze({
        expectedIssuer, expectedContext, nowMs,
      }));
    } catch { return null; }

    const verified = exactData(rawProof, VERIFIED_FIELDS);
    if (!verified || verified.verified !== true
        || verified.context !== expectedContext
        || verified.issuer !== expectedIssuer
        || !SHA256.test(verified.inviteDigestSha256)
        || !OPAQUE_ID.test(verified.actorId)
        || !SHA256.test(verified.publicKeySha256)
        || !Number.isSafeInteger(verified.verifiedAtMs)
        || verified.verifiedAtMs < 0
        || verified.verifiedAtMs > nowMs) return null;

    let preliminarySnapshotId;
    try { preliminarySnapshotId = await allocateId("snapshot"); } catch { return null; }
    if (typeof preliminarySnapshotId !== "string" || !OPAQUE_ID.test(preliminarySnapshotId)) return null;

    let inviteHint;
    try {
      inviteHint = await firstRow(db, READ_INVITE, [verified.inviteDigestSha256]);
    } catch { return null; }
    if (!inviteHint) return null;

    let deviceId = inviteHint.consumed_at_ms === null
      ? null
      : inviteHint.consumed_device_id;
    if (deviceId === null) {
      try { deviceId = await allocateId("device"); } catch { return null; }
    }
    if (typeof deviceId !== "string" || !OPAQUE_ID.test(deviceId)) return null;

    const decisionProof = Object.freeze({
      snapshotId: preliminarySnapshotId,
      verified: true,
      inviteDigestSha256: verified.inviteDigestSha256,
      issuer: verified.issuer,
      actorId: verified.actorId,
      deviceId,
      publicKeySha256: verified.publicKeySha256,
      verifiedAtMs: verified.verifiedAtMs,
    });

    const proofContext = Object.freeze({ ...verified, deviceId, nowMs, decisionProof });
    const current = await readSnapshot(db, proofContext, preliminarySnapshotId, deviceId);
    if (!current) return null;

    let storedJwk = null;
    if (current.deviceRow?.public_key_jwk_json) {
      try { storedJwk = normalizeJwk(JSON.parse(current.deviceRow.public_key_jwk_json)); }
      catch { return null; }
      if (!storedJwk) return null;
    }

    let matched;
    try {
      matched = await matchGameKey(Object.freeze({
        gameKey: input.gameKey,
        verifiedProof: verified,
        storedPublicKeyJwk: storedJwk,
        expectedContext,
      }), readVerifiedDevicePublicJwk?.(rawProof) ?? null);
    } catch { return null; }
    if (!isRecord(matched) || matched.matched !== true
        || matched.publicKeySha256 !== verified.publicKeySha256) return null;
    const publicKeyJwk = normalizeJwk(storedJwk ?? matched.publicKeyJwk);
    if (!publicKeyJwk) return null;

    const decision = decideInvitedRegistration(current.snapshot);
    if (decision.outcome === "already_registered") {
      if (!matchesRegistrationReceipt(current, verified.inviteDigestSha256)) return Object.freeze({ outcome: "rejected" });
      if (!hasCredentialEnrollment) return Object.freeze({ outcome: "already_registered" });
      let enrollment;
      try {
        enrollment = await verifyCredentialEnrollment(input.credentialEnrollmentEnvelope, Object.freeze({
          expectedIssuer, invitation: verified, personId: current.inviteRow.consumed_person_id,
          deviceId, devicePublicKeyJwk: publicKeyJwk,
          devicePublicKeySha256: verified.publicKeySha256,
          sessionEpoch: current.inviteRow.consumed_session_epoch,
          actorEpoch: current.inviteRow.consumed_actor_epoch,
          deviceKeyEpoch: current.inviteRow.consumed_device_key_epoch,
          nowMs,
        }));
      } catch { return Object.freeze({ outcome: "unavailable" }); }
      const exact = await credentialEnrollmentStore.verifyExistingEnrollment({
        verified, registration: {
          personId: current.inviteRow.consumed_person_id, deviceId,
          devicePublicKeyJwk: publicKeyJwk, devicePublicKeySha256: verified.publicKeySha256,
          sessionEpoch: current.inviteRow.consumed_session_epoch,
          actorEpoch: current.inviteRow.consumed_actor_epoch,
          deviceKeyEpoch: current.inviteRow.consumed_device_key_epoch,
        }, enrollment, nowMs,
      });
      return exact ? Object.freeze({ outcome: "already_registered" }) : Object.freeze({ outcome: "unavailable" });
    }
    if (decision.outcome !== "candidate") return Object.freeze({ outcome: "rejected" });

    let personId;
    try { personId = await allocateId("person"); } catch {
      return Object.freeze({ outcome: "unavailable" });
    }
    if (typeof personId !== "string" || !PERSON_ID.test(personId)) {
      return Object.freeze({ outcome: "unavailable" });
    }
    let enrollmentPlan = null;
    let enrollment = null;
    let writeNowMs = nowMs;
    if (hasCredentialEnrollment) {
      try {
        enrollment = await verifyCredentialEnrollment(input.credentialEnrollmentEnvelope, Object.freeze({
          expectedIssuer, invitation: verified, personId, deviceId,
          devicePublicKeyJwk: publicKeyJwk, devicePublicKeySha256: verified.publicKeySha256,
          sessionEpoch: 0, actorEpoch: 0, deviceKeyEpoch: 0, nowMs,
        }));
        writeNowMs = now();
      } catch { return Object.freeze({ outcome: "unavailable" }); }
      if (!Number.isSafeInteger(writeNowMs) || writeNowMs < 0) return Object.freeze({ outcome: "unavailable" });
      const enrollmentData = exactData(enrollment, ENROLLMENT_FIELDS);
      const credentialData = enrollmentData && exactData(enrollmentData.credential, ENROLLMENT_CREDENTIAL_FIELDS);
      if (!enrollmentData || enrollmentData.contractVersion !== "INVITED-CREDENTIAL-ENROLLMENT-CANDIDATE-V1"
          || enrollmentData.consistency !== "single-transaction" || !credentialData
          || typeof credentialData.credentialId !== "string") {
        return Object.freeze({ outcome: "unavailable" });
      }
      const firstLoginCeremony = createFirstLoginCeremony({
        issuer: expectedIssuer, actorId: verified.actorId, deviceId,
        credentialId: credentialData.credentialId, sessionEpoch: 0, actorEpoch: 0,
        deviceKeyEpoch: 0, nowMs: writeNowMs,
      });
      if (!firstLoginCeremony) return Object.freeze({ outcome: "unavailable" });
      enrollmentPlan = credentialEnrollmentStore.prepareEnrollmentStatements({
        verified, registration: {
          personId, deviceId, devicePublicKeyJwk: publicKeyJwk,
          devicePublicKeySha256: verified.publicKeySha256,
          sessionEpoch: 0, actorEpoch: 0, deviceKeyEpoch: 0,
        }, enrollment, firstLoginCeremony, nowMs: writeNowMs,
      });
      if (!enrollmentPlan || !Array.isArray(enrollmentPlan.statements)
          || enrollmentPlan.statements.length !== 5
          || !enrollmentPlan.firstLoginCeremony) return Object.freeze({ outcome: "rejected" });
    }
    const proof = current.snapshot.proof;
    const statements = makeStatements({
      digest: verified.inviteDigestSha256,
      issuer: verified.issuer,
      actorId: verified.actorId,
      personId,
      deviceId,
      jwkJson: JSON.stringify(publicKeyJwk),
      publicKeySha256: verified.publicKeySha256,
      nowMs: writeNowMs,
      verifiedAtMs: verified.verifiedAtMs,
    });
    let results;
    const statementCount = statements.length + (enrollmentPlan?.statements.length ?? 0);
    try {
      const batch = statements.map(statement => db.prepare(statement.sql).bind(...statement.values));
      // Enrollment statements are already bound D1 statements. Do not re-prepare them.
      if (enrollmentPlan) batch.push(...enrollmentPlan.statements);
      results = await db.batch(batch);
    } catch {
      return Object.freeze({ outcome: "unavailable" });
    }

    if (!validBatchReceipt(results, statementCount, Boolean(enrollmentPlan))) return Object.freeze({ outcome: "unavailable" });

    const after = await confirmCommitted(db, verified, decisionProof, deviceId);
    if (!after || after.inviteRow.consumed_person_id !== personId) {
      return Object.freeze({ outcome: "unavailable" });
    }
    if (enrollmentPlan && !await credentialEnrollmentStore.verifyEnrollmentReceipt(enrollmentPlan.expectedReceipt)) {
      return Object.freeze({ outcome: "unavailable" });
    }
    if (enrollmentPlan) {
      const { ceremonyId, challenge, ceremonyDigest, expiresAtMs } = enrollmentPlan.firstLoginCeremony;
      return Object.freeze({ outcome: "registered", loginCeremony: Object.freeze({
        ceremonyId, challenge, ceremonyDigest, expiresAtMs,
      }) });
    }
    return Object.freeze({ outcome: "registered" });
  }

  async function confirmCommitted(dbBinding, verified, decisionProof, deviceId) {
    const snapshotId = decisionProof.snapshotId;
    let nowMs;
    try { nowMs = now(); } catch { return null; }
    if (!Number.isSafeInteger(nowMs) || nowMs < 0) return null;
    const proof = Object.freeze({ ...verified, deviceId, nowMs, decisionProof });
    const current = await readSnapshot(dbBinding, proof, snapshotId, deviceId);
    if (!current || !matchesRegistrationReceipt(current, verified.inviteDigestSha256)) return null;
    const decision = decideInvitedRegistration(current.snapshot);
    return decision.outcome === "already_registered" ? current : null;
  }

  return Object.freeze({
    async register(input) {
      try {
        const result = await prove(input);
        return result ?? Object.freeze({ outcome: "rejected" });
      } catch {
        return Object.freeze({ outcome: "unavailable" });
      }
    },
  });
}
