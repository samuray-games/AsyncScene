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

## F5 — Idempotent downstream effect-key ledger

**Not fixed in the oracle** (oracle behavior is correct: checkpoint restore causes NEW_KNOWLEDGE on re-commit, which is correct for a stateless oracle). Instead, `effect-ledger.mjs` provides a downstream deduplicator: a consumer that receives `effectKey` from oracle receipts passes it to `ledger.apply()`, which guarantees the relationship effect is applied at most once regardless of checkpoint restores.

## Excluded

**F3 (re-read after regrant/un-hide):** No regrant or re-showing product policy invented here. This requires an owner decision per the PR #476 review.

## Scope

This is a synthetic offline fixture only. No production economy tables, no D1, no server integration. Separate independent critical review required before any production wiring.

## Tests

```
node --test tools/chat07b_v126_integrity_revision/test/oracle.test.mjs
```

77 tests: 63 ported from V126 (P17 updated per F2 behavioral change) + 3 F1 regression + 7 F2 regression + 4 F5 regression.
