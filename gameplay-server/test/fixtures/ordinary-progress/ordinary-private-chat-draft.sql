-- Isolated ordinary private text, canonical single message per pair. No
-- production migration or general actor directory.
CREATE TABLE ordinary_draft_dm_blocks (
  blocker_actor_id TEXT NOT NULL REFERENCES ordinary_draft_profile_admission(actor_id),
  blocked_actor_id TEXT NOT NULL REFERENCES ordinary_draft_profile_admission(actor_id),
  CHECK(blocker_actor_id<>blocked_actor_id),
  PRIMARY KEY(blocker_actor_id,blocked_actor_id)
);
CREATE TABLE ordinary_draft_private_messages (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id TEXT NOT NULL UNIQUE,
  conversation_id TEXT NOT NULL,
  pair_lo TEXT NOT NULL REFERENCES ordinary_draft_profile_admission(actor_id),
  pair_hi TEXT NOT NULL REFERENCES ordinary_draft_profile_admission(actor_id),
  author_actor_id TEXT NOT NULL REFERENCES ordinary_draft_profile_admission(actor_id),
  author_display_name TEXT NOT NULL,
  recipient_actor_id TEXT NOT NULL REFERENCES ordinary_draft_profile_admission(actor_id),
  recipient_display_name TEXT NOT NULL,
  client_operation_id TEXT NOT NULL,
  canonical_operation TEXT NOT NULL,
  text TEXT,
  sticker_id TEXT,
  created_at_server TEXT NOT NULL,
  CHECK((sticker_id IS NULL AND text IS NOT NULL AND length(trim(text))>0) OR
    (text IS NULL AND sticker_id IS NOT NULL AND sticker_id IN ('046-0001','046-0002','046-0003','046-0004','046-0005','046-0006','046-0007','046-0008','046-0009','046-0010','046-0011','046-0012'))),
  CHECK(pair_lo<pair_hi AND ((author_actor_id=pair_lo AND recipient_actor_id=pair_hi) OR (author_actor_id=pair_hi AND recipient_actor_id=pair_lo))),
  UNIQUE(author_actor_id,client_operation_id)
);
CREATE INDEX ordinary_draft_private_pair ON ordinary_draft_private_messages(pair_lo,pair_hi,sequence);
CREATE INDEX ordinary_draft_private_conversation ON ordinary_draft_private_messages(conversation_id,sequence);
CREATE TRIGGER ordinary_draft_dm_pair_identity
BEFORE INSERT ON ordinary_draft_private_messages
WHEN EXISTS(SELECT 1 FROM ordinary_draft_private_messages m
 WHERE (m.pair_lo=NEW.pair_lo AND m.pair_hi=NEW.pair_hi AND m.conversation_id<>NEW.conversation_id)
 OR (m.conversation_id=NEW.conversation_id AND (m.pair_lo<>NEW.pair_lo OR m.pair_hi<>NEW.pair_hi)))
BEGIN SELECT RAISE(ABORT,'ORDINARY_DM_PAIR_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_private_message_immutable
BEFORE UPDATE ON ordinary_draft_private_messages
WHEN NEW.sequence<>OLD.sequence OR NEW.message_id<>OLD.message_id OR NEW.conversation_id<>OLD.conversation_id OR
 NEW.pair_lo<>OLD.pair_lo OR NEW.pair_hi<>OLD.pair_hi OR NEW.author_actor_id<>OLD.author_actor_id OR
 NEW.author_display_name<>OLD.author_display_name OR NEW.recipient_actor_id<>OLD.recipient_actor_id OR
 NEW.recipient_display_name<>OLD.recipient_display_name OR NEW.client_operation_id<>OLD.client_operation_id OR
 NEW.canonical_operation<>OLD.canonical_operation OR NEW.text IS NOT OLD.text OR NEW.sticker_id IS NOT OLD.sticker_id OR NEW.created_at_server<>OLD.created_at_server
BEGIN SELECT RAISE(ABORT,'ORDINARY_DM_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_private_message_no_delete
BEFORE DELETE ON ordinary_draft_private_messages
BEGIN SELECT RAISE(ABORT,'ORDINARY_DM_IMMUTABLE'); END;

-- Same verified author operation cannot switch channel. Same-channel replay
-- is still decided by the original row's exact canonical operation.
CREATE TRIGGER ordinary_draft_private_operation_scope
BEFORE INSERT ON ordinary_draft_private_messages
WHEN EXISTS(SELECT 1 FROM ordinary_draft_message_operation r
 WHERE r.author_actor_id=NEW.author_actor_id AND r.client_operation_id=NEW.client_operation_id AND r.kind<>'private.create')
BEGIN SELECT RAISE(ABORT,'ORDINARY_MESSAGE_OPERATION_CONFLICT'); END;
CREATE TRIGGER ordinary_draft_private_operation_receipt
AFTER INSERT ON ordinary_draft_private_messages
BEGIN
 INSERT INTO ordinary_draft_message_operation(author_actor_id,client_operation_id,kind,entity_id)
 VALUES(NEW.author_actor_id,NEW.client_operation_id,'private.create',NEW.message_id);
END;
