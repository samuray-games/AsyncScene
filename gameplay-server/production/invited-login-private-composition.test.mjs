import assert from "node:assert/strict";
import { createHash, createPublicKey, generateKeyPairSync, webcrypto } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createInvitedLoginD1Store } from "./invited-login-d1-store.mjs";
import { createInviteLoginCommitAuthority } from "./invited-login-commit-authority.mjs";
import test, { mock } from "node:test";

let currentJwk;
mock.module("@simplewebauthn/server", {
  exports: { verifyAuthenticationResponse: async () => { throw new Error("unexpected WebAuthn verification in seeded-proof fixture"); } },
});
mock.module("@simplewebauthn/server/helpers", {
  exports: {
    COSEALG: { ES256: -7 },
    decodeCredentialPublicKey: () => new Map([
      [1, 2], [3, -7], [-1, 1],
      [-2, Buffer.from(currentJwk.x, "base64url")],
      [-3, Buffer.from(currentJwk.y, "base64url")],
    ]),
  },
});

const [{ createInvitedLoginPrivateComposition }, { createInvitedLoginProofVerifier }] = await Promise.all([
  import("./invited-login-private-composition.mjs"),
  import("./invited-login-proof-verifier.mjs"),
]);

const NOW = 1_800_000_000_000;
const ISSUER = "trusted-login-v1";
const AUDIENCE = "gameplay-server";
const ORIGIN = "https://game.example";
const ACTOR_ID = "actor_0000000000000001";
const PERSON_ID = "person_0000000000000001";
const DEVICE_ID = "device_0000000000000001";
const CEREMONY_ID = "ceremony_000000000000001";
const CREDENTIAL_ID = "credential_000000000001";
const PROOF_ID = "proof_0000000000000001";
const SESSION_ID = "session_000000000000001";
const CEREMONY_DIGEST = "a".repeat(64);
const SCHEMA = readFileSync(new URL("./invited-login-d1-store.test-schema.sql", import.meta.url), "utf8");

