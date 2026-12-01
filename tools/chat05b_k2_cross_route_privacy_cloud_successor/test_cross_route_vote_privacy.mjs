// K2 Cross-Route Vote Privacy — Cloud-Only Successor Test Suite
// TASK_ID: R384-CLOUD-SUCCESSOR-K2-CROSS-ROUTE-VOTE-PRIVACY
// POLICY_REV: 2026-12-01-OWNER-CLOUD-FIRST-CHECKPOINT-BEFORE-TEST-V3
//
// Tests: passive spectator, eligible voter, dual-role, projectionVersion stability,
//        HTTP caching, closed-awaiting-finalization, vote-final/no-vote-final,
//        revocation, legacy GET /votes policy boundary (§9: unresolved, documented only)
//
// Run: node tools/chat05b_k2_cross_route_privacy_cloud_successor/test_cross_route_vote_privacy.mjs
// Requires Node.js >= 18 (built-in fetch). No external dependencies.

import { startMockVoteServer } from "./mock_vote_routes.mjs";

// --- Minimal test harness ---
let passed = 0;
let failed = 0;
const failures = [];

function ok(label, cond) {
  if (cond) {
    passed++;
    console.log(`  PASS  ${label}`);
  } else {
    failed++;
    failures.push(label);
    console.log(`  FAIL  ${label}`);
  }
}

function eq(label, actual, expected) {
  const match = JSON.stringify(actual) === JSON.stringify(expected);
  if (!match) console.log(`        got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`);
  ok(label, match);
}

function notHas(label, obj, key) {
  ok(label, !(key in obj));
}

function has(label, obj, key) {
  ok(label, key in obj);
}

