import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { createHash, webcrypto } from "node:crypto";
import { createCastVoteRoute } from "./cast-vote-route.mjs";
import { createCanonicalSignedVotePort } from "./canonical-signed-vote-port.mjs";
import { createK1RequestVerifier } from "./k1-request-auth.mjs";

const DESTINATION = "https://vote.example.test";
const BATTLE_ID = "a12b34cd-1234-4abc-8def-0123456789ab";
const SESSION_ID = "synthetic_session_0001";
const NOW_MS = 1_800_000_000_000;
const SETTINGS = Object.freeze({ maxClockSkewMs: 60_000, maxBodyBytes: 1_024 });
const MIGRATIONS = Object.freeze([
  "0001_tactical_state.sql",
  "0002_battle_capabilities.sql",
  "0003_idempotent_battle_creation.sql",
  "0004_capability_generation.sql",
  "0005_participant_transition_fence.sql",
  "0006_creation_recovery_lifecycle.sql",
  "0007_capability_operator_lifecycle.sql",
  "0008_chat05a_people_and_votes.sql",
  "0009_chat05a_authored_text_commits.sql",
  "0010_chat05a_authored_vote_triggers.sql",
]);

class SyntheticD1 {
  constructor(database) {
    this.database = database;
    this.failAtIndex = null;
    this.beforeBatch = null;
  }

  prepare(sql) {
    const database = this.database;
    const bound = values => ({
      bind(...nextValues) {
        return bound(nextValues);
      },
      run() {
        const result = database.prepare(sql).run(...values);
        return { success: true, meta: { changes: Number(result.changes) } };
      },
      first() {
        return database.prepare(sql).get(...values) ?? null;
      },
      all() {
        return { success: true, results: database.prepare(sql).all(...values) };
      },
    });
    return { bind: (...values) => bound(values) };
  }

  async batch(statements) {
    if (this.beforeBatch) {
      const beforeBatch = this.beforeBatch;
      this.beforeBatch = null;
      beforeBatch(this.database);
    }
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const results = [];
      for (let index = 0; index < statements.length; index++) {
        if (this.failAtIndex === index) {
          this.failAtIndex = null;
          throw new Error("synthetic batch interruption");
        }
        const result = statements[index].run();
        results.push(result);
      }
      this.database.exec("COMMIT");
      return results;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }
}

