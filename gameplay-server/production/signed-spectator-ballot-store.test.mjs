import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { webcrypto } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { createK1RequestVerifier } from "./k1-request-auth.mjs";
import { createCastVoteRoute } from "./cast-vote-route.mjs";
import { createSignedSpectatorBallotStore, createSignedSpectatorVoteHandler, readSpectatorVoteEligibility } from "./signed-spectator-ballot-store.mjs";
import { createConfiguredGameplayWorker, createGameplayWorker } from "../src/worker.js";

const DESTINATION = "https://vote.example";
const BATTLE_ID = "a12b34cd-1234-4abc-8def-0123456789ab";
const NOW_MS = Date.now();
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

async function signedRequest(identity, battleId, nonce, choice = "A", method = "POST", path = "/v1/battles/" + battleId + "/votes") {
  const body = method === "POST" ? JSON.stringify({ choice }) : undefined;
  const bodySha256 = Array.from(
    new Uint8Array(await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(body ?? ""))),
    byte => byte.toString(16).padStart(2, "0"),
  ).join("");
  const canonical = [
    "K1-SIG-V1",
    method,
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
    method,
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
  const env = { DB: d1, ADMIN_CONTROL_TOKEN: "fixture-token".padEnd(32, "_"), COMMIT_WINDOW_MS: "60000" };
  const read = await worker.fetch(await signedRequest(identity, BATTLE_ID, "synthetic_nonce_read1", "A", "GET"), env);
  assert.equal(read.status, 200);
  assert.equal(read.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await read.json(), { eligible: true });
  assert.equal(rowCount(database, "gameplay_identity_consumed_nonces"), 0);
  const response = await worker.fetch(await signedRequest(identity, BATTLE_ID, "synthetic_nonce_0001"), env);
  const after = await worker.fetch(await signedRequest(identity, BATTLE_ID, "synthetic_nonce_read2", "A", "GET"), env);
  assert.deepEqual(await after.json(), { eligible: false });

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


test("game client asks the real Worker for eligibility and posts exactly one signed vote", async () => {
  const database = openDatabase();
  try {
    const db = new SyntheticD1(database);
    insertBattle(database, BATTLE_ID, NOW_MS + 60_000);
    await addSpectator(database, BATTLE_ID, "spectator-a");
    const identity = await insertIdentity(database, "spectator-a", SESSION_ID);
    const worker = createGameplayWorker({ signedVote: createSignedSpectatorVoteHandler({
      db, expectedDestinationOrigin: DESTINATION, approvedSettings: SETTINGS,
      now: () => NOW_MS, cryptoProvider: webcrypto,
    }) });
    const origin = "https://game.example";
    const env = { DB: db, ALLOWED_ORIGIN: origin, ADMIN_CONTROL_TOKEN: "fixture-token".padEnd(32, "_"),
      COMMIT_WINDOW_MS: "60000" };
    const context = { Game: {}, AbortController };
    runInNewContext(readFileSync(new URL("../../docs/social/social-api.js", import.meta.url), "utf8"), context);
    let sent = [];
    const session = { async signRequest({ method, path, bodyText, sessionId }) {
      assert.equal(sessionId, SESSION_ID);
      assert.ok(["/v1/battles?scope=public", "/v1/battles/" + BATTLE_ID,
        "/v1/battles/" + BATTLE_ID + "/votes"].includes(path));
      const nonce = "synthetic_client_nonce_" + String(sent.length).padStart(3, "0");
      const req = await signedRequest(identity, BATTLE_ID, nonce, bodyText ? JSON.parse(bodyText).choice : "A", method, path);
      return Object.fromEntries([...req.headers].filter(([name]) => name !== "content-type"));
    } };
    const api = context.Game.SocialApi.create({
      apiOrigin: DESTINATION, sessionId: SESSION_ID, session,
      async fetchImpl(url, opts) {
        sent.push(opts.method);
        const headers = new Headers(opts.headers);
        const requested = [...headers.keys()].join(", ");
        const preflight = await worker.fetch(new Request(url, { method: "OPTIONS", headers: {
          Origin: origin, "Access-Control-Request-Method": opts.method, "Access-Control-Request-Headers": requested,
        } }), env);
        assert.equal(preflight.status, 204);
        assert.equal(preflight.headers.get("Access-Control-Allow-Methods"), opts.method);
        headers.set("Origin", origin);
        const response = await worker.fetch(new Request(url, { ...opts, headers }), env);
        assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
        return response;
      },
    });
    const listing = await api.listPublicBattles();
    assert.deepEqual(listing.battles, [{ battleId: BATTLE_ID, phase: "revealed" }]);
    const card = await api.getBattle(listing.battles[0].battleId);
    assert.equal(card.battleId, BATTLE_ID);
    assert.deepEqual(Object.keys(card).sort(), ["battleId", "participantNames", "phase", "vote"]);
    assert.equal(card.vote.eligible, true);
    assert.equal(await api.getVoteEligibility(BATTLE_ID), true);
    const receipt = await api.castVote(BATTLE_ID, "A");
    assert.equal(receipt.choice, "A");
    assert.equal(receipt.replayed, false);
    assert.equal(await api.getVoteEligibility(BATTLE_ID), false);
    assert.deepEqual((await api.getBattle(BATTLE_ID)).vote, { status: "open", eligible: false, myBallot: "A" });
    assert.deepEqual(sent, ["GET", "GET", "GET", "POST", "GET", "GET"]);
    insertPersonIfMissing(database, "viewer-without-access");
    const other = await insertIdentity(database, "viewer-without-access", "synthetic_no_access_session");
    const otherList = await worker.fetch(await signedRequest(other, BATTLE_ID, "synthetic_other_nonce_001",
      "A", "GET", "/v1/battles?scope=public"), env);
    assert.deepEqual(await otherList.json(), { battles: [] });
    const otherCard = await worker.fetch(await signedRequest(other, BATTLE_ID, "synthetic_other_nonce_002",
      "A", "GET", "/v1/battles/" + BATTLE_ID), env);
    assert.equal(otherCard.status, 404);
    assert.equal(rowCount(database, "gameplay_social_ballots"), 1);
  } finally {
    database.close();
  }
});

test("both fighters read the same saved result through their existing game requests", async () => {
  const database = openDatabase();
  try {
    const db = new SyntheticD1(database);
    const lifecycle = globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
    const participants = { A: { id: "fighter-a", role: "citizen" }, B: { id: "fighter-b", role: "citizen" } };
    const selection = { attackColor: "y", defenseColor: "y", attackType: "N", defenseType: "S", role: "citizen" };
    let state = lifecycle.createBattle({ battleId: BATTLE_ID, participants, createdAt: NOW_MS, deadlineAt: NOW_MS + 60_000 }).state;
    for (const { id } of Object.values(participants)) {
      const next = lifecycle.execute(state, { type: "commit", commandId: id + "-command",
        actorId: id, participantId: id, selection, expectedVersion: state.version }, NOW_MS + 1);
      assert.equal(next.ok, true, JSON.stringify(next));
      state = next.state;
    }
    // AUTHORED_TEXT keeps the recognized result pending after reveal, regardless of
    // the synthetic tactical result. If the choices tie, DRAW is the approved trigger.
    const revealed = lifecycle.execute(state, { type: "reveal", commandId: "reveal-command", actorId: "system",
      expectedVersion: state.version }, NOW_MS + 2);
    assert.equal(revealed.ok, true, JSON.stringify(revealed));
    state = revealed.state;
    assert.equal(state.socialOutcome, "PENDING");
    database.prepare("INSERT INTO gameplay_battles VALUES (?, ?, 'tactical_v1', 'revealed', ?, ?, ?)")
      .run(BATTLE_ID, state.version, JSON.stringify(state), NOW_MS, NOW_MS);
    const tokens = { A: "synthetic_fighter_a".padEnd(32, "_"), B: "synthetic_fighter_b".padEnd(32, "_") };
    for (const side of ["A", "B"]) {
      const key = Buffer.from(await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(tokens[side]))).toString("hex");
      database.prepare("INSERT INTO gameplay_battle_capabilities(battle_id, side, participant_id, token_sha256, created_at_ms) VALUES (?,?,?,?,?)")
        .run(BATTLE_ID, side, participants[side].id, key, NOW_MS);
    }
    // Synthetic fixture for the one authoritative persisted result. A writer
    // for the live database is not installed by this test or by the read path.
    database.exec("CREATE TABLE final_result_fixture(battle_id TEXT PRIMARY KEY, version INTEGER, recognizedOutcome TEXT, socialOutcome TEXT)");
    let reads = 0;
    const worker = createGameplayWorker({ async readFinalOutcome({ battleId, version }) {
      reads++;
      return db.prepare("SELECT battle_id AS battleId,version,recognizedOutcome,socialOutcome,'final' AS phase FROM final_result_fixture WHERE battle_id=? AND version=?")
        .bind(battleId, version).first();
    } });
    const request = token => worker.fetch(new Request(DESTINATION + "/v1/battles/" + BATTLE_ID, {
      headers: { Authorization: "Bearer " + token }
    }), { DB: db, ADMIN_CONTROL_TOKEN: "fixture-token".padEnd(32, "_"), COMMIT_WINDOW_MS: "60000" });
    assert.equal((await request("wrong_token".padEnd(32, "_"))).status, 401);
    assert.equal(reads, 0);
    const waiting = await request(tokens.A);
    assert.equal(waiting.status, 200);
    assert.equal((await waiting.json()).recognizedOutcome, "PENDING");
    database.prepare("INSERT INTO final_result_fixture VALUES (?,?,'DRAW','NONE')").run(BATTLE_ID, state.version);
    const a = await (await request(tokens.A)).json();
    const b = await (await request(tokens.B)).json();
    assert.equal(a.phase, "final");
    assert.equal(b.phase, "final");
    assert.equal(a.recognizedOutcome, "DRAW");
    assert.equal(b.recognizedOutcome, "DRAW");
    assert.equal(a.version, b.version);
  } finally {
    database.close();
  }
});

