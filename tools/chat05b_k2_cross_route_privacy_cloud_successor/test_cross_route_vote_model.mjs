// Pure in-process tests for the same decision model used by mock_vote_routes.mjs.
// No HTTP server, socket, fetch, or external service is used.
import assert from "node:assert/strict";
import { createCrossRouteVoteModel } from "./cross_route_vote_model.mjs";

let now = 1_000;
let nextId = 0;
const model = createCrossRouteVoteModel({
  now: () => now,
  createId: () => `pure-id-${++nextId}`,
});
let checks = 0;

function check(label, fn) {
  fn();
  checks++;
  console.log(`PASS ${label}`);
}

function call(method, path, token = null, body = {}) {
  return model.route({ method, path, token, body });
}

function seed(action, body) {
  const result = call("POST", `/__seed__/${action}`, null, body);
  assert.equal(result.status, 200, `seed ${action}`);
  return result.body;
}

const battleId = "battle-closed-awaiting-05c";
const votesPath = `/v1/battles/${battleId}/votes`;
const battlePath = `/v1/battles/${battleId}`;

seed("battle", {
  battleId,
  legacyVoteId: "legacy-vote-closed-a",
  phase: "revealed",
  deadlineAt: 3_601_000,
  deadlineAtMs: 2_000,
  openedAtMs: 500,
  quorum: 3,
  participants: { A: "actor-dual", B: "actor-opponent" },
  participantNames: { A: "Alex", B: "Bob" },
  socialVoteTrigger: "DRAW",
  voteLifecycle: "open",
  legacyVoteStatus: "open",
  npcBallots: [],
  finalChoice: null,
});
seed("session", { token: "dual-session", actorId: "actor-dual" });
seed("capability", { token: "passive-cap", actorId: "actor-passive", battleId, eligible: false });
seed("capability", { token: "eligible-cap", actorId: "actor-voter", battleId, eligible: true });
// Deliberately injected inconsistent role overlap: real issueSpectatorCapability
// rejects a person who is already a participant; authorizeSpectator does not recheck.
seed("capability", { token: "dual-cap", actorId: "actor-dual", battleId, eligible: true });

check("legacy GET requires an active spectator capability", () => {
  assert.equal(call("GET", votesPath).status, 401);
});

check("passive capability reads the actual legacy route while open", () => {
  const result = call("GET", votesPath, "passive-cap");
  assert.equal(result.status, 200);
  assert.equal(result.body.voteStatus, "open");
  assert.equal(result.body.humanVotes, 0);
  assert.equal(result.body.countA, 0);
  assert.equal(result.body.finalChoice, null);
});

check("eligible voter POST uses the shared route decision and records own ballot", () => {
  const result = call("POST", votesPath, "eligible-cap", { choice: "A" });
  assert.equal(result.status, 200);
  assert.equal(result.body.replayed, false);
  assert.equal(result.body.choice, "A");
});

check("closed-awaiting-05C returns legacy aggregates to passive capability", () => {
  seed("close_vote", {
    battleId,
    withFinal: false,
    npcBallots: ["A", "B"],
    finalChoice: "A",
  });
  const result = call("GET", votesPath, "passive-cap");
  assert.equal(result.status, 200);
  assert.equal(result.body.voteStatus, "closed");
  assert.equal(result.body.humanVotes, 1);
  assert.equal(result.body.npcVotes, 2);
  assert.equal(result.body.countA, 2);
  assert.equal(result.body.countB, 1);
  assert.equal(result.body.finalChoice, "A");
  assert.equal(result.body.closedAtMs, now);
});

check("K2 spectator projection withholds closed totals and outcome until 05C", () => {
  const result = call("GET", battlePath, "passive-cap");
  assert.equal(result.status, 200);
  assert.equal(result.body.vote.status, "closed");
  assert.equal(result.body.vote.eligible, false);
  assert.equal("countA" in result.body, false);
  assert.equal("countB" in result.body, false);
  assert.equal("finalChoice" in result.body, false);
  assert.equal("socialOutcome" in result.body, false);
  assert.equal("finalScore" in result.body, false);
});

check("eligible voter capability sees legacy result while K2 projection stays narrow", () => {
  const legacy = call("GET", votesPath, "eligible-cap");
  const projection = call("GET", battlePath, "eligible-cap");
  assert.equal(legacy.body.finalChoice, "A");
  assert.equal(legacy.body.countA, 2);
  assert.equal(projection.body.vote.status, "closed");
  assert.equal("countA" in projection.body, false);
  assert.equal("finalChoice" in projection.body, false);
});

