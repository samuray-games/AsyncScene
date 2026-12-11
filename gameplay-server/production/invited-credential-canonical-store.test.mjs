import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createHash, generateKeyPairSync, createPublicKey } from "node:crypto";
import { createInvitedRegistrationAuthority } from "./invited-registration-authority.mjs";
import { createInvitedCredentialCanonicalStore } from "./invited-credential-canonical-store.mjs";

const NOW = 1_900_000_000_000;
const INVITE = "a".repeat(64);
const ISSUER = "trusted-issuer-v1";
const ACTOR = "actor_000000000001";
const PERSON = "person_000000000001";
const DEVICE = "device_000000000001";
const CEREMONY = "ceremony_000000000001";
const CREDENTIAL = "credential_000000000001";
const SNAPSHOT = "snapshot_000000000001";
const WEB_CHALLENGE = Buffer.from("synthetic-webauthn-registration-challenge");
const KEY_CHALLENGE = Buffer.from("synthetic-device-key-possession-challenge");
const { publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const exported = publicKey.export({ format: "jwk" });
const JWK = Object.freeze({ kty: "EC", crv: "P-256", x: exported.x, y: exported.y });
const KEY_HASH = createHash("sha256").update(createPublicKey({ key: JWK, format: "jwk" }).export({ type: "spki", format: "der" })).digest("hex");
const enrollmentInput = () => ({
  contractVersion: "INVITED-CREDENTIAL-ENROLLMENT-CANDIDATE-V1",
  consistency: "single-transaction",
  invitation: { inviteDigestSha256: INVITE, issuer: ISSUER, actorId: ACTOR, verifiedAtMs: NOW - 500 },
  registration: { personId: PERSON, deviceId: DEVICE, devicePublicKeyJwk: JWK,
    devicePublicKeySha256: KEY_HASH, sessionEpoch: 0, actorEpoch: 0, deviceKeyEpoch: 0 },
  credential: { credentialId: CREDENTIAL, publicKeyCose: new Uint8Array([0xa1, 0x01]),
    counter: 0, devicePublicKeySha256: KEY_HASH, sessionEpoch: 0, actorEpoch: 0, deviceKeyEpoch: 0 },
  ceremony: { ceremonyId: CEREMONY, webauthnChallengeBytes: new Uint8Array(WEB_CHALLENGE),
    deviceKeyChallengeBytes: new Uint8Array(KEY_CHALLENGE) },
  nowMs: NOW,
});

const tableSql = `
CREATE TABLE gameplay_persons (
 person_id TEXT NOT NULL PRIMARY KEY, created_at_ms INTEGER NOT NULL
);
CREATE TABLE gameplay_person_registration_requests (
 idempotency_key_sha256 TEXT NOT NULL PRIMARY KEY,
 person_id TEXT NOT NULL REFERENCES gameplay_persons(person_id) ON DELETE RESTRICT,
 created_at_ms INTEGER NOT NULL
);
`;
function d1(db) {
  const wrapped = {
    prepare(sql) {
      return {
        sql, values: [],
        bind(...values) { return { sql, values,
          async first() { return db.prepare(sql).get(...values) ?? null; },
          async all() { return { success: true, results: db.prepare(sql).all(...values) }; },
          async run() { const r = db.prepare(sql).run(...values); return { success: true, meta: { changes: Number(r.changes) } }; },
        }; },
      };
    },
    async batch(statements) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = statements.map(s => {
          if (/^\s*SELECT\b/iu.test(s.sql)) return { success: true, results: db.prepare(s.sql).all(...s.values), meta: { changes: 0 } };
          const r = db.prepare(s.sql).run(...s.values);
          return { success: true, results: [], meta: { changes: Number(r.changes) } };
        });
        db.exec("COMMIT");
        return result;
      } catch (error) { try { db.exec("ROLLBACK"); } catch {} throw error; }
    },
  };
  return wrapped;
}
function database({ inviteExpiry = NOW + 20_000, ceremonyExpiry = NOW + 10_000 } = {}) {
  const raw = new DatabaseSync(":memory:");
  raw.exec(tableSql);
  for (const name of ["identity-session-schema.sql", "invited-identity-enrollment-schema.sql",
    "invited-credential-canonical-schema.sql", "invited-login-canonical-state-schema.sql",
    "invited-login-proof-receipt-schema.sql"]) {
    raw.exec(readFileSync(new URL(`./${name}`, import.meta.url), "utf8"));
  }
  raw.prepare(`INSERT INTO gameplay_identity_registration_invites
    (invite_digest_sha256, issued_at_ms, expires_at_ms, revoked_at_ms, consumed_at_ms,
     consumed_issuer, consumed_actor_id, consumed_person_id, consumed_device_id,
     consumed_public_key_sha256, consumed_session_epoch, consumed_actor_epoch, consumed_device_key_epoch)
    VALUES (?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)`)
    .run(INVITE, NOW - 1_000, inviteExpiry);
  return { raw, binding: d1(raw), store: null };
}
function registrationAuthority(binding, store, now = () => NOW, { enrollmentVerifier } = {}) {
  const ids = { snapshot: SNAPSHOT, device: DEVICE, person: PERSON };
  return createInvitedRegistrationAuthority({
    db: binding, credentialEnrollmentStore: store,
    verifyCredentialEnrollment: enrollmentVerifier ?? (async () => enrollmentInput()),
    verifyRegistrationProof: async (_envelope, expected) => {
      assert.equal(expected.expectedIssuer, ISSUER);
      return { verified: true, context: "game-registration-v1", inviteDigestSha256: INVITE,
        issuer: ISSUER, actorId: ACTOR, publicKeySha256: KEY_HASH, verifiedAtMs: NOW - 500 };
    },
    matchGameKey: async ({ verifiedProof }) => ({ matched: true,
      publicKeySha256: verifiedProof.publicKeySha256, publicKeyJwk: JWK }),
    allocateId: async kind => ids[kind], expectedIssuer: ISSUER,
    expectedContext: "game-registration-v1", now,
  });
}
function registrationAuthorityWithoutEnrollment(binding) {
  const ids = { snapshot: SNAPSHOT, device: DEVICE, person: PERSON };
  return createInvitedRegistrationAuthority({
    db: binding,
    verifyRegistrationProof: async () => ({ verified: true, context: "game-registration-v1",
      inviteDigestSha256: INVITE, issuer: ISSUER, actorId: ACTOR,
      publicKeySha256: KEY_HASH, verifiedAtMs: NOW - 500 }),
    matchGameKey: async ({ verifiedProof }) => ({ matched: true,
      publicKeySha256: verifiedProof.publicKeySha256, publicKeyJwk: JWK }),
    allocateId: async kind => ids[kind], expectedIssuer: ISSUER,
    expectedContext: "game-registration-v1", now: () => NOW,
  });
}
async function registerWithoutEnrollment(authority) {
  return authority.register({ proofEnvelope: Object.freeze({ synthetic: true }), gameKey: "trusted-game-key" });
}
function issuePending(store, expiresAtMs = NOW + 10_000) {
  return store.issuePendingRegistration({ ceremonyId: CEREMONY, inviteDigestSha256: INVITE,
    issuer: ISSUER, actorId: ACTOR, devicePublicKeySha256: KEY_HASH,
    webauthnChallengeBytes: new Uint8Array(WEB_CHALLENGE),
    deviceKeyChallengeBytes: new Uint8Array(KEY_CHALLENGE), issuedAtMs: NOW - 500, expiresAtMs });
}
async function setup(opts) {
  const f = database(opts);
  const store = createInvitedCredentialCanonicalStore({ db: f.binding, expectedIssuer: ISSUER });
  f.store = store;
  return { ...f, store };
}
function counts(db) {
  const names=["gameplay_persons","gameplay_identity_actor_security","gameplay_identity_devices",
    "gameplay_identity_auth_actor_bindings","gameplay_person_registration_requests",
    "gameplay_identity_login_credentials","gameplay_identity_login_ceremonies",
    "gameplay_identity_registration_ceremonies","gameplay_identity_credential_enrollment_receipts"];
  return Object.fromEntries(names.map(name => [name,db.prepare(`SELECT COUNT(*) n FROM ${name}`).get().n]));
}
function register(authority, enrollmentEnvelope = {}) {
  return authority.register({ proofEnvelope: Object.freeze({ synthetic: true }),
    gameKey: "trusted-game-key", credentialEnrollmentEnvelope: enrollmentEnvelope });
}

