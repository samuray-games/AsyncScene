// Internal ordinary NPC own-encounter memory, not a public history or an
// authorization/participant-creation interface. Reads the existing result,
// native battle and final event. No additional memory store/effect.
import {readOrdinaryNpcEventFact} from './ordinary-npc-event-fact-draft.mjs';
const npcId=id=>typeof id==='string'&&/^npc_[A-Za-z0-9_-]{1,64}$/.test(id);

// Existing ordinary local character phrases (docs/Web npcs.js).
const profiles=Object.freeze({
 npc_hot:Object.freeze({defeat:Object.freeze(["не забыл наш прошлый спор","до сих пор бесит тот спор"])}),
 npc_weak:Object.freeze({defeat:Object.freeze(["не хочу снова с тобой спорить","ладно с тобой лучше не спорить"])}),
 npc_veteran:Object.freeze({defeat:Object.freeze(["за тот спор тебе уважение","сильный был ответ в том споре"]),neutral:Object.freeze(["достойный был спор","уважаю твой ход в прошлом споре"])})
});
// Shared ordinary character vocabulary; public projection may choose an existing
// line only from an already validated public NPC-only result.
export function ordinaryNpcRelationshipLines(npc,block){return profiles[npc]?.[block]??null;}
export function createOrdinaryNpcPairMemoryDraft(db){
 return async function readOwnPair(npc,opponent){
  if(!npcId(npc)||!npcId(opponent)||npc===opponent)return null;
  const row=await db.prepare(`
   SELECT b.battle_id AS battleId,b.created_at_ms AS createdAt,b.phase,
    json_extract(b.state_json,'$.participants.A.id') AS a,
    json_extract(b.state_json,'$.recognizedOutcome') AS nativeOutcome,
    r.recognized_outcome AS outcome,final.event_id AS finalId,
    json_extract(final.payload_json,'$.recognizedOutcome') AS eventOutcome
   FROM gameplay_battles b
   JOIN ordinary_draft_battle_scope scope ON scope.battle_id=b.battle_id
   JOIN ordinary_draft_progress pa ON pa.actor_id=json_extract(b.state_json,'$.participants.A.id') AND pa.role='crowd'
   JOIN ordinary_draft_progress pb ON pb.actor_id=json_extract(b.state_json,'$.participants.B.id') AND pb.role='crowd'
   LEFT JOIN ordinary_draft_result r ON r.battle_id=b.battle_id AND r.battle_version=b.version
   LEFT JOIN gameplay_event_outbox final ON final.battle_id=b.battle_id AND final.version=b.version AND final.event_id=b.battle_id||':final' AND final.event_type='battle.finalized'
   WHERE json_extract(b.state_json,'$.participants.A.role')='crowd'
     AND json_extract(b.state_json,'$.participants.B.role')='crowd'
     AND ((pa.actor_id=? AND pb.actor_id=?) OR (pa.actor_id=? AND pb.actor_id=?))
   ORDER BY b.created_at_ms DESC, (r.sequence IS NULL) DESC, r.sequence DESC,b.battle_id DESC LIMIT 1
  `).bind(npc,opponent,opponent,npc).first();
  // Like local memory, a newer pending encounter suppresses stale dialogue.
  // A native direct final and a seven-paid-ballot event have distinct sources.
  if(!row||!['A_WIN','B_WIN','DRAW'].includes(row.outcome)||!Number.isSafeInteger(row.createdAt)||row.createdAt<0)return null;
  if(row.phase==='final'){
   if(!row.finalId||row.nativeOutcome!==row.outcome||row.eventOutcome!==row.outcome)return null;
  }else if(row.phase==='revealed'){
   const fact=await readOrdinaryNpcEventFact(db,row.battleId);
   if(!fact||fact.recognizedOutcome!==row.outcome)return null;
  }else return null;
  const block=row.outcome==='DRAW'?'neutral':
   ((row.outcome==='A_WIN')===(row.a===npc)?'victory':'defeat');
  return Object.freeze({eventId:'ordinary-result:'+row.battleId,createdAt:row.createdAt,opponentId:opponent,block,
   messageId:'ordinary-result:'+row.battleId+':own-reaction:'+npc});
 };
}

export function createOrdinaryNpcRelationshipDraft(db){
 const memory=createOrdinaryNpcPairMemoryDraft(db);
 return async function readOwnRelationship(npc,opponent){
  const fact=await memory(npc,opponent);
  const lines=fact?ordinaryNpcRelationshipLines(npc,fact.block):null;
  // Return the existing candidate phrases; no autonomous publication or
  // extra numeric relationship rule.
  return fact&&lines?Object.freeze({...fact,lines}):null;
 };
}
