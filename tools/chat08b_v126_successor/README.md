# Chat08B V126-derived successor

**Label:** `CHAT08B-V126-DERIVED-SUCCESSOR`  
**Baseline:** `main@994c1234d9242cf72c0b725f617e4d50906725ea`  
**Write scope:** `tools/chat08b_v126_successor/**` only.

This is a separately labeled synthetic successor derived from the pinned public PR #477 V126 source cap. It does not recover or reconstruct the missing V127 original. The existing `tools/chat08b_v126_source_cap/**` source is read-only and unchanged.

## Regression being corrected

The V126 `SyntheticAuthority.decide()` writes its first singleton candidate immediately. If two valid alternatives arrive in separate calls, the first becomes `SELECT`; the second collides with the primary key. Then `commit_action()` can emit the first action, so reversing arrival order can change the outcome. The old R268-17 test supplied both alternatives together and did not exercise this path.

This successor stages candidate IDs and exact canonical candidate values against an immutable synthetic authority manifest seeded before arrivals. It refuses to seal until every declared member and value has been staged. Sealing the complete canonical set, recording the decision and marking it sealed happen within one SQLite transaction. A commit refuses an open or incomplete set. Multiple alternatives remain unresolved as test-only `NO_ACTION`; this records no newly approved production policy or gameplay authority.

## R274 subtype serialization

Candidate serialization now occurs and is validated before any candidate row is written. The canonical encoder handles the explicitly supported dataclass subtype and nested enum/dataclass fields with stable schema tags. Unsupported subtypes and values fail before staging and leave the database unchanged; a corrected candidate can retry the same declared member ID. The set digest covers the full serialized subtype data.

## Run and preservation

Requires Python 3.13+ and the standard library:

```sh
python3.13 run_regressions.py
```

The runner first creates and verifies a mode-0700 pre-test snapshot of this candidate and a SHA-256 manifest in a restricted local temporary directory, then runs tests from those exact snapshotted bytes against separate disposable synthetic SQLite files there. The snapshot is not an owner-private cloud backup and does not replace or attest any existing owner-private archive. On failure, it retains the pre-test snapshot, test databases and output log at the printed path; it never copies artifacts into the repository. On success it retains the same local evidence directory for inspection.

The test suite covers both candidate arrival orders, incomplete and malformed inputs, retry after serialization failure and injected rollback, atomic sealing, concurrent commits, immutable replay, and preservation of the V126 outer source-cap key. No network, private archive, real gameplay data, worker, D1 or deployment is used.

## Evidence boundary

All authorities and records are synthetic. Python SQLite results do not establish native D1 or production transaction guarantees. `NO_ACTION` behavior here is a model fixture, not a new owner-approved policy. No V127 original bytes are claimed recovered.