class SqliteD1 {
  constructor(db) { this.db = db; this.available = true; }
  prepare(sql) {
    const owner = this;
    return {
      bind(...values) {
        return {
          async all() {
            if (!owner.available) throw new Error("synthetic D1 unavailable");
            return { success: true, results: owner.db.prepare(sql).all(...values), meta: { changes: 0 } };
          },
          async first() {
            if (!owner.available) throw new Error("synthetic D1 unavailable");
            return owner.db.prepare(sql).get(...values) ?? null;
          },
        };
      },
    };
  }
  async batch(queries) {
    if (!this.available) throw new Error("synthetic D1 unavailable");
    this.db.exec("BEGIN IMMEDIATE");
    const results = [];
    try {
      for (const query of queries) {
        const statement = this.db.prepare(query.sql);
        if (/^\s*SELECT\b/iu.test(query.sql)) {
          results.push({ success: true, results: statement.all(...query.values), meta: { changes: 0 } });
        } else {
          const result = statement.run(...query.values);
          results.push({ success: true, results: [], meta: { changes: Number(result.changes) } });
        }
      }
      this.db.exec("COMMIT");
      return results;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}

function digestJwk(jwk) {
  const spki = createPublicKey({ key: jwk, format: "jwk" }).export({ type: "spki", format: "der" });
  return createHash("sha256").update(spki).digest("hex");
}

function gameplayDb(jwk) {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE gameplay_identity_auth_actor_bindings (
      issuer TEXT NOT NULL, actor_id TEXT NOT NULL, person_id TEXT NOT NULL,
      PRIMARY KEY (issuer, actor_id)
    );
    CREATE TABLE gameplay_identity_actor_security (
      person_id TEXT PRIMARY KEY, session_epoch INTEGER NOT NULL,
      actor_epoch INTEGER NOT NULL, revoked_at_ms INTEGER
    );
    CREATE TABLE gameplay_identity_devices (
      device_id TEXT PRIMARY KEY, person_id TEXT NOT NULL, device_key_epoch INTEGER NOT NULL,
      revoked_at_ms INTEGER, public_key_jwk_json TEXT NOT NULL
    );
    CREATE TABLE gameplay_identity_sessions (
      session_id TEXT PRIMARY KEY, person_id TEXT NOT NULL, device_id TEXT NOT NULL,
      api_origin TEXT NOT NULL, session_epoch INTEGER NOT NULL, actor_epoch INTEGER NOT NULL,
      device_key_epoch INTEGER NOT NULL, issued_at_ms INTEGER NOT NULL,
      expires_at_ms INTEGER NOT NULL, revoked_at_ms INTEGER
    );
    CREATE TABLE gameplay_identity_login_proof_receipts (
      proof_id TEXT PRIMARY KEY, proof_version TEXT NOT NULL, issuer TEXT NOT NULL,
      audience TEXT NOT NULL, actor_id TEXT NOT NULL, person_id TEXT NOT NULL,
      device_id TEXT NOT NULL, device_public_key_sha256 TEXT NOT NULL,
      issued_at_ms INTEGER NOT NULL, expires_at_ms INTEGER NOT NULL,
      ceremony_id TEXT NOT NULL, ceremony_digest TEXT NOT NULL,
      session_id TEXT NOT NULL UNIQUE, created_at_ms INTEGER NOT NULL
    );
  `);
  db.prepare("INSERT INTO gameplay_identity_auth_actor_bindings VALUES (?,?,?)").run(ISSUER, ACTOR_ID, PERSON_ID);
  db.prepare("INSERT INTO gameplay_identity_actor_security VALUES (?,?,?,NULL)").run(PERSON_ID, 3, 5);
  db.prepare("INSERT INTO gameplay_identity_devices VALUES (?,?,?,NULL,?)")
    .run(DEVICE_ID, PERSON_ID, 7, JSON.stringify(jwk));
  return db;
}

function fixture({ proofMode = "valid", nowValue = NOW } = {}) {
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = pair.publicKey.export({ format: "jwk" });
  currentJwk = jwk;
  const deviceDigest = digestJwk(jwk);
  const proofDbRaw = new DatabaseSync(":memory:");
  proofDbRaw.exec(SCHEMA);
  proofDbRaw.prepare("INSERT INTO gameplay_persons(person_id) VALUES (?)").run(PERSON_ID);
  proofDbRaw.prepare("INSERT INTO gameplay_identity_auth_actor_bindings(issuer,actor_id,person_id) VALUES (?,?,?)")
    .run(ISSUER, ACTOR_ID, PERSON_ID);
  proofDbRaw.prepare("INSERT INTO gameplay_identity_actor_security(person_id,session_epoch,actor_epoch,revoked_at_ms) VALUES (?,?,?,NULL)")
    .run(PERSON_ID, 3, 5);
  proofDbRaw.prepare("INSERT INTO gameplay_identity_devices(device_id,person_id,device_key_epoch,public_key_jwk_json,revoked_at_ms) VALUES (?,?,?,?,NULL)")
    .run(DEVICE_ID, PERSON_ID, 7, JSON.stringify(jwk));
  proofDbRaw.prepare(`INSERT INTO gameplay_identity_login_credentials
    (credential_id,issuer,actor_id,device_id,public_key_cose,device_public_key_sha256,counter,
     transports_json,active,session_epoch,actor_epoch,device_key_epoch)
    VALUES (?,?,?,?,?,?,0,'["internal"]',1,3,5,7)`)
    .run(CREDENTIAL_ID, ISSUER, ACTOR_ID, DEVICE_ID, Buffer.from([1]), deviceDigest);
  const assertionBytes = Buffer.from(JSON.stringify({
    id: CREDENTIAL_ID, rawId: CREDENTIAL_ID, type: "public-key",
    clientExtensionResults: {}, authenticatorAttachment: "platform", transports: ["internal"],
    response: {
      authenticatorData: Buffer.from([1]).toString("base64url"),
      clientDataJSON: Buffer.from("{}").toString("base64url"),
      signature: Buffer.from([1]).toString("base64url"),
    },
  }));
  const issuedAtMs = NOW - 100;
  const expiresAtMs = proofMode === "expired" ? NOW - 1 : NOW + 10_000;
  proofDbRaw.prepare(`INSERT INTO gameplay_identity_login_ceremonies
    (ceremony_id,issuer,actor_id,device_id,challenge,ceremony_digest,expires_at_ms,consumed_at_ms,
     session_epoch,actor_epoch,device_key_epoch)
    VALUES (?,?,?,?,?,?,?,?,3,5,7)`)
    .run(CEREMONY_ID, ISSUER, ACTOR_ID, DEVICE_ID, Buffer.alloc(32, 0x61).toString("base64url"),
      CEREMONY_DIGEST, NOW + 60_000, issuedAtMs);
  if (proofMode !== "missing") {
    proofDbRaw.prepare(`INSERT INTO gameplay_identity_login_proof_issuances
      (proof_id,proof_version,issuer,audience,actor_id,device_public_key_sha256,
       issued_at_ms,expires_at_ms,ceremony_id,ceremony_digest,assertion_sha256)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(PROOF_ID, "LOGIN-PROOF-V1", ISSUER, AUDIENCE, ACTOR_ID, deviceDigest,
        issuedAtMs, expiresAtMs, CEREMONY_ID, CEREMONY_DIGEST,
        createHash("sha256").update(assertionBytes).digest("hex"));
  }
  const proofDb = new SqliteD1(proofDbRaw);
  const gameplayRaw = gameplayDb(jwk);
  const gameplay = new SqliteD1(gameplayRaw);
  let serial = 0;
  const composition = createInvitedLoginPrivateComposition({
    proofDb, gameplayDb: gameplay, issuer: ISSUER, audience: AUDIENCE,
    expectedOrigin: ORIGIN, expectedRPID: "game.example", apiOrigin: ORIGIN,
    proofLifetimeMs: 10_000, maxProofLifetimeMs: 20_000, maxAssertionBytes: 16_384,
    maxClockSkewMs: 500, sessionLifetimeMs: 30_000, now: () => nowValue,
    allocateSessionId: async () => SESSION_ID + (++serial).toString().padStart(2, "0"),
    cryptoProvider: webcrypto,
  });
  return { composition, proofDb, proofDbRaw, gameplay, gameplayRaw, assertionBytes, deviceDigest };
}

function input(assertionBytes = Buffer.from("{}")) {
  return { version: "LOGIN-PROOF-V1", ceremonyId: CEREMONY_ID, assertionBytes: new Uint8Array(assertionBytes) };
}

test("seeded stored proof is returned by the existing verifier with exact assertion binding", async () => {
  const state = fixture();
  const store = createInvitedLoginD1Store({ db: state.proofDb, issuer: ISSUER });
  const verifier = createInvitedLoginProofVerifier({
    store, issuer: ISSUER, audience: AUDIENCE,
    expectedOrigin: ORIGIN, expectedRPID: "game.example",
    proofLifetimeMs: 10_000, maxProofLifetimeMs: 20_000,
    maxAssertionBytes: 16_384, now: () => NOW,
  });
  const stored = await store.readPrivateProofByIdV1(PROOF_ID);
  assert.equal(stored.proofId, PROOF_ID);
  const assertionSha256 = createHash("sha256").update(state.assertionBytes).digest("hex");
  const rawProof = state.proofDbRaw.prepare("SELECT proof_id,assertion_sha256,ceremony_id FROM gameplay_identity_login_proof_issuances WHERE proof_id=?").get(PROOF_ID);
  assert.equal(rawProof.assertion_sha256, assertionSha256);
  assert.equal(rawProof.ceremony_id, CEREMONY_ID);
  const rawJoin = state.proofDbRaw.prepare(`
    SELECT p.proof_id FROM gameplay_identity_login_ceremonies c
    LEFT JOIN gameplay_identity_login_proof_issuances p
      ON p.ceremony_id=c.ceremony_id AND p.assertion_sha256=?
    WHERE c.ceremony_id=? AND c.issuer=? LIMIT 2
  `).all(assertionSha256, CEREMONY_ID, ISSUER);
  assert.equal(rawJoin[0]?.proof_id, PROOF_ID);
  const loginState = await store.readLoginState({
    ceremonyId: CEREMONY_ID,
    credentialId: CREDENTIAL_ID,
    assertionSha256,
  });
  assert.ok(loginState?.credential);
  assert.equal(loginState.existingProof?.proofId, PROOF_ID);
  const proof = await verifier.finishInvitedLoginV1(input(state.assertionBytes));
  assert.equal(proof.proofId, PROOF_ID);
  assert.equal(proof.actorId, ACTOR_ID);
  assert.equal(proof.devicePublicKeySha256, state.deviceDigest);
  assert.equal(proof.ceremonyId, CEREMONY_ID);
});

test("synthetic gameplay database accepts the exact stored proof at authority boundary", async () => {
  const state = fixture();
  const store = createInvitedLoginD1Store({ db: state.proofDb, issuer: ISSUER });
  const proof = await store.readPrivateProofByIdV1(PROOF_ID);
  const authority = createInviteLoginCommitAuthority({
    db: state.gameplay, verifyPrivateProof: async proofId => proofId === PROOF_ID ? proof : null,
    issuer: ISSUER, audience: AUDIENCE, maxProofLifetimeMs: 20_000,
    maxClockSkewMs: 500, apiOrigin: ORIGIN, sessionLifetimeMs: 30_000,
    now: () => NOW, allocateSessionId: async () => SESSION_ID + "01",
    cryptoProvider: webcrypto,
  });
  const committed = await authority.commitVerifiedInviteLoginV1(proof);
  assert.equal(committed.outcome, "committed");
});

test("composed private flow commits one session and identical retry reuses its receipt", async () => {
  const state = fixture();
  assert.deepEqual(Object.keys(state.composition), ["finishInvitedLoginV1"]);
  const first = await state.composition.finishInvitedLoginV1(input(state.assertionBytes));
  assert.equal(first.outcome, "committed");
  assert.equal(state.gameplayRaw.prepare("SELECT count(*) AS n FROM gameplay_identity_sessions").get().n, 1);
  const retry = await state.composition.finishInvitedLoginV1(input(state.assertionBytes));
  assert.equal(retry.outcome, "already_committed");
  assert.equal(state.gameplayRaw.prepare("SELECT count(*) AS n FROM gameplay_identity_sessions").get().n, 1);
  assert.equal(state.gameplayRaw.prepare("SELECT count(*) AS n FROM gameplay_identity_login_proof_receipts").get().n, 1);
});

test("conflicting assertion bytes fail closed without a session", async () => {
  const state = fixture();
  const changed = Buffer.from(state.assertionBytes);
  changed[changed.length - 2] ^= 1;
  const result = await state.composition.finishInvitedLoginV1(input(changed));
  assert.equal(result.outcome, "rejected");
  assert.equal(state.gameplayRaw.prepare("SELECT count(*) AS n FROM gameplay_identity_sessions").get().n, 0);
});

test("expired proof fails closed", async () => {
  const state = fixture({ proofMode: "expired" });
  const result = await state.composition.finishInvitedLoginV1(input(state.assertionBytes));
  assert.equal(result.outcome, "unavailable");
  assert.equal(state.gameplayRaw.prepare("SELECT count(*) AS n FROM gameplay_identity_sessions").get().n, 0);
});

test("revoked gameplay actor fails closed after proof resolution", async () => {
  const state = fixture();
  state.gameplayRaw.prepare("UPDATE gameplay_identity_actor_security SET revoked_at_ms=? WHERE person_id=?")
    .run(NOW - 1, PERSON_ID);
  const result = await state.composition.finishInvitedLoginV1(input(state.assertionBytes));
  assert.equal(result.outcome, "rejected");
  assert.equal(state.gameplayRaw.prepare("SELECT count(*) AS n FROM gameplay_identity_sessions").get().n, 0);
});

test("missing proof fails closed", async () => {
  const state = fixture({ proofMode: "missing" });
  const result = await state.composition.finishInvitedLoginV1(input(state.assertionBytes));
  assert.equal(result.outcome, "rejected");
  assert.equal(state.gameplayRaw.prepare("SELECT count(*) AS n FROM gameplay_identity_sessions").get().n, 0);
});

test("unavailable proof issuer fails closed", async () => {
  const state = fixture();
  state.proofDb.available = false;
  const result = await state.composition.finishInvitedLoginV1(input(state.assertionBytes));
  assert.equal(result.outcome, "unavailable");
  assert.equal(state.gameplayRaw.prepare("SELECT count(*) AS n FROM gameplay_identity_sessions").get().n, 0);
});
