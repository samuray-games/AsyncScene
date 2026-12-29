// Local preparation for a separately authorized fictional staging Worker.
// Not referenced by the production entrypoint. No real accounts, keys, schema
// mutation, default deployment, access policy or production binding here.
import {createOrdinaryStagingCompositionDraft} from '../src/ordinary-progress/ordinary-staging-composition-draft.mjs';
import {runNpcRehearsalSlot} from './ordinary-fictional-npc-rehearsal-draft.mjs';
import {ordinaryCharacterJudgeIds} from '../src/ordinary-progress/ordinary-npc-style-judges.local.mjs';
import fixture from '../test/ordinary-progress-plan-fictional.json' with {type:'json'};
const IDs=Object.freeze(['a2000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000003']);
const people=Object.freeze(IDs.map((personId,i)=>Object.freeze({personId,role:'citizen',displayName:['Fictional Alpha','Fictional Bravo','Fictional Viewer'][i]})));
const namedJudgeRoster=Object.freeze(ordinaryCharacterJudgeIds.map(id=>Object.freeze({id,role:'crowd',npc:true})));
const fullOrdinaryRoster=Object.freeze([...ordinaryCharacterJudgeIds,'npc_yuna','npc_queen'].map(id=>Object.freeze({id,role:'crowd',npc:true})));
const lifecycle=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const reject=()=>new Response(null,{status:503,headers:{'Cache-Control':'no-store'}});
// The existing ordinary challenge adapter itself requires both citizens in
// pond, both yellow. This fixture can never expand that admitted scenario.
const checkBeginnerPair=(zone,a,b,initiator)=>({ok:zone==='pond'&&a==='y'&&b==='y'&&initiator==='player'});
// Equal ordinary NPC initiative is already accepted for this fictional cycle.
const checkEqualCyclePair=(zone,a,b,initiator)=>({ok:zone==='pond'&&a==='y'&&b==='y'&&['player','npc'].includes(initiator)});
const allowedPair=(a,b)=>a===IDs[0]&&b===IDs[1];
// Version 1 stays exactly the personal fictional fixture. Version 2 requires
// its fresh ballot schema and only the fixed fictional profiles/ordinary roster.
async function validateV2(db,report=()=>{}){
 const scope=(await db.prepare("PRAGMA table_info('ordinary_draft_battle_scope')").all()).results;
 if(!['npc_event_a_influence','npc_event_b_influence'].every(name=>scope.some(c=>c.name===name))){report('guard_schema');return false;}
 const ballots=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ordinary_draft_npc_event_ballot'").first();
 if(!ballots){report('guard_schema');return false;}
 return validateFixedFixture(db,report);
}

// Closed fictional readiness reads only. A native batch is one consistent read
// snapshot; if any statement cannot execute (including a missing table), use
// original ordered per-statement reads so early negative decisions/diagnostics
// are neither hidden nor replaced by the later statement's exception.
async function readGuardGroup(db,queries){
 const prep=([mode,sql,args])=>args?db.prepare(sql).bind(...args):db.prepare(sql);
 let result;
 try{
  const rows=await db.batch(queries.map(prep));
  if(!Array.isArray(rows)||rows.length!==queries.length||rows.some(r=>!r||r.success===false||!Array.isArray(r.results)))throw Error('Incomplete readiness batch');
  result=rows;
 }catch{/* Original lazy reads preserve failure order. */}
 return async i=>result?(queries[i][0]==='first'?(result[i].results[0]??null):result[i]):prep(queries[i])[queries[i][0]]();
}

