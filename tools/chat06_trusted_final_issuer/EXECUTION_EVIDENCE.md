# Execution evidence

- Baseline: `main@aafa6b563ee27eb4198dafecfb9fd2cb542a5b01`.
- Isolated branch: `codex/chat06-trusted-final-issuer-20261201`, created from that exact SHA and verified at the base before adding files.
- Write scope: `tools/chat06_trusted_final_issuer/**` only.
- Existing-scope check: exact baseline tree contains no `tools/chat06_trusted_final_issuer/**`; no other branch matched `trusted-final-issuer`. The existing Chat06 judge evaluator is the read-only dependency at `chat06-judge-fixtures/**`.
- Dependency source: `chat06-judge-fixtures/judge.mjs` and `fixtures.mjs` fetched from the exact baseline. Git blob IDs are recorded in `CANDIDATE_MANIFEST.json`.
- Execution environment: Node.js v24.19.0, disposable `/tmp/chat06-issuer-scratch` tree mirroring repository-relative import paths. The evaluator dependency copies were not edited.
- Regression execution: `node tools/chat06_trusted_final_issuer/tests/issuer.test.mjs` — **14/14 PASS**.
- Syntax checks: `node --check` passed for `issuer.mjs`, `fixtures.mjs`, and `tests/issuer.test.mjs`.

Coverage includes forged tickets, battle/event/version substitution, stale authority, unauthorized knowledge, snapshot-time binding, malformed input, exact replay, invalid judge skipping, insufficient valid judges, non-FINAL rejection, and the synthetic authority boundary. The evaluator's existing output was compared directly with the adapter projections.

This is isolated synthetic execution evidence. It does not establish real issuer authentication, durable or cross-process replay protection, production authentication, server integration, native D1, runtime behavior, or deployment. The adapter did not calculate any new score, tally, crowd vote, social outcome, or recognized result.
