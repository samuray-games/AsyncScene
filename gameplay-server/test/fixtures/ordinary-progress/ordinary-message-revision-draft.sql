-- Isolated author revisions on ordinary public/private text only. Original
-- message rows and audience remain immutable; tombstone is a read projection.
CREATE TABLE ordinary_draft_message_revision (
  message_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision>=2),
  author_actor_id TEXT NOT NULL REFERENCES ordinary_draft_profile_admission(actor_id),
  client_operation_id TEXT NOT NULL,
  canonical_operation TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('edit','delete')),
  text TEXT,
  created_at_server TEXT NOT NULL,
  CHECK((action='edit' AND text IS NOT NULL AND length(trim(text))>0) OR (action='delete' AND text IS NULL)),
  PRIMARY KEY(message_id,revision),
  UNIQUE(author_actor_id,client_operation_id)
);
CREATE TRIGGER ordinary_draft_revision_operation_scope
BEFORE INSERT ON ordinary_draft_message_revision
WHEN EXISTS(SELECT 1 FROM ordinary_draft_message_operation r
 WHERE r.author_actor_id=NEW.author_actor_id AND r.client_operation_id=NEW.client_operation_id AND r.kind<>'message.change')
BEGIN SELECT RAISE(ABORT,'ORDINARY_MESSAGE_OPERATION_CONFLICT'); END;
CREATE TRIGGER ordinary_draft_revision_operation_receipt
AFTER INSERT ON ordinary_draft_message_revision
BEGIN
 INSERT INTO ordinary_draft_message_operation(author_actor_id,client_operation_id,kind,entity_id)
 VALUES(NEW.author_actor_id,NEW.client_operation_id,'message.change',NEW.message_id);
END;
CREATE TRIGGER ordinary_draft_revision_immutable
BEFORE UPDATE ON ordinary_draft_message_revision
WHEN NEW.message_id<>OLD.message_id OR NEW.revision<>OLD.revision OR NEW.author_actor_id<>OLD.author_actor_id OR
 NEW.client_operation_id<>OLD.client_operation_id OR NEW.canonical_operation<>OLD.canonical_operation OR
 NEW.action<>OLD.action OR NEW.text IS NOT OLD.text OR NEW.created_at_server<>OLD.created_at_server
BEGIN SELECT RAISE(ABORT,'ORDINARY_MESSAGE_REVISION_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_revision_no_delete
BEFORE DELETE ON ordinary_draft_message_revision
BEGIN SELECT RAISE(ABORT,'ORDINARY_MESSAGE_REVISION_IMMUTABLE'); END;
CREATE VIEW ordinary_draft_message_source AS
 SELECT sequence,message_id,'public' AS channel,'public-main' AS conversation_id,author_actor_id,author_display_name,
   NULL AS recipient_actor_id,NULL AS recipient_display_name,text,created_at_server,sticker_id,trophy_battle_id,trophy_summary_json
 FROM ordinary_draft_public_messages
 UNION ALL
 SELECT sequence,message_id,'private' AS channel,conversation_id,author_actor_id,author_display_name,
   recipient_actor_id,recipient_display_name,text,created_at_server,sticker_id,NULL AS trophy_battle_id,NULL AS trophy_summary_json
 FROM ordinary_draft_private_messages;
CREATE VIEW ordinary_draft_message_current AS
 SELECT m.sequence,m.message_id,m.channel,m.conversation_id,m.author_actor_id,m.author_display_name,
   m.recipient_actor_id,m.recipient_display_name,
   CASE WHEN r.action='delete' THEN NULL WHEN r.action='edit' THEN r.text ELSE m.text END AS text,
   m.created_at_server,m.sticker_id,m.trophy_battle_id,m.trophy_summary_json,COALESCE(r.revision,1) AS revision,
   CASE WHEN r.action='delete' THEN 'deleted' ELSE 'active' END AS state
 FROM ordinary_draft_message_source m
 LEFT JOIN ordinary_draft_message_revision r ON r.message_id=m.message_id
 AND r.revision=(SELECT MAX(x.revision) FROM ordinary_draft_message_revision x WHERE x.message_id=m.message_id);
-- Text mutation contracts must never reinterpret an official sticker as text.
CREATE TRIGGER ordinary_draft_revision_text_only
BEFORE INSERT ON ordinary_draft_message_revision
WHEN EXISTS(SELECT 1 FROM ordinary_draft_message_source m WHERE m.message_id=NEW.message_id AND (m.sticker_id IS NOT NULL OR m.trophy_battle_id IS NOT NULL))
BEGIN SELECT RAISE(ABORT,'ORDINARY_MESSAGE_NOT_TEXT'); END;
