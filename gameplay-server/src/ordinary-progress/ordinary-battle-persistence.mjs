// Reusable ordinary battle persistence owner (draft composition only).
// The existing application must supply the ordinary database and configured
// gameplay rules. Native battle statements and recognized outcomes are
// produced by the existing native lifecycle / persisted battle owner.
import { planOrdinaryD1Batch } from './ordinary-d1-batch-plan.mjs';
import {eligibleDailyRep} from './ordinary-daily-rep-utc-draft.mjs';
import { readOrdinaryProgressSnapshot } from './ordinary-progress-store.mjs';
function prepared(db,plan){return plan.steps.map(({sql,args})=>db.prepare(sql).bind(...args));}
async function plan(db,state,recorded,config,paidPersonalRows=null){
 const {snapshot,revision}=await readOrdinaryProgressSnapshot(db,{dailyRepUtcDraft:eligibleDailyRep(state,config)});
 return planOrdinaryD1Batch(state,recorded,snapshot,revision,config,paidPersonalRows);
}

export function createOrdinaryBattlePersistence(db,config,projectAccountingState=async state=>state){
// Execute the exact existing native transition, then verify the recognized
// result inside the same batch before the draft accounting. No new finalizer.
async function runNativeTransition(statement,state){
 if(state.phase!=="final")return statement.run();
 const p=await plan(db,await projectAccountingState(state),null,config);
 if(p.kind!=="planned"){if(eligibleDailyRep(state,config)&&p.kind!=="replayed")throw Error("Ordinary daily REP final plan unavailable");return statement.run();}
 const confirmation=db.prepare(`UPDATE ordinary_draft_revision SET revision=CASE WHEN EXISTS(
   SELECT 1 FROM gameplay_battles WHERE battle_id=? AND phase='final' AND json_extract(state_json,'$.recognizedOutcome')=?
 ) THEN revision ELSE NULL END WHERE singleton=1`).bind(state.battleId,state.recognizedOutcome);
 const timeConfirmation=eligibleDailyRep(state,config)?[db.prepare(`UPDATE ordinary_draft_revision SET revision=CASE WHEN EXISTS(SELECT 1 FROM gameplay_event_outbox WHERE battle_id=? AND event_id=? AND event_type='battle.finalized' AND version=? AND created_at_ms=?) THEN revision ELSE NULL END WHERE singleton=1`).bind(state.battleId,state.battleId+':final',state.version,config.nowMs)]:[];
 const result=await db.batch([statement,confirmation,...timeConfirmation,...prepared(db,p)]);
 return result[0];
}
// Existing closer computes winner; only the actual saved recognized outcome
// after its own closing statement can admit the same draft accounting.
async function runNativeVoteClose(nativeStatements,voteId,winner,paidPersonalRows=null){
 const row=await db.prepare("SELECT b.state_json FROM gameplay_social_votes v JOIN gameplay_battles b ON b.battle_id=v.battle_id WHERE v.vote_id=?").bind(voteId).first();
 if(!row)return db.batch(nativeStatements);
 const state=JSON.parse(row.state_json),outcome=winner==="A"?"A_WIN":"B_WIN";
 const recorded={phase:"final",battleId:state.battleId,version:state.version,recognizedOutcome:outcome};
 const p=await plan(db,await projectAccountingState(state),recorded,config,paidPersonalRows);
 if(p.kind!=="planned"){
  if(paidPersonalRows!==null||eligibleDailyRep(state,config)&&p.kind!=="replayed") throw Error("Ordinary paid vote plan unavailable");
  return db.batch(nativeStatements);
 }
 const confirmation=db.prepare(`UPDATE ordinary_draft_revision SET revision=CASE WHEN EXISTS(
   SELECT 1 FROM gameplay_closed_draw_recognition WHERE battle_id=? AND battle_version=? AND recognized_outcome=?
 ) THEN revision ELSE NULL END WHERE singleton=1`).bind(state.battleId,state.version,outcome);
 const mixed=paidPersonalRows!==null&&!Array.isArray(paidPersonalRows),named=mixed?paidPersonalRows.namedRows:paidPersonalRows;
 const namedConfirmation=named===null?[]:[db.prepare(`UPDATE ordinary_draft_revision SET revision=CASE WHEN
   (SELECT COUNT(*) FROM gameplay_social_npc_ballots WHERE vote_id=?)=? AND
   (SELECT COUNT(*) FROM gameplay_social_npc_ballots n JOIN json_each(?) r
    ON n.fixture_slot=json_extract(r.value,'$.slot') AND n.ordinary_npc_id=json_extract(r.value,'$.npcId') AND n.choice=json_extract(r.value,'$.choice')
    WHERE n.vote_id=?)=? THEN revision ELSE NULL END WHERE singleton=1`).bind(voteId,named.length,JSON.stringify(named),voteId,named.length)];
 if(mixed){
  const viewers=paidPersonalRows.viewerRows;
  namedConfirmation.push(db.prepare(`UPDATE ordinary_draft_revision SET revision=CASE WHEN
    (SELECT COUNT(*) FROM gameplay_social_ballots WHERE vote_id=?)=? AND
    (SELECT COUNT(*) FROM ordinary_draft_viewer_vote_charge c JOIN gameplay_social_ballots b ON b.vote_id=c.vote_id AND b.person_id=c.person_id AND b.choice=c.choice
     JOIN json_each(?) r ON c.person_id=json_extract(r.value,'$.personId') AND c.actor_id=json_extract(r.value,'$.viewerId') AND c.choice=json_extract(r.value,'$.choice') AND c.gross=json_extract(r.value,'$.gross') AND c.participation_rep=json_extract(r.value,'$.participationRep') AND COALESCE(c.plan_version,'legacy')=COALESCE(json_extract(r.value,'$.planVersion'),'legacy')
     WHERE c.vote_id=?)=? THEN revision ELSE NULL END WHERE singleton=1`).bind(voteId,viewers.length,JSON.stringify(viewers),voteId,viewers.length));
 }
 const timeConfirmation=eligibleDailyRep(state,config)?[db.prepare(`UPDATE ordinary_draft_revision SET revision=CASE WHEN EXISTS(SELECT 1 FROM gameplay_social_vote_deadlines WHERE vote_id=? AND status='closed' AND closed_at_ms=?) THEN revision ELSE NULL END WHERE singleton=1`).bind(voteId,config.nowMs)]:[];
 return db.batch([...nativeStatements,confirmation,...namedConfirmation,...timeConfirmation,...prepared(db,p)]);
}
 return Object.freeze({runNativeTransition,runNativeVoteClose});
}