function openDatabase() {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON");
  for (const migration of MIGRATIONS) {
    database.exec(readFileSync(new URL("../migrations/" + migration, import.meta.url), "utf8"));
  }

  // Synthetic identity/session fixture; the unnumbered source schema is not applied.
  database.exec(`
    CREATE TABLE gameplay_identity_actor_security (
      person_id TEXT PRIMARY KEY REFERENCES gameplay_persons(person_id),
      session_epoch INTEGER NOT NULL,
      actor_epoch INTEGER NOT NULL,
      revoked_at_ms INTEGER
    );
    CREATE TABLE gameplay_identity_devices (
      person_id TEXT NOT NULL REFERENCES gameplay_persons(person_id),
      device_id TEXT NOT NULL,
      device_key_epoch INTEGER NOT NULL,
      revoked_at_ms INTEGER,
      public_key_jwk_json TEXT NOT NULL,
      PRIMARY KEY (person_id, device_id)
    );
    CREATE TABLE gameplay_identity_sessions (
      session_id TEXT PRIMARY KEY,
      person_id TEXT NOT NULL REFERENCES gameplay_persons(person_id),
      api_origin TEXT NOT NULL,
      device_id TEXT NOT NULL,
      session_epoch INTEGER NOT NULL,
      actor_epoch INTEGER NOT NULL,
      device_key_epoch INTEGER NOT NULL,
      expires_at_ms INTEGER NOT NULL,
      revoked_at_ms INTEGER
    );
    CREATE TABLE gameplay_identity_consumed_nonces (
      session_id TEXT NOT NULL,
      person_id TEXT NOT NULL,
      nonce TEXT NOT NULL,
      request_method TEXT NOT NULL,
      request_path TEXT NOT NULL,
      destination_origin TEXT NOT NULL,
      body_sha256 TEXT NOT NULL,
      signature_timestamp_ms INTEGER NOT NULL,
      verified_at_ms INTEGER NOT NULL,
      max_clock_skew_ms INTEGER NOT NULL,
      expires_at_ms INTEGER NOT NULL,
      session_epoch INTEGER NOT NULL,
      actor_epoch INTEGER NOT NULL,
      device_key_epoch INTEGER NOT NULL,
      PRIMARY KEY (session_id, nonce)
    );
    CREATE TRIGGER synthetic_nonce_authority_guard
    BEFORE INSERT ON gameplay_identity_consumed_nonces
    WHEN NOT EXISTS (
      SELECT 1
      FROM gameplay_identity_sessions s
      JOIN gameplay_identity_actor_security a ON a.person_id = s.person_id
      JOIN gameplay_identity_devices d
        ON d.person_id = s.person_id AND d.device_id = s.device_id
      WHERE s.session_id = NEW.session_id
        AND s.person_id = NEW.person_id
        AND s.api_origin = NEW.destination_origin
        AND s.revoked_at_ms IS NULL AND a.revoked_at_ms IS NULL AND d.revoked_at_ms IS NULL
        AND s.expires_at_ms > NEW.verified_at_ms
        AND s.session_epoch = a.session_epoch AND s.session_epoch = NEW.session_epoch
        AND s.actor_epoch = a.actor_epoch AND s.actor_epoch = NEW.actor_epoch
        AND s.device_key_epoch = d.device_key_epoch AND s.device_key_epoch = NEW.device_key_epoch
        AND NEW.expires_at_ms = NEW.signature_timestamp_ms + NEW.max_clock_skew_ms
        AND abs(NEW.verified_at_ms - NEW.signature_timestamp_ms) <= NEW.max_clock_skew_ms
    )
    BEGIN SELECT RAISE(ABORT, 'SYNTHETIC_K1_AUTHORITY_CHANGED'); END;
    CREATE TABLE gameplay_identity_effect_batch_guards (
      session_id TEXT NOT NULL,
      nonce TEXT NOT NULL,
      PRIMARY KEY (session_id, nonce)
    );
    CREATE TRIGGER synthetic_effect_guard
    BEFORE INSERT ON gameplay_identity_effect_batch_guards
    WHEN changes() <> 1
    BEGIN SELECT RAISE(ABORT, 'SYNTHETIC_EFFECT_NOT_APPLIED'); END;
  `);
  return database;
}

function insertPerson(database, personId) {
  database.prepare(
    "INSERT INTO gameplay_persons(person_id, created_at_ms) VALUES (?, ?)",
  ).run(personId, NOW_MS);
}

function insertBattle(database, battleId, deadlineAt = NOW_MS + 60_000) {
  const state = {
    battleId,
    phase: "revealed",
    mechanicalOutcome: "DRAW",
    socialVoteTrigger: "DRAW",
    socialOutcome: "PENDING",
    recognizedOutcome: "PENDING",
    deadlineAt,
  };
  database.prepare(
    "INSERT INTO gameplay_battles VALUES (?, 0, 'tactical_v1', 'revealed', ?, ?, ?)",
  ).run(battleId, JSON.stringify(state), NOW_MS, NOW_MS);

  for (const personId of ["participant-a", "participant-b"]) insertPerson(database, personId);
  database.prepare("INSERT INTO gameplay_battle_persons VALUES (?, 'A', 'participant-a')").run(battleId);
  database.prepare("INSERT INTO gameplay_battle_persons VALUES (?, 'B', 'participant-b')").run(battleId);
  database.prepare(
    "INSERT INTO gameplay_social_votes (vote_id,battle_id,trigger_reason,status,created_at_ms) VALUES (?,?,'DRAW','open',?)",
  ).run("vote-" + battleId, battleId, NOW_MS);
}

