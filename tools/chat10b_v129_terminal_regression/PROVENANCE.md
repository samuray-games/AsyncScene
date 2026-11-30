# Provenance and truth boundary

This is a task-owned offline regression candidate. It uses only public pinned
GitHub sources and synthetic test authority. It contains no private archive,
private digest, real account, or gameplay record.

## PR478 strict V129 source fixture

- PR: #478, pinned head `04d1a799307b7fd7316aa35cb8a5779b215897ed`.
- Strict adapter source:
  `tools/chat09b_v129_cancel_antifarm/terminal-bridge.mjs`.
- Required imported V128 fixture:
  `tools/chat09b_v129_cancel_antifarm/vendor/v128/product-model.mjs`.
- Both files are copied byte-for-byte into `fixtures/pr478/`; source hashes
  are in `FIXTURE_MANIFEST.json`.
- The imported V128 step and the fabricated 05C resolver are synthetic-only.
  No receipt authenticity or authority is established.

## PR479 historical negative cases

- PR: #479, pinned head `a12ddf8dfa09f0c32bb7e307ee9f2bdb6c9fc7ca`.
- Reference file:
  `tools/chat10b_negative_e2e/test/source-chat09b-v127.test.mjs`.
- Adapted cases: V127-09B-06, V127-09B-07, V127-09B-10, V127-09B-11,
  and V127-09B-12.
- PR479's legacy V123 model is intentionally not copied or executed. Cases are
  rerun through PR478's strict V129 interface. Original PR478/479 source and
  vendor trees remain untouched.

## Scope

Only `tools/chat10b_v129_terminal_regression/**` is intended for the
candidate PR. No game authority, shared server writes, worker, D1, deployment,
settlement, rewards, REP, or live occupancy behavior is implemented.
