// Isolated ordinary DM. Reuses existing native signed identity and the
// reviewed text/operation validation from PR462. No live endpoint.
import {validateClientOperationId,validatePublicTextMessage} from '../../../messaging-server/src/message-contract.mjs';
import {createK1RequestVerifier} from '../../production/k1-request-auth.mjs';
import {createSessionEffectStore} from '../../production/session-effect-store.mjs';
import {isOrdinaryStickerId,parseStickerOperation} from './ordinary-sticker-message-draft.mjs';
import {createOwnOrdinaryPrivateNpcRepliesDraft,createOwnOrdinaryNpcContactsDraft} from './ordinary-private-npc-reply-draft.mjs';
import {createOrdinaryNpcPrivateStickerDraft} from './ordinary-npc-private-sticker-draft.mjs';
const path='/v1/ordinary/private-messages', prefix='ordinary-network-';
const send=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const opaqueId=x=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);
function parseOperation(v){
 if(!v||Array.isArray(v)||typeof v!=='object'||Object.keys(v).sort().join(',')!=='clientOperationId,content,recipientActorId,type'||
    v.type!=='message.create'||!validateClientOperationId(v.clientOperationId).ok||
    typeof v.recipientActorId!=='string'||!v.recipientActorId.startsWith(prefix)||!/^[A-Za-z0-9_-]{1,47}$/.test(v.recipientActorId.slice(prefix.length)))return null;
 return validatePublicTextMessage(v.content).ok?JSON.stringify({type:'message.create',clientOperationId:v.clientOperationId,recipientActorId:v.recipientActorId,content:{text:v.content.text}}):parseStickerOperation(v,true);
}
async function readBody(request,max){
 const length=request.headers.get('content-length');if(length!==null&&Number(length)>max)throw Error('body too large');
 const reader=request.clone().body?.getReader();if(!reader)throw Error('missing body');
 const decoder=new TextDecoder('utf-8',{fatal:true});let text='',size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){void reader.cancel();throw Error('body too large');}text+=decoder.decode(value,{stream:true});}
 return JSON.parse(text+decoder.decode());
}
const wire=r=>({messageId:r.message_id,schemaVersion:1,conversationId:r.conversation_id,channel:'private',
 authorActorId:r.author_actor_id,authorDisplayName:r.author_display_name,recipientActorId:r.recipient_actor_id,
 recipientDisplayName:r.recipient_display_name,kind:isOrdinaryStickerId(r.sticker_id)?'sticker':'text',content:r.state==='deleted'?null:isOrdinaryStickerId(r.sticker_id)?{stickerId:r.sticker_id}:{text:r.text},createdAtServer:r.created_at_server,revision:r.revision??1,state:r.state??'active'});
