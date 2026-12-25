-- Local product proposal only; no numbered or deployed migration.
-- Separate ordinary battle mode is recorded only at the native battle's birth.
CREATE TABLE ordinary_draft_battle_scope (
  battle_id TEXT PRIMARY KEY REFERENCES gameplay_battles(battle_id) ON DELETE RESTRICT,
  territory_id TEXT CHECK(territory_id IS NULL OR territory_id IN ('pond','yard','district','center'))
);
CREATE TRIGGER ordinary_draft_scope_territory_immutable
BEFORE UPDATE ON ordinary_draft_battle_scope
WHEN NEW.battle_id<>OLD.battle_id OR NEW.territory_id IS NOT OLD.territory_id
BEGIN SELECT RAISE(ABORT,'ORDINARY_SCOPE_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_scope_no_delete
BEFORE DELETE ON ordinary_draft_battle_scope
BEGIN SELECT RAISE(ABORT,'ORDINARY_SCOPE_IMMUTABLE'); END;
