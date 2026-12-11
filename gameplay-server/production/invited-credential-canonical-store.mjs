import { createHash, createPublicKey, randomBytes } from "node:crypto";

const HASH = /^[0-9a-f]{64}$/u;
const ID = /^[A-Za-z0-9_-]{16,128}$/u;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const INVITE_TOKEN = /^[A-Za-z0-9_-]{43}$/u;
const CREDENTIAL = /^[A-Za-z0-9_-]{1,2048}$/u;
const VERIFIED_CREDENTIAL_ID = /^[A-Za-z0-9_-]{16,1024}$/u;
const UNAVAILABLE = Object.freeze({ outcome: "unavailable" });
const COMMIT_FIELDS = Object.freeze(["contractVersion", "consistency", "invitation", "registration", "credential", "ceremony", "nowMs"]);
const INVITATION_FIELDS = Object.freeze(["inviteDigestSha256", "issuer", "actorId", "verifiedAtMs"]);
const REGISTRATION_FIELDS = Object.freeze(["personId", "deviceId", "devicePublicKeyJwk", "devicePublicKeySha256", "sessionEpoch", "actorEpoch", "deviceKeyEpoch"]);
const CREDENTIAL_FIELDS = Object.freeze(["credentialId", "publicKeyCose", "counter", "devicePublicKeySha256", "sessionEpoch", "actorEpoch", "deviceKeyEpoch"]);
const CEREMONY_FIELDS = Object.freeze(["ceremonyId", "webauthnChallengeBytes", "deviceKeyChallengeBytes"]);
const FIRST_LOGIN_CEREMONY_FIELDS = Object.freeze(["ceremonyId", "issuer", "actorId", "deviceId", "credentialId", "challenge", "ceremonyDigest", "expiresAtMs", "consumedAtMs", "sessionEpoch", "actorEpoch", "deviceKeyEpoch"]);
const FIRST_LOGIN_LIFETIME_MS = 300_000;

function isRecord(v) {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}
function exact(v, fields) {
  return isRecord(v) && Reflect.ownKeys(v).length === fields.length
    && Reflect.ownKeys(v).every(k => typeof k === "string" && fields.includes(k));
}
function bytes(v, min = 1, max = 8192) {
  if (v instanceof Uint8Array && v.byteLength >= min && v.byteLength <= max) return Buffer.from(v);
  if (v instanceof ArrayBuffer && v.byteLength >= min && v.byteLength <= max) return Buffer.from(v.slice(0));
  return null;
}
function time(v) { return Number.isSafeInteger(v) && v >= 0; }
function keyInfo(jwk) {
  if (!exact(jwk, ["kty", "crv", "x", "y"]) || jwk.kty !== "EC" || jwk.crv !== "P-256"
      || typeof jwk.x !== "string" || !/^[A-Za-z0-9_-]{43}$/u.test(jwk.x)
      || typeof jwk.y !== "string" || !/^[A-Za-z0-9_-]{43}$/u.test(jwk.y)) return null;
  try {
    const key = createPublicKey({ key: jwk, format: "jwk" });
    return { digest: createHash("sha256").update(key.export({ type: "spki", format: "der" })).digest("hex"), jwk };
  } catch { return null; }
}
function sha(bytesValue) { return createHash("sha256").update(bytesValue).digest("hex"); }
function sqlStatement(db, sql, values) { return db.prepare(sql).bind(...values); }
function rows(result) { return result?.success === true && Array.isArray(result.results) ? result.results : null; }

