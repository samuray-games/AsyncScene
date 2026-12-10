import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { webcrypto } from "node:crypto";
import { createOwnSpectatorBallotRead } from "./own-spectator-ballot-read.mjs";

const DESTINATION = "https://vote.example";
const BATTLE_A = "a12b34cd-1234-4abc-8def-0123456789ab";
const BATTLE_B = "b12b34cd-1234-4abc-8def-0123456789ab";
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

function openFixtureDatabase() {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON");
  for (const migration of MIGRATIONS) {
    database.exec(readFileSync(new URL("../migrations/" + migration, import.meta.url), "utf8"));
  }
  database.exec(readFileSync(new URL("./identity-session-schema.sql", import.meta.url), "utf8"));
  return database;
}

function makeD1(database, options = {}) {
  let writeCalls = 0;
  return {
    get writeCalls() {
      return writeCalls;
    },
    prepare(sql) {
      if (options.failBallotRead && sql.includes("gameplay_social_ballots AS ballot")) {
        throw new Error("synthetic ballot read failure");
      }
      const statement = database.prepare(sql);
      return {
        bind(...values) {
          return {
            async first() {
              return statement.get(...values) ?? null;
            },
            async all() {
              return { results: statement.all(...values) };
            },
            async run() {
              writeCalls++;
              return statement.run(...values);
            },
          };
        },
      };
    },
    async batch() {
      writeCalls++;
      throw new Error("read service must never batch writes");
    },
  };
}

function addPerson(database, personId) {
  database.prepare(
    "INSERT INTO gameplay_persons (person_id,created_at_ms) VALUES (?,?)",
  ).run(personId, NOW_MS);
}

function addBattle(database, battleId) {
  const state = JSON.stringify({
    battleId,
    phase: "revealed",
    mechanicalOutcome: "DRAW",
    socialVoteTrigger: "DRAW",
    deadlineAt: NOW_MS + 60_000,
  });
  database.prepare(
    "INSERT INTO gameplay_battles (battle_id,version,rules_version,phase,state_json,created_at_ms,updated_at_ms) VALUES (?,1,'tactical_v1','revealed',?,?,?)",
  ).run(battleId, state, NOW_MS, NOW_MS);
}

function addOpenVote(database, battleId) {
  database.prepare(
    "INSERT INTO gameplay_social_votes (vote_id,battle_id,trigger_reason,status,created_at_ms) VALUES (?,?, 'DRAW','open',?)",
  ).run("vote-" + battleId, battleId, NOW_MS);
}

function addSpectatorAccess(database, battleId, personId, tokenDigest) {
  database.prepare(
    "INSERT INTO gameplay_battle_spectator_capabilities (battle_id,person_id,token_sha256,created_at_ms,status,generation) VALUES (?,?,?,?,'active',1)",
  ).run(battleId, personId, tokenDigest, NOW_MS);
}

function addBallot(database, battleId, personId, choice, tokenDigest) {
  database.prepare(
    "INSERT INTO gameplay_social_ballots (vote_id,person_id,choice,capability_token_sha256,capability_generation,cast_at_ms) VALUES (?,?,?, ?,1,?)",
  ).run("vote-" + battleId, personId, choice, tokenDigest, NOW_MS);
}

