-- One official recognition per battle. Install only with the approved 05B
-- closure schema. This does not read individual ballots or determine a majority.
CREATE TABLE gameplay_closed_draw_recognition (
  battle_id TEXT NOT NULL PRIMARY KEY REFERENCES gameplay_battles(battle_id) ON DELETE RESTRICT,
  vote_id TEXT NOT NULL UNIQUE REFERENCES gameplay_social_vote_deadlines(vote_id) ON DELETE RESTRICT,
  battle_version INTEGER NOT NULL CHECK(typeof(battle_version)='integer' AND battle_version >= 0),
  recognized_outcome TEXT NOT NULL CHECK(recognized_outcome IN ('A_WIN','B_WIN')),
  social_outcome TEXT NOT NULL CHECK(social_outcome IN ('A_SUPPORT','B_SUPPORT'))
);

CREATE TRIGGER gameplay_closed_draw_recognition_insert_guard
BEFORE INSERT ON gameplay_closed_draw_recognition
WHEN EXISTS (SELECT 1 FROM gameplay_closed_draw_recognition
             WHERE battle_id=NEW.battle_id OR vote_id=NEW.vote_id)
 OR NOT EXISTS (
   SELECT 1 FROM gameplay_social_vote_deadlines d
   JOIN gameplay_social_votes v ON v.vote_id=d.vote_id
   JOIN gameplay_battles b ON b.battle_id=v.battle_id
   WHERE d.vote_id=NEW.vote_id AND v.battle_id=NEW.battle_id
     AND d.status='closed' AND b.version=NEW.battle_version
     AND b.phase='revealed'
     AND json_extract(b.state_json,'$.mechanicalOutcome')='DRAW'
     AND json_extract(b.state_json,'$.socialVoteTrigger')='DRAW'
     AND json_extract(b.state_json,'$.recognizedOutcome')='PENDING'
     AND NEW.recognized_outcome=CASE d.final_choice WHEN 'A' THEN 'A_WIN' WHEN 'B' THEN 'B_WIN' END
     AND NEW.social_outcome=CASE d.final_choice WHEN 'A' THEN 'A_SUPPORT' WHEN 'B' THEN 'B_SUPPORT' END
 )
BEGIN
  SELECT RAISE(ABORT,'DRAW_RECOGNITION_INVALID_OR_ALREADY_SAVED');
END;

CREATE TRIGGER gameplay_closed_draw_recognition_no_update
BEFORE UPDATE ON gameplay_closed_draw_recognition
BEGIN SELECT RAISE(ABORT,'DRAW_RECOGNITION_IMMUTABLE'); END;

CREATE TRIGGER gameplay_closed_draw_recognition_no_delete
BEFORE DELETE ON gameplay_closed_draw_recognition
BEGIN SELECT RAISE(ABORT,'DRAW_RECOGNITION_IMMUTABLE'); END;

-- This runs inside the existing close transaction, so the server cannot
-- commit a DRAW vote close without also committing its official recognition.
CREATE TRIGGER gameplay_save_closed_draw_recognition
AFTER UPDATE OF status ON gameplay_social_vote_deadlines
WHEN OLD.status='open' AND NEW.status='closed'
BEGIN
  INSERT INTO gameplay_closed_draw_recognition
    (battle_id,vote_id,battle_version,recognized_outcome,social_outcome)
  SELECT b.battle_id,NEW.vote_id,b.version,
         CASE NEW.final_choice WHEN 'A' THEN 'A_WIN' WHEN 'B' THEN 'B_WIN' END,
         CASE NEW.final_choice WHEN 'A' THEN 'A_SUPPORT' WHEN 'B' THEN 'B_SUPPORT' END
  FROM gameplay_social_votes v JOIN gameplay_battles b ON b.battle_id=v.battle_id
  WHERE v.vote_id=NEW.vote_id AND b.phase='revealed'
    AND json_extract(b.state_json,'$.mechanicalOutcome')='DRAW'
    AND json_extract(b.state_json,'$.socialVoteTrigger')='DRAW'
    AND json_extract(b.state_json,'$.recognizedOutcome')='PENDING';
END;
