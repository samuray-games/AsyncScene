// Explicitly composed, isolated draft. The production worker, signed session
// issuer, access rules and rankless first-battle owner are unchanged.
// An existing ordinary application owner must supply authorization and name;
// possession of a pilot login alone is not an ordinary admission grant.
import {createSessionEffectStore} from '../../production/session-effect-store.mjs';
import {createK1RequestVerifier} from '../../production/k1-request-auth.mjs';
import {createSignedChatStart} from '../../production/signed-chat-start.mjs';
import {createOrdinaryNetworkProfileView,ordinaryNetworkActorId} from './ordinary-network-entry.mjs';

export function createOrdinaryProfileAdmissionDraft({
 db,expectedDestinationOrigin,approvedSettings,now=Date.now,
 resolveOrdinaryAdmission,readOrdinaryStartup=null
}){
 if(typeof resolveOrdinaryAdmission!=='function')throw TypeError('Existing ordinary admission owner required');
 const allowed=personId=>{const row=resolveOrdinaryAdmission(personId);return row?.personId===personId&&row.role==='citizen'?row:null;};
 const send=(body,status)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
 const base={db,expectedDestinationOrigin,approvedSettings,now};
 const readProfile=async personId=>{
  if(!allowed(personId))return null;
  const row=await db.prepare('SELECT actor_id,display_name,territory_id FROM ordinary_draft_profile_admission WHERE person_id=?').bind(personId).first();
  if(!row || row.actor_id!==ordinaryNetworkActorId({personId}))return null;
  const service=createOrdinaryNetworkProfileView(db,{personId,displayName:row.display_name,allowedColors:['y']});
  const profile=await service.readOwnOrdinaryProfile();
  if(profile.ordinaryProgress.kind!=='available')return null;
  // Existing signed gameplay wire keeps the verified native participant ID.
  // Only canonical economy storage uses the separate ordinary actor ID.
  return {...profile,actorId:personId,ordinaryTerritoryId:row.territory_id};
 };
 const readOwn=createSignedChatStart({...base,async readOwnChatStartup({scope,identity}){
  return scope==='me'?readProfile(identity.actorId):typeof readOrdinaryStartup==='function'?readOrdinaryStartup({scope,identity}):null;
 }});
 const effects=createSessionEffectStore({...base,expectedMethod:'POST',
  expectedPath:'/v1/ordinary-profile',createK1Verifier:createK1RequestVerifier});
 async function enter(request){
  const url=new URL(request.url);
  if(request.method!=='POST'||url.pathname!=='/v1/ordinary-profile'||url.search)return send({error:'NOT_FOUND'},404);
  if(request.headers.has('authorization')||request.headers.has('cookie'))return send({error:'UNAUTHORIZED'},401);
  const len=request.headers.get('content-length');
  if(len!==null&&Number(len)>approvedSettings.maxBodyBytes)return send({error:'INVALID_COMMAND'},400);
  let command;
  try{
   const reader=request.clone().body?.getReader();
   if(!reader)return send({error:'INVALID_COMMAND'},400);
   const decoder=new TextDecoder('utf-8',{fatal:true});
   let length=0,text='';
   for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    length+=value.byteLength;
    if(length>approvedSettings.maxBodyBytes){void reader.cancel();return send({error:'INVALID_COMMAND'},400);}
    text+=decoder.decode(value,{stream:true});
   }
   command=JSON.parse(text+decoder.decode());
  }catch{return send({error:'INVALID_COMMAND'},400);}
  const enterOnly=command&&command.action==='enter'&&Object.keys(command).length===1;
  const move=command&&command.action==='move-territory'&&Object.keys(command).length===2&&
    ['pond','yard','district','center'].includes(command.territoryId);
  if(!command||Array.isArray(command)||(!enterOnly&&!move))
   return send({error:'INVALID_COMMAND'},400);
  let selectedPerson=null;
  const result=await effects.applySignedRequest({request,composeTrustedEffect({personId}){
   // The callback is invoked only after verification by the unchanged native
   // signed-effect boundary; user payload cannot choose actor, name or role.
   const ordinary=allowed(personId);
   if(ordinary?.personId!==personId||ordinary.role!=='citizen'||
      typeof ordinary.displayName!=='string'||ordinary.displayName!==ordinary.displayName.trim()||
      !ordinary.displayName||Array.from(ordinary.displayName).length>48||
      /[\p{Cc}\p{Cf}]/u.test(ordinary.displayName))return null;
   const actorId=ordinaryNetworkActorId({personId});
   selectedPerson=personId;
   if(move)return db.prepare(`UPDATE ordinary_draft_profile_admission SET territory_id=?
      WHERE person_id=? AND actor_id=? AND NOT EXISTS (
        SELECT 1 FROM ordinary_draft_battle_scope sc
        JOIN gameplay_battles g ON g.battle_id=sc.battle_id
        JOIN gameplay_battle_persons p ON p.battle_id=sc.battle_id
        WHERE p.person_id=? AND g.phase NOT IN ('final','expired')
        AND NOT EXISTS(SELECT 1 FROM gameplay_closed_draw_recognition r WHERE r.battle_id=g.battle_id)
      )`).bind(command.territoryId,personId,actorId,personId);
   return db.prepare(`INSERT INTO ordinary_draft_profile_admission(person_id,actor_id,display_name)
     VALUES(?,?,?) ON CONFLICT(person_id) DO UPDATE SET person_id=excluded.person_id`)
    .bind(personId,actorId,ordinary.displayName);
  }});
  if(result?.ok!==true||!selectedPerson)return send({error:'PROFILE_ADMISSION_REJECTED'},403);
  const profile=await readProfile(selectedPerson);
  return profile?send(profile,200):send({error:'PLAYER_PROFILE_UNAVAILABLE'},503);
 }
 return Object.freeze({readOwn,enter});
}