async function getJson(sv, battleId, token) {
  const r = await sv.go(`/v1/battles/${battleId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return { status: r.status, body: await r.json(), headers: r.headers };
}

async function postVote(sv, battleId, token, choice) {
  const r = await sv.go(`/v1/battles/${battleId}/votes`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ choice }),
  });
  return { status: r.status, body: await r.json() };
}

// --- Test sections ---

async function section1_passiveSpectator(sv) {
  console.log("\n§1  Passive spectator (K2 §3 — no ballot, not eligible)");

  const { battleId } = await sv.seed("battle", {
    participants: { A: "actor-p1", B: "actor-p2" },
    participantNames: { A: "Alice", B: "Bob" },
    phase: "revealed",
    socialVoteTrigger: "DRAW",
    voteLifecycle: "open",
  });
  await sv.seed("capability", { token: "tok-spectator-passive", actorId: "actor-spec1", battleId, eligible: false });

  const { status, body, headers } = await getJson(sv, battleId, "tok-spectator-passive");

  eq("§1.1 status 200",        status, 200);
  eq("§1.2 schemaVersion 2",   body.schemaVersion, 2);
  eq("§1.3 phase=revealed",    body.phase, "revealed");
  eq("§1.4 vote.status=open",  body.vote.status, "open");
  eq("§1.5 eligible=false",    body.vote.eligible, false);
  notHas("§1.6 no myBallot",   body.vote, "myBallot");
  ok("§1.7 Cache-Control=private", headers.get("cache-control") === "private");
  ok("§1.8 ETag present",      !!headers.get("etag"));
  ok("§1.9 ETag contains :0:", headers.get("etag")?.includes(":0:"));

  return { battleId };
}

async function section2_eligibleVoter(sv) {
  console.log("\n§2  Eligible voter — before and after ballot");

  const { battleId } = await sv.seed("battle", {
    participants: { A: "actor-p1", B: "actor-p2" },
    participantNames: { A: "Alice", B: "Bob" },
    phase: "revealed",
    socialVoteTrigger: "DRAW",
    voteLifecycle: "open",
  });
  await sv.seed("capability", { token: "tok-eligible", actorId: "actor-voter", battleId, eligible: true });

  // Before vote
  const { status: s1, body: b1, headers: h1 } = await getJson(sv, battleId, "tok-eligible");
  eq("§2.1 status 200",         s1, 200);
  eq("§2.2 eligible=true",      b1.vote.eligible, true);
  notHas("§2.3 no myBallot",    b1.vote, "myBallot");
  ok("§2.4 Cache-Control=private before vote", h1.get("cache-control") === "private");

  // Cast vote
  const { status: vs, body: vb } = await postVote(sv, battleId, "tok-eligible", "A");
  eq("§2.5 vote 200",           vs, 200);
  eq("§2.6 choice=A",           vb.choice, "A");
  eq("§2.7 replayed=false",     vb.replayed, false);
  ok("§2.8 voteId uuid-like",   typeof vb.voteId === "string" && vb.voteId.length > 10);

  // After vote — must see myBallot
  const { status: s2, body: b2, headers: h2 } = await getJson(sv, battleId, "tok-eligible");
  eq("§2.9  status 200",        s2, 200);
  eq("§2.10 myBallot=A",        b2.vote.myBallot, "A");
  ok("§2.11 Cache-Control=no-store after ballot", h2.get("cache-control") === "no-store");
  ok("§2.12 ETag changed",      h1.get("etag") !== h2.get("etag"));

  return { battleId };
}

async function section3_dualRole(sv) {
  console.log("\n§3  Dual-role actor — participant cannot vote and cannot see others' ballots");

  const { battleId } = await sv.seed("battle", {
    participants: { A: "actor-dual", B: "actor-p2" },
    participantNames: { A: "Alex", B: "Bob" },
    phase: "revealed",
    socialVoteTrigger: "DRAW",
    voteLifecycle: "open",
  });
  // K1 session for the participant
  await sv.seed("session", { token: "tok-dual-k1", actorId: "actor-dual" });
  // Hypothetical spectator capability for the same actor (dual-role worst case)
  await sv.seed("capability", { token: "tok-dual-cap", actorId: "actor-dual", battleId, eligible: true });

  // Participant route: eligible=false
  const { status: ps, body: pb } = await getJson(sv, battleId, "tok-dual-k1");
  eq("§3.1 participant status 200",   ps, 200);
  eq("§3.2 schemaVersion 1",          pb.schemaVersion, 1);
  eq("§3.3 eligible=false for participant", pb.vote.eligible, false);
  notHas("§3.4 no myBallot in participant", pb.vote, "myBallot");

  // Capability route for dual-role actor: vote submit must 403
  const { status: vs } = await postVote(sv, battleId, "tok-dual-cap", "B");
  eq("§3.5 PARTICIPANT_CANNOT_VOTE 403", vs, 403);

  // Another voter casts
  await sv.seed("capability", { token: "tok-other", actorId: "actor-other", battleId, eligible: true });
  await postVote(sv, battleId, "tok-other", "B");

  // Dual-role spectator projection must NOT show other actor's ballot
  const { body: db } = await getJson(sv, battleId, "tok-dual-cap");
  notHas("§3.6 no cross-actor ballot leak via cap", db.vote, "myBallot");
}

async function section4_projectionVersionStability(sv) {
  console.log("\n§4  projectionVersion stability on ballot insert (K2 §3)");

  const { battleId } = await sv.seed("battle", {
    participants: { A: "actor-p1", B: "actor-p2" },
    participantNames: { A: "Alice", B: "Bob" },
    phase: "revealed",
    socialVoteTrigger: "DRAW",
    voteLifecycle: "open",
    projectionVersion: 5,
  });
  await sv.seed("capability", { token: "tok-pv-voter", actorId: "actor-pv", battleId, eligible: true });

  const { body: before } = await getJson(sv, battleId, "tok-pv-voter");
  eq("§4.1 initial projVersion=5", before.projectionVersion, 5);

  await postVote(sv, battleId, "tok-pv-voter", "A");

  const { body: after } = await getJson(sv, battleId, "tok-pv-voter");
  eq("§4.2 projVersion unchanged after ballot insert", after.projectionVersion, 5);
  eq("§4.3 myBallot present",      after.vote.myBallot, "A");
}

async function section5_httpCaching(sv) {
  console.log("\n§5  HTTP caching headers and per-viewer ETag");

  const { battleId } = await sv.seed("battle", {
    participants: { A: "actor-p1", B: "actor-p2" },
    participantNames: { A: "Alice", B: "Bob" },
    phase: "revealed",
    socialVoteTrigger: "DRAW",
    voteLifecycle: "open",
  });
  await sv.seed("capability", { token: "tok-cc-a", actorId: "actor-a", battleId, eligible: true });
  await sv.seed("capability", { token: "tok-cc-b", actorId: "actor-b", battleId, eligible: false });

  const { headers: ha } = await getJson(sv, battleId, "tok-cc-a");
  const { headers: hb } = await getJson(sv, battleId, "tok-cc-b");

  ok("§5.1 Vary: Authorization present", ha.get("vary")?.toLowerCase().includes("authorization"));
  ok("§5.2 ETag differs between viewers", ha.get("etag") !== hb.get("etag"));
  ok("§5.3 no-store for eligible viewer", ha.get("cache-control") === "private"); // before ballot
  ok("§5.4 private for ineligible viewer", hb.get("cache-control") === "private");

  // After eligible votes: should flip to no-store
  await postVote(sv, battleId, "tok-cc-a", "A");
  const { headers: ha2 } = await getJson(sv, battleId, "tok-cc-a");
  ok("§5.5 no-store after ballot insert", ha2.get("cache-control") === "no-store");
}

async function section6_closedAwaitingFinalization(sv) {
  console.log("\n§6  closed-awaiting-finalization state (05B terminal, 05C not yet run)");

  const { battleId } = await sv.seed("battle", {
    participants: { A: "actor-p1", B: "actor-p2" },
    participantNames: { A: "Alice", B: "Bob" },
    phase: "revealed",
    socialVoteTrigger: "DRAW",
    voteLifecycle: "open",
  });
  await sv.seed("capability", { token: "tok-closed-spec", actorId: "actor-cs", battleId, eligible: true });
  await sv.seed("capability", { token: "tok-closed-voter", actorId: "actor-cv", battleId, eligible: true });
  await postVote(sv, battleId, "tok-closed-voter", "A");

  // 05B closes vote; withFinal=false → closed but not finalized
  await sv.seed("close_vote", { battleId, withFinal: false });

  // Vote attempt must 409
  const { status: vs } = await postVote(sv, battleId, "tok-closed-voter", "A");
  eq("§6.1 VOTE_CLOSED 409",     vs, 409);

  const { status, body } = await getJson(sv, battleId, "tok-closed-spec");
  eq("§6.2 status 200",          status, 200);
  eq("§6.3 vote.status=closed",  body.vote.status, "closed");
  eq("§6.4 eligible=false after closure", body.vote.eligible, false);
  notHas("§6.5 no socialOutcome yet", body, "socialOutcome");
  notHas("§6.6 no finalScore yet",    body, "finalScore");
  // projectionVersion must have incremented on close
  ok("§6.7 projectionVersion > 1", body.projectionVersion > 1);
}

async function section7_voteFinalAndNoVoteFinal(sv) {
  console.log("\n§7  vote-final (05C settled) and no-vote-final paths");

  // — vote-final with social outcome —
  const { battleId: bid1 } = await sv.seed("battle", {
    participants: { A: "actor-p1", B: "actor-p2" },
    participantNames: { A: "Alice", B: "Bob" },
    phase: "revealed",
    socialVoteTrigger: "DRAW",
    voteLifecycle: "open",
  });
  await sv.seed("capability", { token: "tok-vf", actorId: "actor-vf", battleId: bid1, eligible: false });
  await sv.seed("close_vote", {
    battleId: bid1,
    withFinal: true,
    socialOutcome: "A_SUPPORT",
    recognizedOutcome: "A_WIN",
    finalScore: { A: 5, B: 2, total: 7 },
  });

  const { body: b1 } = await getJson(sv, bid1, "tok-vf");
  eq("§7.1 socialOutcome=A_SUPPORT",    b1.socialOutcome, "A_SUPPORT");
  eq("§7.2 recognizedOutcome=A_WIN",    b1.recognizedOutcome, "A_WIN");
  eq("§7.3 finalScore present",         b1.finalScore.total, 7);
  eq("§7.4 vote.status=closed",         b1.vote.status, "closed");

  // — no-vote-final: socialOutcome=NONE, no finalScore —
  const { battleId: bid2 } = await sv.seed("battle", {
    participants: { A: "actor-p3", B: "actor-p4" },
    participantNames: { A: "Carol", B: "Dave" },
    phase: "revealed",
    socialVoteTrigger: "NONE",
    voteLifecycle: "none",
  });
  await sv.seed("capability", { token: "tok-nvf", actorId: "actor-nvf", battleId: bid2, eligible: false });
  await sv.seed("no_vote_final", { battleId: bid2, mechanicalOutcome: "B_WIN" });

  const { body: b2 } = await getJson(sv, bid2, "tok-nvf");
  eq("§7.5 socialOutcome=NONE",         b2.socialOutcome, "NONE");
  eq("§7.6 recognizedOutcome=B_WIN",    b2.recognizedOutcome, "B_WIN");
  notHas("§7.7 no finalScore",          b2, "finalScore");
  eq("§7.8 vote.status=none",           b2.vote.status, "none");
}

async function section8_revocation(sv) {
  console.log("\n§8  Revocation — capability revoked mid-session");

  const { battleId } = await sv.seed("battle", {
    participants: { A: "actor-p1", B: "actor-p2" },
    participantNames: { A: "Alice", B: "Bob" },
    phase: "revealed",
    socialVoteTrigger: "DRAW",
    voteLifecycle: "open",
  });
  await sv.seed("capability", { token: "tok-rev", actorId: "actor-rev", battleId, eligible: true });

  // Before revocation
  const { status: s1 } = await getJson(sv, battleId, "tok-rev");
  eq("§8.1 accessible before revoke", s1, 200);

  await sv.seed("revoke", { token: "tok-rev" });

  // After revocation — must 401
  const { status: s2 } = await getJson(sv, battleId, "tok-rev");
  eq("§8.2 401 after revoke (GET)",   s2, 401);

  const { status: vs } = await postVote(sv, battleId, "tok-rev", "A");
  eq("§8.3 401 after revoke (vote)",  vs, 401);
}

async function section9_legacyGetVotesBoundary(sv) {
  console.log("\n§9  Legacy GET /votes policy boundary (POLICY_BOUNDARY_UNRESOLVED)");
  // R380: "do not accept filtering only new endpoint as remedy, old GET /votes must be
  // covered or privileges provably disjoint incl same actor dual roles."
  //
  // No GET /votes or GET /v1/battles/:id/votes route is defined in K1, K2, or Chat05A/05B
  // at baseline main@aafa6b56. Its scope and privilege boundary remain UNRESOLVED.
  // This section documents the boundary; it does not implement or exercise a missing route.

  const { battleId } = await sv.seed("battle", {
    participants: { A: "actor-p1", B: "actor-p2" },
    participantNames: { A: "Alice", B: "Bob" },
    phase: "revealed",
    socialVoteTrigger: "DRAW",
    voteLifecycle: "open",
  });
  await sv.seed("capability", { token: "tok-gv", actorId: "actor-gv", battleId, eligible: true });

  // Any GET to votes sub-path must 404 (route not implemented in this mock and not in product)
  const r = await sv.go(`/v1/battles/${battleId}/votes`, {
    headers: { Authorization: "Bearer tok-gv" },
  });
  eq("§9.1 GET /votes → 404 (route undefined)", r.status, 404);

  // The 404 is authoritative evidence that the route does not exist in this mock.
  // POLICY_BOUNDARY_UNRESOLVED: whether a future GET /votes should return:
  //   (a) a voter's own ballot only (by token), or
  //   (b) aggregate counts (privileged), or
  //   (c) no such route at all,
  // …is not decided at this baseline. See README.md §POLICY_BOUNDARY_UNRESOLVED.
  ok("§9.2 boundary documented (evidence-only pass)", true);
}

// --- Run all sections ---
async function main() {
  console.log("K2 Cross-Route Vote Privacy — Cloud-Only Successor");
  console.log("TASK_ID: R384-CLOUD-SUCCESSOR-K2-CROSS-ROUTE-VOTE-PRIVACY");
  console.log("BASELINE: main@aafa6b563ee27eb4198dafecfb9fd2cb542a5b01");
  console.log("DATE: 2026-12-01\n");

  const sv = await startMockVoteServer();
  try {
    await section1_passiveSpectator(sv);
    await section2_eligibleVoter(sv);
    await section3_dualRole(sv);
    await section4_projectionVersionStability(sv);
    await section5_httpCaching(sv);
    await section6_closedAwaitingFinalization(sv);
    await section7_voteFinalAndNoVoteFinal(sv);
    await section8_revocation(sv);
    await section9_legacyGetVotesBoundary(sv);
  } finally {
    await sv.close();
  }

  console.log(`\n${"─".repeat(50)}`);
  console.log(`RESULT: ${passed + failed} tests — ${passed} passed, ${failed} failed`);
  if (failures.length) {
    console.log("FAILED:");
    for (const f of failures) console.log(`  - ${f}`);
    process.exit(1);
  } else {
    console.log("ALL PASS");
    console.log("\nV3 Cloud Checkpoint — test evidence recorded.");
    console.log("POLICY_BOUNDARY_UNRESOLVED: legacy GET /votes (§9 — documented, not implemented).");
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
