import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { castSpectatorSessionVote } from "../src/spectator-session-vote.mjs";

const BATTLE_ID = "a4bf2d00-6e44-4a20-9b9a-e7bf43091aa1";
const SPECTATOR_ID = "synthetic-spectator-7";
const FIGHTER_A_ID = "synthetic-fighter-a";
const FIGHTER_B_ID = "synthetic-fighter-b";
const SPECTATOR_SESSION_ID = "synthetic-session-spectator";
const FIGHTER_SESSION_ID = "synthetic-session-fighter";
const DEADLINE_MS = 5_000;

function makeFixture() {
  const db = new DatabaseSync(":memory:");
  const clock = { now: 1_000 };
  const hooks = { afterVoteStateRead: null };
  const counts = { atomicCalls: 0 };

  db.exec("PRAGMA foreign_keys = ON");
  db.exec(
    "CREATE TABLE battles (" +
      "battle_id TEXT PRIMARY KEY, " +
      "confirmed INTEGER NOT NULL CHECK (confirmed IN (0, 1)), " +
      "status TEXT NOT NULL, " +
      "participant_a TEXT NOT NULL, " +
      "participant_b TEXT NOT NULL" +
    ")",
  );
  db.exec(
    "CREATE TABLE sessions (" +
      "session_id TEXT PRIMARY KEY, " +
      "principal_id TEXT NOT NULL, " +
      "active INTEGER NOT NULL CHECK (active IN (0, 1))" +
    ")",
  );
  db.exec(
    "CREATE TABLE spectator_eligibility (" +
      "battle_id TEXT NOT NULL REFERENCES battles(battle_id), " +
      "principal_id TEXT NOT NULL, " +
      "eligible INTEGER NOT NULL CHECK (eligible IN (0, 1)), " +
      "PRIMARY KEY (battle_id, principal_id)" +
    ")",
  );
  db.exec(
    "CREATE TABLE vote_windows (" +
      "battle_id TEXT PRIMARY KEY REFERENCES battles(battle_id), " +
      "confirmed INTEGER NOT NULL CHECK (confirmed IN (0, 1)), " +
      "status TEXT NOT NULL CHECK (status IN ('not_started', 'open', 'closed')), " +
      "deadline_ms INTEGER NOT NULL" +
    ")",
  );
  db.exec(
    "CREATE TABLE ballots (" +
      "battle_id TEXT NOT NULL REFERENCES battles(battle_id), " +
      "principal_id TEXT NOT NULL, " +
      "choice TEXT NOT NULL CHECK (choice IN ('A', 'B')), " +
      "recorded_at_ms INTEGER NOT NULL, " +
      "PRIMARY KEY (battle_id, principal_id)" +
    ")",
  );

  db.prepare(
    "INSERT INTO battles (battle_id, confirmed, status, participant_a, participant_b) " +
    "VALUES (?, 1, 'confirmed', ?, ?)",
  ).run(BATTLE_ID, FIGHTER_A_ID, FIGHTER_B_ID);
  db.prepare(
    "INSERT INTO sessions (session_id, principal_id, active) VALUES (?, ?, 1)",
  ).run(SPECTATOR_SESSION_ID, SPECTATOR_ID);
  db.prepare(
    "INSERT INTO sessions (session_id, principal_id, active) VALUES (?, ?, 1)",
  ).run(FIGHTER_SESSION_ID, FIGHTER_A_ID);
  db.prepare(
    "INSERT INTO spectator_eligibility (battle_id, principal_id, eligible) VALUES (?, ?, 1)",
  ).run(BATTLE_ID, SPECTATOR_ID);
  db.prepare(
    "INSERT INTO vote_windows (battle_id, confirmed, status, deadline_ms) VALUES (?, 1, 'open', ?)",
  ).run(BATTLE_ID, DEADLINE_MS);

  function recordVoteAtomically({ battleId, principalId, choice }) {
    counts.atomicCalls += 1;
    db.exec("BEGIN IMMEDIATE");
    try {
      const battle = db.prepare(
        "SELECT confirmed, status, participant_a, participant_b " +
        "FROM battles WHERE battle_id = ?",
      ).get(battleId);
      const window = db.prepare(
        "SELECT confirmed, status, deadline_ms FROM vote_windows WHERE battle_id = ?",
      ).get(battleId);
      const eligibility = db.prepare(
        "SELECT eligible FROM spectator_eligibility WHERE battle_id = ? AND principal_id = ?",
      ).get(battleId, principalId);

      let result;
      if (!battle || battle.confirmed !== 1 || battle.status !== "confirmed" || !window) {
        result = { status: "denied" };
      } else if (principalId === battle.participant_a || principalId === battle.participant_b) {
        result = { status: "denied" };
      } else if (!eligibility || eligibility.eligible !== 1) {
        result = { status: "denied" };
      } else if (
        window.confirmed !== 1 ||
        window.status !== "open" ||
        clock.now >= window.deadline_ms
      ) {
        result = { status: "closed" };
      } else {
        const prior = db.prepare(
          "SELECT choice FROM ballots WHERE battle_id = ? AND principal_id = ?",
        ).get(battleId, principalId);
        if (prior) {
          result = { status: prior.choice === choice ? "replayed" : "denied" };
        } else {
          db.prepare(
            "INSERT INTO ballots (battle_id, principal_id, choice, recorded_at_ms) VALUES (?, ?, ?, ?)",
          ).run(battleId, principalId, choice, clock.now);
          result = { status: "recorded" };
        }
      }

      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function makeAdapters({ exactBodySnapshot, expectedBodyText } = {}) {
    return {
      resolveSession: async request => {
        // Test-only trusted resolver. Capture the exact synthetic request bytes
        // before castSpectatorSessionVote consumes request.json(); this does not
        // implement or claim to verify the production K1 signature.
        if (exactBodySnapshot) {
          assert.equal(await exactBodySnapshot, expectedBodyText);
        }
        const sessionId = request.headers.get("x-synthetic-session-id");
        if (!sessionId) return null;
        const row = db.prepare(
          "SELECT principal_id FROM sessions WHERE session_id = ? AND active = 1",
        ).get(sessionId);
        return row ? { authenticated: true, principalId: row.principal_id } : null;
      },
      loadConfirmedBattle: async battleId => {
        const row = db.prepare(
          "SELECT battle_id, confirmed, status, participant_a, participant_b " +
          "FROM battles WHERE battle_id = ?",
        ).get(battleId);
        if (!row) return null;
        return {
          canonicalId: row.battle_id,
          confirmed: row.confirmed === 1,
          status: row.status,
          participantIds: [row.participant_a, row.participant_b],
        };
      },
      resolveSpectatorEligibility: async ({ principalId, battleId }) => {
        const row = db.prepare(
          "SELECT eligible FROM spectator_eligibility WHERE battle_id = ? AND principal_id = ?",
        ).get(battleId, principalId);
        return {
          eligible: Boolean(row && row.eligible === 1),
          canonicalBattleId: battleId,
        };
      },
      readConfirmedVotingState: async ({ battleId }) => {
        const row = db.prepare(
          "SELECT confirmed, status FROM vote_windows WHERE battle_id = ?",
        ).get(battleId);
        if (!row) return null;
        const snapshot = {
          confirmed: row.confirmed === 1,
          canonicalBattleId: battleId,
          status: row.status,
        };
        if (hooks.afterVoteStateRead) hooks.afterVoteStateRead();
        return snapshot;
      },
      recordVoteAtomically,
    };
  }

  function ballotRows() {
    return db.prepare(
      "SELECT battle_id, principal_id, choice, recorded_at_ms FROM ballots ORDER BY principal_id",
    ).all();
  }

  function setWindowStatus(status) {
    db.prepare("UPDATE vote_windows SET status = ? WHERE battle_id = ?").run(status, BATTLE_ID);
  }

  function setEligibility(eligible) {
    db.prepare(
      "UPDATE spectator_eligibility SET eligible = ? WHERE battle_id = ? AND principal_id = ?",
    ).run(eligible ? 1 : 0, BATTLE_ID, SPECTATOR_ID);
  }

  return {
    db,
    clock,
    hooks,
    counts,
    makeAdapters,
    ballotRows,
    setWindowStatus,
    setEligibility,
  };
}

function syntheticRequest({ choice = "A", sessionId = SPECTATOR_SESSION_ID } = {}) {
  const bodyText = JSON.stringify({ choice });
  const request = new Request(
    "https://game.invalid/v1/battles/" + BATTLE_ID + "/votes",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(sessionId ? { "x-synthetic-session-id": sessionId } : {}),
      },
      body: bodyText,
    },
  );
  return { request, bodyText, exactBodySnapshot: request.clone().text() };
}

