// Read projections of already settled ordinary battles only. No second event
// store, mutation, new grant or default HTTP route.
import {readOrdinaryNpcEventFact} from './ordinary-npc-event-fact-draft.mjs';
import {createOrdinaryPlayerNpcHistoryDraft,createOrdinaryPlayerNpcWitnessDraft} from './ordinary-player-npc-history-draft.mjs';
const selectTerminal=`
   SELECT r.battle_id AS battleId,r.battle_version AS battleVersion,
     r.sequence AS sequence,s.territory_id AS territoryId,
     pa.display_name AS nameA,pb.display_name AS nameB,
     json_extract(b.state_json,'$.mechanicalOutcome') AS mechanicalOutcome,
     COALESCE(rec.social_outcome,json_extract(b.state_json,'$.socialOutcome')) AS socialOutcome,
     r.recognized_outcome AS recognizedOutcome,
     rec.vote_id AS voteId,COALESCE(deadline.closed_at_ms,final.created_at_ms) AS completedAt,
     final.event_id AS nativeFinalEventId`;
const fromTerminal=`
   FROM ordinary_draft_result r
   JOIN ordinary_draft_battle_scope s ON s.battle_id=r.battle_id AND s.territory_id IS NOT NULL
   JOIN gameplay_battles b ON b.battle_id=r.battle_id AND b.version=r.battle_version
   JOIN gameplay_battle_persons a ON a.battle_id=r.battle_id AND a.side='A'
   JOIN gameplay_battle_persons z ON z.battle_id=r.battle_id AND z.side='B'
   JOIN ordinary_draft_profile_admission pa ON pa.person_id=a.person_id
   JOIN ordinary_draft_profile_admission pb ON pb.person_id=z.person_id
   LEFT JOIN gameplay_closed_draw_recognition rec ON rec.battle_id=r.battle_id AND rec.battle_version=b.version AND rec.recognized_outcome=r.recognized_outcome
   LEFT JOIN gameplay_social_vote_deadlines deadline ON deadline.vote_id=rec.vote_id AND deadline.status='closed'
   LEFT JOIN gameplay_event_outbox final ON final.battle_id=r.battle_id AND final.event_id=r.battle_id||':final' AND final.version=r.battle_version AND final.event_type='battle.finalized'`;
const terminalOnly=`
   WHERE ((b.phase='final' AND final.event_id IS NOT NULL AND json_extract(b.state_json,'$.recognizedOutcome')=r.recognized_outcome)
      OR (b.phase='revealed' AND rec.vote_id IS NOT NULL AND deadline.closed_at_ms IS NOT NULL))`;
const order=' ORDER BY r.sequence DESC LIMIT 50';
const validRow=r=>Number.isSafeInteger(r.completedAt)&&r.completedAt>=0&&Number.isSafeInteger(r.battleVersion)&&
 ['A_WIN','B_WIN','DRAW'].includes(r.mechanicalOutcome)&&['NONE','A_SUPPORT','B_SUPPORT'].includes(r.socialOutcome)&&['A_WIN','B_WIN','DRAW'].includes(r.recognizedOutcome);
const project=r=>({eventId:'ordinary-result:'+r.battleId,battleId:r.battleId,voteId:r.voteId??null,battleVersion:r.battleVersion,
 participants:{A:r.nameA,B:r.nameB},mechanicalOutcome:r.mechanicalOutcome,socialOutcome:r.socialOutcome,recognizedOutcome:r.recognizedOutcome,
 territoryId:r.territoryId,completedAt:r.completedAt,provenance:r.voteId?'native-vote-recognition':'native-final-event',
 nativeFinalEventId:r.nativeFinalEventId??null});

export function createOrdinaryEventHistoryDraft(db,{includeTypedPlayerNpc=false}={}){
 const personal=includeTypedPlayerNpc?createOrdinaryPlayerNpcHistoryDraft(db):null;
 return async function readVerifiedOrdinaryHistory(personId){
  if(typeof personId!=='string'||!personId||personId.length>64)return [];
  const rows=await db.prepare(selectTerminal+fromTerminal+
   ' JOIN ordinary_draft_profile_admission viewer ON viewer.person_id=?'+terminalOnly+`
   AND (viewer.person_id IN(a.person_id,z.person_id) OR EXISTS(
      SELECT 1 FROM gameplay_battle_spectator_capabilities capability
      JOIN gameplay_social_ballots ballot ON ballot.vote_id=rec.vote_id AND ballot.person_id=capability.person_id
      WHERE capability.battle_id=r.battle_id AND capability.person_id=viewer.person_id AND capability.status='active'))`+order).bind(personId).all();
  const own=(rows.results||[]).filter(validRow).map(project);
  if(!personal)return own;
  return [...own,...await personal(personId)].sort((a,b)=>b.completedAt-a.completedAt||a.eventId.localeCompare(b.eventId)).slice(0,50);
 };
}

// Internal ordinary judge memory source. The actual named native ballot is
// the only receipt of witnessing. Never infer knowledge from public access,
// a nearby profile, dialogue or unverified relays. No public viewer endpoint.
export function createOrdinaryNpcWitnessHistoryDraft(db,{includeTypedPlayerNpc=false}={}){
 const personal=includeTypedPlayerNpc?createOrdinaryPlayerNpcWitnessDraft(db):null;
 return async function readOrdinaryNpcWitnessHistory(npcId){
  if(typeof npcId!=='string'||!/^npc_[A-Za-z0-9_-]{1,64}$/.test(npcId))return [];
  const rows=await db.prepare(selectTerminal+',ballot.choice AS witnessedChoice'+fromTerminal+`
   JOIN gameplay_social_npc_ballots ballot ON ballot.vote_id=rec.vote_id AND ballot.ordinary_npc_id=?
    AND ballot.ordinary_judge_version='ordinary_style_v1'
   JOIN ordinary_draft_progress npc ON npc.actor_id=ballot.ordinary_npc_id AND npc.role='crowd'`+terminalOnly+order).bind(npcId).all();
  const facts=(rows.results||[]).filter(r=>validRow(r)&&['A','B'].includes(r.witnessedChoice))
   .map(r=>({sequence:r.sequence,fact:{...project(r),witnessedChoice:r.witnessedChoice}}));
  // The distinct NPC-only event owner records its actual paid voters in the
  // same ordinary result journal. Neither a fighter nor a nonvoter gains memory.
  const eventRows=await db.prepare(`SELECT ballot.battle_id AS battleId FROM ordinary_draft_npc_event_ballot ballot
   JOIN ordinary_draft_result r ON r.battle_id=ballot.battle_id
   WHERE ballot.npc_id=? ORDER BY r.sequence DESC LIMIT 50`).bind(npcId).all();
  for(const row of eventRows.results||[]){
   const event=await readOrdinaryNpcEventFact(db,row.battleId);
   const own=event?.votes.find(v=>v.npcId===npcId);
   if(!own)continue;
   const {sequence,votes,actorA,actorB,...fact}=event;
   facts.push({sequence,fact:{...fact,witnessedChoice:own.choice}});
  }
  if(personal)for(const row of await personal(npcId)){
   const {sequence,...fact}=row;facts.push({sequence,fact});
  }
  return facts.sort((a,b)=>b.sequence-a.sequence).slice(0,50).map(x=>x.fact);
 };
}
