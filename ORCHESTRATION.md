# Asynchronia Orchestration Protocol

ORCHESTRATION_VERSION: 4.1
STATUS: ACTIVE
DIRECT_TASK_WRITES_TO_MAIN: FORBIDDEN
NO_OP_COMPLETION: FORBIDDEN

## Canonical loop

`owner scope -> ChatGPT technical direction -> current main -> isolated remote branch -> Claude Code or Codex implementation -> checks -> independent review of exact HEAD -> applicable separate operational approvals -> authorized code merge by the Dot`

Deployment verification and owner runtime acceptance follow. Only the existing automatic publication tied to an agreed merge is covered by the rule in `AGENTS.md`; other actions requiring separate authorization remain unchanged.

## Execution

Every task records its baseline, branch, exact read/write scope, stable-read dependencies, owner or lock, risk, validation commands and stop conditions. ChatGPT coordinates one assigned implementer per atomic task. A local worktree is optional. Use it under the repository's worktree safety rules when the execution surface needs it.

The disabled Control Room's slots, scheduled preflights, sender assignments and automation receipts are historical procedures. Ordinary work uses repository-native task handoffs. Preserve unique task identity, ownership, atomic reservation and evidence of actual execution. R56 remains subject to its no-duplicate rule.

### Shared game-server handoff (R292)

For each shared-server task, record the exact paths and stable-read dependencies, current refs, worktree and reservation state, and the recoverable checkpoint for any unfinished work. Preserve existing reservations and unfinished work until their ownership and release are verified. Unknown or conflicting claims block writes in the affected scope, and an unknown historical owner or release remains `UNKNOWN`. Sole exception: the narrowly scoped 05B forward-recovery procedure below may establish new responsibility only after every listed gate passes; it never proves historical release or clears another unknown claim. R56 remains reserved while dispatch is `UNKNOWN`.

Once the R292 policy is in `main`, verify the handoff for the task, record the previous owner's release where applicable, and acquire the task's atomic write reservation before editing. Apply the high-risk review and recovery requirements and obtain the applicable separate owner authorization for the operation.

### Recovering orphaned shared-server scope 05B (R333)

**Status: policy only.** This procedure defines how to decide whether responsibility can be recovered when the historical reservation receipt is missing or its owner cannot be verified. It does not assert that the former owner released the scope, authorize an immediate shared write, or itself enforce a lock. The owner’s approval of this design is not approval of a later write, migration, deployment, permission change, or merge.

**Case baseline.** The recorded #461 head is `595532694fb2556637b55b27671237b41d52b7a6` on `codex/chat05b-deadline-quorum-npc-20261031`; the approved design baseline is `main@f8710f263469dc2a6229037d2efbdc4c43bfe9df`. The previous claim owner and release remain `UNKNOWN`. The prior local inventory found no accessible #461 worktree but did not establish global absence of claims or uncommitted data. Do not repeat completed broad searches or convert their negative results into a release attestation.

**Initial scope.** Before recovery, record the exact write paths and stable-read dependencies for the proposed atomic task. The recorded #461 write paths are:

- `gameplay-server/CHAT05B_CONTRACT.md`
- `gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql`
- `gameplay-server/src/worker.js`
- `gameplay-server/test/private_api_local_test.mjs`
- `gameplay-server/test/test_chat05a_vote_registry_sql.py`

Stable reads include current `AGENTS.md`, `AGENTS.override.md`, `TASKS.md`, `PROJECT_MEMORY.md`, and `ORCHESTRATION.md`, plus the in-scope contract, migration 0011, affected tests, task state, and verified owner-private checkpoint metadata for candidate migration 0012. The recovery record must name the exact versions of each stable read and any additional source/dependency read required by the proposed task; do not use an unspecified “repository state” dependency. Record exact refs/SHAs and the proposed operation. Migration 0011 remains immutable; whether it is applied remains `UNKNOWN`. Keep candidate 0012 and its recovery material owner-private.

**Recovery gates.** Work through these gates in order; failure at any gate leaves the affected shared writes blocked.

**Fence determination (R1).** The independent review of the captured `main@f8710f263469dc2a6229037d2efbdc4c43bfe9df` baseline found no verified enforceable fence and set the outcome to `BLOCKED_NO_ENFORCEABLE_FENCE`. Keep that outcome until fresh, independently reviewable evidence establishes an effective control; this dated finding is not a claim that a future control can never exist.

