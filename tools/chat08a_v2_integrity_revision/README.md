# Chat08A V2 Integrity Revision

**Pinned source:** `81b700a57f682229b87673d648db184b79322d4f` (PR #477)
**Derivative scope:** `tools/chat08a_v2_integrity_revision/**`
**Branch:** `claude/c2-08a-integrity-revision`

Offline synthetic fixture model correcting structural integrity issues found in the
independent critical review of PR #477. No production authority, shared server
integration, D1 access, or deployment.

---

## Corrections applied

### F3 — Canonical key formats

The original `keys.mjs` used non-canonical key tuples:
- `source-origin/v2` → corrected to **`event-origin/v1`**
- `npc-effect/v2` → corrected to **`npc-relationship-effect/v1`**
- `sourceRef.eventId` field → corrected to **`sourceRef.canonicalSourceEventId`**

The `npc-knowledge/v2` prefix was already canonical; the `sourceRef` field name correction
propagates through all key-derivation and storage paths.

### F5 — Fail-closed effect semantics

**Before (bug):** `commitKnowledge` committed the knowledge record, then validated
`effectAuthorization`. An invalid ticket returned `RECORDED_NO_EFFECT` with knowledge
already written — a partial state that cannot be retracted.

**After (fix):** `effectAuthorization` is validated via the opaque-ticket verifier
**before** any knowledge record is written. An invalid or absent ticket returns
`{ status: 'DENIED', reason: 'INVALID_EFFECT_AUTHORIZATION' }` and leaves state
unchanged.

### F7 — Utterance author immutability

**Before (bug):** Utterance author was enforced via `sourceSignature` matching but only
after the first record was stored; a second record with a different `authorId` for the
same `sourceOriginKey` could be committed if the signature matched a different binding.

**After (fix):** The first `authorId` committed for a given `sourceOriginKey` is locked
in `#authorBySourceOrigin`. Any subsequent `commitKnowledge` for the same
`sourceOriginKey` with a different `authorId` returns
`{ status: 'CONFLICT_QUARANTINE', reason: 'UTTERANCE_AUTHOR_CONFLICT' }` without
writing any record.

---

## Corrections NOT applied (open owner decisions)

### F4 — Contradiction-propagation policy

Whether and how to propagate contradiction signals across NPC knowledge when a source
event is later contradicted is an open product decision. No propagation policy is
implemented here. Callers must handle downstream consistency themselves until an
authorized design exists.

### F6 — Durable effectKey constraint / server-side CAS

The process-local `#effectApplied` set prevents duplicate effects within a single
process lifetime but does not survive restart, is not shared across processes, and
provides no native D1 or external database uniqueness guarantee. A durable constraint
requires a separately authorized production infrastructure change.

---

## Security boundary corrections

### Snapshot seal

The original `sealState()` used `fixtureSeal` — a deterministic HMAC-less string
derivable by anyone holding the domain, issuerId, and state values. The corrected
`sealState()` uses a **process-local HMAC ticket** from `ticket-authority.mjs`:

- Key: 32 random bytes generated once per `createMemoryModel()` call.
- MAC covers the JSON digest of the state.
- The returned ticket is an opaque frozen object; it cannot be serialized or forged.

**This is not anti-rollback.** A caller who retains a valid snapshot ticket from an
earlier state can restore to that earlier state. No external persistence or
monotonic-counter protection is provided. The original README's claim that this provides
"independently signed" or externally verifiable snapshots is **incorrect**; the HMAC
is process-local and disappears on restart.

### Authorization tickets

Authorization tickets (from `ticket-authority.mjs`) are WeakMap-backed. Because WeakMap
keys are object identity — not values — they cannot be forged from JSON input received
over a network or deserialized from storage. The `fixtureSeal` pattern they replace
could be forged by any caller that reconstructed the deterministic string.

---

## Module summary

| File | Purpose |
|------|---------|
| `keys.mjs` | Canonical key derivation, sourceRef validation, stableJson, copyJsonData |
| `ticket-authority.mjs` | Opaque-ticket factory (replaces fixtureSeal for auth) |
| `memory-model.mjs` | Corrected memory model: F3 keys, F5 fail-closed, F7 author lock |
| `test/memory.test.mjs` | Regression tests: F3/F5/F7 regressions + adapted originals |

---

## Validation

```
node --test tools/chat08a_v2_integrity_revision/test/memory.test.mjs
```

Independent critical review required before any production integration.