async function addTrustedSession(database, personId, {
  expiresAtMs = NOW_MS + 60_000,
  revokedAtMs = null,
  sessionIdOverride,
} = {}) {
  const sessionId = sessionIdOverride || ("synthetic_session_" + personId.slice(-6));
  const deviceId = "synthetic_device_" + personId.slice(-6);
  const keyPair = await webcrypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const publicKeyJwk = await webcrypto.subtle.exportKey("jwk", keyPair.publicKey);

  database.prepare(
    "INSERT INTO gameplay_identity_actor_security (person_id,session_epoch,actor_epoch,revoked_at_ms,updated_at_ms) VALUES (?,4,7,NULL,?)",
  ).run(personId, NOW_MS);
  database.prepare(
    "INSERT INTO gameplay_identity_devices (device_id,person_id,device_key_epoch,public_key_jwk_json,revoked_at_ms,created_at_ms) VALUES (?,?,2,?,NULL,?)",
  ).run(deviceId, personId, JSON.stringify(publicKeyJwk), NOW_MS);
  database.prepare(
    "INSERT INTO gameplay_identity_sessions (session_id,person_id,device_id,api_origin,session_epoch,actor_epoch,device_key_epoch,issued_at_ms,expires_at_ms,revoked_at_ms) VALUES (?,?,?, ?,4,7,2,?,?,?)",
  ).run(sessionId, personId, deviceId, DESTINATION, NOW_MS - 60_000, expiresAtMs, revokedAtMs);

  return { sessionId, privateKey: keyPair.privateKey };
}

function makeD1Adapter(database, options) {
  return makeD1(database, options);
}

async function signedGet(session, path) {
  const timestamp = NOW_MS;
  const nonce = "synthetic_nonce_" + Math.random().toString(36).slice(2, 16);
  const emptyBody = new Uint8Array();
  const digest = new Uint8Array(await webcrypto.subtle.digest("SHA-256", emptyBody));
  const bodySha256 = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  const signedText = [
    "K1-SIG-V1",
    "GET",
    path,
    bodySha256,
    nonce,
    String(timestamp),
    session.sessionId,
  ].join("\n");
  const signature = new Uint8Array(await webcrypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    session.privateKey,
    new TextEncoder().encode(signedText),
  ));
  const signatureBase64Url = btoa(
    Array.from(signature, byte => String.fromCharCode(byte)).join(""),
  ).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");

  return new Request(DESTINATION + path, {
    method: "GET",
    headers: {
      "Session-Id": session.sessionId,
      "Signature-Nonce": nonce,
      "Signature-Timestamp": String(timestamp),
      Signature: signatureBase64Url,
    },
  });
}

async function fixture({ expired = false, revokedSession = false, failBallotRead = false, ballotChoice = "A", includeBallot = true, longSession = false } = {}) {
  const database = openFixtureDatabase();
  const ownerId = "spectator_person_owner_01";
  const otherId = "spectator_person_other_01";
  const participantA = "battle_participant_A_01";
  const participantB = "battle_participant_B_01";
  for (const id of [ownerId, otherId, participantA, participantB]) addPerson(database, id);

  addBattle(database, BATTLE_A);
  database.prepare(
    "INSERT INTO gameplay_battle_persons (battle_id,side,person_id) VALUES (?,'A',?), (?,'B',?)",
  ).run(BATTLE_A, participantA, BATTLE_A, participantB);
  addOpenVote(database, BATTLE_A);

  const ownerDigest = "1".repeat(64);
  const otherDigest = "2".repeat(64);
  addSpectatorAccess(database, BATTLE_A, ownerId, ownerDigest);
  addSpectatorAccess(database, BATTLE_A, otherId, otherDigest);
  if (includeBallot) addBallot(database, BATTLE_A, ownerId, ballotChoice, ownerDigest);
  addBallot(database, BATTLE_A, otherId, "B", otherDigest);

  const owner = await addTrustedSession(database, ownerId, {
    expiresAtMs: expired ? NOW_MS - 1 : NOW_MS + 60_000,
    revokedAtMs: revokedSession ? NOW_MS - 1 : null,
    sessionIdOverride: longSession ? "s".repeat(80) : undefined,
  });
  const other = await addTrustedSession(database, otherId);
  const d1 = makeD1Adapter(database, { failBallotRead });
  const readOwnBallot = createOwnSpectatorBallotRead({
    db: d1,
    expectedDestinationOrigin: DESTINATION,
    approvedSettings: SETTINGS,
    now: () => NOW_MS,
    cryptoProvider: webcrypto,
  });

  return { database, d1, owner, other, readOwnBallot };
}

