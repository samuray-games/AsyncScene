import {readFirstBattlePair} from './invited-owner-service.mjs';
import {createSignedChatStart} from './signed-chat-start.mjs';

export function prepareRanklessFirstBattleStart({db,expectedDestinationOrigin,approvedSettings,now=Date.now}) {
  return createSignedChatStart({db,expectedDestinationOrigin,approvedSettings,now,async readOwnChatStartup({scope,identity}){
    const pair=await readFirstBattlePair(db,identity.actorId);
    if(!pair) return null;
    if(scope==='me') return {actorId:identity.actorId,displayName:pair.selfName,role:pair.selfRole,
      allowedColors:['y'],ranklessFirstBattle:true};
    if(scope==='challengeable') {
      const prior=await db.prepare(`
        SELECT 1 AS used FROM gameplay_chat_battle_creates
        WHERE (actor_id=? AND opponent_id=?) OR (actor_id=? AND opponent_id=?) LIMIT 1
      `).bind(identity.actorId,pair.opponentId,pair.opponentId,identity.actorId).first();
      return {players:prior?[]:[{actorId:pair.opponentId,displayName:pair.opponentName}]};
    }
    const rows=await db.prepare(`
      SELECT b.battle_id AS battleId,b.version,
        CASE WHEN recognition.battle_id IS NOT NULL THEN 'final' ELSE b.phase END AS phase,
        CASE WHEN b.phase IN ('created','waiting')
          AND json_type(b.state_json,'$.commits.'||p.side) IS NULL
          AND json_extract(b.state_json,'$.deadlineAt')>? THEN 1 ELSE 0 END AS turn
      FROM gameplay_battles b
      JOIN gameplay_battle_persons p ON p.battle_id=b.battle_id
      JOIN gameplay_chat_battle_creates c ON c.battle_id=b.battle_id
      LEFT JOIN gameplay_closed_draw_recognition recognition ON recognition.battle_id=b.battle_id
        AND recognition.battle_version=b.version
      WHERE p.person_id=?
        AND ((c.actor_id=? AND c.opponent_id=?) OR (c.actor_id=? AND c.opponent_id=?))
      ORDER BY b.created_at_ms DESC,b.battle_id DESC LIMIT 1
    `).bind(now(),identity.actorId,identity.actorId,pair.opponentId,pair.opponentId,identity.actorId).all();
    const battles=(rows.results??[]).map(b=>({battleId:b.battleId,phase:b.phase,version:b.version,
      opponentName:pair.opponentName,awaitingMyAction:Boolean(b.turn)}));
    return {battles,awaitingMyAction:battles.filter(b=>b.awaitingMyAction).length};
  }});
}