test("pending dual challenges are persisted as server state and expose the exact bytes only to the trusted reader", async () => {
  const { raw, store } = await setup();
  assert.deepEqual(await issuePending(store), { outcome: "pending" });
  const pending = await store.readPendingRegistration(CEREMONY, NOW);
  assert.equal(Buffer.from(pending.webauthnChallengeBytes).toString(), WEB_CHALLENGE.toString());
  assert.equal(Buffer.from(pending.deviceKeyChallengeBytes).toString(), KEY_CHALLENGE.toString());
  const row = raw.prepare("SELECT webauthn_challenge_sha256, device_key_challenge_sha256 FROM gameplay_identity_registration_ceremonies").get();
  assert.equal(row.webauthn_challenge_sha256, createHash("sha256").update(WEB_CHALLENGE).digest("hex"));
  assert.equal(row.device_key_challenge_sha256, createHash("sha256").update(KEY_CHALLENGE).digest("hex"));
  raw.close();
});

test("opt-in writer appends credential, challenge consumption and exact receipt to the canonical registration batch", async () => {
  const { raw, binding, store } = await setup();
  assert.deepEqual(await issuePending(store), { outcome: "pending" });
  assert.equal(counts(raw).gameplay_identity_login_ceremonies, 0);
  const result = await register(registrationAuthority(binding, store));
  assert.equal(result.outcome, "registered");
  assert.deepEqual(Object.keys(result.loginCeremony).sort(),
    ["ceremonyDigest", "ceremonyId", "challenge", "expiresAtMs"]);
  assert.equal(Object.hasOwn(result.loginCeremony, "credentialId"), false);
  const c = raw.prepare(`SELECT credential_id, issuer, actor_id, person_id, device_id, public_key_cose,
    device_public_key_sha256, counter, transports_json, active, session_epoch, actor_epoch, device_key_epoch
    FROM gameplay_identity_login_credentials`).get();
  assert.equal(c.credential_id, CREDENTIAL);
  assert.equal(c.issuer, ISSUER); assert.equal(c.actor_id, ACTOR);
  assert.equal(c.person_id, PERSON); assert.equal(c.device_id, DEVICE);
  assert.deepEqual(Buffer.from(c.public_key_cose), Buffer.from([0xa1,0x01]));
  assert.equal(c.device_public_key_sha256, KEY_HASH); assert.equal(c.counter, 0);
  assert.equal(c.transports_json, "[]"); assert.equal(c.active, 1);
  assert.equal(c.session_epoch, 0); assert.equal(c.actor_epoch, 0); assert.equal(c.device_key_epoch, 0);
  const receipt = raw.prepare("SELECT * FROM gameplay_identity_credential_enrollment_receipts").get();
  assert.equal(receipt.credential_id, CREDENTIAL);
  assert.equal(receipt.person_id, PERSON);
  assert.equal(receipt.device_id, DEVICE);
  assert.equal(receipt.receipt_version, "INVITED-CREDENTIAL-ENROLLMENT-RECEIPT-V1");
  assert.equal(receipt.committed_at_ms, NOW);
  assert.equal(receipt.first_login_ceremony_id, result.loginCeremony.ceremonyId);
  assert.equal(receipt.first_login_ceremony_digest, result.loginCeremony.ceremonyDigest);
  assert.equal(receipt.first_login_expires_at_ms, result.loginCeremony.expiresAtMs);
  const login = raw.prepare("SELECT * FROM gameplay_identity_login_ceremonies").get();
  assert.equal(login.ceremony_id, result.loginCeremony.ceremonyId);
  assert.equal(login.credential_id, CREDENTIAL);
  assert.equal(login.challenge, result.loginCeremony.challenge);
  assert.equal(login.ceremony_digest, result.loginCeremony.ceremonyDigest);
  assert.equal(login.consumed_at_ms, null);
  assert.equal(counts(raw).gameplay_identity_login_ceremonies, 1);
  assert.equal(raw.prepare("SELECT consumed_at_ms FROM gameplay_identity_registration_ceremonies").get().consumed_at_ms, NOW);
  assert.equal(raw.prepare("SELECT consumed_person_id FROM gameplay_identity_registration_invites").get().consumed_person_id, PERSON);
  assert.deepEqual(await register(registrationAuthority(binding, store, () => NOW + 1)), { outcome: "already_registered" });
  assert.deepEqual(counts(raw), { gameplay_persons: 1, gameplay_identity_actor_security: 1,
    gameplay_identity_devices: 1, gameplay_identity_auth_actor_bindings: 1,
    gameplay_person_registration_requests: 1, gameplay_identity_login_credentials: 1,
    gameplay_identity_login_ceremonies: 1, gameplay_identity_registration_ceremonies: 1,
    gameplay_identity_credential_enrollment_receipts: 1 });
  raw.close();
});

