// Ordinary progress business owner draft. One canonical D1 snapshot and
// existing batch planner; no route/account binding, fixture registration or
// access logic. Caller must be the already-established ordinary gameplay
// owner selecting an explicit profile operation, never an end-user payload.
import { planAdmittedOrdinaryCitizen,applyOrdinaryD1Batch } from './ordinary-d1-batch-plan.mjs';
import { projectOrdinaryPlayerProgress } from './ordinary-progress-view.local.mjs';

export async function readOrdinaryProgressSnapshot(db,{dailyRepUtcDraft=false}={}){
 const [p,l,r,a,v,daily]=await db.batch([
  db.prepare('SELECT actor_id AS actorId,role,points,rep,wins,influence,weekly,awards_known AS awardsKnown,week_start AS weekStart FROM ordinary_draft_progress ORDER BY rowid'),
  db.prepare('SELECT entry_id AS entryId,source_id AS source,target_id AS receiver,amount,reason,battle_id AS relatedEvent,currency AS field FROM ordinary_draft_ledger ORDER BY sequence'),
  db.prepare('SELECT battle_id AS battleId,citizen_winner_id AS citizenWinnerId FROM ordinary_draft_result ORDER BY sequence'),
  db.prepare('SELECT actor_id AS actorId,threshold FROM ordinary_draft_win_award ORDER BY threshold'),
  db.prepare('SELECT revision FROM ordinary_draft_revision WHERE singleton=1'),
  ...(dailyRepUtcDraft?[db.prepare('SELECT actor_id AS actorId,day_key AS dayKey FROM ordinary_draft_daily_rep_attempt ORDER BY day_key')]:[])]);
 const localWeekly={},localWeekStart={},localWinAwards={},localRecognizedWins={};
 for(const row of p.results){if(row.weekly!==null)localWeekly[row.actorId]=row.weekly;if(row.weekStart!==null)localWeekStart[row.actorId]=row.weekStart;if(row.awardsKnown)localWinAwards[row.actorId]=a.results.filter(x=>x.actorId===row.actorId).map(x=>x.threshold);}
 for(const row of r.results)if(row.citizenWinnerId!==null)localRecognizedWins[row.battleId]=row.citizenWinnerId;
 return {revision:v.results[0].revision,snapshot:{players:p.results.map(({weekly,awardsKnown,weekStart,...x})=>x),ledger:l.results,settled:r.results.map(x=>x.battleId),localWeekly,localWeekStart,localWinAwards,localRecognizedWins,...(dailyRepUtcDraft?{dailyRepAttempts:daily.results}:{})}};
}

// Internal business interface for a configured ordinary world store. Merely
// reading a missing row never creates it. Only the existing owner can invoke
// the distinct new ordinary profile operation after actual admission.
// No role, balance, week anchor, or legacy local history is caller-provided.
export function createOrdinaryProgressStore(db){
 async function readExistingOrdinaryCitizen(actorId){
  const {snapshot}=await readOrdinaryProgressSnapshot(db);
  if(snapshot.players.filter(p=>p.actorId===actorId&&p.role==='citizen').length!==1)return {kind:'unavailable'};
  return projectOrdinaryPlayerProgress(snapshot,actorId);
 }
 async function admitNewOrdinaryCitizen(actorId){
  const {snapshot,revision}=await readOrdinaryProgressSnapshot(db);
  const plan=planAdmittedOrdinaryCitizen(snapshot,revision,actorId);
  const kind=await applyOrdinaryD1Batch(db,plan);
  if(!['saved','already_present'].includes(kind))return {kind};
  return {kind,view:await readExistingOrdinaryCitizen(actorId)};
 }
 return Object.freeze({readExistingOrdinaryCitizen,admitNewOrdinaryCitizen});
}