test("the existing server closer preserves a single winner on repeat runs", async () => {
  const database = openDatabase();
  try {
    const db = new SyntheticD1(database);
    const lifecycle = globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
    const participants = { A: { id: "fighter-a", role: "citizen" }, B: { id: "fighter-b", role: "citizen" } };
    const selection = { attackColor: "y", defenseColor: "y", attackType: "N", defenseType: "S", role: "citizen" };
    let state = lifecycle.createBattle({ battleId: BATTLE_ID, participants, createdAt: NOW_MS, deadlineAt: NOW_MS + 60_000 }).state;
    for (const { id } of Object.values(participants)) {
      const next = lifecycle.execute(state, { type: "commit", commandId: id + "-command",
        actorId: id, participantId: id, selection, expectedVersion: state.version }, NOW_MS + 1);
      assert.equal(next.ok, true, JSON.stringify(next));
      state = next.state;
    }
    // AUTHORED_TEXT keeps the recognized result pending after reveal, regardless of
    // the synthetic tactical result. If the choices tie, DRAW is the approved trigger.
    const revealed = lifecycle.execute(state, { type: "reveal", commandId: "reveal-command", actorId: "system",
      expectedVersion: state.version }, NOW_MS + 2);
    assert.equal(revealed.ok, true, JSON.stringify(revealed));
    state = revealed.state;
    assert.equal(state.socialOutcome, "PENDING");
    database.prepare("INSERT INTO gameplay_battles VALUES (?, ?, 'tactical_v1', 'revealed', ?, ?, ?)")
      .run(BATTLE_ID, state.version, JSON.stringify(state), NOW_MS, NOW_MS);
    const tokens = { A: "synthetic_fighter_a".padEnd(32, "_"), B: "synthetic_fighter_b".padEnd(32, "_") };
    for (const side of ["A", "B"]) {
      const key = Buffer.from(await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(tokens[side]))).toString("hex");
      database.prepare("INSERT INTO gameplay_battle_capabilities(battle_id, side, participant_id, token_sha256, created_at_ms) VALUES (?,?,?,?,?)")
        .run(BATTLE_ID, side, participants[side].id, key, NOW_MS);
    }
    for (const side of ["A", "B"]) insertPerson(database, participants[side].id);
    for (const side of ["A", "B"]) {
      database.prepare("INSERT INTO gameplay_battle_persons VALUES (?, ?, ?)")
        .run(BATTLE_ID, side, participants[side].id);
    }
    database.prepare("INSERT INTO gameplay_social_votes (vote_id,battle_id,trigger_reason,status,created_at_ms) VALUES (?,?,'DRAW','open',?)")
      .run("vote-" + BATTLE_ID, BATTLE_ID, NOW_MS);
    await addSpectator(database, BATTLE_ID, "spectator-a");
    const identity = await insertIdentity(database, "spectator-a", SESSION_ID);
    const migration = new URL("../migrations/0011_chat05b_vote_deadlines_and_fill.sql", import.meta.url);
    database.exec(readFileSync(migration, "utf8"));
    for (const migration of ["0012_chat05b_npc_ballot_no_replace.sql", "0013_chat05c_closed_draw_recognition.sql"]) {
      database.exec(readFileSync(new URL("../migrations/" + migration, import.meta.url), "utf8"));
    }
    const voteId = "vote-" + BATTLE_ID;
    let clock = NOW_MS;
    const worker = createConfiguredGameplayWorker(() => clock);
    const env = { DB: db, ADMIN_CONTROL_TOKEN: "fixture-token".padEnd(32, "_"), COMMIT_WINDOW_MS: "60000",
      SOCIAL_VOTE_QUORUM: "3", SOCIAL_VOTE_DURATION_MS: "60000",
      SIGNED_SPECTATOR_VOTES: "enabled", SIGNED_VOTE_API_ORIGIN: DESTINATION,
      SIGNED_VOTE_MAX_CLOCK_SKEW_MS: "60000", SIGNED_VOTE_MAX_BODY_BYTES: "1024" };
    const read = () => database.prepare("SELECT status, human_count, npc_count, final_choice, closed_at_ms FROM gameplay_social_vote_deadlines WHERE vote_id=?").get(voteId);
    const readFighter = async side => {
      const response = await worker.fetch(new Request(DESTINATION + "/v1/battles/" + BATTLE_ID, {
        headers: { Authorization: "Bearer " + tokens[side] },
      }), env);
      assert.equal(response.status, 200);
      return response.json();
    };
    assert.equal((await readFighter("A")).recognizedOutcome, "PENDING");
    assert.equal(rowCount(database, "gameplay_closed_draw_recognition"), 0);
    const requestFor = nonce => signedRequest(identity, BATTLE_ID, nonce, "A", "GET");
    const off = await worker.fetch(await requestFor("synthetic_disabled_gate01"), { ...env, SIGNED_SPECTATOR_VOTES: "" });
    assert.equal(off.status, 401);
    const misconfigured = await worker.fetch(await requestFor("synthetic_misconfig_gate01"), { ...env, SIGNED_VOTE_API_ORIGIN: "" });
    assert.equal(misconfigured.status, 503);
    const priorEligibility = await worker.fetch(await signedRequest(identity, BATTLE_ID,
      "synthetic_legacy_gate_01", "A", "GET"), env);
    assert.equal(priorEligibility.status, 200);
    assert.deepEqual(await priorEligibility.json(), { eligible: false });
    database.prepare("UPDATE gameplay_social_vote_deadlines SET duration_ms=?,deadline_at_ms=?,quorum=3,status='open' WHERE vote_id=?")
      .run(60_000, NOW_MS + 60_000, voteId);
    const posted = await worker.fetch(await signedRequest(identity, BATTLE_ID, "synthetic_close_case_001"), env);
    assert.equal(posted.status, 200);
    assert.equal(rowCount(database, "gameplay_social_ballots"), 1);
    await worker.scheduled({}, env);
    assert.equal(read().status, "open");
    clock = NOW_MS + 60_000;
    await worker.scheduled({}, env);
    const closed = read();
    assert.equal(closed.status, "closed");
    assert.equal(closed.human_count, 1);
    assert.equal(closed.npc_count, 2);
    assert.ok(["A", "B"].includes(closed.final_choice));
    clock += 60_000;
    await worker.scheduled({}, env);
    assert.deepEqual(read(), closed);
    assert.equal(rowCount(database, "gameplay_social_ballots"), 1);
    assert.equal(rowCount(database, "gameplay_social_npc_ballots"), 2);
    assert.equal(rowCount(database, "gameplay_closed_draw_recognition"), 1);
    const [a, b] = await Promise.all([readFighter("A"), readFighter("B")]);
    assert.equal(a.phase, "final");
    assert.equal(b.phase, "final");
    assert.equal(a.recognizedOutcome, closed.final_choice + "_WIN");
    assert.equal(b.recognizedOutcome, a.recognizedOutcome);
    assert.equal(b.socialOutcome, a.socialOutcome);
    assert.equal(a.version, b.version);
  } finally {
    database.close();
  }
});

