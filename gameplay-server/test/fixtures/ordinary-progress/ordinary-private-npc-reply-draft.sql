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