1. **Preserve first.** Retain old refs, worktrees and all accessible dirty data in place. Where an owner-authorized recovery copy is available, capture exact paths and raw bytes, compute hashes, and independently read the copy back against its manifest. Do not reset, clean, stash, rebase, delete, overwrite, or reinterpret an old checkout. A missing checkout or inaccessible checkpoint is recorded as unavailable, not clean. If potentially overlapping unfinished data cannot be recovered and verified, block those paths.
2. **Exclude competing writers.** Identify relevant active tasks, branches, credentials, hooks, publishers and other write paths using fresh, scope-specific evidence. Lack of a local worktree, an expired timestamp, an unreachable owner, a clean checkout, or an empty search is not proof that a writer is excluded. Before transfer, an enforceable single-writer control must establish a fresh authoritative generation that rejects every prior, absent, or stale generation across every in-scope write and publication surface, including an unidentifiable old generation. If the system cannot prove that old credentials or writers are fenced, it must block or use separately authorized revocation and regrant under a verified control. A GitHub ref compare-and-swap that only records a claim, without enforcement by writers and publishers, is insufficient. If the repository has no verified control that can do this, return `BLOCKED_NO_ENFORCEABLE_FENCE`; propose the minimal separate control-plane work and obtain its exact owner authorization. Do not install controls, revoke access, or change branch protection under this procedure.
3. **Record succession.** Only after preservation and exclusion evidence is reviewable, the owner records a new succession decision naming the successor, scope ID, exact paths/dependencies, purpose, permitted operation, exclusions, checkpoint evidence, and unresolved uncertainty. This recovers forward responsibility; it does not backdate or fabricate the former owner’s release.
4. **Acquire one atomic reservation.** No authoritative reservation store is established by this policy. A separately authorized control-plane task must define, implement, and verify that store and its atomicity; Gate 4 cannot complete until that work exists and passes review. Then use the verified mechanism to create the next monotonically increasing reservation generation with one atomic create-if-absent or compare-and-swap against current authoritative state (not an unavailable historical receipt). Bind it to the scope ID, successor, exact paths and stable reads, current base/source SHAs, checkpoint digests, permitted operation, expiry, and owner decision. Preserve prior reservation records append-only. All writers and publishers must validate the current generation before accepting a write. A racing or duplicate acquisition loses without overwriting the winner. Expiry alone does not release a generation: invalidate/fence the old generation before a later acquisition. If atomicity or end-to-end fencing cannot be verified, do not claim a reservation and keep writes blocked.
5. **Authorize the actual task separately.** A valid reservation is necessary but not sufficient. Obtain any task-specific owner GO, required independent high-risk critical review on the exact HEAD, applicable recovery and migration approval, and checks before shared integration. Do not use this design PR or its eventual merge as that authorization.

**Fail-closed scenarios.**

| Case | Adverse evidence | Required outcome |
| --- | --- | --- |
| `UNKNOWN_OLD_CLAIM` | Prior owner or release cannot be established | Keep historical state `UNKNOWN`; never infer `WRITE_RELEASED`. Continue only after the other gates, including enforceable exclusion and a new owner succession decision. |
| `ACTIVE_COMPETITOR` | A competing writer, publisher, credential, or write path may still act | `BLOCKED` until that path is verifiably fenced; no shared write. |
| `MISSING_CHECKPOINT` | Potentially overlapping dirty work or a required private checkpoint is unavailable or fails raw-byte readback | `BLOCKED` for affected paths; preserve every accessible original. |
| `STALE_CLAIM` | Claim is old, expired, or owner is unreachable, but its generation is not proven invalidated | `BLOCKED`; age and silence are not release. |
| `R56_OVERLAP` | Proposed paths or effects overlap, or cannot be shown not to overlap, R56 or its unresolved dispatch | `BLOCKED`; preserve R56 `UNKNOWN` and its reservation; do not resend or reassign it. |
| `STALE_HEAD` | Main, a source path, or a checkpoint differs from the captured evidence | `BLOCKED`; recapture the affected evidence and repeat applicable review before reservation. Never force-update an old ref. |
| `DUPLICATE_RESERVATION` | Two requests race or a reservation already exists | Only the atomic compare-and-swap winner receives the generation; the loser stops without overwrite or write. |

