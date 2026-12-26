-- Disposable ordinary challenge writer. No numbered migration. Supports
-- same-rank ordinary pairs, and explicit local weaker-player outgoing NPC consent only.
-- The old rankless pair, signed session rules and capability writer remain
-- separate and unchanged.
CREATE TABLE ordinary_draft_chat_battle_creates (
  actor_id TEXT NOT NULL REFERENCES ordinary_draft_profile_admission(person_id),
  operation_id TEXT NOT NULL,
  opponent_id TEXT REFERENCES ordinary_draft_profile_admission(person_id),
  battle_id TEXT NOT NULL UNIQUE REFERENCES gameplay_battles(battle_id) DEFERRABLE INITIALLY DEFERRED,
  created_at_ms INTEGER NOT NULL,
  genesis_json TEXT NOT NULL CHECK(json_valid(genesis_json)),
  npc_opponent_id TEXT REFERENCES ordinary_draft_progress(actor_id),
  npc_color TEXT CHECK(npc_color IN ('y','o','r')),
  npc_adjacent_outgoing INTEGER NOT NULL DEFAULT 0 CHECK(npc_adjacent_outgoing IN (0,1)),
  PRIMARY KEY(actor_id,operation_id),
  CHECK(actor_id<>opponent_id),
  CHECK(actor_id<>npc_opponent_id),
  CHECK((opponent_id IS NOT NULL AND npc_opponent_id IS NULL AND npc_color IS NULL AND npc_adjacent_outgoing=0) OR
        (opponent_id IS NULL AND npc_opponent_id IS NOT NULL AND npc_color IS NOT NULL))
);
CREATE TRIGGER ordinary_draft_chat_battle_create
AFTER INSERT ON ordinary_draft_chat_battle_creates
WHEN NEW.opponent_id IS NOT NULL
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM ordinary_draft_profile_admission a
    JOIN ordinary_draft_profile_admission b ON b.person_id=NEW.opponent_id
    JOIN ordinary_draft_progress pa ON pa.actor_id=a.actor_id
    JOIN ordinary_draft_progress pb ON pb.actor_id=b.actor_id
    WHERE a.person_id=NEW.actor_id AND a.territory_id=b.territory_id
      AND pa.role='citizen' AND pb.role='citizen'
      AND ((pa.influence BETWEEN 0 AND 5 AND pb.influence BETWEEN 0 AND 5 AND a.territory_id IN ('pond','yard'))
        OR (pa.influence BETWEEN 6 AND 14 AND pb.influence BETWEEN 6 AND 14 AND a.territory_id IN ('yard','district'))
        OR (pa.influence>=15 AND pb.influence>=15 AND a.territory_id IN ('district','center')))
      AND json_extract(NEW.genesis_json,'$.participants.A.ordinaryColor')=CASE WHEN pa.influence<6 THEN 'y' WHEN pa.influence<15 THEN 'o' ELSE 'r' END
      AND json_extract(NEW.genesis_json,'$.participants.B.ordinaryColor')=CASE WHEN pb.influence<6 THEN 'y' WHEN pb.influence<15 THEN 'o' ELSE 'r' END
      AND json_extract(NEW.genesis_json,'$.participants.A.id')=NEW.actor_id
      AND json_extract(NEW.genesis_json,'$.participants.B.id')=NEW.opponent_id
      AND json_extract(NEW.genesis_json,'$.participants.A.role')='citizen'
      AND json_extract(NEW.genesis_json,'$.participants.B.role')='citizen'
      AND json_extract(NEW.genesis_json,'$.battleId')=NEW.battle_id
  ) THEN RAISE(ABORT,'ORDINARY_EQUAL_PAIR_UNAVAILABLE') END;
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM ordinary_draft_battle_scope s
    JOIN gameplay_battles b ON b.battle_id=s.battle_id
    JOIN gameplay_battle_persons p ON p.battle_id=s.battle_id
    WHERE p.person_id IN (NEW.actor_id,NEW.opponent_id)
      AND b.phase NOT IN ('final','expired')
      AND NOT EXISTS (SELECT 1 FROM gameplay_closed_draw_recognition r WHERE r.battle_id=b.battle_id)
  ) THEN RAISE(ABORT,'ORDINARY_PARTICIPANT_BUSY') END;
  INSERT INTO gameplay_create_battle
    (battle_id,initial_state_json,creation_event_json,trusted_now_ms)
  VALUES (NEW.battle_id,NEW.genesis_json,json_extract(NEW.genesis_json,'$.events[0]'),NEW.created_at_ms);
  INSERT INTO gameplay_battle_persons(battle_id,side,person_id)
    VALUES(NEW.battle_id,'A',NEW.actor_id),(NEW.battle_id,'B',NEW.opponent_id);
  INSERT INTO ordinary_draft_battle_scope(battle_id,territory_id) SELECT NEW.battle_id,territory_id FROM ordinary_draft_profile_admission WHERE person_id=NEW.actor_id;
