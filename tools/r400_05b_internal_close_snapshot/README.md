# R400 internal closed-vote snapshot

Task-only, read-only snapshot over the actual Chat05A parent, Chat05B lifecycle sidecar, human/NPC ballot rows, and battle participants. It does not consult public GET output or modify source rows.

Run from repository root: `python3 -m unittest tools.r400_05b_internal_close_snapshot.test.test_snapshot -v`

Tests apply exact public migrations 0001–0011 on disposable in-memory SQLite. Migration 0011 is pinned to PR461 commit 595532694fb2556637b55b27671237b41d52b7a6. Other migrations are from the same public commit (0001 is also at baseline main 786b3d4306dfcd6674ad1fab58d9233134842775). No 0012 is included.

Only gameplay_social_vote_deadlines.status == closed proves 05B finality. Parent vote ID differs from per-ballot identities: human uses vote_id/person_id; NPC uses vote_id/fixture_slot plus fixture version. The snapshot recounts actual rows and validates deadline, quorum, majority, and battle binding.

The merged terminal-record canonical digest is computed from exact sidecar fields, but 0011 does not persist it. The actual receipt-gated validator requires a verified V129FinalReceipt, issuer proof, version, and confirmed battle snapshot binding, none of which the 05B tables provide. The candidate calls the actual terminal module's sidecar projection and digest helpers; it does not fabricate receipts or invoke receipt-gated validation. Terminal writes remain blocked.

No Worker, D1, production DB, public GET, private migration, or actual terminal transaction is used.
