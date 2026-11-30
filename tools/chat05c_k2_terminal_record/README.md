# Chat05C K2 DRAW terminal-record candidate

`SYNTHETIC_OFFLINE_ONLY`. This is an isolated executable model for the K2 terminal record. It is not wired into `gameplay-server`, Worker, D1, runtime authority, economy, or deployment.

## Contract covered

- The K2 path accepts only a verified V129 `FINAL` receipt for a confirmed mechanical `DRAW` and matching closed sidecar.
- It preserves `mechanicalOutcome=DRAW`, records the immutable social signal (`A_SUPPORT` or `B_SUPPORT`), derives the recognized DRAW winner (`A_WIN` or `B_WIN`), and copies the exact opaque `finalScore` from the frozen confirmed battle snapshot.
- The snapshot's version, mechanical outcome, exact score digest, snapshot digest, and injected confirmation proof are checked in the same transaction as terminalization. The hash alone is not treated as authentication.
- One SQLite transaction writes the terminal record and outcome fields. Exact replay returns the same record; conflicting event/receipt/snapshot inputs reject without mutation.
- The vote set and terminal fields become immutable after terminalization. Updates are blocked when either the old or new battle is terminal, preserving exact-replay evidence across battle references.
- The separate K1 direct no-vote path records `socialOutcome=NONE`, copies a non-DRAW mechanical result to `recognizedOutcome`, and preserves the confirmed score. A DRAW cannot use K1 because it requires the K2 vote-final path.
- Incomplete/untrusted inputs, `CANCEL`, and non-DRAW vote mappings fail closed. This package defines no such mapping.

V129 receipt verification and battle-snapshot confirmation are injected boundaries. The included tests use synthetic verifier callbacks only; they do not authenticate a real issuer or establish that V129 can be safely wired into production. `finalScore` is treated as opaque canonical JSON because this candidate does not own or redefine the tactical score schema.

## Run

```sh
python3 -m unittest discover -s tests -v
```

The tests use only in-memory SQLite and synthetic inputs. PASS applies only to this candidate.
