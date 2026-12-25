-- Local product proposal only; no numbered or deployed migration.
-- Separate ordinary battle mode is recorded only at the native battle's birth.
CREATE TABLE ordinary_draft_battle_scope (
  battle_id TEXT PRIMARY KEY REFERENCES gameplay_battles(battle_id) ON DELETE RESTRICT
);