test("a signed ordinary viewer can vote on a draw without manual spectator admission and read the single closed result", async () => {
  const database = openDatabase();
  try {
    const db = new SyntheticD1(database);
    for (const migration of ["0011_chat05b_vote_deadlines_and_fill.sql", "0012_chat05b_npc_ballot_no_replace.sql",
      "0013_chat05c_closed_draw_recognition.sql"]) {
      database.exec(readFileSync(new URL("../migrations/" + migration, import.meta.url), "utf8"));
    }

    const lifecycle = globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
    const participants = { A: { id: "fighter-a", role: "citizen" }, B: { id: "fighter-b", role: "citizen" } };
    const selection = { attackColor: "y", defenseColor: "y", attackType: "N", defenseType: "S", role: "citizen" };
    let state = lifecycle.createBattle({ battleId: BATTLE_ID, participants, createdAt: NOW_MS, deadlineAt: NOW_MS + 60_000 }).state;
    for (const { id } of Object.values(participants)) {
      const next = lifecycle.execute(state, { type: "commit", commandId: id + "-command",
        actorId: id, participantId: id, selection, expectedVersion: state.version }, NOW_MS + 1);
      assert.equal(next.ok, true, JSON.stringify(next));
      state = next.state;
      insertPerson(database, id);
    }
    assert.equal(state.phase, "committed");
    database.prepare("INSERT INTO gameplay_battles VALUES (?, ?, 'tactical_v1', 'committed', ?, ?, ?)")
      .run(BATTLE_ID, state.version, JSON.stringify(state), NOW_MS, NOW_MS);
    for (const side of ["A", "B"]) database.prepare("INSERT INTO gameplay_battle_persons VALUES (?,?,?)")
      .run(BATTLE_ID, side, participants[side].id);

    const fighterTokens = { A: "synthetic_fighter_a".padEnd(32, "_"), B: "synthetic_fighter_b".padEnd(32, "_") };
    for (const side of ["A", "B"]) {
      const key = Buffer.from(await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(fighterTokens[side]))).toString("hex");
      database.prepare("INSERT INTO gameplay_battle_capabilities(battle_id, side, participant_id, token_sha256, created_at_ms) VALUES (?,?,?,?,?)")
        .run(BATTLE_ID, side, participants[side].id, key, NOW_MS);
    }
    database.exec(`
      CREATE TABLE gameplay_owner_battle_pair (
        singleton INTEGER PRIMARY KEY, a_person TEXT NOT NULL, a_display_name TEXT NOT NULL,
        b_person TEXT NOT NULL, b_display_name TEXT NOT NULL
      );
      CREATE TABLE gameplay_chat_battle_creates (
        battle_id TEXT PRIMARY KEY, actor_id TEXT NOT NULL, opponent_id TEXT NOT NULL,
        created_at_ms INTEGER NOT NULL DEFAULT 0
      );
    `);
    database.prepare("INSERT INTO gameplay_owner_battle_pair VALUES (1,?,?,?,?)")
      .run(participants.A.id, "Файтер А", participants.B.id, "Файтер Б");
    database.prepare("INSERT INTO gameplay_chat_battle_creates(battle_id,actor_id,opponent_id) VALUES (?,?,?)")
      .run(BATTLE_ID, participants.A.id, participants.B.id);

    const viewer = await insertIdentity(database, "signed-viewer", SESSION_ID);
    const fighterSession = await insertIdentity(database, participants.A.id, "synthetic_fighter_session_01");
    let clock = NOW_MS;
    const worker = createConfiguredGameplayWorker(() => clock);
    const origin = "https://game.example";
    const env = { DB: db, ALLOWED_ORIGIN: origin, ADMIN_CONTROL_TOKEN: "fixture-token".padEnd(32, "_"),
      COMMIT_WINDOW_MS: "60000", SOCIAL_VOTE_QUORUM: "7", SOCIAL_VOTE_DURATION_MS: "60000",
      SIGNED_SPECTATOR_VOTES: "enabled", SIGNED_VOTE_API_ORIGIN: DESTINATION,
      SIGNED_VOTE_MAX_CLOCK_SKEW_MS: "180000", SIGNED_VOTE_MAX_BODY_BYTES: "1024" };
    await worker.scheduled({}, env);
    const vote = database.prepare(`SELECT v.vote_id,v.trigger_reason,v.status,d.opened_at_ms,
      d.status AS windowStatus,
      d.duration_ms,d.deadline_at_ms,d.quorum FROM gameplay_social_votes v
      JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?`).get(BATTLE_ID);
    assert.equal(vote.trigger_reason, "DRAW");
    assert.equal(vote.status, "open");
    assert.equal(vote.windowStatus, "open");
    assert.equal(vote.duration_ms, 60_000);
    assert.equal(vote.deadline_at_ms, vote.opened_at_ms + 60_000);
    assert.equal(vote.quorum, 7);
    clock = vote.opened_at_ms;

    let nonceCounter = 0;
    const session = { async signRequest({ method, path, bodyText, sessionId }) {
      assert.equal(sessionId, SESSION_ID);
      const nonce = "synthetic_e2e_nonce_" + String(++nonceCounter).padStart(4, "0");
      const signed = await signedRequest(viewer, BATTLE_ID, nonce,
        bodyText ? JSON.parse(bodyText).choice : "A", method, path);
      return Object.fromEntries([...signed.headers].filter(([name]) => name !== "content-type"));
    } };
    const context = { Game: {}, AbortController };
    runInNewContext(readFileSync(new URL("../../docs/social/social-api.js", import.meta.url), "utf8"), context);
    const api = context.Game.SocialApi.create({
      apiOrigin: DESTINATION,
      sessionId: SESSION_ID,
      session,
      async fetchImpl(url, options) {
        const headers = new Headers(options.headers);
        headers.set("Origin", origin);
        const response = await worker.fetch(new Request(url, { ...options, headers }), env);
        assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
        return response;
      },
    });

    assert.equal(rowCount(database, "gameplay_battle_spectator_capabilities"), 0,
      "no per-battle spectator admission is pre-seeded");
    const listing = await api.listPublicBattles();
    assert.deepEqual(listing.battles, [{ battleId: BATTLE_ID, phase: "revealed" }]);
    assert.equal(rowCount(database, "gameplay_battle_spectator_capabilities", " WHERE person_id=?", [viewer.personId]), 1,
      "the server grants one private capability only after the signed session asks for public draw cards");
    const card = await api.getBattle(BATTLE_ID);
    assert.equal(card.phase, "revealed");
    assert.equal(card.vote.eligible, true);
    assert.deepEqual(await api.getVoteEligibility(BATTLE_ID), true);

    const participantListing = await worker.fetch(await signedRequest(fighterSession, BATTLE_ID,
      "synthetic_participant_directory_01", "A", "GET", "/v1/battles?scope=public"), env);
    assert.deepEqual((await participantListing.json()).battles, []);
    assert.equal(rowCount(database, "gameplay_battle_spectator_capabilities", " WHERE person_id=?", [participants.A.id]), 0,
      "a fighter never receives a spectator capability");
    const participantAttempt = await worker.fetch(await signedRequest(fighterSession, BATTLE_ID,
      "synthetic_participant_vote_001", "A"), env);
    assert.equal(participantAttempt.status, 503);
    assert.equal(rowCount(database, "gameplay_social_ballots"), 0);

    const first = await api.castVote(BATTLE_ID, "A");
    assert.equal(first.choice, "A");
    assert.equal(first.replayed, false);
    const repeat = await worker.fetch(await signedRequest(viewer, BATTLE_ID,
      "synthetic_e2e_repeat_vote", "B"), env);
    assert.equal(repeat.status, 503);
    assert.equal(database.prepare("SELECT choice FROM gameplay_social_ballots WHERE vote_id=? AND person_id=?")
      .get(vote.vote_id, viewer.personId).choice, "A");
    assert.equal(rowCount(database, "gameplay_social_ballots"), 1);

    await worker.scheduled({}, env);
    assert.equal(database.prepare("SELECT status FROM gameplay_social_vote_deadlines WHERE vote_id=?").get(vote.vote_id).status, "open");
    clock = vote.deadline_at_ms;
    await worker.scheduled({}, env);
    const closed = database.prepare("SELECT status,human_count,npc_count,count_a,count_b,final_choice FROM gameplay_social_vote_deadlines WHERE vote_id=?")
      .get(vote.vote_id);
    assert.equal(closed.status, "closed");
    assert.equal(closed.human_count, 1);
    assert.equal(closed.npc_count, 6);
    assert.equal(closed.count_a + closed.count_b, 7);
    assert.equal(rowCount(database, "gameplay_closed_draw_recognition", " WHERE battle_id=?", [BATTLE_ID]), 1);

    const [fighterA, fighterB, viewerResult] = await Promise.all([
      (async () => (await worker.fetch(new Request(DESTINATION + "/v1/battles/" + BATTLE_ID,
        { headers: { Authorization: "Bearer " + fighterTokens.A } }), env)).json())(),
      (async () => (await worker.fetch(new Request(DESTINATION + "/v1/battles/" + BATTLE_ID,
        { headers: { Authorization: "Bearer " + fighterTokens.B } }), env)).json())(),
      api.listPublicBattles(),
    ]);
    assert.equal(fighterA.phase, "final");
    assert.equal(fighterB.phase, "final");
    assert.equal(fighterA.recognizedOutcome, closed.final_choice + "_WIN");
    assert.equal(fighterB.recognizedOutcome, fighterA.recognizedOutcome);
    assert.equal(fighterB.socialOutcome, fighterA.socialOutcome);
    assert.deepEqual(viewerResult.battles, []);
    assert.deepEqual(viewerResult.chatResult, {
      battleId: BATTLE_ID,
      winnerName: closed.final_choice === "A" ? "Файтер А" : "Файтер Б",
      winnerVotes: Math.max(closed.count_a, closed.count_b),
      otherVotes: Math.min(closed.count_a, closed.count_b),
    });
    assert.equal(rowCount(database, "gameplay_social_ballots"), 1);
  } finally {
    database.close();
  }
});

