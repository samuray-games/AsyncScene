// Disposable fixture adapter for the normalized ordinary server storage draft.
// The pure planner remains independent of SQLite. No Worker/routes/migrations.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { planOrdinaryFinishedProgress, planOrdinaryClosedVoteProgress, isOrdinaryRepEmitter } from '../../../src/ordinary-progress/ordinary-progress-plan.mjs';
const schema=readFileSync(new URL('./ordinary-storage-draft.sql',import.meta.url),'utf8');
function open(path){const db=new DatabaseSync(path);db.exec('PRAGMA foreign_keys=ON');return db;}
const progress=(db)=>db.prepare('SELECT actor_id AS actorId, role, points, rep, wins, influence, weekly, awards_known AS awardsKnown, week_start AS weekStart FROM ordinary_draft_progress ORDER BY rowid').all();
const ledger=(db)=>db.prepare('SELECT entry_id AS entryId, source_id AS source, target_id AS receiver, amount, reason, battle_id AS relatedEvent, currency AS field FROM ordinary_draft_ledger ORDER BY sequence').all();
const receipts=(db)=>db.prepare('SELECT battle_id AS battleId, recognized_outcome AS recognizedOutcome, winner_id AS winnerId, citizen_winner_id AS citizenWinnerId, battle_version AS version FROM ordinary_draft_result ORDER BY sequence').all();
function snapshot(db){
 const rows=progress(db),results=receipts(db),localWeekly={},localWeekStart={},localWinAwards={},localRecognizedWins={};
 for(const p of rows){if(p.weekly!==null)localWeekly[p.actorId]=p.weekly;if(p.weekStart!==null)localWeekStart[p.actorId]=p.weekStart;if(p.awardsKnown)localWinAwards[p.actorId]=db.prepare('SELECT threshold FROM ordinary_draft_win_award WHERE actor_id=? ORDER BY threshold').all(p.actorId).map(a=>a.threshold);}
 for(const r of results)if(r.citizenWinnerId!==null)localRecognizedWins[r.battleId]=r.citizenWinnerId;
 return {players:rows.map(({weekly,awardsKnown,weekStart,...p})=>({...p})),ledger:ledger(db).map(e=>({...e})),settled:results.map(r=>r.battleId),localWeekly,localWeekStart,localWinAwards,localRecognizedWins};
}
function next(db,table){return db.prepare(table==='result'?'SELECT COALESCE(MAX(sequence),0)+1 AS n FROM ordinary_draft_result':'SELECT COALESCE(MAX(sequence),0)+1 AS n FROM ordinary_draft_ledger').get().n;}
function insertResult(db,battleId,outcome,winnerId,citizenWinnerId,version){
 db.prepare('INSERT INTO ordinary_draft_result VALUES (?,?,?,?,?,?)').run(battleId,outcome,winnerId,citizenWinnerId,version,next(db,'result'));
}
function insertLedger(db,e){
 db.prepare('INSERT INTO ordinary_draft_ledger VALUES (?,?,?,?,?,?,?,?)').run(e.entryId,e.relatedEvent,next(db,'ledger'),e.source,e.receiver,e.amount,e.reason,e.field);
}
// Seed ONLY the fictional test examples. Historical winner markers are copied
// from the fixture, not inferred from display counters or imported from localStorage.
export function initOrdinaryStorageDraft(path,previous){
 const db=open(path);
 try{
  db.exec(schema);db.exec('BEGIN');
  for(const p of previous.players){
   db.prepare('INSERT INTO ordinary_draft_progress VALUES (?,?,?,?,?,?,?,?,?)').run(p.actorId,p.role,p.points,p.rep,p.wins,p.influence,previous.localWeekly[p.actorId]??null,Object.hasOwn(previous.localWinAwards||{},p.actorId)?1:0,previous.localWeekStart?.[p.actorId]??null);
   for(const threshold of previous.localWinAwards?.[p.actorId]||[])db.prepare('INSERT INTO ordinary_draft_win_award VALUES (?,?)').run(p.actorId,threshold);
  }
  for(const b of previous.settled){
   const winner=previous.localRecognizedWins?.[b]??null;
   insertResult(db,b,null,winner,winner,null);
  }
  for(const e of previous.ledger)insertLedger(db,e);
  db.exec('COMMIT');
 }catch(e){try{db.exec('ROLLBACK')}catch{}throw e;}finally{db.close();}
}
export function readOrdinaryStorageDraft(path){const db=open(path);try{return {snapshot:snapshot(db),results:receipts(db).map(r=>({...r}))};}finally{db.close();}}
// One local transaction obtains the current normalized snapshot, computes once
// with the approved planner, and persists result/progress/ledger together.
// Nothing here is exposed as a client action or used for a real account.
export function settleOrdinaryStorageDraft(path,state,recorded,config){
 const db=open(path);
 try{
  db.exec('BEGIN IMMEDIATE');
  const previous=snapshot(db);
  const plan=recorded==null?planOrdinaryFinishedProgress(state,previous,config):planOrdinaryClosedVoteProgress(state,recorded,previous,config);
  if(plan.kind!=='planned'){db.exec('COMMIT');return {kind:plan.kind,snapshot:previous};}
  const r=plan.result,recognizedOutcome=recorded?.recognizedOutcome??state.recognizedOutcome;
  const winner=recognizedOutcome==='A_WIN'?state.participants.A.id:recognizedOutcome==='B_WIN'?state.participants.B.id:null;
  insertResult(db,r.battleId,recognizedOutcome,winner,r.localRecognizedWins[r.battleId]??null,state.version);
  const deltaPoints=db.prepare('UPDATE ordinary_draft_progress SET points=points+? WHERE actor_id=?');
  const deltaRep=db.prepare('UPDATE ordinary_draft_progress SET rep=rep+? WHERE actor_id=?');
  for(const [i,e] of r.nativeLog.entries()){
   const field=e.currency==='rep'?'rep':'points',update=field==='rep'?deltaRep:deltaPoints;
   if(!isOrdinaryRepEmitter(e.sourceId,e.currency))update.run(-e.amount,e.sourceId);
   update.run(e.amount,e.targetId);
   insertLedger(db,{entryId:`${r.battleId}:${e.reason}:${e.sourceId}:${e.targetId}:${i}`,relatedEvent:r.battleId,source:e.sourceId,receiver:e.targetId,amount:e.amount,reason:e.reason,field});
  }
  // Existing calculation provides complete participant state, including the
  // non-transfer influence conversion. A registered bank's transfer stays.
  const save=db.prepare('UPDATE ordinary_draft_progress SET role=?, points=?, rep=?, wins=?, influence=?, weekly=? WHERE actor_id=?');
  for(const p of r.nativeProgress)save.run(p.role,p.points,p.rep,p.wins,p.influence,r.localWeekly[p.actorId],p.actorId);
  if(r.localWeekStart)for(const [actorId,weekStart] of Object.entries(r.localWeekStart))db.prepare('UPDATE ordinary_draft_progress SET week_start=? WHERE actor_id=?').run(weekStart,actorId);
  for(const [actorId,thresholds] of Object.entries(r.localWinAwards)){
   db.prepare('UPDATE ordinary_draft_progress SET awards_known=1 WHERE actor_id=?').run(actorId);
   db.prepare('DELETE FROM ordinary_draft_win_award WHERE actor_id=?').run(actorId);
   for(const threshold of thresholds)db.prepare('INSERT INTO ordinary_draft_win_award VALUES (?,?)').run(actorId,threshold);
  }
  const saved=snapshot(db);db.exec('COMMIT');return {kind:'saved',snapshot:saved};
 }catch(e){try{db.exec('ROLLBACK')}catch{}throw e;}finally{db.close();}
}
// Separate process for readback of the same fictional local database.
if(process.argv[2]==='read-fixture')console.log(JSON.stringify(readOrdinaryStorageDraft(process.argv[3])));
