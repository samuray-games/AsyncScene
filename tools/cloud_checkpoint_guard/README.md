# Cloud Checkpoint Guard (R384 candidate)

This standalone Node.js model checks a checkpoint against an open draft PR and GitHub's current remote bytes. It deliberately has no dependencies and does not change hooks, CI, permissions, or shared policy.

## Checkpoint contract

The receipt binds the task ID, owner, exact baseline and candidate commit, the exact scope, PR locator, and a sorted path/size/SHA-256 manifest. The verifier independently reads the PR metadata, compares the baseline to candidate tree, rejects omitted or extra changed paths, fetches each file's actual bytes at the candidate SHA, and executes the preserved `.test.mjs` files from those fetched bytes in a fresh temporary directory. A claimed hash or test receipt by itself is never accepted as proof.

Only ordinary regular files under `tools/cloud_checkpoint_guard/` are accepted. Absolute paths, traversal, backslashes, duplicate paths, symlinks, submodules, deletions, truncation, stale PR heads, wrong task/owner/baseline/source, and mismatched remote bytes fail closed. The local preflight also rejects any modified, untracked, or ignored file under the task scope so it cannot be silently omitted from a source checkpoint.

Public GitHub is an authorized source publication route here. A private-evidence record may name only `owner-private-drive` plus a SHA-256; the receipt must not contain a private locator or payload. This model does not connect to Drive or certify a Drive readback. It makes no claim about external writers, all-surface fencing, crash-proof saves, zero data loss, production safety, or source authenticity beyond GitHub's API-reported PR identity and raw bytes.

## Use

After the task branch has been pushed and the open draft PR exists, capture a receipt from a clean task worktree. Keep the receipt outside the task scope so it cannot be mistaken for source.

```sh
node tools/cloud_checkpoint_guard/bin/capture.mjs <draft-pr-number> > /tmp/checkpoint-receipt.json
```

```sh
node tools/cloud_checkpoint_guard/bin/verify.mjs /secure/path/checkpoint-receipt.json <draft-pr-number>
```

The capture command refuses dirty, ignored or untracked files under the task scope and confirms the exact candidate SHA exists at the remote task branch before recording bytes from that commit. The verifier separately binds the receipt's PR number to the independently supplied argument, pinned task/owner/baseline/scope, actual GitHub PR metadata and raw source bytes. It executes the pinned preserved contract test from the fetched candidate. Successful verification emits `CLOUD_RECOVERABLE_VERIFIED` and a fresh test execution record containing the exact candidate SHA, manifest digest, command, runtime and output digest. Any missing prerequisite returns non-zero and `BLOCKED`.

## Gate proposal (not wired)

The narrow follow-up is to call this verifier from existing agent pretest and review handoff gates after independently reviewing this candidate. The hook should require a verified receipt for the current candidate before long tests or review; a changed candidate invalidates it. Keep GitHub source receipts separate from owner-private Drive evidence. Do not install or enable the hook, modify CI, permissions, branch protection or shared policy in this task.

## Known boundary

GitHub's public PR metadata and content endpoints are the trust source. This does not establish a signed human ownership claim or detect files outside the supplied execution workspace. The worktree check covers this exact checkout and exact scope; a general cross-host writer fence requires separate control-plane work. The recovery drill must use a disposable, isolated cloud container that fetches the exact published PR bytes without mounting the author checkout.
