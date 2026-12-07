# Regression matrix

| Case | Expected result |
|---|---|
| Current exact synthetic FINAL | Resolve opaque ticket to the trusted battle/event/version, finalized snapshot, snapshot time, permitted judge snapshots, and unchanged evaluator projections |
| Forged serialized ticket | Reject invalid signature or unknown ticket ID; never trust ticket claims as authority |
| Cross-battle/event/version substitution | Reject when the expected route binding differs from the ticket's authority record |
| Superseded version | Reject ticket after trusted authority advances the current record |
| Unauthorized knowledge in authority projection | Reject record when a judge's `knownFacts` differs from that judge's exact permitted knowledge list |
| Unauthorized serialized knowledge field | Reject unknown ticket fields; ticket carries no judge or knowledge payload |
| Snapshot-time substitution | Reject judge snapshot whose `snapshotAt` differs from finalized authority time |
| Malformed ticket/input | Fail closed for malformed JSON, wrong schema, invalid digests, missing values, accessors, and unsupported fields |
| Identical replay | Return same evaluator projections with `replayed: true`; no second evaluation state is created |
| Insufficient valid judges | Delegate validation to `evaluateRoster`; reject below caller-supplied minimum without manufacturing a judge result |
| Invalid judge among sufficient roster | Preserve valid evaluator results and count the rejected snapshot without exposing rejection details |
| Not FINAL | Refuse to create a synthetic ticket for a non-final record |
| Synthetic-vs-production boundary | Reject a plain serialized object as authority; report synthetic-only, in-memory limits |
