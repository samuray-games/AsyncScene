// V129 privacy revision: fixes F1 (global-revision cross-viewer/tenant leak) from CLAUDE-07 review #475.
// P2 cursor fix (full): invalidation based on the actual per-viewer PUBLIC_HISTORY projection.
// Active audience alone does not imply visible projection; the full #allowed() conditions apply:
//   source-level: conflict, trustRevoked, VERIFIED_OUTCOME battle conflict or non-FINAL phase, N1;
//   audience-level: active, mandatory field present (finality / approvedPublishedText);
//   PUBLIC_SUPPORT: text approval present and digest/text match;
//   CHALLENGE_PROPOSAL: never in PUBLIC_HISTORY — no PUBLIC_HISTORY cursor is bumped.
// Three-layer revision model:
//   #revision         — global internal fence for authorization rechecks (unchanged semantics)
//   #sourceRevisions  — per-source; drives visibilityRevision in emitted DTOs
//   #viewerCursorRevisions — per-viewer PER SESSION EPOCH; drives cursor binding (not global)
// N1 fail-closed: source.recipientId set for a non-CHALLENGE_PROPOSAL kind → unauthorized.
// NOT production authority; isolated offline test registry only.
import {randomBytes, createHash} from 'node:crypto';

const rnd = () => randomBytes(24).toString('base64url');
const hash = s => createHash('sha256').update(s).digest('hex');
const j = (...a) => JSON.stringify(a);
const clone = v => structuredClone(v);

const FIELDS = Object.freeze({
  VERIFIED_OUTCOME: ['finality', 'mechanicalOutcome'],
  PUBLIC_SUPPORT: ['speechStatus', 'truthStatus', 'approvedPublishedText', 'speakerDisplay'],
  CHALLENGE_PROPOSAL: ['proposalState', 'proposalText', 'proposerDisplay'],
});
const PERMISSIONS = Object.freeze({
  VERIFIED_OUTCOME: 'VIEW_OUTCOME_EXISTENCE',
  PUBLIC_SUPPORT: 'VIEW_PUBLIC_UTTERANCE',
  CHALLENGE_PROPOSAL: 'VIEW_PRIVATE_PROPOSAL',
});
const REQUIREMENTS = Object.freeze({
  VERIFIED_OUTCOME: ['gameplay', 'gameplay.battle.finalized/v1', 'BATTLE_TERMINAL_FINAL'],
  PUBLIC_SUPPORT: ['npc-action', 'npc.action/v1', 'NPC_ACTION_DERIVATIVE'],
  CHALLENGE_PROPOSAL: ['npc-action', 'npc.action/v1', 'NPC_ACTION_DERIVATIVE'],
});

