# R400 K2 strict spectator DTO seam

TASK_ID: R400-K2-STRICT-SPECTATOR-DTO
OWNER: CODEX-07
BASELINE: main@786b3d4306dfcd6674ad1fab58d9233134842775
BRANCH: codex/r399-k2-client-vote-seam
WRITE_SCOPE: tools/r399_k2_client_vote_seam/**

This isolated candidate adds a reusable strict validator for the K2 spectator
projection and public list summary shapes. It uses the unchanged SocialApi,
spectator UI, and accepted K2 route model; it does not copy or modify those
implementations. The validator enforces nested allowlists and the contract's
eight state combinations, including the wire-equivalent revealed/none states.
It checks shape and consistency only. It does not establish server read
authorization or prove that a `myBallot` value belongs to the viewer.

The in-process transport applies the validator to actual model output before
passing it to the unchanged client UI. A test-only public-list discovery shim
calls the actual model's per-battle route because the accepted model has no
`GET /v1/battles?scope=public` route. The shim is not a production route or
server implementation.

## Actual model mismatches

- The no-vote final row uses a non-DRAW mechanical result because a DRAW triggers voting.
  A negative regression rejects a seeded final no-vote projection with DRAW. The
  revealed/none row pair uses a genuine no-trigger result and an AUTHORED_TEXT trigger
  without a 05B sidecar; their wire output remains identical and no hidden trigger is inferred.
- For revealed and final states, the accepted model omits `dialogue` when the
  seeded battle has no dialogue. The K2 contract requires dialogue after
  reveal; the validator rejects that actual response. The harness does not
  repair it.
- After an eligible viewer casts a ballot, the accepted model returns both
  `vote.myBallot` and `vote.eligible: true`. K2 requires eligibility to be false
  when the viewer has already voted; the validator rejects that actual
  response. The harness does not repair it.
- Participant projections use schema version 1 and `participantNames.self` /
  `opponent`; the strict spectator validator rejects them.

The legacy `/votes` route policy remains `POLICY_BOUNDARY_UNRESOLVED`. This
candidate makes no policy choice and does not route the K2 client through it.

## Named checks and evidence limits

The executable file contains 23 individually named Node checks, including
actual model output for the eight states, strict nested and top-level rejection
cases, list summary validation, terminal boundaries, participant projections,
revocation, own-ballot shape and stale session responses. Passing DTO checks do
not prove server authorization, capability safety or ballot ownership. The
public-list shim does not demonstrate the missing server route.

The R415 follow-up also validates that vote-final `finalScore.A + finalScore.B` is
a safe integer equal to `total`, and that score majority agrees with
`socialOutcome`. For mechanical DRAW, `recognizedOutcome` must map from the
majority side as implemented by the accepted synthetic-only 05C DRAW adapter.
For non-DRAW, both mechanical-winner retention and a crowd-supported recognized
winner remain valid; the validator does not decide the K1 lead gate or set a
quorum constant.

Run from repository root:

    node tools/r399_k2_client_vote_seam/test_client_vote_seam.mjs

This is an isolated in-process candidate, not browser, HTTP server, production
or user acceptance. No existing client module, docs mirror, Worker, shared
server or accepted model is changed. R333/R56/#487 restrictions are preserved.


The R417 follow-up keeps the descriptor-normalized `finalScore` record for all
subsequent vote-final consistency checks. It never rereads nested score values
through getters or Proxy `get` traps. Named regression coverage confirms that a
valid proxy-backed score stays accepted while accessor-backed input is rejected
without invoking its getters.
