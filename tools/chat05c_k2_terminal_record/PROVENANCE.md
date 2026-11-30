# Provenance and authority limits

Pinned public source: PR #474 at `f241914284637970eefd1e542dc2feae8e0b361a`.

- `tools/chat05c_v129_trusted_terminal_seam/bridge.py`, Git blob `10113115df5052c6b57fd977978dc836b5c5c0be`
- `tools/chat05c_v129_trusted_terminal_seam/seam.sql`, Git blob `e6c880b48092123533acb3ac8ea6c7f52bde8724`
- `tools/chat05c_v129_trusted_terminal_seam/BRIDGE_CONTRACT.md`, Git blob `a33d6d8e82e3101eb59b73a8f481c0b07c962dc2`

Those files remain unchanged in PR #474 and are read-only references. This package is a K2 adapter model, not a byte-identical V129 copy. Its receipt boundary follows V129's sealed `FINAL`, `vote_id`, `social_choice`, `mechanical_outcome`, `recognized_outcome`, and `receipt_sha256` semantics. New K2 fields are recorded separately and immutably.

Canonical outcome contract: Social Battles Plan, Chat 01, sections 1 and 5. Mechanical outcome remains separate from social support and recognized outcome. In a mechanical DRAW the confirmed vote winner may become recognized winner; without a vote `socialOutcome=NONE` and recognized outcome copies a non-DRAW mechanical outcome. A DRAW requires the vote-final K2 path. No non-DRAW vote conversion, CANCEL semantics, payout, reputation, or production authority is introduced.

All positive verifier callbacks and battle/vote rows in tests are synthetic. No V127 originals or private archives were used. No shared server files, migrations, D1, deployment, or production environment are involved.

K2 projection compatibility correction (canonical contract checked at `main@bd0bea69bdc7ceea2bf30bceebc3174e67bf7089`): the vote-final `finalScore` is derived only as `{A, B, total}` from the closed sidecar aggregate, after checking its tally shape, counts, quorum, winner, ballot recount, receipt binding, and sidecar digest. Tactical snapshot JSON remains internal confirmation context and is never emitted as `finalScore`. The direct K1 no-vote terminal record omits `finalScore`.
