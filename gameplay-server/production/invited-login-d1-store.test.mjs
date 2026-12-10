import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import test from "node:test";
import cbor from "cbor";
import { createInvitedLoginProofVerifier } from "./invited-login-proof-verifier.mjs";
import { createInvitedLoginD1Store } from "./invited-login-d1-store.mjs";

const NOW = 1_800_000_000_000;
const ISSUER = "trusted-login-v1";
const AUDIENCE = "gameplay-server";
const ORIGIN = "https://game.example";
const RP_ID = "game.example";
const ACTOR_ID = "actor_0000000000000001";
const PERSON_ID = "person_0000000000000001";
const DEVICE_ID = "device_0000000000000001";
const CEREMONY_ID = "ceremony_0000000000001";
const CREDENTIAL_ID = "credential_000000000001";
const CHALLENGE = Buffer.alloc(32, 0x61).toString("base64url");
const CEREMONY_DIGEST = "a".repeat(64);
const SCHEMA = readFileSync(new URL("./invited-login-d1-store.test-schema.sql", import.meta.url), "utf8");

class SqliteD1 {
  constructor(db, { barrierReads = {} } = {}) {
    this.db = db;
    this.barrierReads = new Map();
    for (const [marker, target] of Object.entries(barrierReads)) {
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      this.barrierReads.set(marker, { target, count: 0, release, gate });
    }
  }

  prepare(sql) {
    const db = this.db;
    const thisD1 = this;
    return {
      bind(...values) {
        return {
          sql,
          values,
          async all() {
            for (const [marker, barrier] of thisD1.barrierReads) {
              if (sql.includes(marker) && barrier.count < barrier.target) {
                barrier.count++;
                if (barrier.count === barrier.target) barrier.release();
                await barrier.gate;
              }
            }
            const statement = db.prepare(sql);
            const results = statement.all(...values);
            return { success: true, results, meta: { changes: 0 } };
          },
        };
      },
    };
  }

  async batch(queries) {
    this.db.exec("BEGIN IMMEDIATE");
    const results = [];
    try {
      for (const query of queries) {
        const statement = this.db.prepare(query.sql);
        const result = statement.run(...query.values);
        results.push({ success: true, results: [], meta: { changes: Number(result.changes) } });
      }
      this.db.exec("COMMIT");
      return results;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}

function credentialFixture() {
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = pair.publicKey.export({ format: "jwk" });
  const publicKey = cbor.encode(new Map([
    [1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, "base64url")], [-3, Buffer.from(jwk.y, "base64url")],
  ]));
  const spki = pair.publicKey.export({ type: "spki", format: "der" });
  return {
    privateKey: pair.privateKey,
    publicKey,
    jwkJson: JSON.stringify(jwk),
    digest: createHash("sha256").update(spki).digest("hex"),
  };
}

function assertionBytes({ privateKey, counter = 1, challenge = CHALLENGE, origin = ORIGIN } = {}) {
  const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge, origin, crossOrigin: false }));
  const authenticatorData = Buffer.concat([
    createHash("sha256").update(RP_ID).digest(),
    Buffer.from([0x05, counter >>> 24, counter >>> 16, counter >>> 8, counter]),
  ]);
  const clientDataHash = createHash("sha256").update(clientDataJSON).digest();
  const signature = sign("sha256", Buffer.concat([authenticatorData, clientDataHash]), privateKey);
  return Buffer.from(JSON.stringify({
    id: CREDENTIAL_ID,
    rawId: CREDENTIAL_ID,
    response: {
      authenticatorData: authenticatorData.toString("base64url"),
      clientDataJSON: clientDataJSON.toString("base64url"),
      signature: signature.toString("base64url"),
      userHandle: null,
    },
    type: "public-key",
    clientExtensionResults: {},
    authenticatorAttachment: "platform",
    transports: ["internal"],
  }));
}