test("accepted 129-character verified credential ID keeps its canonical first-login binding and receipt", async () => {
  const { raw, binding, store } = await setup();
  assert.deepEqual(await issuePending(store), { outcome: "pending" });
  const credentialId = "c".repeat(129);
  const enrollment = enrollmentInput();
  enrollment.credential.credentialId = credentialId;
  const authority = registrationAuthority(binding, store, () => NOW, {
    enrollmentVerifier: async () => enrollment,
  });
  const result = await register(authority);
  assert.equal(result.outcome, "registered");

  const credential = raw.prepare("SELECT credential_id, issuer, actor_id, person_id, device_id, device_public_key_sha256, session_epoch, actor_epoch, device_key_epoch, active FROM gameplay_identity_login_credentials").get();
  assert.deepEqual({ ...credential }, {
    credential_id: credentialId, issuer: ISSUER, actor_id: ACTOR, person_id: PERSON,
    device_id: DEVICE, device_public_key_sha256: KEY_HASH,
    session_epoch: 0, actor_epoch: 0, device_key_epoch: 0, active: 1,
  });
  const receipt = raw.prepare("SELECT credential_id, person_id, device_id, first_login_ceremony_id, first_login_ceremony_digest FROM gameplay_identity_credential_enrollment_receipts").get();
  assert.equal(receipt.credential_id, credentialId);
  assert.equal(receipt.person_id, PERSON);
  assert.equal(receipt.device_id, DEVICE);
  assert.equal(receipt.first_login_ceremony_id, result.loginCeremony.ceremonyId);
  assert.equal(receipt.first_login_ceremony_digest, result.loginCeremony.ceremonyDigest);

  const ceremony = raw.prepare("SELECT credential_id, issuer, actor_id, device_id, session_epoch, actor_epoch, device_key_epoch FROM gameplay_identity_login_ceremonies").get();
  assert.deepEqual({ ...ceremony }, { credential_id: credentialId, issuer: ISSUER, actor_id: ACTOR,
    device_id: DEVICE, session_epoch: 0, actor_epoch: 0, device_key_epoch: 0 });
  raw.close();
});

