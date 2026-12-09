// Pure adapter for consumers that already hold a server-authoritative final
// participant projection. Callers must source authoritativeResult from persisted
// server state; never pass client input, vote tallies, or a spectator vote row.
// This module is intentionally unconnected to the live Worker/lifecycle paths.
const FINAL_PHASE = "final";
const FINAL_RECOGNIZED_OUTCOMES = new Set(["A_WIN", "B_WIN", "DRAW"]);

function isRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasBattleIdentity(value) {
  return typeof value.battleId === "string" && value.battleId.length > 0 &&
    Number.isSafeInteger(value.version) && value.version >= 0;
}

function isFinalParticipantView(value) {
  return isRecord(value) && hasBattleIdentity(value) && value.phase === FINAL_PHASE;
}

function isAuthoritativeFinalProjection(value) {
  return isRecord(value) && hasBattleIdentity(value) &&
    value.phase === FINAL_PHASE &&
    FINAL_RECOGNIZED_OUTCOMES.has(value.recognizedOutcome);
}

/**
 * Project the same persisted final recognizedOutcome onto a fighter view.
 *
 * The caller is responsible for obtaining authoritativeResult from the
 * server's persisted participant projection. This helper performs no I/O,
 * authorization, finalization, vote/tally interpretation, or outcome mapping.
 * It returns fighterView unchanged unless both projections are final and
 * identify the same battle and version.
 */
export function projectSharedFinalOutcome(fighterView, authoritativeResult) {
  if (!isFinalParticipantView(fighterView) ||
      !isAuthoritativeFinalProjection(authoritativeResult) ||
      fighterView.battleId !== authoritativeResult.battleId ||
      fighterView.version !== authoritativeResult.version ||
      fighterView.recognizedOutcome === authoritativeResult.recognizedOutcome) {
    return fighterView;
  }

  return {
    ...fighterView,
    recognizedOutcome: authoritativeResult.recognizedOutcome,
  };
}
