# Candidate regression matrix

| Case | Assertion |
|---|---|
| DRAW + closed V129 FINAL | mechanical DRAW unchanged; social support and recognized winner recorded; exact confirmed finalScore preserved |
| Snapshot integrity | wrong score digest and rehashed but unsigned score reject before mutation |
| Exact replay | returns stable record; vote rows cannot be changed, deleted, or transferred into a terminal battle after terminalization |
| Conflicting terminal receipt | rejected; prior state remains byte-identical |
| Mid-transaction failure | RuntimeError, KeyboardInterrupt, and SystemExit roll back terminal row and battle fields |
| Untrusted or incomplete authority | rejected before mutation |
| Open or mismatched sidecar | rejected before mutation |
| CANCEL and non-DRAW mapping | fail closed |
| K1 direct no-vote | separate non-DRAW record, social NONE, recognized mechanical result, exact score, stable replay; vote insertion blocked after terminalization |
| K1 with DRAW or vote present | rejected |
| Record/source mutation | terminal row, score and outcome fields cannot be updated or deleted |

All cases are synthetic offline SQLite tests. They do not exercise native D1, real V129 trust providers, real 05B vote closure, or production server integration.