function canonicalInput({ verified, registration, enrollment, firstLoginCeremony = null, nowMs, expectedIssuer }) {
  if (!exact(enrollment, COMMIT_FIELDS) || enrollment.contractVersion !== "INVITED-CREDENTIAL-ENROLLMENT-CANDIDATE-V1"
      || enrollment.consistency !== "single-transaction" || !time(enrollment.nowMs) || enrollment.nowMs > nowMs
      || !exact(enrollment.invitation, INVITATION_FIELDS) || !exact(enrollment.registration, REGISTRATION_FIELDS)
      || !exact(enrollment.credential, CREDENTIAL_FIELDS) || !exact(enrollment.ceremony, CEREMONY_FIELDS)
      || !isRecord(verified) || !isRecord(registration) || !time(nowMs)) return null;
  const i = enrollment.invitation, r = enrollment.registration, c = enrollment.credential, y = enrollment.ceremony;
  if (i.inviteDigestSha256 !== verified.inviteDigestSha256 || i.issuer !== expectedIssuer
      || i.issuer !== verified.issuer || i.actorId !== verified.actorId
      || i.verifiedAtMs !== verified.verifiedAtMs
      || r.personId !== registration.personId || r.deviceId !== registration.deviceId
      || r.devicePublicKeySha256 !== verified.publicKeySha256
      || r.devicePublicKeySha256 !== registration.devicePublicKeySha256
      || r.sessionEpoch !== registration.sessionEpoch || r.actorEpoch !== registration.actorEpoch
      || r.deviceKeyEpoch !== registration.deviceKeyEpoch
      || c.devicePublicKeySha256 !== r.devicePublicKeySha256 || c.sessionEpoch !== r.sessionEpoch
      || c.actorEpoch !== r.actorEpoch || c.deviceKeyEpoch !== r.deviceKeyEpoch
      || !HASH.test(i.inviteDigestSha256) || !TOKEN.test(i.issuer) || !ID.test(i.actorId)
      || !ID.test(r.personId) || !ID.test(r.deviceId) || !ID.test(y.ceremonyId)
      || !CREDENTIAL.test(c.credentialId) || !time(i.verifiedAtMs) || i.verifiedAtMs > nowMs
      || !time(c.counter) || ![r.sessionEpoch, r.actorEpoch, r.deviceKeyEpoch].every(time)) return null;
  const device = keyInfo(r.devicePublicKeyJwk);
  const cose = bytes(c.publicKeyCose, 1, 8192);
  const web = bytes(y.webauthnChallengeBytes, 16, 512);
  const keyChallenge = bytes(y.deviceKeyChallengeBytes, 16, 512);
  if (!device || device.digest !== r.devicePublicKeySha256 || !cose || !web || !keyChallenge) return null;

  let loginChallenge = null;
  if (firstLoginCeremony !== null) {
    const l = firstLoginCeremony;
    if (!exact(l, FIRST_LOGIN_CEREMONY_FIELDS) || !ID.test(l.ceremonyId)
        || l.issuer !== expectedIssuer || l.actorId !== i.actorId || l.deviceId !== r.deviceId
        || l.credentialId !== c.credentialId || !VERIFIED_CREDENTIAL_ID.test(l.credentialId)
        || typeof l.challenge !== "string" || !/^[A-Za-z0-9_-]{43}$/u.test(l.challenge)
        || !HASH.test(l.ceremonyDigest) || !time(l.expiresAtMs) || l.expiresAtMs <= nowMs
        || l.expiresAtMs - nowMs > FIRST_LOGIN_LIFETIME_MS || l.consumedAtMs !== null
        || l.sessionEpoch !== r.sessionEpoch || l.actorEpoch !== r.actorEpoch
        || l.deviceKeyEpoch !== r.deviceKeyEpoch) return null;
    loginChallenge = Buffer.from(l.challenge, "base64url");
    if (loginChallenge.length !== 32 || loginChallenge.toString("base64url") !== l.challenge
        || createHash("sha256").update(l.ceremonyId).update("\n").update(l.challenge)
          .update("\n").update(String(l.expiresAtMs)).digest("hex") !== l.ceremonyDigest) return null;
  }
  return Object.freeze({
    invitation: i, registration: r, credential: c, ceremony: y,
    firstLoginCeremony, loginChallenge, nowMs,
    jwkJson: JSON.stringify(device.jwk), cose, web, keyChallenge, key: device,
    webHash: sha(web), keyHash: sha(keyChallenge), transportsJson: "[]",
  });
}

