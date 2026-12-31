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
  npc_incoming INTEGER NOT NULL DEFAULT 0 CHECK(npc_incoming IN (0,1)),
  PRIMARY KEY(actor_id,operation_id),
  CHECK(actor_id<>opponent_id),
  CHECK(actor_id<>npc_opponent_id),
  CHECK(npc_incoming=0 OR (npc_opponent_id IS NOT NULL AND npc_adjacent_outgoing=0 AND operation_id LIKE 'npc-incoming/%')),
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
  SELECT CASE WHEN NEW.npc_incoming=1 AND NOT EXISTS (
    SELECT 1 FROM ordinary_draft_npc_initiative_receipt i WHERE i.actor_id=NEW.actor_id AND i.operation_id=NEW.operation_id
      AND i.kind='created' AND i.battle_id=NEW.battle_id AND i.npc_id=NEW.npc_opponent_id AND i.npc_color=NEW.npc_color
      AND i.checked_at_ms=NEW.created_at_ms AND i.genesis_json=NEW.genesis_json)
    THEN RAISE(ABORT,'ORDINARY_NPC_INCOMING_RECEIPT_REQUIRED') END;
  -- Incoming only: the same citizen's server-clock check and create are one batch.
  SELECT CASE WHEN NEW.npc_incoming=1 AND EXISTS (SELECT 1 FROM ordinary_draft_profile_admission a WHERE a.person_id=NEW.actor_id AND a.last_npc_initiative_check_at_ms IS NOT NULL AND NEW.created_at_ms-a.last_npc_initiative_check_at_ms<25000)
    THEN RAISE(ABORT,'ORDINARY_NPC_INCOMING_CHECK_COOLDOWN') END;
  -- Incoming only: actual server clock, immutable typed receipt and existing pair cooldown.
  SELECT CASE WHEN NEW.npc_incoming=1 AND EXISTS (
    SELECT 1 FROM ordinary_draft_chat_battle_creates old WHERE old.actor_id=NEW.actor_id AND old.battle_id<>NEW.battle_id
      AND ((old.npc_incoming=1 AND NEW.created_at_ms-old.created_at_ms<25000)
        OR (old.npc_opponent_id=NEW.npc_opponent_id AND NEW.created_at_ms-old.created_at_ms<180000)))
    THEN RAISE(ABORT,'ORDINARY_NPC_INCOMING_COOLDOWN') END;
  SELECT CASE WHEN NEW.npc_incoming=1 AND NOT EXISTS (
    SELECT 1 FROM ordinary_draft_profile_admission a JOIN ordinary_draft_progress pa ON pa.actor_id=a.actor_id
    JOIN ordinary_draft_progress pb ON pb.actor_id=NEW.npc_opponent_id
    WHERE a.person_id=NEW.actor_id AND (pb.points>0 OR pa.points=0))
    THEN RAISE(ABORT,'ORDINARY_NPC_INCOMING_FUNDS') END;
  UPDATE ordinary_draft_profile_admission SET last_npc_initiative_check_at_ms=NEW.created_at_ms WHERE person_id=NEW.actor_id AND NEW.npc_incoming=1;
  INSERT INTO gameplay_create_battle
    (battle_id,initial_state_json,creation_event_json,trusted_now_ms)
  VALUES (NEW.battle_id,NEW.genesis_json,json_extract(NEW.genesis_json,'$.events[0]'),NEW.created_at_ms);
  INSERT INTO gameplay_battle_persons(battle_id,side,person_id) VALUES(NEW.battle_id,'A',NEW.actor_id);
  INSERT INTO ordinary_draft_battle_scope(battle_id,territory_id) SELECT NEW.battle_id,territory_id FROM ordinary_draft_profile_admission WHERE person_id=NEW.actor_id;
END;
CREATE TRIGGER ordinary_draft_chat_battle_create_immutable
BEFORE UPDATE ON ordinary_draft_chat_battle_creates
WHEN NEW.actor_id<>OLD.actor_id OR NEW.operation_id<>OLD.operation_id OR NEW.opponent_id IS NOT OLD.opponent_id OR NEW.npc_opponent_id IS NOT OLD.npc_opponent_id OR NEW.npc_color IS NOT OLD.npc_color OR NEW.npc_adjacent_outgoing<>OLD.npc_adjacent_outgoing OR NEW.npc_incoming<>OLD.npc_incoming
  OR NEW.battle_id<>OLD.battle_id OR NEW.created_at_ms<>OLD.created_at_ms OR NEW.genesis_json<>OLD.genesis_json
BEGIN SELECT RAISE(ABORT,'ORDINARY_CREATE_IMMUTABLE'); END;

CREATE TRIGGER ordinary_draft_chat_battle_create_no_delete
BEFORE DELETE ON ordinary_draft_chat_battle_creates
BEGIN SELECT RAISE(ABORT,'ORDINARY_CREATE_IMMUTABLE'); END;


