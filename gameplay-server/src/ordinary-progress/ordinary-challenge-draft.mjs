// Isolated game-owner composition for the equal-rank ordinary scenario only.
// Uses the existing signed session authority and ordinary route contract.
// No default Worker registration, no legacy pilot role, no new access policy.
import {createSessionEffectStore} from '../../production/session-effect-store.mjs';
import {createK1RequestVerifier} from '../../production/k1-request-auth.mjs';
import {createChatBattleRoute} from '../../production/create-chat-battle-route.mjs';
import {ordinaryEqualTerritoryPair,ordinaryEqualTerritoryNpc} from './ordinary-equal-territory-draft.mjs';
import {npcNames} from './ordinary-npc-event-fact-draft.mjs';
import {ordinaryHumanPairCoolingDown} from './ordinary-human-pair-cooldown-draft.mjs';

export function createOrdinaryChallengeDraft({
 db,expectedDestinationOrigin,approvedSettings,now=Date.now,
 resolveOrdinaryAdmission,isOrdinaryPairAvailable,checkPair,buildGenesis,ensureCatalog=()=>true,ordinaryNpcRoster=null,prepareNpcTurn=null,allowAdjacentNpcOutgoing=false,humanPairCooldown=false
}){
 if([resolveOrdinaryAdmission,isOrdinaryPairAvailable,checkPair,buildGenesis].some(x=>typeof x!=='function'))
   throw TypeError('Existing ordinary owner and game rules required');
 const seam={db,expectedDestinationOrigin,expectedMethod:'POST',expectedPath:'/v1/battles',approvedSettings,now};
 const effects=createSessionEffectStore({...seam,createK1Verifier:createK1RequestVerifier});
 const verify=createK1RequestVerifier({...seam,resolveTrustedSession:effects.resolveTrustedSession});
 const allowed=id=>{const a=resolveOrdinaryAdmission(id);return a?.personId===id&&a.role==='citizen';};
 const npcIds=new Set((ordinaryNpcRoster||[]).filter(x=>x?.npc===true&&x.role==='crowd'&&Object.hasOwn(npcNames,x.id)).map(x=>x.id));
 const facts=id=>db.prepare(`SELECT s.person_id,s.territory_id,p.role,p.influence
   FROM ordinary_draft_profile_admission s JOIN ordinary_draft_progress p ON p.actor_id=s.actor_id
   WHERE s.person_id=?`).bind(id).first();
 return createChatBattleRoute(async(request,command)=>{
  if(request.headers.has('authorization')||request.headers.has('cookie'))return {error:'UNAUTHORIZED'};
  const identity=await verify(request);
  if(identity?.ok!==true)return {error:'UNAUTHORIZED'};
  const proof=identity.verifiedRequest,a=proof.actorId,b=command.opponentActorId;
  const npc=npcIds.has(b);
  const pairAllowed=()=>allowed(a)&&(npc?npcIds.has(b):allowed(b)&&isOrdinaryPairAvailable(a,b)===true);
  if(a===b||!pairAllowed())return {error:'NOT_FOUND'};
  const prior=await db.prepare('SELECT battle_id,opponent_id,npc_opponent_id,npc_color FROM ordinary_draft_chat_battle_creates WHERE actor_id=? AND operation_id=?').bind(a,command.clientOperationId).first();
  if(prior&&(prior.opponent_id??prior.npc_opponent_id)!==b)return {error:'IDEMPOTENCY_CONFLICT'};
  if(prior&&Boolean(prior.npc_opponent_id)!==npc)return {error:'IDEMPOTENCY_CONFLICT'};
  let genesis,pair;
  if(!prior){
   if(!npc&&humanPairCooldown&&await ordinaryHumanPairCoolingDown(db,a,b,now()))return {error:'NOT_FOUND'};
   const busy=await db.prepare(`SELECT 1 AS busy FROM ordinary_draft_battle_scope s
     JOIN gameplay_battles g ON g.battle_id=s.battle_id
     JOIN gameplay_battle_persons p ON p.battle_id=s.battle_id
     WHERE p.person_id IN (?,?) AND g.phase NOT IN ('final','expired')
       AND NOT EXISTS(SELECT 1 FROM gameplay_closed_draw_recognition r WHERE r.battle_id=g.battle_id)
     LIMIT 1`).bind(a,b).first();
   if(busy)return {error:'PARTICIPANT_BUSY'};
   if(npc&&await db.prepare(`SELECT 1 AS busy FROM ordinary_draft_battle_scope s
      JOIN gameplay_battles g ON g.battle_id=s.battle_id
      WHERE g.phase NOT IN ('final','expired') AND (json_extract(g.state_json,'$.participants.A.id')=? OR json_extract(g.state_json,'$.participants.B.id')=?)
      AND NOT EXISTS(SELECT 1 FROM ordinary_draft_result r WHERE r.battle_id=g.battle_id AND r.battle_version=g.version) LIMIT 1`).bind(b,b).first())return {error:'PARTICIPANT_BUSY'};
   const [fa,fb]=await Promise.all([facts(a),npc?db.prepare("SELECT role,influence FROM ordinary_draft_progress WHERE actor_id=?").bind(b).first():facts(b)]);
   pair=npc?ordinaryEqualTerritoryNpc(fa,fb,checkPair,allowAdjacentNpcOutgoing):ordinaryEqualTerritoryPair(fa,fb,checkPair);
   if(!pair)return {error:'NOT_FOUND'};
   genesis=buildGenesis({createdAt:now(),participants:{A:{id:a,role:'citizen',ordinaryColor:pair.color},B:npc?{id:b,role:'crowd'}:{id:b,role:'citizen',ordinaryColor:pair.color}}});
   if(!genesis)return {error:'COMMIT_REJECTED'};
  }
  const applied=await effects.applySignedRequest({request,composeTrustedEffect({verifiedRequest:p}){
   if(!Object.keys(proof).every(k=>p[k]===proof[k])||!pairAllowed())return null;
   if(prior)return db.prepare('UPDATE ordinary_draft_chat_battle_creates SET opponent_id=opponent_id WHERE actor_id=? AND operation_id=? AND COALESCE(opponent_id,npc_opponent_id)=?').bind(a,command.clientOperationId,b);
   if(npc&&pair.npcColor)return db.prepare(`INSERT INTO ordinary_draft_chat_battle_creates(actor_id,operation_id,npc_opponent_id,npc_color,battle_id,created_at_ms,genesis_json,npc_adjacent_outgoing)
     VALUES(?,?,?,?,?,?,?,1) ON CONFLICT(actor_id,operation_id) DO UPDATE SET npc_opponent_id=excluded.npc_opponent_id
     WHERE ordinary_draft_chat_battle_creates.npc_opponent_id=excluded.npc_opponent_id`).bind(a,command.clientOperationId,b,pair.npcColor,genesis.battleId,genesis.createdAt,JSON.stringify(genesis));
   if(npc)return db.prepare(`INSERT INTO ordinary_draft_chat_battle_creates(actor_id,operation_id,npc_opponent_id,npc_color,battle_id,created_at_ms,genesis_json)
     VALUES(?,?,?,?,?,?,?) ON CONFLICT(actor_id,operation_id) DO UPDATE SET npc_opponent_id=excluded.npc_opponent_id
     WHERE ordinary_draft_chat_battle_creates.npc_opponent_id=excluded.npc_opponent_id`).bind(a,command.clientOperationId,b,pair.color,genesis.battleId,genesis.createdAt,JSON.stringify(genesis));
   return db.prepare(`INSERT INTO ordinary_draft_chat_battle_creates(actor_id,operation_id,opponent_id,battle_id,created_at_ms,genesis_json)
      VALUES(?,?,?,?,?,?) ON CONFLICT(actor_id,operation_id) DO UPDATE SET opponent_id=excluded.opponent_id
      WHERE ordinary_draft_chat_battle_creates.opponent_id=excluded.opponent_id`)
      .bind(a,command.clientOperationId,b,genesis.battleId,genesis.createdAt,JSON.stringify(genesis));
  }});
  if(applied?.ok!==true)return {error:'COMMIT_REJECTED'};
  const receipt=await db.prepare('SELECT battle_id FROM ordinary_draft_chat_battle_creates WHERE actor_id=? AND operation_id=? AND COALESCE(opponent_id,npc_opponent_id)=?').bind(a,command.clientOperationId,b).first();
  if(!receipt||!await ensureCatalog(receipt.battle_id))return {error:'COMMIT_REJECTED'};
  if(npc&&prepareNpcTurn!==null&&!await prepareNpcTurn(receipt.battle_id))return {error:'COMMIT_REJECTED'};
  return {battleId:receipt.battle_id,replayed:!!prior||receipt.battle_id!==genesis.battleId};
 });
}
