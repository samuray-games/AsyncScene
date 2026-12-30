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
  const batch=await db.batch([
   db.prepare('SELECT actor_id AS actorId,role,points,rep,wins,influence,weekly,awards_known AS awardsKnown,week_start AS weekStart FROM ordinary_draft_progress WHERE actor_id=? ORDER BY rowid').bind(typeof actorId==='string'&&actorId?actorId:null),
   db.prepare('SELECT COUNT(actor_id) AS actorCount,COUNT(role) AS roleCount,COUNT(points) AS pointsCount,COUNT(rep) AS repCount,COUNT(wins) AS winsCount,COUNT(influence) AS influenceCount,COUNT(weekly) AS weeklyCount,COUNT(awards_known) AS awardsKnownCount,COUNT(week_start) AS weekStartCount,COUNT(rowid) AS rowidCount FROM ordinary_draft_progress'),
   db.prepare('SELECT COUNT(entry_id) AS entryCount,COUNT(source_id) AS sourceCount,COUNT(target_id) AS targetCount,COUNT(amount) AS amountCount,COUNT(reason) AS reasonCount,COUNT(battle_id) AS battleCount,COUNT(currency) AS currencyCount,COUNT(sequence) AS sequenceCount FROM ordinary_draft_ledger'),
   db.prepare('SELECT COUNT(battle_id) AS battleCount,COUNT(citizen_winner_id) AS citizenWinnerCount,COUNT(sequence) AS sequenceCount FROM ordinary_draft_result'),
   db.prepare('SELECT COUNT(actor_id) AS actorCount,COUNT(threshold) AS thresholdCount FROM ordinary_draft_win_award'),
   db.prepare('SELECT revision FROM ordinary_draft_revision WHERE singleton=1')]);
  // Preserve the global read dependencies and required revision, but do not
  // materialize unrelated history for the existing own-profile projection.
  if(!Array.isArray(batch)||batch.length!==6||Array.from(batch).some(leg=>leg?.success!==true||!Array.isArray(leg.results)))throw new Error('ORDINARY_PROGRESS_READ_FAILED');
  const [p,progress,ledger,results,awards,v]=batch;
  const probes=[
   [progress,['actorCount','roleCount','pointsCount','repCount','winsCount','influenceCount','weeklyCount','awardsKnownCount','weekStartCount','rowidCount']],
   [ledger,['entryCount','sourceCount','targetCount','amountCount','reasonCount','battleCount','currencyCount','sequenceCount']],
   [results,['battleCount','citizenWinnerCount','sequenceCount']],
   [awards,['actorCount','thresholdCount']]];
  for(const [probe,aliases] of probes){
   const row=probe.results[0];
   if(probe.results.length!==1||!row||aliases.some(alias=>!Object.hasOwn(row,alias)||!Number.isSafeInteger(row[alias])||row[alias]<0))throw new Error('ORDINARY_PROGRESS_READ_FAILED');
  }
  // Read the required revision exactly as the original full snapshot does.
  if(!v.results[0]||!Object.hasOwn(v.results[0],'revision'))throw new Error('ORDINARY_PROGRESS_READ_FAILED');
  if(Array.from(p.results).some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw new Error('ORDINARY_PROGRESS_READ_FAILED');
  const rows=p.results.filter(row=>row.actorId===actorId);
  if(rows.filter(row=>row.role==='citizen').length!==1)return {kind:'unavailable'};
  const localWeekly={},localWeekStart={};
  for(const row of rows){
   if(row.weekly!==null)localWeekly[row.actorId]=row.weekly;
   if(row.weekStart!==null)localWeekStart[row.actorId]=row.weekStart;
  }
  return projectOrdinaryPlayerProgress({players:rows,localWeekly,localWeekStart},actorId);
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
