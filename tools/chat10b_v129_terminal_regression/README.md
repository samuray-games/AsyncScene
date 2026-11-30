# Chat10B V129 strict terminal regressions

This package adds five synthetic cross-contract regressions around the strict
`applyCommitted05CTerminal(state, request, authority)` interface from the
pinned public PR478 fixture. It adapts selected negative cases from pinned
public PR479 V127 tests. It does not claim server, D1, worker, authority,
settlement, economy, or runtime behavior.

## Run

From this directory with Node.js 20 or newer:

```sh
node --test test/*.test.mjs
```

No package installation, network access, credentials, database, deployment,
or real battle data is used. The authority resolver and all identifiers are
synthetic test fixtures.

## Added cross-contract coverage

| Historical PR479 case | Existing PR478 V129 coverage | Added regression |
|---|---|---|
| V127-09B-10 wrong battle | V129-08 covers the CANCEL path | Wrong-battle FINAL rejects before resolver lookup |
| V127-09B-11 foreign FINAL receipt | V129-12 covers foreign CANCEL facts | Foreign FINAL fact cannot finalize B1 |
| V127-09B-12 foreign CANCEL receipt | V129-12 covers the isolated case | Foreign CANCEL after B1 terminal cannot alter synthetic B2 occupancy |
| V127-09B-06 occupancy generation | V129-26 covers CANCEL with stale occupancy | Stale B2 occupancy rejects FINAL without mutation |
| V127-09B-07 replay | V129-19 covers same-state CANCEL replay | Same receipt replay preserves later B2 occupancy |

Every rejection assertion compares the complete state and request snapshots.
The final replay assertion proves that a terminal retry leaves the later
occupancy map unchanged. These are synthetic model checks only.

## Provenance and limitations

See `PROVENANCE.md` and `FIXTURE_MANIFEST.json`. The original PR478 and
PR479 trees are not changed. The PR478 source fixture is copied byte-for-byte
from its pinned commit. PR479 is referenced by exact commit/path and case IDs;
its older V123 module is not used as the strict adapter.
