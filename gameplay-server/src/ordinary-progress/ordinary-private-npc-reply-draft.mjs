// Isolated own-mailbox read, no NPC account, public projection, trigger or producer.
// The calling private reader must already have verified the admitted owner.
import {npcNames} from './ordinary-npc-event-fact-draft.mjs';
const validId=id=>typeof id==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);
export function createOwnOrdinaryPrivateNpcRepliesDraft(db){
 return async function readOwnNpcReplies(verifiedPersonId){
  if(typeof verifiedPersonId!=='string'||!verifiedPersonId||verifiedPersonId.length>64)return [];
  const rows=(await db.prepare(`SELECT r.reply_id AS messageId,r.npc_id AS npcId,r.reply_text AS text,r.created_at_server AS createdAtServer
   FROM ordinary_draft_private_npc_reply r
   JOIN ordinary_draft_profile_admission a ON a.actor_id=r.owner_actor_id
   JOIN ordinary_draft_public_messages m ON m.message_id=r.source_message_id AND m.author_actor_id=a.actor_id
   WHERE a.person_id=? AND r.decision='reply' AND m.text IS NOT NULL AND m.sticker_id IS NULL AND m.trophy_battle_id IS NULL
   ORDER BY r.created_at_server DESC,r.reply_id LIMIT 50`).bind(verifiedPersonId).all()).results||[];
  return rows.filter(r=>validId(r.messageId)&&Object.hasOwn(npcNames,r.npcId)&&typeof r.text==='string'&&r.text.trim().length>0&&r.text.length<=1000&&typeof r.createdAtServer==='string'&&Number.isFinite(Date.parse(r.createdAtServer)))
    .map(r=>({messageId:r.messageId,kind:'npc-private-reaction',npcId:r.npcId,npcDisplayName:npcNames[r.npcId],text:r.text,createdAtServer:r.createdAtServer}));
 };
}