function fixture({ barrierReads = {}, sessionEpoch = 3, actorEpoch = 5, deviceKeyEpoch = 7 } = {}) {
  const key = credentialFixture();
  const deviceKey = credentialFixture();
  const db = new DatabaseSync(":memory:");
  db.exec(SCHEMA);
  // Mirror the separate, proposed begin-schema field without changing this test-only schema file.
  db.exec("ALTER TABLE gameplay_identity_login_ceremonies ADD COLUMN credential_id TEXT NOT NULL DEFAULT 'credential_000000000001'");
  db.prepare("INSERT INTO gameplay_persons(person_id) VALUES (?)").run(PERSON_ID);
  db.prepare("INSERT INTO gameplay_identity_auth_actor_bindings(issuer,actor_id,person_id) VALUES (?,?,?)")
    .run(ISSUER, ACTOR_ID, PERSON_ID);
  db.prepare(`INSERT INTO gameplay_identity_actor_security
    (person_id,session_epoch,actor_epoch,revoked_at_ms) VALUES (?,?,?,NULL)`)
    .run(PERSON_ID, sessionEpoch, actorEpoch);
  db.prepare(`INSERT INTO gameplay_identity_devices
    (device_id,person_id,device_key_epoch,public_key_jwk_json,revoked_at_ms) VALUES (?,?,?,?,NULL)`)
    .run(DEVICE_ID, PERSON_ID, deviceKeyEpoch, deviceKey.jwkJson);
  db.prepare(`INSERT INTO gameplay_identity_login_credentials
    (credential_id,issuer,actor_id,device_id,public_key_cose,device_public_key_sha256,counter,
     transports_json,active,session_epoch,actor_epoch,device_key_epoch)
    VALUES (?,?,?,?,?,?,0,'["internal"]',1,?,?,?)`)
    .run(CREDENTIAL_ID, ISSUER, ACTOR_ID, DEVICE_ID, key.publicKey, deviceKey.digest,
      sessionEpoch, actorEpoch, deviceKeyEpoch);
  db.prepare(`INSERT INTO gameplay_identity_login_ceremonies
    (ceremony_id,issuer,actor_id,device_id,challenge,ceremony_digest,expires_at_ms,consumed_at_ms,
     session_epoch,actor_epoch,device_key_epoch)
    VALUES (?,?,?,?,?,?,?,NULL,?,?,?)`)
    .run(CEREMONY_ID, ISSUER, ACTOR_ID, DEVICE_ID, CHALLENGE, CEREMONY_DIGEST, NOW + 60_000,
      sessionEpoch, actorEpoch, deviceKeyEpoch);
  const d1 = new SqliteD1(db, { barrierReads });
  const store = createInvitedLoginD1Store({ db: d1, issuer: ISSUER });
  const verifier = createInvitedLoginProofVerifier({
    store,
    issuer: ISSUER,
    audience: AUDIENCE,
    expectedOrigin: ORIGIN,
    expectedRPID: RP_ID,
    proofLifetimeMs: 10_000,
    maxProofLifetimeMs: 10_000,
    maxAssertionBytes: 16_384,
    now: () => NOW,
  });
  return { db, d1, store, verifier, key, deviceKey };
}

function input(bytes) { return { version: "LOGIN-PROOF-V1", ceremonyId: CEREMONY_ID, assertionBytes: bytes }; }

function state(db) {
  return {
    ceremony: db.prepare("SELECT consumed_at_ms FROM gameplay_identity_login_ceremonies WHERE ceremony_id=?").get(CEREMONY_ID),
    boundCredentialId: db.prepare("SELECT credential_id FROM gameplay_identity_login_ceremonies WHERE ceremony_id=?").get(CEREMONY_ID),
    credential: db.prepare("SELECT counter FROM gameplay_identity_login_credentials WHERE credential_id=?").get(CREDENTIAL_ID),
    proofs: db.prepare("SELECT * FROM gameplay_identity_login_proof_issuances WHERE ceremony_id=?").all(CEREMONY_ID),
  };
}

test("issues one proof bound to the current server-owned actor, device, epochs and assertion", async () => {
  const { db, verifier, key, deviceKey } = fixture();
  const assertion = assertionBytes(key);
  const proof = await verifier.finishInvitedLoginV1(input(assertion));
  assert.equal(proof.version, "LOGIN-PROOF-V1");
  assert.equal(proof.actorId, ACTOR_ID);
  assert.equal(proof.devicePublicKeySha256, deviceKey.digest);
  assert.notEqual(proof.devicePublicKeySha256, key.digest);
  assert.equal(proof.ceremonyId, CEREMONY_ID);
  assert.equal(proof.ceremonyDigest, CEREMONY_DIGEST);
  const persisted = state(db);
  assert.equal(persisted.ceremony.consumed_at_ms, NOW);
  assert.equal(persisted.credential.counter, 1);
  assert.equal(persisted.proofs.length, 1);
  assert.equal(persisted.proofs[0].assertion_sha256, createHash("sha256").update(assertion).digest("hex"));
});

