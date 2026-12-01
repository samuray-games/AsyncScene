import assert from "node:assert/strict";
import test from "node:test";

import { missingTerminalContract, probeClosedVote } from "./run_seam.mjs";

const probe = probeClosedVote();
const contract = missingTerminalContract(probe);

test("actual 05B model emits a closed aggregate with no terminal envelope", () => {
  assert.equal(probe.provenance, "SYNTHETIC_UNTRUSTED_LEGACY_GET_MODEL_OUTPUT");
  assert.equal(probe.closedVote.voteStatus, "closed");
  assert.equal(probe.closedVote.countA, 2);
  assert.equal(probe.closedVote.countB, 1);
  assert.equal(probe.closedVote.finalChoice, "A");
  assert.equal(probe.closedVote.voteId, probe.seed.sidecarVoteId);
  assert.equal(probe.closedVote.battleId, undefined);
  assert.equal(probe.closedVote.projectionVersion, undefined);
  assert.equal(probe.postBallotResponses.every((b) => b.responseVoteId !== probe.closedVote.voteId), true);
});

test("cross-model adapter fails closed at the precise missing trusted contract", () => {
  assert.equal(contract.verdict, "BLOCKED_MISSING_TRUSTED_FIELDS");
  assert.equal(contract.usedAsAuthority, false);
  assert.deepEqual(contract.missing, [
    "sidecarDigest",
    "ballotLedger",
    "battleId",
    "canonicalEventId",
    "receiptIssuerProof",
    "receiptSha256",
    "expectedVersion",
    "confirmedSnapshotSha256",
    "snapshotConfirmationProof",
    "ballotToSidecarVoteIdBinding",
  ]);
});