export function createOrdinaryPrivateChatDraft({db,expectedDestinationOrigin,approvedSettings,now=Date.now,resolveOrdinaryAdmission,revisionReads=false,npcPrivateReplies=false,npcPrivateStickers=false,ordinaryNpcRoster=null}){
 if(typeof resolveOrdinaryAdmission!=='function')throw TypeError('existing ordinary owner required');
 const readNpcReplies=npcPrivateReplies?createOwnOrdinaryPrivateNpcRepliesDraft(db):null;
 const readNpcContacts=npcPrivateReplies===true?createOwnOrdinaryNpcContactsDraft({db,ordinaryNpcRoster}):null;
 const npcStickers=npcPrivateStickers===true&&npcPrivateReplies===true?createOrdinaryNpcPrivateStickerDraft({db,ordinaryNpcRoster}):null;
 const ownerAllows=id=>{const p=resolveOrdinaryAdmission(id);return p?.personId===id&&p.role==='citizen';};
 const seam={db,expectedDestinationOrigin,approvedSettings,now,createK1Verifier:createK1RequestVerifier};
 const effects=createSessionEffectStore({...seam,expectedMethod:'POST',expectedPath:path});
 async function write(request){
  let value;
  try{value=await readBody(request,approvedSettings.maxBodyBytes);}catch{return send({error:'INVALID_MESSAGE'},400);}
  const npcOperation=npcStickers?.parse(value);
  if(npcOperation){
   let personId=null;
   const result=await effects.applySignedRequest({request,composeTrustedEffect({personId:verified}){
    if(!ownerAllows(verified))return null;
    personId=verified;
    return npcStickers.prepare(verified,npcOperation,crypto.randomUUID(),new Date(now()).toISOString());
   }});
   if(result?.ok!==true||!personId)return send({error:'MESSAGE_REJECTED'},403);
   const message=await npcStickers.readOne(personId,npcOperation);
   return message?send({ok:true,clientOperationId:value.clientOperationId,message}):send({error:'MESSAGE_UNAVAILABLE'},503);
  }
  const canonical=parseOperation(value);if(!canonical)return send({error:'INVALID_MESSAGE'},400);
  const recipient=value.recipientActorId.slice(prefix.length),messageId=crypto.randomUUID(),conversationId=crypto.randomUUID(),created=new Date(now()).toISOString();
  let personId=null;
  const result=await effects.applySignedRequest({request,composeTrustedEffect({personId:verified}){
   if(!ownerAllows(verified)||!ownerAllows(recipient)||verified===recipient)return null;
   personId=verified;
   return db.prepare(`INSERT INTO ordinary_draft_private_messages(message_id,conversation_id,pair_lo,pair_hi,author_actor_id,author_display_name,recipient_actor_id,recipient_display_name,client_operation_id,canonical_operation,text,sticker_id,created_at_server)
     SELECT ?,COALESCE((SELECT conversation_id FROM ordinary_draft_private_messages WHERE pair_lo=MIN(a.actor_id,b.actor_id) AND pair_hi=MAX(a.actor_id,b.actor_id) LIMIT 1),?),
       MIN(a.actor_id,b.actor_id),MAX(a.actor_id,b.actor_id),a.actor_id,a.display_name,b.actor_id,b.display_name,?,?,?,?,?
     FROM ordinary_draft_profile_admission a JOIN ordinary_draft_profile_admission b ON b.person_id=?
     WHERE a.person_id=? AND (NOT EXISTS(SELECT 1 FROM ordinary_draft_dm_blocks z WHERE z.blocker_actor_id=b.actor_id AND z.blocked_actor_id=a.actor_id)
       OR EXISTS(SELECT 1 FROM ordinary_draft_private_messages prior WHERE prior.author_actor_id=a.actor_id AND prior.client_operation_id=? AND prior.canonical_operation=?))
     ON CONFLICT(author_actor_id,client_operation_id) DO UPDATE SET client_operation_id=excluded.client_operation_id
     WHERE canonical_operation=excluded.canonical_operation`).bind(messageId,conversationId,value.clientOperationId,canonical,value.content.stickerId?null:value.content.text,value.content.stickerId??null,created,recipient,verified,value.clientOperationId,canonical);
  }});
  if(result?.ok!==true||!personId)return send({error:'MESSAGE_REJECTED'},403);
  const row=await db.prepare(`SELECT m.* FROM ordinary_draft_private_messages m JOIN ordinary_draft_profile_admission a ON a.actor_id=m.author_actor_id
   WHERE a.person_id=? AND m.client_operation_id=? AND m.canonical_operation=?`).bind(personId,value.clientOperationId,canonical).first();
  return row?send({ok:true,clientOperationId:value.clientOperationId,message:wire(row)}):send({error:'MESSAGE_UNAVAILABLE'},503);
 }
 async function list(request,url){
  const match=/^\?(?:conversation=([0-9a-f-]{36})&)?after=(0|[1-9]\d{0,14})(?:&revisionAfter=(0|[1-9]\d{0,14}))?$/.exec(url.search);
  if(!match||match[1]&&!opaqueId(match[1])||match[3]!==undefined&&!revisionReads)return send({error:'INVALID_CURSOR'},400);
  const conversation=match[1]||null,after=Number(match[2]),revisionAfter=match[3]===undefined?null:Number(match[3]);
  const readSeam={...seam,expectedMethod:'GET',expectedPath:url.pathname+url.search};
  const session=createSessionEffectStore(readSeam);
  const verify=createK1RequestVerifier({...readSeam,resolveTrustedSession:session.resolveTrustedSession});
  const checked=await verify(request),personId=checked?.verifiedRequest?.actorId;
  if(checked?.ok!==true||!ownerAllows(personId))return send({error:'UNAUTHORIZED'},401);
  const membership=`FROM ${revisionReads?'ordinary_draft_message_current':'ordinary_draft_private_messages'} m JOIN ordinary_draft_profile_admission a ON a.person_id=? AND a.actor_id IN (m.author_actor_id,m.recipient_actor_id) ${revisionReads?"AND m.channel='private'":''}`;
  const admitted=await db.prepare('SELECT 1 AS present FROM ordinary_draft_profile_admission WHERE person_id=?').bind(personId).first();
  if(!admitted?.present)return send({error:'UNAUTHORIZED'},401);
  if(conversation&&!(await db.prepare(`SELECT 1 AS present ${membership} WHERE m.conversation_id=? LIMIT 1`).bind(personId,conversation).first())?.present)
   return send({error:'NOT_FOUND'},404);
  // The cursor is a position in this verified mailbox (or conversation),
  // not the global storage sequence. Gaps must not disclose other DM traffic.
  const rows=(await db.prepare(`SELECT * FROM (SELECT m.*,ROW_NUMBER() OVER (ORDER BY m.sequence) AS mailbox_pos
     ${membership} ${conversation?'WHERE m.conversation_id=?':''})
     WHERE mailbox_pos>? ORDER BY mailbox_pos LIMIT 51`)
    .bind(personId,...(conversation?[conversation]:[]),after).all()).results;
  const items=rows.slice(0,50),response={messages:items.map(wire),nextAfter:items.at(-1)?.mailbox_pos??after,hasMore:rows.length>50};
  if(revisionAfter!==null){
   const changes=(await db.prepare(`SELECT * FROM (SELECT m.*,ROW_NUMBER() OVER(ORDER BY r.rowid) AS revision_pos
    FROM ordinary_draft_message_revision r JOIN ordinary_draft_message_current m ON m.message_id=r.message_id
    JOIN ordinary_draft_profile_admission a ON a.person_id=? AND a.actor_id IN (m.author_actor_id,m.recipient_actor_id)
    WHERE m.channel='private' ${conversation?'AND m.conversation_id=?':''})
    WHERE revision_pos>? ORDER BY revision_pos LIMIT 51`).bind(personId,...(conversation?[conversation]:[]),revisionAfter).all()).results;
   const page=changes.slice(0,50);Object.assign(response,{changes:page.map(wire),nextRevisionAfter:page.at(-1)?.revision_pos??revisionAfter,hasMoreChanges:changes.length>50});
  }
  if(!conversation&&readNpcReplies){const replies=await readNpcReplies(personId);if(replies.length)response.npcReplies=replies;}
  if(!conversation&&readNpcContacts)response.npcContacts=await readNpcContacts(personId);
  if(!conversation&&npcStickers)response.npcStickers=await npcStickers.readOwn(personId);
  return send(response);
 }
 return async request=>{
  const url=new URL(request.url);
  if(url.origin!==expectedDestinationOrigin||url.pathname!==path||request.headers.has('authorization')||request.headers.has('cookie'))return send({error:'UNAUTHORIZED'},401);
  if(request.method==='POST'&&!url.search)return write(request);
  if(request.method==='GET')return list(request,url);
  return send({error:'NOT_FOUND'},404);
 };
}
