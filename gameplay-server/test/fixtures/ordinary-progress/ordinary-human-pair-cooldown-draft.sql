-- Optional disposable ordinary gameplay rule; existing immutable create receipt.
-- AFTER INSERT only: a replay of the same receipt is not a new encounter.
CREATE TRIGGER ordinary_draft_human_pair_cooldown
AFTER INSERT ON ordinary_draft_chat_battle_creates
WHEN NEW.opponent_id IS NOT NULL
BEGIN
 SELECT CASE WHEN EXISTS (
  SELECT 1 FROM ordinary_draft_chat_battle_creates old
  WHERE old.battle_id<>NEW.battle_id AND old.opponent_id IS NOT NULL
   AND ((old.actor_id=NEW.actor_id AND old.opponent_id=NEW.opponent_id)
     OR (old.actor_id=NEW.opponent_id AND old.opponent_id=NEW.actor_id))
   AND NEW.created_at_ms-old.created_at_ms<180000
 ) THEN RAISE(ABORT,'ORDINARY_HUMAN_PAIR_COOLDOWN') END;
END;
