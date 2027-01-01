// Explicit disposable ordinary fixture only. The existing authenticated
// native eligibility SQL and same signed-effect transaction are reused.
// The current before/after values are trusted game calculations, not payload.
import {ordinaryFixtureNativeBallotSql} from '../../production/signed-spectator-ballot-store.mjs';
import {planOrdinaryVotingRep} from './ordinary-rep-progression.local.mjs';

export async function installOrdinaryRepeatViewerEffect(db){
 const replacements=['NEW.choice','NEW.cast_at_ms','NEW.cast_at_ms','NEW.person_id','NEW.battle_id'];
 let i=0;
 const native=ordinaryFixtureNativeBallotSql().replace(/\?/g,()=>replacements[i++]);
 if(i!==replacements.length)throw Error('existing ballot statement shape changed');
 await db.prepare(`CREATE TRIGGER ordinary_draft_apply_planned_viewer_charge
 AFTER INSERT ON ordinary_draft_viewer_vote_charge WHEN NEW.plan_version='rep-v1'
 BEGIN
   SELECT CASE WHEN NOT EXISTS(
    SELECT 1 FROM ordinary_draft_profile_admission a JOIN ordinary_draft_progress p ON p.actor_id=a.actor_id
    JOIN gameplay_social_votes v ON v.vote_id=NEW.vote_id AND v.battle_id=NEW.battle_id
    JOIN ordinary_draft_battle_scope s ON s.battle_id=v.battle_id
    WHERE a.person_id=NEW.person_id AND p.actor_id=NEW.actor_id AND p.role='citizen'
    AND p.points=NEW.before_points AND p.rep=NEW.before_rep AND p.influence=NEW.before_influence
    AND p.weekly=NEW.before_weekly AND p.week_start=NEW.before_week_start
    AND NEW.gross=CASE WHEN p.points>20 THEN 2 ELSE 1 END AND p.points>=NEW.gross
    AND NEW.after_rep>=0 AND NEW.after_influence>=0 AND NEW.after_weekly>=0 AND NEW.after_week_start>=0
    AND EXISTS(SELECT 1 FROM ordinary_draft_progress WHERE actor_id='sink' AND role='fixture-pool')
   ) THEN RAISE(ABORT,'ORDINARY_VIEWER_PLAN_STALE') END;
   ${native};
   SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'ORDINARY_NATIVE_BALLOT_UNAVAILABLE') END;
   UPDATE ordinary_draft_progress SET points=NEW.before_points-NEW.gross,rep=NEW.after_rep,
    influence=NEW.after_influence,weekly=NEW.after_weekly,week_start=NEW.after_week_start WHERE actor_id=NEW.actor_id;
   SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'ORDINARY_VIEWER_ACCOUNT_MISSING') END;
   UPDATE ordinary_draft_progress SET points=points+NEW.gross WHERE actor_id='sink' AND role='fixture-pool';
   SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'ORDINARY_VIEWER_SINK_MISSING') END;
   UPDATE ordinary_draft_revision SET revision=revision+1 WHERE singleton=1;
   SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'ORDINARY_VIEWER_REVISION_MISSING') END;
 END;`).run();
}

export function createOrdinaryRepeatViewerEffect(db,config){
 return async ({personId,battleId,choice})=>{
  const row=await db.prepare(`SELECT p.actor_id AS actorId,p.points,p.rep,p.influence,p.weekly,p.week_start AS weekStart,v.vote_id AS voteId
   FROM ordinary_draft_profile_admission a JOIN ordinary_draft_progress p ON p.actor_id=a.actor_id
   JOIN gameplay_social_votes v ON v.battle_id=? AND v.status='open'
   JOIN ordinary_draft_battle_scope s ON s.battle_id=v.battle_id
   WHERE a.person_id=? AND p.role='citizen'`).bind(battleId,personId).first();
  if(!row||!Number.isSafeInteger(row.points)||row.points<1||typeof row.voteId!=='string')return null;
  const gross=row.points>20?2:1;if(row.points<gross)return null;
  return trustedNowMs=>{
   const after=planOrdinaryVotingRep(row,1,{...config,nowMs:trustedNowMs});if(!after)return null;
   return db.prepare(`INSERT INTO ordinary_draft_viewer_vote_charge(vote_id,person_id,actor_id,choice,gross,participation_rep,
    plan_version,battle_id,cast_at_ms,before_points,before_rep,before_influence,before_weekly,before_week_start,
    after_rep,after_influence,after_weekly,after_week_start)
    VALUES(?,?,?,?,?,1,'rep-v1',?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(row.voteId,personId,row.actorId,choice,gross,battleId,trustedNowMs,row.points,row.rep,row.influence,row.weekly,row.weekStart,
    after.rep,after.influence,after.weekly,after.weekStart);
  };
 };
}
