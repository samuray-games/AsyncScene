// Internal isolated ordinary producer only. Source must already be confirmed
// and captured by the existing trusted message transaction. No HTTP route,
// scheduler, NPC account, public publication or money effect.
import {createOrdinaryPrivateNpcPendingDraft} from './ordinary-private-npc-pending-draft.mjs';
import {createOrdinaryPlayerNpcPrivateReactionFactDraft} from './ordinary-player-npc-history-draft.mjs';
import {chooseOrdinaryPrivateNpcReactionDefault} from './ordinary-private-npc-reaction-choice.local.mjs';
import {ordinaryPrivateNpcReactionPhrase} from './ordinary-private-npc-reaction-phrase.local.mjs';
const DENOM=9007199254740992;
async function replyId(sourceMessageId){
 const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('ordinary-private-npc-reply-v1:'+sourceMessageId))).slice(0,16);
 hash[6]=(hash[6]&15)|64;hash[8]=(hash[8]&63)|128;
 const h=Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('');
 return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
}
export function createOrdinaryPrivateNpcReplyProducerDraft({db,resolveOrdinaryAdmission}){
 if(typeof resolveOrdinaryAdmission!=='function')throw TypeError('existing ordinary owner required');
 const readPending=createOrdinaryPrivateNpcPendingDraft(db);
 const readFact=createOrdinaryPlayerNpcPrivateReactionFactDraft(db);
 return async function processConfirmedMessage(sourceMessageId){
  const pending=await readPending(sourceMessageId);
  if(!pending)return {kind:'no-pending'};
  const owner=await resolveOrdinaryAdmission(pending.personId);
  if(owner?.personId!==pending.personId||owner.role!=='citizen')return {kind:'uncomputed'};
  if(pending.choiceVersion!=='ordinary-default-choice-v1'||pending.phraseVersion!=='ordinary-battle-reply-ru-v1')return {kind:'uncomputed'};
  const choice=chooseOrdinaryPrivateNpcReactionDefault(Object.keys(pending.roster),pending.choiceSample/DENOM);
  if(choice.kind==='uncomputed')return {kind:'uncomputed'};
  let decision='none',id=null,npcId=null,text=null;
  if(choice.kind==='selected'){
   const beforeMs=Date.parse(pending.sourceCreatedAtServer);
   if(!Number.isSafeInteger(beforeMs)||beforeMs<0)return {kind:'uncomputed'};
   const fact=await readFact(pending.personId,choice.npcId,beforeMs);
   if(fact){
    text=ordinaryPrivateNpcReactionPhrase(fact.block,pending.roster[choice.npcId],pending.phraseSample/DENOM);
    if(!text)return {kind:'uncomputed'};
    decision='reply';id=await replyId(pending.sourceMessageId);npcId=choice.npcId;
   }
  }
  // Verified pending source and current ordinary admission still bind the
  // stored owner; one decision row closes pending atomically. No update/reroll.
  const still=await resolveOrdinaryAdmission(pending.personId);
  if(still?.personId!==pending.personId||still.role!=='citizen')return {kind:'uncomputed'};
  const result=await db.prepare(`INSERT INTO ordinary_draft_private_npc_reply
    (owner_actor_id,source_message_id,decision,reply_id,npc_id,reply_text,created_at_server)
    SELECT q.owner_actor_id,q.source_message_id,?,?,?,?,q.source_created_at_server
    FROM ordinary_draft_private_npc_pending q JOIN ordinary_draft_profile_admission a ON a.actor_id=q.owner_actor_id
    WHERE q.owner_actor_id=? AND q.source_message_id=? AND a.person_id=?
    ON CONFLICT(owner_actor_id,source_message_id) DO NOTHING`)
    .bind(decision,id,npcId,text,pending.ownerActorId,pending.sourceMessageId,pending.personId).run();
  return {kind:result?.meta?.changes===1?'committed':'already-decided'};
 };
}