test("default registration remains no-ceremony when enrollment is not requested", async () => {
  const { raw, binding, store } = await setup();
  assert.deepEqual(await issuePending(store), { outcome: "pending" });
  const result = await registerWithoutEnrollment(registrationAuthorityWithoutEnrollment(binding));
  assert.deepEqual(result, { outcome: "registered" });
  assert.equal(Object.hasOwn(result, "loginCeremony"), false);
  assert.equal(counts(raw).gameplay_identity_login_credentials, 0);
  assert.equal(counts(raw).gameplay_identity_login_ceremonies, 0);
  assert.equal(counts(raw).gameplay_identity_registration_ceremonies, 1);
  assert.equal(raw.prepare("SELECT consumed_at_ms FROM gameplay_identity_registration_invites").get().consumed_at_ms, NOW);
  raw.close();
});

test("a stale challenge aborts the whole authority D1 batch, including identity and invite writes", async () => {
  const { raw, binding, store } = await setup();
  await issuePending(store);
  const mismatched = enrollmentInput();
  mismatched.ceremony.webauthnChallengeBytes = new Uint8Array(Buffer.from("another-challenge-that-is-long-enough"));
  const authority = registrationAuthority(binding, store, () => NOW, { enrollmentVerifier: async () => mismatched });
  assert.deepEqual(await register(authority), { outcome: "unavailable" });
  assert.deepEqual(counts(raw), { gameplay_persons: 0, gameplay_identity_actor_security: 0,
    gameplay_identity_devices: 0, gameplay_identity_auth_actor_bindings: 0,
    gameplay_person_registration_requests: 0, gameplay_identity_login_credentials: 0,
    gameplay_identity_login_ceremonies: 0, gameplay_identity_registration_ceremonies: 1,
    gameplay_identity_credential_enrollment_receipts: 0 });
  assert.equal(raw.prepare("SELECT consumed_at_ms FROM gameplay_identity_registration_invites").get().consumed_at_ms, null);
  assert.equal(raw.prepare("SELECT consumed_at_ms FROM gameplay_identity_registration_ceremonies").get().consumed_at_ms, null);
  raw.close();
});