function receiptBaseFor(d) {
  return Object.freeze({
    invite_digest_sha256: d.invitation.inviteDigestSha256,
    ceremony_id: d.ceremony.ceremonyId,
    receipt_version: "INVITED-CREDENTIAL-ENROLLMENT-RECEIPT-V1",
    issuer: d.invitation.issuer, actor_id: d.invitation.actorId,
    person_id: d.registration.personId, device_id: d.registration.deviceId,
    credential_id: d.credential.credentialId,
    device_public_key_sha256: d.registration.devicePublicKeySha256,
    session_epoch: d.registration.sessionEpoch, actor_epoch: d.registration.actorEpoch,
    device_key_epoch: d.registration.deviceKeyEpoch,
    webauthn_challenge_sha256: d.webHash, device_key_challenge_sha256: d.keyHash,
    committed_at_ms: d.nowMs,
  });
}
function receiptFor(d) {
  const l = d.firstLoginCeremony;
  if (!l) return null;
  return Object.freeze({
    ...receiptBaseFor(d),
    first_login_ceremony_id: l.ceremonyId,
    first_login_ceremony_digest: l.ceremonyDigest,
    first_login_expires_at_ms: l.expiresAtMs,
  });
}
const RECEIPT_SAMPLE = {
  invitation:{inviteDigestSha256:"",issuer:"",actorId:""},
  registration:{personId:"",deviceId:"",devicePublicKeySha256:"",sessionEpoch:0,actorEpoch:0,deviceKeyEpoch:0},
  credential:{credentialId:""}, ceremony:{ceremonyId:""}, webHash:"", keyHash:"", nowMs:0,
};
const BASE_RECEIPT_COLUMNS = Object.keys(receiptBaseFor(RECEIPT_SAMPLE));
const RECEIPT_COLUMNS = Object.keys(receiptFor({
  ...RECEIPT_SAMPLE,
  firstLoginCeremony:{ceremonyId:"",ceremonyDigest:"",expiresAtMs:0},
}));

function loginCeremonyMatches(row, expected, { allowConsumed = false, committedAtMs = 0 } = {}) {
  if (!row || !expected || row.ceremony_id !== expected.ceremonyId
      || row.issuer !== expected.issuer || row.actor_id !== expected.actorId
      || row.device_id !== expected.deviceId || row.credential_id !== expected.credentialId
      || row.ceremony_digest !== expected.ceremonyDigest || row.expires_at_ms !== expected.expiresAtMs
      || row.session_epoch !== expected.sessionEpoch || row.actor_epoch !== expected.actorEpoch
      || row.device_key_epoch !== expected.deviceKeyEpoch
      || (expected.challenge !== undefined && row.challenge !== expected.challenge)
      || !ID.test(row.ceremony_id) || !TOKEN.test(row.issuer) || !ID.test(row.actor_id)
      || !ID.test(row.device_id) || !VERIFIED_CREDENTIAL_ID.test(row.credential_id) || !HASH.test(row.ceremony_digest)
      || typeof row.challenge !== "string" || !/^[A-Za-z0-9_-]{43}$/u.test(row.challenge)
      || !time(row.expires_at_ms) || row.expires_at_ms <= committedAtMs
      || row.expires_at_ms - committedAtMs > FIRST_LOGIN_LIFETIME_MS
      || ![row.session_epoch,row.actor_epoch,row.device_key_epoch].every(time)) return false;
  const challenge = Buffer.from(row.challenge, "base64url");
  if (challenge.length !== 32 || challenge.toString("base64url") !== row.challenge
      || createHash("sha256").update(row.ceremony_id).update("\n").update(row.challenge)
        .update("\n").update(String(row.expires_at_ms)).digest("hex") !== row.ceremony_digest) return false;
  if (row.consumed_at_ms === null) return true;
  return allowConsumed && time(row.consumed_at_ms)
    && row.consumed_at_ms >= committedAtMs && row.consumed_at_ms < row.expires_at_ms;
}

/**
 * Canonical credential enrollment extension
/**
 * Canonical credential enrollment extension for the existing invited registration
 * authority. It only produces D1 statements; the authority must append them to its
 * existing db.batch() or not use this extension. It does not verify WebAuthn or
 * device-key cryptography: callers must pass only the candidate's trusted, verified
 * commit input from an internal server-side composition. No route is wired here.
 */
