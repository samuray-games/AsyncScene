# K2 Cross-Route Vote Privacy — Cloud-Only Successor

TASK_ID: R391-CROSS-ROUTE-PRIVACY-PURE-MODEL-TESTS
SCOPE_STATUS: SOURCE_PERSISTED_REMOTE
ORIGINAL_CANDIDATE: aa75163f6248dd1e40c2e910d94d58c5478dc3fc (55/55 tested; preserved as ancestor)
CORRECTED_BASELINE: 025d136aa4f6242a161d3cea13c47dc6f7eb7dff
CONTAINMENT_BASELINE: main@bae8ebc32bc30f02498efeeeaa05c0b41b19b06d (#467 merged)
BRANCH: claude/gifted-faraday-hxvotc
OWNER: CODEX-07 (R391 continuation)
POLICY_REV: 2026-12-01-OWNER-CLOUD-FIRST-CHECKPOINT-BEFORE-TEST-V3

## Relationship to original R383 candidate

The original CLAUDE-03 R380 candidate (branch `claude/c2-k2-cross-route-vote-privacy`)
was developed locally on a Mac and never pushed to GitHub. It remains frozen and
`LOCAL_ONLY_BLOCKED`. This cloud successor is a forward alternative, not recovery or
duplicate credit. Do not write to `tools/chat05b_k2_cross_route_privacy/`.

## Scope and source provenance

Exclusive write scope: `tools/chat05b_k2_cross_route_privacy_cloud_successor/**`.
The original 55/55 HTTP candidate is preserved in history. No gameplay-server writes,
shared-server changes, R56/R333 work, remote D1, merge or deployment.

Pinned PR #461 source is commit `595532694fb2556637b55b27671237b41d52b7a6`,
`gameplay-server/src/worker.js`. Its GET and POST votes handlers both call
`authorizeSpectator`, then deadline helpers. GET returns the complete
`closedVoteResult`; closing the 05B sidecar does not close the legacy vote row.
The K2 spectator and participant projections keep aggregate tallies and final-choice
fields out of their pre-05C view.

The legacy helper checks active battle capability and legacy vote row status, not
eligibility or participant role. Current `issueSpectatorCapability` rejects an existing
participant. The stale/inconsistent dual-role test deliberately seeds an overlap to show
that `authorizeSpectator` itself does not repeat the role check. It is not a claim that
normal capability issuance permits that state.

## Shared model and test layers

`cross_route_vote_model.mjs` contains deterministic route decisions, authorization,
deadline transitions and K2 projections. The HTTP adapter in `mock_vote_routes.mjs`
calls that same model. Pure tests instantiate it directly with an injected clock and ID
factory; they use no HTTP server, socket, fetch, or external service.

Run the pure model suite:

```sh
node tools/chat05b_k2_cross_route_privacy_cloud_successor/test_cross_route_vote_model.mjs
```

Result on this checkpoint: **11 pure model checks passed; no socket opened.** Coverage
includes the pinned legacy GET response, closed-awaiting-05C tallies, passive and eligible
capabilities, stale/inconsistent dual-role overlap, revocation, K2 versus legacy response,
deadline closure, vote finalization, and no-vote finalization.

The existing `test_cross_route_vote_privacy.mjs` HTTP suite is preserved byte-for-byte
from the R390 baseline (blob SHA `79e58a11efe974ac9c87fe7112c08073b9c1d375`). It binds
only to `127.0.0.1` through the HTTP adapter. It is **pending transport verification**:
the selected Cloud environment denied listener creation with `EPERM`. Pure-model passes
are not HTTP acceptance. Do not bypass the listener restriction.

## POLICY_BOUNDARY_UNRESOLVED

The actual legacy GET route and its information-returning behavior are modeled.
Protective alternatives include retaining its current visibility, narrowing or removing
the read route, or defining a caller-specific response that withholds aggregate and
final-choice fields. Compatibility and visibility consequences require a product
decision. No alternative is selected here.

## Cloud checkpoint evidence

```
TASK_ID: R391-CROSS-ROUTE-PRIVACY-PURE-MODEL-TESTS
OWNER: CODEX-07 / claude/gifted-faraday-hxvotc
PARENT_HEAD: 025d136aa4f6242a161d3cea13c47dc6f7eb7dff
DURABLE_ROUTE: existing GitHub task branch; every increment fetched back before tests
PURE_TEST: node tools/chat05b_k2_cross_route_privacy_cloud_successor/test_cross_route_vote_model.mjs
PURE_RESULT: 11 passed; in-process; no socket
HTTP_TEST: preserved; PENDING_TRANSPORT_VERIFICATION (EPERM on 127.0.0.1 bind)
BOUNDARY: POLICY_BOUNDARY_UNRESOLVED
EXCLUSIONS: original Mac candidate, gameplay-server/, R56/R333, remote D1, merge, deployment
```

Raw source readback at this checkpoint:

```
cross_route_vote_model.mjs      13859 bytes  SHA256 f9c9d22c4c1e58bb309a2a3c12c8b97aaf1e99dee1ab73ab2aae43e60bac8dbd
mock_vote_routes.mjs             2341 bytes  SHA256 767dae27dabdb36c62bae58083b984bb960d993e9a1f0768cccc3ebabf2704f4
test_cross_route_vote_model.mjs  7677 bytes  SHA256 281c62f2581961ba42710f9d713b9062511653a16528728060421fa3541ae2fb
```

Separate independent review is required. Keep `POLICY_BOUNDARY_UNRESOLVED`.
