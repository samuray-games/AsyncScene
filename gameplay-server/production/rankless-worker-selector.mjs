// This selector only prepares the existing worker's optional first-battle
// configuration. Its flag is off by default and is not changed by this file.
export function selectRanklessBattleWorker(env, existing, prepare, playerLine) {
  if (env?.RANKLESS_FIRST_BATTLE !== 'enabled') return existing;
  if (env.SIGNED_SPECTATOR_VOTES !== 'enabled') return existing;
  return prepare(env,playerLine);
}
