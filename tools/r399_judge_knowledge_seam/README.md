# R399-08A-06 / R400 Judge Knowledge Seam

**Task:** R399-08A-06-JUDGE-KNOWLEDGE-SEAM (R400 trust boundary correction)  
**Branch:** `claude/r399-judge-knowledge-seam`  
**Baseline main:** `786b3d4306dfcd6674ad1fab58d9233134842775`  
**Status:** Candidate — independent critical review required before merge

---

## Purpose

Establishes an executable isolated seam from the accepted 08A NPC memory model
(`tools/chat08a_v2_integrity_revision/**`) to the accepted 06 judge snapshot/issuer
adapter (`tools/chat06_trusted_final_issuer/**`, `chat06-judge-fixtures/**`).

Maps `readForRecipient` output records toward `knownFacts` / `permittedKnowledgeByJudge`
contract entries, documenting all missing contracts explicitly and failing closed when
any required authority parameter is absent.

Does not alter any existing module.

---

## Read-only dependencies (not modified)

| Path | Pinned commit |
|---|---|
| `tools/chat08a_v2_integrity_revision/**` | `81b700a57f682229b87673d648db184b79322d4f` (PR #477) |
| `tools/chat06_trusted_final_issuer/**` | merged main |
| `chat06-judge-fixtures/**` | merged main |

---

## R400 trust boundary corrections

R399 had seven trust boundary issues. All are corrected in this version:

| # | Issue (R399) | Correction (R400) |
|---|---|---|
| 1 | `expectedNpcId` optional | Required — DENIED if missing |
| 2 | `expectedSourceSystem/EventId/Version` optional | All required — DENIED if missing |
| 3 | `referenceTime` optional | Required — DENIED if missing (without it, fabricated future `availableAt` passed) |
| 4 | `knowledgeKey` used as `claimId` without field validation | Parsed and verified against actual record fields — DENIED(`KNOWLEDGE_KEY_INCONSISTENT`) if mismatch |
| 5 | Provenance omitted `sourceEventVersion` | Version-inclusive: `JSON.stringify(['event-origin/v1', sys, eventId, version])` |
| 6 | CLAIM_BRIDGE returned `status:'OK'` + judge-consumable fact | CLAIM_BRIDGE always blocks; returns `status:'MISSING_CONTRACT'` + diagnostic-only result |
| 7 | Batch returned `status:'OK'` with facts + gap warning | Batch returns `status:'MISSING_CONTRACT'` when any contract gap encountered |

**Key principle (R400):** An unresolved contract must not produce successful authorized knowledge merely because the shape matches.

---

## Required opts (all mandatory — R400 trust boundary)

All five parameters must be supplied to `mapMemoryRecordToJudgeFact`. Omitting any
causes `DENIED(REQUIRED_PARAMETER_MISSING)`:

| Parameter | Purpose |
|---|---|
| `expectedNpcId` | Must match `record.npcId` — prevents foreign NPC records |
| `expectedSourceSystem` | Must match `record.sourceRef.sourceSystem` |
| `expectedCanonicalSourceEventId` | Must match `record.sourceRef.canonicalSourceEventId` |
| `expectedSourceEventVersion` | Must match `record.sourceRef.sourceEventVersion` — rejects stale versions |
| `referenceTime` | Canonical UTC ISO; `availableAt` must be ≤ this |

Additionally, `availableAt` must be supplied; its absence triggers `MISSING_CONTRACT(MISSING_AVAILABILITY_TIME)`.

---

## Supported mappings

| 08A kind | Result | Notes |
|---|---|---|
| `VERIFIED_OUTCOME` | `MISSING_CONTRACT(MISSING_CLAIM_BRIDGE)` + diagnostic | ✓ all checks pass; bridge absent |
| `VERIFIED_UTTERANCE` | `MISSING_CONTRACT(MISSING_CLAIM_BRIDGE)` + diagnostic | ✓ all checks pass; bridge absent |
| `HEARD_CLAIM` | `UNSUPPORTED_KIND` | ✗ rumor; rejected at kind check |

**Diagnostic** (for CLAIM_BRIDGE results) contains:
- `candidateClaimId`: `record.knowledgeKey` (the `npc-knowledge/v2` composite key)
- `candidateProvenance`: version-inclusive provenance tuple
- `candidateAvailableAt`: the supplied `availableAt`
- `note`: explicit warning that this is **NOT judge-consumable**

---

## Missing contracts

### MISSING_AVAILABILITY_TIME

08A memory records carry `addedAt` (a logical clock integer), not a wall-clock timestamp.
The 06 judge and issuer adapter require `availableAt` as a canonical UTC ISO string.

The caller must supply `availableAt`. Omitting it causes:
`{ status: 'MISSING_CONTRACT', gap: 'MISSING_AVAILABILITY_TIME' }`.

### MISSING_CLAIM_BRIDGE

This seam produces `candidateClaimId = record.knowledgeKey` — a JSON-encoded
`npc-knowledge/v2` composite key. These values will **not** match the `claimId`
values in battle input lines (e.g. `'claim_A1_fact_01'`).

**Judge-consumable facts are NEVER emitted while this bridge contract is absent.**
The seam returns diagnostic-only results (explicitly NOT judge-consumable).

This gap must be resolved by a separate authorized design contract before the seam
can produce actual judge knowledge.

### HEARD_CLAIM (UNSUPPORTED_KIND)

Heard claims (rumors) are not confirmed knowledge and cannot be mapped to judge
`knownFacts`. Attempting to map a `HEARD_CLAIM` returns `{ status: 'UNSUPPORTED_KIND' }`.

---

## Run

From the repository root:

```sh
node tools/r399_judge_knowledge_seam/test_judge_knowledge_seam.mjs
```

**Result:** 96/96 PASS (R400 — 14 sections including §14 trust boundary regressions)  
Node.js built-ins only. No sockets, no server, no D1, no Mac, no deployment.

---

## Scope

Write scope: `tools/r399_judge_knowledge_seam/**` only.  
No changes to 08A, 06, judge fixtures, PR491, F3/F4/F6, relationship effects,
R56/R333/#487 or any other existing module.  
No production authority, shared server integration, D1 access, or deployment.  
Draft for independent critical review.