END;
-- Typed native NPC opponent. It is never a game person or signed member.
-- The same immutable operation receipt owns the native genesis and scope.
CREATE TRIGGER ordinary_draft_npc_battle_create
AFTER INSERT ON ordinary_draft_chat_battle_creates
WHEN NEW.npc_opponent_id IS NOT NULL
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM ordinary_draft_profile_admission a
    JOIN ordinary_draft_progress pa ON pa.actor_id=a.actor_id
    JOIN ordinary_draft_progress pb ON pb.actor_id=NEW.npc_opponent_id
    WHERE a.person_id=NEW.actor_id AND pa.role='citizen' AND pb.role='crowd'
      AND pb.actor_id IN ('npc_weak','npc_sad','npc_meme','npc_rin','npc_troll','npc_hot','npc_yuna','npc_queen','npc_veteran')
      AND ((NEW.npc_adjacent_outgoing=0 AND ((pa.influence BETWEEN 0 AND 5 AND pb.influence BETWEEN 0 AND 5 AND a.territory_id IN ('pond','yard'))
        OR (pa.influence BETWEEN 6 AND 14 AND pb.influence BETWEEN 6 AND 14 AND a.territory_id IN ('yard','district'))
        OR (pa.influence>=15 AND pb.influence>=15 AND a.territory_id IN ('district','center'))))
       OR (NEW.npc_adjacent_outgoing=1 AND ((pa.influence BETWEEN 0 AND 5 AND pb.influence BETWEEN 6 AND 14 AND a.territory_id='yard')
        OR (pa.influence BETWEEN 6 AND 14 AND pb.influence>=15 AND a.territory_id='district'))))
      AND NEW.npc_color=CASE WHEN pb.influence<6 THEN 'y' WHEN pb.influence<15 THEN 'o' ELSE 'r' END
      AND json_extract(NEW.genesis_json,'$.participants.A.ordinaryColor')=CASE WHEN pa.influence<6 THEN 'y' WHEN pa.influence<15 THEN 'o' ELSE 'r' END
      AND json_extract(NEW.genesis_json,'$.participants.A.id')=NEW.actor_id
      AND json_extract(NEW.genesis_json,'$.participants.B.id')=NEW.npc_opponent_id
      AND json_extract(NEW.genesis_json,'$.participants.A.role')='citizen'
      AND json_extract(NEW.genesis_json,'$.participants.B.role')='crowd'
      AND json_type(NEW.genesis_json,'$.participants.B.ordinaryColor') IS NULL
      AND json_extract(NEW.genesis_json,'$.battleId')=NEW.battle_id
  ) THEN RAISE(ABORT,'ORDINARY_NPC_PAIR_UNAVAILABLE') END;
  INSERT INTO gameplay_create_battle
    (battle_id,initial_state_json,creation_event_json,trusted_now_ms)
  VALUES (NEW.battle_id,NEW.genesis_json,json_extract(NEW.genesis_json,'$.events[0]'),NEW.created_at_ms);
  INSERT INTO gameplay_battle_persons(battle_id,side,person_id) VALUES(NEW.battle_id,'A',NEW.actor_id);
  INSERT INTO ordinary_draft_battle_scope(battle_id,territory_id) SELECT NEW.battle_id,territory_id FROM ordinary_draft_profile_admission WHERE person_id=NEW.actor_id;
END;
CREATE TRIGGER ordinary_draft_chat_battle_create_immutable
BEFORE UPDATE ON ordinary_draft_chat_battle_creates
WHEN NEW.actor_id<>OLD.actor_id OR NEW.operation_id<>OLD.operation_id OR NEW.opponent_id IS NOT OLD.opponent_id OR NEW.npc_opponent_id IS NOT OLD.npc_opponent_id OR NEW.npc_color IS NOT OLD.npc_color OR NEW.npc_adjacent_outgoing<>OLD.npc_adjacent_outgoing
  OR NEW.battle_id<>OLD.battle_id OR NEW.created_at_ms<>OLD.created_at_ms OR NEW.genesis_json<>OLD.genesis_json
BEGIN SELECT RAISE(ABORT,'ORDINARY_CREATE_IMMUTABLE'); END;

CREATE TRIGGER ordinary_draft_chat_battle_create_no_delete
BEFORE DELETE ON ordinary_draft_chat_battle_creates
BEGIN SELECT RAISE(ABORT,'ORDINARY_CREATE_IMMUTABLE'); END;
