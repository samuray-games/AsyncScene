import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { webcrypto } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { createK1RequestVerifier } from "./k1-request-auth.mjs";
import { createCastVoteRoute } from "./cast-vote-route.mjs";
import { createSignedSpectatorBallotStore, createSignedSpectatorVoteHandler, readSpectatorVoteEligibility } from "./signed-spectator-ballot-store.mjs";
import { createGameplayWorker } from "../src/worker.js";

const DESTINATION = "https://vote.example";
const BATTLE_ID = "a12b34cd-1234-4abc-8def-0123456789ab";
const NOW_MS = 1_800_000_000_000;
const SESSION_ID = "synthetic_session_id_01";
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
    this.reportZeroChangesAtIndex = null;
  }

  prepare(sql) {
    const database = this.database;
    const bound = values => {
      const statement = database.prepare(sql);
      return {
        bind(...nextValues) {
          return bound(nextValues);
        },
        run() {
          const result = statement.run(...values);
          return { success: true, meta: { changes: Number(result.changes) } };
        },
        first() {
          return statement.get(...values) ?? null;
        },
        all() {
          return { success: true, results: statement.all(...values) };
        },
      };
    };
    return { bind: (...values) => bound(values) };
  }

  async batch(statements) {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const results = [];
      for (let index = 0; index < statements.length; index++) {
        if (this.failAtIndex === index) {
          this.failAtIndex = null;
          throw new Error("synthetic batch interruption");
        }
        const result = statements[index].run();
        if (this.reportZeroChangesAtIndex === index) {
          this.reportZeroChangesAtIndex = null;
          result.meta.changes = 0;
        }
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
    const path = new URL("../migrations/" + migration, import.meta.url);
    database.exec(readFileSync(path, "utf8"));
  }
  database.exec(`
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
    CREATE TABLE gameplay_identity_effect_batch_guards (
      session_id TEXT NOT NULL,
      nonce TEXT NOT NULL,
      PRIMARY KEY (session_id, nonce)
    );
    CREATE TRIGGER synthetic_nonce_current_state_guard
    BEFORE INSERT ON gameplay_identity_consumed_nonces
    WHEN NOT EXISTS (
      SELECT 1
      FROM gameplay_identity_sessions AS s
      JOIN gameplay_identity_actor_security AS a ON a.person_id = s.person_id
      JOIN gameplay_identity_devices AS d
        ON d.person_id = s.person_id AND d.device_id = s.device_id
      WHERE s.session_id = NEW.session_id
        AND s.person_id = NEW.person_id
        AND s.api_origin = NEW.destination_origin
        AND s.revoked_at_ms IS NULL
        AND a.revoked_at_ms IS NULL
        AND d.revoked_at_ms IS NULL
        AND s.expires_at_ms > NEW.verified_at_ms
        AND s.session_epoch = NEW.session_epoch
        AND a.session_epoch = NEW.session_epoch
        AND s.actor_epoch = NEW.actor_epoch
        AND a.actor_epoch = NEW.actor_epoch
        AND s.device_key_epoch = NEW.device_key_epoch
        AND d.device_key_epoch = NEW.device_key_epoch
        AND NEW.expires_at_ms = NEW.signature_timestamp_ms + NEW.max_clock_skew_ms
        AND abs(NEW.verified_at_ms - NEW.signature_timestamp_ms) <= NEW.max_clock_skew_ms
    )
    BEGIN
      SELECT RAISE(ABORT, 'SYNTHETIC_K1_CURRENT_STATE_REJECTED');
    END;
    CREATE TRIGGER synthetic_effect_must_change_one_row
    BEFORE INSERT ON gameplay_identity_effect_batch_guards
    WHEN changes() != 1
    BEGIN
      SELECT RAISE(ABORT, 'SYNTHETIC_EFFECT_MUST_CHANGE_ONE_ROW');
    END;
  `);
  return database;
}

function insertPerson(database, personId) {
  database.prepare("INSERT INTO gameplay_persons(person_id, created_at_ms) VALUES (?, ?)").run(personId, NOW_MS);
}

function insertPersonIfMissing(database, personId) {
  if (!database.prepare("SELECT 1 FROM gameplay_persons WHERE person_id = ?").get(personId)) {
    insertPerson(database, personId);
  }
}