test("requires the immutable ceremony credential binding on read and atomic finish", async () => {
  const readCase = fixture();
  readCase.db.prepare("UPDATE gameplay_identity_login_ceremonies SET credential_id=? WHERE ceremony_id=?")
    .run("other_credential_000001", CEREMONY_ID);
  const beforeRead = state(readCase.db);
  const readResult = await readCase.verifier.finishInvitedLoginV1(input(assertionBytes(readCase.key)));
  assert.deepEqual(readResult, { outcome: "rejected" });
  assert.deepEqual(state(readCase.db), beforeRead);

  const atomicCase = fixture();
  let pendingCommit = null;
  const captureVerifier = createInvitedLoginProofVerifier({
    store: {
      readLoginState: atomicCase.store.readLoginState,
      readTrustedReplay: atomicCase.store.readTrustedReplay,
      async commitVerifiedLoginV1(value) {
        pendingCommit = value;
        return { outcome: "rejected", proof: null };
      },
    },
    issuer: ISSUER,
    audience: AUDIENCE,
    expectedOrigin: ORIGIN,
    expectedRPID: RP_ID,
    proofLifetimeMs: 10_000,
    maxProofLifetimeMs: 10_000,
    maxAssertionBytes: 16_384,
    now: () => NOW,
  });
  const assertion = assertionBytes(atomicCase.key);
  assert.deepEqual(await captureVerifier.finishInvitedLoginV1(input(assertion)), { outcome: "rejected" });
  assert.ok(pendingCommit);

  atomicCase.db.prepare("UPDATE gameplay_identity_login_ceremonies SET credential_id=? WHERE ceremony_id=?")
    .run("other_credential_000001", CEREMONY_ID);
  const beforeAtomic = state(atomicCase.db);
  const atomicResult = await atomicCase.store.commitVerifiedLoginV1(pendingCommit);
  assert.deepEqual(atomicResult, { outcome: "rejected", proof: null });
  assert.deepEqual(state(atomicCase.db), beforeAtomic);
});

test("returns the same persisted proof for a duplicate and serializes concurrent duplicates", async () => {
  const barrierReads = {
    "FROM gameplay_identity_login_ceremonies c": 2,
    "FROM gameplay_identity_login_proof_issuances WHERE ceremony_id=?": 2,
  };
  const { db, verifier, key } = fixture({ barrierReads });
  const assertion = assertionBytes(key);
  const [left, right] = await Promise.all([
    verifier.finishInvitedLoginV1(input(assertion)),
    verifier.finishInvitedLoginV1(input(assertion)),
  ]);
  assert.equal(left.proofId, right.proofId);
  assert.equal(state(db).proofs.length, 1);
  assert.equal(state(db).credential.counter, 1);
  const retry = await verifier.finishInvitedLoginV1(input(assertion));
  assert.equal(retry.proofId, left.proofId);
  assert.equal(state(db).proofs.length, 1);
});

test("rejects a conflicting assertion after the ceremony is consumed", async () => {
  const { db, verifier, key } = fixture();
  const first = await verifier.finishInvitedLoginV1(input(assertionBytes(key, { counter: 1 })));
  const conflict = await verifier.finishInvitedLoginV1(input(assertionBytes(key, { counter: 2 })));
  assert.equal(first.outcome, undefined);
  assert.deepEqual(conflict, { outcome: "rejected" });
  assert.equal(state(db).proofs.length, 1);
  assert.equal(state(db).credential.counter, 1);
});

test("aborts and rolls back earlier ceremony consumption when a later counter mutation matches zero rows", async () => {
  const { db, verifier, key } = fixture();
  db.exec(`CREATE TRIGGER test_stale_counter_after_ceremony_consume
    AFTER UPDATE OF consumed_at_ms ON gameplay_identity_login_ceremonies
    WHEN NEW.consumed_at_ms IS NOT NULL
    BEGIN
      UPDATE gameplay_identity_login_credentials SET counter=9
      WHERE credential_id='${CREDENTIAL_ID}';
    END`);
  const result = await verifier.finishInvitedLoginV1(input(assertionBytes(key)));
  assert.deepEqual(result, { outcome: "rejected" });
  const persisted = state(db);
  assert.equal(persisted.ceremony.consumed_at_ms, null);
  assert.equal(persisted.credential.counter, 0);
  assert.equal(persisted.proofs.length, 0);
});

