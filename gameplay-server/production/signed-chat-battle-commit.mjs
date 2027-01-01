import {createK1RequestVerifier} from './k1-request-auth.mjs';
import {createSessionEffectStore} from './session-effect-store.mjs';
import {loadSignedChatBattle} from './signed-chat-battle-read.mjs';

export function createSignedChatBattleCommit({db,expectedDestinationOrigin,approvedSettings,now=Date.now,
  readBody,prepareMove,project,reveal,loadBattle=loadSignedChatBattle}) {
  const payload=(obj,status=200)=>Response.json(obj,{status,headers:{'Cache-Control':'no-store'}});
  return async (request,battleId)=>{
    if(request.headers.has('authorization') || request.headers.has('cookie')) return payload({error:'UNAUTHORIZED'},401);
    const seam={expectedDestinationOrigin,expectedMethod:'POST',expectedPath:'/v1/battles/'+battleId+'/commit',approvedSettings,now};
    const sessions=createSessionEffectStore({...seam,db,createK1Verifier:createK1RequestVerifier});
    const verify=createK1RequestVerifier({...seam,resolveTrustedSession:sessions.resolveTrustedSession});
    const result=await verify(request);
    if(result?.ok!==true) return payload({error:'UNAUTHORIZED'},401);
    const proof=result.verifiedRequest;
    const snap=await loadBattle(db,battleId,proof,expectedDestinationOrigin,now());
    if(!snap) return payload({error:'NOT_FOUND'},404);
    const body=await readBody(request.clone());
    const move=await prepareMove(db,battleId,snap,proof.actorId,body,now());
    if(move.error) return payload({error:move.error},move.status);
    if(move.replayed) return payload({...move.receipt,replayed:true,view:await project(snap,proof.actorId)});
    const applied=await sessions.applySignedRequest({request,composeTrustedEffect:({verifiedRequest})=>{
      if(!Object.keys(proof).every(k=>verifiedRequest[k]===proof[k])) return null;
      return db.prepare(`INSERT INTO gameplay_chat_commit_effect
        (session_id,nonce,battle_id,side,expected_version,command_id,fingerprint,receipt_code,
        receipt_event_ids_json,next_state_json,events_json,trusted_now_ms,text_intent_json)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(proof.sessionId,proof.nonce,battleId,snap.side,snap.version,
        move.commandId,move.fingerprint,move.receipt.code,JSON.stringify(move.receipt.eventIds),
        JSON.stringify(move.state),JSON.stringify(move.events),move.now,JSON.stringify(move.textIntent));
    }});
    if(applied?.effectApplied!==true || applied?.nonceConsumed!==true) return payload({error:'COMMIT_REJECTED'},409);
    if(move.state.phase==='committed') await reveal(battleId);
    const accepted=await loadBattle(db,battleId,proof,expectedDestinationOrigin,now());
    return accepted ? payload({...move.receipt,replayed:false,view:await project(accepted,proof.actorId)})
      : payload({error:'UNAUTHORIZED'},401);
  };
}
