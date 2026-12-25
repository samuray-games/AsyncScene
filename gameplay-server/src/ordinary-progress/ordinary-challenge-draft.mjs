// Isolated game-owner composition for the equal beginner scenario only.
// Uses the existing signed session authority and ordinary route contract.
// No default Worker registration, no legacy pilot role, no new access policy.
import {createSessionEffectStore} from '../../production/session-effect-store.mjs';
import {createK1RequestVerifier} from '../../production/k1-request-auth.mjs';
import {createChatBattleRoute} from '../../production/create-chat-battle-route.mjs';
import {ordinaryAllowedColorsByInfluence} from './ordinary-network-entry.mjs';

export function createOrdinaryChallengeDraft({
 db,expectedDestinationOrigin,approvedSettings,now=Date.now,
 resolveOrdinaryAdmission,isOrdinaryPairAvailable,checkPair,buildGenesis,ensureCatalog=()=>true
}){
 if([resolveOrdinaryAdmission,isOrdinaryPairAvailable,checkPair,buildGenesis].some(x=>typeof x!=='function'))
   throw TypeError('Existing ordinary owner and game rules required');
 const seam={db,expectedDestinationOrigin,expectedMethod:'POST',expectedPath:'/v1/battles',approvedSettings,now};
 const effects=createSessionEffectStore({...seam,createK1Verifier:createK1RequestVerifier});
 const verify=createK1RequestVerifier({...seam,resolveTrustedSession:effects.resolveTrustedSession});
 const allowed=id=>{const a=resolveOrdinaryAdmission(id);return a?.personId===id&&a.role==='citizen';};
 const facts=id=>db.prepare(`SELECT s.person_id,s.territory_id,p.role,p.influence
   FROM ordinary_draft_profile_admission s JOIN ordinary_draft_progress p ON p.actor_id=s.actor_id
   WHERE s.person_id=?`).bind(id).first();
 return createChatBattleRoute(async(request,command)=>{
  if(request.headers.has('authorization')||request.headers.has('cookie'))return {error:'UNAUTHORIZED'};
  const identity=await verify(request);
  if(identity?.ok!==true)return {error:'UNAUTHORIZED'};
  const proof=identity.verifiedRequest,a=proof.actorId,b=command.opponentActorId;
  if(a===b||!allowed(a)||!allowed(b)||isOrdinaryPairAvailable(a,b)!==true)return {error:'NOT_FOUND'};
  const prior=await db.prepare('SELECT battle_id,opponent_id FROM ordinary_draft_chat_battle_creates WHERE actor_id=? AND operation_id=?').bind(a,command.clientOperationId).first();
  if(prior&&prior.opponent_id!==b)return {error:'IDEMPOTENCY_CONFLICT'};
  let genesis;
  if(!prior){
   const busy=await db.prepare(`SELECT 1 AS busy FROM ordinary_draft_battle_scope s
     JOIN gameplay_battles g ON g.battle_id=s.battle_id
     JOIN gameplay_battle_persons p ON p.battle_id=s.battle_id
     WHERE p.person_id IN (?,?) AND g.phase NOT IN ('final','expired')
       AND NOT EXISTS(SELECT 1 FROM gameplay_closed_draw_recognition r WHERE r.battle_id=g.battle_id)
     LIMIT 1`).bind(a,b).first();
   if(busy)return {error:'PARTICIPANT_BUSY'};
   const [fa,fb]=await Promise.all([facts(a),facts(b)]);
   if(!fa||!fb||fa.role!=='citizen'||fb.role!=='citizen'||fa.territory_id!=='pond'||fb.territory_id!=='pond')
    return {error:'NOT_FOUND'};
   const ca=ordinaryAllowedColorsByInfluence(fa.influence)[0],cb=ordinaryAllowedColorsByInfluence(fb.influence)[0];
   if(ca!=='y'||cb!=='y'||checkPair(fa.territory_id,ca,cb,'player',false,false)?.ok!==true)
    return {error:'NOT_FOUND'};
   genesis=buildGenesis({createdAt:now(),participants:{A:{id:a,role:'citizen'},B:{id:b,role:'citizen'}}});
   if(!genesis)return {error:'COMMIT_REJECTED'};
  }
  const applied=await effects.applySignedRequest({request,composeTrustedEffect({verifiedRequest:p}){
   if(!Object.keys(proof).every(k=>p[k]===proof[k])||!allowed(a)||!allowed(b)||isOrdinaryPairAvailable(a,b)!==true)return null;
   if(prior)return db.prepare('UPDATE ordinary_draft_chat_battle_creates SET opponent_id=opponent_id WHERE actor_id=? AND operation_id=? AND opponent_id=?').bind(a,command.clientOperationId,b);
   return db.prepare(`INSERT INTO ordinary_draft_chat_battle_creates(actor_id,operation_id,opponent_id,battle_id,created_at_ms,genesis_json)
      VALUES(?,?,?,?,?,?) ON CONFLICT(actor_id,operation_id) DO UPDATE SET opponent_id=excluded.opponent_id
      WHERE ordinary_draft_chat_battle_creates.opponent_id=excluded.opponent_id`)
      .bind(a,command.clientOperationId,b,genesis.battleId,genesis.createdAt,JSON.stringify(genesis));
  }});
  if(applied?.ok!==true)return {error:'COMMIT_REJECTED'};
  const receipt=await db.prepare('SELECT battle_id FROM ordinary_draft_chat_battle_creates WHERE actor_id=? AND operation_id=? AND opponent_id=?').bind(a,command.clientOperationId,b).first();
  return receipt&&await ensureCatalog(receipt.battle_id)?{battleId:receipt.battle_id,replayed:!!prior||receipt.battle_id!==genesis.battleId}:{error:'COMMIT_REJECTED'};
 });
}
