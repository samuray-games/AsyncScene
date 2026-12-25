-- Disposable fixture proposal ONLY, not a numbered migration or production
-- permission change. Exact existing DRAW recognition path is preserved.
-- The existing ordinary local rule sends any actual word edit to the crowd,
-- including decisive mechanical results. The same confirmed majority is
-- used only in an explicitly scoped ordinary battle. No new outcome writer/table.
DROP TRIGGER gameplay_closed_draw_recognition_insert_guard;
DROP TRIGGER gameplay_save_closed_draw_recognition;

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
     AND ((json_extract(b.state_json,'$.mechanicalOutcome')='DRAW' AND json_extract(b.state_json,'$.socialVoteTrigger')='DRAW')
       OR (((json_extract(b.state_json,'$.mechanicalOutcome')='DRAW' AND json_extract(b.state_json,'$.socialVoteTrigger')='BOTH' AND v.trigger_reason='BOTH')
          OR (json_extract(b.state_json,'$.mechanicalOutcome') IN ('A_WIN','B_WIN') AND json_extract(b.state_json,'$.socialVoteTrigger')='AUTHORED_TEXT' AND v.trigger_reason='AUTHORED_TEXT'))
           AND EXISTS (SELECT 1 FROM ordinary_draft_battle_scope s WHERE s.battle_id=b.battle_id)
           AND (SELECT COUNT(*) FROM gameplay_battle_text_commits t WHERE t.battle_id=b.battle_id)=2
           AND EXISTS (SELECT 1 FROM gameplay_battle_text_commits t WHERE t.battle_id=b.battle_id
                         AND (t.attack_words_edited=1 OR t.defense_words_edited=1))))
     AND json_extract(b.state_json,'$.recognizedOutcome')='PENDING'
     AND NEW.recognized_outcome=CASE d.final_choice WHEN 'A' THEN 'A_WIN' WHEN 'B' THEN 'B_WIN' END
     AND NEW.social_outcome=CASE d.final_choice WHEN 'A' THEN 'A_SUPPORT' WHEN 'B' THEN 'B_SUPPORT' END
 )
BEGIN
  SELECT RAISE(ABORT,'DRAW_RECOGNITION_INVALID_OR_ALREADY_SAVED');
END;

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
    AND ((json_extract(b.state_json,'$.mechanicalOutcome')='DRAW' AND json_extract(b.state_json,'$.socialVoteTrigger')='DRAW')
       OR (((json_extract(b.state_json,'$.mechanicalOutcome')='DRAW' AND json_extract(b.state_json,'$.socialVoteTrigger')='BOTH' AND v.trigger_reason='BOTH')
          OR (json_extract(b.state_json,'$.mechanicalOutcome') IN ('A_WIN','B_WIN') AND json_extract(b.state_json,'$.socialVoteTrigger')='AUTHORED_TEXT' AND v.trigger_reason='AUTHORED_TEXT'))
           AND EXISTS (SELECT 1 FROM ordinary_draft_battle_scope s WHERE s.battle_id=b.battle_id)
           AND (SELECT COUNT(*) FROM gameplay_battle_text_commits t WHERE t.battle_id=b.battle_id)=2
           AND EXISTS (SELECT 1 FROM gameplay_battle_text_commits t WHERE t.battle_id=b.battle_id
                         AND (t.attack_words_edited=1 OR t.defense_words_edited=1))))
    AND json_extract(b.state_json,'$.recognizedOutcome')='PENDING';
END;
