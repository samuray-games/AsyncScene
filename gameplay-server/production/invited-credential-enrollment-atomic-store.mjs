import { createHash, createPublicKey } from "node:crypto";

// SYNTHETIC REFERENCE ONLY. These table names and the DDL used by the tests are
// deliberately synthetic. No production D1 schema or route currently joins the
// invite, identity, registration-ceremony, and credential-store contracts.
const HASH = /^[0-9a-f]{64}$/u;
const ID = /^[A-Za-z0-9_-]{16,128}$/u;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const UNAVAILABLE = Object.freeze({ outcome: "unavailable" });
const FIELDS = Object.freeze({
  invitation: ["inviteDigestSha256", "issuer", "actorId", "verifiedAtMs"],
  registration: ["personId", "deviceId", "devicePublicKeyJwk", "devicePublicKeySha256", "sessionEpoch", "actorEpoch", "deviceKeyEpoch"],
  credential: ["credentialId", "publicKeyCose", "counter", "devicePublicKeySha256", "sessionEpoch", "actorEpoch", "deviceKeyEpoch"],
  ceremony: ["ceremonyId", "webauthnChallengeBytes", "deviceKeyChallengeBytes"],
});
const asRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v)
  && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const exact = (v, fields) => asRecord(v) && Reflect.ownKeys(v).length === fields.length
  && Reflect.ownKeys(v).every(k => typeof k === "string" && fields.includes(k));
const bytes = (v) => v instanceof Uint8Array && v.byteLength > 0 ? Buffer.from(v)
  : v instanceof ArrayBuffer && v.byteLength > 0 ? Buffer.from(v.slice(0)) : null;
const safeTime = (v) => Number.isSafeInteger(v) && v >= 0;
const same = (a, b) => Buffer.from(a).equals(Buffer.from(b));

function normalizedDeviceKey(jwk) {
  if (!asRecord(jwk) || Reflect.ownKeys(jwk).some(k => !["kty", "crv", "x", "y"].includes(k))
      || Reflect.ownKeys(jwk).length !== 4 || jwk.kty !== "EC" || jwk.crv !== "P-256"
      || typeof jwk.x !== "string" || typeof jwk.y !== "string") return null;
  try {
    const key = createPublicKey({ key: jwk, format: "jwk" });
    const canonicalJwk = { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y };
    const digest = createHash("sha256").update(key.export({ type: "spki", format: "der" })).digest("hex");
    return { canonicalJwk, digest };
  } catch { return null; }
}

function readInput(input, expectedIssuer) {
  if (!exact(input, ["contractVersion", "consistency", "invitation", "registration", "credential", "ceremony", "nowMs"])
      || input.contractVersion !== "INVITED-CREDENTIAL-ENROLLMENT-CANDIDATE-V1"
      || input.consistency !== "single-transaction" || !safeTime(input.nowMs)
      || !exact(input.invitation, FIELDS.invitation) || !exact(input.registration, FIELDS.registration)
      || !exact(input.credential, FIELDS.credential) || !exact(input.ceremony, FIELDS.ceremony)) return null;
  const i = input.invitation, r = input.registration, c = input.credential, y = input.ceremony;
  if (!HASH.test(i.inviteDigestSha256) || i.issuer !== expectedIssuer || !TOKEN.test(i.issuer)
      || !ID.test(i.actorId) || !safeTime(i.verifiedAtMs) || i.verifiedAtMs > input.nowMs
      || !ID.test(r.personId) || !ID.test(r.deviceId) || !ID.test(y.ceremonyId)
      || typeof c.credentialId !== "string" || !/^[A-Za-z0-9_-]{16,1024}$/u.test(c.credentialId)
      || !safeTime(c.counter) || ![r.sessionEpoch, r.actorEpoch, r.deviceKeyEpoch,
        c.sessionEpoch, c.actorEpoch, c.deviceKeyEpoch].every(safeTime)
      || r.sessionEpoch !== c.sessionEpoch || r.actorEpoch !== c.actorEpoch || r.deviceKeyEpoch !== c.deviceKeyEpoch
      || r.devicePublicKeySha256 !== c.devicePublicKeySha256 || !HASH.test(r.devicePublicKeySha256)) return null;
  const key = normalizedDeviceKey(r.devicePublicKeyJwk);
  const cose = bytes(c.publicKeyCose), web = bytes(y.webauthnChallengeBytes), device = bytes(y.deviceKeyChallengeBytes);
  if (!key || key.digest !== r.devicePublicKeySha256 || !cose || !web || !device) return null;
  return { i, r: { ...r, devicePublicKeyJwk: key.canonicalJwk }, c: { ...c, publicKeyCose: cose },
    y: { ...y, webauthnChallengeBytes: web, deviceKeyChallengeBytes: device }, key,
    payloadHash: createHash("sha256").update(JSON.stringify({
      invitation: i, registration: { ...r, devicePublicKeyJwk: key.canonicalJwk },
      credential: { ...c, publicKeyCose: cose.toString("base64") },
      ceremony: { ...y, webauthnChallengeBytes: web.toString("base64"), deviceKeyChallengeBytes: device.toString("base64") },
      nowMs: input.nowMs,
    })).digest("hex") };
}

