// Local preparation for a separately authorized fictional staging Worker.
// Not referenced by the production entrypoint. No real accounts, keys, schema
// mutation, default deployment, access policy or production binding here.
import {createOrdinaryStagingCompositionDraft} from '../src/ordinary-progress/ordinary-staging-composition-draft.mjs';
import {ordinaryCharacterJudgeIds} from '../src/ordinary-progress/ordinary-npc-style-judges.local.mjs';
import fixture from '../test/ordinary-progress-plan-fictional.json' with {type:'json'};
const IDs=Object.freeze(['a2000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000003']);
const people=Object.freeze(IDs.map((personId,i)=>Object.freeze({personId,role:'citizen',displayName:['Fictional Alpha','Fictional Bravo','Fictional Viewer'][i]})));
const namedJudgeRoster=Object.freeze(ordinaryCharacterJudgeIds.map(id=>Object.freeze({id,role:'crowd',npc:true})));
const lifecycle=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const reject=()=>new Response(null,{status:503,headers:{'Cache-Control':'no-store'}});
// The existing ordinary challenge adapter itself requires both citizens in
// pond, both yellow. This fixture can never expand that admitted scenario.
const checkBeginnerPair=(zone,a,b,initiator)=>({ok:zone==='pond'&&a==='y'&&b==='y'&&initiator==='player'});
const allowedPair=(a,b)=>a===IDs[0]&&b===IDs[1];
function compose(env){
 if(env?.ORDINARY_STAGING_ONLY!=='fictional-ordinary-staging'||env.ORDINARY_STAGING_DATASET!=='disposable-fictional-v1')return null;
 try{return createOrdinaryStagingCompositionDraft({env,fixturePeople:people,now:Date.now,checkPair:checkBeginnerPair,
  buildGenesis({createdAt,participants}){const r=lifecycle.createBattle({battleId:crypto.randomUUID(),createdAt,deadlineAt:createdAt+600000,participants});return r.ok?r.state:null;},
  isOrdinaryPairAvailable:allowedPair,namedJudgeRoster,config:fixture.config,mixed:true,repeatVoter:true,
  publicChat:true,privateChat:true,revisionChat:true,moveChat:true});}
 catch{return null;}
}
export default Object.freeze({
 async fetch(request,env){
  const worker=compose(env);if(!worker)return reject();
  // Only the already reviewed signed API. Static asset hosting and access
  // controls belong to the separately approved staging operator.
  return worker.fetch(request);
 },
 async scheduled(event,env){
  const worker=compose(env);if(!worker)return;
  return worker.scheduled(event);
 }
});
