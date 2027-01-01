// Draft only: portable product data statements for a disposable D1-like test.
// No registered Worker route, credentials, database discovery, or migration.
import { planOrdinaryFinishedProgress,planOrdinaryClosedVoteProgress,isOrdinaryRepEmitter } from './ordinary-progress-plan.mjs';
import {planOrdinaryNpcEventPaidResult} from './ordinary-npc-event-paid-result-draft.mjs';
import {applyDailyRepToPlan} from './ordinary-daily-rep-utc-draft.mjs';
import {planOrdinaryPersonalPaidVote} from './ordinary-personal-paid-vote.local.mjs';

// The caller supplies a single already-read ordinary product snapshot and its
// fixture revision. The result is a prepared statement list for ONE D1 batch.
export function planOrdinaryD1Batch(state,recorded,previous,revision,config,paidPersonalRows=null){
 const plan=paidPersonalRows!==null?planOrdinaryPersonalPaidVote(state,recorded,previous,config,paidPersonalRows):recorded==null?planOrdinaryFinishedProgress(state,previous,config):planOrdinaryClosedVoteProgress(state,recorded,previous,config);
 return buildOrdinaryD1ResultBatch(state,recorded,applyDailyRepToPlan(state,recorded,previous,config,plan),revision);
}
// Separate NPC event payment composition; the personal vote path above stays unchanged.
export function planOrdinaryNpcEventD1Batch(state,recorded,previous,revision,config,named){
 const plan=planOrdinaryNpcEventPaidResult(state,recorded,previous,config,named);
 const batch=buildOrdinaryD1ResultBatch(state,recorded,plan,revision);
 return batch.kind==='planned'?{...batch,receipts:plan.receipts}:batch;
}
function buildOrdinaryD1ResultBatch(state,recorded,plan,revision){
 if(plan.kind!=='planned')return {kind:plan.kind};
 if(!Number.isSafeInteger(revision)||revision<0)throw Error("ordinary fixture revision unavailable");
 const r=plan.result,outcome=recorded?.recognizedOutcome??state.recognizedOutcome;
 const winner=outcome==="A_WIN"?state.participants.A.id:outcome==="B_WIN"?state.participants.B.id:null;
 const steps=[];
 const add=(sql,...args)=>steps.push({sql,args});
 // Draft revision covers this single ordinary fixture economy snapshot, because
 // the existing NPC tax depends on the ordinary world distribution.
 // Stale computations fail the NOT NULL constraint; no partial game change.
 add("UPDATE ordinary_draft_revision SET revision=CASE WHEN revision=? THEN revision+1 ELSE NULL END WHERE singleton=1",revision);
 if(r.newCrowdPool)add("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)",r.newCrowdPool);
 add("INSERT INTO ordinary_draft_result(battle_id,recognized_outcome,winner_id,citizen_winner_id,battle_version,sequence) VALUES (?,?,?,?,?,(SELECT COALESCE(MAX(sequence),0)+1 FROM ordinary_draft_result))",r.battleId,outcome,winner,r.localRecognizedWins[r.battleId]??null,state.version);
 if(r.dailyRepAttempt){const a=r.dailyRepAttempt;add("INSERT INTO ordinary_draft_daily_rep_attempt(actor_id,day_key,battle_id,completed_at_ms,gross_rep) VALUES (?,?,?,?,?)",a.actorId,a.dayKey,a.battleId,a.completedAt,a.grossRep);}
 for(const [i,e] of r.nativeLog.entries()){
  const sql=e.currency==='rep'?"UPDATE ordinary_draft_progress SET rep=rep+? WHERE actor_id=?":"UPDATE ordinary_draft_progress SET points=points+? WHERE actor_id=?";
  if(!e.alreadyApplied){
   if(!isOrdinaryRepEmitter(e.sourceId,e.currency))add(sql,-e.amount,e.sourceId);
   add(e.reason==='rep_crowd_vote_minority'?"UPDATE ordinary_draft_progress SET rep=MAX(0,rep+?) WHERE actor_id=?":sql,e.amount,e.targetId);
  }
  add("INSERT INTO ordinary_draft_ledger(entry_id,battle_id,sequence,source_id,target_id,amount,reason,currency) VALUES (?,?,(SELECT COALESCE(MAX(sequence),0)+1 FROM ordinary_draft_ledger),?,?,?,?,?)",
    `${r.battleId}:${e.reason}:${e.sourceId}:${e.targetId}:${i}`,r.battleId,e.sourceId,e.targetId,e.amount,e.reason,e.currency);
 }
 for(const p of r.nativeProgress)add("UPDATE ordinary_draft_progress SET role=?, points=?, rep=?, wins=?, influence=?, weekly=? WHERE actor_id=?",p.role,p.points,p.rep,p.wins,p.influence,r.localWeekly[p.actorId],p.actorId);
 // Week start travels with the weekly counter when the caller supplied an explicit time.
 if(r.localWeekStart)for(const [id,weekStart] of Object.entries(r.localWeekStart))add("UPDATE ordinary_draft_progress SET week_start=? WHERE actor_id=?",weekStart,id);
 for(const [id,awards] of Object.entries(r.localWinAwards)){
  add("UPDATE ordinary_draft_progress SET awards_known=1 WHERE actor_id=?",id);
  add("DELETE FROM ordinary_draft_win_award WHERE actor_id=?",id);
  for(const threshold of awards)add("INSERT INTO ordinary_draft_win_award VALUES (?,?)",id,threshold);
 }
 return {kind:"planned",steps};
}
// D1 Workers binding interface only. It is intentionally not invoked by the
// application's Worker. Each prepared statement is committed by ONE batch.
export async function applyOrdinaryD1Batch(binding,plan){
 if(plan.kind!=="planned")return plan.kind;
 await binding.batch(plan.steps.map(({sql,args})=>binding.prepare(sql).bind(...args)));
 return "saved";
}

