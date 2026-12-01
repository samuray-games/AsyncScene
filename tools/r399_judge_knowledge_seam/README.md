# R399-08A-06 Judge Knowledge Seam

**Task:** R399-08A-06-JUDGE-KNOWLEDGE-SEAM  
**Branch:** `claude/r399-judge-knowledge-seam`  
**Baseline main:** `786b3d4306dfcd6674ad1fab58d9233134842775`  
**Status:** Candidate — independent critical review required before merge

---

## Purpose

Establishes an executable isolated seam from the accepted 08A NPC memory model
(`tools/chat08a_v2_integrity_revision/**`) to the accepted 06 judge snapshot/issuer
adapter (`tools/chat06_trusted_final_issuer/**`, `chat06-judge-fixtures/**`).

Maps `readForRecipient` output records to the `knownFacts` / `permittedKnowledgeByJudge`
contract used by the 06 judge evaluator. Documents all missing contracts explicitly.
Does not alter any existing module.

---

## Read-only dependencies (not modified)

| Path | Pinned commit |
|---|---|
| `tools/chat08a_v2_integrity_revision/**` | `81b700a57f682229b87673d648db184b79322d4f` (PR #477) |
| `tools/chat06_trusted_final_issuer/**` | merged main |
| `chat06-judge-fixtures/**` | merged main |

---

## Supported mappings

| 08A kind | Mapped to judge fact | Notes |
|---|---|---|
| `VERIFIED_OUTCOME` | `{ claimId, provenance, availableAt }` | ✓ supported |
| `VERIFIED_UTTERANCE` | `{ claimId, provenance, availableAt }` | ✓ supported |
| `HEARD_CLAIM` | — | ✗ unsupported (rumor; see below) |

**claimId** = `record.knowledgeKey` (the `npc-knowledge/v2` composite key from 08A)  
**provenance** = `sourceOriginKey(record.sourceRef)` (the `event-origin/v1` canonical tuple)  
**availableAt** = supplied by caller (see MISSING CONTRACT below)

---

## Missing contracts

### MISSING_AVAILABILITY_TIME

08A memory records carry `addedAt` (a logical clock integer), not a wall-clock timestamp.
The 06 judge and issuer adapter require `availableAt` as a canonical UTC ISO string
(e.g. `2026-01-01T00:00:00.000Z`) that must be ≤ `snapshotAt`.

**The caller MUST supply `availableAt`** when calling `mapMemoryRecordToJudgeFact` or
`buildJudgeKnowledgeFacts`. Omitting it causes the seam to fail closed with
`{ status: 'MISSING_CONTRACT', gap: 'MISSING_AVAILABILITY_TIME' }`.

No wall-clock timestamp source for 08A records is defined. This contract must be resolved
separately before this seam can connect to live authority records.

### MISSING_CLAIM_BRIDGE

This seam produces `claimId = record.knowledgeKey` — a JSON-encoded `npc-knowledge/v2`
composite key (e.g. `'["npc-knowledge/v2","fixture-v2:npc-...","fixture-v2:npc-...","fixture-v2:sys-...","fixture-v2:event-...","VERIFIED_OUTCOME",null]'`).

These `claimId` values will **not** match the `claimId` values in battle input lines
(e.g. `'claim_A1_fact_01'`) unless the battle input was explicitly constructed to reference
these composite key strings.

**Consequence:** A judge using seam-produced `knownFacts` scores identically to a judge
with empty `knownFacts` for any battle input that was not built with this seam in mind.
This is verified by §13 of the test suite.

No defined bridge between 08A `knowledgeKey`s and battle line `claimId`s exists. This gap
must be resolved by a separate authorized design contract before the seam affects judge
scoring.

### HEARD_CLAIM (UNSUPPORTED_KIND)

Heard claims (rumors relayed by other NPCs) are not confirmed knowledge and cannot be
mapped to judge `knownFacts`. Attempting to map a `HEARD_CLAIM` record returns
`{ status: 'UNSUPPORTED_KIND', kind: 'HEARD_CLAIM' }`.

---

## Run

From the repository root:

```sh
node tools/r399_judge_knowledge_seam/test_judge_knowledge_seam.mjs
```

**Result:** 71/71 PASS  
Node.js built-ins only. No sockets, no server, no D1, no Mac, no deployment.

---

## Scope

Write scope: `tools/r399_judge_knowledge_seam/**` only.  
No changes to 08A, 06, judge fixtures, PR491, F3/F4/F6, relationship effects,
R56/R333/#487 or any other existing module.  
No production authority, shared server integration, D1 access, or deployment.  
Draft for independent critical review.
