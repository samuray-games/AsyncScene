// Isolated, opt-in ordinary active-session initiative. A signed tick only
// invites the server's ordinary NPC decision; it never commits a player move.
// No production route registration, presence service or background scheduler.
import {createSessionEffectStore} from '../../production/session-effect-store.mjs';
import {createK1RequestVerifier} from '../../production/k1-request-auth.mjs';
import {ordinaryEqualTerritoryNpc} from './ordinary-equal-territory-draft.mjs';
import {createOrdinarySignedStartupDraft} from './ordinary-signed-startup-draft.mjs';
import {npcNames} from './ordinary-npc-event-fact-draft.mjs';
import {planOrdinaryIncomingNpc,ordinaryIncomingNpcCadence} from './ordinary-incoming-npc-plan.mjs';
const path='/v1/ordinary/npc-initiative';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export function createOrdinaryIncomingNpcDraft({db,expectedDestinationOrigin,approvedSettings,now=Date.now,
 resolveOrdinaryAdmission,isOrdinaryPairAvailable,checkPair,ordinaryNpcRoster,buildGenesis,ensureCatalog,prepareNpcTurn,random=Math.random}){
 if(!Array.isArray(ordinaryNpcRoster)||[resolveOrdinaryAdmission,isOrdinaryPairAvailable,checkPair,buildGenesis,ensureCatalog,prepareNpcTurn].some(f=>typeof f!=='function'))throw TypeError('Existing ordinary fixture owner required');
 const seam={db,expectedDestinationOrigin,approvedSettings,expectedMethod:'POST',expectedPath:path,now};
 const effects=createSessionEffectStore({...seam,createK1Verifier:createK1RequestVerifier});
 const verify=createK1RequestVerifier({...seam,resolveTrustedSession:effects.resolveTrustedSession});
 const allowed=a=>{const x=resolveOrdinaryAdmission(a);return x?.personId===a&&x.role==='citizen';};
 const ordinary=new Set(ordinaryNpcRoster.filter(x=>x?.npc===true&&x.role==='crowd'&&Object.hasOwn(npcNames,x.id)).map(x=>x.id));
 const directory=createOrdinarySignedStartupDraft({db,now,resolveOrdinaryAdmission,isOrdinaryPairAvailable,checkPair,ordinaryNpcRoster,allowAdjacentNpcOutgoing:false}).read;
 const profile=a=>db.prepare(`SELECT a.person_id,a.territory_id,a.last_npc_initiative_check_at_ms,p.role,p.points,p.influence
  FROM ordinary_draft_profile_admission a JOIN ordinary_draft_progress p ON p.actor_id=a.actor_id WHERE a.person_id=?`).bind(a).first();
 const receipt=(a,op)=>db.prepare("SELECT battle_id,kind FROM ordinary_draft_npc_initiative_receipt WHERE actor_id=? AND operation_id=?").bind(a,op).first();
 async function readCommand(request){
  if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return null;
  const reader=request.clone().body?.getReader();if(!reader)return null;
  try{let n=0,t='';const d=new TextDecoder('utf-8',{fatal:true});
   for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>approvedSettings.maxBodyBytes){void reader.cancel().catch(()=>{});return null;}t+=d.decode(value,{stream:true});}
   const x=JSON.parse(t+d.decode());
   return x&&!Array.isArray(x)&&Object.keys(x).length===1&&typeof x.clientOperationId==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(x.clientOperationId)?x.clientOperationId:null;
  }catch{return null;}finally{reader.releaseLock();}
 }
 return async function incoming(request){
  const url=new URL(request.url);
  if(request.method!=='POST'||url.pathname!==path||url.search)return reply({error:'NOT_FOUND'},404);
  if(request.headers.has('authorization')||request.headers.has('cookie'))return reply({error:'UNAUTHORIZED'},401);
  const id=await readCommand(request);if(!id)return reply({error:'INVALID_COMMAND'},400);
  const verified=await verify(request);if(verified?.ok!==true)return reply({error:'UNAUTHORIZED'},401);
  const proof=verified.verifiedRequest,a=proof.actorId,op='npc-incoming/'+id;if(!allowed(a))return reply({error:'NOT_FOUND'},404);
  const citizen=await profile(a);if(!citizen||citizen.role!=='citizen')return reply({error:'NOT_FOUND'},404);
  const prior=await receipt(a,op);
  const at=now(),last=citizen.last_npc_initiative_check_at_ms;
  let chosen=null,genesis=null,canCheck=last==null||at-last>=ordinaryIncomingNpcCadence.minMs;
  if(!prior&&canCheck){
   const listing=await directory({scope:'challengeable',identity:proof});
   const eligible=new Set((listing?.players||[]).map(x=>x.actorId));
   const rows=(await db.prepare("SELECT actor_id,role,points,influence FROM ordinary_draft_progress WHERE role='crowd' ORDER BY actor_id").all()).results||[];
   const previous=(await db.prepare("SELECT npc_opponent_id,MAX(created_at_ms) last_at FROM ordinary_draft_chat_battle_creates WHERE actor_id=? AND npc_opponent_id IS NOT NULL GROUP BY npc_opponent_id").bind(a).all()).results||[];
   const timestamps=new Map(previous.map(x=>[x.npc_opponent_id,x.last_at]));
   const roster=rows.filter(x=>ordinary.has(x.actor_id));
   const low=citizen.points===0||(roster.length>0&&roster.reduce((n,x)=>n+x.points,0)/roster.length<=1)||
    roster.filter(x=>x.points>=1).length+(citizen.points>=1?1:0)<=1;
   const candidates=roster.map(x=>({...x,id:x.actor_id,npc:true,busy:!eligible.has(x.actor_id),jailed:false,lastAgainstCitizenAt:timestamps.get(x.actor_id)??null}));
   chosen=planOrdinaryIncomingNpc({activeSession:true,decisionActive:false,citizen,npcs:candidates,lastGlobalAt:last,now:at,lowEconomy:low,
    eligibleEqualPair:(c,n)=>{const p=ordinaryEqualTerritoryNpc(c,n,checkPair,false);return p&&checkPair(c.territory_id,p.color,p.color,'npc',false,false)?.ok===true?p:null;},random});
   if(chosen){
    genesis=buildGenesis({createdAt:at,participants:{A:{id:a,role:'citizen',ordinaryColor:chosen.color},B:{id:chosen.initiatorNpcId,role:'crowd'}}});
    if(!genesis)return reply({error:'COMMIT_REJECTED'},503);
   }
  }
  const applied=await effects.applySignedRequest({request,composeTrustedEffect({verifiedRequest:p}){
   if(!allowed(a)||!Object.keys(proof).every(k=>p[k]===proof[k]))return null;
   if(prior)return db.prepare("UPDATE ordinary_draft_npc_initiative_receipt SET operation_id=operation_id WHERE actor_id=? AND operation_id=?").bind(a,op);
   return db.prepare(`INSERT INTO ordinary_draft_npc_initiative_receipt(actor_id,operation_id,checked_at_ms,kind,battle_id,npc_id,npc_color,genesis_json)
     VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(actor_id,operation_id) DO UPDATE SET operation_id=excluded.operation_id`)
    .bind(a,op,at,genesis?'created':'skipped',genesis?.battleId??null,chosen?.initiatorNpcId??null,chosen?.color??null,genesis?JSON.stringify(genesis):null);
  }});
  if(applied?.ok!==true)return reply({error:'COMMIT_REJECTED'},409);
  const saved=await receipt(a,op);if(!saved)return reply({error:'COMMIT_REJECTED'},503);
  if(saved.kind==='skipped')return reply({kind:'skipped'});
  if(saved.kind!=='created'||!await ensureCatalog(saved.battle_id)||!await prepareNpcTurn(saved.battle_id))return reply({error:'COMMIT_REJECTED'},503);
  const replayed=!!prior||!genesis||saved.battle_id!==genesis.battleId;
  return reply({kind:'created',battleId:saved.battle_id,replayed},replayed?200:201);
 };
}
