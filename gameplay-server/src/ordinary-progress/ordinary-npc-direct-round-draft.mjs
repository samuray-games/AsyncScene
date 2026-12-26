// Explicit fictional-staging operation, never a production route or schedule.
// The trusted fixture supplies one existing roster pair and one battle ID.
// Direct rounds use the existing native lifecycle, ready lines and D1 planner;
// a draw is not silently closed or charged under the personal-vote rules.
import '../../../AsyncScene/Web/conflict/tactical-resolver.js';
import '../../../AsyncScene/Web/conflict/tactical-lifecycle.js';
import {playerLine} from '../../production/first-battle-existing-lines.mjs';
import {ordinaryAllowedColorsByInfluence} from './ordinary-network-entry.mjs';
import {readOrdinaryProgressSnapshot} from './ordinary-progress-store.mjs';
import {createOrdinaryNpcPairMemoryDraft} from './ordinary-npc-relationship-draft.mjs';
import {planOrdinaryD1Batch} from './ordinary-d1-batch-plan.mjs';

const ordinaryIds=new Set(['npc_weak','npc_sad','npc_meme','npc_rin','npc_troll','npc_hot','npc_yuna','npc_queen','npc_veteran']);
const attack=['N','P','T'],defense=['S','C','G'];
const lifecycle=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const validId=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
function lines(state){
 const turn=side=>{
  const s=state.commits[side].selection,id=state.participants[side].id;
  return {attack:{actorId:id,kind:'attack',text:playerLine('attack',attack.indexOf(s.attackType),side==='B')},
   defense:{actorId:id,kind:'defense',text:playerLine('defense',defense.indexOf(s.defenseType),side==='B')}};
 };
 const a=turn('A'),b=turn('B');
 return [a.attack,b.defense,b.attack,a.defense];
}
const rosterIds=roster=>new Set(roster.filter(x=>x?.npc===true&&x.role==='crowd'&&ordinaryIds.has(x.id)).map(x=>x.id));
const isBusy=async(db,a,b=a)=>Boolean(await db.prepare(`SELECT 1 AS busy FROM gameplay_battles
 WHERE phase NOT IN ('final','expired')
  AND (json_extract(state_json,'$.participants.A.id') IN (?,?) OR json_extract(state_json,'$.participants.B.id') IN (?,?))
  AND NOT EXISTS(SELECT 1 FROM ordinary_draft_result r WHERE r.battle_id=gameplay_battles.battle_id AND r.battle_version=gameplay_battles.version)
 LIMIT 1`).bind(a,b,a,b).first());

