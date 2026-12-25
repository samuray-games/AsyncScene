// Local composed product fixture ONLY. Explicit registration of a disposable
// fixture DB enables the draft; no configured/live Worker or route uses this.
import { planOrdinaryD1Batch } from './ordinary-d1-batch-plan.mjs';
const fixtures=new WeakMap();
export function registerOrdinaryJointFixture(db,config){fixtures.set(db,config);}
async function read(db){
 const [p,l,r,a,v]=await db.batch([
  db.prepare('SELECT actor_id AS actorId,role,points,rep,wins,influence,weekly,awards_known AS awardsKnown,week_start AS weekStart FROM ordinary_draft_progress ORDER BY rowid'),
  db.prepare('SELECT entry_id AS entryId,source_id AS source,target_id AS receiver,amount,reason,battle_id AS relatedEvent,currency AS field FROM ordinary_draft_ledger ORDER BY sequence'),
  db.prepare('SELECT battle_id AS battleId,citizen_winner_id AS citizenWinnerId FROM ordinary_draft_result ORDER BY sequence'),
  db.prepare('SELECT actor_id AS actorId,threshold FROM ordinary_draft_win_award ORDER BY threshold'),
  db.prepare('SELECT revision FROM ordinary_draft_revision WHERE singleton=1')]);
 const localWeekly={},localWeekStart={},localWinAwards={},localRecognizedWins={};
 for(const row of p.results){if(row.weekly!==null)localWeekly[row.actorId]=row.weekly;if(row.weekStart!==null)localWeekStart[row.actorId]=row.weekStart;if(row.awardsKnown)localWinAwards[row.actorId]=a.results.filter(x=>x.actorId===row.actorId).map(x=>x.threshold);}
 for(const row of r.results)if(row.citizenWinnerId!==null)localRecognizedWins[row.battleId]=row.citizenWinnerId;
 return {revision:v.results[0].revision,snapshot:{players:p.results.map(({weekly,awardsKnown,weekStart,...x})=>x),ledger:l.results,settled:r.results.map(x=>x.battleId),localWeekly,localWeekStart,localWinAwards,localRecognizedWins}};
}
function prepared(db,plan){return plan.steps.map(({sql,args})=>db.prepare(sql).bind(...args));}
async function plan(db,state,recorded){
 const {snapshot,revision}=await read(db);
 return planOrdinaryD1Batch(state,recorded,snapshot,revision,fixtures.get(db));
}
// Execute the exact existing native transition, then verify the recognized
// result inside the same batch before the draft accounting. No new finalizer.
export async function runJointFixtureTransition(db,statement,state){
 if(!fixtures.has(db)||state.phase!=="final")return statement.run();
 const p=await plan(db,state,null);
 if(p.kind!=="planned")return statement.run();
 const confirmation=db.prepare(`UPDATE ordinary_draft_revision SET revision=CASE WHEN EXISTS(
   SELECT 1 FROM gameplay_battles WHERE battle_id=? AND phase='final' AND json_extract(state_json,'$.recognizedOutcome')=?
 ) THEN revision ELSE NULL END WHERE singleton=1`).bind(state.battleId,state.recognizedOutcome);
 const result=await db.batch([statement,confirmation,...prepared(db,p)]);
 return result[0];
}
// Existing closer computes winner; only the actual saved recognized outcome
// after its own closing statement can admit the same draft accounting.
export async function runJointFixtureVoteClose(db,nativeStatements,voteId,winner){
 if(!fixtures.has(db))return db.batch(nativeStatements);
 const row=await db.prepare("SELECT b.state_json FROM gameplay_social_votes v JOIN gameplay_battles b ON b.battle_id=v.battle_id WHERE v.vote_id=?").bind(voteId).first();
 if(!row)return db.batch(nativeStatements);
 const state=JSON.parse(row.state_json),outcome=winner==="A"?"A_WIN":"B_WIN";
 const recorded={phase:"final",battleId:state.battleId,version:state.version,recognizedOutcome:outcome};
 const p=await plan(db,state,recorded);
 if(p.kind!=="planned")return db.batch(nativeStatements);
 const confirmation=db.prepare(`UPDATE ordinary_draft_revision SET revision=CASE WHEN EXISTS(
   SELECT 1 FROM gameplay_closed_draw_recognition WHERE battle_id=? AND battle_version=? AND recognized_outcome=?
 ) THEN revision ELSE NULL END WHERE singleton=1`).bind(state.battleId,state.version,outcome);
 return db.batch([...nativeStatements,confirmation,...prepared(db,p)]);
}