function containsAllowed(a, field) { return Array.isArray(a) && a.includes(field); }
function arraysEqualOrdered(a, b) {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  if (a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}

export class TestAuthority {
  #sources = new Map();
  #audiences = new Map();
  #viewers = new Map();
  #recipientGrants = new Map();
  #sessions = new Map();
  #refs = new Map();
  #refLookup = new Map();
  #cursors = new Map();
  #textApprovals = new Map();
  #finals = new Map();
  #conflicts = new Set();
  #relays = new Map();
  #sequence = 0;

  // Global internal fence: bumped by every state mutation.
  // Used by http-candidate.mjs to detect any change between prepare and emit.
  #revision = 0;

  // Per-source revision: bumped only when a specific source's access control changes.
  // Used for visibilityRevision in emitted DTOs so viewers cannot observe
  // other sources' or tenants' activity from their own items' version strings.
  #sourceRevisions = new Map(); // key(tenantId, sourceId) -> integer

  // Per-viewer cursor revision, keyed by j(tenantId, viewerId, generation, accessEpoch).
  // Scoped to the session's generation and accessEpoch so a grant change in a different
  // epoch does not false-invalidate cursors issued for an unrelated session.
  #viewerCursorRevisions = new Map(); // j(tenantId, viewerId, generation, accessEpoch) -> integer

  // Reverse index for cursor invalidation: which viewers have ACTIVE kind-level grants per tenant.
  // Viewers are added on grant activation and removed on revocation so the index never retains
  // denied or revoked viewers who would receive spurious cursor bumps.
  #viewersByKindInTenant = new Map(); // j(tenantId, kind) -> Set<viewerId>

  get revision() { return this.#revision; }

  #bump() { this.#revision++; }
  #key(tenant, sourceId) { return j(tenant, sourceId); }
  #viewerKey(tenant, viewer, kind) { return j(tenant, viewer, kind); }

  #bumpSourceRevision(tenantId, sourceId) {
    const k = this.#key(tenantId, sourceId);
    this.#sourceRevisions.set(k, (this.#sourceRevisions.get(k) ?? 0) + 1);
  }
  #getSourceRevision(tenantId, sourceId) {
    return this.#sourceRevisions.get(this.#key(tenantId, sourceId)) ?? 0;
  }

  #bumpViewerCursorForEpoch(tenantId, viewerId, generation, accessEpoch) {
    const k = j(tenantId, viewerId, generation, accessEpoch);
    this.#viewerCursorRevisions.set(k, (this.#viewerCursorRevisions.get(k) ?? 0) + 1);
  }
  #getViewerCursorRevisionForEpoch(tenantId, viewerId, generation, accessEpoch) {
    return this.#viewerCursorRevisions.get(j(tenantId, viewerId, generation, accessEpoch)) ?? 0;
  }

  // Returns the visible fields for viewer under audience, or null if not visible.
  // Does NOT check source-level gates (conflict, trustRevoked, N1, battle conflict, phase);
  // callers must guard those separately before invoking.
  #computeVisibleFields(x, audience, viewer) {
    if (!audience?.active || !viewer?.active || !viewer.fields.includes(PERMISSIONS[x.kind])) return null;
    if (x.kind === 'VERIFIED_OUTCOME') {
      if (!audience.fields.includes('finality') || !viewer.fields.includes('finality')) return null;
    }
    if (x.kind === 'PUBLIC_SUPPORT') {
      if (!audience.fields.includes('approvedPublishedText') || !viewer.fields.includes('approvedPublishedText')) return null;
      const pub = this.#textApprovals.get(this.#key(x.tenantId, x.sourceId));
      if (!pub || pub.digest !== x.approvedTextDigest || pub.text !== x.approvedText) return null;
    }
    return FIELDS[x.kind].filter(f => containsAllowed(audience.fields, f) && containsAllowed(viewer.fields, f));
  }

  // Returns true when the audience alone passes the mandatory-field visibility gate.
  // Used by setAudience to decide whether to bump sourceRevision when no current viewers exist.
  #audienceVisibilityGate(x, audience) {
    if (!audience?.active) return false;
    if (x.kind === 'VERIFIED_OUTCOME') return audience.fields.includes('finality');
    if (x.kind === 'PUBLIC_SUPPORT') return audience.fields.includes('approvedPublishedText');
    return true;
  }

  // Bump cursor revisions for viewers whose PUBLIC_HISTORY projection actually includes this source.
  // All #allowed() conditions are evaluated per-viewer at the source-level, audience-level and
  // per-viewer-grant level. Cursor revisions are scoped to (tenantId, viewerId, generation,
  // accessEpoch) so a bump targeting a newer-epoch grant does not invalidate an unrelated
  // session's cursor.
  // CHALLENGE_PROPOSAL is excluded: it is never served via PUBLIC_HISTORY.
  #bumpPublicHistoryCursorsIfVisible(tenantId, sourceId) {
    const src = this.#sources.get(this.#key(tenantId, sourceId));
    if (!src) return;
    const x = src.row;
    if (x.kind === 'CHALLENGE_PROPOSAL') return;
    if (src.conflict || x.trustRevoked) return;
    if (x.kind === 'VERIFIED_OUTCOME' && (this.#conflicts.has(j(x.tenantId, x.battleId)) || x.terminalKind !== 'FINAL' || x.phase !== 'final')) return;
    if (x.recipientId != null && x.kind !== 'CHALLENGE_PROPOSAL') return; // N1
    const audience = this.#audiences.get(this.#key(tenantId, sourceId));
    if (!audience?.active) return;
    if (x.kind === 'VERIFIED_OUTCOME' && !audience.fields.includes('finality')) return;
    if (x.kind === 'PUBLIC_SUPPORT') {
      if (!audience.fields.includes('approvedPublishedText')) return;
      const pub = this.#textApprovals.get(this.#key(x.tenantId, x.sourceId));
      if (!pub || pub.digest !== x.approvedTextDigest || pub.text !== x.approvedText) return;
    }
    const viewers = this.#viewersByKindInTenant.get(j(tenantId, x.kind));
    if (!viewers) return;
    for (const viewerId of viewers) {
      const viewer = this.#viewers.get(this.#viewerKey(tenantId, viewerId, x.kind));
      if (!viewer?.active || !viewer.fields.includes(PERMISSIONS[x.kind])) continue;
      if (x.kind === 'VERIFIED_OUTCOME' && !viewer.fields.includes('finality')) continue;
      if (x.kind === 'PUBLIC_SUPPORT' && !viewer.fields.includes('approvedPublishedText')) continue;
      this.#bumpViewerCursorForEpoch(tenantId, viewerId, viewer.generation, viewer.accessEpoch);
    }
  }

  #trackViewerForKind(tenantId, viewerId, kind) {
    const k = j(tenantId, kind);
    const s = this.#viewersByKindInTenant.get(k) ?? new Set();
    s.add(viewerId);
    this.#viewersByKindInTenant.set(k, s);
  }

  #untrackViewerForKind(tenantId, viewerId, kind) {
    const s = this.#viewersByKindInTenant.get(j(tenantId, kind));
    if (s) s.delete(viewerId);
  }

  seedSource(input) {
    const x = clone(input), expect = REQUIREMENTS[x.kind];
    if (!expect || !x.tenantId || !x.sourceId || !x.canonicalEventId || !x.sourceVersion) throw Error('invalid isolated source');
    if (x.sourceSystem !== expect[0] || x.namespace !== expect[1] || x.issuerClass !== expect[2]) throw Error('unknown issuer class');
    if (x.kind === 'VERIFIED_OUTCOME' && (x.terminalKind !== 'FINAL' || x.phase !== 'final' || !['DRAW', 'A_WIN', 'B_WIN'].includes(x.mechanicalOutcome) || !x.battleId || !x.receiptId)) throw Error('invalid final');
    if (x.kind === 'PUBLIC_SUPPORT' && (x.actionKind !== 'PUBLIC_SUPPORT' || x.route !== 'AUTHORIZED_PUBLIC' || !x.actionId || !x.receiptId)) throw Error('invalid support');
    if (x.kind === 'CHALLENGE_PROPOSAL' && (x.actionKind !== 'CHALLENGE_PROPOSAL' || x.route !== 'PRIVATE_RECIPIENT' || !x.recipientId || !x.receiptId)) throw Error('invalid proposal');

    const k = this.#key(x.tenantId, x.sourceId), fingerprint = hash(JSON.stringify(x)), old = this.#sources.get(k);
    if (old) {
      if (old.fingerprint === fingerprint) return 'REPLAY';
      // Pre-bump: invalidate cursors for viewers who currently see this source BEFORE it becomes
      // conflicted and invisible. After old.conflict = true, #bumpPublicHistoryCursorsIfVisible
      // returns early due to the conflict guard, so this must run first.
      this.#bumpPublicHistoryCursorsIfVisible(x.tenantId, x.sourceId);
      old.conflict = true;
      this.#bump();
      this.#bumpSourceRevision(x.tenantId, x.sourceId);
      return 'CONFLICT';
    }
    if (x.kind === 'VERIFIED_OUTCOME') {
      const battleKey = j(x.tenantId, x.battleId), first = this.#finals.get(battleKey);
      if (first && first !== k) {
        // Pre-bump: the FIRST source will become invisible when the battle conflict is added.
        // Must run before #conflicts.add(battleKey) since the battle-conflict guard would then
        // suppress the cursor bump and sourceRevision update for the first source.
        const firstSrc = this.#sources.get(first);
        if (firstSrc) {
          this.#bumpPublicHistoryCursorsIfVisible(firstSrc.row.tenantId, firstSrc.row.sourceId);
          this.#bumpSourceRevision(firstSrc.row.tenantId, firstSrc.row.sourceId);
        }
        this.#conflicts.add(battleKey);
        this.#bump();
        this.#bumpSourceRevision(x.tenantId, x.sourceId);
      }
      else this.#finals.set(battleKey, k);
    }
    const sealed = Object.freeze({ ...x, seq: ++this.#sequence, fingerprint });
    this.#sources.set(k, { row: sealed, fingerprint, conflict: false });
    this.#bump();
    this.#bumpSourceRevision(x.tenantId, x.sourceId);
    // If a pre-existing audience was set before this source was seeded, the source may now be
    // immediately visible. setAudience() skipped cursor invalidation (source was absent);
    // evaluate projection visibility now that the source exists.
    this.#bumpPublicHistoryCursorsIfVisible(x.tenantId, x.sourceId);
    return 'COMMITTED_FIXTURE';
  }

  approveText({ tenantId, sourceId, text }) {
    // A separate simulated publisher authority; source text label is never trusted by itself.
    // Pre-bump: invalidate cursors for viewers who currently see this source under the old
    // approval. If the new approval's digest differs from the source's approvedTextDigest, those
    // viewers' projections disappear after the update; without the pre-bump their cursors would
    // not be invalidated (the post-bump only reaches viewers visible under the new approval).
    this.#bumpPublicHistoryCursorsIfVisible(tenantId, sourceId);
    this.#textApprovals.set(this.#key(tenantId, sourceId), { text, digest: hash(text) });
    this.#bump();
    this.#bumpSourceRevision(tenantId, sourceId);
    // Post-bump: bump viewers whose projection now includes this source after the new approval.
    this.#bumpPublicHistoryCursorsIfVisible(tenantId, sourceId);
  }

  setAudience({ tenantId, sourceId, fields, active = true }) {
    const prevAudience = this.#audiences.get(this.#key(tenantId, sourceId));
    const newAudience = { active, fields: [...fields] };
    this.#audiences.set(this.#key(tenantId, sourceId), newAudience);
    this.#bump();
    const src = this.#sources.get(this.#key(tenantId, sourceId));
    if (!src) return;
    const kind = src.row.kind;
    if (kind === 'CHALLENGE_PROPOSAL') {
      // CHALLENGE_PROPOSAL is never served via PUBLIC_HISTORY. No PUBLIC_HISTORY cursor is affected.
      // No PRIVATE_RECIPIENT pagination exists. Only bump sourceRevision when active state changes
      // (drives visibilityRevision on PRIVATE_RECIPIENT surface).
      if ((prevAudience?.active ?? false) !== active) {
        this.#bumpSourceRevision(tenantId, sourceId);
      }
      return;
    }
    // Source-level gates: if any source-level guard prevents projection, no viewer cursor
    // can be affected by audience changes. Skip per-viewer comparison entirely.
    if (src.conflict || src.row.trustRevoked) return;
    if (kind === 'VERIFIED_OUTCOME' && (this.#conflicts.has(j(src.row.tenantId, src.row.battleId)) || src.row.terminalKind !== 'FINAL' || src.row.phase !== 'final')) return;
    if (src.row.recipientId != null) return; // N1
    // Per-viewer comparison: only bump viewers whose actual projection changes, and only bump
    // sourceRevision when observable content changes. This prevents a viewer from observing
    // audience activity that does not affect their own projection (e.g., removing a field they
    // cannot see, or adding a field not covered by their grant — visibilityRevision ACL leak).
    const viewers = this.#viewersByKindInTenant.get(j(tenantId, kind));
    let anyObservableChange = false;
    if (viewers) {
      for (const viewerId of viewers) {
        const viewer = this.#viewers.get(this.#viewerKey(tenantId, viewerId, kind));
        if (!viewer?.active || !viewer.fields.includes(PERMISSIONS[kind])) continue;
        const fieldsBefore = this.#computeVisibleFields(src.row, prevAudience, viewer);
        const fieldsAfter = this.#computeVisibleFields(src.row, newAudience, viewer);
        if (!arraysEqualOrdered(fieldsBefore, fieldsAfter)) {
          anyObservableChange = true;
          this.#bumpViewerCursorForEpoch(tenantId, viewerId, viewer.generation, viewer.accessEpoch);
        }
      }
    }
    // Also bump sourceRevision when the audience-level gate changes state so that future
    // viewers (not yet registered) observe the correct visibilityRevision baseline.
    const wasGated = this.#audienceVisibilityGate(src.row, prevAudience);
    const isGated = this.#audienceVisibilityGate(src.row, newAudience);
    if (anyObservableChange || wasGated !== isGated) {
      this.#bumpSourceRevision(tenantId, sourceId);
    }
  }

  setViewerGrant({ tenantId, viewerId, kind, fields, active = true, generation = 1, accessEpoch = 1 }) {
    this.#viewers.set(this.#viewerKey(tenantId, viewerId, kind), { active, fields: [...fields], generation, accessEpoch });
    this.#bump();
    // Keep the kind index accurate: add on activation, remove on revocation so that future
    // source/audience changes do not spuriously bump a denied or revoked viewer's cursor.
    if (active) {
      this.#trackViewerForKind(tenantId, viewerId, kind);
    } else {
      this.#untrackViewerForKind(tenantId, viewerId, kind);
    }
    // This viewer's access changed: invalidate only their cursors for this generation/epoch.
    this.#bumpViewerCursorForEpoch(tenantId, viewerId, generation, accessEpoch);
  }

  setRecipientGrant({ tenantId, sourceId, recipientId, fields, active = true, generation = 1, accessEpoch = 1 }) {
    this.#recipientGrants.set(this.#key(tenantId, sourceId), { recipientId, fields: [...fields], active, generation, accessEpoch });
    this.#bump();
    this.#bumpSourceRevision(tenantId, sourceId);
    // The recipient's access to this source changed for this generation/epoch.
    this.#bumpViewerCursorForEpoch(tenantId, recipientId, generation, accessEpoch);
  }

  createSession({ tenantId, viewerId, role = 'spectator', generation = 1, accessEpoch = 1 }) {
    const token = rnd();
    this.#sessions.set(token, { tenantId, viewerId, role, generation, accessEpoch, active: true });
    // Bump global fence only; session creation in an unrelated tenant/viewer must not
    // affect other viewers' visibilityRevision or cursor binding.
    this.#bump();
    return token;
  }

  revokeSession(token) {
    const s = this.#sessions.get(token);
    if (s) {
      s.active = false;
      this.#bump();
      // This viewer's session changed: invalidate only their cursors for this generation/epoch.
      this.#bumpViewerCursorForEpoch(s.tenantId, s.viewerId, s.generation, s.accessEpoch);
    }
  }

  session(token) {
    const s = this.#sessions.get(token);
    return s?.active ? { ...s } : null;
  }

  referenceFor({ tenantId, viewerId, sourceId }) {
    const k = j(tenantId, viewerId, sourceId);
    if (this.#refs.has(k)) return this.#refs.get(k);
    const ref = rnd();
    this.#refs.set(k, ref);
    this.#refLookup.set(ref, { tenantId, viewerId, sourceId });
    return ref;
  }

  #allowed(s, source, surface) {
    if (!s?.active || !source) return null;
    const x = source.row;
    if (x.tenantId !== s.tenantId || source.conflict || x.trustRevoked) return null;
    if (x.kind === 'VERIFIED_OUTCOME' && (this.#conflicts.has(j(x.tenantId, x.battleId)) || x.terminalKind !== 'FINAL' || x.phase !== 'final')) return null;
    if (x.kind === 'PUBLIC_SUPPORT' && (x.route !== 'AUTHORIZED_PUBLIC' || surface !== 'PUBLIC_HISTORY')) return null;
    if (x.kind === 'CHALLENGE_PROPOSAL' && (surface !== 'PRIVATE_RECIPIENT' || x.recipientId !== s.viewerId)) return null;
    if (x.kind === 'VERIFIED_OUTCOME' && surface !== 'PUBLIC_HISTORY') return null;

    // N1 fail-closed: a source with recipientId set for a non-CHALLENGE_PROPOSAL kind has
    // unresolved dual-semantics (see CLAUDE-07 review F1 note N1). Fail closed rather than
    // invent policy about which viewerId comparison should apply.
    if (x.recipientId != null && x.kind !== 'CHALLENGE_PROPOSAL') return null;

    const audience = this.#audiences.get(this.#key(x.tenantId, x.sourceId));
    const viewer = this.#viewers.get(this.#viewerKey(s.tenantId, s.viewerId, x.kind));
    if (!audience?.active || !viewer?.active || !viewer.fields.includes(PERMISSIONS[x.kind])) return null;
    if (viewer.generation !== s.generation || viewer.accessEpoch !== s.accessEpoch) return null;

    const requiresRecipient = (x.recipientId != null);
    const recipient = requiresRecipient ? this.#recipientGrants.get(this.#key(x.tenantId, x.sourceId)) : null;
    if (requiresRecipient && (!recipient?.active || recipient.recipientId !== x.recipientId || !Number.isInteger(recipient.generation) || !Number.isInteger(recipient.accessEpoch) || recipient.generation !== x.recipientGeneration || recipient.accessEpoch !== x.recipientAccessEpoch)) return null;

    const rawFields = FIELDS[x.kind].filter(f => containsAllowed(audience.fields, f) && containsAllowed(viewer.fields, f) && (!recipient || containsAllowed(recipient.fields, f)));

    if (x.kind === 'VERIFIED_OUTCOME') {
      if (!rawFields.includes('finality')) return null;
      const fields = { finality: 'finalized' };
      if (rawFields.includes('mechanicalOutcome')) fields.mechanicalOutcome = x.mechanicalOutcome;
      return fields;
    }
    if (x.kind === 'PUBLIC_SUPPORT') {
      const pub = this.#textApprovals.get(this.#key(x.tenantId, x.sourceId));
      if (!rawFields.includes('approvedPublishedText') || !pub || pub.digest !== x.approvedTextDigest || pub.text !== x.approvedText) return null;
      const fields = { speechStatus: 'uttered', truthStatus: 'not_established_by_utterance', approvedPublishedText: pub.text };
      if (rawFields.includes('speakerDisplay') && x.speakerDisplay) fields.speakerDisplay = x.speakerDisplay;
      return fields;
    }
    if (x.kind === 'CHALLENGE_PROPOSAL') {
      if (!rawFields.includes('proposalText') || !x.proposalText) return null;
      const fields = { proposalState: 'PROPOSED', proposalText: x.proposalText };
      if (rawFields.includes('proposerDisplay') && x.proposerDisplay) fields.proposerDisplay = x.proposerDisplay;
      return fields;
    }
    return null;
  }

  view(s, ref, surface) {
    if (!s?.active || typeof ref !== 'string') return null;
    const binding = this.#refLookup.get(ref);
    if (!binding || binding.tenantId !== s.tenantId || binding.viewerId !== s.viewerId) return null;
    const src = this.#sources.get(this.#key(binding.tenantId, binding.sourceId));
    const fields = this.#allowed(s, src, surface);
    if (!fields) return null;
    return {
      kind: src.row.kind,
      surface,
      publicItemRef: ref,
      projectionVersion: 'chat07a-v129-privacy-revision/v1',
      // Per-source revision: changes only when this specific source's access control changes,
      // not when other sources, viewers or tenants change. Fixes F1.
      visibilityRevision: `v${this.#getSourceRevision(binding.tenantId, binding.sourceId)}`,
      cacheControl: 'no-store',
      fields,
    };
  }

  history(s) {
    if (!s?.active) return [];
    const result = [];
    for (const source of [...this.#sources.values()].sort((a, b) => a.row.seq - b.row.seq)) {
      const x = source.row;
      if (x.tenantId !== s.tenantId || x.kind === 'CHALLENGE_PROPOSAL') continue;
      const fields = this.#allowed(s, source, 'PUBLIC_HISTORY');
      if (!fields) continue;
      const ref = this.referenceFor({ tenantId: s.tenantId, viewerId: s.viewerId, sourceId: x.sourceId });
      result.push({
        kind: x.kind,
        surface: 'PUBLIC_HISTORY',
        publicItemRef: ref,
        projectionVersion: 'chat07a-v129-privacy-revision/v1',
        visibilityRevision: `v${this.#getSourceRevision(s.tenantId, x.sourceId)}`,
        cacheControl: 'no-store',
        fields,
      });
    }
    return result;
  }

  issueCursor(s, offset, pageSize) {
    const ref = rnd();
    this.#cursors.set(ref, {
      tenantId: s.tenantId,
      viewerId: s.viewerId,
      generation: s.generation,
      accessEpoch: s.accessEpoch,
      role: s.role,
      // Per-viewer cursor revision scoped to (tenantId, viewerId, generation, accessEpoch).
      // A grant change in a different epoch does not invalidate cursors from an unrelated session.
      cursorRevision: this.#getViewerCursorRevisionForEpoch(s.tenantId, s.viewerId, s.generation, s.accessEpoch),
      offset,
      pageSize,
      expiresAt: Date.now() + 90000,
    });
    return ref;
  }

  consumeCursor(s, cursor, pageSize) {
    const x = this.#cursors.get(cursor);
    if (!x) return null;
    return x.expiresAt > Date.now() &&
      x.tenantId === s.tenantId &&
      x.viewerId === s.viewerId &&
      x.generation === s.generation &&
      x.accessEpoch === s.accessEpoch &&
      x.role === s.role &&
      x.cursorRevision === this.#getViewerCursorRevisionForEpoch(s.tenantId, s.viewerId, s.generation, s.accessEpoch) &&
      x.pageSize === pageSize ? x.offset : null;
  }

  deliverRelay({ tenantId, relayReceiptId, claimDigest }) {
    const k = j(tenantId, relayReceiptId), prev = this.#relays.get(k);
    if (prev) return prev === claimDigest ? 'REPLAY' : 'CONFLICT_QUARANTINE';
    this.#relays.set(k, claimDigest);
    return 'DELIVERED_FIXTURE_ONLY';
  }

  get sourceCount() { return this.#sources.size; }
}

export function textDigest(text) { return hash(text); }