test("invite revocation and expiry during verification fail at write time without partial identity", async () => {
  for (const mode of ["revoked", "expired"]) {
    let currentTime = NOW;
    const { raw, binding, store } = await setup({ inviteExpiry: mode === "expired" ? NOW + 50 : NOW + 20_000 });
    await issuePending(store);
    const verifier = async () => {
      if (mode === "revoked") raw.prepare("UPDATE gameplay_identity_registration_invites SET revoked_at_ms=? WHERE invite_digest_sha256=?").run(NOW, INVITE);
      if (mode === "expired") currentTime = NOW + 100;
      return enrollmentInput();
    };
    const outcome = await register(registrationAuthority(binding, store, () => currentTime, { enrollmentVerifier: verifier }));
    assert.ok(["rejected", "unavailable"].includes(outcome.outcome));
    assert.equal(raw.prepare("SELECT COUNT(*) n FROM gameplay_persons").get().n, 0);
    assert.equal(raw.prepare("SELECT COUNT(*) n FROM gameplay_identity_login_credentials").get().n, 0);
    assert.equal(raw.prepare("SELECT consumed_at_ms FROM gameplay_identity_registration_invites").get().consumed_at_ms, null);
    raw.close();
  }
});

test("late durable-receipt failure rolls back every canonical registration and enrollment row", async () => {
  const { raw, binding, store } = await setup();
  await issuePending(store);
  raw.exec(`CREATE TRIGGER fail_enrollment_receipt BEFORE INSERT ON gameplay_identity_credential_enrollment_receipts
    BEGIN SELECT RAISE(ABORT, 'synthetic late write failure'); END`);
  assert.deepEqual(await register(registrationAuthority(binding, store)), { outcome: "unavailable" });
  assert.deepEqual(counts(raw), { gameplay_persons: 0, gameplay_identity_actor_security: 0,
    gameplay_identity_devices: 0, gameplay_identity_auth_actor_bindings: 0,
    gameplay_person_registration_requests: 0, gameplay_identity_login_credentials: 0,
    gameplay_identity_login_ceremonies: 0, gameplay_identity_registration_ceremonies: 1,
    gameplay_identity_credential_enrollment_receipts: 0 });
  assert.equal(raw.prepare("SELECT consumed_at_ms FROM gameplay_identity_registration_invites").get().consumed_at_ms, null);
  raw.close();
});

test("a silently ignored final receipt insert causes an in-batch SQL error and full rollback", async () => {
  const { raw, binding, store } = await setup();
  await issuePending(store);
  raw.exec(`CREATE TRIGGER silently_skip_enrollment_receipt BEFORE INSERT ON gameplay_identity_credential_enrollment_receipts
    BEGIN SELECT RAISE(IGNORE); END`);
  assert.deepEqual(await register(registrationAuthority(binding, store)), { outcome: "unavailable" });
  assert.deepEqual(counts(raw), { gameplay_persons: 0, gameplay_identity_actor_security: 0,
    gameplay_identity_devices: 0, gameplay_identity_auth_actor_bindings: 0,
    gameplay_person_registration_requests: 0, gameplay_identity_login_credentials: 0,
    gameplay_identity_login_ceremonies: 0, gameplay_identity_registration_ceremonies: 1,
    gameplay_identity_credential_enrollment_receipts: 0 });
  assert.equal(raw.prepare("SELECT consumed_at_ms FROM gameplay_identity_registration_invites").get().consumed_at_ms, null);
  assert.equal(raw.prepare("SELECT consumed_at_ms FROM gameplay_identity_registration_ceremonies").get().consumed_at_ms, null);
  assert.equal(raw.prepare("SELECT COUNT(*) n FROM gameplay_identity_credential_enrollment_write_guards").get().n, 0);
  raw.close();
});