async function cast(fixture, options = {}) {
  const input = syntheticRequest(options);
  const result = await castSpectatorSessionVote({
    request: input.request,
    battleId: BATTLE_ID,
    adapters: fixture.makeAdapters({
      exactBodySnapshot: input.exactBodySnapshot,
      expectedBodyText: input.bodyText,
    }),
  });
  return result;
}

test("SQLite transaction records one eligible spectator vote and never changes its choice", async t => {
  const fixture = makeFixture();
  t.after(() => fixture.db.close());

  const first = await cast(fixture, { choice: "A" });
  assert.deepEqual(first, { ok: true, status: "recorded" });
  assert.equal(fixture.ballotRows().length, 1);
  assert.equal(fixture.ballotRows()[0].choice, "A");

  const repeated = await cast(fixture, { choice: "A" });
  assert.deepEqual(repeated, { ok: true, status: "replayed" });
  assert.equal(fixture.ballotRows().length, 1);
  assert.equal(fixture.ballotRows()[0].choice, "A");

  const changedChoice = await cast(fixture, { choice: "B" });
  assert.deepEqual(changedChoice, { ok: false, status: "denied" });
  assert.equal(fixture.ballotRows().length, 1);
  assert.equal(fixture.ballotRows()[0].choice, "A");
});

