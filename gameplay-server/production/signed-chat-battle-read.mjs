import {createK1RequestVerifier} from './k1-request-auth.mjs';
import {createSessionEffectStore} from './session-effect-store.mjs';

export function createSignedChatBattleRead({db,expectedDestinationOrigin,approvedSettings,now=Date.now,project,loadBattle=loadSignedChatBattle}) {
  return async function read(request,battleId) {
    if (request.method !== 'GET' || request.headers.has('authorization') || request.headers.has('cookie')) return null;
    const seam={expectedDestinationOrigin,expectedMethod:'GET',expectedPath:'/v1/battles/'+battleId,approvedSettings,now};
    const sessions=createSessionEffectStore({...seam,db,createK1Verifier:createK1RequestVerifier});
    const verify=createK1RequestVerifier({...seam,resolveTrustedSession:sessions.resolveTrustedSession});
    const result=await verify(request);
    if (result?.ok !== true) return null;
    const proof=result.verifiedRequest;
    const row=await loadBattle(db,battleId,proof,expectedDestinationOrigin,now());
    return row ? project(row,proof.actorId) : null;
  };
}

export async function loadSignedChatBattle(db,battleId,proof,expectedDestinationOrigin,nowMs) {
    return await db.prepare(`
      SELECT b.version,b.state_json,p.side
      FROM gameplay_battles b
      JOIN gameplay_chat_battle_creates c ON c.battle_id=b.battle_id
      JOIN gameplay_battle_persons p ON p.battle_id=b.battle_id
      JOIN gameplay_identity_sessions s ON s.person_id=p.person_id
      JOIN gameplay_identity_actor_security a ON a.person_id=p.person_id
      JOIN gameplay_identity_devices d ON d.person_id=p.person_id AND d.device_id=s.device_id
      WHERE b.battle_id=? AND p.person_id=? AND s.session_id=? AND s.api_origin=?
        AND s.expires_at_ms>? AND s.revoked_at_ms IS NULL AND a.revoked_at_ms IS NULL AND d.revoked_at_ms IS NULL
        AND s.session_epoch=? AND a.session_epoch=s.session_epoch
        AND s.actor_epoch=? AND a.actor_epoch=s.actor_epoch
        AND s.device_key_epoch=? AND d.device_key_epoch=s.device_key_epoch
        AND json_extract(b.state_json,'$.participants.' || p.side || '.id')=p.person_id
    `).bind(battleId,proof.actorId,proof.sessionId,expectedDestinationOrigin,nowMs,
      proof.sessionEpoch,proof.actorEpoch,proof.deviceKeyEpoch).first();
 }