check("stale dual-role overlap gets participant projection and legacy result separately", () => {
  const participant = call("GET", battlePath, "dual-session");
  const legacy = call("GET", votesPath, "dual-cap");
  assert.equal(participant.status, 200);
  assert.equal(participant.body.schemaVersion, 1);
  assert.equal(participant.body.vote.eligible, false);
  assert.equal("countA" in participant.body, false);
  assert.equal(legacy.status, 200);
  assert.equal(legacy.body.countA, 2);
  assert.equal(legacy.body.finalChoice, "A");
});

check("revocation blocks both the legacy route and K2 capability projection", () => {
  seed("revoke", { token: "passive-cap" });
  assert.equal(call("GET", votesPath, "passive-cap").status, 401);
  assert.equal(call("GET", battlePath, "passive-cap").status, 401);
});

check("05C finalization exposes only its public projection fields", () => {
  seed("close_vote", {
    battleId,
    withFinal: true,
    socialOutcome: "A_SUPPORT",
    recognizedOutcome: "A_WIN",
    finalScore: { A: 4, B: 3, total: 7 },
    npcBallots: ["A", "B"],
    finalChoice: "A",
  });
  const projection = call("GET", battlePath, "eligible-cap");
  const legacy = call("GET", votesPath, "eligible-cap");
  assert.equal(projection.body.vote.status, "closed");
  assert.equal(projection.body.socialOutcome, "A_SUPPORT");
  assert.equal(projection.body.recognizedOutcome, "A_WIN");
  assert.deepEqual(projection.body.finalScore, { A: 4, B: 3, total: 7 });
  assert.equal(legacy.body.finalChoice, "A");
  assert.equal(legacy.body.countA, 2);
});

check("no-vote finalization has no vote finalScore", () => {
  const noVoteId = "battle-no-vote-final";
  seed("battle", {
    battleId: noVoteId,
    phase: "revealed",
    participants: { A: "actor-no-vote-a", B: "actor-no-vote-b" },
    participantNames: { A: "A", B: "B" },
    socialVoteTrigger: "NONE",
    voteLifecycle: "none",
  });
  seed("session", { token: "no-vote-session", actorId: "actor-no-vote-a" });
  seed("no_vote_final", { battleId: noVoteId, mechanicalOutcome: "A_WIN" });
  const result = call("GET", `/v1/battles/${noVoteId}`, "no-vote-session");
  assert.equal(result.status, 200);
  assert.equal(result.body.socialOutcome, "NONE");
  assert.equal(result.body.recognizedOutcome, "A_WIN");
  assert.equal("finalScore" in result.body, false);
});

check("deadline close path and legacy row remain independently represented", () => {
  const dueId = "battle-deadline-close";
  seed("battle", {
    battleId: dueId,
    legacyVoteId: "legacy-vote-due",
    deadlineAt: 3_601_000,
    deadlineAtMs: 1_500,
    participants: { A: "due-a", B: "due-b" },
    participantNames: { A: "Due A", B: "Due B" },
    socialVoteTrigger: "DRAW",
    voteLifecycle: "open",
    legacyVoteStatus: "open",
  });
  seed("capability", { token: "due-cap", actorId: "due-reader", battleId: dueId, eligible: false });
  const early = call("GET", `/v1/battles/${dueId}/votes`, "due-cap");
  assert.equal(early.status, 200);
  assert.equal(early.body.voteStatus, "open");
  assert.equal(early.body.npcVotes, 0);
  now = 2_000;
  const result = call("GET", `/v1/battles/${dueId}/votes`, "due-cap");
  assert.equal(result.status, 200);
  assert.equal(result.body.voteStatus, "closed");
  assert.equal(result.body.closedAtMs, now);
  assert.equal(result.body.npcVotes, 3);
  assert.equal(result.body.countA + result.body.countB, 3);
  assert.ok(["A", "B"].includes(result.body.finalChoice));
  assert.equal(call("GET", `/v1/battles/${dueId}`, "due-cap").body.vote.status, "closed");
  assert.equal(call("GET", `/v1/battles/${dueId}/votes`, "due-cap").status, 200);
});

console.log(`RESULT: ${checks} pure model checks passed; no socket opened.`);
console.log("POLICY_BOUNDARY_UNRESOLVED: protective product remedy remains undecided.");
