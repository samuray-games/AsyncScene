# K2 Cross-Route Vote Privacy — Cloud-Only Successor

TASK_ID: R384-CLOUD-SUCCESSOR-K2-CROSS-ROUTE-VOTE-PRIVACY
SCOPE_STATUS: CLOUD_FIRST_READY
BASELINE: main@aafa6b563ee27eb4198dafecfb9fd2cb542a5b01
POLICY_REV: 2026-12-01-OWNER-CLOUD-FIRST-CHECKPOINT-BEFORE-TEST-V3
DATE: 2026-12-01
AUTHOR: claude/gifted-faraday-hxvotc (Claude Code, cloud session)

## Relationship to original R383 candidate

The original CLAUDE-03 R380 candidate (branch `claude/c2-k2-cross-route-vote-privacy`,
worktree `/private/tmp/AsyncScene_k2_cross_route_privacy_20261201`) was developed locally
on a Mac and never pushed to GitHub. It remains `LOCAL_ONLY_BLOCKED` per V3 §6.
This successor is a **forward alternative**, not recovery or duplicate credit.
Original scope `tools/chat05b_k2_cross_route_privacy/` is FROZEN; do not write to it.

## Successor scope

Write scope (exclusive): `tools/chat05b_k2_cross_route_privacy_cloud_successor/**`
No shared-server writes. No R56/R333 overlap. No gameplay-server/ dependencies.

## Policy references

- contracts/social-battle-spectator-v1.md (K2) — spectator projection, vote lifecycle
- contracts/social-battle-api-v1.md (K1) — participant projection, battle routes
- PR #461 (Chat05B) — durable vote deadlines, 05B sidecar `gameplay_social_vote_deadlines`
- R380 original assignment: "model both routes, voter/passive/dual role,
  closed-awaiting-finalization, distinct token/field filtering and no leakage"
- R384: Mac-independent development, Cloud Checkpoint V3

## POLICY_BOUNDARY_UNRESOLVED: legacy GET /votes

R380 explicitly noted: "do not accept filtering only new endpoint as remedy, old GET /votes
must be covered or privileges provably disjoint incl same actor dual roles."

The Chat05A `POST /v1/battles/{id}/votes` route (ballot submission) exists in main.
A hypothetical `GET /votes` or `GET /v1/battles/{id}/votes` read-back route is NOT defined
in K1, K2, Chat05A, or Chat05B at this baseline. Its scope, privilege boundary, and whether
it should exist remain POLICY_BOUNDARY_UNRESOLVED. Test §9 documents this boundary.
No test covers an actual GET /votes route until the policy question is resolved.

## Running the tests

```
node --experimental-vm-modules \
  tools/chat05b_k2_cross_route_privacy_cloud_successor/test_cross_route_vote_privacy.mjs
```

Requires Node.js ≥ 18 (uses built-in fetch and http). No additional dependencies.

## V3 Cloud Checkpoint receipt

```
TASK_ID:           R384-CLOUD-SUCCESSOR-K2-CROSS-ROUTE-VOTE-PRIVACY
OWNER:             claude/gifted-faraday-hxvotc
BASELINE_SHA:      aafa6b563ee27eb4198dafecfb9fd2cb542a5b01
BRANCH:            claude/gifted-faraday-hxvotc
SOURCE_COMMIT:     9b94a9b13740e68febd1f15a5f0f57984dd74f31
SNAPSHOT_STAGE:    SOURCE_COMMITTED_AND_TESTED
DURABLE_LOCATOR:   github:samuray-games/AsyncScene@claude/gifted-faraday-hxvotc
READBACK_ROUTE:    git fetch origin claude/gifted-faraday-hxvotc && git show HEAD:tools/chat05b_k2_cross_route_privacy_cloud_successor/mock_vote_routes.mjs
TEST_RESULT:       55/55 PASS (2026-12-01, cloud container)
PENDING_CHECKS:    independent review (medium risk)
RESTART_COMMAND:   node tools/chat05b_k2_cross_route_privacy_cloud_successor/test_cross_route_vote_privacy.mjs
EXCLUSIONS:        gameplay-server/, R56/R333 scope, shared-server writes, remote D1
POLICY_BOUNDARY:   POLICY_BOUNDARY_UNRESOLVED: legacy GET /votes (§9 — documented, not implemented)
```
