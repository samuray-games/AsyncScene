// Isolated ordinary text revision owner; existing signed session, original
// audience and source IDs. No battle/vote/event endpoint or production route.
import {validateClientOperationId,validatePublicTextMessage} from '../../../messaging-server/src/message-contract.mjs';
import {createK1RequestVerifier} from '../../production/k1-request-auth.mjs';
import {createSessionEffectStore} from '../../production/session-effect-store.mjs';
const pattern=/^\/v1\/ordinary\/messages\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(\/history)?$/;
const send=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
async function readBody(request,max){
 const length=request.headers.get('content-length');if(length!==null&&Number(length)>max)throw Error('body too large');
 const reader=request.clone().body?.getReader();if(!reader)throw Error('missing body');
 const decoder=new TextDecoder('utf-8',{fatal:true});let text='',size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){void reader.cancel();throw Error('body too large');}text+=decoder.decode(value,{stream:true});}
 return JSON.parse(text+decoder.decode());
}
export function createOrdinaryMessageRevisionDraft({db,expectedDestinationOrigin,approvedSettings,now=Date.now,resolveOrdinaryAdmission}){
 if(typeof resolveOrdinaryAdmission!=='function')throw TypeError('existing ordinary owner required');
 const ownerAllows=id=>{const p=resolveOrdinaryAdmission(id);return p?.personId===id&&p.role==='citizen';};
 const seam={db,expectedDestinationOrigin,approvedSettings,now,createK1Verifier:createK1RequestVerifier};
 const current=(personId,messageId,authorOnly=false)=>db.prepare(`SELECT m.* FROM ordinary_draft_message_current m
  JOIN ordinary_draft_profile_admission a ON a.person_id=?
  WHERE m.message_id=? AND m.sticker_id IS NULL AND m.trophy_battle_id IS NULL AND ${authorOnly?'m.author_actor_id=a.actor_id':"(m.channel='public' OR a.actor_id IN (m.author_actor_id,m.recipient_actor_id))"}`).bind(personId,messageId).first();
 async function history(personId,messageId){
  const access=" JOIN ordinary_draft_profile_admission a ON a.person_id=? WHERE m.message_id=? AND m.sticker_id IS NULL AND m.trophy_battle_id IS NULL AND (m.channel='public' OR a.actor_id IN (m.author_actor_id,m.recipient_actor_id))";
  const [status,initial,edits]=await db.batch([
   db.prepare("SELECT m.revision,m.state FROM ordinary_draft_message_current m"+access).bind(personId,messageId),
   db.prepare("SELECT s.text,s.created_at_server FROM ordinary_draft_message_current m JOIN ordinary_draft_message_source s ON s.message_id=m.message_id"+access+" AND m.state='active'").bind(personId,messageId),
   db.prepare("SELECT r.revision,r.text,r.created_at_server FROM ordinary_draft_message_current m JOIN ordinary_draft_message_revision r ON r.message_id=m.message_id"+access+" AND m.state='active' AND r.action='edit' ORDER BY r.revision").bind(personId,messageId)
  ]);
  const m=status.results[0];if(!m)return send({error:'NOT_FOUND'},404);
  if(m.state==='deleted')return send({messageId,revision:m.revision,state:'deleted',versions:[]});
  const source=initial.results[0];if(!source)return send({error:'MESSAGE_UNAVAILABLE'},503);
  return send({messageId,revision:m.revision,state:'active',versions:[{revision:1,text:source.text,createdAtServer:source.created_at_server},...edits.results.map(r=>({revision:r.revision,text:r.text,createdAtServer:r.created_at_server}))]});
 }
 return async function handle(request){
  const url=new URL(request.url),match=pattern.exec(url.pathname);
  if(url.origin!==expectedDestinationOrigin||!match||url.search||request.headers.has('authorization')||request.headers.has('cookie'))return send({error:'UNAUTHORIZED'},401);
  const messageId=match[1],isHistory=!!match[2];
  if(isHistory?request.method!=='GET':!['PATCH','DELETE'].includes(request.method))return send({error:'NOT_FOUND'},404);
  const readSeam={...seam,expectedMethod:request.method,expectedPath:url.pathname};
  const effects=createSessionEffectStore(readSeam);
  const verify=createK1RequestVerifier({...readSeam,resolveTrustedSession:effects.resolveTrustedSession});
  const checked=await verify(request),personId=checked?.verifiedRequest?.actorId;
  if(checked?.ok!==true||!ownerAllows(personId))return send({error:'UNAUTHORIZED'},401);
  if(isHistory)return history(personId,messageId);
  let v;
  try{v=await readBody(request,approvedSettings.maxBodyBytes);}catch{return send({error:'INVALID_MESSAGE'},400);}
  const edit=request.method==='PATCH',action=edit?'edit':'delete';
  if(!v||Array.isArray(v)||typeof v!=='object'||Object.keys(v).sort().join(',')!==(edit?'clientOperationId,content,expectedRevision':'clientOperationId,expectedRevision')||
    !validateClientOperationId(v.clientOperationId).ok||!Number.isSafeInteger(v.expectedRevision)||v.expectedRevision<1||v.expectedRevision>=Number.MAX_SAFE_INTEGER||
    edit&&!validatePublicTextMessage(v.content).ok)return send({error:'INVALID_MESSAGE'},400);
  const original=await current(personId,messageId,true);if(!original)return send({error:'NOT_FOUND'},404);
  const canonical=JSON.stringify({messageId,action,expectedRevision:v.expectedRevision,...(edit?{content:{text:v.content.text}}:{})});
  const prior=await db.prepare('SELECT canonical_operation FROM ordinary_draft_message_revision WHERE author_actor_id=? AND client_operation_id=?').bind(original.author_actor_id,v.clientOperationId).first();
  if(prior?prior.canonical_operation!==canonical:original.state!=='active'||original.revision!==v.expectedRevision)return send({error:'REVISION_CONFLICT'},409);
  const created=new Date(now()).toISOString();
  const effect=await effects.applySignedRequest({request,composeTrustedEffect({personId:verified}){
   if(verified!==personId||!ownerAllows(verified))return null;
   return db.prepare(`INSERT INTO ordinary_draft_message_revision(message_id,revision,author_actor_id,client_operation_id,canonical_operation,action,text,created_at_server)
    SELECT m.message_id,?,m.author_actor_id,?,?,?,?,?
    FROM ordinary_draft_message_current m JOIN ordinary_draft_profile_admission a ON a.person_id=? AND a.actor_id=m.author_actor_id
    WHERE m.message_id=? AND m.sticker_id IS NULL AND m.trophy_battle_id IS NULL AND ((m.revision=? AND m.state='active') OR EXISTS(
      SELECT 1 FROM ordinary_draft_message_revision prior WHERE prior.author_actor_id=m.author_actor_id AND prior.client_operation_id=? AND prior.canonical_operation=?))
    ON CONFLICT(author_actor_id,client_operation_id) DO UPDATE SET client_operation_id=excluded.client_operation_id
    WHERE canonical_operation=excluded.canonical_operation`).bind(v.expectedRevision+1,v.clientOperationId,canonical,action,edit?v.content.text:null,created,verified,messageId,v.expectedRevision,v.clientOperationId,canonical);
  }});
  if(effect?.ok!==true){
   const verified=await verify(request);
   if(verified?.ok!==true||verified.verifiedRequest?.actorId!==personId||!ownerAllows(personId))return send({error:'UNAUTHORIZED'},401);
   return send({error:'REVISION_CONFLICT'},409);
  }
  const saved=await db.prepare('SELECT message_id,revision,action FROM ordinary_draft_message_revision WHERE author_actor_id=? AND client_operation_id=? AND canonical_operation=?').bind(original.author_actor_id,v.clientOperationId,canonical).first();
  return saved?send({ok:true,clientOperationId:v.clientOperationId,messageId:saved.message_id,revision:saved.revision,state:saved.action==='delete'?'deleted':'active'}):send({error:'MESSAGE_UNAVAILABLE'},503);
 };
}
