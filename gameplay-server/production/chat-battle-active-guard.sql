-- Ordinary chat only. Keep the existing player binding table; a finalized
-- result may be stored separately while the underlying battle stays revealed.
CREATE TRIGGER trg_gameplay_chat_battle_one_active
BEFORE INSERT ON gameplay_battle_persons
WHEN EXISTS (SELECT 1 FROM gameplay_chat_battle_creates WHERE battle_id=NEW.battle_id)
AND EXISTS (
  SELECT 1
  FROM gameplay_battle_persons p
  JOIN gameplay_battles b ON b.battle_id=p.battle_id
  WHERE p.person_id=NEW.person_id AND p.battle_id<>NEW.battle_id
    AND b.phase NOT IN ('final','expired')
    AND (b.phase<>'revealed' OR (
      COALESCE(json_extract(b.state_json,'$.socialOutcome'),'PENDING')='PENDING'
      AND NOT EXISTS (
        SELECT 1 FROM gameplay_closed_draw_recognition x
        WHERE x.battle_id=b.battle_id AND x.battle_version=b.version
      )
    ))
)
BEGIN SELECT RAISE(ABORT,'RESERVATION_CONFLICT'); END;
