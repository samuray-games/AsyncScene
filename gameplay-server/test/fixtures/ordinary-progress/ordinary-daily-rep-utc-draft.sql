-- Explicit disposable fixture only, not a numbered migration.
CREATE TABLE ordinary_draft_daily_rep_attempt (
  actor_id TEXT NOT NULL REFERENCES ordinary_draft_progress(actor_id),
  day_key TEXT NOT NULL,
  battle_id TEXT NOT NULL UNIQUE REFERENCES ordinary_draft_result(battle_id),
  completed_at_ms INTEGER NOT NULL,
  gross_rep INTEGER NOT NULL CHECK (gross_rep IN (0,1)),
  PRIMARY KEY(actor_id,day_key)
);
CREATE TRIGGER ordinary_draft_daily_rep_attempt_immutable_update
BEFORE UPDATE ON ordinary_draft_daily_rep_attempt BEGIN SELECT RAISE(ABORT,'DAILY_REP_ATTEMPT_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_daily_rep_attempt_immutable_delete
BEFORE DELETE ON ordinary_draft_daily_rep_attempt BEGIN SELECT RAISE(ABORT,'DAILY_REP_ATTEMPT_IMMUTABLE'); END;
