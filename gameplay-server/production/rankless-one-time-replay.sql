-- Opt-in replay for one named completed pilot battle. This migration grants no replay.
-- Apply the trigger swap together with the empty permit table and eligibility view.
CREATE TABLE gameplay_rankless_replay_permit (
  singleton INTEGER PRIMARY KEY CHECK (singleton=1),
  completed_battle_id TEXT NOT NULL UNIQUE
    REFERENCES gameplay_chat_battle_creates(battle_id) ON DELETE RESTRICT
);

CREATE VIEW gameplay_rankless_replay_ready AS
SELECT r.completed_battle_id, c.actor_id, c.opponent_id
FROM gameplay_rankless_replay_permit r
JOIN gameplay_chat_battle_creates c ON c.battle_id=r.completed_battle_id
JOIN gameplay_battles b ON b.battle_id=c.battle_id
WHERE r.singleton=1 AND b.phase IN ('revealed','final')
  AND json_extract(b.state_json,'$.mechanicalOutcome') IN ('A_WIN','B_WIN')
  AND json_extract(b.state_json,'$.socialVoteTrigger')='NONE'
  AND json_extract(b.state_json,'$.socialOutcome')='NONE'
  AND NOT EXISTS (SELECT 1 FROM gameplay_social_votes v WHERE v.battle_id=b.battle_id);

DROP TRIGGER trg_gameplay_chat_battle_create;
CREATE TRIGGER trg_gameplay_chat_battle_create
AFTER INSERT ON gameplay_chat_battle_creates
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM gameplay_owner_battle_pair p
    JOIN gameplay_identity_actor_security a ON a.person_id = p.a_person
    JOIN gameplay_identity_actor_security b ON b.person_id = p.b_person
    WHERE p.singleton = 1
      AND a.revoked_at_ms IS NULL AND b.revoked_at_ms IS NULL
      AND a.actor_epoch = p.a_epoch AND b.actor_epoch = p.b_epoch
      AND a.session_epoch = p.a_session_epoch AND b.session_epoch = p.b_session_epoch
      AND json_extract(NEW.genesis_json,'$.participants.A.id') = NEW.actor_id
      AND json_extract(NEW.genesis_json,'$.participants.B.id') = NEW.opponent_id
      AND ((p.a_person = NEW.actor_id AND p.b_person = NEW.opponent_id
            AND p.a_role = json_extract(NEW.genesis_json,'$.participants.A.role')
            AND p.b_role = json_extract(NEW.genesis_json,'$.participants.B.role'))
        OR (p.b_person = NEW.actor_id AND p.a_person = NEW.opponent_id
            AND p.b_role = json_extract(NEW.genesis_json,'$.participants.A.role')
            AND p.a_role = json_extract(NEW.genesis_json,'$.participants.B.role')))
  ) THEN RAISE(ABORT,'CHAT_PAIR_NOT_CONFIRMED') END;

  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM gameplay_chat_battle_creates prior WHERE prior.battle_id<>NEW.battle_id
      AND ((prior.actor_id=NEW.actor_id AND prior.opponent_id=NEW.opponent_id)
        OR (prior.actor_id=NEW.opponent_id AND prior.opponent_id=NEW.actor_id))
  ) AND NOT EXISTS (
    SELECT 1 FROM gameplay_rankless_replay_ready permit
    WHERE ((permit.actor_id=NEW.actor_id AND permit.opponent_id=NEW.opponent_id)
        OR (permit.actor_id=NEW.opponent_id AND permit.opponent_id=NEW.actor_id))
      AND permit.completed_battle_id<>NEW.battle_id
      AND 1=(SELECT COUNT(*) FROM gameplay_chat_battle_creates prior
        WHERE prior.battle_id<>NEW.battle_id
          AND ((prior.actor_id=NEW.actor_id AND prior.opponent_id=NEW.opponent_id)
            OR (prior.actor_id=NEW.opponent_id AND prior.opponent_id=NEW.actor_id)))
  ) THEN RAISE(ABORT,'RANKLESS_FIRST_BATTLE_ALREADY_USED') END;
  INSERT INTO gameplay_create_battle (battle_id, initial_state_json, creation_event_json, trusted_now_ms)
  VALUES (NEW.battle_id, NEW.genesis_json,
    json_extract(NEW.genesis_json,'$.events[0]'), NEW.created_at_ms);
  INSERT INTO gameplay_battle_persons (battle_id, side, person_id)
  VALUES (NEW.battle_id, 'A', NEW.actor_id), (NEW.battle_id, 'B', NEW.opponent_id);
END;