const receiptFor = ({ i, r, c }) => Object.freeze({
  outcome: "committed", inviteDigestSha256: i.inviteDigestSha256, issuer: i.issuer,
  actorId: i.actorId, personId: r.personId, deviceId: r.deviceId, credentialId: c.credentialId,
  devicePublicKeySha256: r.devicePublicKeySha256, sessionEpoch: r.sessionEpoch,
  actorEpoch: r.actorEpoch, deviceKeyEpoch: r.deviceKeyEpoch,
});

/**
 * Test-only SQL adapter for the injectable candidate's commitAtomicEnrollment input.
 * Requires a synchronous SQLite-like connection (`prepare`, `exec`). It is not a
 * D1 implementation, and its synthetic schema must not be deployed.
 */
export function createInvitedCredentialEnrollmentAtomicStore({ db, expectedIssuer } = {}) {
  if (!db || typeof db.prepare !== "function" || typeof db.exec !== "function"
      || typeof expectedIssuer !== "string" || !TOKEN.test(expectedIssuer)) {
    return Object.freeze({ commitAtomicEnrollment: () => UNAVAILABLE });
  }
  return Object.freeze({
    commitAtomicEnrollment(input) {
      const data = readInput(input, expectedIssuer);
      if (!data) return UNAVAILABLE;
      const receipt = receiptFor(data);
      try {
        // IMMEDIATE serializes writers in SQLite. This behavior is evidence for this
        // reference harness only; it does not prove Cloudflare D1 transaction semantics.
        db.exec("BEGIN IMMEDIATE");
        const prior = db.prepare("SELECT payload_hash, receipt_json, retry_count FROM synthetic_durable_receipts WHERE ceremony_id = ?")
          .get(data.y.ceremonyId);
        if (prior) {
          const active = db.prepare(`SELECT a.revoked_at_ms AS actor_revoked, a.session_epoch,
              a.actor_epoch, p.key_revoked_at_ms, p.device_key_epoch
            FROM synthetic_actor_security a JOIN synthetic_pending_registrations p ON p.actor_id = a.actor_id
            WHERE a.actor_id = ? AND p.device_id = ?`).get(data.i.actorId, data.r.deviceId);
          const invite = db.prepare("SELECT consumed_actor_id, consumed_person_id, consumed_device_id FROM synthetic_invites WHERE invite_digest_sha256 = ? AND issuer = ?")
            .get(data.i.inviteDigestSha256, data.i.issuer);
          const ceremony = db.prepare("SELECT consumed_at_ms FROM synthetic_registration_ceremonies WHERE ceremony_id = ?").get(data.y.ceremonyId);
          if (prior.payload_hash !== data.payloadHash || prior.retry_count >= 1 || !active || !invite || !ceremony
              || active.actor_revoked !== null || active.key_revoked_at_ms !== null
              || active.session_epoch !== data.r.sessionEpoch || active.actor_epoch !== data.r.actorEpoch
              || active.device_key_epoch !== data.r.deviceKeyEpoch
              || invite.consumed_actor_id !== data.i.actorId || invite.consumed_person_id !== data.r.personId
              || invite.consumed_device_id !== data.r.deviceId || ceremony.consumed_at_ms === null
              || JSON.stringify(JSON.parse(prior.receipt_json)) !== JSON.stringify(receipt)) {
            db.exec("ROLLBACK"); return UNAVAILABLE;
          }
          db.prepare("UPDATE synthetic_durable_receipts SET retry_count = retry_count + 1 WHERE ceremony_id = ? AND retry_count = 0")
            .run(data.y.ceremonyId);
          db.exec("COMMIT");
          return receipt;
        }
        const invite = db.prepare(`SELECT expires_at_ms, consumed_at_ms, issuer, actor_id
          FROM synthetic_invites WHERE invite_digest_sha256 = ?`).get(data.i.inviteDigestSha256);
        const current = db.prepare(`SELECT a.revoked_at_ms AS actor_revoked, a.session_epoch,
            a.actor_epoch, p.key_revoked_at_ms, p.device_key_epoch, p.device_public_key_sha256,
            p.person_id, p.status AS registration_status
          FROM synthetic_actor_security a JOIN synthetic_pending_registrations p ON p.actor_id = a.actor_id
          WHERE a.actor_id = ? AND p.device_id = ?`).get(data.i.actorId, data.r.deviceId);
        const ceremony = db.prepare(`SELECT invite_digest_sha256, issuer, actor_id, device_id,
            webauthn_challenge, device_key_challenge, expires_at_ms, consumed_at_ms
          FROM synthetic_registration_ceremonies WHERE ceremony_id = ?`).get(data.y.ceremonyId);
        if (!invite || invite.issuer !== data.i.issuer || invite.actor_id !== data.i.actorId
            || invite.consumed_at_ms !== null || invite.expires_at_ms <= input.nowMs
            || !current || current.registration_status !== "authorized" || current.actor_revoked !== null
            || current.key_revoked_at_ms !== null || current.session_epoch !== data.r.sessionEpoch
            || current.actor_epoch !== data.r.actorEpoch || current.device_key_epoch !== data.r.deviceKeyEpoch
            || current.person_id !== data.r.personId || current.device_public_key_sha256 !== data.r.devicePublicKeySha256
            || !ceremony || ceremony.invite_digest_sha256 !== data.i.inviteDigestSha256
            || ceremony.issuer !== data.i.issuer || ceremony.actor_id !== data.i.actorId
            || ceremony.device_id !== data.r.deviceId || ceremony.expires_at_ms <= input.nowMs
            || ceremony.consumed_at_ms !== null || !same(ceremony.webauthn_challenge, data.y.webauthnChallengeBytes)
            || !same(ceremony.device_key_challenge, data.y.deviceKeyChallengeBytes)) {
          db.exec("ROLLBACK"); return UNAVAILABLE;
        }
        db.prepare(`INSERT INTO synthetic_persons(person_id, created_at_ms) VALUES (?, ?)`)
          .run(data.r.personId, input.nowMs);
        db.prepare(`INSERT INTO synthetic_device_keys(device_id, person_id, actor_id, public_jwk_json,
          public_key_sha256, created_at_ms, device_key_epoch) VALUES (?, ?, ?, ?, ?, ?, ?)`)
          .run(data.r.deviceId, data.r.personId, data.i.actorId, JSON.stringify(data.key.canonicalJwk),
            data.key.digest, input.nowMs, data.r.deviceKeyEpoch);
        db.prepare(`INSERT INTO synthetic_actor_device_bindings(actor_id, device_id, person_id, linked_at_ms)
          VALUES (?, ?, ?, ?)`)
          .run(data.i.actorId, data.r.deviceId, data.r.personId, input.nowMs);
        db.prepare(`INSERT INTO synthetic_registration_requests(idempotency_key_sha256, person_id, created_at_ms)
          VALUES (?, ?, ?)`)
          .run(data.i.inviteDigestSha256, data.r.personId, input.nowMs);
        db.prepare(`INSERT INTO synthetic_credentials(credential_id, issuer, actor_id, device_id, person_id,
          public_key_cose, counter, device_public_key_sha256, session_epoch, actor_epoch, device_key_epoch, created_at_ms)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(data.c.credentialId, data.i.issuer, data.i.actorId, data.r.deviceId, data.r.personId,
            data.c.publicKeyCose, data.c.counter, data.c.devicePublicKeySha256,
            data.c.sessionEpoch, data.c.actorEpoch, data.c.deviceKeyEpoch, input.nowMs);
        db.prepare(`UPDATE synthetic_invites SET consumed_at_ms = ?, consumed_actor_id = ?,
          consumed_person_id = ?, consumed_device_id = ? WHERE invite_digest_sha256 = ? AND consumed_at_ms IS NULL`)
          .run(input.nowMs, data.i.actorId, data.r.personId, data.r.deviceId, data.i.inviteDigestSha256);
        if (db.prepare("SELECT changes() AS n").get().n !== 1) throw new Error("invite changed during commit");
        db.prepare("UPDATE synthetic_registration_ceremonies SET consumed_at_ms = ? WHERE ceremony_id = ? AND consumed_at_ms IS NULL")
          .run(input.nowMs, data.y.ceremonyId);
        if (db.prepare("SELECT changes() AS n").get().n !== 1) throw new Error("ceremony changed during commit");
        db.prepare(`INSERT INTO synthetic_durable_receipts(ceremony_id, payload_hash, receipt_json, retry_count, committed_at_ms)
          VALUES (?, ?, ?, 0, ?)`)
          .run(data.y.ceremonyId, data.payloadHash, JSON.stringify(receipt), input.nowMs);
        db.exec("COMMIT");
        return receipt;
      } catch {
        try { db.exec("ROLLBACK"); } catch { /* transaction already ended */ }
        return UNAVAILABLE;
      }
    },
  });
}