// Same existing local memory-target rule, before an already selected round.
// This read does not initiate any round or change the scheduler cadence.
export function createOrdinaryNpcOpponentDraft({db,roster}){
 const ordinary=rosterIds(roster), memory=createOrdinaryNpcPairMemoryDraft(db);
 return async function choose(a,b){
  if(a===b||!ordinary.has(a)||!ordinary.has(b))return null;
  const actorRows=(await db.prepare("SELECT actor_id AS id FROM ordinary_draft_progress WHERE role='crowd'").all()).results;
  const present=new Set(actorRows.map(r=>r.id));
  if(!present.has(a)||!present.has(b)||await isBusy(db,a,b))return null;
  if(!['npc_hot','npc_weak'].includes(a))return b;
  const safe=[];
  for(const id of ordinary)if(id!==a&&present.has(id)&&!await isBusy(db,id))safe.push(id);
  if(!safe.includes(b))return null;
  const facts=new Map();
  for(const id of safe)facts.set(id,await memory(a,id));
  if(a==='npc_weak'){
   if(facts.get(b)?.block!=='defeat')return b;
   return safe.find(id=>id!==b&&facts.get(id)?.block!=='defeat')??b;
  }
  const latest=await db.prepare(`
   SELECT b.battle_id AS id,CASE WHEN json_extract(b.state_json,'$.participants.A.id')=?
       THEN json_extract(b.state_json,'$.participants.B.id') ELSE json_extract(b.state_json,'$.participants.A.id') END AS opponent
   FROM gameplay_battles b JOIN ordinary_draft_battle_scope s ON s.battle_id=b.battle_id
   LEFT JOIN ordinary_draft_result r ON r.battle_id=b.battle_id AND r.battle_version=b.version
   WHERE json_extract(b.state_json,'$.participants.A.role')='crowd' AND json_extract(b.state_json,'$.participants.B.role')='crowd'
     AND (json_extract(b.state_json,'$.participants.A.id')=? OR json_extract(b.state_json,'$.participants.B.id')=?)
   ORDER BY b.created_at_ms DESC,(r.sequence IS NULL) DESC,r.sequence DESC,b.battle_id DESC LIMIT 1
  `).bind(a,a,a).first();
  if(!latest||!ordinary.has(latest.opponent)||!present.has(latest.opponent))return b;
  const lastFact=await memory(a,latest.opponent);
  if(lastFact?.eventId!=='ordinary-result:'+latest.id)return b;
  const candidates=safe.filter(id=>id!==latest.opponent&&facts.get(id)?.block==='defeat');
  candidates.sort((x,y)=>facts.get(y).createdAt-facts.get(x).createdAt||x.localeCompare(y));
  return candidates[0]??b;
 };
}
export function createOrdinaryNpcDirectRoundDraft({db,roster,config,now}){
 const ordinary=rosterIds(roster);
 const read=id=>db.prepare(`SELECT b.state_json AS state,r.recognized_outcome AS outcome,s.battle_id AS ordinary
  FROM gameplay_battles b LEFT JOIN ordinary_draft_result r ON r.battle_id=b.battle_id AND r.battle_version=b.version
  LEFT JOIN ordinary_draft_battle_scope s ON s.battle_id=b.battle_id WHERE b.battle_id=?`).bind(id).first();
 // A repeated invocation is read-only, even after process/fixture reopen.
 async function existing(id,a,b){
  const row=await read(id);
  if(!row)return null;
  const state=JSON.parse(row.state);
  if(!row.ordinary||state.participants.A.id!==a||state.participants.B.id!==b||
    state.participants.A.role!=='crowd'||state.participants.B.role!=='crowd'||
    state.phase!=='final'||state.socialVoteTrigger!=='NONE'||!['A_WIN','B_WIN'].includes(row.outcome)||
    state.recognizedOutcome!==row.outcome)return {kind:'battle_id_unavailable'};
  return {kind:'already_saved',state,lines:lines(state)};
 }
 return async function run({battleId,a,b,pick=values=>values[Math.floor(Math.random()*values.length)]}={}){
  if(!validId(battleId)||a===b||!ordinary.has(a)||!ordinary.has(b)||typeof pick!=='function')return {kind:'ordinary_pair_required'};
  const saved=await existing(battleId,a,b);if(saved)return saved;
  const at=now();
  if(!Number.isSafeInteger(at)||at<0||!Number.isSafeInteger(at+3600000))return {kind:'clock_unavailable'};
  const {snapshot,revision}=await readOrdinaryProgressSnapshot(db);
  const actors=[a,b].map(id=>snapshot.players.find(p=>p.actorId===id&&p.role==='crowd'));
  if(actors.some(p=>!p))return {kind:'ordinary_pair_required'};
  if(await isBusy(db,a,b))return {kind:'npc_busy'};
  const colors=actors.map(p=>ordinaryAllowedColorsByInfluence(p.influence)[0]);
  const created=lifecycle.createBattle({battleId,createdAt:at,deadlineAt:at+3600000,
   participants:{A:{id:a,role:'crowd'},B:{id:b,role:'crowd'}}});
  if(!created.ok)return {kind:'native_rejected'};
  let state=created.state;
  const statements=[db.prepare('INSERT INTO gameplay_create_battle VALUES (?,?,?,?)').bind(battleId,JSON.stringify(state),JSON.stringify(state.events[0]),at),
   db.prepare('INSERT INTO ordinary_draft_battle_scope(battle_id) VALUES (?)').bind(battleId)];
  function advance(type,actor,more={}){
   const cmd={commandId:battleId+':'+type+':'+actor,expectedVersion:state.version,type,actorId:actor,...more};
   const result=lifecycle.execute(state,cmd,at);
   if(!result.ok)return false;
   const events=result.state.events.filter(e=>result.eventIds.includes(e.eventId));
   statements.push(db.prepare('INSERT INTO gameplay_apply_transition VALUES (?,?,?,?,?,?,?,?,?)').bind(battleId,state.version,
    cmd.commandId,result.state.commandReceipts[cmd.commandId].fingerprint,result.code,JSON.stringify(result.eventIds),JSON.stringify(result.state),JSON.stringify(events),at));
   state=result.state;
   return true;
  }
  for(const [i,id] of [a,b].entries()){
   const ai=pick([0,1,2]),di=pick([0,1,2]);
   if(![0,1,2].includes(ai)||![0,1,2].includes(di))return {kind:'choice_not_in_catalog'};
   if(!advance('commit',id,{participantId:id,selection:{attackColor:colors[i],defenseColor:colors[i],attackType:attack[ai],defenseType:defense[di],role:'crowd'}}))return {kind:'native_rejected'};
  }
  if(!advance('reveal','system'))return {kind:'native_rejected'};
  if(state.socialVoteTrigger!=='NONE')return {kind:'npc_vote_required',mechanicalOutcome:state.mechanicalOutcome};
  if(!advance('finalize','system',{recognizedOutcome:state.mechanicalOutcome}))return {kind:'native_rejected'};
  // Existing progress revision and accounting plan protect the same snapshot
  // used for colors. All native transitions, scope and settlement are one batch.
  const plan=planOrdinaryD1Batch(state,null,snapshot,revision,{...config,nowMs:at});
  if(plan.kind!=='planned')return {kind:'accounting_unavailable'};
  await db.batch([...statements,...plan.steps.map(({sql,args})=>db.prepare(sql).bind(...args))]);
  return {kind:'saved',state,lines:lines(state)};
 };
}
