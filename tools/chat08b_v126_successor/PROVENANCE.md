# Provenance and boundaries

## Pinned public input

The read-only source is PR #477 at exact HEAD `81b700a57f682229b87673d648db184b79322d4f`:

- `tools/chat08b_v126_source_cap/oracle.py`, copied byte-for-byte to `fixtures/pr477/oracle.py`; SHA-256 is recorded in `FIXTURE_MANIFEST.json`.
- Historical test reference: `tools/chat08b_v126_source_cap/test_oracle.py`, same pinned commit. Its hash is recorded for provenance; it is not copied or re-executed.

The new successor implementation is under `src/oracle.py`. The public source cap and vendor trees are not modified. The existing public PR #477 remains the source claim; this candidate has an independent target path and branch.

## Historical status

The R291 register records an isolated V126 action candidate and an unfinished recovery of original V127 bytes. This package is only V126-derived. It does not recreate, claim, hash, or imply recovery of V127 originals.

## Preservation

No owner-private archive or private checkpoint bytes are included, fetched, overwritten, or copied into this package. The candidate test runner makes a separate restricted local pre-test snapshot of the public fixture and new candidate files before executing tests. It retains the snapshot, SQLite state and log if tests fail. This local test snapshot is not a substitute for the existing owner-private checkpoint.

## Scope and truth

Only `tools/chat08b_v126_successor/**` is intended to change. The candidate is synthetic offline code. It does not establish a real source issuer, live 07B grant, real 08A effect, game action, Worker behavior, native D1, deployment, or runtime authority. The ambiguous-set `NO_ACTION` outcome is test-only and is not presented as owner-approved production policy.
