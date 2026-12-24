// conversion_core.mjs — scratchpad-only shared module. DO NOT COMMIT.
// Source: main 8c1af84eab6d933446e5c93037669ac396de360d
//         docs/state.js lines 224-264 (verbatim, no logic change)
//
// Both functions are pure (no external closures). Extracted so that
// fixture_r3_rep.mjs and fixture_r4_conversion.mjs share one source
// for threshold arithmetic and loop behaviour, without duplicating the formula.

// Verbatim from docs/state.js:224
export function calculateInfluenceRepNeed(inf, weeklyInfluenceGained, cfg, progV2) {
  let need = cfg.INF_BASE + (cfg.INF_PER * (inf | 0));
  if (progV2) {
    const cap = cfg.WEEKLY_SOFTCAP;
    if (cap > 0) {
      const over = (weeklyInfluenceGained | 0) - cap + 1;
      if (over > 0) {
        const ratio = Math.min(1, over / cap);
        const mult = 1 + ratio * (cfg.SOFTCAP_MULT - 1);
        need = Math.ceil(need * mult);
      }
    }
  } else if (weeklyInfluenceGained >= cfg.WEEKLY_SOFTCAP) {
    need = need * cfg.SOFTCAP_MULT;
  }
  return Math.max(1, need | 0);
}

// Verbatim from docs/state.js:256
export function applyInfluenceConversionLoop(readRep, readNeed, consume) {
  let loops = 0;
  while ((readRep() | 0) >= readNeed()) {
    const need = readNeed();
    consume(need);
    loops++;
    if (loops > 50) break;
  }
}