for (const choice of ["A", "B"]) {
  test("confirms only the signed-in person's own canonical " + choice + " ballot", async () => {
    const f = await fixture({ ballotChoice: choice });
    try {
      const result = await f.readOwnBallot(await signedGet(f.owner, "/v1/battles/" + BATTLE_A));
      assert.deepEqual(result, { status: "confirmed", choice });
      assert.equal(Object.hasOwn(result, "personId"), false);
      assert.equal(Object.hasOwn(result, "voteId"), false);
      assert.equal(f.d1.writeCalls, 0);
    } finally {
      f.database.close();
    }
  });
}

test("binds the signed person and battle to that person's canonical ballot", async () => {
  const f = await fixture();
  try {
    const anotherPerson = await f.readOwnBallot(
      await signedGet(f.other, "/v1/battles/" + BATTLE_A),
    );
    const anotherBattle = await f.readOwnBallot(
      await signedGet(f.owner, "/v1/battles/" + BATTLE_B),
    );
    assert.deepEqual(anotherPerson, { status: "confirmed", choice: "B" });
    assert.deepEqual(anotherBattle, { status: "unconfirmed" });
    assert.equal(f.d1.writeCalls, 0);
  } finally {
    f.database.close();
  }
});

test("returns unconfirmed when no canonical ballot exists for this person", async () => {
  const f = await fixture({ includeBallot: false });
  try {
    const result = await f.readOwnBallot(await signedGet(f.owner, "/v1/battles/" + BATTLE_A));
    assert.deepEqual(result, { status: "unconfirmed" });
    assert.equal(f.d1.writeCalls, 0);
  } finally {
    f.database.close();
  }
});

test("fails closed for an expired or revoked trusted session", async () => {
  for (const options of [{ expired: true }, { revokedSession: true }]) {
    const f = await fixture(options);
    try {
      const result = await f.readOwnBallot(await signedGet(f.owner, "/v1/battles/" + BATTLE_A));
      assert.deepEqual(result, { status: "unconfirmed" });
      assert.equal(f.d1.writeCalls, 0);
    } finally {
      f.database.close();
    }
  }
});

test("fails closed after spectator access is revoked", async () => {
  const f = await fixture();
  try {
    f.database.prepare(
      "UPDATE gameplay_battle_spectator_capabilities SET status='revoked',generation=2 WHERE battle_id=? AND person_id=?",
    ).run(BATTLE_A, "spectator_person_owner_01");
    const result = await f.readOwnBallot(await signedGet(f.owner, "/v1/battles/" + BATTLE_A));
    assert.deepEqual(result, { status: "unconfirmed" });
    assert.equal(f.d1.writeCalls, 0);
  } finally {
    f.database.close();
  }
});

test("fails closed when the read store is unavailable", async () => {
  const f = await fixture({ failBallotRead: true });
  try {
    const result = await f.readOwnBallot(await signedGet(f.owner, "/v1/battles/" + BATTLE_A));
    assert.deepEqual(result, { status: "unconfirmed" });
    assert.equal(f.d1.writeCalls, 0);
  } finally {
    f.database.close();
  }
});

test("accepts the existing K1 session id length up to 128 characters", async () => {
  const f = await fixture({ longSession: true });
  try {
    const result = await f.readOwnBallot(await signedGet(f.owner, "/v1/battles/" + BATTLE_A));
    assert.deepEqual(result, { status: "confirmed", choice: "A" });
    assert.equal(f.d1.writeCalls, 0);
  } finally {
    f.database.close();
  }
});

test("rejects a query-string identity override", async () => {
  const f = await fixture();
  try {
    const path = "/v1/battles/" + BATTLE_A + "?personId=spectator_person_other_01";
    const result = await f.readOwnBallot(await signedGet(f.owner, path));
    assert.deepEqual(result, { status: "unconfirmed" });
    assert.equal(f.d1.writeCalls, 0);
  } finally {
    f.database.close();
  }
});