async function validateFixedFixture(db,report=()=>{}){
 const read=await readGuardGroup(db,[
  ['first','SELECT COUNT(*) AS n FROM gameplay_persons WHERE person_id NOT IN (?,?,?)',IDs],
  ['first','SELECT COUNT(*) AS n FROM ordinary_draft_profile_admission WHERE person_id NOT IN (?,?,?)',IDs],
  ['first',"SELECT COUNT(*) AS n FROM ordinary_draft_progress WHERE role='crowd' AND actor_id IN (?,?,?,?,?,?,?,?,?)",fullOrdinaryRoster.map(p=>p.id)]
 ]);
 const foreignPersons=await read(0);
 const foreignProfiles=await read(1);
 if(foreignPersons?.n!==0||foreignProfiles?.n!==0){report('guard_foreign_fixture');return false;}
 const roster=await read(2);
 if(roster?.n!==9){report('guard_roster');return false;}
 return true;
}
// Isolated preparation for personal NPC acceptance only, never the old v1/v2
// dataset or real profiles. No general client capability or new HTTP route.
async function validatePersonalV3(db,report=()=>{}){
 if(!await validateFixedFixture(db,report))return false;
 const read=await readGuardGroup(db,[
  ['first',"SELECT COUNT(*) AS n FROM ordinary_draft_progress WHERE role='crowd' AND actor_id NOT IN (?,?,?,?,?,?,?,?,?)",fullOrdinaryRoster.map(p=>p.id)],
  ['all',"PRAGMA table_info('gameplay_battle_text_commits')"],
  ['first',"SELECT name FROM sqlite_master WHERE type='table' AND name='ordinary_draft_npc_ready_effect'"],
  ['first',"SELECT sql FROM sqlite_master WHERE type='trigger' AND name='trg_gameplay_social_vote_gate'"]
 ]);
 const unexpectedNpc=await read(0);
 if(unexpectedNpc?.n!==0){report('guard_roster');return false;}
 const commits=(await read(1)).results;
 const ready=await read(2);
 const gate=await read(3);
 if(!ready||!commits.some(c=>c.name==='ordinary_npc_id')||!gate?.sql?.includes('bt.ordinary_npc_id=c.npc_opponent_id')){report('guard_schema');return false;}
 return true;
}
// The combined fixture must have the existing economy, cooldown and repeat
// viewer overlays before any ordinary profile or battle can be created.
export async function validateEqualV4(db,report=()=>{}){
 if(!await validatePersonalV3(db,report))return false;
 const required={table:['ordinary_draft_npc_initiative_receipt','ordinary_draft_viewer_vote_charge'],trigger:[
  'ordinary_draft_npc_initiative_receipt_create','ordinary_draft_npc_initiative_receipt_skip','ordinary_draft_npc_initiative_clock_monotonic',
  'ordinary_draft_human_pair_cooldown','ordinary_draft_price_personal_create','ordinary_draft_entry_price_processed_once','ordinary_draft_apply_planned_viewer_charge']};
 const requiredColumns=[['ordinary_draft_profile_admission',['last_npc_initiative_check_at_ms']],['ordinary_draft_chat_battle_creates',['npc_incoming','entry_price_processed']],['ordinary_draft_viewer_vote_charge',['plan_version','before_weekly','after_weekly']]];
 const read=await readGuardGroup(db,[
  ...Object.entries(required).map(([type])=>['all','SELECT name FROM sqlite_master WHERE type=?',[type]]),
  ...requiredColumns.map(([table])=>['all',`PRAGMA table_info('${table}')`])
 ]);
 let i=0;
 for(const [type,names] of Object.entries(required)){
  const present=(await read(i++)).results;
  if(!names.every(name=>present.some(x=>x.name===name))){report('guard_schema');return false;}
 }
 for(const [table,columns] of requiredColumns){
  const present=(await read(i++)).results;
  if(!columns.every(name=>present.some(x=>x.name===name))){report('guard_schema');return false;}
 }
 return true;
}
// This optional closure exists only for the fixed fictional equal-cycle
// fixture. Absence, wrong value, or missing prepared schema leaves the old
// ordinary chat path unchanged. No schema writes or new deployment.
async function validatePrivateNpcReplyFixture(db){
 const required={table:['ordinary_draft_public_messages','ordinary_draft_private_messages','ordinary_draft_private_npc_reply','ordinary_draft_private_npc_pending','ordinary_draft_private_npc_followup'],trigger:[
  'ordinary_draft_private_npc_reply_source','ordinary_draft_private_npc_reply_immutable','ordinary_draft_private_npc_reply_no_delete',
  'ordinary_draft_private_npc_capture_intent_immutable','ordinary_draft_private_npc_pending_capture','ordinary_draft_private_npc_pending_immutable','ordinary_draft_private_npc_pending_no_delete',
  'ordinary_draft_private_npc_followup_immutable','ordinary_draft_private_npc_followup_no_delete']};
 try{
  const read=await readGuardGroup(db,[
   ...Object.entries(required).map(([type])=>['all','SELECT name FROM sqlite_master WHERE type=?',[type]]),
   ['all',"PRAGMA table_info('ordinary_draft_public_messages')"],
   ['first',"SELECT sql FROM sqlite_master WHERE type='trigger' AND name='ordinary_draft_private_npc_pending_capture'"]
  ]);
  let i=0;
  for(const [type,names] of Object.entries(required)){
   const present=(await read(i++)).results;
   if(!names.every(name=>present.some(row=>row.name===name)))return false;
  }
  const capture=(await read(i++)).results.find(c=>c.name==='npc_reply_capture');
  const trigger=await read(i++);
  return capture?.notnull===1&&String(capture.dflt_value)==='0'&&typeof trigger?.sql==='string'&&trigger.sql.includes('NEW.npc_reply_capture=1');
 }catch{return false;}
}
// Optional product readiness on the disposable fictional fixture only.
async function validatePrivateNpcStickerFixture(db){
 try{
  const read=await readGuardGroup(db,[
   ['all',"PRAGMA table_info('ordinary_draft_private_npc_sticker')"],
   ['first',"SELECT sql FROM sqlite_master WHERE type='table' AND name='ordinary_draft_message_operation'"],
   ['first',"SELECT sql FROM sqlite_master WHERE type='index' AND name='ordinary_draft_message_entity_unique'"],
   ['first',"SELECT sql FROM sqlite_master WHERE type='trigger' AND name='ordinary_draft_private_npc_sticker_receipt'"]
  ]);
  const columns=(await read(0)).results;
  if(!['message_id','owner_actor_id','client_operation_id','npc_id','sticker_id','created_at_server'].every(name=>columns.some(c=>c.name===name&&c.notnull===1)))return false;
  const operation=await read(1);
  const entity=await read(2);
  const receipt=await read(3);
  return typeof operation?.sql==='string'&&operation.sql.includes("'npc-private-sticker.create'")&&
   typeof entity?.sql==='string'&&entity.sql.includes("'npc-private-sticker.create'")&&
   typeof receipt?.sql==='string'&&receipt.sql.includes("'npc-private-sticker.create'");
 }catch{return false;}
}
async function compose(env,now,report=()=>{}){
 if(env?.ORDINARY_STAGING_ONLY!=='fictional-ordinary-staging'||!['disposable-fictional-v1','disposable-fictional-npc-v2','disposable-fictional-personal-npc-v3','disposable-fictional-equal-cycle-v4'].includes(env.ORDINARY_STAGING_DATASET))return null;
 const npcV2=env.ORDINARY_STAGING_DATASET==='disposable-fictional-npc-v2';
 const personalV3=env.ORDINARY_STAGING_DATASET==='disposable-fictional-personal-npc-v3';
 const equalV4=env.ORDINARY_STAGING_DATASET==='disposable-fictional-equal-cycle-v4';
 try{
  if(npcV2&&!await validateV2(env.DB,report))return null;
  if(personalV3&&!await validatePersonalV3(env.DB,report))return null;
  if(equalV4&&!await validateEqualV4(env.DB,report))return null;
  const npcPrivateReplies=equalV4&&env.ORDINARY_STAGING_PRIVATE_NPC_REPLIES==='fictional-private-npc-replies-v1'&&await validatePrivateNpcReplyFixture(env.DB);
  const npcPrivateStickers=npcPrivateReplies&&env.ORDINARY_STAGING_PRIVATE_NPC_STICKERS==='fictional-private-npc-stickers-v1'&&await validatePrivateNpcStickerFixture(env.DB);
  return createOrdinaryStagingCompositionDraft({env,fixturePeople:people,now,checkPair:equalV4?checkEqualCyclePair:checkBeginnerPair,
   buildGenesis({createdAt,participants}){const r=lifecycle.createBattle({battleId:crypto.randomUUID(),createdAt,deadlineAt:createdAt+600000,participants});return r.ok?r.state:null;},
   isOrdinaryPairAvailable:personalV3?()=>false:allowedPair,namedJudgeRoster:npcV2||personalV3||equalV4?fullOrdinaryRoster:namedJudgeRoster,config:fixture.config,mixed:!personalV3,repeatVoter:!personalV3,
   publicChat:!personalV3,privateChat:!personalV3,revisionChat:!personalV3,moveChat:!personalV3,npcPublicHistory:npcV2,
   playerNpcDraft:personalV3||equalV4,playerNpcReadyDraft:personalV3||equalV4,playerNpcVoteDraft:personalV3||equalV4,
   combinedPaidVotes:equalV4,playerNpcIncomingDraft:equalV4,humanPairCooldown:equalV4,npcPrivateReplies,npcPrivateStickers});
 }catch{report('composition_error');return null;}
}
// Clock injection is for the disposable local test. Live default remains Date.now.
// The optional diagnostic stream is restricted to the isolated NPC rehearsal.
// It logs fixed stage labels only, never a query, event payload, profile or key.
export function createOrdinaryFictionalEntrypoint({now=Date.now,diagnostic=code=>console.info("ORDINARY_FICTIONAL_NPC_DIAGNOSTIC",code)}={}){
 const reporter=env=>env?.ORDINARY_STAGING_ONLY==='fictional-ordinary-staging'&&env.ORDINARY_STAGING_DATASET==='disposable-fictional-npc-v2'&&
  env.ORDINARY_STAGING_NPC_REHEARSAL==='fictional-one-rehearsal-v2'&&env.ORDINARY_STAGING_NPC_DIAGNOSTICS==='fictional-npc-diagnostics-v1'
  ? code=>{try{diagnostic(code);}catch{}} : ()=>{};
 return Object.freeze({
  async fetch(request,env,context){
   const worker=await compose(env,now);if(!worker)return reject();
   // Existing signed API only, no new route or public data change. An optional
   // request-local deferred closure is never awaited in the ordinary ACK path.
   // Register only with the supplied execution context; if registration fails,
   // the initial gate releases false and no untracked work is started.
   const tasks=[],lifecycle=typeof context?.waitUntil==='function'?{afterAck:task=>tasks.push(task)}:undefined;
   const response=await worker.fetch(request,lifecycle);
   if(response.ok&&tasks.length===1&&lifecycle){
    let release;const gate=new Promise(resolve=>{release=resolve;});
    const work=gate.then(run=>run?tasks[0]():undefined).catch(()=>{});
    try{context.waitUntil(work);release(true);}catch{release(false);}
   }
   return response;
  },
  async scheduled(event,env){
   const report=reporter(env);report('scheduled_received');
   const worker=await compose(env,now,report);if(!worker){report('composition_rejected');return;}
   // v1 retains the existing personal timer. The v2 NPC-only rehearsal
   // never invokes that timer, including on an unapproved slot.
   if(env.ORDINARY_STAGING_DATASET==='disposable-fictional-npc-v2'){
    report('composition_ready');
    try{
     const result=await runNpcRehearsalSlot(worker,event,env,now);
     // Fixed allowlisted labels; no return-object contents enter the log.
     if(result.kind==='start'){
      report('start_'+(result.direct?.kind==='saved'||result.direct?.kind==='already_saved'?'direct_saved':'direct_not_saved'));
      report('start_'+(result.draw?.kind==='vote_pending'?'draw_pending':'draw_not_pending'));
     }else if(result.kind==='close'){report(result.draw?.kind==='saved'||result.draw?.kind==='already_saved'?'close_saved':'close_not_saved');}
     else if(result.kind==='not_fixture_slot'||result.kind==='outside_fixture_window')report(result.kind);
     else report('unrecognized_result');
     return result;
    }catch(error){report('scheduled_error');throw error;}
   }
   return worker.scheduled(event);
  }
 });
}
export default createOrdinaryFictionalEntrypoint();
