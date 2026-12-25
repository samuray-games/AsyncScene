-- Disposable draft fixture only; not a deployable migration.
-- Preserve all old fixture rows and the existing ballot/close owner.
ALTER TABLE gameplay_social_npc_ballots ADD COLUMN ordinary_npc_id TEXT;
ALTER TABLE gameplay_social_npc_ballots ADD COLUMN ordinary_judge_version TEXT CHECK (ordinary_judge_version IS NULL OR ordinary_judge_version='ordinary_style_v1');
CREATE UNIQUE INDEX ordinary_named_fixture_npc_once
ON gameplay_social_npc_ballots(vote_id,ordinary_npc_id) WHERE ordinary_npc_id IS NOT NULL;
CREATE TRIGGER ordinary_named_fixture_pair
BEFORE INSERT ON gameplay_social_npc_ballots
WHEN (NEW.ordinary_npc_id IS NULL) != (NEW.ordinary_judge_version IS NULL)
BEGIN SELECT RAISE(ABORT,'ORDINARY_NAMED_FIXTURE_PAIR_REQUIRED'); END;
