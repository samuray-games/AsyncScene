-- Disposable fixture only, not a production migration or new user identity.
-- A decision is keyed to a confirmed ordinary authored text. A withheld
-- reaction has a private decision row but never a mailbox entry.
CREATE TABLE ordinary_draft_private_npc_reply (
 owner_actor_id TEXT NOT NULL REFERENCES ordinary_draft_profile_admission(actor_id),
 source_message_id TEXT NOT NULL REFERENCES ordinary_draft_public_messages(message_id),
 decision TEXT NOT NULL CHECK(decision IN ('none','reply')),
 reply_id TEXT UNIQUE,
 npc_id TEXT,
 reply_text TEXT,
 created_at_server TEXT NOT NULL,
 PRIMARY KEY(owner_actor_id,source_message_id),
 CHECK((decision='none' AND reply_id IS NULL AND npc_id IS NULL AND reply_text IS NULL) OR
       (decision='reply' AND reply_id IS NOT NULL AND npc_id IS NOT NULL AND
        reply_text IS NOT NULL AND length(trim(reply_text)) BETWEEN 1 AND 1000))
);
CREATE TRIGGER ordinary_draft_private_npc_reply_source
BEFORE INSERT ON ordinary_draft_private_npc_reply
WHEN NOT EXISTS(SELECT 1 FROM ordinary_draft_public_messages m
 WHERE m.message_id=NEW.source_message_id AND m.author_actor_id=NEW.owner_actor_id
   AND m.text IS NOT NULL AND m.sticker_id IS NULL AND m.trophy_battle_id IS NULL)
BEGIN SELECT RAISE(ABORT,'ORDINARY_PRIVATE_NPC_REPLY_SOURCE_REQUIRED'); END;
CREATE TRIGGER ordinary_draft_private_npc_reply_immutable
BEFORE UPDATE ON ordinary_draft_private_npc_reply
BEGIN SELECT RAISE(ABORT,'ORDINARY_PRIVATE_NPC_REPLY_IMMUTABLE'); END;
-- Preserve the decision in this disposable draft during ordinary play.
-- Account retention/erasure policy is outside this fixture.
CREATE TRIGGER ordinary_draft_private_npc_reply_no_delete
BEFORE DELETE ON ordinary_draft_private_npc_reply
BEGIN SELECT RAISE(ABORT,'ORDINARY_PRIVATE_NPC_REPLY_IMMUTABLE'); END;

-- Disposable own outgoing sticker; never a citizen or NPC reply.
CREATE TABLE ordinary_draft_private_npc_sticker (
 message_id TEXT NOT NULL UNIQUE,
 owner_actor_id TEXT NOT NULL REFERENCES ordinary_draft_profile_admission(actor_id),
 client_operation_id TEXT NOT NULL,
 npc_id TEXT NOT NULL,
 sticker_id TEXT NOT NULL CHECK(sticker_id IN ('046-0001','046-0002','046-0003','046-0004','046-0005','046-0006','046-0007','046-0008','046-0009','046-0010','046-0011','046-0012')),
 created_at_server TEXT NOT NULL,
 PRIMARY KEY(owner_actor_id,client_operation_id)
);
CREATE TRIGGER ordinary_draft_private_npc_sticker_immutable
BEFORE UPDATE ON ordinary_draft_private_npc_sticker
WHEN NEW.message_id<>OLD.message_id OR NEW.owner_actor_id<>OLD.owner_actor_id OR NEW.client_operation_id<>OLD.client_operation_id OR NEW.npc_id<>OLD.npc_id OR NEW.sticker_id<>OLD.sticker_id OR NEW.created_at_server<>OLD.created_at_server
BEGIN SELECT RAISE(ABORT,'ORDINARY_NPC_STICKER_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_private_npc_sticker_no_delete
BEFORE DELETE ON ordinary_draft_private_npc_sticker
BEGIN SELECT RAISE(ABORT,'ORDINARY_NPC_STICKER_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_private_npc_sticker_scope
BEFORE INSERT ON ordinary_draft_private_npc_sticker
WHEN EXISTS(SELECT 1 FROM ordinary_draft_message_operation r WHERE r.author_actor_id=NEW.owner_actor_id AND r.client_operation_id=NEW.client_operation_id AND r.kind<>'npc-private-sticker.create')
BEGIN SELECT RAISE(ABORT,'ORDINARY_MESSAGE_OPERATION_CONFLICT'); END;
CREATE TRIGGER ordinary_draft_private_npc_sticker_receipt
AFTER INSERT ON ordinary_draft_private_npc_sticker
BEGIN INSERT INTO ordinary_draft_message_operation(author_actor_id,client_operation_id,kind,entity_id)
VALUES(NEW.owner_actor_id,NEW.client_operation_id,'npc-private-sticker.create',NEW.message_id); END;
