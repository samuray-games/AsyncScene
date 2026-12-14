-- Empty and inert until one separately authorized fifth battle is permitted.
-- This table cannot recycle the existing fourth-battle permit.
CREATE TABLE gameplay_rankless_vote_confirmation_permit (
  singleton INTEGER PRIMARY KEY CHECK (singleton=1),
  prior_battle_id TEXT NOT NULL UNIQUE
    REFERENCES gameplay_chat_battle_creates(battle_id) ON DELETE RESTRICT
);

CREATE VIEW gameplay_rankless_vote_confirmation_ready AS
SELECT c.battle_id AS prior_battle_id,c.actor_id,c.opponent_id,d.deadline_at_ms AS closed_at_ms
FROM gameplay_rankless_vote_confirmation_permit opt
JOIN gameplay_chat_battle_creates c ON c.battle_id=opt.prior_battle_id
JOIN gameplay_battles b ON b.battle_id=c.battle_id
JOIN gameplay_closed_draw_recognition r ON r.battle_id=b.battle_id AND r.battle_version=b.version
JOIN gameplay_social_vote_deadlines d ON d.vote_id=r.vote_id AND d.status='closed'
JOIN gameplay_battle_text_catalogs t ON t.battle_id=c.battle_id
WHERE opt.singleton=1 AND t.catalog_version='ordinary-chat-existing-lines-v1'
  AND t.sealed=1 AND t.expected_offer_count=12
  AND 12=(SELECT COUNT(*) FROM gameplay_battle_text_offers o WHERE o.battle_id=c.battle_id)
  AND EXISTS (
    SELECT 1 FROM gameplay_rankless_final_repeat_ready previous
    JOIN gameplay_chat_battle_creates fourth_from ON fourth_from.battle_id=previous.prior_battle_id
    WHERE ((previous.actor_id=c.actor_id AND previous.opponent_id=c.opponent_id)
        OR (previous.actor_id=c.opponent_id AND previous.opponent_id=c.actor_id))
      AND fourth_from.created_at_ms<c.created_at_ms
      AND previous.closed_at_ms<=c.created_at_ms
  );

CREATE TRIGGER trg_rankless_vote_confirmation_permit_validate
AFTER INSERT ON gameplay_rankless_vote_confirmation_permit
WHEN NOT EXISTS (
  SELECT 1 FROM gameplay_rankless_vote_confirmation_ready view
  JOIN gameplay_chat_battle_creates c ON c.battle_id=view.prior_battle_id
  WHERE view.prior_battle_id=NEW.prior_battle_id
    AND 4=(SELECT COUNT(*) FROM gameplay_chat_battle_creates prior
      WHERE (prior.actor_id=c.actor_id AND prior.opponent_id=c.opponent_id)
         OR (prior.actor_id=c.opponent_id AND prior.opponent_id=c.actor_id))
    AND NOT EXISTS (SELECT 1 FROM gameplay_chat_battle_creates newer
      WHERE ((newer.actor_id=c.actor_id AND newer.opponent_id=c.opponent_id)
         OR (newer.actor_id=c.opponent_id AND newer.opponent_id=c.actor_id))
         AND newer.created_at_ms>=c.created_at_ms AND newer.battle_id<>c.battle_id)
)
BEGIN SELECT RAISE(ABORT,'RANKLESS_VOTE_CONFIRMATION_NOT_READY'); END;

CREATE TRIGGER trg_rankless_vote_confirmation_permit_no_update
BEFORE UPDATE ON gameplay_rankless_vote_confirmation_permit
BEGIN SELECT RAISE(ABORT,'RANKLESS_VOTE_CONFIRMATION_IMMUTABLE'); END;

CREATE TRIGGER trg_rankless_vote_confirmation_permit_no_delete
BEFORE DELETE ON gameplay_rankless_vote_confirmation_permit
BEGIN SELECT RAISE(ABORT,'RANKLESS_VOTE_CONFIRMATION_IMMUTABLE'); END;

CREATE VIEW gameplay_rankless_approved_repeat AS
SELECT prior_battle_id,actor_id,opponent_id,closed_at_ms,3 AS prior_count
FROM gameplay_rankless_final_repeat_ready
UNION ALL
SELECT prior_battle_id,actor_id,opponent_id,closed_at_ms,4 AS prior_count
FROM gameplay_rankless_vote_confirmation_ready;

