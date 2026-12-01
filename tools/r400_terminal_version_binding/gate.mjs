import {applyCommitted05CTerminal} from "../chat10b_v129_terminal_regression/fixtures/pr478/terminal-bridge.mjs";

const VERSION_BINDING_CONTRACT_SUPPORTED = false;
const nonEmpty = value => typeof value === "string" && value.length > 0 && value === value.trim();
const fail = (state, outcome) => ({state: structuredClone(state), outcome});

function normalizeParticipants(items) {
  if (!Array.isArray(items) || items.length !== 2) return null;
  const seen = new Set();
  const result = [];
  for (const item of items) {
    if (!item || !nonEmpty(item.personId) || !nonEmpty(item.participantId) ||
        !Number.isSafeInteger(item.generation) || item.generation < 0 || seen.has(item.personId)) return null;
    seen.add(item.personId);
    result.push({personId:item.personId, participantId:item.participantId, generation:item.generation});
  }
  return result.sort((a,b) => a.personId.localeCompare(b.personId));
}

const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);

function bridgeParticipants(state) {
  const b = state?.battle;
  if (!b || !Array.isArray(b.participants) || !Array.isArray(b.people)) return null;
  const map = new Map(b.people.map(p => [p?.id,p?.generation]));
  if (map.size !== 2) return null;
  const people = normalizeParticipants(b.participants);
  if (!people || people.some(p => map.get(p.personId) !== p.generation)) return null;
  return people;
}

function exactOccupancy(state, participants) {
  const occupied = state?.occupied;
  const battleId = state?.battle?.id;
  if (!occupied || typeof occupied !== "object" || Array.isArray(occupied)) return false;
  const participantIds = new Set(participants.map(p => p.personId));
  const active = Object.entries(occupied).filter(([,entry]) => entry?.battleId === battleId);
  return active.length === 2 && active.every(([personId]) => participantIds.has(personId)) &&
    participants.every(p => equal(occupied[p.personId], {battleId,generation:p.generation}));
}

/**
 * Fail-closed proposal for the missing trusted boundary. The two resolver functions
 * are capabilities and must be server-owned; caller-supplied functions are not authority.
 * Current K2/10B sources do not define the cross-system version proof, so this function
 * has no success path and never invokes applyCommitted05CTerminal.
 */
export async function applyVersionBoundTerminal({state, request, activeContextResolver, terminalResolver}) {
  if (!state || typeof state !== "object" || !request || typeof request !== "object")
    return fail(state ?? {}, "DENY_BAD_REQUEST");
  const battle = state.battle;
  if (!battle || !nonEmpty(battle.id) || !nonEmpty(request.battleId)) return fail(state,"DENY_BAD_BATTLE");
  if (!Number.isSafeInteger(request.expectedVersion) || request.expectedVersion < 0)
    return fail(state,"DENY_EXPECTED_VERSION_REQUIRED");
  if (request.battleId !== battle.id) return fail(state,"CONFLICT_WRONG_BATTLE");
  if (!["TERMINAL_FINAL","TERMINAL_CANCELLED"].includes(request.terminalKind) || !nonEmpty(request.terminalReceiptId))
    return fail(state,"CONFLICT_RECEIPT_BINDING");
  if (!activeContextResolver || typeof activeContextResolver.readActiveContext !== "function" ||
      !terminalResolver || typeof terminalResolver.readCommittedTerminal !== "function")
    return fail(state,"DENY_TRUSTED_RESOLVER_REQUIRED");

  let context;
  try {
    context = await activeContextResolver.readActiveContext({battleId:battle.id});
  } catch {
    return fail(state,"DENY_ACTIVE_CONTEXT_UNAVAILABLE");
  }
  if (!context || typeof context !== "object" || !nonEmpty(context.tenantId) ||
      !nonEmpty(context.battleId) || !nonEmpty(context.pairAttemptId) ||
      !Number.isSafeInteger(context.confirmedBattleVersion) || context.confirmedBattleVersion < 0)
    return fail(state,"DENY_ACTIVE_CONTEXT_INCOMPLETE");
  if (context.battleId !== battle.id || !nonEmpty(battle.tenantId) || context.tenantId !== battle.tenantId)
    return fail(state,"CONFLICT_TENANT_OR_BATTLE");
  if (!nonEmpty(battle.pairAttemptId) || context.pairAttemptId !== battle.pairAttemptId ||
      request.pairAttemptId !== context.pairAttemptId)
    return fail(state,"CONFLICT_PAIR_ATTEMPT");
  if (request.tenantId !== context.tenantId) return fail(state,"CONFLICT_TENANT");

  const requestPeople = normalizeParticipants(request.participants);
  const contextPeople = normalizeParticipants(context.participants);
  const statePeople = bridgeParticipants(state);
  if (!requestPeople || !contextPeople || !statePeople ||
      !equal(requestPeople,contextPeople) || !equal(contextPeople,statePeople))
    return fail(state,"CONFLICT_PARTICIPANTS");
  if (!exactOccupancy(state,statePeople)) return fail(state,"CONFLICT_STALE_OCCUPANCY_GENERATION");
  if (request.expectedVersion !== context.confirmedBattleVersion)
    return fail(state,"CONFLICT_EXPECTED_VERSION");
  if (battle.status !== "ACTIVE") return fail(state,"CONFLICT_TERMINAL_REPLAY");

  let fact;
  try {
    fact = await terminalResolver.readCommittedTerminal({tenantId:context.tenantId,
      battleId:context.battleId,terminalReceiptId:request.terminalReceiptId});
  } catch {
    return fail(state,"DENY_TERMINAL_RESOLVER_UNAVAILABLE");
  }
  if (!fact || fact.committed !== true || fact.uniqueTerminal !== true ||
      fact.tenantId !== context.tenantId || fact.battleId !== context.battleId ||
      fact.pairAttemptId !== context.pairAttemptId || fact.terminalReceiptId !== request.terminalReceiptId ||
      !equal(normalizeParticipants(fact.participants),contextPeople))
    return fail(state,"CONFLICT_TERMINAL_IDENTITY");
  if (!Number.isSafeInteger(fact.expectedVersion) || fact.expectedVersion < 0 ||
      fact.expectedVersion !== context.confirmedBattleVersion || fact.expectedVersion !== request.expectedVersion)
    return fail(state,"DENY_VERSION_BINDING_UNSUPPORTED");

  // Equal fields do not prove that K2 and 10B share an authoritative version.
  if (!VERSION_BINDING_CONTRACT_SUPPORTED) return fail(state,"DENY_VERSION_BINDING_UNSUPPORTED");
  return applyCommitted05CTerminal(state,request,terminalResolver);
}
