# Chat06 trusted final issuer adapter candidate

This isolated model accepts an **opaque serialized ticket** only when it can match that ticket to a module-created synthetic authority and the exact finalized record held in memory. The ticket itself contains only a schema version, synthetic issuer ID, opaque random ticket ID, and HMAC. Battle, event, version, finalized snapshot, snapshot time, permitted knowledge, and judge roster stay in the trusted synthetic registry and are checked against the caller's expected battle/event/version binding.

The adapter delegates judge evaluation to the accepted `chat06-judge-fixtures` module at `../../chat06-judge-fixtures/judge.mjs`. It does not copy, fork, or modify the evaluator. It preserves the configured minimum valid roster supplied to the adapter; this candidate chooses no product threshold. It returns only the evaluator's existing public per-judge projections and does not aggregate them into a crowd vote, social outcome, or recognized result.

## Synthetic authority boundary

`createSyntheticTestAuthority()` is an in-process test harness. It uses a test-only HMAC key, a private WeakMap brand, in-memory ticket and snapshot maps, and a test-only authority update method. These establish a synthetic trust distinction for model tests only. They do **not** provide real production authentication, issuer credentials, durable persistence, cross-process replay control, or resistance to compromise of the running process. The HMAC key and fixtures are not production secrets.

Raw JSON cannot construct the WeakMap-backed authority. Serialized tickets cannot supply judge data or knowledge. Ticket edits, extra fields, unissued IDs, malformed JSON, invalid signatures, changed caller context, stale versions, and unauthorized knowledge in the trusted snapshot are rejected. Identical in-process ticket replay returns the prior result with `replayed: true`; no durable replay ledger is claimed.

R295 constraints retained: each judge's permitted knowledge projection is bound exactly to its authoritative snapshot, including claim ID, provenance, and availability time. The adapter does not infer rumor, utterance, or verified-fact policy; it preserves the accepted evaluator's declared claim contract and never emits knowledge or provenance in its output. It adds no NPC relationship effects.

## Run

From the repository root:

```sh
node tools/chat06_trusted_final_issuer/tests/issuer.test.mjs
```

The tests are deterministic in result and use synthetic fixture authority only. The opaque ticket ID is random, but is not used in expected output. No server, real issuer, production key, D1, Mac, runtime, shared-server wiring, or deployment is involved.

## Scope

Only `tools/chat06_trusted_final_issuer/**` is proposed for this task. The adjacent evaluator path is a read-only dependency. Keep this candidate a draft for separate exact-head critical review. It establishes no runtime or product acceptance.
