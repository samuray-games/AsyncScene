-- Disposable closed-draft capture only; no production migration, worker,
-- live schedule, new identity, or public response fields.
-- The already confirmed ordinary text insert atomically carries its
-- immutable private decision inputs. Completion is the separate decision row.
-- Explicit capture intent on a newly accepted ordinary text. Default OFF
-- even when this disposable schema is installed; old public paths unchanged.
ALTER TABLE ordinary_draft_public_messages ADD COLUMN npc_reply_capture INTEGER NOT NULL DEFAULT 0 CHECK(npc_reply_capture IN (0,1));
CREATE TRIGGER ordinary_draft_private_npc_capture_intent_immutable
BEFORE UPDATE OF npc_reply_capture ON ordinary_draft_public_messages
WHEN NEW.npc_reply_capture<>OLD.npc_reply_capture
BEGIN SELECT RAISE(ABORT,'ORDINARY_PRIVATE_NPC_CAPTURE_INTENT_IMMUTABLE'); END;
CREATE TABLE ordinary_draft_private_npc_pending (
 owner_actor_id TEXT NOT NULL REFERENCES ordinary_draft_profile_admission(actor_id),
 source_message_id TEXT NOT NULL REFERENCES ordinary_draft_public_messages(message_id),
 source_created_at_server TEXT NOT NULL,
 roster_snapshot_json TEXT NOT NULL CHECK(json_valid(roster_snapshot_json)=1 AND json_type(roster_snapshot_json)='object'),
 choice_sample INTEGER NOT NULL CHECK(choice_sample BETWEEN 0 AND 9007199254740991),
 phrase_sample INTEGER NOT NULL CHECK(phrase_sample BETWEEN 0 AND 9007199254740991),
 choice_version TEXT NOT NULL,
 phrase_version TEXT NOT NULL,
 PRIMARY KEY(owner_actor_id,source_message_id)
);
CREATE TRIGGER ordinary_draft_private_npc_pending_capture
AFTER INSERT ON ordinary_draft_public_messages
WHEN NEW.npc_reply_capture=1 AND NEW.text IS NOT NULL AND NEW.sticker_id IS NULL AND NEW.trophy_battle_id IS NULL
BEGIN
 INSERT INTO ordinary_draft_private_npc_pending
 (owner_actor_id,source_message_id,source_created_at_server,roster_snapshot_json,choice_sample,phrase_sample,choice_version,phrase_version)
 SELECT NEW.author_actor_id,NEW.message_id,NEW.created_at_server,
   COALESCE((SELECT json_group_object(actor_id,influence) FROM
      (SELECT actor_id,influence FROM ordinary_draft_progress WHERE role='crowd' ORDER BY actor_id)),'{}'),
   (random() & 9007199254740991),(random() & 9007199254740991),
   'ordinary-default-choice-v1','ordinary-battle-reply-ru-v1';
END;
CREATE TRIGGER ordinary_draft_private_npc_pending_immutable
BEFORE UPDATE ON ordinary_draft_private_npc_pending
BEGIN SELECT RAISE(ABORT,'ORDINARY_PRIVATE_NPC_PENDING_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_private_npc_pending_no_delete
BEFORE DELETE ON ordinary_draft_private_npc_pending
BEGIN SELECT RAISE(ABORT,'ORDINARY_PRIVATE_NPC_PENDING_IMMUTABLE'); END;

-- Disposable post-ACK recovery receipt. One older source chosen for a new
-- confirmed ordinary text. No new reply decision, RNG, route or live timer.
CREATE TABLE ordinary_draft_private_npc_followup (
 owner_actor_id TEXT NOT NULL,
 trigger_source_message_id TEXT NOT NULL,
 older_source_message_id TEXT NOT NULL,
 PRIMARY KEY(owner_actor_id,trigger_source_message_id),
 FOREIGN KEY(owner_actor_id,trigger_source_message_id) REFERENCES ordinary_draft_private_npc_pending(owner_actor_id,source_message_id),
 FOREIGN KEY(owner_actor_id,older_source_message_id) REFERENCES ordinary_draft_private_npc_pending(owner_actor_id,source_message_id),
 CHECK(trigger_source_message_id<>older_source_message_id)
);
CREATE INDEX ordinary_draft_private_npc_followup_older_idx ON ordinary_draft_private_npc_followup(owner_actor_id,older_source_message_id);
CREATE TRIGGER ordinary_draft_private_npc_followup_immutable
BEFORE UPDATE ON ordinary_draft_private_npc_followup
BEGIN SELECT RAISE(ABORT,'ORDINARY_PRIVATE_NPC_FOLLOWUP_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_private_npc_followup_no_delete
BEFORE DELETE ON ordinary_draft_private_npc_followup
BEGIN SELECT RAISE(ABORT,'ORDINARY_PRIVATE_NPC_FOLLOWUP_IMMUTABLE'); END;
