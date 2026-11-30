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
| Immutability | terminal/outcome/tactical, vote and ballot records cannot change after terminalization |
| Scope boundary | CANCEL, DRAW via K1, vote-present K1, and non-DRAW K2 mappings reject |

All cases are synthetic offline SQLite tests. They do not exercise native D1, real V129 trust providers, production server integration, or deployed behavior.