DROP TRIGGER IF EXISTS trg_gameplay_chat_battle_one_active;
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
    AND NOT EXISTS (
      SELECT 1 FROM gameplay_rankless_vote_retry_ready permit
      JOIN gameplay_chat_battle_creates retry ON retry.battle_id=NEW.battle_id
      WHERE permit.failed_battle_id=b.battle_id AND permit.deadline_at_ms<=retry.created_at_ms
        AND ((permit.actor_id=retry.actor_id AND permit.opponent_id=retry.opponent_id)
          OR (permit.actor_id=retry.opponent_id AND permit.opponent_id=retry.actor_id))
        AND 3=(SELECT COUNT(*) FROM gameplay_chat_battle_creates prior
          WHERE (prior.actor_id=retry.actor_id AND prior.opponent_id=retry.opponent_id)
            OR (prior.actor_id=retry.opponent_id AND prior.opponent_id=retry.actor_id))
    )
    AND NOT EXISTS (
      SELECT 1 FROM gameplay_rankless_approved_repeat next
      JOIN gameplay_chat_battle_creates retry ON retry.battle_id=NEW.battle_id
      JOIN gameplay_rankless_vote_retry_ready earlier ON earlier.failed_battle_id=b.battle_id
      WHERE next.prior_battle_id<>retry.battle_id AND next.closed_at_ms<=retry.created_at_ms
        AND ((next.actor_id=retry.actor_id AND next.opponent_id=retry.opponent_id)
          OR (next.actor_id=retry.opponent_id AND next.opponent_id=retry.actor_id))
        AND next.actor_id IN (earlier.actor_id,earlier.opponent_id)
        AND next.opponent_id IN (earlier.actor_id,earlier.opponent_id)
        AND next.prior_count+1=(SELECT COUNT(*) FROM gameplay_chat_battle_creates prior
          WHERE (prior.actor_id=retry.actor_id AND prior.opponent_id=retry.opponent_id)
            OR (prior.actor_id=retry.opponent_id AND prior.opponent_id=retry.actor_id))
    )
    AND (b.phase<>'revealed' OR (
      COALESCE(json_extract(b.state_json,'$.socialOutcome'),'PENDING')='PENDING'
      AND NOT EXISTS (
        SELECT 1 FROM gameplay_closed_draw_recognition x
        WHERE x.battle_id=b.battle_id AND x.battle_version=b.version
      )
    ))
)
BEGIN SELECT RAISE(ABORT,'RESERVATION_CONFLICT'); END;

