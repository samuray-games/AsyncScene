// Internal projection of the same ordinary event result and actual paid
// ballots. No new memory store, effect, human identity or public route.
export const npcNames=Object.freeze({npc_weak:'Слабак',npc_sad:'Грустный',npc_meme:'Мемолог',npc_rin:'Рин',
 npc_troll:'Троль',npc_hot:'Горячий',npc_yuna:'Юна',npc_queen:'Королева',npc_veteran:'Ветеран'});
export async function readOrdinaryNpcEventFact(db,battleId){
 const r=await db.prepare(`
  SELECT b.state_json AS state,b.created_at_ms AS createdAt,r.recognized_outcome AS outcome,r.sequence,r.battle_version AS version,r.winner_id AS winner,r.citizen_winner_id AS citizenWinner
  FROM gameplay_battles b JOIN ordinary_draft_battle_scope s ON s.battle_id=b.battle_id
  JOIN ordinary_draft_result r ON r.battle_id=b.battle_id AND r.battle_version=b.version
  JOIN gameplay_event_outbox reveal ON reveal.battle_id=b.battle_id AND reveal.version=b.version AND reveal.event_type='battle.revealed'
  WHERE b.battle_id=? AND b.phase='revealed' AND s.npc_event_a_influence IS NOT NULL AND s.npc_event_b_influence IS NOT NULL
   AND json_extract(b.state_json,'$.mechanicalOutcome')='DRAW' AND json_extract(b.state_json,'$.socialVoteTrigger')='DRAW'
   AND json_extract(reveal.payload_json,'$.socialVoteTrigger')='DRAW'
 `).bind(battleId).first();
 if(!r||r.citizenWinner!==null||!['A_WIN','B_WIN'].includes(r.outcome)||!Number.isSafeInteger(r.createdAt))return null;
 const state=JSON.parse(r.state),a=state.participants.A,b=state.participants.B;
 if(a.role!=='crowd'||b.role!=='crowd'||a.id===b.id||!npcNames[a.id]||!npcNames[b.id]||
  r.winner!==(r.outcome==='A_WIN'?a.id:b.id))return null;
 const participants=(await db.prepare("SELECT actor_id FROM ordinary_draft_progress WHERE role='crowd' AND actor_id IN (?,?)").bind(a.id,b.id).all()).results;
 if(participants.length!==2)return null;
 const votes=(await db.prepare(`SELECT v.slot,v.npc_id AS npcId,v.choice,v.gross,v.tax,v.net,v.counted_at_ms AS countedAt
  FROM ordinary_draft_npc_event_ballot v JOIN ordinary_draft_progress p ON p.actor_id=v.npc_id AND p.role='crowd'
  WHERE v.battle_id=? ORDER BY v.slot`).bind(battleId).all()).results;
 if(votes.length!==7||new Set(votes.map(v=>v.npcId)).size!==7)return null;
 const completedAt=votes[0].countedAt;
 if(!Number.isSafeInteger(completedAt)||completedAt<r.createdAt+60000||
  votes.some((v,i)=>v.slot!==i+1||v.countedAt!==completedAt||!npcNames[v.npcId]||[a.id,b.id].includes(v.npcId)||
   !['A','B'].includes(v.choice)||![1,2].includes(v.gross)||![0,1].includes(v.tax)||v.gross!==v.tax+v.net))return null;
 if((votes.filter(v=>v.choice==='A').length>=4?'A_WIN':'B_WIN')!==r.outcome)return null;
 const ledger=(await db.prepare(`SELECT source_id AS source,target_id AS target,amount,reason,currency
  FROM ordinary_draft_ledger WHERE battle_id=?`).bind(battleId).all()).results;
 const actual=(reason,source,target,amount,currency)=>{
  const rows=ledger.filter(e=>e.reason===reason&&e.source===source&&e.target===target&&e.currency===currency);
  return amount===0?rows.length===0:rows.length===1&&rows[0].amount===amount;
 };
 for(const v of votes){
  if(!actual('world_tax_in',v.npcId,'worldBank',v.tax,'points')||
     !actual('crowd_vote_cost',v.npcId,'crowd:'+battleId,v.net,'points')||
     !actual('rep_crowd_vote_participation','rep_emitter',v.npcId,1,'rep'))return null;
 }
 return {battleId,eventId:'ordinary-result:'+battleId,voteId:'npc-event:'+battleId,battleVersion:r.version,sequence:r.sequence,actorA:a.id,actorB:b.id,
  participants:{A:npcNames[a.id],B:npcNames[b.id]},mechanicalOutcome:'DRAW',socialOutcome:r.outcome==='A_WIN'?'A_SUPPORT':'B_SUPPORT',
  recognizedOutcome:r.outcome,territoryId:null,completedAt,provenance:'ordinary-npc-event-ballots',nativeFinalEventId:null,votes};
}
