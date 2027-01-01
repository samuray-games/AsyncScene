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
import {planNamedFixtureNpcVotes} from './ordinary-npc-style-judges.local.mjs';
import {planOrdinaryD1Batch,planOrdinaryNpcEventD1Batch} from './ordinary-d1-batch-plan.mjs';

const ordinaryIds=new Set(['npc_weak','npc_sad','npc_meme','npc_rin','npc_troll','npc_hot','npc_yuna','npc_queen','npc_veteran']);
const attack=['N','P','T'],defense=['S','C','G'];
const lifecycle=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const validId=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
export function ordinaryNpcReadyLines(state){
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
 const read=id=>db.prepare(`SELECT b.state_json AS state,r.recognized_outcome AS outcome,s.battle_id AS ordinary,s.npc_event_a_influence AS infA,s.npc_event_b_influence AS infB
  FROM gameplay_battles b LEFT JOIN ordinary_draft_result r ON r.battle_id=b.battle_id AND r.battle_version=b.version
  LEFT JOIN ordinary_draft_battle_scope s ON s.battle_id=b.battle_id WHERE b.battle_id=?`).bind(id).first();
 // A repeated invocation is read-only, even after process/fixture reopen.
 async function existing(id,a,b){
  const row=await read(id);
  if(!row)return null;
  const state=JSON.parse(row.state);
  if(!row.ordinary||state.participants.A.id!==a||state.participants.B.id!==b||
    state.participants.A.role!=='crowd'||state.participants.B.role!=='crowd')return {kind:'battle_id_unavailable'};
  if(state.phase==='revealed'&&state.socialVoteTrigger==='DRAW'&&row.infA!==null&&row.infB!==null){
   if(row.outcome===null)return {kind:'vote_pending',state,lines:ordinaryNpcReadyLines(state),deadlineAt:state.createdAt+60000};
   const vote=await readNpcEventVotes(db,id);
   if(vote.length===7&&voteOutcome(vote)===row.outcome)return {kind:'already_saved',state,lines:ordinaryNpcReadyLines(state),recognizedOutcome:row.outcome,votes:vote};
   return {kind:'battle_id_unavailable'};
  }
  if(state.phase!=='final'||state.socialVoteTrigger!=='NONE'||!['A_WIN','B_WIN'].includes(row.outcome)||
    state.recognizedOutcome!==row.outcome)return {kind:'battle_id_unavailable'};
  return {kind:'already_saved',state,lines:ordinaryNpcReadyLines(state)};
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
   null];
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
  if(state.socialVoteTrigger==='DRAW'){
   // Revealed NPC event persists once using the existing scope; there is no
   // person binding and no change to native personal ballot admission.
   statements[1]=db.prepare('INSERT INTO ordinary_draft_battle_scope(battle_id,npc_event_a_influence,npc_event_b_influence) VALUES (?,?,?)').bind(battleId,actors[0].influence,actors[1].influence);
   await db.batch(statements);
   return {kind:'vote_pending',state,lines:ordinaryNpcReadyLines(state),deadlineAt:at+60000};
  }
  if(state.socialVoteTrigger!=='NONE')return {kind:'native_rejected'};
  statements[1]=db.prepare('INSERT INTO ordinary_draft_battle_scope(battle_id) VALUES (?)').bind(battleId);
  if(!advance('finalize','system',{recognizedOutcome:state.mechanicalOutcome}))return {kind:'native_rejected'};
  // Existing progress revision and accounting plan protect the same snapshot
  // used for colors. All native transitions, scope and settlement are one batch.
  const plan=planOrdinaryD1Batch(state,null,snapshot,revision,{...config,nowMs:at});
  if(plan.kind!=='planned')return {kind:'accounting_unavailable'};
  await db.batch([...statements,...plan.steps.map(({sql,args})=>db.prepare(sql).bind(...args))]);
  return {kind:'saved',state,lines:ordinaryNpcReadyLines(state)};
 };
}


const readNpcEventVotes=async(db,id)=>(await db.prepare(`SELECT slot,npc_id AS npcId,choice,gross,tax,net,counted_at_ms AS countedAt
 FROM ordinary_draft_npc_event_ballot WHERE battle_id=? ORDER BY slot`).bind(id).all()).results;