export function createInvitedCredentialCanonicalStore({ db, expectedIssuer } = {}) {
  const valid = db && typeof db.prepare === "function" && typeof db.batch === "function"
    && typeof expectedIssuer === "string" && TOKEN.test(expectedIssuer);
  if (!valid) return Object.freeze({
    preparePendingRegistration() { return null; },
    async issuePendingRegistration() { return UNAVAILABLE; },
    async readPendingRegistration() { return null; },
    async isRegistrationInviteEligible() { return false; },
    async issueRegistrationInvite() { return UNAVAILABLE; },
    async readRegistrationInvite() { return null; },
    prepareEnrollmentStatements() { return null; },
    async verifyEnrollmentReceipt() { return false; },
    async verifyExistingEnrollment() { return false; },
  });

  function preparePendingRegistration(value) {
    const fields = ["ceremonyId", "inviteDigestSha256", "issuer", "actorId", "devicePublicKeySha256",
      "webauthnChallengeBytes", "deviceKeyChallengeBytes", "issuedAtMs", "expiresAtMs"];
    if (!exact(value, fields) || !ID.test(value.ceremonyId) || !HASH.test(value.inviteDigestSha256)
        || value.issuer !== expectedIssuer || !TOKEN.test(value.issuer) || !ID.test(value.actorId)
        || !HASH.test(value.devicePublicKeySha256) || !time(value.issuedAtMs) || !time(value.expiresAtMs)
        || value.expiresAtMs <= value.issuedAtMs) return null;
    const web = bytes(value.webauthnChallengeBytes, 16, 512);
    const key = bytes(value.deviceKeyChallengeBytes, 16, 512);
    if (!web || !key) return null;
    return sqlStatement(db, `INSERT INTO gameplay_identity_registration_ceremonies
      (ceremony_id, invite_digest_sha256, issuer, actor_id, device_public_key_sha256,
       webauthn_challenge, webauthn_challenge_sha256, device_key_challenge,
       device_key_challenge_sha256, issued_at_ms, expires_at_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [value.ceremonyId, value.inviteDigestSha256, value.issuer, value.actorId,
      value.devicePublicKeySha256, web, sha(web), key, sha(key), value.issuedAtMs, value.expiresAtMs]);
  }

  async function readPendingRegistration(ceremonyId, nowMs = Date.now()) {
    if (!ID.test(ceremonyId) || !time(nowMs)) return null;
    try {
      const result = await db.prepare(`SELECT ceremony_id, invite_digest_sha256, issuer, actor_id,
        device_public_key_sha256, webauthn_challenge, webauthn_challenge_sha256,
        device_key_challenge, device_key_challenge_sha256, issued_at_ms, expires_at_ms, consumed_at_ms
        FROM gameplay_identity_registration_ceremonies WHERE ceremony_id=? LIMIT 2`).bind(ceremonyId).all();
      const resultRows = rows(result);
      if (!resultRows || resultRows.length !== 1) return null;
      const row = resultRows[0];
      if (row.consumed_at_ms !== null || row.expires_at_ms <= nowMs
          || sha(Buffer.from(row.webauthn_challenge)) !== row.webauthn_challenge_sha256
          || sha(Buffer.from(row.device_key_challenge)) !== row.device_key_challenge_sha256) return null;
      return Object.freeze({
        ceremonyId: row.ceremony_id, inviteDigestSha256: row.invite_digest_sha256,
        issuer: row.issuer, actorId: row.actor_id, devicePublicKeySha256: row.device_public_key_sha256,
        webauthnChallengeBytes: new Uint8Array(row.webauthn_challenge),
        deviceKeyChallengeBytes: new Uint8Array(row.device_key_challenge),
        expiresAtMs: row.expires_at_ms, consumedAtMs: row.consumed_at_ms,
      });
    } catch { return null; }
  }

  // The digest must come from an already validated server-side invitation/ceremony flow.
  // This read reports only current first-use eligibility; it does not verify proof or identity.
  async function isRegistrationInviteEligible(inviteDigestSha256, nowMs = Date.now()) {
    if (typeof inviteDigestSha256 !== "string" || !HASH.test(inviteDigestSha256) || !time(nowMs)) return false;
    try {
      const result = await db.prepare(`SELECT invite_digest_sha256, issued_at_ms, expires_at_ms,
        revoked_at_ms, consumed_at_ms
        FROM gameplay_identity_registration_invites WHERE invite_digest_sha256=? LIMIT 2`)
        .bind(inviteDigestSha256).all();
      const resultRows = rows(result);
      if (!resultRows || resultRows.length !== 1
          || !exact(resultRows[0], ["invite_digest_sha256", "issued_at_ms", "expires_at_ms",
            "revoked_at_ms", "consumed_at_ms"])) return false;
      const row = resultRows[0];
      if (row.invite_digest_sha256 !== inviteDigestSha256
          || !time(row.issued_at_ms) || !time(row.expires_at_ms)
          || row.expires_at_ms <= row.issued_at_ms
          || !(row.revoked_at_ms === null
            || (time(row.revoked_at_ms) && row.revoked_at_ms >= row.issued_at_ms))
          || !(row.consumed_at_ms === null
            || (time(row.consumed_at_ms) && row.consumed_at_ms >= row.issued_at_ms
              && row.consumed_at_ms < row.expires_at_ms))) return false;
      return row.revoked_at_ms === null && row.consumed_at_ms === null
        && row.issued_at_ms <= nowMs && row.expires_at_ms > nowMs;
    } catch { return false; }
  }

  // This capability is for trusted owner-side server code only. The raw token is
  // returned once to its caller; only its digest and lifecycle are persisted.
  async function issueRegistrationInvite({ issuedAtMs, expiresAtMs } = {}) {
    if (!time(issuedAtMs) || !time(expiresAtMs) || expiresAtMs <= issuedAtMs) return UNAVAILABLE;
    const rawToken = randomBytes(32).toString("base64url");
    if (!INVITE_TOKEN.test(rawToken)) return UNAVAILABLE;
    const digest = sha(Buffer.from(rawToken, "ascii"));
    try {
      const result = await db.batch([sqlStatement(db,
        `INSERT INTO gameplay_identity_registration_invites
          (invite_digest_sha256, issued_at_ms, expires_at_ms)
         VALUES (?, ?, ?)`, [digest, issuedAtMs, expiresAtMs])]);
      return Array.isArray(result) && result.length === 1 && result[0]?.success === true
        && result[0]?.meta?.changes === 1
        ? Object.freeze({ outcome: "issued", token: rawToken, expiresAtMs }) : UNAVAILABLE;
    } catch { return UNAVAILABLE; }
  }

  // Redemption must use a digest obtained from the submitted high-entropy token,
  // then prove that this exact digest was issued and remains usable.
  async function readRegistrationInvite(inviteDigestSha256, nowMs = Date.now()) {
    if (typeof inviteDigestSha256 !== "string" || !HASH.test(inviteDigestSha256) || !time(nowMs)) return null;
    try {
      const result = await db.prepare(`SELECT invite_digest_sha256, issued_at_ms, expires_at_ms,
        revoked_at_ms, consumed_at_ms FROM gameplay_identity_registration_invites
        WHERE invite_digest_sha256=? LIMIT 2`).bind(inviteDigestSha256).all();
      const resultRows = rows(result);
      if (!resultRows || resultRows.length !== 1
          || !exact(resultRows[0], ["invite_digest_sha256", "issued_at_ms", "expires_at_ms",
            "revoked_at_ms", "consumed_at_ms"])) return null;
      const row = resultRows[0];
      if (row.invite_digest_sha256 !== inviteDigestSha256 || !time(row.issued_at_ms)
          || !time(row.expires_at_ms) || row.expires_at_ms <= row.issued_at_ms
          || !(row.revoked_at_ms === null || time(row.revoked_at_ms) && row.revoked_at_ms >= row.issued_at_ms)
          || !(row.consumed_at_ms === null || time(row.consumed_at_ms)
            && row.consumed_at_ms >= row.issued_at_ms && row.consumed_at_ms < row.expires_at_ms)
          || row.revoked_at_ms !== null || row.consumed_at_ms !== null
          || row.issued_at_ms > nowMs || row.expires_at_ms <= nowMs) return null;
      return Object.freeze({ outcome: "eligible", inviteDigestSha256,
        issuedAtMs: row.issued_at_ms, expiresAtMs: row.expires_at_ms });
    } catch { return null; }
  }

  function prepareEnrollmentStatements({ verified, registration, enrollment, firstLoginCeremony, nowMs } = {}) {
    const d = canonicalInput({ verified, registration, enrollment, firstLoginCeremony, nowMs, expectedIssuer });
    if (!d || !d.firstLoginCeremony) return null;
    const receipt = receiptFor(d);
    const expectedReceipt = Object.freeze({ ...receipt, firstLoginCeremony: d.firstLoginCeremony });
    const first = d.firstLoginCeremony;
    const statements = [
      sqlStatement(db, `INSERT INTO gameplay_identity_login_credentials
        (credential_id, issuer, actor_id, person_id, device_id, public_key_cose,
         device_public_key_sha256, counter, transports_json, active, session_epoch, actor_epoch,
         device_key_epoch, invite_digest_sha256, registration_ceremony_id,
         registration_webauthn_challenge_sha256, registration_device_challenge_sha256, created_at_ms)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [d.credential.credentialId, d.invitation.issuer, d.invitation.actorId,
        d.registration.personId, d.registration.deviceId, d.cose, d.registration.devicePublicKeySha256,
        d.credential.counter, d.transportsJson, d.registration.sessionEpoch, d.registration.actorEpoch,
        d.registration.deviceKeyEpoch, d.invitation.inviteDigestSha256, d.ceremony.ceremonyId,
        d.webHash, d.keyHash, d.nowMs]),
      sqlStatement(db, `INSERT INTO gameplay_identity_login_ceremonies
        (ceremony_id, issuer, actor_id, device_id, credential_id, challenge, ceremony_digest,
         expires_at_ms, consumed_at_ms, session_epoch, actor_epoch, device_key_epoch)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      [first.ceremonyId, first.issuer, first.actorId, first.deviceId, first.credentialId,
        first.challenge, first.ceremonyDigest, first.expiresAtMs,
        first.sessionEpoch, first.actorEpoch, first.deviceKeyEpoch]),
      sqlStatement(db, `UPDATE gameplay_identity_registration_ceremonies
        SET consumed_at_ms=?, consumed_person_id=?, consumed_device_id=?, credential_id=?
        WHERE ceremony_id=? AND invite_digest_sha256=? AND issuer=? AND actor_id=?
          AND device_public_key_sha256=? AND webauthn_challenge_sha256=?
          AND device_key_challenge_sha256=? AND consumed_at_ms IS NULL AND expires_at_ms>?`,
      [d.nowMs, d.registration.personId, d.registration.deviceId, d.credential.credentialId,
        d.ceremony.ceremonyId, d.invitation.inviteDigestSha256, d.invitation.issuer,
        d.invitation.actorId, d.registration.devicePublicKeySha256, d.webHash, d.keyHash, d.nowMs]),
      sqlStatement(db, `INSERT INTO gameplay_identity_credential_enrollment_receipts
        (invite_digest_sha256, ceremony_id, receipt_version, issuer, actor_id, person_id, device_id,
         credential_id, device_public_key_sha256, session_epoch, actor_epoch, device_key_epoch,
         webauthn_challenge_sha256, device_key_challenge_sha256, committed_at_ms,
         first_login_ceremony_id, first_login_ceremony_digest, first_login_expires_at_ms)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      RECEIPT_COLUMNS.map(k => receipt[k])),
      sqlStatement(db, `INSERT INTO gameplay_identity_credential_enrollment_write_guards
        (ceremony_id, invite_digest_sha256, issuer, actor_id, person_id, device_id, credential_id,
         device_public_key_sha256, session_epoch, actor_epoch, device_key_epoch,
         webauthn_challenge_sha256, device_key_challenge_sha256, receipt_version, committed_at_ms)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [receipt.ceremony_id,
        receipt.invite_digest_sha256, receipt.issuer, receipt.actor_id, receipt.person_id,
        receipt.device_id, receipt.credential_id, receipt.device_public_key_sha256,
        receipt.session_epoch, receipt.actor_epoch, receipt.device_key_epoch,
        receipt.webauthn_challenge_sha256, receipt.device_key_challenge_sha256,
        receipt.receipt_version, receipt.committed_at_ms]),
    ];
    return Object.freeze({
      statements: Object.freeze(statements),
      expectedReceipt,
      firstLoginCeremony: first,
    });
  }

  async function issuePendingRegistration(value) {
    const statement = preparePendingRegistration(value);
    if (!statement) return UNAVAILABLE;
    try {
      const results = await db.batch([statement]);
      return Array.isArray(results) && results.length === 1 && results[0]?.success === true
        && results[0]?.meta?.changes === 1 ? Object.freeze({ outcome: "pending" }) : UNAVAILABLE;
    } catch { return UNAVAILABLE; }
  }

  async function verifyExistingEnrollment({ verified, registration, enrollment, nowMs } = {}) {
    const d = canonicalInput({ verified, registration, enrollment, nowMs, expectedIssuer });
    if (!d) return false;
    const expected = receiptBaseFor(d);
    try {
      const results = await db.batch([
        db.prepare(`SELECT ${RECEIPT_COLUMNS.join(",")} FROM gameplay_identity_credential_enrollment_receipts
          WHERE invite_digest_sha256=? LIMIT 2`).bind(expected.invite_digest_sha256),
        db.prepare(`SELECT credential_id, issuer, actor_id, person_id, device_id, public_key_cose,
          device_public_key_sha256, counter, transports_json, active, session_epoch, actor_epoch,
          device_key_epoch, invite_digest_sha256, registration_ceremony_id,
          registration_webauthn_challenge_sha256, registration_device_challenge_sha256, created_at_ms
          FROM gameplay_identity_login_credentials WHERE credential_id=? LIMIT 2`).bind(expected.credential_id),
        db.prepare(`SELECT l.ceremony_id, l.issuer, l.actor_id, l.device_id, l.credential_id,
          l.challenge, l.ceremony_digest, l.expires_at_ms, l.consumed_at_ms,
          l.session_epoch, l.actor_epoch, l.device_key_epoch
          FROM gameplay_identity_login_ceremonies l
          JOIN gameplay_identity_credential_enrollment_receipts r
            ON r.first_login_ceremony_id = l.ceremony_id
          WHERE r.invite_digest_sha256=? LIMIT 2`).bind(expected.invite_digest_sha256),
      ]);
      const recRows = rows(results?.[0]), credRows = rows(results?.[1]), loginRows = rows(results?.[2]);
      if (!recRows || recRows.length !== 1 || !credRows || credRows.length !== 1
          || !loginRows || loginRows.length !== 1) return false;
      const rec = recRows[0], cred = credRows[0], login = loginRows[0];
      if (BASE_RECEIPT_COLUMNS.some(k => k !== "committed_at_ms" && rec[k] !== expected[k])
          || !ID.test(rec.first_login_ceremony_id) || !HASH.test(rec.first_login_ceremony_digest)
          || !time(rec.first_login_expires_at_ms)
          || !time(rec.committed_at_ms) || rec.committed_at_ms < d.invitation.verifiedAtMs
          || rec.committed_at_ms > nowMs
          || rec.first_login_expires_at_ms <= rec.committed_at_ms
          || rec.first_login_expires_at_ms - rec.committed_at_ms > FIRST_LOGIN_LIFETIME_MS) return false;
      const expectedLogin = {
        ceremonyId: rec.first_login_ceremony_id, issuer: rec.issuer, actorId: rec.actor_id,
        deviceId: rec.device_id, credentialId: rec.credential_id,
        ceremonyDigest: rec.first_login_ceremony_digest, expiresAtMs: rec.first_login_expires_at_ms,
        sessionEpoch: rec.session_epoch, actorEpoch: rec.actor_epoch, deviceKeyEpoch: rec.device_key_epoch,
      };
      if (!loginCeremonyMatches(login, expectedLogin, { allowConsumed: true, committedAtMs: rec.committed_at_ms })) return false;
      return cred.credential_id === d.credential.credentialId && cred.issuer === expected.issuer
        && cred.actor_id === expected.actor_id && cred.person_id === expected.person_id
        && cred.device_id === expected.device_id && cred.public_key_cose instanceof Uint8Array
        && Buffer.from(cred.public_key_cose).equals(d.cose)
        && cred.device_public_key_sha256 === expected.device_public_key_sha256
        && cred.counter === d.credential.counter && cred.session_epoch === expected.session_epoch
        && cred.actor_epoch === expected.actor_epoch && cred.device_key_epoch === expected.device_key_epoch
        && cred.invite_digest_sha256 === expected.invite_digest_sha256
        && cred.registration_ceremony_id === expected.ceremony_id
        && cred.registration_webauthn_challenge_sha256 === expected.webauthn_challenge_sha256
        && cred.registration_device_challenge_sha256 === expected.device_key_challenge_sha256
        && cred.created_at_ms === rec.committed_at_ms && cred.active === 1;
    } catch { return false; }
  }

  async function verifyEnrollmentReceipt(expectedReceipt) {
    if (!isRecord(expectedReceipt) || RECEIPT_COLUMNS.some(k => !Object.hasOwn(expectedReceipt, k))
        || !exact(expectedReceipt.firstLoginCeremony, FIRST_LOGIN_CEREMONY_FIELDS)) return false;
    try {
      const results = await db.batch([
        db.prepare(`SELECT ${RECEIPT_COLUMNS.join(",")} FROM gameplay_identity_credential_enrollment_receipts
          WHERE invite_digest_sha256=? LIMIT 2`).bind(expectedReceipt.invite_digest_sha256),
        db.prepare(`SELECT credential_id, issuer, actor_id, person_id, device_id, public_key_cose,
          device_public_key_sha256, counter, transports_json, active, session_epoch, actor_epoch,
          device_key_epoch, invite_digest_sha256, registration_ceremony_id,
          registration_webauthn_challenge_sha256, registration_device_challenge_sha256, created_at_ms
          FROM gameplay_identity_login_credentials WHERE credential_id=? LIMIT 2`).bind(expectedReceipt.credential_id),
        db.prepare(`SELECT ceremony_id, issuer, actor_id, device_id, credential_id, challenge,
          ceremony_digest, expires_at_ms, consumed_at_ms, session_epoch, actor_epoch, device_key_epoch
          FROM gameplay_identity_login_ceremonies WHERE ceremony_id=? LIMIT 2`)
          .bind(expectedReceipt.first_login_ceremony_id),
      ]);
      const recRows = rows(results?.[0]), credRows = rows(results?.[1]), loginRows = rows(results?.[2]);
      if (!recRows || recRows.length !== 1 || !credRows || credRows.length !== 1
          || !loginRows || loginRows.length !== 1) return false;
      const rec = recRows[0], cred = credRows[0], login = loginRows[0];
      if (RECEIPT_COLUMNS.some(k => rec[k] !== expectedReceipt[k])) return false;
      const expectedLogin = expectedReceipt.firstLoginCeremony;
      if (!loginCeremonyMatches(login, expectedLogin, {
        allowConsumed: false, committedAtMs: expectedReceipt.committed_at_ms,
      })) return false;
      return cred.credential_id === expectedReceipt.credential_id
        && cred.issuer === expectedReceipt.issuer && cred.actor_id === expectedReceipt.actor_id
        && cred.person_id === expectedReceipt.person_id && cred.device_id === expectedReceipt.device_id
        && cred.device_public_key_sha256 === expectedReceipt.device_public_key_sha256
        && cred.session_epoch === expectedReceipt.session_epoch && cred.actor_epoch === expectedReceipt.actor_epoch
        && cred.device_key_epoch === expectedReceipt.device_key_epoch
        && cred.invite_digest_sha256 === expectedReceipt.invite_digest_sha256
        && cred.registration_ceremony_id === expectedReceipt.ceremony_id
        && cred.registration_webauthn_challenge_sha256 === expectedReceipt.webauthn_challenge_sha256
        && cred.registration_device_challenge_sha256 === expectedReceipt.device_key_challenge_sha256
        && cred.created_at_ms === expectedReceipt.committed_at_ms && cred.active === 1;
    } catch { return false; }
  }

  return Object.freeze({ preparePendingRegistration, issuePendingRegistration, readPendingRegistration,
    isRegistrationInviteEligible, issueRegistrationInvite, readRegistrationInvite,
    prepareEnrollmentStatements, verifyEnrollmentReceipt, verifyExistingEnrollment });
}

