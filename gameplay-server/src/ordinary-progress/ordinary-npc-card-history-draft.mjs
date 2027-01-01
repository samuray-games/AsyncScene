// Read-only ordinary NPC public event projection for the explicit fictional
// composition. These are common NPC-only results, never personal records or
// native signed ballot capabilities. Existing one ordinary result owns them.
import {npcNames,readOrdinaryNpcEventFact} from './ordinary-npc-event-fact-draft.mjs';
import {ordinaryNpcReadyLines} from './ordinary-npc-direct-round-draft.mjs';
import {ordinaryNpcRelationshipLines} from './ordinary-npc-relationship-draft.mjs';
export function createOrdinaryNpcCardHistoryDraft(db){
 return async function read(){
  const rows=(await db.prepare(`SELECT b.battle_id AS battleId,b.state_json AS state,b.phase,b.version,r.recognized_outcome AS outcome,
   r.sequence,r.winner_id AS winner,r.citizen_winner_id AS citizenWinner,final.created_at_ms AS finalizedAt,final.event_id AS finalId,
   json_extract(final.payload_json,'$.recognizedOutcome') AS finalOutcome
   FROM ordinary_draft_result r JOIN ordinary_draft_battle_scope s ON s.battle_id=r.battle_id AND s.territory_id IS NULL
   JOIN gameplay_battles b ON b.battle_id=r.battle_id AND b.version=r.battle_version
   JOIN ordinary_draft_progress a ON a.actor_id=json_extract(b.state_json,'$.participants.A.id') AND a.role='crowd'
   JOIN ordinary_draft_progress z ON z.actor_id=json_extract(b.state_json,'$.participants.B.id') AND z.role='crowd'
   LEFT JOIN gameplay_event_outbox final ON final.battle_id=b.battle_id AND final.version=b.version
     AND final.event_type='battle.finalized' AND final.event_id=b.battle_id||':final'
   WHERE json_extract(b.state_json,'$.participants.A.role')='crowd' AND json_extract(b.state_json,'$.participants.B.role')='crowd'
   ORDER BY r.sequence DESC LIMIT 50`).all()).results;
  const cards=[];
  for(const row of rows){
   const state=JSON.parse(row.state),a=state.participants.A.id,b=state.participants.B.id;
   if(a===b||!npcNames[a]||!npcNames[b]||row.citizenWinner!==null||!['A_WIN','B_WIN'].includes(row.outcome)||
     row.winner!==(row.outcome==='A_WIN'?a:b))continue;
   let completedAt,provenance;
   if(row.phase==='final'&&state.socialVoteTrigger==='NONE'&&row.finalId&&state.recognizedOutcome===row.outcome&&row.finalOutcome===row.outcome){
    completedAt=row.finalizedAt;provenance='ordinary-npc-direct-result';
   }else if(row.phase==='revealed'){
    const fact=await readOrdinaryNpcEventFact(db,row.battleId);
    if(!fact||fact.recognizedOutcome!==row.outcome)continue;
    completedAt=fact.completedAt;provenance='ordinary-npc-event-ballots';
   }else continue;
   if(!Number.isSafeInteger(completedAt)||completedAt<0)continue;
   const dialogue=ordinaryNpcReadyLines(state).map(l=>({speaker:npcNames[l.actorId],kind:l.kind,text:l.text}));
   if(dialogue.length!==4||dialogue.some(l=>!l.speaker||!l.text))continue;
   const losingSide=row.outcome==='A_WIN'?'B':'A',loser=losingSide==='A'?a:b,other=losingSide==='A'?b:a;
   const phrases=ordinaryNpcRelationshipLines(loser,'defeat');
   // Stable projection of a public result, not a new chat message or memory.
   const reaction=phrases?.length?{id:'ordinary-result:'+row.battleId+':relationship:'+losingSide,speaker:npcNames[loser],text:'@'+npcNames[other]+', '+phrases[0]}:null;
   cards.push({eventId:'ordinary-result:'+row.battleId,battleId:row.battleId,voteId:null,battleVersion:row.version,
    participants:{A:npcNames[a],B:npcNames[b]},mechanicalOutcome:state.mechanicalOutcome,recognizedOutcome:row.outcome,
    territoryId:'common',completedAt,provenance,npcDialogue:dialogue,...(reaction?{npcReaction:reaction}:{})});
  }
  return cards;
 };
}
