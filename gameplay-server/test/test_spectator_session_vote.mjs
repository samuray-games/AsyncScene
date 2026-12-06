import assert from "node:assert/strict";
import test from "node:test";
import {
  castSpectatorSessionVote,
  projectConfirmedSpectatorBattle,
} from "../src/spectator-session-vote.mjs";

const battleId = "a4bf2d00-6e44-4a20-9b9a-e7bf43091aa1";
const principalId = "spectator-7";

function confirmedBattle(overrides = {}) {
  return {
    canonicalId: battleId,
    confirmed: true,
    visibility: "public",
    status: "confirmed",
    participantIds: ["fighter-a", "fighter-b"],
    publicFighters: [{ publicName: "Fox" }, { publicName: "Owl" }],
    participantDialogue: ["private line"],
    secret: "do-not-project",
    ...overrides,
  };
}

function adapters(overrides = {}) {
  const calls = { session: 0, eligibility: 0, voteState: 0, writes: [] };
  return {
    calls,
    resolveSession: async () => {
      calls.session += 1;
      return { authenticated: true, principalId };
    },
    loadConfirmedBattle: async () => confirmedBattle(),
    resolveSpectatorEligibility: async input => {
      calls.eligibility += 1;
      assert.deepEqual(input, { principalId, battleId });
      return { eligible: true, canonicalBattleId: battleId };
    },
    readConfirmedVotingState: async input => {
      calls.voteState += 1;
      assert.deepEqual(input, { battleId });
      return { confirmed: true, canonicalBattleId: battleId, status: "open" };
    },
    recordVoteAtomically: async input => {
      calls.writes.push(input);
      return { status: "recorded" };
    },
    ...overrides,
  };
}

