-- Isolated typed ordinary NPC ready action. Not a numbered migration, not
-- installed on the production Worker. No human session or bearer is issued
-- to the NPC; the existing catalog and native text row own the result.
ALTER TABLE gameplay_battle_text_commits ADD COLUMN ordinary_npc_id TEXT;
CREATE TABLE ordinary_draft_npc_ready_effect (
 battle_id TEXT PRIMARY KEY,
 npc_id TEXT NOT NULL,
 expected_version INTEGER NOT NULL,
 command_id TEXT NOT NULL,
 fingerprint TEXT NOT NULL,
 receipt_code TEXT NOT NULL,
 receipt_event_ids_json TEXT NOT NULL CHECK(json_valid(receipt_event_ids_json)),
 next_state_json TEXT NOT NULL CHECK(json_valid(next_state_json)),
 events_json TEXT NOT NULL CHECK(json_valid(events_json)),
 trusted_now_ms INTEGER NOT NULL,
 attack_offer_id TEXT NOT NULL,
 defense_offer_id TEXT NOT NULL
);
DROP TRIGGER trg_gameplay_text_commit_guard;
CREATE TRIGGER trg_gameplay_text_commit_guard
BEFORE INSERT ON gameplay_battle_text_commits
BEGIN
  -- Ordered checks preserve the Worker CAS retry contract even with INSERT OR REPLACE.
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM gameplay_battles b WHERE b.battle_id=NEW.battle_id
      AND b.version<>NEW.expected_version
  ) THEN RAISE(ABORT,'VERSION_CONFLICT') END;

  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM gameplay_battle_text_commits prior
    WHERE prior.battle_id=NEW.battle_id AND prior.side=NEW.side
  ) THEN RAISE(ABORT,'TEXT_COMMIT_IMMUTABLE') END;

  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM gameplay_battles b
    JOIN gameplay_battle_capabilities cap ON cap.battle_id=b.battle_id AND cap.side=NEW.side
    WHERE b.battle_id=NEW.battle_id AND cap.status='active'
      AND cap.generation=NEW.capability_generation
      AND cap.token_sha256=NEW.capability_token_sha256
      AND json_extract(b.state_json,'$.participants.' || NEW.side || '.id')=cap.participant_id
      AND NEW.signed_session_id IS NULL AND NEW.signed_nonce IS NULL AND NEW.ordinary_npc_id IS NULL
  ) AND NOT EXISTS (
    SELECT 1
    FROM gameplay_chat_commit_effect e
    JOIN gameplay_identity_consumed_nonces n ON n.session_id=e.session_id AND n.nonce=e.nonce
    WHERE e.session_id=NEW.signed_session_id AND e.nonce=NEW.signed_nonce AND NEW.ordinary_npc_id IS NULL
      AND e.battle_id=NEW.battle_id AND e.side=NEW.side
      AND e.expected_version=NEW.expected_version AND e.command_id=NEW.command_id
      AND e.fingerprint=NEW.fingerprint AND n.body_sha256=NEW.capability_token_sha256
  ) AND NOT EXISTS (
    SELECT 1 FROM ordinary_draft_npc_ready_effect e
    JOIN ordinary_draft_chat_battle_creates c ON c.battle_id=e.battle_id
    JOIN gameplay_battle_text_catalogs cat ON cat.battle_id=e.battle_id AND cat.sealed=1
    WHERE e.battle_id=NEW.battle_id AND NEW.side='B'
      AND c.npc_opponent_id=e.npc_id AND NEW.ordinary_npc_id=e.npc_id
      AND NEW.signed_session_id IS NULL AND NEW.signed_nonce IS NULL
      AND NEW.expected_version=e.expected_version AND NEW.command_id=e.command_id
      AND NEW.fingerprint=e.fingerprint AND NEW.capability_token_sha256=cat.manifest_sha256
      AND NEW.attack_offer_id=e.attack_offer_id AND NEW.defense_offer_id=e.defense_offer_id
      AND NEW.attack_words_edited=0 AND NEW.defense_words_edited=0
  ) THEN RAISE(ABORT,'INVALID_CAPABILITY') END;

  SELECT CASE WHEN NOT (
    NEW.recorded_version=NEW.expected_version+1
    AND EXISTS (
      SELECT 1 FROM gameplay_battles b
      JOIN gameplay_battle_text_catalogs cat ON cat.battle_id=b.battle_id
      WHERE b.battle_id=NEW.battle_id AND cat.sealed=1
        AND json_extract(b.state_json,'$.phase') IN ('created','waiting')
        AND json_type(b.state_json,'$.commits.' || NEW.side) IS NULL
        AND cat.catalog_version=NEW.catalog_version
        AND cat.normalization_version=NEW.normalization_version
        AND length(CAST(NEW.attack_text AS BLOB)) BETWEEN 1 AND 4096
        AND length(CAST(NEW.defense_text AS BLOB)) BETWEEN 1 AND 4096
        AND instr(NEW.attack_text,char(0))=0
        AND instr(NEW.defense_text,char(0))=0
        AND EXISTS (SELECT 1 FROM gameplay_battle_text_offers o
          WHERE o.battle_id=NEW.battle_id AND o.side=NEW.side
            AND o.channel='attack' AND o.offer_id=NEW.attack_offer_id)
        AND EXISTS (SELECT 1 FROM gameplay_battle_text_offers o
          WHERE o.battle_id=NEW.battle_id AND o.side=NEW.side
            AND o.channel='defense' AND o.offer_id=NEW.defense_offer_id)
    )
  ) THEN RAISE(ABORT,'INVALID_TEXT_COMMIT') END;
