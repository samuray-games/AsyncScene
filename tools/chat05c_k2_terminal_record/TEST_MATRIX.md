# Candidate regression matrix

| Case | Assertion |
|---|---|
| K2 A-majority and B-majority finals | `finalScore` is `{A, B, total}` from closed vote; mechanical DRAW remains unchanged |
| Sidecar integrity | exact sidecar fields are hashed; stored and receipt digests bind; exactly one sidecar is required |
| Aggregate shape | reject non-integer/negative counts, even/tied quorum, inconsistent total counts, and winner mismatch |
| Receipt binding | reject different vote, choice, mechanical result, recognized result, or sidecar digest |
| Ballot recount and ownership | reject a sidecar aggregate that differs from persisted synthetic ballots; block cross-battle insertion and vote reassignment touching terminal vote |
| K1 no-vote | direct non-DRAW path omits `finalScore`, keeps database score NULL, and replays stably |
| Replay and conflict | exact replay stable; conflicting terminal receipt rejects without mutation |
| Atomicity | runtime and BaseException failures roll back all terminal and outcome writes |
| Immutability and REPLACE | reject same-key and cross-battle INSERT OR REPLACE for terminal, battle, vote and ballot rows; reject canonical-event and receipt unique conflicts; preserve original rows with recursive_triggers=0 |
| Hidden rowid surface | all identity tables are WITHOUT ROWID; explicit rowid replacement attempts fail without changing records |
| UPDATE OR REPLACE victims | reject battle, vote and ballot identity updates that would replace a terminal conflict victim; preserve records and K2 replay |
| Replacement rollback | a REPLACE conflict inside terminalization aborts the transaction and restores all original rows |
| Scope boundary | CANCEL, DRAW via K1, vote-present K1, and non-DRAW K2 mappings reject |

All cases are synthetic offline SQLite tests. They do not exercise native D1, real V129 trust providers, production server integration, or deployed behavior.