async function addSpectator(database, battleId, personId, status = "active") {
  if (!database.prepare("SELECT 1 FROM gameplay_persons WHERE person_id=?").get(personId)) {
    insertPerson(database, personId);
  }
  const digest = createHash("sha256").update("synthetic capability " + personId).digest("hex");
  database.prepare(
    "INSERT INTO gameplay_battle_spectator_capabilities " +
      "(battle_id,person_id,token_sha256,created_at_ms,status,generation) VALUES (?,?,?,?,?,1)",
  ).run(battleId, personId, digest, NOW_MS, status);
}

async function addIdentity(database, personId, sessionId = SESSION_ID) {
  if (!database.prepare("SELECT 1 FROM gameplay_persons WHERE person_id=?").get(personId)) {
    insertPerson(database, personId);
  }
  const pair = await webcrypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const publicJwk = await webcrypto.subtle.exportKey("jwk", pair.publicKey);
  database.prepare(
    "INSERT INTO gameplay_identity_actor_security VALUES (?,1,1,NULL)",
  ).run(personId);
  database.prepare(
    "INSERT INTO gameplay_identity_devices VALUES (?, 'synthetic-device',1,NULL,?)",
  ).run(personId, JSON.stringify(publicJwk));
  database.prepare(
    "INSERT INTO gameplay_identity_sessions VALUES (?, ?, ?, 'synthetic-device',1,1,1,?,NULL)",
  ).run(sessionId, personId, DESTINATION, NOW_MS + 120_000);
  return { pair, publicJwk, personId, sessionId };
}

function trustedSession(identity) {
  return {
    sessionId: identity.sessionId,
    active: true,
    revokedAt: null,
    apiOrigin: DESTINATION,
    actorId: identity.personId,
    expiresAtMs: NOW_MS + 120_000,
    sessionEpoch: 1,
    currentSessionEpoch: 1,
    actorEpoch: 1,
    currentActorEpoch: 1,
    deviceKeyEpoch: 1,
    currentDeviceKeyEpoch: 1,
    devicePublicKeyJwk: identity.publicJwk,
  };
}

function makeHandler(database, d1, identity, battleId = BATTLE_ID) {
  const path = "/v1/battles/" + battleId + "/votes";
  const verifyProof = createK1RequestVerifier({
    expectedDestinationOrigin: DESTINATION,
    expectedMethod: "POST",
    expectedPath: path,
    approvedSettings: SETTINGS,
    resolveTrustedSession: async sessionId =>
      sessionId === identity.sessionId ? trustedSession(identity) : null,
    now: () => NOW_MS,
    cryptoProvider: webcrypto,
  });
  const voteTransaction = createCanonicalSignedVotePort({
    db: d1,
    expectedDestinationOrigin: DESTINATION,
    approvedSettings: SETTINGS,
    now: () => NOW_MS,
    cryptoProvider: webcrypto,
  });
  return createCastVoteRoute({
    expectedDestinationOrigin: DESTINATION,
    verifyProof,
    voteTransaction,
    cryptoProvider: webcrypto,
  });
}

async function signedRequest(identity, battleId, nonce, choice = "A") {
  const path = "/v1/battles/" + battleId + "/votes";
  const body = JSON.stringify({ choice });
  const bodySha256 = createHash("sha256").update(body).digest("hex");
  const canonical = [
    "K1-SIG-V1",
    "POST",
    path,
    bodySha256,
    nonce,
    String(NOW_MS),
    identity.sessionId,
  ].join("\n");
  const signature = await webcrypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    identity.pair.privateKey,
    new TextEncoder().encode(canonical),
  );
  return new Request(DESTINATION + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Session-Id": identity.sessionId,
      "Signature-Nonce": nonce,
      "Signature-Timestamp": String(NOW_MS),
      Signature: Buffer.from(signature).toString("base64url"),
    },
    body,
  });
}

function rowCount(database, table, where = "", values = []) {
  return database.prepare("SELECT COUNT(*) AS count FROM " + table + where).get(...values).count;
}

