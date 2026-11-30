# Candidate regression matrix

| Case | Assertion |
|---|---|
| DRAW + closed V129 FINAL | mechanical DRAW unchanged; social support and recognized winner recorded; exact finalScore preserved |
| Exact replay | returns byte-stable record; no duplicate or state change |
| Conflicting terminal receipt | rejected; prior state remains byte-identical |
| Mid-transaction fault | terminal insert and battle fields roll back together |
| Untrusted or incomplete authority | rejected before mutation |
| Open or mismatched sidecar | rejected before mutation |
| CANCEL and non-DRAW mapping | fail closed |
| K1 direct no-vote | separate record, social NONE, mechanical result retained, replay stable |
| K1 with vote present | rejected |
| Record mutation/deletion | SQLite triggers reject it |

All cases are synthetic offline SQLite tests. They do not exercise native D1, real V129 trust providers, real 05B vote closure, or production server integration.
