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
const allowedPair=(a,b)=>a===IDs[0]&&b===IDs[1];
// Version 1 stays exactly the personal fictional fixture. Version 2 requires
// its fresh ballot schema and only the fixed fictional profiles/ordinary roster.
async function validateV2(db,report=()=>{}){
 const scope=(await db.prepare("PRAGMA table_info('ordinary_draft_battle_scope')").all()).results;
 if(!['npc_event_a_influence','npc_event_b_influence'].every(name=>scope.some(c=>c.name===name))){report('guard_schema');return false;}
 const ballots=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ordinary_draft_npc_event_ballot'").first();
 if(!ballots){report('guard_schema');return false;}
 const foreignPersons=await db.prepare('SELECT COUNT(*) AS n FROM gameplay_persons WHERE person_id NOT IN (?,?,?)').bind(...IDs).first();
 const foreignProfiles=await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_profile_admission WHERE person_id NOT IN (?,?,?)').bind(...IDs).first();
 if(foreignPersons?.n!==0||foreignProfiles?.n!==0){report('guard_foreign_fixture');return false;}
 const roster=await db.prepare("SELECT COUNT(*) AS n FROM ordinary_draft_progress WHERE role='crowd' AND actor_id IN (?,?,?,?,?,?,?,?,?)").bind(...fullOrdinaryRoster.map(p=>p.id)).first();
 if(roster?.n!==9){report('guard_roster');return false;}
 return true;
}
async function compose(env,now,report=()=>{}){
 if(env?.ORDINARY_STAGING_ONLY!=='fictional-ordinary-staging'||!['disposable-fictional-v1','disposable-fictional-npc-v2'].includes(env.ORDINARY_STAGING_DATASET))return null;
 const npcV2=env.ORDINARY_STAGING_DATASET==='disposable-fictional-npc-v2';
 try{
  if(npcV2&&!await validateV2(env.DB,report))return null;
  return createOrdinaryStagingCompositionDraft({env,fixturePeople:people,now,checkPair:checkBeginnerPair,
   buildGenesis({createdAt,participants}){const r=lifecycle.createBattle({battleId:crypto.randomUUID(),createdAt,deadlineAt:createdAt+600000,participants});return r.ok?r.state:null;},
   isOrdinaryPairAvailable:allowedPair,namedJudgeRoster:npcV2?fullOrdinaryRoster:namedJudgeRoster,config:fixture.config,mixed:true,repeatVoter:true,
   publicChat:true,privateChat:true,revisionChat:true,moveChat:true,npcPublicHistory:npcV2});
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
  async fetch(request,env){
   const worker=await compose(env,now);if(!worker)return reject();
   // Existing signed API only, no new route and no public data access change.
   return worker.fetch(request);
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