test("a first-login ceremony storage failure rolls back credential and registration atomically", async () => {
  const { raw, binding, store } = await setup();
  await issuePending(store);
  assert.equal(counts(raw).gameplay_identity_login_ceremonies, 0);
  raw.exec(`CREATE TRIGGER fail_first_login_ceremony BEFORE INSERT ON gameplay_identity_login_ceremonies
    BEGIN SELECT RAISE(ABORT, 'SYNTHETIC_LOGIN_CEREMONY_WRITE_FAILURE'); END`);
  const result = await register(registrationAuthority(binding, store));
  assert.deepEqual(result, { outcome: "unavailable" });
  assert.deepEqual(counts(raw), { gameplay_persons: 0, gameplay_identity_actor_security: 0,
    gameplay_identity_devices: 0, gameplay_identity_auth_actor_bindings: 0,
    gameplay_person_registration_requests: 0, gameplay_identity_login_credentials: 0,
    gameplay_identity_login_ceremonies: 0, gameplay_identity_registration_ceremonies: 1,
    gameplay_identity_credential_enrollment_receipts: 0 });
  assert.equal(raw.prepare("SELECT consumed_at_ms FROM gameplay_identity_registration_invites").get().consumed_at_ms, null);
  assert.equal(raw.prepare("SELECT consumed_at_ms FROM gameplay_identity_registration_ceremonies").get().consumed_at_ms, null);
  raw.close();
});

test("registration invite reader reports only current first-use eligibility", async () => {
  const eligible = await setup();
  assert.equal(await eligible.store.isRegistrationInviteEligible(INVITE, NOW), true);
  assert.equal(await eligible.store.isRegistrationInviteEligible("not-a-digest", NOW), false);
  assert.equal(await eligible.store.isRegistrationInviteEligible("f".repeat(64), NOW), false);
  eligible.raw.close();

  const revoked = await setup();
  revoked.raw.prepare("UPDATE gameplay_identity_registration_invites SET revoked_at_ms=? WHERE invite_digest_sha256=?")
    .run(NOW, INVITE);
  assert.equal(await revoked.store.isRegistrationInviteEligible(INVITE, NOW), false);
  revoked.raw.close();

  const expired = await setup({ inviteExpiry: NOW + 50 });
  assert.equal(await expired.store.isRegistrationInviteEligible(INVITE, NOW + 49), true);
  assert.equal(await expired.store.isRegistrationInviteEligible(INVITE, NOW + 50), false);
  expired.raw.close();

  const used = await setup();
  await issuePending(used.store);
  const registration = await register(registrationAuthority(used.binding, used.store));
  assert.equal(registration.outcome, "registered");
  assert.equal(await used.store.isRegistrationInviteEligible(INVITE, NOW + 1), false);
  used.raw.close();

  const unavailable = createInvitedCredentialCanonicalStore({});
  assert.equal(await unavailable.isRegistrationInviteEligible(INVITE, NOW), false);
});

test("invalid candidate shape and key digest fail closed before building statements", async () => {
  const { raw, binding, store } = await setup();
  await issuePending(store);
  const valid = enrollmentInput();
  assert.equal(store.prepareEnrollmentStatements({ verified:{inviteDigestSha256:INVITE,issuer:ISSUER,actorId:ACTOR,publicKeySha256:KEY_HASH,verifiedAtMs:NOW-500},
    registration:{personId:PERSON,deviceId:DEVICE,devicePublicKeyJwk:JWK,devicePublicKeySha256:KEY_HASH,sessionEpoch:0,actorEpoch:0,deviceKeyEpoch:0},
    enrollment:{...valid,extra:true},nowMs:NOW }), null);
  const wrong = enrollmentInput(); wrong.credential.devicePublicKeySha256 = "b".repeat(64);
  assert.equal(store.prepareEnrollmentStatements({ verified:{inviteDigestSha256:INVITE,issuer:ISSUER,actorId:ACTOR,publicKeySha256:KEY_HASH,verifiedAtMs:NOW-500},
    registration:{personId:PERSON,deviceId:DEVICE,devicePublicKeyJwk:JWK,devicePublicKeySha256:KEY_HASH,sessionEpoch:0,actorEpoch:0,deviceKeyEpoch:0},
    enrollment:wrong,nowMs:NOW }), null);
  raw.close();
  void binding;
});