test("newly revealed draw opens its voting window in the same transition", async () => {
  const database = openDatabase();
  try {
    const db = new SyntheticD1(database);
    database.exec(readFileSync(new URL("../migrations/0011_chat05b_vote_deadlines_and_fill.sql", import.meta.url), "utf8"));
    const lifecycle = globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
    const participants = { A: { id: "new-fighter-a", role: "citizen" }, B: { id: "new-fighter-b", role: "citizen" } };
    const selection = { attackColor: "y", defenseColor: "y", attackType: "N", defenseType: "S", role: "citizen" };
    const at = Date.now();
    let state = lifecycle.createBattle({ battleId: BATTLE_ID, participants, createdAt: at, deadlineAt: at + 5000 }).state;
    for (const { id } of Object.values(participants)) {
      const next = lifecycle.execute(state, { type: "commit", commandId: id + "-cmd", actorId: id,
        participantId: id, selection, expectedVersion: state.version }, at);
      assert.equal(next.ok, true);
      state = next.state;
      insertPerson(database, id);
    }
    assert.equal(state.phase, "committed");
    database.prepare("INSERT INTO gameplay_battles VALUES (?, ?, 'tactical_v1', 'committed', ?, ?, ?)")
      .run(BATTLE_ID, state.version, JSON.stringify(state), at, at);
    for (const side of ["A", "B"]) database.prepare("INSERT INTO gameplay_battle_persons VALUES (?,?,?)")
      .run(BATTLE_ID, side, participants[side].id);
    const worker = createGameplayWorker({ voteClosure: { db, now: () => at } });
    const env = { DB: db, ADMIN_CONTROL_TOKEN: "fixture-token".padEnd(32, "_"),
      COMMIT_WINDOW_MS: "60000", SOCIAL_VOTE_QUORUM: "3", SOCIAL_VOTE_DURATION_MS: "60000" };
    await worker.scheduled({}, env);
    const row = database.prepare("SELECT v.created_at_ms,d.opened_at_ms,d.deadline_at_ms,d.status FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?").get(BATTLE_ID);
    assert.equal(row?.status, "open");
    assert.equal(row.created_at_ms, row.opened_at_ms);
    assert.equal(row.deadline_at_ms - row.opened_at_ms, 60000);
    await worker.scheduled({}, env);
    assert.equal(rowCount(database, "gameplay_social_vote_deadlines"), 1);
  } finally { database.close(); }
});

