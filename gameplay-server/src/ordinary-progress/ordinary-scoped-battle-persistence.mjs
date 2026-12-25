// Draft business composition only: existing application identity/permission
// and native creation/transition owners remain responsible for their work.
// No HTTP path or account operation. Scope records the GAME MODE, not rights.
import {createOrdinaryBattlePersistence} from './ordinary-battle-persistence.mjs';

export function createOrdinaryScopedBattlePersistence(db, config) {
  const isOrdinary = async battleId => Boolean(await db.prepare(
    'SELECT battle_id FROM ordinary_draft_battle_scope WHERE battle_id=?'
  ).bind(battleId).first());

  // Caller supplies the native creation batch of one newly created battle.
  // Store its ordinary classification in the same already-owned operation.
  function runOrdinaryCreation(nativeCreationStatements, state) {
    if (state.phase !== 'created' || state.version !== 0) throw Error('new ordinary battle required');
    return db.batch([...nativeCreationStatements, db.prepare(
      'INSERT INTO ordinary_draft_battle_scope(battle_id) VALUES (?)'
    ).bind(state.battleId)]);
  }

  function configuredAt(nowMs) {
    if (!Number.isSafeInteger(nowMs) || nowMs < 0) throw Error('native game time is required');
    return createOrdinaryBattlePersistence(db, {...config, nowMs});
  }

  async function runNativeTransition(statement, state, nowMs) {
    if (!(await isOrdinary(state.battleId))) return statement.run();
    return configuredAt(nowMs).runNativeTransition(statement, state);
  }

  async function runNativeVoteClose(nativeStatements, voteId, winner, nowMs) {
    const scope = await db.prepare(
      'SELECT s.battle_id FROM ordinary_draft_battle_scope s JOIN gameplay_social_votes v ON v.battle_id=s.battle_id WHERE v.vote_id=?'
    ).bind(voteId).first();
    if (!scope) return db.batch(nativeStatements);
    return configuredAt(nowMs).runNativeVoteClose(nativeStatements, voteId, winner);
  }

  return Object.freeze({runOrdinaryCreation,runNativeTransition,runNativeVoteClose});
}
