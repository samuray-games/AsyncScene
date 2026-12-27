// Isolated ordinary public chat. Existing reviewed PR462 text contract and
// existing native signed session owner are reused. No production route.
import {canonicalizePublicMessageOperation,createPublicMessage} from '../../../messaging-server/src/message-contract.mjs';
import {createK1RequestVerifier} from '../../production/k1-request-auth.mjs';
import {createSessionEffectStore} from '../../production/session-effect-store.mjs';
import {createOrdinaryPrivateNpcFollowupDraft} from './ordinary-private-npc-followup-draft.mjs';
import {createOrdinaryPrivateNpcReplyProducerDraft} from './ordinary-private-npc-reply-producer-draft.mjs';
import {isOrdinaryStickerId,parseStickerOperation} from './ordinary-sticker-message-draft.mjs';
import {createOwnOrdinaryTrophySummaryReader,parseTrophyOperation,validateTrophySummary} from './ordinary-trophy-summary.local.mjs';
const path='/v1/ordinary/public-messages';
const conversationId='public-main';
const send=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
async function readBody(request,max){
 const length=request.headers.get('content-length');
 if(length!==null&&Number(length)>max)throw Error('message body too large');
 const reader=request.clone().body?.getReader();
 if(!reader)throw Error('body missing');
 const decoder=new TextDecoder('utf-8',{fatal:true});let text='',size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){void reader.cancel();throw Error('message body too large');}text+=decoder.decode(value,{stream:true});}
 return JSON.parse(text+decoder.decode());
}
function wire(row){
 if(row.trophy_battle_id!=null){const summary=JSON.parse(row.trophy_summary_json);if(!validateTrophySummary(summary,row.trophy_battle_id))throw Error('ordinary saved trophy invalid');return {messageId:row.message_id,schemaVersion:1,conversationId,channel:'public',authorActorId:row.author_actor_id,authorDisplayName:row.author_display_name,kind:'trophy',content:summary,createdAtServer:row.created_at_server,revision:1,state:'active'};}
 if(isOrdinaryStickerId(row.sticker_id))return {messageId:row.message_id,schemaVersion:1,conversationId,channel:'public',authorActorId:row.author_actor_id,authorDisplayName:row.author_display_name,kind:'sticker',content:{stickerId:row.sticker_id},createdAtServer:row.created_at_server,revision:1,state:'active'};
 if(row.state==='deleted')return {messageId:row.message_id,schemaVersion:1,conversationId,channel:'public',authorActorId:row.author_actor_id,authorDisplayName:row.author_display_name,kind:'text',content:null,createdAtServer:row.created_at_server,revision:row.revision,state:'deleted'};
 const shaped=createPublicMessage({messageId:row.message_id,conversationId,authorActorId:row.author_actor_id,authorDisplayName:row.author_display_name,createdAtServer:row.created_at_server,revision:row.revision??1,content:{text:row.text}});
 if(!shaped.ok)throw Error('ordinary saved message invalid');
 return shaped.message;
}
export function createOrdinaryPublicChatDraft({db,expectedDestinationOrigin,approvedSettings,now=Date.now,resolveOrdinaryAdmission,revisionReads=false,typedTrophies=false,includeTypedPlayerNpc=false,npcPrivateReplies=false,npcPrivateReplyCapture=false}){
 if(typeof resolveOrdinaryAdmission!=='function')throw TypeError('existing ordinary owner required');
 const seam={db,expectedDestinationOrigin,approvedSettings,now,createK1Verifier:createK1RequestVerifier};
 const ownerAllows=id=>{const p=resolveOrdinaryAdmission(id);return p?.personId===id&&p.role==='citizen';};
 const effects=createSessionEffectStore({...seam,expectedMethod:'POST',expectedPath:path});
 const capturePrivateNpc=npcPrivateReplies===true||npcPrivateReplyCapture===true;
 const processPrivateNpcReply=npcPrivateReplies===true?createOrdinaryPrivateNpcReplyProducerDraft({db,resolveOrdinaryAdmission}):null;
 const processPriorNpcReply=processPrivateNpcReply?createOrdinaryPrivateNpcFollowupDraft({db,resolveOrdinaryAdmission,processConfirmedMessage:processPrivateNpcReply}):null;
 const readOwnTrophy=typedTrophies?createOwnOrdinaryTrophySummaryReader(db,{includeTypedPlayerNpc}):null;
 async function write(request,lifecycle){
  let value;
  try{value=await readBody(request,approvedSettings.maxBodyBytes);}catch{return send({error:'INVALID_MESSAGE'},400);}
  const parsed=canonicalizePublicMessageOperation(value),stickerCanonical=parseStickerOperation(value);
  const trophyCanonical=typedTrophies?parseTrophyOperation(value):null;
  const canonical=parsed.ok?parsed.canonical:stickerCanonical||trophyCanonical;
  if(!canonical)return send({error:'INVALID_MESSAGE'},400);
  let trophyPerson=null,trophySummary=null;
  if(trophyCanonical){
   // Existing signed request owner validates identity before using the own
   // history reader; the same verified person is required in the native write.
   const writeSeam={...seam,expectedMethod:'POST',expectedPath:path};
   const verify=createK1RequestVerifier({...writeSeam,resolveTrustedSession:effects.resolveTrustedSession});
   const checked=await verify(request);trophyPerson=checked?.verifiedRequest?.actorId;
   if(checked?.ok!==true||!ownerAllows(trophyPerson))return send({error:'MESSAGE_REJECTED'},403);
   const prior=await db.prepare(`SELECT m.trophy_summary_json FROM ordinary_draft_public_messages m JOIN ordinary_draft_profile_admission a ON a.actor_id=m.author_actor_id
     WHERE a.person_id=? AND m.client_operation_id=? AND m.canonical_operation=?`).bind(trophyPerson,value.clientOperationId,trophyCanonical).first();
   trophySummary=prior?JSON.parse(prior.trophy_summary_json):await readOwnTrophy(trophyPerson,value.content.trophyBattleId);
   if(!validateTrophySummary(trophySummary,value.content.trophyBattleId))return send({error:'MESSAGE_REJECTED'},403);
  }
  const timestamp=new Date(now()).toISOString(),id=crypto.randomUUID();
  let personId=null;
  const result=await effects.applySignedRequest({request,composeTrustedEffect({personId:verified}){
   if(!ownerAllows(verified)||trophyCanonical&&trophyPerson!==verified)return null;
   personId=verified;
   return db.prepare(`INSERT INTO ordinary_draft_public_messages(message_id,author_actor_id,author_display_name,client_operation_id,canonical_operation,text,sticker_id,trophy_battle_id,trophy_summary_json,created_at_server${capturePrivateNpc?",npc_reply_capture":""})
     SELECT ?,a.actor_id,a.display_name,?,?,?,?,?,?,?${capturePrivateNpc?",?":""} FROM ordinary_draft_profile_admission a WHERE a.person_id=?
     ON CONFLICT(author_actor_id,client_operation_id) DO UPDATE SET client_operation_id=excluded.client_operation_id
     WHERE canonical_operation=excluded.canonical_operation`).bind(id,value.clientOperationId,canonical,stickerCanonical||trophyCanonical?null:value.content.text,stickerCanonical?value.content.stickerId:null,trophyCanonical?value.content.trophyBattleId:null,trophyCanonical?JSON.stringify(trophySummary):null,timestamp,...(capturePrivateNpc?[stickerCanonical||trophyCanonical?0:1]:[]),verified);
  }});
  if(result?.ok!==true||!personId)return send({error:'MESSAGE_REJECTED'},403);
  const saved=await db.prepare(`SELECT m.* FROM ordinary_draft_public_messages m JOIN ordinary_draft_profile_admission a ON a.actor_id=m.author_actor_id
    WHERE a.person_id=? AND m.client_operation_id=? AND m.canonical_operation=?`).bind(personId,value.clientOperationId,canonical).first();
  if(!saved)return send({error:'MESSAGE_UNAVAILABLE'},503);
  const ack={ok:true,clientOperationId:value.clientOperationId,message:wire(saved)};
  // The ordinary text is already committed. Draft-only reply processing must
  // neither alter the public acknowledgement nor roll back the accepted text.
  // On a transient failure the durable pending row remains for the same retry.
  if(processPrivateNpcReply&&saved.text!=null&&saved.sticker_id==null&&saved.trophy_battle_id==null){
   try{await processPrivateNpcReply(saved.message_id);}catch{/* pending stays for retry */}
   // Register only a deferred closure, never await older work in the public
   // response path. The trusted disposable reply adapter runs it after ACK.
   // The same operation retry may recover its own result but never queues
   // another older source. Absent the explicit seam, no background work.
   if(id===saved.message_id&&typeof lifecycle?.afterAck==='function'){
    try{lifecycle.afterAck(()=>processPriorNpcReply(personId,saved.message_id));}catch{/* durable pending remains */}
   }
  }
  return send(ack);
 }
 async function list(request,url){
  const cursor=/^\?after=(0|[1-9]\d{0,14})(?:&revisionAfter=(0|[1-9]\d{0,14}))?$/.exec(url.search);
  if(!cursor||cursor[2]!==undefined&&!revisionReads)return send({error:'INVALID_CURSOR'},400);
  const after=Number(cursor[1]),revisionAfter=cursor[2]===undefined?null:Number(cursor[2]);
  if(!Number.isSafeInteger(after)||after<0||revisionAfter!==null&&(!Number.isSafeInteger(revisionAfter)||revisionAfter<0))return send({error:'INVALID_CURSOR'},400);
  const readSeam={...seam,expectedMethod:'GET',expectedPath:url.pathname+url.search};
  const session=createSessionEffectStore(readSeam);
  const verify=createK1RequestVerifier({...readSeam,resolveTrustedSession:session.resolveTrustedSession});
  const checked=await verify(request);
  const personId=checked?.verifiedRequest?.actorId;
  if(checked?.ok!==true||!ownerAllows(personId))return send({error:'UNAUTHORIZED'},401);
  // Admission is checked in the same actual read query; no legacy messages.
  const admitted=await db.prepare('SELECT 1 AS present FROM ordinary_draft_profile_admission WHERE person_id=?').bind(personId).first();
  if(!admitted?.present)return send({error:'UNAUTHORIZED'},401);
  const rows=(await db.prepare(`SELECT m.* FROM ${revisionReads?'ordinary_draft_message_current':'ordinary_draft_public_messages'} m WHERE m.sequence>? ${revisionReads?"AND m.channel='public'":''} AND EXISTS (SELECT 1 FROM ordinary_draft_profile_admission a WHERE a.person_id=?) ORDER BY m.sequence LIMIT 51`).bind(after,personId).all()).results;
  const items=rows.slice(0,50),response={messages:items.map(wire),nextAfter:items.at(-1)?.sequence??after,hasMore:rows.length>50};
  if(revisionAfter!==null){
   const changes=(await db.prepare(`SELECT * FROM (SELECT m.*,ROW_NUMBER() OVER(ORDER BY r.rowid) AS revision_pos
    FROM ordinary_draft_message_revision r JOIN ordinary_draft_message_current m ON m.message_id=r.message_id
    WHERE m.channel='public' AND EXISTS(SELECT 1 FROM ordinary_draft_profile_admission a WHERE a.person_id=?))
    WHERE revision_pos>? ORDER BY revision_pos LIMIT 51`).bind(personId,revisionAfter).all()).results;
   const page=changes.slice(0,50);Object.assign(response,{changes:page.map(wire),nextRevisionAfter:page.at(-1)?.revision_pos??revisionAfter,hasMoreChanges:changes.length>50});
  }
  return send(response);
 }
 return async function handle(request,lifecycle){
  const url=new URL(request.url);
  if(url.origin!==expectedDestinationOrigin||url.pathname!==path||request.headers.has('authorization')||request.headers.has('cookie'))return send({error:'UNAUTHORIZED'},401);
  if(request.method==='POST'&&!url.search)return write(request,lifecycle);
  if(request.method==='GET')return list(request,url);
  return send({error:'NOT_FOUND'},404);
 };
}
