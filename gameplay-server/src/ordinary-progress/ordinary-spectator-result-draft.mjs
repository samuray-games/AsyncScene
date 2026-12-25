// Isolated ordinary product projection. No new route, capability grant,
// admission, production data, or general battle enumeration. The existing
// signed spectator owner calls the reader only after native verification.
export function createOrdinarySpectatorResultDraft(db,{includeVoteId=false}={}){
 return async function readVerifiedOrdinaryViewerResult(actorId){
  if(typeof actorId!=='string'||!actorId||actorId.length>64)return null;
  const row=await db.prepare(`
   SELECT b.battle_id AS battleId,
     ${includeVoteId?"d.vote_id AS voteId,":""}w.display_name AS winnerName,
     CASE d.final_choice WHEN 'A' THEN d.count_a ELSE d.count_b END AS winnerVotes,
     CASE d.final_choice WHEN 'A' THEN d.count_b ELSE d.count_a END AS otherVotes
   FROM ordinary_draft_battle_scope s
   JOIN gameplay_battles b ON b.battle_id=s.battle_id
   JOIN gameplay_closed_draw_recognition r ON r.battle_id=b.battle_id AND r.battle_version=b.version
   JOIN gameplay_social_vote_deadlines d ON d.vote_id=r.vote_id AND d.status='closed'
   JOIN ordinary_draft_result o ON o.battle_id=b.battle_id AND o.recognized_outcome=r.recognized_outcome
   JOIN gameplay_battle_persons winner ON winner.battle_id=b.battle_id AND winner.side=d.final_choice
   JOIN ordinary_draft_profile_admission w ON w.person_id=winner.person_id AND w.actor_id=o.winner_id
   JOIN gameplay_battle_spectator_capabilities c ON c.battle_id=b.battle_id AND c.person_id=? AND c.status='active'
   JOIN gameplay_social_ballots ballot ON ballot.vote_id=r.vote_id AND ballot.person_id=c.person_id
   JOIN ordinary_draft_profile_admission viewer ON viewer.person_id=c.person_id
   WHERE NOT EXISTS(SELECT 1 FROM gameplay_battle_persons p WHERE p.battle_id=b.battle_id AND p.person_id=c.person_id)
   ORDER BY d.closed_at_ms DESC,b.battle_id DESC LIMIT 1
  `).bind(actorId).first();
  return row||null;
 };
}

// The existing open signed draw reader has already checked the viewer grant.
// Resolve the two ordinary display names only within that same active scope.
export function createOrdinarySpectatorNamesDraft(db){
 return async function readVerifiedOrdinaryViewerNames(actorId,battleId){
  if(typeof actorId!=='string'||!actorId||actorId.length>64||typeof battleId!=='string'||!battleId)return null;
  const row=await db.prepare(`
   SELECT pa.display_name AS A,pb.display_name AS B
   FROM ordinary_draft_battle_scope s
   JOIN gameplay_battle_persons a ON a.battle_id=s.battle_id AND a.side='A'
   JOIN gameplay_battle_persons b ON b.battle_id=s.battle_id AND b.side='B'
   JOIN ordinary_draft_profile_admission pa ON pa.person_id=a.person_id
   JOIN ordinary_draft_profile_admission pb ON pb.person_id=b.person_id
   JOIN gameplay_battle_spectator_capabilities c ON c.battle_id=s.battle_id AND c.person_id=? AND c.status='active'
   JOIN ordinary_draft_profile_admission viewer ON viewer.person_id=c.person_id
   WHERE s.battle_id=? AND c.person_id NOT IN (a.person_id,b.person_id)
  `).bind(actorId,battleId).first();
  return row||null;
 };
}

// Read four already revealed canonical texts only within the existing
// authorized ordinary open spectator scope; no participant tactics/offers.
export function createOrdinarySpectatorDialogueDraft(db){
 return async function readVerifiedOrdinaryViewerDialogue(actorId,battleId){
  if(typeof actorId!=='string'||!actorId||actorId.length>64||typeof battleId!=='string'||!battleId)return null;
  const rows=await db.prepare(`
   SELECT t.side,t.attack_text AS attack,t.defense_text AS defense
   FROM ordinary_draft_battle_scope s
   JOIN gameplay_battles battle ON battle.battle_id=s.battle_id AND battle.phase='revealed'
   JOIN gameplay_battle_spectator_capabilities c ON c.battle_id=s.battle_id AND c.person_id=? AND c.status='active'
   JOIN ordinary_draft_profile_admission viewer ON viewer.person_id=c.person_id
   JOIN gameplay_battle_text_commits t ON t.battle_id=s.battle_id AND t.signed_session_id IS NOT NULL
   WHERE s.battle_id=? AND NOT EXISTS(
    SELECT 1 FROM gameplay_battle_persons participant WHERE participant.battle_id=s.battle_id AND participant.person_id=c.person_id)
   ORDER BY t.side
  `).bind(actorId,battleId).all();
  const pair=rows.results||[];
  if(pair.length!==2||pair[0].side!=='A'||pair[1].side!=='B'||pair.some(x=>typeof x.attack!=='string'||typeof x.defense!=='string'||!x.attack||!x.defense))return null;
  return Object.fromEntries(pair.map(x=>[x.side,{attack:{text:x.attack},defense:{text:x.defense}}]));
 };
}
