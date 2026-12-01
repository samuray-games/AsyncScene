# R400 05C terminal version binding

This isolated synthetic gate imports the pinned PR478 consumer and leaves it unchanged.

## Contract finding

K2's `expectedVersion` is the version of its confirmed battle snapshot. K2 checks it against that snapshot in its terminal-record transaction and stores it in the terminal record. The strict 10B bridge separately binds tenant, battle, pair attempt, participant/person identity, and each participant's occupancy generation. Its resolver contract has no K2 snapshot version or authenticated mapping to that version. The K2 record also does not define tenant, pair-attempt, participant, or occupancy-generation bindings.

Battle snapshot version therefore cannot be treated as occupancy generation. This gate checks the available context and identity bindings and always refuses terminal application with `DENY_VERSION_BINDING_UNSUPPORTED`. It does not manufacture trusted version evidence from caller input, claim synthetic success, or call the consumer. The imported consumer remains the isolated target for a future contract-complete gate.

## Missing contract

A server-owned resolver must return a uniquely committed terminal record that transactionally or cryptographically binds tenant ID, battle ID, pair-attempt ID, participant IDs and person IDs, both occupancy generations, K2 confirmed snapshot version, K2 canonical event ID, terminal receipt identity, and a currentness condition that rejects stale context. The trusted active-context source must independently provide the matching battle snapshot version and current occupancy generations. The contract must define transaction ordering and replay across the stores. A client-provided resolver or version field is not authority.

## Offline check

```sh
node --test --test-isolation=none tools/r400_terminal_version_binding/test/gate.test.mjs
```

Read-only fixture dependencies are pinned at baseline `786b3d4306dfcd6674ad1fab58d9233134842775`:

- `chat10b_v129_terminal_regression/fixtures/pr478/terminal-bridge.mjs` Git blob SHA `70af411cce30f1e5fa7fe5e363439df5cddad717`
- `chat10b_v129_terminal_regression/fixtures/pr478/vendor/v128/product-model.mjs` SHA `6049d160002356b3bbfb9ebdc2a6ac34512e9be0`

The gate has no production authority, durable cross-system transaction, or external anti-rollback guarantee.