test("fails closed when the current identity or device epoch no longer matches the ceremony", async () => {
  const { db, verifier, key } = fixture();
  db.prepare("UPDATE gameplay_identity_devices SET device_key_epoch=device_key_epoch+1 WHERE device_id=?")
    .run(DEVICE_ID);
  const result = await verifier.finishInvitedLoginV1(input(assertionBytes(key)));
  assert.deepEqual(result, { outcome: "rejected" });
  assert.equal(state(db).ceremony.consumed_at_ms, null);
  assert.equal(state(db).proofs.length, 0);
});


test("rejects missing, wrong and stale browser-device key mappings", async () => {
  for (const mode of ["missing", "wrong-digest", "stale-jwk"]) {
    const { db, verifier, key, deviceKey } = fixture();
    const otherKey = credentialFixture();
    if (mode === "missing") {
      db.prepare("UPDATE gameplay_identity_devices SET public_key_jwk_json='' WHERE device_id=?").run(DEVICE_ID);
    } else if (mode === "wrong-digest") {
      db.prepare("UPDATE gameplay_identity_login_credentials SET device_public_key_sha256=? WHERE credential_id=?")
        .run(otherKey.digest, CREDENTIAL_ID);
    } else {
      // Simulate a key mapping changed without the corresponding epoch/digest update.
      db.prepare("UPDATE gameplay_identity_devices SET public_key_jwk_json=? WHERE device_id=?")
        .run(otherKey.jwkJson, DEVICE_ID);
    }
    assert.notEqual(deviceKey.digest, key.digest);
    assert.deepEqual(await verifier.finishInvitedLoginV1(input(assertionBytes(key))), { outcome: "rejected" }, mode);
    assert.equal(state(db).ceremony.consumed_at_ms, null, mode);
    assert.equal(state(db).credential.counter, 0, mode);
    assert.equal(state(db).proofs.length, 0, mode);
  }
});

test("compare-and-swap rejects a device mapping changed after the trusted read", async () => {
  const { db, verifier, key, deviceKey } = fixture();
  const otherKey = credentialFixture();
  const quotedJwk = "'" + otherKey.jwkJson.replaceAll("'", "''") + "'";
  db.exec(`CREATE TRIGGER test_device_mapping_changes_after_read
    AFTER UPDATE OF consumed_at_ms ON gameplay_identity_login_ceremonies
    WHEN NEW.consumed_at_ms IS NOT NULL
    BEGIN
      UPDATE gameplay_identity_devices SET public_key_jwk_json=${quotedJwk}
      WHERE device_id='${DEVICE_ID}';
    END`);
  const result = await verifier.finishInvitedLoginV1(input(assertionBytes(key)));
  assert.deepEqual(result, { outcome: "rejected" });
  assert.notEqual(deviceKey.digest, otherKey.digest);
  const persisted = state(db);
  assert.equal(persisted.ceremony.consumed_at_ms, null);
  assert.equal(persisted.credential.counter, 0);
  assert.equal(persisted.proofs.length, 0);
  assert.equal(db.prepare("SELECT public_key_jwk_json FROM gameplay_identity_devices WHERE device_id=?")
    .get(DEVICE_ID).public_key_jwk_json, deviceKey.jwkJson);
});

test("does not replay a proof after its authoritative current device key mapping becomes stale", async () => {
  const { db, verifier, key } = fixture();
  const assertion = assertionBytes(key);
  const first = await verifier.finishInvitedLoginV1(input(assertion));
  assert.equal(first.devicePublicKeySha256, state(db).proofs[0].device_public_key_sha256);
  const otherKey = credentialFixture();
  db.prepare("UPDATE gameplay_identity_devices SET public_key_jwk_json=? WHERE device_id=?")
    .run(otherKey.jwkJson, DEVICE_ID);
  const retry = await verifier.finishInvitedLoginV1(input(assertion));
  assert.deepEqual(retry, { outcome: "rejected" });
  assert.equal(state(db).proofs.length, 1);
  assert.equal(state(db).credential.counter, 1);
});