END;

CREATE TRIGGER ordinary_draft_npc_ready_commit
AFTER INSERT ON ordinary_draft_npc_ready_effect
BEGIN
  SELECT CASE WHEN NOT EXISTS (
   SELECT 1 FROM ordinary_draft_chat_battle_creates c
   JOIN ordinary_draft_battle_scope sc ON sc.battle_id=c.battle_id
   JOIN gameplay_battles b ON b.battle_id=c.battle_id AND b.version=NEW.expected_version
   JOIN gameplay_battle_persons p ON p.battle_id=b.battle_id AND p.side='A' AND p.person_id=c.actor_id
   JOIN ordinary_draft_progress npc ON npc.actor_id=c.npc_opponent_id AND npc.role='crowd'
   JOIN gameplay_battle_text_catalogs cat ON cat.battle_id=b.battle_id AND cat.sealed=1
   WHERE b.battle_id=NEW.battle_id AND c.npc_opponent_id=NEW.npc_id AND c.opponent_id IS NULL
    AND NOT EXISTS(SELECT 1 FROM gameplay_battle_persons other WHERE other.battle_id=b.battle_id AND other.side='B')
    AND json_extract(b.state_json,'$.participants.A.id')=c.actor_id
    AND json_extract(b.state_json,'$.participants.A.role')='citizen'
    AND json_extract(b.state_json,'$.participants.B.id')=NEW.npc_id
    AND json_extract(b.state_json,'$.participants.B.role')='crowd'
    AND json_type(b.state_json,'$.commits.B') IS NULL
    AND b.phase IN ('created','waiting')
    AND sc.territory_id IS NOT NULL AND cat.catalog_version='ordinary-chat-existing-lines-v1'
    AND NEW.trusted_now_ms>=json_extract(b.state_json,'$.createdAt')
    AND NEW.trusted_now_ms<json_extract(b.state_json,'$.deadlineAt')
    AND json_extract(NEW.next_state_json,'$.participants')=json_extract(b.state_json,'$.participants')
    AND NEW.command_id='ordinary-npc:ready:'||b.battle_id
    AND json_extract(NEW.next_state_json,'$.participants.B.id')=NEW.npc_id
    AND json_extract(NEW.next_state_json,'$.commits.B.selection.role')='crowd'
    AND json_extract(NEW.next_state_json,'$.commits.B.selection.attackColor')=c.npc_color
    AND json_extract(NEW.next_state_json,'$.commits.B.selection.defenseColor')=c.npc_color
    AND NEW.attack_offer_id='attack_'||json_extract(NEW.next_state_json,'$.commits.B.selection.attackType')
    AND NEW.defense_offer_id='defense_'||json_extract(NEW.next_state_json,'$.commits.B.selection.defenseType')
    AND json_extract(NEW.next_state_json,'$.battleId')=b.battle_id
    AND json_extract(NEW.next_state_json,'$.version')=NEW.expected_version+1
  ) THEN RAISE(ABORT,'ORDINARY_NPC_READY_SCOPE_REQUIRED') END;
  -- Legacy-required digest/generation fields carry immutable catalog
  -- provenance for this explicitly typed branch, not a bearer capability.
  INSERT INTO gameplay_battle_text_commits (
   battle_id,side,catalog_version,normalization_version,expected_version,recorded_version,
   command_id,fingerprint,capability_token_sha256,capability_generation,
   attack_offer_id,attack_text,attack_signature,attack_words_edited,
   defense_offer_id,defense_text,defense_signature,defense_words_edited,committed_at_ms,
   signed_session_id,signed_nonce,ordinary_npc_id)
  SELECT NEW.battle_id,'B',cat.catalog_version,cat.normalization_version,NEW.expected_version,NEW.expected_version+1,
   NEW.command_id,NEW.fingerprint,cat.manifest_sha256,1,
   a.offer_id,a.phrase_text,a.word_signature,0,d.offer_id,d.phrase_text,d.word_signature,0,
   NEW.trusted_now_ms,NULL,NULL,NEW.npc_id
  FROM gameplay_battle_text_catalogs cat
  JOIN gameplay_battle_text_offers a ON a.battle_id=cat.battle_id AND a.side='B' AND a.channel='attack' AND a.offer_id=NEW.attack_offer_id
  JOIN gameplay_battle_text_offers d ON d.battle_id=cat.battle_id AND d.side='B' AND d.channel='defense' AND d.offer_id=NEW.defense_offer_id
  WHERE cat.battle_id=NEW.battle_id AND cat.sealed=1;
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'ORDINARY_NPC_READY_TEXT_REQUIRED') END;
  INSERT INTO gameplay_apply_transition (
    battle_id,expected_version,command_id,fingerprint,receipt_code,
    receipt_event_ids_json,next_state_json,events_json,trusted_now_ms
  ) VALUES (NEW.battle_id,NEW.expected_version,NEW.command_id,NEW.fingerprint,NEW.receipt_code,
    NEW.receipt_event_ids_json,NEW.next_state_json,NEW.events_json,NEW.trusted_now_ms);
  DELETE FROM ordinary_draft_npc_ready_effect WHERE battle_id=NEW.battle_id;
END;
