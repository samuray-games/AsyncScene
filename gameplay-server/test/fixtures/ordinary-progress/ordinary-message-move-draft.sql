-- Disposable move receipt references canonical original and new DM; no
-- duplicate content is stored here. One native signed effect owns both
-- existing message insert and public tombstone, or neither.
CREATE TABLE ordinary_draft_message_move (
  original_message_id TEXT NOT NULL,
  author_actor_id TEXT NOT NULL REFERENCES ordinary_draft_profile_admission(actor_id),
  recipient_actor_id TEXT NOT NULL REFERENCES ordinary_draft_profile_admission(actor_id),
  client_operation_id TEXT NOT NULL,
  canonical_operation TEXT NOT NULL,
  expected_revision INTEGER NOT NULL CHECK(expected_revision>=1),
  private_message_id TEXT NOT NULL UNIQUE,
  candidate_conversation_id TEXT NOT NULL,
  private_operation_id TEXT NOT NULL,
  revision_operation_id TEXT NOT NULL,
  created_at_server TEXT NOT NULL,
  CHECK(author_actor_id<>recipient_actor_id),
  PRIMARY KEY(author_actor_id,client_operation_id)
);
CREATE TRIGGER ordinary_draft_move_operation_scope
BEFORE INSERT ON ordinary_draft_message_move
WHEN EXISTS(SELECT 1 FROM ordinary_draft_message_operation r
 WHERE r.author_actor_id=NEW.author_actor_id AND r.client_operation_id=NEW.client_operation_id AND r.kind<>'message.move')
BEGIN SELECT RAISE(ABORT,'ORDINARY_MESSAGE_OPERATION_CONFLICT'); END;
CREATE TRIGGER ordinary_draft_move_immutable
BEFORE UPDATE ON ordinary_draft_message_move
WHEN NEW.original_message_id<>OLD.original_message_id OR NEW.author_actor_id<>OLD.author_actor_id OR NEW.recipient_actor_id<>OLD.recipient_actor_id OR
 NEW.client_operation_id<>OLD.client_operation_id OR NEW.canonical_operation<>OLD.canonical_operation OR NEW.expected_revision<>OLD.expected_revision OR
 NEW.private_message_id<>OLD.private_message_id OR NEW.candidate_conversation_id<>OLD.candidate_conversation_id OR
 NEW.private_operation_id<>OLD.private_operation_id OR NEW.revision_operation_id<>OLD.revision_operation_id OR NEW.created_at_server<>OLD.created_at_server
BEGIN SELECT RAISE(ABORT,'ORDINARY_MOVE_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_move_no_delete
BEFORE DELETE ON ordinary_draft_message_move
BEGIN SELECT RAISE(ABORT,'ORDINARY_MOVE_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_move_atomic_effect
AFTER INSERT ON ordinary_draft_message_move
BEGIN
 INSERT INTO ordinary_draft_message_operation(author_actor_id,client_operation_id,kind,entity_id)
 VALUES(NEW.author_actor_id,NEW.client_operation_id,'message.move',NEW.original_message_id);
 -- The currently visible server text is copied only into the authorized
 -- recipient pair, before the original becomes a tombstone.
 INSERT INTO ordinary_draft_private_messages(message_id,conversation_id,pair_lo,pair_hi,author_actor_id,author_display_name,recipient_actor_id,recipient_display_name,client_operation_id,canonical_operation,text,created_at_server)
 SELECT NEW.private_message_id,COALESCE((SELECT conversation_id FROM ordinary_draft_private_messages WHERE pair_lo=MIN(a.actor_id,b.actor_id) AND pair_hi=MAX(a.actor_id,b.actor_id) LIMIT 1),NEW.candidate_conversation_id),
 MIN(a.actor_id,b.actor_id),MAX(a.actor_id,b.actor_id),a.actor_id,a.display_name,b.actor_id,b.display_name,NEW.private_operation_id,
 json_object('type','message.move.private','moveOperationId',NEW.client_operation_id,'originalMessageId',NEW.original_message_id),m.text,NEW.created_at_server
 FROM ordinary_draft_message_current m
 JOIN ordinary_draft_profile_admission a ON a.actor_id=NEW.author_actor_id AND a.actor_id=m.author_actor_id
 JOIN ordinary_draft_profile_admission b ON b.actor_id=NEW.recipient_actor_id
 WHERE m.message_id=NEW.original_message_id AND m.channel='public' AND m.sticker_id IS NULL AND m.trophy_battle_id IS NULL AND m.state='active' AND m.revision=NEW.expected_revision
 AND NOT EXISTS(SELECT 1 FROM ordinary_draft_dm_blocks z WHERE z.blocker_actor_id=b.actor_id AND z.blocked_actor_id=a.actor_id);
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'ORDINARY_MOVE_PRIVATE_UNAVAILABLE') END;
 INSERT INTO ordinary_draft_message_revision(message_id,revision,author_actor_id,client_operation_id,canonical_operation,action,text,created_at_server)
 SELECT m.message_id,NEW.expected_revision+1,m.author_actor_id,NEW.revision_operation_id,
 json_object('type','message.move.tombstone','moveOperationId',NEW.client_operation_id),'delete',NULL,NEW.created_at_server
 FROM ordinary_draft_message_current m WHERE m.message_id=NEW.original_message_id AND m.channel='public' AND m.sticker_id IS NULL AND m.trophy_battle_id IS NULL AND m.state='active' AND m.revision=NEW.expected_revision AND m.author_actor_id=NEW.author_actor_id;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'ORDINARY_MOVE_TOMBSTONE_UNAVAILABLE') END;
END;
