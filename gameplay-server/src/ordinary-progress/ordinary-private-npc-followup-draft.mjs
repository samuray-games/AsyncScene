// Internal disposable post-ACK helper, not a route or a live scheduler.
// Invoke only after a newly confirmed own ordinary text has returned its ACK.
// One immutable receipt selects at most one older source, rotating exhausted
// attempts without ever updating or rerolling the existing pending snapshot.
export function createOrdinaryPrivateNpcFollowupDraft({db,resolveOrdinaryAdmission,processConfirmedMessage}){
 if(typeof resolveOrdinaryAdmission!=='function'||typeof processConfirmedMessage!=='function')throw TypeError('existing ordinary producer required');
 return async function processOnePrior(personId,triggerSourceMessageId){
  const owner=await resolveOrdinaryAdmission(personId);
  if(!owner||owner.personId!==personId||owner.role!=='citizen')return {kind:'uncomputed'};
  const receipt=await db.prepare(`INSERT INTO ordinary_draft_private_npc_followup
    (owner_actor_id,trigger_source_message_id,older_source_message_id)
    SELECT current.author_actor_id,current.message_id,p.source_message_id
    FROM ordinary_draft_public_messages current
    JOIN ordinary_draft_profile_admission a ON a.actor_id=current.author_actor_id
    JOIN ordinary_draft_private_npc_pending q ON q.owner_actor_id=current.author_actor_id AND q.source_message_id=current.message_id
    JOIN ordinary_draft_private_npc_pending p ON p.owner_actor_id=current.author_actor_id
    JOIN ordinary_draft_public_messages old ON old.message_id=p.source_message_id AND old.author_actor_id=p.owner_actor_id
    WHERE current.message_id=? AND a.person_id=? AND current.text IS NOT NULL AND current.sticker_id IS NULL AND current.trophy_battle_id IS NULL
      AND old.sequence<current.sequence
      AND NOT EXISTS(SELECT 1 FROM ordinary_draft_private_npc_reply r WHERE r.owner_actor_id=p.owner_actor_id AND r.source_message_id=p.source_message_id)
    ORDER BY (SELECT COUNT(*) FROM ordinary_draft_private_npc_followup f WHERE f.owner_actor_id=p.owner_actor_id AND f.older_source_message_id=p.source_message_id),old.sequence
    LIMIT 1 ON CONFLICT(owner_actor_id,trigger_source_message_id) DO NOTHING`).bind(triggerSourceMessageId,personId).run();
  if(receipt?.meta?.changes!==1)return {kind:'no-new-prior'};
  const selected=await db.prepare(`SELECT f.older_source_message_id AS sourceMessageId
    FROM ordinary_draft_private_npc_followup f JOIN ordinary_draft_profile_admission a ON a.actor_id=f.owner_actor_id
    WHERE f.trigger_source_message_id=? AND a.person_id=?`).bind(triggerSourceMessageId,personId).first();
  if(!selected)return {kind:'uncomputed'};
  try{return {kind:'attempted',result:await processConfirmedMessage(selected.sourceMessageId)};}
  catch{return {kind:'deferred'};}
 };
}