**R56 scope and source-only comparison (pinned snapshot).** R56's exact scope is recorded in the owner-authored [#455 comment](https://github.com/samuray-games/AsyncScene/pull/455#issuecomment-7178918023); its dispatch/execution remains `UNKNOWN`. That comment lists the R56 requested paths at commit `c954283cc3512e13685793318c4ff4ef36587ed6`: `gameplay-server/src/territory-gate.mjs`, `gameplay-server/test/territory_gate_isolated_test.mjs`, and `gameplay-server/CHAT09A.md`. That comment establishes requested scope; it is not itself evidence of non-overlap. At the exact recorded #461 source commit `595532694fb2556637b55b27671237b41d52b7a6`, its five paths listed above have no path in common with those three R56 paths. In those pinned source snapshots, the R56 gate is a pure rule module marked as not runtime-wired, authenticating, locking, or persisting; its isolated test imports that module. The #461 worker imports the tactical resolver/lifecycle and social-vote contract, with no territory-gate import/reference in that source. Migration 0011 creates the Chat05B deadline/NPC-ballot sidecar tables and references `gameplay_social_votes`, not the R56 files. This supports only a source-snapshot path/import/schema non-overlapping finding for these exact commits. It does not establish runtime or deployment state, whether migration 0011 is applied, global absence of other writers or dirty worktrees, exhaustive future dependencies, historical ownership, or release. Keep R56 `UNKNOWN`, preserve its original reservation, do not resend it, and do not infer release. This bounded source-only finding does not clear that reservation or authorize a shared write. Recheck if either scope or dependency set changes; block affected writes whenever overlap cannot be excluded. Keep R292/R320, R56, R270, R298 and R302 in force. Keep raw checkpoints, credentials, private logs and personal data out of the public PR. A documentation rule, owner statement, PR merge, or CI pass is not a technical fence. No gameplay change, shared write, destructive recovery, D1/production mutation, access-control change, merge, or deploy is authorized here.

## Risk and independent review

Classify risk before implementation and update it when scope changes.

| Risk | Typical scope | Required checks |
| --- | --- | --- |
| Routine | Documentation and isolated, low-impact changes | Targeted static and scope checks, followed by independent standard review. |
| Medium | Ordinary behavior or CI changes with bounded impact | Targeted regressions and relevant contract or mirror checks, followed by independent standard review. |
| High | Security, authorization, privacy, economy or ledger, persistence, migrations, shared-server integration, or changes to safety and approval controls | Applicable threat, invariant, rollback and recovery checks, plus independent critical review. Confirm ownership and applicable raw-byte checkpoints and owner approvals. |

Use a reviewer agent separate from the author and its implementation session. Claude Code and Codex can review each other's code. In Codex, route standard work to `reviewer` and high-risk work to `critical_reviewer`. A critical review on any surface requires the corresponding independent, read-only critical-review capability. If that capability is unavailable, record the gap and block promotion. A standard review cannot satisfy it.

The reviewer reads the diff and relevant context at the exact base and HEAD, verifies scope and available checks, and records the reviewer/session identity, base SHA, full HEAD SHA, evidence, findings and verdict. A new HEAD invalidates the previous verdict. Keep the PR pending until an independent verdict covers the current HEAD and required checks have passed. The Dot may merge agreed code without a separate per-PR confirmation under `AGENTS.md`. High-risk code requires independent critical review on the exact head. Separate approvals for policy changes, other sensitive operations, and workspace or platform requirements are not removed.

## Completion modes

### Primary delta

Use one task-owned commit with exact changed paths, passing checks and a remotely verified branch head.

### Verified no delta

Allowed only when the objective is already satisfied on the current baseline and evidence proves zero authorized changes, protected content unchanged and required checks passing. Empty commits are forbidden.

## Safety

Never merge, rebase, reset, stash, clean, amend, cherry-pick or force-push user work without explicit authorization. A Git push is not deployment or runtime acceptance.

## Acceptance tiers

Record remote publication, static validation, independent review, deployment readiness and Safari evidence separately. Runtime acceptance is `PENDING_USER` until the owner supplies the required evidence and accepts the result. Draft publication, process changes and fixture checks alone do not advance game progress.