DROP TRIGGER IF EXISTS trg_gameplay_chat_battle_create;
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
  ) AND NOT EXISTS (
    SELECT 1 FROM gameplay_rankless_vote_retry_ready permit
    WHERE permit.failed_battle_id<>NEW.battle_id AND permit.deadline_at_ms<=NEW.created_at_ms
      AND ((permit.actor_id=NEW.actor_id AND permit.opponent_id=NEW.opponent_id)
        OR (permit.actor_id=NEW.opponent_id AND permit.opponent_id=NEW.actor_id))
      AND 2=(SELECT COUNT(*) FROM gameplay_chat_battle_creates prior
        WHERE prior.battle_id<>NEW.battle_id AND ((prior.actor_id=NEW.actor_id AND prior.opponent_id=NEW.opponent_id)
      OR (prior.actor_id=NEW.opponent_id AND prior.opponent_id=NEW.actor_id)))
  ) AND NOT EXISTS (
    SELECT 1 FROM gameplay_rankless_approved_repeat permit
    WHERE permit.prior_battle_id<>NEW.battle_id AND permit.closed_at_ms<=NEW.created_at_ms
      AND ((permit.actor_id=NEW.actor_id AND permit.opponent_id=NEW.opponent_id)
        OR (permit.actor_id=NEW.opponent_id AND permit.opponent_id=NEW.actor_id))
      AND permit.prior_count=(SELECT COUNT(*) FROM gameplay_chat_battle_creates prior
        WHERE prior.battle_id<>NEW.battle_id AND ((prior.actor_id=NEW.actor_id AND prior.opponent_id=NEW.opponent_id)
          OR (prior.actor_id=NEW.opponent_id AND prior.opponent_id=NEW.actor_id)))
  ) THEN RAISE(ABORT,'RANKLESS_FIRST_BATTLE_ALREADY_USED') END;
  INSERT INTO gameplay_create_battle (battle_id, initial_state_json, creation_event_json, trusted_now_ms)
  VALUES (NEW.battle_id, NEW.genesis_json,
    json_extract(NEW.genesis_json,'$.events[0]'), NEW.created_at_ms);
  INSERT INTO gameplay_battle_persons (battle_id, side, person_id)
  VALUES (NEW.battle_id, 'A', NEW.actor_id), (NEW.battle_id, 'B', NEW.opponent_id);

  -- The third pilot takes the same immutable standard options, in the same transaction.
  INSERT INTO gameplay_battle_text_catalogs
    (battle_id,catalog_version,normalization_version,expected_offer_count,manifest_sha256,sealed,created_at_ms)
  SELECT NEW.battle_id,t.catalog_version,t.normalization_version,12,t.manifest_sha256,0,NEW.created_at_ms
  FROM gameplay_rankless_vote_retry_ready permit
  JOIN gameplay_battle_text_catalogs t ON t.battle_id=permit.failed_battle_id
  WHERE permit.failed_battle_id<>NEW.battle_id AND permit.deadline_at_ms<=NEW.created_at_ms
    AND ((permit.actor_id=NEW.actor_id AND permit.opponent_id=NEW.opponent_id)
      OR (permit.actor_id=NEW.opponent_id AND permit.opponent_id=NEW.actor_id))
    AND 3=(SELECT COUNT(*) FROM gameplay_chat_battle_creates prior WHERE ((prior.actor_id=NEW.actor_id AND prior.opponent_id=NEW.opponent_id)
      OR (prior.actor_id=NEW.opponent_id AND prior.opponent_id=NEW.actor_id)));
  INSERT INTO gameplay_battle_text_offers (battle_id,side,channel,offer_id,phrase_text,word_signature)
  SELECT NEW.battle_id,o.side,o.channel,o.offer_id,o.phrase_text,o.word_signature
  FROM gameplay_rankless_vote_retry_ready permit
  JOIN gameplay_battle_text_offers o ON o.battle_id=permit.failed_battle_id
  JOIN gameplay_battle_text_catalogs own ON own.battle_id=NEW.battle_id AND own.sealed=0
  WHERE own.battle_id=NEW.battle_id AND own.created_at_ms=NEW.created_at_ms
    AND 3=(SELECT COUNT(*) FROM gameplay_chat_battle_creates current
      WHERE (current.actor_id=NEW.actor_id AND current.opponent_id=NEW.opponent_id)
         OR (current.actor_id=NEW.opponent_id AND current.opponent_id=NEW.actor_id))
    AND ((permit.actor_id=NEW.actor_id AND permit.opponent_id=NEW.opponent_id)
      OR (permit.actor_id=NEW.opponent_id AND permit.opponent_id=NEW.actor_id));
  UPDATE gameplay_battle_text_catalogs SET sealed=1
  WHERE battle_id=NEW.battle_id AND sealed=0 AND created_at_ms=NEW.created_at_ms;
  INSERT INTO gameplay_battle_text_catalogs
    (battle_id,catalog_version,normalization_version,expected_offer_count,manifest_sha256,sealed,created_at_ms)
  SELECT NEW.battle_id,t.catalog_version,t.normalization_version,12,t.manifest_sha256,0,NEW.created_at_ms
  FROM gameplay_rankless_approved_repeat permit
  JOIN gameplay_battle_text_catalogs t ON t.battle_id=permit.prior_battle_id
  WHERE permit.prior_battle_id<>NEW.battle_id AND permit.closed_at_ms<=NEW.created_at_ms
    AND ((permit.actor_id=NEW.actor_id AND permit.opponent_id=NEW.opponent_id)
      OR (permit.actor_id=NEW.opponent_id AND permit.opponent_id=NEW.actor_id))
    AND permit.prior_count+1=(SELECT COUNT(*) FROM gameplay_chat_battle_creates prior WHERE ((prior.actor_id=NEW.actor_id AND prior.opponent_id=NEW.opponent_id)
      OR (prior.actor_id=NEW.opponent_id AND prior.opponent_id=NEW.actor_id)));
  INSERT INTO gameplay_battle_text_offers (battle_id,side,channel,offer_id,phrase_text,word_signature)
  SELECT NEW.battle_id,o.side,o.channel,o.offer_id,o.phrase_text,o.word_signature
  FROM gameplay_rankless_approved_repeat permit
  JOIN gameplay_battle_text_offers o ON o.battle_id=permit.prior_battle_id
  JOIN gameplay_battle_text_catalogs own ON own.battle_id=NEW.battle_id AND own.sealed=0
  WHERE own.battle_id=NEW.battle_id AND own.created_at_ms=NEW.created_at_ms
    AND permit.prior_count+1=(SELECT COUNT(*) FROM gameplay_chat_battle_creates current
      WHERE (current.actor_id=NEW.actor_id AND current.opponent_id=NEW.opponent_id)
         OR (current.actor_id=NEW.opponent_id AND current.opponent_id=NEW.actor_id))
    AND ((permit.actor_id=NEW.actor_id AND permit.opponent_id=NEW.opponent_id)
      OR (permit.actor_id=NEW.opponent_id AND permit.opponent_id=NEW.actor_id));
  UPDATE gameplay_battle_text_catalogs SET sealed=1
  WHERE battle_id=NEW.battle_id AND sealed=0 AND created_at_ms=NEW.created_at_ms;
END;
