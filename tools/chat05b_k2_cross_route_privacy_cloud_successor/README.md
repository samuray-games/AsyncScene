# K2 Cross-Route Vote Privacy — Cloud-Only Successor

TASK_ID: R390-CROSS-ROUTE-PRIVACY-SUCCESSOR-CORRECTION
SCOPE_STATUS: SOURCE_PERSISTED_REMOTE; isolated correction
ORIGINAL_CANDIDATE: aa75163f6248dd1e40c2e910d94d58c5478dc3fc (55/55 tested; preserved)
CONTAINMENT_BASELINE: main@bae8ebc32bc30f02498efeeeaa05c0b41b19b06d (#467 merged)
POLICY_REV: 2026-12-01-OWNER-CLOUD-FIRST-CHECKPOINT-BEFORE-TEST-V3
BRANCH: claude/gifted-faraday-hxvotc
OWNER: CODEX-07 (R388/R390 isolated scope-specific handoff)

## Relationship to original R383 candidate

The original CLAUDE-03 R380 candidate (branch `claude/c2-k2-cross-route-vote-privacy`)
was developed locally on a Mac and never pushed to GitHub. It remains frozen and
`LOCAL_ONLY_BLOCKED`. This cloud successor is a forward alternative, not recovery or
duplicate credit. Do not write to `tools/chat05b_k2_cross_route_privacy/`.

## Successor scope

Exclusive write scope: `tools/chat05b_k2_cross_route_privacy_cloud_successor/**`.
No gameplay-server writes, shared-server changes, R56/R333 work, remote D1, merge or
deployment. The pinned #461 implementation is a read-only stable dependency.

## Source behavior used by this model

Pinned PR #461 is commit `595532694fb2556637b55b27671237b41d52b7a6`,
`gameplay-server/src/worker.js`. Its `GET` and `POST /v1/battles/{id}/votes`
handlers both call `authorizeSpectator`. That helper requires an active,
battle-scoped spectator capability and an open legacy `gameplay_social_votes` row.
It does not filter on voting eligibility or participant role. The separate `issueSpectatorCapability` operation rejects a person who is already a participant (409); the legacy read helper itself does not repeat that check. The dual-role case is modeled as a stale/inconsistent role overlap, not as a supported capability issuance path.

The GET and POST handlers both call `ensureSocialVoteDeadline` and `closeSocialVoteIfDue`. POST then accepts only the exact choice body and delegates to `castSocialBallot`. GET returns `closedVoteResult`: vote ID/status, opened/deadline/closed timestamps, quorum,
human/NPC vote totals, A/B totals and `finalChoice`. Closing the 05B deadline sidecar
does not itself close the legacy vote row. During closed-awaiting-05C, an active
capability can therefore still read aggregates and the winning choice while the K2
battle projection reports `vote.status=closed`, clears eligibility, and omits tally,
choice and public social outcome fields until 05C finalizes.

This includes an ineligible/passive spectator capability. For a stale or inconsistent
dual-role state, the participant session receives the narrower K2 participant
projection, while a capability for the same actor can use the legacy GET route and
receive the full result; current issuance rejects that overlap.

## POLICY_BOUNDARY_UNRESOLVED

The route exists in the pinned candidate. The model reproduces its observed
authorization and response shape beside the K2 spectator and participant projections.
It demonstrates the confidentiality gap; it does not select the product remedy.

Protective alternatives for a product decision include retaining the route and its
current visibility, narrowing or removing the read route, or defining a caller-specific
response that withholds aggregate and final-choice fields. Each changes compatibility
or visibility expectations. No alternative is chosen here.

## Running the tests

```
node tools/chat05b_k2_cross_route_privacy_cloud_successor/test_cross_route_vote_privacy.mjs
```

Requires Node.js ≥ 18 with built-in `fetch` and loopback HTTP support. The harness binds
only to `127.0.0.1` and has no external service dependency.

## Cloud checkpoint

```
TASK_ID: R390-CROSS-ROUTE-PRIVACY-SUCCESSOR-CORRECTION
OWNER: CODEX-07 / claude/gifted-faraday-hxvotc
BASELINE: aa75163f6248dd1e40c2e910d94d58c5478dc3fc
CONTAINMENT: main@bae8ebc32bc30f02498efeeeaa05c0b41b19b06d
DURABLE_ROUTE: GitHub task branch; exact remote readback required for each increment
PERSISTED_INCREMENTS: 9f5a5f186317fa7bc5c8a717ed0430a6527fa69d; 5f438136adf78cc3169bed0506e371aaf8598b0d; e1bc91a5eab4c2a4ced374ae536ff12f007ca37b; a0c4f1bc0483cc6deb2543ff91a179445a1492fa; ee3d3e9a9baf0e35360b7688044147ebdb4fab07; ae268b8144e91c03e21eb8457aa5cf2bfb43c923; 019e3ca836c01fa1088ca1653b25a0dedee34ab1; b507b8b3e7e948529539995d7b60117a2f2f2c91; 565b4f5ad5100a5541819c4d8a9bf99ea5a812b3; 97cf8111407d7467f5266c3722eea5edef39341f
TEST_RESULT: first corrected suite attempt blocked by EPERM binding 127.0.0.1; latest remote files pass Node syntax checks; full suite not rerun because loopback remains unavailable
RAW_READBACK: mock_vote_routes.mjs 18948 bytes SHA256 6d8ac788215c1d18fc4c3406ad66cf42006fa6892258f1416736a20ed4a85ca9; test_cross_route_vote_privacy.mjs 18818 bytes SHA256 c4fb59630da91145cbe8c4daf0403c0522c9ae8bac6558802175655273795c66
PENDING: independent review and full-suite rerun in an authorized loopback-capable cloud context
POLICY_BOUNDARY: POLICY_BOUNDARY_UNRESOLVED
EXCLUSIONS: original Mac candidate, gameplay-server/, R56/R333, remote D1, merge, deployment
```