// Explicit new fictional citizen admission in the same ordinary draft owner.
// A missing row is not proof that a real profile is new. This local-only
// caller supplies a new fictional identifier; no real identity/import path.
export function planOrdinaryNewFictionalCitizen(previous,revision,actorId){
 if(typeof actorId!=='string'||!actorId.startsWith('fictional_')||actorId.length<=10)throw Error('fictional new citizen required');
 return planAdmittedOrdinaryCitizen(previous,revision,actorId);
}
// Pure plan for the explicit product operation only. The ordinary gameplay
// profile owner supplies the already-admitted actor; no route/profile lookup
// or automatic interpretation of a missing read occurs here.
export function planAdmittedOrdinaryCitizen(previous,revision,actorId){
 if(typeof actorId!=='string'||!actorId.trim()||actorId!==actorId.trim())throw Error('ordinary admitted actor required');
 if(!Array.isArray(previous?.players))throw Error('ordinary fixture snapshot unavailable');
 const existing=previous.players.find(p=>p.actorId===actorId);
 if(existing)return {kind:existing.role==='citizen'?'already_present':'role_conflict'};
 if(!Number.isSafeInteger(revision)||revision<0)throw Error('ordinary fixture revision unavailable');
 // Same new-profile values as the ordinary game. Initial balance is a
 // baseline, not a fabricated battle or journal transfer. The empty known
 // win-award history uses the existing awards_known field.
 return {kind:'planned',steps:[
  {sql:"UPDATE ordinary_draft_revision SET revision=CASE WHEN revision=? THEN revision+1 ELSE NULL END WHERE singleton=1",args:[revision]},
  {sql:"INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence,weekly,awards_known,week_start) VALUES (?,?,?,?,?,?,?,?,?)",args:[actorId,'citizen',10,0,0,0,0,1,0]}
 ]};
}