-- One durable reply for every accepted initiative tick, including a skip.
-- This is part of the existing fictional create transaction, not a new scheduler.
CREATE TABLE ordinary_draft_npc_initiative_receipt(
 actor_id TEXT NOT NULL REFERENCES ordinary_draft_profile_admission(person_id),
 operation_id TEXT NOT NULL CHECK(operation_id LIKE 'npc-incoming/%'),
 checked_at_ms INTEGER NOT NULL CHECK(checked_at_ms>=0),
 kind TEXT NOT NULL CHECK(kind IN ('skipped','created')),
 battle_id TEXT UNIQUE REFERENCES gameplay_battles(battle_id) DEFERRABLE INITIALLY DEFERRED,
 npc_id TEXT REFERENCES ordinary_draft_progress(actor_id),
 npc_color TEXT CHECK(npc_color IN ('y','o','r')),
 genesis_json TEXT CHECK(genesis_json IS NULL OR json_valid(genesis_json)),
 PRIMARY KEY(actor_id,operation_id),
 CHECK((kind='skipped' AND battle_id IS NULL AND npc_id IS NULL AND npc_color IS NULL AND genesis_json IS NULL)
       OR (kind='created' AND battle_id IS NOT NULL AND npc_id IS NOT NULL AND npc_color IS NOT NULL AND genesis_json IS NOT NULL))
);
CREATE TRIGGER ordinary_draft_npc_initiative_receipt_create
AFTER INSERT ON ordinary_draft_npc_initiative_receipt
WHEN NEW.kind='created'
BEGIN
 INSERT INTO ordinary_draft_chat_battle_creates(actor_id,operation_id,npc_opponent_id,npc_color,battle_id,created_at_ms,genesis_json,npc_incoming)
 VALUES(NEW.actor_id,NEW.operation_id,NEW.npc_id,NEW.npc_color,NEW.battle_id,NEW.checked_at_ms,NEW.genesis_json,1);
END;
CREATE TRIGGER ordinary_draft_npc_initiative_receipt_skip
AFTER INSERT ON ordinary_draft_npc_initiative_receipt
WHEN NEW.kind='skipped'
BEGIN
 UPDATE ordinary_draft_profile_admission SET last_npc_initiative_check_at_ms=NEW.checked_at_ms
 WHERE person_id=NEW.actor_id AND (last_npc_initiative_check_at_ms IS NULL OR NEW.checked_at_ms-last_npc_initiative_check_at_ms>=25000);
END;
CREATE TRIGGER ordinary_draft_npc_initiative_receipt_immutable
BEFORE UPDATE ON ordinary_draft_npc_initiative_receipt
WHEN NEW.actor_id<>OLD.actor_id OR NEW.operation_id<>OLD.operation_id OR NEW.checked_at_ms<>OLD.checked_at_ms
 OR NEW.kind<>OLD.kind OR NEW.battle_id IS NOT OLD.battle_id OR NEW.npc_id IS NOT OLD.npc_id OR NEW.npc_color IS NOT OLD.npc_color
 OR NEW.genesis_json IS NOT OLD.genesis_json
BEGIN SELECT RAISE(ABORT,'ORDINARY_NPC_INITIATIVE_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_npc_initiative_receipt_no_delete
BEFORE DELETE ON ordinary_draft_npc_initiative_receipt
BEGIN SELECT RAISE(ABORT,'ORDINARY_NPC_INITIATIVE_IMMUTABLE'); END;

-- R233 candidate (draft schema only): an incoming ordinary NPC catalog may
-- be inserted/sealed only while the persisted battle deadline is still future.
-- Database UTC time is checked inside each native write. Other catalog routes
-- retain their existing guards, and already sealed recovery does not write here.

CREATE TRIGGER trg_ordinary_incoming_npc_catalog_deadline_insert
BEFORE INSERT ON gameplay_battle_text_catalogs
WHEN NEW.catalog_version='ordinary-chat-existing-lines-v1'
 AND EXISTS (
   SELECT 1 FROM ordinary_draft_chat_battle_creates c
   WHERE c.battle_id=NEW.battle_id AND c.npc_incoming=1)
 AND NOT EXISTS (
   SELECT 1 FROM gameplay_battles b WHERE b.battle_id=NEW.battle_id
     AND json_type(b.state_json,'$.deadlineAt')='integer'
     AND json_extract(b.state_json,'$.deadlineAt') >
       CAST(strftime('%s','now') AS INTEGER)*1000+
       CAST(substr(strftime('%f','now'),4,3) AS INTEGER))
BEGIN
  SELECT RAISE(ABORT,'TEXT_CATALOG_TOO_LATE');
END;

CREATE TRIGGER trg_ordinary_incoming_npc_catalog_deadline_update
BEFORE UPDATE ON gameplay_battle_text_catalogs
WHEN NEW.catalog_version='ordinary-chat-existing-lines-v1'
 AND OLD.sealed=0 AND NEW.sealed=1 AND EXISTS (
   SELECT 1 FROM ordinary_draft_chat_battle_creates c
   WHERE c.battle_id=NEW.battle_id AND c.npc_incoming=1)
 AND NOT EXISTS (
   SELECT 1 FROM gameplay_battles b WHERE b.battle_id=NEW.battle_id
     AND json_type(b.state_json,'$.deadlineAt')='integer'
     AND json_extract(b.state_json,'$.deadlineAt') >
       CAST(strftime('%s','now') AS INTEGER)*1000+
       CAST(substr(strftime('%f','now'),4,3) AS INTEGER))
BEGIN
  SELECT RAISE(ABORT,'TEXT_CATALOG_TOO_LATE');
END;
