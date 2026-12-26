-- Local product proposal only; no numbered or deployed migration.
-- Separate ordinary battle mode is recorded only at the native battle's birth.
CREATE TABLE ordinary_draft_battle_scope (
  battle_id TEXT PRIMARY KEY REFERENCES gameplay_battles(battle_id) ON DELETE RESTRICT,
  territory_id TEXT CHECK(territory_id IS NULL OR territory_id IN ('pond','yard','district','center')),
  npc_event_a_influence INTEGER CHECK(npc_event_a_influence IS NULL OR npc_event_a_influence>=0),
  npc_event_b_influence INTEGER CHECK(npc_event_b_influence IS NULL OR npc_event_b_influence>=0),
  CHECK((npc_event_a_influence IS NULL)=(npc_event_b_influence IS NULL))
);
-- The scope insertion is in the native creation transaction. An ordinary
-- actor may not appear in another unfinished ordinary encounter, regardless
-- of citizen/crowd role or which side it occupies. No new lock table and
-- no change to nonordinary battles. Confirmed accounting or native terminal
-- expiry/finalization releases the existing ordinary occupancy.
CREATE TRIGGER ordinary_draft_scope_participant_occupancy
BEFORE INSERT ON ordinary_draft_battle_scope
WHEN EXISTS (
 SELECT 1 FROM gameplay_battles incoming
 JOIN ordinary_draft_battle_scope existing ON existing.battle_id<>incoming.battle_id
 JOIN gameplay_battles b ON b.battle_id=existing.battle_id
 WHERE incoming.battle_id=NEW.battle_id
   AND incoming.phase NOT IN ('final','expired')
   AND b.phase NOT IN ('final','expired')
   AND NOT EXISTS (SELECT 1 FROM ordinary_draft_result r
      WHERE r.battle_id=b.battle_id AND r.battle_version=b.version)
   AND (json_extract(incoming.state_json,'$.participants.A.id') IN
       (json_extract(b.state_json,'$.participants.A.id'),json_extract(b.state_json,'$.participants.B.id'))
     OR json_extract(incoming.state_json,'$.participants.B.id') IN
       (json_extract(b.state_json,'$.participants.A.id'),json_extract(b.state_json,'$.participants.B.id')))
)
BEGIN SELECT RAISE(ABORT,'ORDINARY_PARTICIPANT_BUSY'); END;

CREATE TRIGGER ordinary_draft_scope_territory_immutable
BEFORE UPDATE ON ordinary_draft_battle_scope
WHEN NEW.battle_id<>OLD.battle_id OR NEW.territory_id IS NOT OLD.territory_id
 OR NEW.npc_event_a_influence IS NOT OLD.npc_event_a_influence OR NEW.npc_event_b_influence IS NOT OLD.npc_event_b_influence
BEGIN SELECT RAISE(ABORT,'ORDINARY_SCOPE_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_scope_no_delete
BEFORE DELETE ON ordinary_draft_battle_scope
BEGIN SELECT RAISE(ABORT,'ORDINARY_SCOPE_IMMUTABLE'); END;

-- Separate *fictional NPC event* ballots, not the personal vote gate or a
-- human identity. The one existing ordinary result/ledger owns settlement.
CREATE TABLE ordinary_draft_npc_event_ballot (
  battle_id TEXT NOT NULL REFERENCES ordinary_draft_battle_scope(battle_id) ON DELETE RESTRICT,
  slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 7),
  npc_id TEXT NOT NULL REFERENCES ordinary_draft_progress(actor_id) ON DELETE RESTRICT,
  choice TEXT NOT NULL CHECK(choice IN ('A','B')),
  gross INTEGER NOT NULL CHECK(gross IN (1,2)),
  tax INTEGER NOT NULL CHECK(tax IN (0,1)),
  net INTEGER NOT NULL CHECK(net=gross-tax),
  counted_at_ms INTEGER NOT NULL,
  PRIMARY KEY(battle_id,slot),
  UNIQUE(battle_id,npc_id)
);
CREATE TRIGGER ordinary_draft_npc_event_ballot_no_update BEFORE UPDATE ON ordinary_draft_npc_event_ballot
BEGIN SELECT RAISE(ABORT,'NPC_EVENT_BALLOT_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_npc_event_ballot_no_delete BEFORE DELETE ON ordinary_draft_npc_event_ballot
BEGIN SELECT RAISE(ABORT,'NPC_EVENT_BALLOT_IMMUTABLE'); END;
CREATE TRIGGER ordinary_draft_npc_event_ballot_scope BEFORE INSERT ON ordinary_draft_npc_event_ballot
WHEN NOT EXISTS (
 SELECT 1 FROM ordinary_draft_battle_scope s JOIN gameplay_battles b ON b.battle_id=s.battle_id
 JOIN ordinary_draft_progress p ON p.actor_id=NEW.npc_id
 WHERE s.battle_id=NEW.battle_id AND s.npc_event_a_influence IS NOT NULL AND s.npc_event_b_influence IS NOT NULL
 AND b.phase='revealed' AND json_extract(b.state_json,'$.mechanicalOutcome')='DRAW'
 AND json_extract(b.state_json,'$.socialVoteTrigger')='DRAW'
 AND json_extract(b.state_json,'$.participants.A.role')='crowd' AND json_extract(b.state_json,'$.participants.B.role')='crowd'
 AND p.role='crowd' AND NEW.npc_id NOT IN(json_extract(b.state_json,'$.participants.A.id'),json_extract(b.state_json,'$.participants.B.id'))
 AND NEW.counted_at_ms>=b.created_at_ms+60000
 AND NOT EXISTS(SELECT 1 FROM ordinary_draft_result r WHERE r.battle_id=b.battle_id)
)
BEGIN SELECT RAISE(ABORT,'NPC_EVENT_BALLOT_SCOPE_REQUIRED'); END;