test("no session and a participant create no ballot row", async t => {
  const fixture = makeFixture();
  t.after(() => fixture.db.close());

  const noSession = await cast(fixture, { sessionId: null });
  assert.deepEqual(noSession, { ok: false, reason: "no_session" });
  assert.equal(fixture.ballotRows().length, 0);

  const participant = await cast(fixture, {
    sessionId: FIGHTER_SESSION_ID,
    choice: "B",
  });
  assert.deepEqual(participant, { ok: false, reason: "not_spectator" });
  assert.equal(fixture.ballotRows().length, 0);
  assert.equal(fixture.counts.atomicCalls, 0);
});

test("a vote window closed before the preliminary read cannot be written", async t => {
  const fixture = makeFixture();
  t.after(() => fixture.db.close());
  fixture.setWindowStatus("closed");

  const result = await cast(fixture);
  assert.deepEqual(result, { ok: false, reason: "closed" });
  assert.equal(fixture.counts.atomicCalls, 0);
  assert.equal(fixture.ballotRows().length, 0);
});

test("a close after the preliminary read is decided inside the SQLite transaction", async t => {
  const fixture = makeFixture();
  t.after(() => fixture.db.close());
  fixture.hooks.afterVoteStateRead = () => fixture.setWindowStatus("closed");

  const result = await cast(fixture);
  assert.deepEqual(result, { ok: false, status: "closed" });
  assert.equal(fixture.counts.atomicCalls, 1);
  assert.equal(fixture.ballotRows().length, 0);
});

test("deadline is checked in the final SQLite transaction, not trusted from the earlier read", async t => {
  const fixture = makeFixture();
  t.after(() => fixture.db.close());
  fixture.hooks.afterVoteStateRead = () => {
    fixture.clock.now = DEADLINE_MS;
  };

  const result = await cast(fixture);
  assert.deepEqual(result, { ok: false, status: "closed" });
  assert.equal(fixture.counts.atomicCalls, 1);
  assert.equal(fixture.ballotRows().length, 0);
});

test("spectator eligibility is rechecked in the final SQLite transaction", async t => {
  const fixture = makeFixture();
  t.after(() => fixture.db.close());
  fixture.hooks.afterVoteStateRead = () => {
    fixture.setEligibility(false);
  };

  const result = await cast(fixture);
  assert.deepEqual(result, { ok: false, status: "denied" });
  assert.equal(fixture.counts.atomicCalls, 1);
  assert.equal(fixture.ballotRows().length, 0);
});