function insertBattle(database, battleId, deadlineAt) {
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

async function insertIdentity(database, personId, sessionId) {
  const keyPair = await webcrypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const publicJwk = await webcrypto.subtle.exportKey("jwk", keyPair.publicKey);
  insertPersonIfMissing(database, personId);
  database.prepare(
    "INSERT INTO gameplay_identity_sessions VALUES (?, ?, ?, ?, 1, 1, 1, ?, NULL)",
  ).run(sessionId, personId, DESTINATION, "synthetic-device", NOW_MS + 120_000);
  database.prepare(
    "INSERT INTO gameplay_identity_actor_security VALUES (?, 1, 1, NULL)",
  ).run(personId);
  database.prepare(
    "INSERT INTO gameplay_identity_devices VALUES (?, 'synthetic-device', 1, NULL, ?)",
  ).run(personId, JSON.stringify(publicJwk));
  return { keyPair, publicJwk, sessionId, personId };
}

function makeTrustedSession(identity) {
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
      sessionId === identity.sessionId ? makeTrustedSession(identity) : null,
    now: () => NOW_MS,
    cryptoProvider: webcrypto,
  });
  const voteTransaction = createSignedSpectatorBallotStore({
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
  const bodySha256 = Array.from(
    new Uint8Array(await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(body))),
    byte => byte.toString(16).padStart(2, "0"),
  ).join("");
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
    identity.keyPair.privateKey,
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

async function addSpectator(database, battleId, personId) {
  insertPersonIfMissing(database, personId);
  const tokenHash = await webcrypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode("synthetic capability " + personId),
  );
  const hex = Array.from(new Uint8Array(tokenHash), byte => byte.toString(16).padStart(2, "0")).join("");
  database.prepare(
    "INSERT INTO gameplay_battle_spectator_capabilities (battle_id,person_id,token_sha256,created_at_ms,status,generation) VALUES (?,?,?,?,'active',1)",
  ).run(battleId, personId, hex, NOW_MS);
}

function rowCount(database, table, where = "", values = []) {
  return database.prepare("SELECT COUNT(*) AS count FROM " + table + where).get(...values).count;
}

test("actual signed route commits one valid spectator ballot with its nonce", async () => {
  const database = openDatabase();
  const d1 = new SyntheticD1(database);
  insertBattle(database, BATTLE_ID, NOW_MS + 60_000);
  await addSpectator(database, BATTLE_ID, "spectator-a");
  const identity = await insertIdentity(database, "spectator-a", SESSION_ID);
  const eligible = (actorId, nowMs = NOW_MS) => readSpectatorVoteEligibility(d1, { battleId: BATTLE_ID, actorId, nowMs });
  assert.equal(await eligible("spectator-a"), true);
  assert.equal(await eligible("participant-a"), false);
  assert.equal(await eligible("not-admitted"), false);
  assert.equal(await eligible("spectator-a", NOW_MS + 60_000), false);
  assert.equal(rowCount(database, "gameplay_identity_consumed_nonces"), 0);
  const signedVote = createSignedSpectatorVoteHandler({ db: d1, expectedDestinationOrigin: DESTINATION,
    approvedSettings: SETTINGS, now: () => NOW_MS, cryptoProvider: webcrypto });
  const worker = createGameplayWorker({ signedVote });
  const response = await worker.fetch(await signedRequest(identity, BATTLE_ID, "synthetic_nonce_0001"),
    { DB: d1, ADMIN_CONTROL_TOKEN: "fixture-token".padEnd(32, "_"), COMMIT_WINDOW_MS: "60000" });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { choice: "A", replayed: false });
  assert.equal(await eligible("spectator-a"), false);
  assert.equal(rowCount(database, "gameplay_social_ballots"), 1);
  assert.equal(rowCount(database, "gameplay_social_ballots", " WHERE person_id = ?", ["spectator-a"]), 1);
  assert.equal(rowCount(database, "gameplay_identity_consumed_nonces"), 1);
  assert.equal(rowCount(database, "gameplay_identity_effect_batch_guards"), 0);
  database.close();
});

