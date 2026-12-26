// Existing ordinary three-minute repeat-pair rule, using create receipts only.
export async function ordinaryHumanPairCoolingDown(db,a,b,at){
 return Boolean(await db.prepare(`SELECT 1 AS cooling FROM ordinary_draft_chat_battle_creates
 WHERE opponent_id IS NOT NULL AND ((actor_id=? AND opponent_id=?) OR (actor_id=? AND opponent_id=?))
 AND ?-created_at_ms<180000 LIMIT 1`).bind(a,b,b,a,at).first());
}
