const CANONICAL_BATTLE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const PUBLIC_VOTE_STATES = new Set(["not_started", "open", "closed"]);
const ATOMIC_RESULTS = new Set(["recorded", "replayed", "closed", "denied"]);
const ALLOWED_CHOICES = new Set(["A", "B"]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasCanonicalBattleId(value) {
  return typeof value === "string" && CANONICAL_BATTLE_ID.test(value);
}

function validIdentity(value) {
  return typeof value === "string"
    && value.length > 0
    && value.length <= 128
    && value.trim() === value
    && !/[\u0000-\u001f\u007f]/u.test(value);
}

function validParticipantPair(ids) {
  return Array.isArray(ids)
    && ids.length === 2
    && ids.every(validIdentity)
    && ids[0] !== ids[1];
}

function validPublicName(value) {
  return typeof value === "string"
    && value.length > 0
    && value.length <= 80
    && value.trim() === value
    && !/[\u0000-\u001f\u007f]/u.test(value);
}

/**
 * Build the deliberately small public spectator view from trusted, confirmed
 * snapshots. Internal IDs, participant identities, dialogue, ballots, and
 * outcomes are never copied into the returned object.
 */
export function projectConfirmedSpectatorBattle(battle, voting) {
  if (!isRecord(battle)
      || battle.confirmed !== true
      || battle.visibility !== "public"
      || battle.status !== "confirmed"
      || !hasCanonicalBattleId(battle.canonicalId)
      || !validParticipantPair(battle.participantIds)
      || !Array.isArray(battle.publicFighters)
      || battle.publicFighters.length !== 2
      || !battle.publicFighters.every(fighter => isRecord(fighter) && validPublicName(fighter.publicName))) {
    return null;
  }

  if (!isRecord(voting)
      || voting.confirmed !== true
      || voting.canonicalBattleId !== battle.canonicalId
      || !PUBLIC_VOTE_STATES.has(voting.status)) {
    return null;
  }

  return Object.freeze({
    audience: "public_spectator",
    battleStatus: "confirmed",
    fighters: Object.freeze(battle.publicFighters.map(fighter => fighter.publicName)),
    votingStatus: voting.status,
  });
}

function deny(reason) {
  return Object.freeze({ ok: false, reason });
}

/**
 * Session-authenticated vote seam. All dependencies are trusted server
 * adapters supplied by a future Worker binding; this module is not an endpoint
 * and contains no storage, capability-issuance, deadline, or race logic.
 *
 * The atomic writer owns the final open/replay/close decision. It must enforce
 * the current vote state and uniqueness in one operation and return only one
 * of: recorded, replayed, closed, or denied.
 */
export async function castSpectatorSessionVote({ request, battleId, adapters } = {}) {
  if (!isRecord(adapters)
      || typeof adapters.resolveSession !== "function"
      || typeof adapters.loadConfirmedBattle !== "function"
      || typeof adapters.resolveSpectatorEligibility !== "function"
      || typeof adapters.readConfirmedVotingState !== "function"
      || typeof adapters.recordVoteAtomically !== "function") {
    return deny("unavailable");
  }

  if (!hasCanonicalBattleId(battleId) || !request || typeof request.json !== "function") {
    return deny("invalid_request");
  }

  try {
    const body = await request.json();
    if (!isRecord(body)
        || Object.keys(body).length !== 1
        || !Object.hasOwn(body, "choice")
        || !ALLOWED_CHOICES.has(body.choice)) {
      return deny("invalid_request");
    }

    const session = await adapters.resolveSession(request);
    if (!isRecord(session)
        || session.authenticated !== true
        || !validIdentity(session.principalId)) {
      return deny("no_session");
    }

    const battle = await adapters.loadConfirmedBattle(battleId);
    if (!isRecord(battle)
        || battle.confirmed !== true
        || battle.status !== "confirmed"
        || battle.canonicalId !== battleId
        || !validParticipantPair(battle.participantIds)) {
      return deny("unavailable");
    }
    if (battle.participantIds.includes(session.principalId)) return deny("not_spectator");

    const eligibility = await adapters.resolveSpectatorEligibility({
      principalId: session.principalId,
      battleId,
    });
    if (!isRecord(eligibility)
        || eligibility.eligible !== true
        || eligibility.canonicalBattleId !== battleId) {
      return deny("not_spectator");
    }

    const voting = await adapters.readConfirmedVotingState({ battleId });
    if (!isRecord(voting)
        || voting.confirmed !== true
        || voting.canonicalBattleId !== battleId
        || !PUBLIC_VOTE_STATES.has(voting.status)) {
      return deny("unavailable");
    }
    if (voting.status !== "open") return deny("closed");

    const result = await adapters.recordVoteAtomically({
      battleId,
      principalId: session.principalId,
      choice: body.choice,
    });
    const status = isRecord(result) && ATOMIC_RESULTS.has(result.status)
      ? result.status
      : "denied";
    return Object.freeze({
      ok: status === "recorded" || status === "replayed",
      status,
    });
  } catch {
    // Do not retry: the trusted atomic writer may have committed before an
    // adapter error became observable. A caller must resolve that at the
    // authoritative boundary rather than risk a second write here.
    return deny("unavailable");
  }
}
