import { createCrossRouteVoteModel } from "../chat05b_k2_cross_route_privacy_cloud_successor/cross_route_vote_model.mjs";

export function probeClosedVote() {
  let now = 1_000;
  let generatedId = 0;
  const model = createCrossRouteVoteModel({
    now: () => now,
    createId: () => `post-vote-${++generatedId}`,
  });
  const battleId = "synthetic-battle-05b05c";
  const sidecarVoteId = "synthetic-sidecar-vote";
  const seeded = model.seed("battle", {
    battleId,
    legacyVoteId: sidecarVoteId,
    projectionVersion: 7,
    mechanicalOutcome: "DRAW",
    deadlineAt: 2_000,
    deadlineAtMs: 2_000,
    openedAtMs: 500,
    quorum: 3,
  });
  if (seeded.status !== 200) throw new Error("synthetic battle seed failed");

  const ballots = [];
  for (const [index, choice] of ["A", "A", "B"].entries()) {
    const token = `synthetic-capability-${index + 1}`;
    const actorId = `synthetic-voter-${index + 1}`;
    model.seed("capability", { token, actorId, battleId, eligible: true });
    const response = model.route({
      method: "POST",
      path: `/v1/battles/${battleId}/votes`,
      token,
      body: { choice },
    });
    if (response.status !== 200 || response.body.choice !== choice) {
      throw new Error(`synthetic ballot ${index + 1} rejected`);
    }
    ballots.push({ responseVoteId: response.body.voteId, choice });
  }

  now = 2_000;
  // This route emulates the legacy vote GET. Capture for schema comparison only;
  // it is expressly not treated as a trusted issuer or terminal authority.
  const closed = model.route({
    method: "GET",
    path: `/v1/battles/${battleId}/votes`,
    token: "synthetic-capability-1",
  });
  if (closed.status !== 200) throw new Error("synthetic close probe failed");
  return {
    provenance: "SYNTHETIC_UNTRUSTED_LEGACY_GET_MODEL_OUTPUT",
    seed: { battleId, sidecarVoteId, projectionVersion: 7, mechanicalOutcome: "DRAW" },
    postBallotResponses: ballots,
    closedVote: closed.body,
  };
}

export function missingTerminalContract(probe) {
  const output = probe.closedVote;
  const required = [
    "sidecarDigest",
    "ballotLedger",
    "battleId",
    "canonicalEventId",
    "receiptIssuerProof",
    "receiptSha256",
    "expectedVersion",
    "confirmedSnapshotSha256",
    "snapshotConfirmationProof",
  ];
  const missing = required.filter((field) => !Object.hasOwn(output, field));
  const postVoteIdsMatchSidecar = probe.postBallotResponses.every(
    (ballot) => ballot.responseVoteId === output.voteId,
  );
  if (!postVoteIdsMatchSidecar) missing.push("ballotToSidecarVoteIdBinding");
  return {
    verdict: missing.length === 0 ? "SYNTHETIC_CONTRACT_COMPLETE" : "BLOCKED_MISSING_TRUSTED_FIELDS",
    missing,
    usedAsAuthority: false,
    closedVote: output,
  };
}

if (process.argv[1] && process.argv[1].endsWith("run_seam.mjs")) {
  const probe = probeClosedVote();
  process.stdout.write(`${JSON.stringify({ probe, contract: missingTerminalContract(probe) }, null, 2)}\n`);
}
