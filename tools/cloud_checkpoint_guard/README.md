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

Neither source verification nor recovery verification launches candidate code. The separate sandbox runner requires the original receipt and an exact restored repository root:

```sh
node tools/cloud_checkpoint_guard/bin/run-sandbox.mjs /tmp/checkpoint-receipt.json /tmp/recovered-repo
```

It re-verifies remote source bytes and recovered bytes, copies only the verified scope into a new immutable image derived from the pinned `node@sha256:cc20f01f0ea153efb1ec65804424f45637920784bba93874171d228c386fcb5f`, then verifies the image archive against the receipt again. The test container has no host bind mounts, no secrets or custom environment, no network, a read-only root containing the candidate, numeric non-root user, all capabilities dropped, the Docker engine's verified built-in seccomp profile, no-new-privileges, and bounded memory, swap, CPU, PIDs, tmpfs and wall time. The timeout path kills and re-inspects the container, and reports an unknown execution state if exit cannot be verified. Its actual `docker inspect` configuration and exact command are checked before start. Containers are retained for evidence. If the daemon does not report its built-in seccomp profile, execution blocks. An explicit `seccomp=default` option is unsupported by the current Docker engine and is not used.

The command is fixed to one allowlisted test file in this scope; callers cannot choose a shell or arbitrary test path. Docker is invoked with a fresh empty client configuration so user proxy settings and credentials cannot be injected into the container environment. The immutable image removes the verified-bytes/started-bytes substitution window associated with a host bind mount. A host with control of the Docker daemon remains inside the trusted computing base; this guard does not claim kernel exploit resistance or universal writer fencing.

The fixed `execution-gate.test.mjs` entrypoint imports the checkpoint contract and source/recovery flow suites. It covers negative container configurations, manifest and receipt binding, unsafe paths, stale branch refs, omitted and missing remote bytes, exact recovery and symlink rejection, plus the harmless sandbox drill (non-root, read-only candidate bytes, no secret/proxy environment names and writable ephemeral `/tmp`). It does not rerun or credit the historical 12/12 suite.

## Narrow gate proposal (not wired)

The follow-up integration is one read-only verifier call in agent pretest and review handoff gates, requiring `SOURCE_PERSISTED_REMOTE` for the exact current HEAD. Test execution requires a separate explicit sandboxed runner receipt; independent recovery and private Drive verification remain distinct evidence. No hook, CI, permission, branch-protection, or shared-policy changes are included here.
