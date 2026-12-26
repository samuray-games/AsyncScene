// Isolated scope loader for the existing signed read/commit composition.
// No default route or authority substitution; only a game-owned admitted
// ordinary beginner battle, never the legacy rankless pair.
import {npcNames} from "./ordinary-npc-event-fact-draft.mjs";
export function ordinarySignedBattleLoader(resolveOrdinaryAdmission,ordinaryNpcRoster=null){
 if(typeof resolveOrdinaryAdmission!=='function')throw TypeError('Existing ordinary owner required');
 const npcIds=new Set((ordinaryNpcRoster||[]).filter(x=>x?.npc===true&&x.role==='crowd'&&Object.hasOwn(npcNames,x.id)).map(x=>x.id));
 return async function load(db,battleId,proof,expectedDestinationOrigin,nowMs){
  const ordinary=resolveOrdinaryAdmission(proof.actorId);
  if(ordinary?.personId!==proof.actorId||ordinary.role!=='citizen')return null;
  const peer=await db.prepare(`
      SELECT b.version,b.state_json,p.side,1 AS ordinary_profile,ordinary.display_name AS self_name,other.display_name AS opponent_name
      FROM gameplay_battles b
      JOIN ordinary_draft_chat_battle_creates c ON c.battle_id=b.battle_id
      JOIN ordinary_draft_battle_scope scope ON scope.battle_id=b.battle_id
      JOIN gameplay_battle_persons p ON p.battle_id=b.battle_id
      JOIN gameplay_identity_sessions s ON s.person_id=p.person_id
      JOIN gameplay_identity_actor_security a ON a.person_id=p.person_id
      JOIN gameplay_identity_devices d ON d.person_id=p.person_id AND d.device_id=s.device_id
      JOIN ordinary_draft_profile_admission ordinary ON ordinary.person_id=p.person_id
      JOIN gameplay_battle_persons opponent ON opponent.battle_id=b.battle_id AND opponent.side<>p.side
      JOIN ordinary_draft_profile_admission other ON other.person_id=opponent.person_id
      WHERE b.battle_id=? AND p.person_id=? AND s.session_id=? AND s.api_origin=?
        AND s.expires_at_ms>? AND s.revoked_at_ms IS NULL AND a.revoked_at_ms IS NULL AND d.revoked_at_ms IS NULL
        AND s.session_epoch=? AND a.session_epoch=s.session_epoch
        AND s.actor_epoch=? AND a.actor_epoch=s.actor_epoch
        AND s.device_key_epoch=? AND d.device_key_epoch=s.device_key_epoch
        AND ((p.side='A' AND p.person_id=c.actor_id AND opponent.person_id=c.opponent_id) OR (p.side='B' AND p.person_id=c.opponent_id AND opponent.person_id=c.actor_id))
        AND json_extract(b.state_json,'$.participants.' || p.side || '.id')=p.person_id
        AND json_extract(b.state_json,'$.participants.' || p.side || '.role')='citizen'
    `).bind(battleId,proof.actorId,proof.sessionId,expectedDestinationOrigin,nowMs,
      proof.sessionEpoch,proof.actorEpoch,proof.deviceKeyEpoch).first();
  if(peer||!npcIds.size)return peer;
  // A typed server NPC cannot hold a person/session binding. The existing
  // signed human owner and current session remain the only reader here.
  const npc=await db.prepare(`
      SELECT b.version,b.state_json,p.side,1 AS ordinary_profile,ordinary.display_name AS self_name,c.npc_opponent_id AS npcId,c.npc_incoming AS npc_incoming
      FROM gameplay_battles b
      JOIN ordinary_draft_chat_battle_creates c ON c.battle_id=b.battle_id
      JOIN ordinary_draft_battle_scope scope ON scope.battle_id=b.battle_id
      JOIN gameplay_battle_persons p ON p.battle_id=b.battle_id AND p.side='A'
      JOIN gameplay_identity_sessions s ON s.person_id=p.person_id
      JOIN gameplay_identity_actor_security a ON a.person_id=p.person_id
      JOIN gameplay_identity_devices d ON d.person_id=p.person_id AND d.device_id=s.device_id
      JOIN ordinary_draft_profile_admission ordinary ON ordinary.person_id=p.person_id
      JOIN ordinary_draft_progress opponent ON opponent.actor_id=c.npc_opponent_id AND opponent.role='crowd'
      WHERE b.battle_id=? AND p.person_id=? AND s.session_id=? AND s.api_origin=?
        AND s.expires_at_ms>? AND s.revoked_at_ms IS NULL AND a.revoked_at_ms IS NULL AND d.revoked_at_ms IS NULL
        AND s.session_epoch=? AND a.session_epoch=s.session_epoch
        AND s.actor_epoch=? AND a.actor_epoch=s.actor_epoch
        AND s.device_key_epoch=? AND d.device_key_epoch=s.device_key_epoch
        AND c.actor_id=p.person_id AND c.opponent_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM gameplay_battle_persons other WHERE other.battle_id=b.battle_id AND other.side='B')
        AND json_extract(b.state_json,'$.participants.A.id')=p.person_id
        AND json_extract(b.state_json,'$.participants.A.role')='citizen'
        AND json_extract(b.state_json,'$.participants.B.id')=c.npc_opponent_id
        AND json_extract(b.state_json,'$.participants.B.role')='crowd'
    `).bind(battleId,proof.actorId,proof.sessionId,expectedDestinationOrigin,nowMs,
      proof.sessionEpoch,proof.actorEpoch,proof.deviceKeyEpoch).first();
  if(!npc||!npcIds.has(npc.npcId))return null;
  const {npcId,...view}=npc;return {...view,opponent_name:npcNames[npcId]};
 };
}
