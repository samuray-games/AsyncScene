-- Transient signed commit bridge into the existing game transition.
-- Rows are erased in the same statement, including on a successful commit.
CREATE TABLE gameplay_chat_commit_effect (
  session_id TEXT NOT NULL,
  nonce TEXT NOT NULL,
  battle_id TEXT NOT NULL,
  side TEXT NOT NULL CHECK(side IN ('A','B')),
  expected_version INTEGER NOT NULL,
  command_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  receipt_code TEXT NOT NULL,
  receipt_event_ids_json TEXT NOT NULL,
  next_state_json TEXT NOT NULL,
  events_json TEXT NOT NULL,
  trusted_now_ms INTEGER NOT NULL,
  text_intent_json TEXT NOT NULL CHECK(json_valid(text_intent_json)),
  PRIMARY KEY(session_id,nonce),
  FOREIGN KEY(session_id,nonce)
    REFERENCES gameplay_identity_consumed_nonces(session_id,nonce)
);

CREATE TRIGGER trg_gameplay_chat_commit_effect
AFTER INSERT ON gameplay_chat_commit_effect
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM gameplay_identity_consumed_nonces n
    JOIN gameplay_chat_battle_creates c ON c.battle_id=NEW.battle_id
    JOIN gameplay_battle_persons p ON p.battle_id=c.battle_id AND p.person_id=n.person_id
    JOIN gameplay_battles b ON b.battle_id=c.battle_id
    WHERE n.session_id=NEW.session_id AND n.nonce=NEW.nonce
      AND n.request_method='POST' AND n.request_path='/v1/battles/'||NEW.battle_id||'/commit'
      AND p.side=NEW.side AND substr(NEW.command_id,1,2)=p.side||':'
      AND json_extract(b.state_json,'$.participants.'||p.side||'.id')=n.person_id
      AND json_extract(NEW.next_state_json,'$.commits.'||p.side||'.selection.attackColor')='y'
      AND json_extract(NEW.next_state_json,'$.commits.'||p.side||'.selection.defenseColor')='y'
  ) THEN RAISE(ABORT,'CHAT_COMMIT_MEMBER_REQUIRED') END;
  INSERT INTO gameplay_battle_text_commits (
    battle_id,side,catalog_version,normalization_version,expected_version,recorded_version,
    command_id,fingerprint,capability_token_sha256,capability_generation,
    attack_offer_id,attack_text,attack_signature,attack_words_edited,
    defense_offer_id,defense_text,defense_signature,defense_words_edited,committed_at_ms,signed_session_id,signed_nonce
  )
  SELECT NEW.battle_id,NEW.side,
    json_extract(NEW.text_intent_json,'$.catalogVersion'),
    json_extract(NEW.text_intent_json,'$.normalizationVersion'),
    NEW.expected_version,NEW.expected_version+1,NEW.command_id,NEW.fingerprint,n.body_sha256,1,
    json_extract(NEW.text_intent_json,'$.attack.offerId'),json_extract(NEW.text_intent_json,'$.attack.finalText'),
    json_extract(NEW.text_intent_json,'$.attack.wordSignature'),json_extract(NEW.text_intent_json,'$.attack.wordsEdited'),
    json_extract(NEW.text_intent_json,'$.defense.offerId'),json_extract(NEW.text_intent_json,'$.defense.finalText'),
    json_extract(NEW.text_intent_json,'$.defense.wordSignature'),json_extract(NEW.text_intent_json,'$.defense.wordsEdited'),
    NEW.trusted_now_ms,NEW.session_id,NEW.nonce
  FROM gameplay_identity_consumed_nonces n
  WHERE n.session_id=NEW.session_id AND n.nonce=NEW.nonce;
  INSERT INTO gameplay_apply_transition (
    battle_id,expected_version,command_id,fingerprint,receipt_code,
    receipt_event_ids_json,next_state_json,events_json,trusted_now_ms
  ) VALUES (
    NEW.battle_id,NEW.expected_version,NEW.command_id,NEW.fingerprint,NEW.receipt_code,
    NEW.receipt_event_ids_json,NEW.next_state_json,NEW.events_json,NEW.trusted_now_ms
  );
  DELETE FROM gameplay_chat_commit_effect WHERE session_id=NEW.session_id AND nonce=NEW.nonce;
END;

-- Preserve the legacy branch of the guard unchanged. Ordinary chat records
-- the signed request provenance, never a reusable legacy bearer.
ALTER TABLE gameplay_battle_text_commits ADD COLUMN signed_session_id TEXT;
ALTER TABLE gameplay_battle_text_commits ADD COLUMN signed_nonce TEXT;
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
      AND NEW.signed_session_id IS NULL AND NEW.signed_nonce IS NULL
  ) AND NOT EXISTS (
    SELECT 1
    FROM gameplay_chat_commit_effect e
    JOIN gameplay_identity_consumed_nonces n ON n.session_id=e.session_id AND n.nonce=e.nonce
    WHERE e.session_id=NEW.signed_session_id AND e.nonce=NEW.signed_nonce
      AND e.battle_id=NEW.battle_id AND e.side=NEW.side
      AND e.expected_version=NEW.expected_version AND e.command_id=NEW.command_id
      AND e.fingerprint=NEW.fingerprint AND n.body_sha256=NEW.capability_token_sha256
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


-- All storage writers (including legacy) share this fence on the pilot row.
-- Unrelated and legacy-created battles keep their existing selection rules.
CREATE TRIGGER trg_rankless_first_battle_base_color
BEFORE UPDATE OF state_json,version ON gameplay_battles
WHEN EXISTS (SELECT 1 FROM gameplay_chat_battle_creates pilot WHERE pilot.battle_id=NEW.battle_id)
 AND (
   (json_type(NEW.state_json,'$.commits.A') IS NOT NULL AND (
      json_extract(NEW.state_json,'$.commits.A.selection.attackColor') IS NOT 'y'
      OR json_extract(NEW.state_json,'$.commits.A.selection.defenseColor') IS NOT 'y'))
   OR
   (json_type(NEW.state_json,'$.commits.B') IS NOT NULL AND (
      json_extract(NEW.state_json,'$.commits.B.selection.attackColor') IS NOT 'y'
      OR json_extract(NEW.state_json,'$.commits.B.selection.defenseColor') IS NOT 'y'))
 )
BEGIN SELECT RAISE(ABORT,'RANKLESS_FIRST_BATTLE_BASE_COLOR_REQUIRED'); END;
