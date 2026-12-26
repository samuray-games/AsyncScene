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
async function validateV2(db){
 const scope=(await db.prepare("PRAGMA table_info('ordinary_draft_battle_scope')").all()).results;
 if(!['npc_event_a_influence','npc_event_b_influence'].every(name=>scope.some(c=>c.name===name)))return false;
 const ballots=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ordinary_draft_npc_event_ballot'").first();
 if(!ballots)return false;
 const foreignPersons=await db.prepare('SELECT COUNT(*) AS n FROM gameplay_persons WHERE person_id NOT IN (?,?,?)').bind(...IDs).first();
 const foreignProfiles=await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_profile_admission WHERE person_id NOT IN (?,?,?)').bind(...IDs).first();
 if(foreignPersons?.n!==0||foreignProfiles?.n!==0)return false;
 const roster=await db.prepare("SELECT COUNT(*) AS n FROM ordinary_draft_progress WHERE role='crowd' AND actor_id IN (?,?,?,?,?,?,?,?,?)").bind(...fullOrdinaryRoster.map(p=>p.id)).first();
 return roster?.n===9;
}
async function compose(env,now){
 if(env?.ORDINARY_STAGING_ONLY!=='fictional-ordinary-staging'||!['disposable-fictional-v1','disposable-fictional-npc-v2'].includes(env.ORDINARY_STAGING_DATASET))return null;
 const npcV2=env.ORDINARY_STAGING_DATASET==='disposable-fictional-npc-v2';
 try{
  if(npcV2&&!await validateV2(env.DB))return null;
  return createOrdinaryStagingCompositionDraft({env,fixturePeople:people,now,checkPair:checkBeginnerPair,
   buildGenesis({createdAt,participants}){const r=lifecycle.createBattle({battleId:crypto.randomUUID(),createdAt,deadlineAt:createdAt+600000,participants});return r.ok?r.state:null;},
   isOrdinaryPairAvailable:allowedPair,namedJudgeRoster:npcV2?fullOrdinaryRoster:namedJudgeRoster,config:fixture.config,mixed:true,repeatVoter:true,
   publicChat:true,privateChat:true,revisionChat:true,moveChat:true,npcPublicHistory:npcV2});
 }catch{return null;}
}
// Clock injection is for the disposable local test. Live default remains Date.now.
export function createOrdinaryFictionalEntrypoint({now=Date.now}={}){
 return Object.freeze({
  async fetch(request,env){
   const worker=await compose(env,now);if(!worker)return reject();
   // Existing signed API only, no new route and no public data access change.
   return worker.fetch(request);
  },
  async scheduled(event,env){
   const worker=await compose(env,now);if(!worker)return;
   // v1 retains the existing personal timer. The v2 NPC-only rehearsal
   // never invokes that timer, including on an unapproved slot.
   if(env.ORDINARY_STAGING_DATASET==='disposable-fictional-npc-v2')return runNpcRehearsalSlot(worker,event,env,now);
   return worker.scheduled(event);
  }
 });
}
export default createOrdinaryFictionalEntrypoint();
