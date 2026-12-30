// Isolated own-mailbox read, no NPC account, public projection, trigger or producer.
// The calling private reader must already have verified the admitted owner.
import {npcNames} from './ordinary-npc-event-fact-draft.mjs';
const validId=id=>typeof id==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);
const validReply=r=>validId(r.messageId)&&Object.hasOwn(npcNames,r.npcId)&&typeof r.text==='string'&&r.text.trim().length>0&&r.text.length<=1000&&typeof r.createdAtServer==='string'&&Number.isFinite(Date.parse(r.createdAtServer));
export function createOwnOrdinaryPrivateNpcRepliesDraft(db){
 return async function readOwnNpcReplies(verifiedPersonId){
  if(typeof verifiedPersonId!=='string'||!verifiedPersonId||verifiedPersonId.length>64)return [];
  const rows=(await db.prepare(`SELECT r.reply_id AS messageId,r.npc_id AS npcId,r.reply_text AS text,r.created_at_server AS createdAtServer
   FROM ordinary_draft_private_npc_reply r
   JOIN ordinary_draft_profile_admission a ON a.actor_id=r.owner_actor_id
   JOIN ordinary_draft_public_messages m ON m.message_id=r.source_message_id AND m.author_actor_id=a.actor_id
   WHERE a.person_id=? AND r.decision='reply' AND m.text IS NOT NULL AND m.sticker_id IS NULL AND m.trophy_battle_id IS NULL
   ORDER BY r.created_at_server DESC,r.reply_id LIMIT 50`).bind(verifiedPersonId).all()).results||[];
  return rows.filter(validReply)
    .map(r=>({messageId:r.messageId,kind:'npc-private-reaction',npcId:r.npcId,npcDisplayName:npcNames[r.npcId],text:r.text,createdAtServer:r.createdAtServer}));
 };
}

// The newest-50 reply projection is not the historical contact registry.
// Each finite, still-present ordinary NPC gets bounded keyset pages only until
// the first genuinely valid owned reply. Never turn a sticker or none into a contact.
export function createOwnOrdinaryNpcContactsDraft({db,ordinaryNpcRoster}){
 const npcIds=[...new Set((Array.isArray(ordinaryNpcRoster)?ordinaryNpcRoster:[]).filter(x=>x?.npc===true&&x.role==='crowd'&&Object.hasOwn(npcNames,x.id)).map(x=>x.id))].sort();
 return async function readOwnNpcContacts(verifiedPersonId){
  if(typeof verifiedPersonId!=='string'||!verifiedPersonId||verifiedPersonId.length>64)return [];
  const known=new Set();
  let pending=npcIds.map(npcId=>({npcId,after:null,ceiling:null})),limit=1;
  while(pending.length){
   // One finite-roster query per round. First round returns at most one row
   // per NPC; only invalid candidates need later bounded keyset pages.
   // Freeze each NPC's existing rowid ceiling to avoid chasing new inserts.
   const sql=limit===1?`WITH requested(npc_id,after_pos,max_pos) AS (VALUES ${pending.map(()=>'(?,?,?)').join(',')}),
     first_rows AS (
      SELECT r.npc_id AS npcId,MIN(r.rowid) AS contact_pos,MAX(r.rowid) AS contact_ceiling
      FROM requested q JOIN ordinary_draft_private_npc_reply r ON r.npc_id=q.npc_id
      JOIN ordinary_draft_profile_admission a ON a.actor_id=r.owner_actor_id
      JOIN ordinary_draft_public_messages m ON m.message_id=r.source_message_id AND m.author_actor_id=a.actor_id
      JOIN ordinary_draft_progress p ON p.actor_id=r.npc_id AND p.role='crowd'
      WHERE a.person_id=? AND r.decision='reply' AND m.text IS NOT NULL AND m.sticker_id IS NULL AND m.trophy_battle_id IS NULL
       AND (q.after_pos IS NULL OR r.rowid>q.after_pos) AND (q.max_pos IS NULL OR r.rowid<=q.max_pos)
      GROUP BY r.npc_id)
     SELECT f.contact_pos,r.reply_id AS messageId,f.npcId,r.reply_text AS text,r.created_at_server AS createdAtServer,f.contact_ceiling
     FROM first_rows f JOIN ordinary_draft_private_npc_reply r ON r.rowid=f.contact_pos ORDER BY f.npcId`:`WITH requested(npc_id,after_pos,max_pos) AS (VALUES ${pending.map(()=>'(?,?,?)').join(',')}),
     ranked AS (
      SELECT r.rowid AS contact_pos,r.reply_id AS messageId,r.npc_id AS npcId,r.reply_text AS text,r.created_at_server AS createdAtServer,
       MAX(r.rowid) OVER(PARTITION BY r.npc_id) AS contact_ceiling,
       ROW_NUMBER() OVER(PARTITION BY r.npc_id ORDER BY r.rowid) AS contact_rank
      FROM requested q JOIN ordinary_draft_private_npc_reply r ON r.npc_id=q.npc_id
      JOIN ordinary_draft_profile_admission a ON a.actor_id=r.owner_actor_id
      JOIN ordinary_draft_public_messages m ON m.message_id=r.source_message_id AND m.author_actor_id=a.actor_id
      JOIN ordinary_draft_progress p ON p.actor_id=r.npc_id AND p.role='crowd'
      WHERE a.person_id=? AND r.decision='reply' AND m.text IS NOT NULL AND m.sticker_id IS NULL AND m.trophy_battle_id IS NULL
       AND (q.after_pos IS NULL OR r.rowid>q.after_pos) AND (q.max_pos IS NULL OR r.rowid<=q.max_pos))
     SELECT * FROM ranked WHERE contact_rank<=? ORDER BY npcId,contact_pos`;
   const args=[...pending.flatMap(x=>[x.npcId,x.after,x.ceiling]),verifiedPersonId];if(limit!==1)args.push(limit);
   const rows=(await db.prepare(sql).bind(...args).all()).results;
   if(!Array.isArray(rows))throw Error('ordinary NPC contacts unavailable');
   const next=[];
   for(const item of pending){
    const page=rows.filter(r=>r.npcId===item.npcId);
    if(page.some(validReply)){known.add(item.npcId);continue;}
    if(page.length<limit)continue;
    const after=page.at(-1)?.contact_pos,ceiling=item.ceiling??page[0]?.contact_ceiling;
    if(!Number.isSafeInteger(after)||!Number.isSafeInteger(ceiling)||after>ceiling||item.after!==null&&after<=item.after)throw Error('ordinary NPC contacts unavailable');
    if(after<ceiling)next.push({npcId:item.npcId,after,ceiling});
   }
   pending=next;limit=50;
  }
  return npcIds.filter(npcId=>known.has(npcId)).map(npcId=>({npcId,npcDisplayName:npcNames[npcId]}));
 };
}
