// Disposable own NPC-contact stickers, separate from citizen conversations and NPC replies.
import {validateClientOperationId} from '../../../messaging-server/src/message-contract.mjs';
import {isOrdinaryStickerId} from './ordinary-sticker-message-draft.mjs';
import {npcNames} from './ordinary-npc-event-fact-draft.mjs';
const type='npc-private-sticker.create';
const wire=r=>({messageId:r.message_id,kind:'npc-private-sticker',npcId:r.npc_id,npcDisplayName:npcNames[r.npc_id],content:{stickerId:r.sticker_id},createdAtServer:r.created_at_server});
export function createOrdinaryNpcPrivateStickerDraft({db,ordinaryNpcRoster}){
 const npcIds=new Set((ordinaryNpcRoster||[]).filter(x=>x?.npc===true&&x.role==='crowd'&&Object.hasOwn(npcNames,x.id)).map(x=>x.id));
 function parse(v){
  if(!v||Array.isArray(v)||Object.keys(v).sort().join(',')!=='clientOperationId,content,npcId,type'||v.type!==type||
     !validateClientOperationId(v.clientOperationId).ok||!npcIds.has(v.npcId)||!v.content||Object.keys(v.content).join(',')!=='stickerId'||!isOrdinaryStickerId(v.content.stickerId))return null;
  return {id:v.clientOperationId,npc:v.npcId,sticker:v.content.stickerId};
 }
 function prepare(personId,op,messageId,created){
  return db.prepare(`INSERT INTO ordinary_draft_private_npc_sticker(message_id,owner_actor_id,client_operation_id,npc_id,sticker_id,created_at_server)
   SELECT ?,a.actor_id,?,?,?,? FROM ordinary_draft_profile_admission a WHERE a.person_id=? AND EXISTS(SELECT 1 FROM ordinary_draft_progress p WHERE p.actor_id=? AND p.role='crowd') AND EXISTS(
    SELECT 1 FROM ordinary_draft_private_npc_reply r JOIN ordinary_draft_public_messages m ON m.message_id=r.source_message_id AND m.author_actor_id=a.actor_id
    WHERE r.owner_actor_id=a.actor_id AND r.npc_id=? AND r.decision='reply' AND m.text IS NOT NULL AND m.sticker_id IS NULL AND m.trophy_battle_id IS NULL)
   ON CONFLICT(owner_actor_id,client_operation_id) DO UPDATE SET client_operation_id=excluded.client_operation_id
   WHERE npc_id=excluded.npc_id AND sticker_id=excluded.sticker_id`).bind(messageId,op.id,op.npc,op.sticker,created,personId,op.npc,op.npc);
 }
 async function readOne(personId,op){
  const r=await db.prepare(`SELECT s.* FROM ordinary_draft_private_npc_sticker s JOIN ordinary_draft_profile_admission a ON a.actor_id=s.owner_actor_id
    WHERE a.person_id=? AND s.client_operation_id=? AND s.npc_id=? AND s.sticker_id=?`).bind(personId,op.id,op.npc,op.sticker).first();
  return r?wire(r):null;
 }
 async function readOwn(personId){
  const rows=(await db.prepare(`SELECT s.* FROM ordinary_draft_private_npc_sticker s JOIN ordinary_draft_profile_admission a ON a.actor_id=s.owner_actor_id
    WHERE a.person_id=? ORDER BY s.created_at_server DESC,s.message_id LIMIT 50`).bind(personId).all()).results||[];
  return rows.filter(r=>Object.hasOwn(npcNames,r.npc_id)&&isOrdinaryStickerId(r.sticker_id)).map(wire);
 }
 return {parse,prepare,readOne,readOwn};
}
