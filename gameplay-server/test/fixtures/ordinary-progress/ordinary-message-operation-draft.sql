-- Disposable common ordinary operation receipt index. The authoritative
-- public/private message and its canonical payload stay in their original
-- message rows; do not duplicate private content or create another feed.
CREATE TABLE ordinary_draft_message_operation (
  author_actor_id TEXT NOT NULL REFERENCES ordinary_draft_profile_admission(actor_id),
  client_operation_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('public.create','private.create','message.change','message.move','npc-private-sticker.create')),
  entity_id TEXT NOT NULL,
  PRIMARY KEY(author_actor_id,client_operation_id)
);
CREATE UNIQUE INDEX ordinary_draft_message_entity_unique
 ON ordinary_draft_message_operation(entity_id) WHERE kind IN ('public.create','private.create','npc-private-sticker.create');
CREATE TRIGGER ordinary_draft_message_operation_no_update
BEFORE UPDATE ON ordinary_draft_message_operation
BEGIN SELECT RAISE(ABORT,'ORDINARY_MESSAGE_OPERATION_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_message_operation_no_delete
BEFORE DELETE ON ordinary_draft_message_operation
BEGIN SELECT RAISE(ABORT,'ORDINARY_MESSAGE_OPERATION_IMMUTABLE'); END;
