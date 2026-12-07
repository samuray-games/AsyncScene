# K2 — Social battle spectator and crowd-vote API v1

STATUS: CONTRACT_DRAFT_FOR_REVIEW. Design only. No runtime, UI or server change is made or authorized by this file.
EXTENDS: K1 `contracts/social-battle-api-v1.md`, merged in `main@8067955d8a7cb903c970740f283b6de7d4776ab4` (#472).
BASELINE: branch base `main@d4dc39f55c6dd771b470bff08fd2c0c00a95b913`, checked against `main@f8710f26`; MEMORY_REV `2026-11-29-05B-RECOVERY-PR485-K2-FINAL-HEAD-REVIEW-R334` (R316 decisions applied and recorded; §9 contradiction fixed and independently reviewed — HEAD 696a94b5; R334 canonical state after PR #485 05B recovery policy). #484 merged in `main@50a30b0` — R320 policy recorded; R320 handoff verification for K2 server scope (previous-owner release, reservation, owner authorization) not yet recorded.
CANON SOURCES: R316 (public battle display), R294, R293, R295/R296, Chat04.0 PASS_DESIGN §2–§3,
Chat01 §4–§5, Tactical V1 design §16–§19 (V5–V11), Chat05A as merged in #460, Chat05B draft #461
(`gameplay-server/CHAT05B_CONTRACT.md`), Chat09B V123–V129 offline models (#478).

Designated server owner: Codex (gameplay-server, R292/R320; R320 policy recorded — #484 merged in `main@50a30b0`; R320 handoff verification for K2 server scope — previous-owner release, reservation, owner authorization — not yet recorded). Client owner: Claude Code.
Privacy and voting are high-risk: this contract needs independent critical review before any runtime work.

## 0. What exists today (checked 2026-11-28)

- `main` (05A, #460): `POST /v1/battles/{id}/votes` with body exactly `{"choice":"A"|"B"}` → `{voteId, choice, replayed}`.
  Auth is a per-battle spectator capability issued by an admin route. Same choice replays; a different choice →
  `409 BALLOT_IMMUTABLE`. Participants cannot receive a capability or vote. One vote per battle, opened at reveal
  only for trigger `DRAW`, `AUTHORED_TEXT` or `BOTH`. No closing, deadline, tally or read route.
- #461 (05B, draft): sidecar `gameplay_social_vote_deadlines` is the single lifecycle authority; `closed` plus the
  persisted counts and `final_choice` is terminal and immutable; NPC ballots fill only at/after the deadline and
  only while a quorum place remains. 05C must treat `closed` as the only proof of a final vote.
- 05C: final social outcome, receipt and outbox exist only as offline models (#474); no authoritative runtime yet.
- No spectator projection exists anywhere.

## 1. One feed, three outcomes

- A battle is one projection item `(kind: "battle", entityId: battleId)` with a `projectionVersion` (Chat04.0 §2).
  The unified feed and the «Споры» tab are two views of the same item; neither creates its own entity or copy.
  The crowd vote is part of that battle item, not a separate item and not a message.
- Three results stay separate fields and are never derived from one another, in server or client:
  `mechanicalOutcome` (resolver, immutable), `socialOutcome` (crowd support), `recognizedOutcome` (accepted result).
- How the final outcomes are produced depends on whether a vote was triggered (§1.1). The client never infers
  a final state from timing or from another field.

### 1.1 Eight projection states

The table covers all eight projection states; `phase` (§3) is listed for context.

| State | `phase` | When | `vote.status` | `eligible` | `socialOutcome` | `recognizedOutcome` | `finalScore` |
|---|---|---|---|---|---|---|---|
| **Waiting** | `waiting` | battle not yet revealed; K1 internal phases `created`, `waiting` or `committed` (per-side commit state is not shown) | `none` | `false` | absent | absent | absent |
| **Revealed, no vote, awaiting finalization** | `revealed` | battle revealed with `socialVoteTrigger = NONE`; finalization not yet complete | `none` | `false` | absent | absent | absent |
| **Revealed, vote trigger active, sidecar not yet created** | `revealed` | trigger `DRAW`/`AUTHORED_TEXT`/`BOTH`; 05B sidecar not yet created (unbound battle, or 05B not yet deployed/backfilled) | `none` | `false` | absent | absent | absent |
| **Vote open** | `revealed` | trigger `DRAW`/`AUTHORED_TEXT`/`BOTH`, 05B sidecar open | `open` | server decides (§4) | absent | absent | absent |
| **Closed, awaiting finalization** | `revealed` | 05B close committed (immutable), no 05C final record yet | `closed` | `false` | absent | absent | absent |
| **Vote final** | `final` | 05C final record consumed the closed vote | `closed` | `false` | `A_SUPPORT`/`B_SUPPORT` from 05C | from 05C | from 05C |
| **No vote** | `final` | battle final, `socialVoteTrigger = NONE` | `none` | `false` | `NONE` | `= mechanicalOutcome` (K1 §6), from the authoritative battle finalization | absent |
| **Expired** | `expired` | deadline passed before both sides committed (one or neither had committed) | `none` | `false` | absent | absent | absent |

- "No vote" never waits for 05B or 05C: K1 already defines its result. It needs no vote record, and the
  projection must not expect one.
- In "closed, awaiting finalization" the closed 05B counts and `final_choice` stay server-internal: no score,
  no leaning, no outcome is sent until the 05C final record exists.
- Expired battles (deadline passed before both sides committed) have no outcome fields at all.

## 2. Who sees which battle (R316 §1)

- Player battles are **public by default**. Any actor with a valid K1 session may read the spectator projection
  of a public battle.
- A non-public battle is visible only to its authorized recipients; to anyone else it is indistinguishable from a
  missing battle (same `404 NOT_FOUND`, no counts, no cursor gaps). K2 defines no way to make a battle non-public
  or to turn a non-public conflict public; that UX and its consent rules are not approved.
- A participant always gets the K1 participant projection; anyone else gets the spectator projection.
  The server decides by session, never by a client flag.

## 3. Spectator projection (R294 + R316)

Only server-confirmed, allowed fields. Never: actorIds, personIds, voteId, capability data, individual ballots,
intermediate counts, human/NPC breakdown, tactic types, resolution numbers or coefficients, private messages,
evidence, unconfirmed data.

```text
schemaVersion, battleId (opaque public entity id), projectionVersion, rulesVersion, phase,
participantNames {A, B}                          // confirmed current game names
// before reveal: nothing about choices, texts, colors, types or per-side commit state
// after reveal (R316 §3):
dialogue {A:{attack:{text, color}, defense:{text, color}}, B:{…}}
mechanicalOutcome  A_WIN | B_WIN | DRAW          // a draw has no winner
vote { status: none | open | closed, deadlineAt?, eligible: boolean, myBallot?: A | B }
// only in the terminal paths of §1.1 — no-vote final (K1 §6) or 05C final record (R316 §2):
socialOutcome      NONE (no-vote final) | A_SUPPORT | B_SUPPORT (05C)
recognizedOutcome  A_WIN | B_WIN | DRAW
finalScore {A, B, total}                         // 05C final record only: confirmed aggregate, e.g. 4:3 of 7
narrative?                                       // safe editorial text from 04.5 (R296); terminal states only
                                                 // (no-vote final or vote-final); absent in waiting,
                                                 // revealed-no-vote-awaiting, revealed-trigger-sidecar-not-created,
                                                 // vote-open, closed-awaiting-finalization and expired; built only
                                                 // from fields allowed in that terminal state
```

- `phase` for spectators is coarse: `waiting` / `revealed` / `final` / `expired`. Whether one side has committed is
  not shown. The server derives spectator `phase` from the §1.1 state, not from the raw K1 phase value:
  §1.1 "waiting" → `waiting`; §1.1 "revealed, no vote, awaiting finalization" or "revealed, vote trigger active,
  sidecar not yet created" or "vote open" or "closed, awaiting finalization" → `revealed`; §1.1 "vote final" or
  "no vote" → `final`; §1.1 "expired" → `expired`. K1 internal
  phases `created`, `waiting` and `committed` all map to §1.1 "waiting"; they are never forwarded to clients
  (§9 test below). Computing the §1.1 state is §6 work for the server.
- `vote.status` is `none` when there is no trigger, or when a trigger exists but no 05B sidecar has been created
  yet; otherwise it mirrors the 05B sidecar, and `closed` is set only by the 05B close transition. The eight
  states of §1.1 are the only allowed combinations.
- `socialOutcome`/`recognizedOutcome` appear only in the "no vote" path (K1 rule) or with the 05C final record.
- `finalScore` is present only together with the 05C final record, never in the "no vote" path, never while open
  and never in "closed, awaiting finalization". The quorum size is a server setting (the 7 in the example is not
  a canon value).
- `myBallot` is returned only to the voter who cast it.
- `projectionVersion` is a battle-level version that covers only fields identical for every viewer. It increments
  only when a publicly-visible field changes and must not change on a single-side commit, a ballot insert, or an
  NPC ballot fill during the vote.
- `ETag` is per-viewer: derived from `projectionVersion` plus the viewer's own `myBallot` and `eligible` values.
  `Last-Modified` must be derived from when `projectionVersion` last changed, not from the battle row's last
  update time. Responses containing `myBallot` carry `Cache-Control: no-store`; all other spectator responses
  carry `Cache-Control: private`. `Vary` by authorization (or `Vary: Cookie` when session is cookie-based).
  Responses must never be stored or served by a shared or CDN cache.
- `eligible` reflects whether the server will accept a ballot from this viewer. It does not encode the current
  ballot count or quorum-fill state; that check happens inside the ballot transaction.
- The participant projection (K1 §5) gains the same post-reveal `vote.status`, `socialOutcome`,
  `recognizedOutcome` and `finalScore` fields under the same §1.1 states; participants have `eligible: false`.
  K1 §5–§6 values `PENDING` remain valid for the participant view while a vote is open or awaiting finalization;
  the spectator projection omits those fields instead of sending `PENDING`.

## 4. Voting eligibility (R316 §4)

The server decides eligibility per vote and re-checks it inside the ballot transaction. The client only shows
buttons when `vote.eligible` is true; it never assumes that an invited player may vote. `eligible` is `false`
whenever `vote.status` is not `open`, and also once a viewer has cast a ballot for this vote; in that case the
client uses `myBallot` to show the confirmation («Твой голос учтён»).

Every ballot request first needs, fresh for this request: a valid K1 session (signature, epochs, revoke checked)
and server-side voter authorization for this battle (today: 05A spectator authorization; K2 proposes deriving it
from the session, §6). Then exactly one of three branches applies (05A + 05B rules):

| Branch | Condition | Result |
|---|---|---|
| **Exact replay** | this person already has a ballot in this vote with the **same** choice | `200 {choice, replayed: true}`, the stored receipt; no new row, no count change. Allowed also after close, after the deadline and with a full quorum. |
| **Changed choice** | this person already has a ballot with a **different** choice | `409 BALLOT_IMMUTABLE`, nothing changes (also after close). |
| **New ballot** | this person has no ballot in this vote | accepted only if: not a participant; sidecar open; trusted timestamp before `deadlineAt`; human + NPC ballots below quorum. Otherwise the matching error and no row. |

The open/deadline/quorum conditions apply only to the new-ballot branch.

K2 writes no economy or REP effects. Ballot receipts carry no economy. Whether and when canon voter economy
applies is the K1 §7 OPEN owner decision; K2 neither applies nor schedules it.

Chat09B: the existing offline models (V123–V129) cover battle cancellation, anti-farm on cancel, occupancy and
terminal receipts. They define **no** voter-eligibility rule. Additional limits (newcomers, alternate accounts,
farming through votes) stay OPEN-4 and are not invented here. Until they exist, which persons the server marks
eligible is an operator/owner decision, not "every invited player".

## 5. Routes (proposed; all require a K1 signed session)

| Route | Request → response |
|---|---|
| `GET /v1/battles?scope=public&cursor=` | → `{battles:[{battleId, phase, participantNames, voteStatus}], nextCursor?}`: public battles the caller is not a participant of, ordered by creation time (not update time), newest first; cursors must not encode update times or ballot counts |
| `GET /v1/battles/{battleId}` | participant → K1 projection; anyone else, public battle → §3 projection; else `404` |
| `POST /v1/battles/{battleId}/votes` | existing body `{"choice":"A"|"B"}` → `{choice, replayed}` (voteId is not returned to clients) |

- The three ballot branches of §4 decide the response. Every HTTP attempt is freshly signed (K1 §1.2); the replay
  is recognised by person + vote, not by nonce.
- Errors, new-ballot branch: `409 PARTICIPANT_CANNOT_VOTE`, `409 NOT_ELIGIBLE`, `409 VOTE_NOT_OPEN` (no vote
  trigger, battle not revealed, or trigger active but 05B sidecar not yet created), `409 VOTE_CLOSED` (closed,
  deadline passed or quorum full). Changed choice:
  `409 BALLOT_IMMUTABLE`. Failed session/authorization: `401`/`404` as in K1.
- Ballot insert, nonce consumption and session/revoke re-check happen in one D1 transaction (K1 §0, §1.2).
- `A`/`B` are battle sides; the UI labels them with participant names only.

## 6. Server work required (Codex, designated server owner per R292/R320 — R320 policy recorded; handoff verification for K2 scope not yet recorded; after K1 and in R292 order)

1. Session-based voter identity (K1 session → person) in place of client-held spectator capabilities.
2. Visibility (public by default) and the `scope=public` list with opaque cursors.
3. §1.1 state computation from K1 battle state + vote trigger + 05B sidecar state + 05C record existence;
   spectator `phase` derived from the §1.1 state (§3 mapping), never from the raw K1 phase value.
4. Spectator projection with a field-level allowlist (§3); colors only after reveal.
5. Vote state from the 05B sidecar (`status`, `deadlineAt`, `eligible`, `myBallot`).
6. **No-vote path**: `socialOutcome = NONE` and `recognizedOutcome = mechanicalOutcome` from the authoritative battle finalization directly (K1 §6); no 05B or 05C involvement.
   **Vote-final path**: `socialOutcome`, `recognizedOutcome` and `finalScore` only from the 05C final record (after 05B closes); never from the open vote and never from the in-flight 05B sidecar.
7. 05B sidecar creation at reveal for triggered battles; for battles already revealed before 05B deploys, a
   server-side backfill plan is required before runtime (open vs. absent sidecar must be distinguishable); the
   no-trigger finalization path (§1.1 "No vote") must not wait for a sidecar that will never exist. The plan must
   also define: (a) a timeout or terminal transition for triggered battles where a sidecar is never created so
   participants are not permanently blocked — this transition requires either mapping to an existing §1.1 state
   with defined `socialOutcome`/`recognizedOutcome`, or an amendment to §1.1 (the current "No vote" state is
   defined for trigger `NONE` only; a timed-out triggered battle fits no existing state); (b) reconciliation for
   05A ballots already accepted in battles revealed before 05B — no drops and no double-counting when the sidecar
   is backfilled. Both require the R292/R320 server-owner handoff and a separate approval before proceeding.
8. K2 definitions in `contracts/social-battle-api-v1.schema.json` after K1 merges (one schema file, no copy).

## 7. Client UX (first version)

- In the «Споры» view: a list «Бои в городе» under «Бои с людьми» with names and a short status
  («Идёт бой», «Толпа решает», «Итог признан», «Время вышло»). The same battle item renders in the unified feed later.
- Spectator card keeps the V5 chess order of the four replies. Before reveal: grey plates and
  «Бой идёт. Реплики откроются после ходов обоих». After reveal: real colors and texts, names, «Атака»/«Защита».
- Under the dialogue, as separate lines: «Механически: победа Ани» / «Механически: ничья»; then the vote:
  - revealed, `vote.status: none` (states 2 and 3 — no trigger, or trigger active but sidecar not yet created):
    «Результат ожидается.» (no crowd line, no buttons, no outcome, no score; for non-DRAW battles the client
    cannot distinguish these two states without a trigger field — see OPEN-8; for DRAW battles the presence of
    a trigger is inferable from `mechanicalOutcome`, though the exact trigger value is not);
  - open and `eligible`: «Поддержать Аню» / «Поддержать Борю»; after voting «Твой голос учтён: за Аню»;
  - open, not eligible: «Толпа решает» without buttons;
  - closed, awaiting finalization: «Голосование закрыто. Итог подводится.» without buttons, score or leaning;
  - closed, 05C final present: «Толпа поддержала Аню · 4:3» and «Признанный итог: победа Ани»;
  - no vote (battle final without trigger): only «Признанный итог: победа Ани» (or «ничья»), no crowd line, no score.
- Participants see the same crowd lines in their card, never vote buttons.
- All text via `textContent`; the client renders the projection as given and computes no outcome.

## 8. Open owner decisions

- OPEN-4: additional voter limits (newcomers, alternate accounts, vote farming) — Chat09B; not defined in current artifacts.
- OPEN-5: UX for choosing a non-public battle and its consent (R316 §1 leaves it unapproved).
- OPEN-6 (R293): account deletion and `participantNames` — what a spectator sees if a participant deletes their
  account; whether a deleted-then-re-registered person may cast a new ballot in the same vote (ballots are keyed
  by person). R293 requires a separate erasure/anonymization design and owner approval before this is defined.

- OPEN-7: quorum-full probe — a voter who has not yet cast a ballot can probe quorum-full status by receiving
  `VOTE_CLOSED` on a new-ballot attempt during an open vote. This one bit of intermediate count information is
  a residual risk; the K1 §7 / OPEN-4 owner decisions on eligibility may further limit it. Owner decision needed
  to accept or mitigate.
- OPEN-8: trigger visibility in the spectator projection — `socialVoteTrigger` (or a boolean derived from it)
  is not currently in the §3 allowlist. R294 must classify whether the trigger value may appear in a spectator
  response. Note: a `DRAW` trigger is already inferable from `mechanicalOutcome` (K1 §6: a draw always produces
  trigger `DRAW` or `BOTH`). For non-draw voted battles, once the vote opens (state 4, `vote.status: open`),
  `AUTHORED_TEXT` is inferable from `open` + non-DRAW `mechanicalOutcome`, so for battles that reach state 4
  keeping the trigger out of state 3 only delays disclosure by one state transition — the R294 decision should
  be made with that in mind (unbound battles and battles that never get a sidecar may never reach state 4 and
  for them the trigger stays hidden unless the §6.7(a) terminal transition reveals it). Until the owner decides,
  non-DRAW states 2 and 3 produce identical spectator payloads for viewers without a ballot, and the client shows
  the same text for both (§7); a 05A voter in state 3 additionally receives `myBallot` (see OPEN-9/OPEN-10).
- OPEN-9 (deferred to §6.7 scope): `myBallot` source in state 3 — §6.5 derives `myBallot` from the 05B sidecar,
  but state 3 has no sidecar; a 05A voter's ballot must come from 05A ballot storage. §6.5 must be amended when
  the §6.7(b) reconciliation plan is defined.
- OPEN-10 (deferred to §6.7 scope): UX for a state-3 viewer who holds a 05A ballot — §7 shows «Результат
  ожидается.», but §4 says the client uses `myBallot` to show «Твой голос учтён». Which line wins is not yet
  defined; resolution requires the §6.7(b) reconciliation plan and owner approval.

Closed by R316: battle visibility (public by default), final score display (confirmed aggregate after close only),
colors for spectators (after reveal only).

## 9. Required negative tests (before any runtime claim)

- Spectator payloads (network, not DOM) never contain actorIds, personIds, voteId, other ballots, intermediate
  counts, human/NPC split, tactic types, resolution numbers, or anything about choices before reveal.
- Waiting (K1 `created`, `waiting` or `committed` — zero, one or both sides committed, not yet revealed):
  spectator projection has `phase: waiting`, no dialogue, `vote: {status: none, eligible: false}` (no
  `myBallot`, no `deadlineAt`), no per-side commit indicator, and the same `projectionVersion` across all
  three K1 phases (ETag may differ per viewer by their own fields, but not by any commit event).
- Expired (one side committed before deadline, other did not): spectator projection has `phase: expired`,
  `vote: {status: none, eligible: false}` (no `myBallot`, no `deadlineAt`), no outcome fields
  (`socialOutcome`, `recognizedOutcome`, `finalScore` absent), no per-side commit indicator, and the same
  `projectionVersion` as neither side having committed.
- Revealed, no vote, awaiting finalization (trigger NONE, before K1 `final`): `phase: revealed`, dialogue visible,
  `mechanicalOutcome` present, `vote.status: none`, `eligible: false`, no `socialOutcome`, `recognizedOutcome`,
  `finalScore` or narrative; projection must not include any finalization outcome before K1 reaches `final`.
- No-vote final: a battle finalized with `socialVoteTrigger = NONE` and no vote record yields `vote.status = none`,
  `eligible = false`, `socialOutcome = NONE`, `recognizedOutcome = mechanicalOutcome`, no `finalScore`, and does not
  wait for 05B/05C.
- Closed, awaiting finalization: after the 05B close and before a 05C final record the projection has
  `vote.status = closed`, `eligible = false` and no `socialOutcome`, `recognizedOutcome`, `finalScore` or leaning;
  a new ballot is rejected.
- No `finalScore`, `socialOutcome` or `recognizedOutcome` in a vote path before the 05C final record.
- `narrative` is absent in the waiting, revealed-no-vote-awaiting, revealed-trigger-sidecar-not-created,
  vote-open, closed-awaiting-finalization and expired states; it may appear only once the battle reaches a
  terminal state (no-vote final or vote-final) and only if a 04.5 record exists for that state.
- Ballot branches, each after close, after the deadline and with a full quorum: exact replay returns the stored
  receipt with `replayed = true` and no count change; changed choice → `BALLOT_IMMUTABLE`; new ballot → rejected
  with no row. Also while open: exact replay, changed choice and a new ballot each behave as §4.
- A non-public battle and a missing battle give identical responses to a non-recipient.
- A participant and a non-eligible person cannot vote; a second different ballot conflicts; a replayed ballot does not
  double count; concurrent duplicate ballots produce one row; a **new** ballot after close is rejected; exact replay
  after close returns the stored receipt with `replayed = true` and no count change.
- A revoked session cannot vote even if the ballot request was signed before revoke.
- Reload or a second device shows the same `myBallot`; no other viewer sees it.
- ETag is per-viewer: voter X's ETag changes after X casts a ballot; voter Y's ETag does not change because
  X voted. After X votes on device 1, device 2's request with the pre-vote ETag gets `200` with the current
  projection including `myBallot`, never a `304`. Responses are never served from a shared cache.
- Revealed, vote trigger active, sidecar not yet created: `phase: revealed`, `vote.status: none`,
  `eligible: false`, no `socialOutcome`, `recognizedOutcome`, `finalScore` or `narrative`; a **new** ballot
  request returns `409 VOTE_NOT_OPEN`. For non-DRAW battles the spectator projection is identical to "revealed,
  no vote, awaiting finalization" for viewers without a ballot — no trigger field in the §3 allowlist (OPEN-8).
  For DRAW battles the presence of a trigger is inferable from `mechanicalOutcome = DRAW`, though `DRAW` vs
  `BOTH` is not distinguishable. A 05A voter who already holds a ballot in this state receives `myBallot` under
  the same rule as §3 (returned only to the voter who cast it); the exact-replay and changed-choice branches of
  §4 still apply (open/deadline/quorum conditions apply only to new ballots).
- Spectator `phase` is never `created` or `committed`; a projection response carrying either raw K1 phase is a
  server bug.

## 10. Client development before the server

The client is built against the test-only mock (`tools/mock_social_battle_server.mjs`, PR C1), extended with these
routes and a simulated no-vote final, 05B close and 05C final record (all eight states of §1.1), behind the same
default-off flag. Mock results are rule
evidence only, not D1 or 05B/05C evidence. Runtime client work starts only after K1/C1/K2 pass exact-HEAD review.
