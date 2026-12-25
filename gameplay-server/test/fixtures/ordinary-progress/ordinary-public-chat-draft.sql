-- Disposable ordinary profile public-text storage; no production migration.
-- Authorship and public conversation are fixed by the existing native owner.
CREATE TABLE ordinary_draft_public_messages (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id TEXT NOT NULL UNIQUE,
  author_actor_id TEXT NOT NULL REFERENCES ordinary_draft_profile_admission(actor_id),
  author_display_name TEXT NOT NULL,
  client_operation_id TEXT NOT NULL,
  canonical_operation TEXT NOT NULL,
  text TEXT NOT NULL CHECK(length(trim(text))>0),
  created_at_server TEXT NOT NULL,
  UNIQUE(author_actor_id,client_operation_id)
);
CREATE TRIGGER ordinary_draft_public_message_immutable
BEFORE UPDATE ON ordinary_draft_public_messages
WHEN NEW.sequence<>OLD.sequence OR NEW.message_id<>OLD.message_id OR
 NEW.author_actor_id<>OLD.author_actor_id OR NEW.author_display_name<>OLD.author_display_name OR
 NEW.client_operation_id<>OLD.client_operation_id OR NEW.canonical_operation<>OLD.canonical_operation OR
 NEW.text<>OLD.text OR NEW.created_at_server<>OLD.created_at_server
BEGIN SELECT RAISE(ABORT,'ORDINARY_MESSAGE_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_public_message_no_delete
BEFORE DELETE ON ordinary_draft_public_messages
BEGIN SELECT RAISE(ABORT,'ORDINARY_MESSAGE_IMMUTABLE'); END;

-- Same verified author operation cannot switch channel. Same-channel replay
-- is still decided by the original row's exact canonical operation.
CREATE TRIGGER ordinary_draft_public_operation_scope
BEFORE INSERT ON ordinary_draft_public_messages
WHEN EXISTS(SELECT 1 FROM ordinary_draft_message_operation r
 WHERE r.author_actor_id=NEW.author_actor_id AND r.client_operation_id=NEW.client_operation_id AND r.kind<>'public.create')
BEGIN SELECT RAISE(ABORT,'ORDINARY_MESSAGE_OPERATION_CONFLICT'); END;
CREATE TRIGGER ordinary_draft_public_operation_receipt
AFTER INSERT ON ordinary_draft_public_messages
BEGIN
 INSERT INTO ordinary_draft_message_operation(author_actor_id,client_operation_id,kind,entity_id)
 VALUES(NEW.author_actor_id,NEW.client_operation_id,'public.create',NEW.message_id);
END;
