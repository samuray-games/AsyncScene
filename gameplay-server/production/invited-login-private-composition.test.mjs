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

class MemoryGameplayD1 {
  constructor(jwk) {
    this.actor = { person_id: PERSON_ID, session_epoch: 3, actor_epoch: 5, revoked_at_ms: null };
    this.binding = { issuer: ISSUER, actor_id: ACTOR_ID, person_id: PERSON_ID };
    this.device = { device_id: DEVICE_ID, person_id: PERSON_ID, device_key_epoch: 7,
      revoked_at_ms: null, public_key_jwk_json: JSON.stringify(jwk) };
    this.sessions = new Map();
    this.receipts = new Map();
  }
  prepare(sql) {
    const db = this;
    return { bind(...values) { return { async first() {
      if (!sql.includes("FROM gameplay_identity_login_proof_receipts")) throw new Error("unexpected first query");
      const row = db.receipts.get(values[0]);
      return row ? structuredClone(row) : null;
    } }; } };
  }
  async batch(queries) {
    const priorSessions = new Map(this.sessions);
    const priorReceipts = new Map(this.receipts);
    let priorChanges = 0;
    const results = [];
    try {
      for (const query of queries) {
        const { sql, values } = query;
        let rows = [];
        let changes = 0;
        if (sql.includes("FROM gameplay_identity_auth_actor_bindings b")
            && sql.includes("JOIN gameplay_identity_devices d")
            && sql.includes("SELECT b.issuer,b.actor_id,b.person_id")) {
          const [issuer, actorId] = values;
          if (issuer === this.binding.issuer && actorId === this.binding.actor_id) rows = [{
            issuer: this.binding.issuer, actor_id: this.binding.actor_id, person_id: this.binding.person_id,
            session_epoch: this.actor.session_epoch, actor_epoch: this.actor.actor_epoch,
            actor_revoked_at_ms: this.actor.revoked_at_ms, device_id: this.device.device_id,
            device_person_id: this.device.person_id, device_key_epoch: this.device.device_key_epoch,
            device_revoked_at_ms: this.device.revoked_at_ms, public_key_jwk_json: this.device.public_key_jwk_json,
          }];
        } else if (sql.startsWith("INSERT INTO gameplay_identity_sessions")) {
          const [sessionId, personId, deviceId, apiOrigin, sessionEpoch, actorEpoch,
            deviceKeyEpoch, issuedAtMs, expiresAtMs, issuer, actorId, bindingPersonId,
            expectedSessionEpoch, expectedActorEpoch, expectedDeviceId, expectedDevicePersonId,
            expectedDeviceEpoch, expectedJwkJson, proofId] = values;
          const valid = issuer === this.binding.issuer && actorId === this.binding.actor_id
            && bindingPersonId === this.binding.person_id
            && expectedSessionEpoch === this.actor.session_epoch && expectedActorEpoch === this.actor.actor_epoch
            && this.actor.revoked_at_ms === null && expectedDeviceId === this.device.device_id
            && expectedDevicePersonId === this.device.person_id
            && expectedDeviceEpoch === this.device.device_key_epoch && this.device.revoked_at_ms === null
            && expectedJwkJson === this.device.public_key_jwk_json
            && personId === this.actor.person_id && deviceId === this.device.device_id
            && sessionEpoch === this.actor.session_epoch && actorEpoch === this.actor.actor_epoch
            && deviceKeyEpoch === this.device.device_key_epoch && apiOrigin === ORIGIN
            && expiresAtMs > issuedAtMs && !this.receipts.has(proofId) && !this.sessions.has(sessionId);
          if (valid) {
            this.sessions.set(sessionId, { session_id: sessionId, person_id: personId, device_id: deviceId,
              api_origin: apiOrigin, session_epoch: sessionEpoch, actor_epoch: actorEpoch,
              device_key_epoch: deviceKeyEpoch, issued_at_ms: issuedAtMs, expires_at_ms: expiresAtMs,
              revoked_at_ms: null });
            changes = 1;
          }
        } else if (sql.startsWith("INSERT INTO gameplay_identity_login_proof_receipts")) {
          const [proofId, proofVersion, issuer, audience, actorId, personId, deviceId,
            deviceDigest, issuedAtMs, expiresAtMs, ceremonyId, ceremonyDigest, sessionId, createdAtMs] = values;
          const session = this.sessions.get(sessionId);
          const valid = priorChanges === 1 && session && !this.receipts.has(proofId)
            && ![...this.receipts.values()].some(row => row.session_id === sessionId)
            && session.person_id === personId && session.device_id === deviceId
            && session.revoked_at_ms === null && session.expires_at_ms > createdAtMs
            && this.actor.revoked_at_ms === null && this.device.revoked_at_ms === null
            && session.session_epoch === this.actor.session_epoch
            && session.actor_epoch === this.actor.actor_epoch
            && session.device_key_epoch === this.device.device_key_epoch
            && issuer === this.binding.issuer && actorId === this.binding.actor_id
            && personId === this.binding.person_id && proofVersion === "LOGIN-PROOF-V1"
            && audience === AUDIENCE && /^[0-9a-f]{64}$/u.test(deviceDigest)
            && issuedAtMs <= createdAtMs && expiresAtMs > issuedAtMs
            && /^[0-9a-f]{64}$/u.test(ceremonyDigest) && ceremonyId.length >= 16;
          if (!valid) throw new Error("LOGIN_PROOF_RECEIPT_WITHOUT_CURRENT_SESSION");
          this.receipts.set(proofId, { proof_id: proofId, proof_version: proofVersion, issuer, audience,
            actor_id: actorId, person_id: personId, device_id: deviceId,
            device_public_key_sha256: deviceDigest, issued_at_ms: issuedAtMs,
            expires_at_ms: expiresAtMs, ceremony_id: ceremonyId, ceremony_digest: ceremonyDigest,
            session_id: sessionId, created_at_ms: createdAtMs });
          changes = 1;
        } else if (sql.includes("FROM gameplay_identity_login_proof_receipts")) {
          rows = [...this.receipts.values()].filter(row => row.proof_id === values[0]).map(row => structuredClone(row));
        } else if (sql.includes("FROM gameplay_identity_sessions s")) {
          const [sessionId, personId, deviceId, issuer, actorId] = values;
          const session = this.sessions.get(sessionId);
          if (session && session.person_id === personId && session.device_id === deviceId
              && issuer === this.binding.issuer && actorId === this.binding.actor_id) rows = [{
            ...structuredClone(session), current_session_epoch: this.actor.session_epoch,
            current_actor_epoch: this.actor.actor_epoch, actor_revoked_at_ms: this.actor.revoked_at_ms,
            current_device_key_epoch: this.device.device_key_epoch, device_revoked_at_ms: this.device.revoked_at_ms,
            bound_issuer: this.binding.issuer, bound_actor_id: this.binding.actor_id,
          }];
        } else throw new Error("unexpected SQL");
        priorChanges = changes;
        results.push({ success: true, results: rows, meta: { changes } });
      }
    } catch (error) {
      this.sessions = priorSessions;
      this.receipts = priorReceipts;
      throw error;
    }
    return results;
  }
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
  const gameplay = new MemoryGameplayD1(jwk);
  const gameplayRaw = gameplay;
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
  assert.equal(state.gameplay.sessions.size, 1);
  const retry = await state.composition.finishInvitedLoginV1(input(state.assertionBytes));
  assert.equal(retry.outcome, "already_committed");
  assert.equal(state.gameplayRaw.prepare("SELECT count(*) AS n FROM gameplay_identity_sessions").get().n, 1);
  assert.equal(state.gameplay.receipts.size, 1);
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
  state.gameplay.actor.revoked_at_ms = NOW - 1;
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