const voteOutcome=rows=>rows.filter(v=>v.choice==='A').length>=4?'A_WIN':'B_WIN';
// Explicit closure on the *same* fictional event after its normal deadline.
// No timer, external ballot, human binding, public route, or production entry.
export function createOrdinaryNpcEventCloseDraft({db,roster,config,now}){
 const ordinary=rosterIds(roster);
 return async function close(battleId,{random=Math.random}={}){
  if(!validId(battleId)||typeof random!=='function')return {kind:'npc_event_unavailable'};
  const row=await db.prepare(`SELECT b.state_json AS state,s.npc_event_a_influence AS infA,s.npc_event_b_influence AS infB,r.recognized_outcome AS outcome
   FROM gameplay_battles b JOIN ordinary_draft_battle_scope s ON s.battle_id=b.battle_id
   LEFT JOIN ordinary_draft_result r ON r.battle_id=b.battle_id AND r.battle_version=b.version
   WHERE b.battle_id=?`).bind(battleId).first();
  if(!row||row.infA===null||row.infB===null)return {kind:'npc_event_unavailable'};
  const state=JSON.parse(row.state),a=state.participants.A,b=state.participants.B;
  if(state.phase!=='revealed'||state.socialVoteTrigger!=='DRAW'||state.mechanicalOutcome!=='DRAW'||
    a.role!=='crowd'||b.role!=='crowd'||!ordinary.has(a.id)||!ordinary.has(b.id))return {kind:'npc_event_unavailable'};
  const old=await readNpcEventVotes(db,battleId);
  if(row.outcome!==null)return old.length===7&&voteOutcome(old)===row.outcome?
   {kind:'already_saved',recognizedOutcome:row.outcome,votes:old}: {kind:'npc_event_unavailable'};
  if(old.length)return {kind:'npc_event_unavailable'};
  const at=now();
  if(!Number.isSafeInteger(at)||at<state.createdAt+60000)return {kind:'vote_not_due'};
  const {snapshot,revision}=await readOrdinaryProgressSnapshot(db);
  const voters=roster.filter(p=>ordinary.has(p.id)&&snapshot.players.some(x=>x.actorId===p.id&&x.role==='crowd'&&x.points>0));
  const named=await planNamedFixtureNpcVotes({roster:voters,state,quorum:7,missing:7,usedSlots:new Set(),existingNpcIds:[],
   fallbackChoice:()=>{const x=random();if(typeof x!=='number'||x<0||x>=1)return null;
    return row.infA===row.infB?(x<0.5?'A':'B'):row.infA>row.infB?(x<0.55?'A':'B'):(x<0.55?'B':'A');}});
  if(!named.rows||named.rows.length!==7)return {kind:'seven_funded_npcs_required'};
  const recognizedOutcome=voteOutcome(named.rows);
  const plan=planOrdinaryNpcEventD1Batch(state,{battleId,version:state.version,phase:'final',recognizedOutcome},snapshot,revision,{...config,nowMs:at},named.rows);
  if(plan.kind!=='planned')return {kind:'accounting_unavailable'};
  const statements=named.rows.map((v,i)=>{
   const p=plan.receipts[i];
   return db.prepare('INSERT INTO ordinary_draft_npc_event_ballot(battle_id,slot,npc_id,choice,gross,tax,net,counted_at_ms) VALUES (?,?,?,?,?,?,?,?)').bind(battleId,v.slot,v.npcId,v.choice,p.gross,p.tax,p.net,at);
  });
  await db.batch([...statements,...plan.steps.map(({sql,args})=>db.prepare(sql).bind(...args))]);
  const votes=await readNpcEventVotes(db,battleId);
  return {kind:'saved',recognizedOutcome,votes};
 };
}

// One explicit ordinary NPC cycle on the closed fictional stand. The
// existing caller supplies the tick's unique battle ID; no timer is created
// and no repeated call can select a new pair for an already persisted ID.
export function createOrdinaryNpcCycleOnceDraft({db,roster,config,now}){
 const ordinary=rosterIds(roster),select=createOrdinaryNpcOpponentDraft({db,roster});
 const round=createOrdinaryNpcDirectRoundDraft({db,roster,config,now});
 const randomPick=values=>values[Math.floor(Math.random()*values.length)];
 return async function tick({battleId,pickPair=randomPick,pickMove=randomPick}={}){
  if(!validId(battleId)||typeof pickPair!=='function'||typeof pickMove!=='function')return {kind:'round_id_unavailable'};
  const existing=await db.prepare(`SELECT b.state_json AS state FROM gameplay_battles b
    JOIN ordinary_draft_battle_scope s ON s.battle_id=b.battle_id WHERE b.battle_id=?`).bind(battleId).first();
  if(existing){
   const state=JSON.parse(existing.state),a=state.participants.A,b=state.participants.B;
   if(a.role!=='crowd'||b.role!=='crowd'||!ordinary.has(a.id)||!ordinary.has(b.id))return {kind:'battle_id_unavailable'};
   return round({battleId,a:a.id,b:b.id,pick:pickMove});
  }
  const present=new Set((await db.prepare("SELECT actor_id AS id FROM ordinary_draft_progress WHERE role='crowd'").all()).results.map(r=>r.id));
  const safe=[];
  for(const id of ordinary)if(present.has(id)&&!await isBusy(db,id))safe.push(id);
  if(safe.length<2)return {kind:'no_event_npcs'};
  const a=pickPair([...safe]);if(!safe.includes(a))return {kind:'ordinary_pair_required'};
  const alternatives=safe.filter(id=>id!==a),b=pickPair([...alternatives]);
  if(!alternatives.includes(b))return {kind:'ordinary_pair_required'};
  const selected=await select(a,b);
  if(!selected)return {kind:'npc_busy'};
  return round({battleId,a,b:selected,pick:pickMove});
 };
}
