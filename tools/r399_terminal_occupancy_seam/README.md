# R399 terminal to occupancy seam

This isolated harness executes the pinned Python K2 terminal producer and the
pinned Chat10B applyCommitted05CTerminal consumer. It adds no production adapter
and no real authority.

Run from the repository root:

    K2_TERMINAL_RECORD="$(python3 tools/r399_terminal_occupancy_seam/test/k2_fixture.py)" node tools/r399_terminal_occupancy_seam/test/terminal_occupancy_seam.test.mjs

Requirements: Node.js 20+ (built-in node:test runner, no npm dependencies) and
Python 3.10+ standard library. The command runs a Python fixture first, then passes its JSON output through
an environment variable. This avoids subprocess restrictions in the test runner.
The fixture generates one synthetic K2 terminal record through actual
terminal_record.py. The occupancy tests import the actual Chat10B PR478 bridge
and vendored V128 model from the repository.

## Authority boundary

The K2 record contains battle ID, expected version, canonical event ID,
V129 receipt hash, vote ID, sidecar and snapshot digests, and terminal outcome
fields. It does not contain issuer, tenant, pair attempt, participant binding,
commit fence, verified/unique-commit markers, terminal receipt ID, or occupancy
generation. The harness hypothetically maps v129ReceiptSha256 to terminalReceiptId
and canonicalEventId to sourceEventId; neither mapping is defined by the source
contracts. K2 stores aggregate ballots by ballot ID, battle, source and choice;
it does not provide per-user ballot ownership.

The Chat10B consumer requires a separate readCommittedTerminal authority
resolver, validates its synthetic fact, participant pair and current occupancy
generation, and releases occupancy only on the simulated FINAL path. Its
resolver contract has no version field and applyCommitted05CTerminal does not
receive the K2 record. The test deliberately proves that a resolver fact with a
mismatched expectedVersion is still accepted. Therefore no legitimate
K2-to-10B production bridge is established here.

The synthetic completion test demonstrates only conditional downstream
behavior when a separate authority fixture supplies those missing facts. Its
commit fence, issuer, tenant, participant binding and commit markers are
explicitly synthetic. It is not verified 05C authority, an occupancy mutation,
or settlement. The consumer's FINAL result is
TERMINAL_FINAL_NO_SETTLEMENT_SIMULATED.

K2 terminal records do not define CANCEL. This harness does not call CANCEL.
It is limited to an isolated compatibility test; it does not duplicate the
existing five Chat10B regression cases.

