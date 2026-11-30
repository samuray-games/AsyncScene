# Chat05C K2 DRAW terminal-record candidate

`SYNTHETIC_OFFLINE_ONLY`. This isolated executable model is not wired into gameplay-server, Worker, D1, runtime authority, economy, or deployment.

## Contract covered

- K2 accepts only a verified V129 `FINAL` for a confirmed mechanical `DRAW` and exactly one matching closed 05B sidecar.
- K2 `finalScore` is exactly `{A, B, total}` from the closed-vote aggregate. It is never copied from the tactical battle snapshot. The model validates integer field shape, nonnegative counts, odd quorum, count totals, majority winner, receipt binding, canonical sidecar SHA-256, and a ballot recount against the persisted aggregate.
- K2 stores the aggregate together with immutable `socialOutcome`, `recognizedOutcome`, receipt, sidecar digest, and snapshot reference. Mechanical DRAW remains unchanged.
- The separate K1 direct no-vote path records `socialOutcome=NONE` and `recognizedOutcome=mechanicalOutcome` for non-DRAW results. It omits `finalScore` from the terminal record and leaves its database field NULL.
- Exact replay is stable; conflicting terminal inputs reject. Terminal rows, outcomes, tactical context, sidecar, and ballots are immutable after terminalization. All four identity tables use `WITHOUT ROWID`, eliminating hidden-rowid replacement paths. Ballots reference the composite vote/battle pair; insert, update, delete, reassignment, and BEFORE INSERT duplicate guards resolve ownership through both vote and battle. The guards reject SQLite INSERT OR REPLACE and UPDATE OR REPLACE conflicts on terminal, battle, vote, and ballot primary/unique keys before REPLACE can delete an existing row; they do not rely on recursive_triggers. One SQLite transaction covers the terminal row and battle fields; `BaseException` failures roll back.
- No CANCEL or non-DRAW vote mapping is defined.

The sidecar digest fixture follows the V129 source field set. Receipt and snapshot verification are injected boundaries; included tests use synthetic callbacks and HMAC fixtures only. This does not authenticate a real issuer or establish native D1, production, or runtime behavior.

## Run

```sh
python3 -m unittest discover -s tests -v
```

The tests use in-memory SQLite and synthetic data only.
