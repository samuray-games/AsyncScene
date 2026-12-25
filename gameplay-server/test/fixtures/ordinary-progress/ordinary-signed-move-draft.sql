-- Local ordinary fixture proposal only. Retains the exact legacy guard and
-- existing native signed text/transition writer. Adds only current ordinary
-- beginner ownership with an actual signed challenge receipt and scope.
DROP TRIGGER trg_gameplay_chat_commit_effect;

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
  ) AND NOT EXISTS (
    SELECT 1
    FROM gameplay_identity_consumed_nonces n
    JOIN ordinary_draft_chat_battle_creates c ON c.battle_id=NEW.battle_id
    JOIN ordinary_draft_battle_scope s ON s.battle_id=c.battle_id
    JOIN gameplay_battle_persons p ON p.battle_id=c.battle_id AND p.person_id=n.person_id
    JOIN gameplay_battles b ON b.battle_id=c.battle_id
    JOIN ordinary_draft_profile_admission a ON a.person_id=p.person_id
    JOIN ordinary_draft_progress pr ON pr.actor_id=a.actor_id
    WHERE n.session_id=NEW.session_id AND n.nonce=NEW.nonce
      AND n.request_method='POST' AND n.request_path='/v1/battles/'||NEW.battle_id||'/commit'
      AND p.side=NEW.side AND substr(NEW.command_id,1,2)=p.side||':'
      AND ((p.side='A' AND p.person_id=c.actor_id) OR (p.side='B' AND p.person_id=c.opponent_id))
      AND json_extract(b.state_json,'$.participants.'||p.side||'.id')=n.person_id
      AND json_extract(b.state_json,'$.participants.'||p.side||'.role')='citizen'
      AND pr.role='citizen'
      AND (
        (json_extract(c.genesis_json,'$.participants.'||p.side||'.ordinaryColor') IN ('y','o','r')
         AND json_extract(b.state_json,'$.participants.'||p.side||'.ordinaryColor')=json_extract(c.genesis_json,'$.participants.'||p.side||'.ordinaryColor')
         AND json_extract(NEW.next_state_json,'$.participants.'||p.side||'.ordinaryColor')=json_extract(c.genesis_json,'$.participants.'||p.side||'.ordinaryColor')
         AND json_extract(NEW.next_state_json,'$.commits.'||p.side||'.selection.attackColor')=json_extract(c.genesis_json,'$.participants.'||p.side||'.ordinaryColor')
         AND json_extract(NEW.next_state_json,'$.commits.'||p.side||'.selection.defenseColor')=json_extract(c.genesis_json,'$.participants.'||p.side||'.ordinaryColor'))
        OR
        (json_type(c.genesis_json,'$.participants.'||p.side||'.ordinaryColor') IS NULL
         AND a.territory_id='pond' AND pr.influence BETWEEN 0 AND 5
         AND json_extract(NEW.next_state_json,'$.commits.'||p.side||'.selection.attackColor')='y'
         AND json_extract(NEW.next_state_json,'$.commits.'||p.side||'.selection.defenseColor')='y')
      )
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