test("an unconfirmed ballot effect fails closed after an otherwise successful D1 batch", async () => {
  const database = openDatabase();
  const d1 = new SyntheticD1(database);
  insertBattle(database, BATTLE_ID, NOW_MS + 60_000);
  await addSpectator(database, BATTLE_ID, "spectator-a");
  const identity = await insertIdentity(database, "spectator-a", SESSION_ID);
  const handler = makeHandler(database, d1, identity);

  // Model a successful atomic batch whose returned effect metadata does not
  // confirm the ballot count. The batch did commit; this test makes no
  // rollback claim and requires the route to avoid reporting false success.
  d1.reportZeroChangesAtIndex = 1;
  const response = await handler(await signedRequest(identity, BATTLE_ID, "synthetic_nonce_unconfirmed"));

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "COMMIT_REJECTED" });
  assert.equal(rowCount(database, "gameplay_social_ballots"), 1);
  assert.equal(rowCount(database, "gameplay_identity_consumed_nonces"), 1);
  assert.equal(rowCount(database, "gameplay_identity_effect_batch_guards"), 0);
  database.close();
});

test("a duplicate cannot overwrite a ballot or consume a second nonce", async () => {
  const database = openDatabase();
  const d1 = new SyntheticD1(database);
  insertBattle(database, BATTLE_ID, NOW_MS + 60_000);
  await addSpectator(database, BATTLE_ID, "spectator-a");
  const identity = await insertIdentity(database, "spectator-a", SESSION_ID);
  const handler = makeHandler(database, d1, identity);
  const first = await handler(await signedRequest(identity, BATTLE_ID, "synthetic_nonce_0001", "A"));
  const duplicate = await handler(await signedRequest(identity, BATTLE_ID, "synthetic_nonce_0002", "B"));

  assert.equal(first.status, 200);
  assert.equal(duplicate.status, 503);
  assert.deepEqual(await duplicate.json(), { error: "COMMIT_REJECTED" });
  assert.equal(database.prepare("SELECT choice FROM gameplay_social_ballots").get().choice, "A");
  assert.equal(rowCount(database, "gameplay_social_ballots"), 1);
  assert.equal(rowCount(database, "gameplay_identity_consumed_nonces"), 1);
  database.close();
});

test("a vote at or after the trusted battle deadline is rejected without a ballot", async () => {
  const database = openDatabase();
  const d1 = new SyntheticD1(database);
  insertBattle(database, BATTLE_ID, NOW_MS);
  await addSpectator(database, BATTLE_ID, "spectator-a");
  const identity = await insertIdentity(database, "spectator-a", SESSION_ID);
  const handler = makeHandler(database, d1, identity);
  const response = await handler(await signedRequest(identity, BATTLE_ID, "synthetic_nonce_0003"));

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "COMMIT_REJECTED" });
  assert.equal(rowCount(database, "gameplay_social_ballots"), 0);
  assert.equal(rowCount(database, "gameplay_identity_consumed_nonces"), 0);
  database.close();
});

test("a participant cannot vote even if a synthetic active spectator capability exists", async () => {
  const database = openDatabase();
  const d1 = new SyntheticD1(database);
  insertBattle(database, BATTLE_ID, NOW_MS + 60_000);
  await addSpectator(database, BATTLE_ID, "participant-a");
  const identity = await insertIdentity(database, "participant-a", SESSION_ID);
  const handler = makeHandler(database, d1, identity);
  const response = await handler(await signedRequest(identity, BATTLE_ID, "synthetic_nonce_0004"));

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "COMMIT_REJECTED" });
  assert.equal(rowCount(database, "gameplay_social_ballots"), 0);
  assert.equal(rowCount(database, "gameplay_identity_consumed_nonces"), 0);
  database.close();
});

test("a batch failure after the insert rolls back both ballot and nonce", async () => {
  const database = openDatabase();
  const d1 = new SyntheticD1(database);
  insertBattle(database, BATTLE_ID, NOW_MS + 60_000);
  await addSpectator(database, BATTLE_ID, "spectator-a");
  const identity = await insertIdentity(database, "spectator-a", SESSION_ID);
  const handler = makeHandler(database, d1, identity);
  d1.failAtIndex = 3;
  const response = await handler(await signedRequest(identity, BATTLE_ID, "synthetic_nonce_0005"));

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "COMMIT_REJECTED" });
  assert.equal(rowCount(database, "gameplay_social_ballots"), 0);
  assert.equal(rowCount(database, "gameplay_identity_consumed_nonces"), 0);
  assert.equal(rowCount(database, "gameplay_identity_effect_batch_guards"), 0);
  database.close();
});
