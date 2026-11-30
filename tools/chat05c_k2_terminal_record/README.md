# Chat05C K2 DRAW terminal-record candidate

`SYNTHETIC_OFFLINE_ONLY`. This is an isolated executable model for the K2 terminal record. It is not wired into `gameplay-server`, Worker, D1, runtime authority, economy, or deployment.

## Contract covered

- The K2 path accepts only a verified V129 `FINAL` receipt for a confirmed mechanical `DRAW` and a closed, matching sidecar.
- It preserves `mechanicalOutcome=DRAW`, records the immutable social signal (`A_SUPPORT` or `B_SUPPORT`), derives the recognized DRAW winner (`A_WIN` or `B_WIN`), and copies the exact opaque `finalScore` from the frozen confirmed battle row.
- One SQLite transaction writes the terminal record and the three outcome fields. Exact replay returns the same record; a changed event, receipt, or outcome is rejected without mutation.
- The separate K1 direct no-vote path records `socialOutcome=NONE`, copies a non-DRAW mechanical result to `recognizedOutcome`, and preserves the confirmed score. A DRAW cannot use K1 because it requires the K2 vote-final path. It rejects any battle that has a vote row.
- Unsupported `CANCEL` and non-DRAW vote mappings fail closed. This package defines no such mapping.

V129 verification is an injected boundary. The included tests use synthetic verifier callbacks only; they do not authenticate a real issuer or establish that V129 can be safely wired into production. `finalScore` is treated as opaque immutable JSON because this candidate does not own or redefine the tactical score schema.

## Run

```sh
python3 -m unittest discover -s tests -v
```

The tests use only in-memory SQLite and synthetic inputs. PASS applies only to this candidate.
