// Draft only. Portable pure form of the existing rolling 7-day influence week from
// main 8c1af84e AsyncScene/Web/state.js normalizeInfluenceWeek (L206-217). Same rule, no new behavior:
// - no stored start (falsy)            -> week starts at nowMs, count 0
// - nowMs - weekStartAt >= 7 days      -> week restarts at nowMs, count 0
// - otherwise                          -> unchanged
// The caller supplies nowMs; where production time comes from is NOT decided here.
// Pure: never mutates its input, returns a new frozen record.
export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export function rollInfluenceWeek(stored, nowMs) {
  const weekStartAt = stored ? stored.weekStartAt : 0;
  const weeklyInfluenceGained = stored ? stored.weeklyInfluenceGained : 0;
  if (!weekStartAt) return Object.freeze({ weekStartAt: nowMs, weeklyInfluenceGained: 0 });
  if ((nowMs - weekStartAt) >= WEEK_MS) return Object.freeze({ weekStartAt: nowMs, weeklyInfluenceGained: 0 });
  return Object.freeze({ weekStartAt, weeklyInfluenceGained });
}
