import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { missingTerminalContract, probeClosedVote } from "./run_seam.mjs";

const pythonProbe = fileURLToPath(new URL("./transaction_probe.py", import.meta.url));
const probe = probeClosedVote();
const contract = missingTerminalContract(probe);

function runPython(caseName) {
  const child = spawnSync("python3", [pythonProbe, caseName], {
    encoding: "utf8",
    timeout: 10_000,
    maxBuffer: 256 * 1024,
  });
  assert.equal(child.error, undefined, child.error?.message);
  assert.equal(child.signal, null);
  assert.equal(child.status, 0, child.stderr || child.stdout);
  const result = JSON.parse(child.stdout);
  assert.equal(result.classification, "SYNTHETIC_ONLY");
  return result;
}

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

test("actual 05C transaction accepts and exactly replays a separate synthetic fixture", () => {
  const result = runPython("compose_replay");
  assert.equal(result.exactReplay, true);
  assert.equal(result.outcome.mechanicalOutcome, "DRAW");
  assert.equal(result.outcome.socialOutcome, "A_SUPPORT");
  assert.equal(result.outcome.recognizedOutcome, "A_WIN");
  assert.deepEqual(result.outcome.finalScore, { A: 2, B: 1, total: 3 });
});

test("actual 05C transaction rejects a sidecar aggregate that ballot recount disproves", () => {
  assert.equal(runPython("mismatched_aggregate").rejected, "CLOSED_SIDECAR_BALLOT_TALLY_MISMATCH");
});

test("actual 05C transaction rejects wrong battle identity and version", () => {
  const result = runPython("wrong_battle_version");
  assert.equal(result.wrongBattle, "BATTLE_NOT_FOUND");
  assert.equal(result.wrongVersion, "CONFIRMED_DRAW_VERSION_MISMATCH");
});

test("actual 05C transaction rejects conflicting receipt without mutation", () => {
  assert.equal(runPython("conflicting_receipt").rejected, "CONFLICTING_TERMINAL_RECORD");
});

test("actual 05C transaction rolls back callback failure atomically", () => {
  const result = runPython("rollback");
  assert.equal(result.rolledBack, true);
  assert.equal(result.stateUnchanged, true);
});