test("signed K1 route atomically commits one eligible ballot and consumes its nonce", async () => {
  const database = openDatabase();
  const d1 = new SyntheticD1(database);
  insertBattle(database, BATTLE_ID);
  await addSpectator(database, BATTLE_ID, "spectator-a");
  const identity = await addIdentity(database, "spectator-a");
  const handler = makeHandler(database, d1, identity);

  const response = await handler(await signedRequest(identity, BATTLE_ID, "synthetic_nonce_0001"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { choice: "A", replayed: false });
  assert.equal(rowCount(database, "gameplay_social_ballots"), 1);
  assert.equal(rowCount(database, "gameplay_identity_consumed_nonces"), 1);

  const ballot = database.prepare(
    "SELECT person_id, choice FROM gameplay_social_ballots WHERE vote_id=?",
  ).get("vote-" + BATTLE_ID);
  assert.deepEqual({ ...ballot }, { person_id: "spectator-a", choice: "A" });
});

test("retries cannot create a second ballot: nonce replay and fresh-nonce duplicate both roll back", async () => {
  const database = openDatabase();
  const d1 = new SyntheticD1(database);
  insertBattle(database, BATTLE_ID);
  await addSpectator(database, BATTLE_ID, "spectator-a");
  const identity = await addIdentity(database, "spectator-a");
  const handler = makeHandler(database, d1, identity);

  assert.equal(
    (await handler(await signedRequest(identity, BATTLE_ID, "synthetic_nonce_0001"))).status,
    200,
  );
  assert.notEqual(
    (await handler(await signedRequest(identity, BATTLE_ID, "synthetic_nonce_0001"))).status,
    200,
  );
  assert.notEqual(
    (await handler(await signedRequest(identity, BATTLE_ID, "synthetic_nonce_0002"))).status,
    200,
  );

  assert.equal(rowCount(database, "gameplay_social_ballots"), 1);
  assert.equal(rowCount(database, "gameplay_identity_consumed_nonces"), 1);
});

test("non-eligible identity cannot persist a ballot or consume its nonce", async () => {
  const database = openDatabase();
  const d1 = new SyntheticD1(database);
  insertBattle(database, BATTLE_ID);
  const identity = await addIdentity(database, "not-a-spectator");
  const handler = makeHandler(database, d1, identity);

  const response = await handler(await signedRequest(identity, BATTLE_ID, "synthetic_nonce_0001"));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "COMMIT_REJECTED" });
  assert.equal(rowCount(database, "gameplay_social_ballots"), 0);
  assert.equal(rowCount(database, "gameplay_identity_consumed_nonces"), 0);
});

test("closed vote window rejects without a durable ballot", async () => {
  const database = openDatabase();
  const d1 = new SyntheticD1(database);
  insertBattle(database, BATTLE_ID, NOW_MS);
  await addSpectator(database, BATTLE_ID, "spectator-a");
  const identity = await addIdentity(database, "spectator-a");
  const handler = makeHandler(database, d1, identity);

  const response = await handler(await signedRequest(identity, BATTLE_ID, "synthetic_nonce_0001"));
  assert.notEqual(response.status, 200);
  assert.equal(rowCount(database, "gameplay_social_ballots"), 0);
  assert.equal(rowCount(database, "gameplay_identity_consumed_nonces"), 0);
});

test("revocation between proof verification and transaction blocks nonce and ballot", async () => {
  const database = openDatabase();
  const d1 = new SyntheticD1(database);
  insertBattle(database, BATTLE_ID);
  await addSpectator(database, BATTLE_ID, "spectator-a");
  const identity = await addIdentity(database, "spectator-a");
  const handler = makeHandler(database, d1, identity);

  d1.beforeBatch = database => {
    database.prepare(
      "UPDATE gameplay_identity_actor_security SET revoked_at_ms=? WHERE person_id=?",
    ).run(NOW_MS, identity.personId);
  };
  const response = await handler(await signedRequest(identity, BATTLE_ID, "synthetic_nonce_0001"));

  assert.notEqual(response.status, 200);
  assert.equal(rowCount(database, "gameplay_social_ballots"), 0);
  assert.equal(rowCount(database, "gameplay_identity_consumed_nonces"), 0);
  assert.equal(
    database.prepare("SELECT revoked_at_ms FROM gameplay_identity_actor_security WHERE person_id=?")
      .get(identity.personId).revoked_at_ms,
    NOW_MS,
  );
});
