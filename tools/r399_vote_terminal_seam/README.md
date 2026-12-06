# R399 05B→05C terminal seam probe

`SYNTHETIC_OFFLINE_ONLY`. This candidate calls the actual exported 05B model and
the actual 05C Python `apply_k2_draw_vote_final` transaction. It does not create
an issuer, production receipt, trusted ballot ledger, Worker, or D1 integration.

## Result

The 05B `GET /v1/battles/:id/votes` model response is a closed-vote aggregate,
not an authorized terminal command. The probe labels it untrusted and does not
pass it to 05C as authority. It contains the aggregate fields needed to describe
the sidecar counts, but lacks a stored sidecar digest, per-ballot ledger, battle
identity, terminal event identity, issuer receipt and receipt hash, confirmed
battle version, or authenticated snapshot binding. Its `POST /votes` responses
return per-call `voteId` values that do not match the sidecar `voteId`.

Therefore cross-model terminalization fails closed. This probe does not report a
supported 05B→05C authoritative composition. The 05C transaction tests below
use a separate explicit synthetic fixture and injected test verifiers; they
exercise transaction behavior only and do not fill the missing 05B contract.

Mechanical `DRAW` and the separately recognized outcome are preserved in the
synthetic transaction tests. No voting rule or economy behavior is added.

## Run

From repository root:

```sh
node tools/r399_vote_terminal_seam/test_terminal_seam.mjs
python3 tools/r399_vote_terminal_seam/test_transaction_probe.py -v
```

The Node checks use in-process model routes. The Python checks call the real 05C
transaction directly against temporary in-memory SQLite databases. Run the two
commands directly in the shell; no test launches a child process or opens a
network socket.

## Exclusions

Read-only dependencies: `tools/chat05b_k2_cross_route_privacy_cloud_successor/**`
and `tools/chat05c_k2_terminal_record/**`. No shared 05B writes, migrations,
0011/0012, Worker, R333/R56/#487, D1, production, deployment, Mac, or paid
infrastructure.
