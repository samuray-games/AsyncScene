# Cloud Checkpoint Guard

Isolated Node.js model for checking task-owned public source before any PR exists. No dependencies, hooks, CI, permissions, or shared policy changes.

## Pretest source checkpoint

From the authorized task branch, capture the task ID, owner, fixed baseline, exact branch/commit, safe path manifest, sizes, and SHA-256 values:

```sh
node tools/cloud_checkpoint_guard/bin/capture.mjs > /tmp/checkpoint-receipt.json
```

The capture fails on a dirty, ignored, or untracked task scope and requires the exact candidate SHA to be present at the remote branch. It reads committed blobs; it does not create a PR, contact GitHub's REST API, or execute candidate code.

Verify actual GitHub source bytes before testing:

```sh
node tools/cloud_checkpoint_guard/bin/verify.mjs /tmp/checkpoint-receipt.json
```

The verifier uses ordinary authenticated/authorized Git-over-HTTPS read access (`git ls-remote` and `git fetch`), confirms the live branch still points to the pinned SHA, proves baseline ancestry, compares the complete changed-path set, and hashes remote Git blobs. It is read-only with respect to the source branch and never runs candidate tests.

## Separate recovery and evidence statuses

Source persistence and byte verification return `SOURCE_PERSISTED_REMOTE` / `REMOTE_BYTES_VERIFIED`. Those statuses do not mean a fresh context recovered the files. Run the separate recovery verifier in the destination context after reconstructing the exact task tree:

```sh
node tools/cloud_checkpoint_guard/bin/verify-recovered.mjs /tmp/checkpoint-receipt.json <recovered-repo-root>
```

That command checks the destination's actual paths, regular-file types, sizes, and SHA-256 values without executing files. It reports byte recovery separately and explicitly says context identity was not attested by the receipt itself.

Private Drive evidence has a separate status. Public receipt metadata or a claimed digest cannot verify owner-only access or raw private bytes; until an authorized Drive readback proves those facts, the output remains `PRIVATE_EVIDENCE_NOT_VERIFIED`. This source verifier never sends private locators or payloads to GitHub.

## Candidate execution

Neither source verification nor recovery verification launches candidate code. Test execution is a separate explicit operation; it must first verify the restored manifest and inspect a strict Docker execution profile before starting any candidate test process. A temporary directory alone is not a sandbox. Safety checks must fail closed if network isolation, read-only candidate mount/root, non-root identity, dropped capabilities, seccomp, no-new-privileges, process/memory limits, or pinned image identity cannot be established.

## Narrow gate proposal (not wired)

The follow-up integration is one read-only verifier call in agent pretest and review handoff gates, requiring `SOURCE_PERSISTED_REMOTE` for the exact current HEAD. Test execution requires a separate explicit sandboxed runner receipt; independent recovery and private Drive verification remain distinct evidence. No hook, CI, permission, branch-protection, or shared-policy changes are included here.
