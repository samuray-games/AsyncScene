-- Disposable ordinary-profile fixture only; not a deployment migration.
-- One record supplies the separate profile name/identity. The wallet remains
-- in the existing canonical progress store. The initial write and revision
-- advance together with the existing signed-effect transaction.
CREATE TABLE ordinary_draft_profile_admission (
  person_id TEXT PRIMARY KEY REFERENCES gameplay_persons(person_id),
  actor_id TEXT NOT NULL UNIQUE CHECK(actor_id='ordinary-network-'||person_id),
  display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 1 AND 48),
  territory_id TEXT NOT NULL DEFAULT 'pond' CHECK(territory_id IN ('pond','yard','district','center')),
  last_npc_initiative_check_at_ms INTEGER CHECK(last_npc_initiative_check_at_ms IS NULL OR last_npc_initiative_check_at_ms>=0)
);
CREATE TRIGGER ordinary_draft_profile_admit
AFTER INSERT ON ordinary_draft_profile_admission
BEGIN
  INSERT INTO ordinary_draft_progress
    (actor_id,role,points,rep,wins,influence,weekly,awards_known,week_start)
  VALUES (NEW.actor_id,'citizen',10,0,0,0,0,1,0);
  UPDATE ordinary_draft_revision SET revision=revision+1 WHERE singleton=1;
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'ORDINARY_PROFILE_REVISION_MISSING') END;
END;
CREATE TRIGGER ordinary_draft_profile_immutable
BEFORE UPDATE ON ordinary_draft_profile_admission
WHEN NEW.person_id<>OLD.person_id OR NEW.actor_id<>OLD.actor_id OR NEW.display_name<>OLD.display_name
BEGIN SELECT RAISE(ABORT,'ORDINARY_PROFILE_ADMISSION_IMMUTABLE'); END;

CREATE TRIGGER ordinary_draft_npc_initiative_clock_monotonic
BEFORE UPDATE ON ordinary_draft_profile_admission
WHEN OLD.last_npc_initiative_check_at_ms IS NOT NULL AND (NEW.last_npc_initiative_check_at_ms IS NULL OR NEW.last_npc_initiative_check_at_ms<OLD.last_npc_initiative_check_at_ms)
BEGIN SELECT RAISE(ABORT,'ORDINARY_NPC_INITIATIVE_CLOCK_REGRESSION'); END;
