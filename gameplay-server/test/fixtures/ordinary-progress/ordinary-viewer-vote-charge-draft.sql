-- Disposable ordinary draft only. A native signed ballot and its ordinary
-- charge commit together. The receipt is a pending pre-final accounting fact,
-- not a second completed-battle journal or a production migration.
CREATE TABLE ordinary_draft_viewer_vote_charge (
  vote_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES ordinary_draft_progress(actor_id),
  choice TEXT NOT NULL CHECK(choice IN ('A','B')),
  gross INTEGER NOT NULL CHECK(gross IN (1,2)),
  participation_rep INTEGER NOT NULL CHECK(participation_rep=1),
  plan_version TEXT CHECK(plan_version IS NULL OR plan_version='rep-v1'),
  battle_id TEXT,
  cast_at_ms INTEGER,
  before_points INTEGER,
  before_rep INTEGER,
  before_influence INTEGER,
  before_weekly INTEGER,
  before_week_start INTEGER,
  after_rep INTEGER,
  after_influence INTEGER,
  after_weekly INTEGER,
  after_week_start INTEGER,
  PRIMARY KEY(vote_id,person_id),
  UNIQUE(vote_id),
  FOREIGN KEY(vote_id,person_id) REFERENCES gameplay_social_ballots(vote_id,person_id) DEFERRABLE INITIALLY DEFERRED
);
CREATE TRIGGER ordinary_draft_viewer_vote_charge_immutable
BEFORE UPDATE ON ordinary_draft_viewer_vote_charge
BEGIN SELECT RAISE(ABORT,'ORDINARY_VOTE_CHARGE_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_viewer_vote_charge_no_delete
BEFORE DELETE ON ordinary_draft_viewer_vote_charge
BEGIN SELECT RAISE(ABORT,'ORDINARY_VOTE_CHARGE_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_charge_native_viewer_ballot
AFTER INSERT ON gameplay_social_ballots
WHEN EXISTS(SELECT 1 FROM gameplay_social_votes v
 JOIN ordinary_draft_battle_scope s ON s.battle_id=v.battle_id
 WHERE v.vote_id=NEW.vote_id)
 AND NOT EXISTS(SELECT 1 FROM ordinary_draft_viewer_vote_charge q WHERE q.vote_id=NEW.vote_id AND q.person_id=NEW.person_id)
BEGIN
 -- Native ballot admission/uniqueness remains owned by the existing route.
 -- Only an admitted ordinary viewer with the existing price can pay.
 INSERT INTO ordinary_draft_viewer_vote_charge(vote_id,person_id,actor_id,choice,gross,participation_rep)
 SELECT NEW.vote_id,NEW.person_id,p.actor_id,NEW.choice,CASE WHEN p.points>20 THEN 2 ELSE 1 END,1
 FROM ordinary_draft_profile_admission a JOIN ordinary_draft_progress p ON p.actor_id=a.actor_id
 WHERE a.person_id=NEW.person_id AND p.role='citizen'
   -- This first proof is one newly admitted viewer only. Arbitrary/repeated
   -- REP-to-influence conversion and week normalization need the shared owner
   -- before this fixture scope may admit an established viewer.
   AND p.rep=0 AND p.influence=0 AND p.weekly=0 AND p.week_start=0
   AND NOT EXISTS(SELECT 1 FROM ordinary_draft_viewer_vote_charge q WHERE q.actor_id=p.actor_id OR q.vote_id=NEW.vote_id)
   AND p.points>=CASE WHEN p.points>20 THEN 2 ELSE 1 END
   AND EXISTS(SELECT 1 FROM ordinary_draft_progress WHERE actor_id='sink' AND role='fixture-pool');
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'ORDINARY_VIEWER_PAYMENT_UNAVAILABLE') END;
 UPDATE ordinary_draft_progress SET points=points-(SELECT gross FROM ordinary_draft_viewer_vote_charge WHERE vote_id=NEW.vote_id AND person_id=NEW.person_id),
 rep=rep+1 WHERE actor_id=(SELECT actor_id FROM ordinary_draft_viewer_vote_charge WHERE vote_id=NEW.vote_id AND person_id=NEW.person_id);
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'ORDINARY_VIEWER_ACCOUNT_MISSING') END;
 UPDATE ordinary_draft_progress SET points=points+(SELECT gross FROM ordinary_draft_viewer_vote_charge WHERE vote_id=NEW.vote_id AND person_id=NEW.person_id) WHERE actor_id='sink' AND role='fixture-pool';
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'ORDINARY_VIEWER_SINK_MISSING') END;
 UPDATE ordinary_draft_revision SET revision=revision+1 WHERE singleton=1;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'ORDINARY_VIEWER_REVISION_MISSING') END;
END;
