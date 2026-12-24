// shared_ordinary_battle_calc.cjs
//
// Single source for two pure ordinary NPC battle formulas.
// Extracted from conflict-economy.js @ 8c1af84eab6d933446e5c93037669ac396de360d:
//   getToneDelta          → lines 1869–1891 (pure, no Game state)
//   winnerRepGain /
//   loserRepDelta         → inline at lines 1965–1966
//   decisivePointsTake    → transferDecisiveBattlePoints lines 1896–1917
//
// Task 06 owns REP conversion/influence; this module stops before those calls.
// No Game state, no storage, no network, no side effects.
"use strict";

// ── Tone table (from getToneDelta, line 1870) ──────────────────────────────
const TONE_POWER = Object.freeze({ y: 1, o: 2, r: 3, k: 4 });

// From lines 1872–1882 of getToneDelta
function normColor(c) {
  if (!c) return "y";
  const s = String(c).toLowerCase();
  if (s === "yellow") return "y";
  if (s === "orange") return "o";
  if (s === "red")    return "r";
  if (s === "black")  return "k";
  return s.charAt(0);
}

// Extracted from getToneDelta (lines 1869–1891).
// In decisive NPC context: myColor = winner's color, oppColor = loser's color.
// Returns positive when winner is stronger, negative when winner is weaker.
function toneDelta(myColor, oppColor) {
  const myPow  = TONE_POWER[normColor(myColor)]  || 1;
  const oppPow = TONE_POWER[normColor(oppColor)] || 1;
  return myPow - oppPow;
}

// Extracted from applyCanonicalNpcFinalConsequencesOnce lines 1965–1966.
// delta = toneDelta(winnerColor, loserColor)
// winnerGain  : REP transferred from pool to winner (0 means no gain)
// loserDelta  : positive → loser gains REP; negative → loser loses REP
// (influence conversion is task 06 scope — not here)
function repFromToneDelta(delta) {
  const winnerGain = delta >= 2 ? 0 : delta <= -2 ? 2 : 1;
  const loserDelta = delta >= 2 ? 1 : delta <= -2 ? -2 : -1;
  return { winnerGain, loserDelta };
}

// Extracted from transferDecisiveBattlePoints lines 1896–1917.
// Pure: accepts loserPts and constants; returns { take, richExtra, total }.
// Caller (browser or server) performs the actual ledger transfer.
function decisivePointsTake(loserPts, {
  BATTLE_WIN_TAKE  = 2,   // default from line 1899
  RICH_THRESHOLD   = 20,  // default from line 1900
  RICH_LOSS_EXTRA  = 1,   // default from line 1901
} = {}) {
  const before  = loserPts | 0;
  if (before <= 0) return { take: 0, richExtra: 0, total: 0 };
  let take = BATTLE_WIN_TAKE > 0 ? BATTLE_WIN_TAKE : 1;
  if (take > before) take = before;
  let richExtra = 0;
  if (before >= RICH_THRESHOLD && RICH_LOSS_EXTRA > 0) {
    const after = before - take;
    richExtra = RICH_LOSS_EXTRA > after ? after : RICH_LOSS_EXTRA;
  }
  return { take, richExtra, total: take + richExtra };
}

export { TONE_POWER, normColor, toneDelta, repFromToneDelta, decisivePointsTake };
export default { TONE_POWER, normColor, toneDelta, repFromToneDelta, decisivePointsTake };
