# R399 K2 client vote seam

TASK_ID: R399-K2-CLIENT-VOTE-SEAM
OWNER: CODEX-07
BASELINE: main@786b3d4306dfcd6674ad1fab58d9233134842775
BRANCH: codex/r399-k2-client-vote-seam
WRITE_SCOPE: tools/r399_k2_client_vote_seam/**

This isolated candidate loads the unchanged SocialApi and spectator UI source from
AsyncScene/Web/social/ and the unchanged K2 route model from
tools/chat05b_k2_cross_route_privacy_cloud_successor/. It does not copy either
implementation. The executable test uses a small fake DOM and injected fetch
transport in-process; it opens no socket and runs no browser.

## Verified contract gaps

The accepted model does not implement GET /v1/battles?scope=public, while the
spectator UI's actual SocialApi calls that route before loading a battle. The
test-only discovery shim derives summaries from real per-battle model responses.
This is a test seam, not evidence that the production list contract exists.

SocialApi returns parsed JSON without DTO validation. The existing spectator UI
also has no schema guard before reading DTO fields. The seam therefore checks
the accepted K2 spectator DTO before passing it to the actual UI, and returns
SPECTATOR_DTO_MISMATCH on a participant DTO or malformed projection. This is
candidate-only fail-closed evidence, not a claim that the accepted client already
has runtime DTO validation.

The model returns participant projections with schemaVersion 1 and
participantNames.self/opponent, while the spectator UI consumes
schemaVersion 2 spectator projections with participantNames.A/B. The seam
rejects this mismatch instead of rendering participant data as a spectator card.
The K2 client does not call the legacy /votes route. That route's authorization
policy remains POLICY_BOUNDARY_UNRESOLVED; this candidate selects no policy.

## Coverage

Open voting, closed-awaiting-05C K2 projection versus actual legacy GET response,
finalization, revoked capability, participant/spectator DTO shape, actor-scoped
own-ballot isolation, synchronous session clearing, and stale response rejection
are exercised against the actual model and actual client modules. Aggregate and
final-choice fields stay out of K2 pre-finalization DTOs.

## Run

From repository root:

    node --test tools/r399_k2_client_vote_seam/test_client_vote_seam.mjs

This is an isolated executable integration candidate. It is not browser or
production acceptance. No shared client, docs mirror, Worker, shared server,
accepted model, R333/R56/#487, remote D1 or deployment files are changed.

