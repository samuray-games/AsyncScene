# Chat07B V126 Integrity Revision

Derivative of `tools/chat07b_v126_typed_issuer_oracle` (pinned source `838a7686020af11d52593c77aa41d6bac60b2a3f`).
Write scope: `tools/chat07b_v126_integrity_revision/**`

## Fixes applied

### F1 — Exact sourceRef version binding before knowledge commit

**Root cause (V126):** `fixture-authority.mjs` used a 2-part credential lookup key `[sourceSystem, canonicalSourceEventId]`, ignoring `sourceEventVersion`. A credential registered with version A could be matched by a commit supplying version B, causing a wrong-version row to silently satisfy the lookup and potentially lock out the correct version via CONFLICT_QUARANTINE.

**Fix:** `keyFor` now uses a 3-part key `[sourceSystem, canonicalSourceEventId, sourceEventVersion]`. Additionally, `typed-oracle.mjs` adds a `same(s.sourceRef, sourceRef)` guard after the credential lookup as belt-and-suspenders defense.

### F2 — Causal-root battle visibility at commit and read

**Root cause (V126):** Hiding a battle (calling `setVisibility(battleRef, false)`) did not suppress utterances or relay claims *about* that battle. The oracle checked `verifier.visibility(item.sourceRef)` (the action or claim event's own visibility) but not the visibility of the battle that the action `causalRootRef` pointed to.

**Fix:**
- At **VERIFIED_UTTERANCE commit**: checks `verifier.visibility(s.causalRootRef)` before accepting.
- At **HEARD_CLAIM commit**: resolves the action via `verifier.source(r.sourceRef, 'VERIFIED_UTTERANCE')` and checks its `causalRootRef` visibility.
- **Knowledge record**: `causalRootRef` is now stored in each knowledge item (non-null for utterances and claims).
- At **read time** (`readForRecipient`): if `item.causalRootRef` differs from `item.sourceRef`, its visibility is re-checked on every read.

### F6 — Remove v125CandidateEffectKey footgun (advisory)

`wire.mjs:buildKeys` no longer returns `v125CandidateEffectKey`. This field was returned for all kinds including HEARD_CLAIM and VERIFIED_UTTERANCE where effects are not permitted, creating a footgun for downstream consumers.

## F5 — Idempotent downstream effect-key ledger (revised)

**Not fixed in the oracle** (oracle behavior is correct: checkpoint restore causes NEW_KNOWLEDGE on re-commit, which is correct for a stateless oracle). Instead, `effect-ledger.mjs` provides a downstream deduplicator.

**Relationship-effect revision** (addresses PR #491 P2 independent review findings):

- `apply({ effectKey, knowledgeKey, effect, _fault? })` requires a non-null `effect: { npcId, delta }` and stores it **atomically** with the dedup marker via a single `Map.set`. The relationship state is always derived on demand from the entries Map (`relationshipState()` method) — no separate mutable state — so marker and effect are always consistent.
- `apply()` validates the canonical `npc-relationship-effect/v1` and `npc-knowledge/v2` JSON-array formats for both keys before accepting, and checks that `npcId`, `sourceSystem`, and `eventId` match between them (identity binding).
- `apply()` returns `CONFLICT_MISMATCH` when the same `effectKey` is re-delivered with a different `knowledgeKey`.
- `importLedgerState()` now validates key formats, identity binding, `appliedAt` as a positive finite number, and `effect` shape for every entry. Malformed or mismatched snapshots are rejected before the ledger is created.
- `_fault` injection parameter supports `'before_write'` (throws before `Map.set`; retry succeeds) and `'after_write'` (throws after `Map.set`; marker and effect are already recorded; retry deduplicates).
- No relationship policy is invented: `delta` values are provided by callers.

**Second independent review corrections** (R385 P2 findings; addressed in this revision):

- **P2.1** — same `effectKey` + same `knowledgeKey` + changed `effect` payload now returns `CONFLICT_MISMATCH EFFECT_PAYLOAD_CONFLICT`. Previously the changed payload was silently accepted as `DUPLICATE_SKIPPED`, allowing inconsistent state.
- **P2.2** — `effect.npcId` must equal the `npcId` encoded in the `effectKey`; `EFFECT_NPC_IDENTITY_MISMATCH` is thrown in both `apply()` and `importLedgerState()`. Previously a mismatched `npcId` could silently credit the wrong NPC's relationship state.
- **P2.3** — a null or missing `effect` throws `EFFECT_REQUIRED` before any Map lookup; the `effectKey` slot is not consumed. Previously a null effect was silently applied as a marker-only record and blocked a later valid delivery.
- **P2.4** — canonical domain validation added via `validId()` and `WIRE_KINDS` imported from `wire.mjs`: `effectType` must be `'verified_outcome'`; `npcId`, `sourceSystem`, `eventId`, and `recipientId` IDs must pass `validId()`; `wireKind` must be `VERIFIED_FACT` (the only kind that pairs with an effectKey via `wire.buildKeys`); relay must be null (enforced by C3).

**Input boundary trust contract correction** (R396 coordinator source inspection; addressed in this revision):

- **C5** — complete input boundary trust contract covering every caller-supplied surface. `apply()` normalizes its outer argument before destructuring. `importLedgerState()` normalizes its root argument and entries collection before iteration. Every effect and individual entry object is also normalized. All normalization uses `Object.getOwnPropertyDescriptor` to read values without invoking caller-controlled code. Rejects Proxy objects (`types.isProxy`), accessor descriptors (getter/setter), wrong prototypes, and non-dense arrays (including custom own `Symbol.iterator`) at every boundary. Exact validated values are stored — no re-reads from original caller objects after normalization.

**Preserved limitations (F1/F2/F6 unchanged):** External anti-rollback and D1 durability are not provided. Restoring from an earlier snapshot loses entries applied after that snapshot. This is a synthetic offline model only.

## Excluded

**F3 (re-read after regrant/un-hide):** No regrant or re-showing product policy invented here. This requires an owner decision per the PR #476 review.

## Scope

This is a synthetic offline fixture only. No production economy tables, no D1, no server integration. Separate independent critical review required before any production wiring.

## Tests

```
node --test tools/chat07b_v126_integrity_revision/test/oracle.test.mjs
```

128 tests: 63 ported from V126 (P17 updated per F2 behavioral change) + 3 F1 regression + 7 F2 regression + 4 F5 regression + 10 EL export/restore + 14 EL relationship-effect + format/import validation + 10 EL P2 corrections (EL-25–EL-34) + 4 EL invariant corrections (EL-35–EL-38) + 5 EL nested boundary (EL-39–EL-43) + 8 EL outer boundary trust contract (EL-44–EL-51).
