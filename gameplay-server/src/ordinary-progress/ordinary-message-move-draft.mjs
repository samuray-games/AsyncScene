// Isolated 04.3 move: one original public ID becomes a tombstone; a new
// canonical DM ID is returned only to the authenticated author. The existing
// audience and signed session checks are not bypassed.
import {validateClientOperationId} from '../../../messaging-server/src/message-contract.mjs';
import {createK1RequestVerifier} from '../../production/k1-request-auth.mjs';
import {createSessionEffectStore} from '../../production/session-effect-store.mjs';
const prefix='ordinary-network-',pattern=/^\/v1\/ordinary\/messages\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/move-to-dm$/;
const send=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
async function readBody(request,max){
 const length=request.headers.get('content-length');if(length!==null&&Number(length)>max)throw Error('body too large');
 const reader=request.clone().body?.getReader();if(!reader)throw Error('body missing');
 const decoder=new TextDecoder('utf-8',{fatal:true});let text='',size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){void reader.cancel();throw Error('body too large');}text+=decoder.decode(value,{stream:true});}
 return JSON.parse(text+decoder.decode());
}
export function createOrdinaryMessageMoveDraft({db,expectedDestinationOrigin,approvedSettings,now=Date.now,resolveOrdinaryAdmission}){
 if(typeof resolveOrdinaryAdmission!=='function')throw TypeError('existing ordinary owner required');
 const ownerAllows=id=>{const p=resolveOrdinaryAdmission(id);return p?.personId===id&&p.role==='citizen';};
 const seam={db,expectedDestinationOrigin,approvedSettings,now,createK1Verifier:createK1RequestVerifier};
 return async request=>{
  const url=new URL(request.url),match=pattern.exec(url.pathname);
  if(url.origin!==expectedDestinationOrigin||request.method!=='POST'||!match||url.search||request.headers.has('authorization')||request.headers.has('cookie'))return send({error:'UNAUTHORIZED'},401);
  const messageId=match[1],readSeam={...seam,expectedMethod:'POST',expectedPath:url.pathname},effects=createSessionEffectStore(readSeam);
  const verify=createK1RequestVerifier({...readSeam,resolveTrustedSession:effects.resolveTrustedSession});
  const checked=await verify(request),personId=checked?.verifiedRequest?.actorId;
  if(checked?.ok!==true||!ownerAllows(personId))return send({error:'UNAUTHORIZED'},401);
  let v;
  try{v=await readBody(request,approvedSettings.maxBodyBytes);}catch{return send({error:'INVALID_MESSAGE'},400);}
  if(!v||Array.isArray(v)||typeof v!=='object'||Object.keys(v).sort().join(',')!=='clientOperationId,expectedRevision,recipientActorId'||
     !validateClientOperationId(v.clientOperationId).ok||!Number.isSafeInteger(v.expectedRevision)||v.expectedRevision<1||v.expectedRevision>=Number.MAX_SAFE_INTEGER||
     typeof v.recipientActorId!=='string'||!v.recipientActorId.startsWith(prefix)||!/^[A-Za-z0-9_-]{1,47}$/.test(v.recipientActorId.slice(prefix.length)))return send({error:'INVALID_MESSAGE'},400);
  const recipient=v.recipientActorId.slice(prefix.length);
  if(recipient===personId||!ownerAllows(recipient))return send({error:'MOVE_REJECTED'},403);
  const original=await db.prepare("SELECT m.* FROM ordinary_draft_message_current m JOIN ordinary_draft_profile_admission a ON a.person_id=? AND a.actor_id=m.author_actor_id WHERE m.message_id=? AND m.channel='public' AND m.sticker_id IS NULL AND m.trophy_battle_id IS NULL").bind(personId,messageId).first();
  if(!original)return send({error:'NOT_FOUND'},404);
  const canonical=JSON.stringify({type:'message.move-to-dm',messageId,expectedRevision:v.expectedRevision,recipientActorId:v.recipientActorId});
  const prior=await db.prepare('SELECT canonical_operation FROM ordinary_draft_message_move WHERE author_actor_id=? AND client_operation_id=?').bind(original.author_actor_id,v.clientOperationId).first();
  if(prior?prior.canonical_operation!==canonical:original.state!=='active'||original.revision!==v.expectedRevision)return send({error:'REVISION_CONFLICT'},409);
  const created=new Date(now()).toISOString(),newId=crypto.randomUUID(),conv=crypto.randomUUID(),privateKey='move_private_'+crypto.randomUUID(),revisionKey='move_revision_'+crypto.randomUUID();
  const result=await effects.applySignedRequest({request,composeTrustedEffect({personId:verified}){
   if(verified!==personId||!ownerAllows(verified)||!ownerAllows(recipient))return null;
   return db.prepare(`INSERT INTO ordinary_draft_message_move(original_message_id,author_actor_id,recipient_actor_id,client_operation_id,canonical_operation,expected_revision,private_message_id,candidate_conversation_id,private_operation_id,revision_operation_id,created_at_server)
     SELECT m.message_id,a.actor_id,b.actor_id,?,?,?,?,?,?,?,?
     FROM ordinary_draft_message_current m JOIN ordinary_draft_profile_admission a ON a.person_id=? AND a.actor_id=m.author_actor_id
     JOIN ordinary_draft_profile_admission b ON b.person_id=?
     WHERE m.message_id=? AND m.channel='public' AND m.sticker_id IS NULL AND m.trophy_battle_id IS NULL AND ((m.state='active' AND m.revision=? AND NOT EXISTS(
       SELECT 1 FROM ordinary_draft_dm_blocks z WHERE z.blocker_actor_id=b.actor_id AND z.blocked_actor_id=a.actor_id))
       OR EXISTS(SELECT 1 FROM ordinary_draft_message_move prior WHERE prior.author_actor_id=a.actor_id AND prior.client_operation_id=? AND prior.canonical_operation=?))
     ON CONFLICT(author_actor_id,client_operation_id) DO UPDATE SET client_operation_id=excluded.client_operation_id
     WHERE canonical_operation=excluded.canonical_operation`).bind(v.clientOperationId,canonical,v.expectedRevision,newId,conv,privateKey,revisionKey,created,verified,recipient,messageId,v.expectedRevision,v.clientOperationId,canonical);
  }});
  if(result?.ok!==true)return send({error:'MOVE_REJECTED'},403);
  const row=await db.prepare('SELECT original_message_id,expected_revision,private_message_id FROM ordinary_draft_message_move WHERE author_actor_id=? AND client_operation_id=? AND canonical_operation=?').bind(original.author_actor_id,v.clientOperationId,canonical).first();
  return row?send({ok:true,clientOperationId:v.clientOperationId,messageId:row.original_message_id,revision:row.expected_revision+1,state:'deleted',privateMessageId:row.private_message_id}):send({error:'MESSAGE_UNAVAILABLE'},503);
 };
}
