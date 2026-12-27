// Internal closed-draft reader for an already-confirmed owned ordinary text.
// No HTTP route, new authority, reply generation, read-side write or timer.
export function createOrdinaryPrivateNpcPendingDraft(db){
 return async function readConfirmedPending(sourceMessageId){
  if(typeof sourceMessageId!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(sourceMessageId))return null;
  const row=await db.prepare(`SELECT q.owner_actor_id AS ownerActorId,a.person_id AS personId,q.source_message_id AS sourceMessageId,
     q.source_created_at_server AS sourceCreatedAtServer,q.roster_snapshot_json AS snapshotJson,
     q.choice_sample AS choiceSample,q.phrase_sample AS phraseSample,q.choice_version AS choiceVersion,q.phrase_version AS phraseVersion
    FROM ordinary_draft_private_npc_pending q
    JOIN ordinary_draft_profile_admission a ON a.actor_id=q.owner_actor_id
    JOIN ordinary_draft_public_messages m ON m.author_actor_id=q.owner_actor_id AND m.message_id=q.source_message_id
    WHERE q.source_message_id=? AND q.source_created_at_server=m.created_at_server
    AND m.text IS NOT NULL AND m.sticker_id IS NULL AND m.trophy_battle_id IS NULL
    AND NOT EXISTS(SELECT 1 FROM ordinary_draft_private_npc_reply r
      WHERE r.owner_actor_id=q.owner_actor_id AND r.source_message_id=q.source_message_id)`).bind(sourceMessageId).first();
  if(!row||!Number.isSafeInteger(row.choiceSample)||row.choiceSample<0||!Number.isSafeInteger(row.phraseSample)||row.phraseSample<0||
     typeof row.sourceCreatedAtServer!=='string'||!Number.isFinite(Date.parse(row.sourceCreatedAtServer)))return null;
  let roster;try{roster=JSON.parse(row.snapshotJson);}catch{return null;}
  if(!roster||Array.isArray(roster)||typeof roster!=='object'||Object.entries(roster).some(([id,value])=>!id||!Number.isFinite(value)))return null;
  return Object.freeze({ownerActorId:row.ownerActorId,personId:row.personId,sourceMessageId:row.sourceMessageId,sourceCreatedAtServer:row.sourceCreatedAtServer,
   roster:Object.freeze(roster),choiceSample:row.choiceSample,phraseSample:row.phraseSample,choiceVersion:row.choiceVersion,phraseVersion:row.phraseVersion});
 };
}
