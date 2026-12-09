import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { generateKeyPairSync, createHash, createPublicKey } from "node:crypto";
import { Worker } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createInvitedCredentialEnrollmentAtomicStore } from "./invited-credential-enrollment-atomic-store.mjs";

const dir = dirname(fileURLToPath(import.meta.url));
const schema = readFileSync(join(dir, "invited-credential-enrollment-atomic-store.test-schema.sql"), "utf8");
const issuer = "synthetic.test-issuer";
const at = 1_800_000_000_000;
const inviteHash = "a".repeat(64);
const ceremonyId = "synthetic_ceremony_0001";
const actorId = "synthetic_actor_000001";
const personId = "synthetic_person_000001";
const deviceId = "synthetic_device_000001";
const challengeWeb = Buffer.from("synthetic-webauthn-challenge");
const challengeDevice = Buffer.from("synthetic-device-key-challenge");
const { publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const exported = publicKey.export({ format: "jwk" });
const jwk = { kty: "EC", crv: "P-256", x: exported.x, y: exported.y };
const keyDigest = createHash("sha256").update(createPublicKey({ key: jwk, format: "jwk" }).export({ type: "spki", format: "der" })).digest("hex");
const input = () => ({
  contractVersion: "INVITED-CREDENTIAL-ENROLLMENT-CANDIDATE-V1", consistency: "single-transaction",
  invitation: { inviteDigestSha256: inviteHash, issuer, actorId, verifiedAtMs: at - 5 },
  registration: { personId, deviceId, devicePublicKeyJwk: jwk, devicePublicKeySha256: keyDigest,
    sessionEpoch: 0, actorEpoch: 0, deviceKeyEpoch: 0 },
  credential: { credentialId: "synthetic_credential_0001", publicKeyCose: new Uint8Array([0xa1, 0x01]),
    counter: 0, devicePublicKeySha256: keyDigest, sessionEpoch: 0, actorEpoch: 0, deviceKeyEpoch: 0 },
  ceremony: { ceremonyId, webauthnChallengeBytes: new Uint8Array(challengeWeb),
    deviceKeyChallengeBytes: new Uint8Array(challengeDevice) }, nowMs: at,
});
function fixture(uri) {
  const db = new DatabaseSync(uri ?? ":memory:");
  db.exec(schema);
  db.prepare(`INSERT INTO synthetic_invites VALUES (?, ?, ?, ?, NULL, NULL, NULL, NULL)`)
    .run(inviteHash, issuer, actorId, at + 60_000);
  db.prepare(`INSERT INTO synthetic_actor_security VALUES (?, 0, 0, NULL)`).run(actorId);
  db.prepare(`INSERT INTO synthetic_pending_registrations VALUES (?, ?, ?, 'authorized', ?, 0, 0, 0, NULL)`)
    .run(actorId, deviceId, personId, keyDigest);
  db.prepare(`INSERT INTO synthetic_registration_ceremonies VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`)
    .run(ceremonyId, inviteHash, issuer, actorId, deviceId, challengeWeb, challengeDevice, at + 30_000);
  return db;
}
const store = (db) => createInvitedCredentialEnrollmentAtomicStore({ db, expectedIssuer: issuer });
const counts = (db) => Object.fromEntries(["synthetic_persons", "synthetic_device_keys", "synthetic_actor_device_bindings",
  "synthetic_registration_requests", "synthetic_credentials", "synthetic_durable_receipts"].map(t => [t,
  db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n]));

test("commits all rows and receipt together; permits one exact replay only", () => {
  const db = fixture();
  const writer = store(db);
  const first = writer.commitAtomicEnrollment(input());
  assert.equal(first.outcome, "committed");
  assert.deepEqual(counts(db), { synthetic_persons: 1, synthetic_device_keys: 1,
    synthetic_actor_device_bindings: 1, synthetic_registration_requests: 1,
    synthetic_credentials: 1, synthetic_durable_receipts: 1 });
  assert.deepEqual(writer.commitAtomicEnrollment(input()), first);
  assert.deepEqual(writer.commitAtomicEnrollment(input()), { outcome: "unavailable" });
  assert.equal(db.prepare("SELECT retry_count FROM synthetic_durable_receipts WHERE ceremony_id = ?").get(ceremonyId).retry_count, 1);
  db.close();
});

test("rechecks invite and ceremony freshness at commit time", () => {
  for (const sql of [
    "UPDATE synthetic_invites SET expires_at_ms = 1",
    "UPDATE synthetic_invites SET consumed_at_ms = 1",
    "UPDATE synthetic_registration_ceremonies SET expires_at_ms = 1",
    "UPDATE synthetic_registration_ceremonies SET consumed_at_ms = 1",
    "UPDATE synthetic_registration_ceremonies SET device_key_challenge = X'00'",
  ]) {
    const db = fixture(); db.exec(sql);
    assert.deepEqual(store(db).commitAtomicEnrollment(input()), { outcome: "unavailable" }, sql);
    assert.deepEqual(counts(db), { synthetic_persons: 0, synthetic_device_keys: 0,
      synthetic_actor_device_bindings: 0, synthetic_registration_requests: 0,
      synthetic_credentials: 0, synthetic_durable_receipts: 0 });
    db.close();
  }
});

test("rechecks actor/device revocation and epochs after preflight", () => {
  for (const sql of [
    "UPDATE synthetic_actor_security SET revoked_at_ms = 2",
    "UPDATE synthetic_actor_security SET actor_epoch = 1",
    "UPDATE synthetic_actor_security SET session_epoch = 1",
    "UPDATE synthetic_pending_registrations SET key_revoked_at_ms = 2",
    "UPDATE synthetic_pending_registrations SET device_key_epoch = 1",
  ]) {
    const db = fixture(); db.exec(sql);
    assert.deepEqual(store(db).commitAtomicEnrollment(input()), { outcome: "unavailable" }, sql);
    db.close();
  }
});

test("rejects duplicate identity/device/credential rows without partial writes", () => {
  for (const [table, values] of [
    ["synthetic_persons", [personId, at]],
    ["synthetic_device_keys", [deviceId, personId, actorId, JSON.stringify(jwk), keyDigest, at, 0]],
    ["synthetic_credentials", ["synthetic_credential_0001", issuer, actorId, deviceId, personId,
      Buffer.from([1]), 0, keyDigest, 0, 0, 0, at]],
  ]) {
    const db = fixture();
    if (table === "synthetic_persons") db.prepare("INSERT INTO synthetic_persons VALUES (?, ?)").run(...values);
    if (table === "synthetic_device_keys") db.prepare("INSERT INTO synthetic_device_keys VALUES (?, ?, ?, ?, ?, ?, ?)").run(...values);
    if (table === "synthetic_credentials") db.prepare("INSERT INTO synthetic_credentials VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(...values);
    assert.deepEqual(store(db).commitAtomicEnrollment(input()), { outcome: "unavailable" }, table);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM synthetic_durable_receipts").get().n, 0);
    db.close();
  }
});

test("a late SQL failure rolls back registry, credential, consumption and receipt", () => {
  const db = fixture();
  db.exec(`CREATE TRIGGER fail_credential BEFORE INSERT ON synthetic_credentials BEGIN SELECT RAISE(ABORT, 'fixture failure'); END`);
  assert.deepEqual(store(db).commitAtomicEnrollment(input()), { outcome: "unavailable" });
  assert.deepEqual(counts(db), { synthetic_persons: 0, synthetic_device_keys: 0,
    synthetic_actor_device_bindings: 0, synthetic_registration_requests: 0,
    synthetic_credentials: 0, synthetic_durable_receipts: 0 });
  assert.equal(db.prepare("SELECT consumed_at_ms FROM synthetic_invites").get().consumed_at_ms, null);
  assert.equal(db.prepare("SELECT consumed_at_ms FROM synthetic_registration_ceremonies").get().consumed_at_ms, null);
  db.close();
});

test("does not replay after post-commit revocation", () => {
  const db = fixture(); const writer = store(db);
  assert.equal(writer.commitAtomicEnrollment(input()).outcome, "committed");
  db.prepare("UPDATE synthetic_actor_security SET revoked_at_ms = 3").run();
  assert.deepEqual(writer.commitAtomicEnrollment(input()), { outcome: "unavailable" });
  db.close();
});

test("two SQLite worker connections produce at most one durable enrollment", async () => {
  const uri = "file:dot1210-atomic-fixture?mode=memory&cache=shared";
  const db = fixture(uri);
  const workerCode = `import { parentPort, workerData } from 'node:worker_threads';
    import { DatabaseSync } from 'node:sqlite';
    import { createInvitedCredentialEnrollmentAtomicStore } from ${JSON.stringify(new URL("./invited-credential-enrollment-atomic-store.mjs", import.meta.url).href)};
    const db = new DatabaseSync(workerData.uri);
    const out = createInvitedCredentialEnrollmentAtomicStore({db, expectedIssuer: workerData.issuer}).commitAtomicEnrollment(workerData.input);
    parentPort.postMessage(out); db.close();`;
  const run = () => new Promise((resolve, reject) => {
    const w = new Worker(workerCode, { eval: true, type: "module", workerData: { uri, issuer, input: input() } });
    w.once("message", resolve); w.once("error", reject); w.once("exit", c => { if (c !== 0) reject(new Error(`worker exit ${c}`)); });
  });
  const outcomes = await Promise.all([run(), run()]);
  assert.ok(outcomes.some(o => o.outcome === "committed"));
  assert.ok(outcomes.every(o => ["committed", "unavailable"].includes(o.outcome)));
  assert.deepEqual(counts(db), { synthetic_persons: 1, synthetic_device_keys: 1,
    synthetic_actor_device_bindings: 1, synthetic_registration_requests: 1,
    synthetic_credentials: 1, synthetic_durable_receipts: 1 });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM synthetic_invites WHERE consumed_at_ms IS NOT NULL").get().n, 1);
  db.close();
});
