// One read projection of the already settled ordinary battle. No second
// event store, mutation, new grant or default HTTP route.
// The caller provides the already verified person; keep the admitted
// participant/actual voting witness boundary on the native persisted rows.
export function createOrdinaryEventHistoryDraft(db){
 return async function readVerifiedOrdinaryHistory(personId){
  if(typeof personId!=='string'||!personId||personId.length>64)return [];
  const rows=await db.prepare(`
   SELECT r.battle_id AS battleId,r.battle_version AS battleVersion,
     r.sequence AS sequence,s.territory_id AS territoryId,
     pa.display_name AS nameA,pb.display_name AS nameB,
     json_extract(b.state_json,'$.mechanicalOutcome') AS mechanicalOutcome,
     COALESCE(rec.social_outcome,json_extract(b.state_json,'$.socialOutcome')) AS socialOutcome,
     r.recognized_outcome AS recognizedOutcome,
     rec.vote_id AS voteId,COALESCE(deadline.closed_at_ms,final.created_at_ms) AS completedAt,
     final.event_id AS nativeFinalEventId
   FROM ordinary_draft_result r
   JOIN ordinary_draft_battle_scope s ON s.battle_id=r.battle_id AND s.territory_id IS NOT NULL
   JOIN gameplay_battles b ON b.battle_id=r.battle_id AND b.version=r.battle_version
   JOIN gameplay_battle_persons a ON a.battle_id=r.battle_id AND a.side='A'
   JOIN gameplay_battle_persons z ON z.battle_id=r.battle_id AND z.side='B'
   JOIN ordinary_draft_profile_admission pa ON pa.person_id=a.person_id
   JOIN ordinary_draft_profile_admission pb ON pb.person_id=z.person_id
   JOIN ordinary_draft_profile_admission viewer ON viewer.person_id=?
   LEFT JOIN gameplay_closed_draw_recognition rec ON rec.battle_id=r.battle_id AND rec.battle_version=b.version AND rec.recognized_outcome=r.recognized_outcome
   LEFT JOIN gameplay_social_vote_deadlines deadline ON deadline.vote_id=rec.vote_id AND deadline.status='closed'
   LEFT JOIN gameplay_event_outbox final ON final.battle_id=r.battle_id AND final.event_id=r.battle_id||':final' AND final.version=r.battle_version AND final.event_type='battle.finalized'
   WHERE ((b.phase='final' AND final.event_id IS NOT NULL AND json_extract(b.state_json,'$.recognizedOutcome')=r.recognized_outcome)
      OR (b.phase='revealed' AND rec.vote_id IS NOT NULL AND deadline.closed_at_ms IS NOT NULL))
   AND (viewer.person_id IN(a.person_id,z.person_id) OR EXISTS(
      SELECT 1 FROM gameplay_battle_spectator_capabilities capability
      JOIN gameplay_social_ballots ballot ON ballot.vote_id=rec.vote_id AND ballot.person_id=capability.person_id
      WHERE capability.battle_id=r.battle_id AND capability.person_id=viewer.person_id AND capability.status='active'))
   ORDER BY r.sequence DESC LIMIT 50
  `).bind(personId).all();
  return (rows.results||[]).filter(r=>Number.isSafeInteger(r.completedAt)&&r.completedAt>=0&&Number.isSafeInteger(r.battleVersion)&&
   ['A_WIN','B_WIN','DRAW'].includes(r.mechanicalOutcome)&&['NONE','A_SUPPORT','B_SUPPORT'].includes(r.socialOutcome)&&['A_WIN','B_WIN','DRAW'].includes(r.recognizedOutcome))
   .map(r=>({eventId:'ordinary-result:'+r.battleId,battleId:r.battleId,voteId:r.voteId??null,battleVersion:r.battleVersion,
    participants:{A:r.nameA,B:r.nameB},mechanicalOutcome:r.mechanicalOutcome,socialOutcome:r.socialOutcome,recognizedOutcome:r.recognizedOutcome,
    territoryId:r.territoryId,completedAt:r.completedAt,provenance:r.voteId?'native-vote-recognition':'native-final-event',
    nativeFinalEventId:r.nativeFinalEventId??null}));
 };
}