function request(body = { choice: "A" }) {
  return new Request("https://game.invalid/v1/battles/" + battleId + "/votes", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("public spectator projection copies only confirmed allowlisted values", () => {
  const projected = projectConfirmedSpectatorBattle(
    confirmedBattle({ localOutcome: "invented", ballots: [{ personId: "secret" }] }),
    { confirmed: true, canonicalBattleId: battleId, status: "open", ballots: ["A"] },
  );

  assert.deepEqual(projected, {
    audience: "public_spectator",
    battleStatus: "confirmed",
    fighters: ["Fox", "Owl"],
    votingStatus: "open",
  });
  const serialized = JSON.stringify(projected);
  for (const forbidden of [battleId, "private line", "do-not-project", "invented", "ballots", "secret"]) {
    assert.equal(serialized.includes(forbidden), false);
  }
});

test("projection fails closed for private, unconfirmed, mismatched, or unconfirmed vote state", () => {
  const voting = { confirmed: true, canonicalBattleId: battleId, status: "open" };
  assert.equal(projectConfirmedSpectatorBattle(confirmedBattle({ visibility: "private" }), voting), null);
  assert.equal(projectConfirmedSpectatorBattle(confirmedBattle({ confirmed: false }), voting), null);
  assert.equal(projectConfirmedSpectatorBattle(confirmedBattle(), { ...voting, canonicalBattleId: "b4bf2d00-6e44-4a20-9b9a-e7bf43091aa1" }), null);
  assert.equal(projectConfirmedSpectatorBattle(confirmedBattle(), { ...voting, confirmed: false }), null);
});

test("eligible nonparticipant vote uses trusted session and one atomic fake write", async () => {
  const a = adapters();
  const result = await castSpectatorSessionVote({ request: request({ choice: "B" }), battleId, adapters: a });
  assert.deepEqual(result, { ok: true, status: "recorded" });
  assert.equal(a.calls.session, 1);
  assert.equal(a.calls.eligibility, 1);
  assert.equal(a.calls.voteState, 1);
  assert.deepEqual(a.calls.writes, [{ battleId, principalId, choice: "B" }]);
});

test("participant is rejected without a write", async () => {
  const a = adapters({
    resolveSession: async () => ({ authenticated: true, principalId: "fighter-a" }),
  });
  const result = await castSpectatorSessionVote({ request: request(), battleId, adapters: a });
  assert.deepEqual(result, { ok: false, reason: "not_spectator" });
  assert.equal(a.calls.writes.length, 0);
});

test("missing normal session is rejected without a write", async () => {
  const a = adapters({ resolveSession: async () => null });
  const result = await castSpectatorSessionVote({ request: request(), battleId, adapters: a });
  assert.deepEqual(result, { ok: false, reason: "no_session" });
  assert.equal(a.calls.writes.length, 0);
});

test("path ID must match the trusted canonical battle ID", async () => {
  const a = adapters({
    loadConfirmedBattle: async () => confirmedBattle({ canonicalId: "b4bf2d00-6e44-4a20-9b9a-e7bf43091aa1" }),
  });
  const result = await castSpectatorSessionVote({ request: request(), battleId, adapters: a });
  assert.deepEqual(result, { ok: false, reason: "unavailable" });
  assert.equal(a.calls.writes.length, 0);
});

test("noncanonical path IDs and invalid choices are rejected without a write", async () => {
  const a = adapters();
  const invalidId = await castSpectatorSessionVote({ request: request(), battleId: "not-an-id", adapters: a });
  const invalidChoice = await castSpectatorSessionVote({ request: request({ choice: "C" }), battleId, adapters: a });
  assert.deepEqual(invalidId, { ok: false, reason: "invalid_request" });
  assert.deepEqual(invalidChoice, { ok: false, reason: "invalid_request" });
  assert.equal(a.calls.writes.length, 0);
});

test("client supplied identity, role, eligibility, time, and admin fields are rejected", async () => {
  const a = adapters();
  const result = await castSpectatorSessionVote({
    request: request({ choice: "A", actor: principalId, role: "spectator", eligible: true, timestamp: 1, adminCapability: "forged" }),
    battleId,
    adapters: a,
  });
  assert.deepEqual(result, { ok: false, reason: "invalid_request" });
  assert.equal(a.calls.session, 0);
  assert.equal(a.calls.writes.length, 0);
});

test("closed or unconfirmed voting state never reaches the atomic writer", async () => {
  const closed = adapters({ readConfirmedVotingState: async () => ({ confirmed: true, canonicalBattleId: battleId, status: "closed" }) });
  const unknown = adapters({ readConfirmedVotingState: async () => ({ confirmed: false, canonicalBattleId: battleId, status: "open" }) });
  const closedResult = await castSpectatorSessionVote({ request: request(), battleId, adapters: closed });
  const unknownResult = await castSpectatorSessionVote({ request: request(), battleId, adapters: unknown });
  assert.deepEqual(closedResult, { ok: false, reason: "closed" });
  assert.deepEqual(unknownResult, { ok: false, reason: "unavailable" });
  assert.equal(closed.calls.writes.length + unknown.calls.writes.length, 0);
});

test("atomic adapter owns replay and a close race; seam relays only its safe status", async () => {
  let replayCalls = 0;
  let closeCalls = 0;
  const replay = adapters({ recordVoteAtomically: async () => {
    replayCalls += 1;
    return { status: "replayed", ballot: "private" };
  } });
  const closeRace = adapters({ recordVoteAtomically: async () => {
    closeCalls += 1;
    return { status: "closed" };
  } });
  const replayResult = await castSpectatorSessionVote({ request: request(), battleId, adapters: replay });
  const closeResult = await castSpectatorSessionVote({ request: request(), battleId, adapters: closeRace });
  assert.deepEqual(replayResult, { ok: true, status: "replayed" });
  assert.deepEqual(closeResult, { ok: false, status: "closed" });
  assert.equal(Object.hasOwn(replayResult, "ballot"), false);
  assert.equal(replayCalls, 1);
  assert.equal(closeCalls, 1);
});

test("missing trusted adapters fail closed", async () => {
  const result = await castSpectatorSessionVote({ request: request(), battleId, adapters: {} });
  assert.deepEqual(result, { ok: false, reason: "unavailable" });
});