test("signed vote routing does not require legacy admin settings", async () => {
  const origin = "https://game.example";
  const votePath = `/v1/battles/${BATTLE_ID}/votes`;
  let calls = 0;
  const worker = createGameplayWorker({
    signedVote: async () => {
      calls += 1;
      return new Response(null, { status: 202 });
    },
  });
  const env = { ALLOWED_ORIGIN: origin };
  const send = (path, method, headers) =>
    worker.fetch(new Request(DESTINATION + path, { method, headers }), env);
  const signed = { origin, "session-id": SESSION_ID };
  const result = await send(votePath, "POST", signed);
  assert.equal(result.status, 202);
  assert.equal(result.headers.get("access-control-allow-origin"), origin);
  assert.equal((await send(votePath, "OPTIONS", {
    origin,
    "access-control-request-method": "POST",
    "access-control-request-headers": "content-type, session-id, signature",
  })).status, 204);
  const foreign = await send(votePath, "POST", { ...signed, origin: "https://other.example" });
  assert.equal(foreign.status, 403);
  assert.equal(foreign.headers.get("access-control-allow-origin"), null);
  assert.equal((await send(votePath, "POST", { origin })).status, 500);
  assert.equal((await send("/v1/admin/battles", "POST", signed)).status, 500);
  assert.equal(calls, 1);
});
