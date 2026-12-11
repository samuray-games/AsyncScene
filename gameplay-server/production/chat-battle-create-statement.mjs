// Compose only after signed caller identity has been resolved. The session
// effect store applies this statement with nonce consumption in one batch.
const INSERT = `
INSERT INTO gameplay_chat_battle_creates
  (actor_id,operation_id,opponent_id,battle_id,created_at_ms,genesis_json)
VALUES (?,?,?,?,?,?)
ON CONFLICT(actor_id,operation_id) DO UPDATE
  SET opponent_id=excluded.opponent_id
  WHERE gameplay_chat_battle_creates.opponent_id=excluded.opponent_id
`;
export function prepareChatBattleCreate(db, command, actorId, genesis) {
  return db.prepare(INSERT).bind(
    actorId, command.clientOperationId, command.opponentActorId,
    genesis.battleId, genesis.createdAt, JSON.stringify(genesis),
  );
}
export async function readChatBattleReceipt(db, actorId, command, proposedBattleId) {
  const row = await db.prepare(`
    SELECT battle_id FROM gameplay_chat_battle_creates
    WHERE actor_id=? AND operation_id=? AND opponent_id=?
  `).bind(actorId, command.clientOperationId, command.opponentActorId).first();
  return row ? {battleId:row.battle_id, replayed:row.battle_id !== proposedBattleId} : null;
}
