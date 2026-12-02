from __future__ import annotations
import json, sqlite3, unittest
from pathlib import Path
from tools.r400_05b_internal_close_snapshot.snapshot import SnapshotRejected, internal_closed_vote_snapshot, terminal_authority_blockers

MIGRATIONS=Path(__file__).resolve().parent.parent/"fixtures"/"migrations"
def _insert_synthetic_text_commits(db,edited_flags):
    # Keep the actual 0010 vote guard active; this fixture only seeds minimal
    # schema-valid commit rows to exercise its published count/edit conditions.
    db.execute("DROP TRIGGER trg_gameplay_text_catalog_pin_guard")
    db.execute("DROP TRIGGER trg_gameplay_text_commit_guard")
    db.execute("INSERT INTO gameplay_battle_text_catalogs VALUES(?,?,?,?,?,?,?)",
        ("battle-synth","synthetic-v1","chat01-unicode-words-ucd-15.0.0-v2",4,"a"*64,1,1))
    for side,(attack_edited,defense_edited) in zip(("A","B"),edited_flags):
        db.execute("INSERT INTO gameplay_battle_text_commits VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            ("battle-synth",side,"synthetic-v1","chat01-unicode-words-ucd-15.0.0-v2",1,2,
             "command-"+side,"fingerprint-"+side,"b"*64,1,"attack-"+side,"attack text","attack-signature",
             attack_edited,"defense-"+side,"defense text","defense-signature",defense_edited,2))

def fixture_db(*,parent_status="open",configure=True,close=True,trigger_reason="DRAW",
               social_vote_trigger=None,mechanical_outcome="DRAW",edited_flags=None,
               bypass_vote_gate=False,create_parent=True,state_json_raw=None):
    db=sqlite3.connect(":memory:"); db.execute("PRAGMA foreign_keys=ON")
    names=["0001_tactical_state.sql","0002_battle_capabilities.sql","0003_idempotent_battle_creation.sql","0004_capability_generation.sql","0005_participant_transition_fence.sql","0006_creation_recovery_lifecycle.sql","0007_capability_operator_lifecycle.sql","0008_chat05a_people_and_votes.sql","0009_chat05a_authored_text_commits.sql","0010_chat05a_authored_vote_triggers.sql"]
    for n in names: db.executescript((MIGRATIONS/n).read_text())
    if social_vote_trigger is None: social_vote_trigger=trigger_reason
    battle_state=state_json_raw if state_json_raw is not None else json.dumps({"phase":"revealed","mechanicalOutcome":mechanical_outcome,"socialVoteTrigger":social_vote_trigger})
    db.execute("INSERT INTO gameplay_battles VALUES(?,?,?,?,?,?,?)",("battle-synth",1,"tactical_v1","revealed",battle_state,1,1))
    for person,side in (("person-a","A"),("person-b","B")):
        db.execute("INSERT INTO gameplay_persons VALUES(?,?)",(person,1)); db.execute("INSERT INTO gameplay_battle_persons VALUES(?,?,?)",("battle-synth",side,person))
        db.execute("INSERT INTO gameplay_battle_spectator_capabilities (battle_id,person_id,token_sha256,created_at_ms,status,generation) VALUES(?,?,?,?,?,?)",("battle-synth",person,(person.encode().hex()*32)[:64],1,"active",1))
    for person in ("voter-a","voter-b"):
        db.execute("INSERT INTO gameplay_persons VALUES(?,?)",(person,1))
        db.execute("INSERT INTO gameplay_battle_spectator_capabilities (battle_id,person_id,token_sha256,created_at_ms,status,generation) VALUES(?,?,?,?,?,?)",("battle-synth",person,(person.encode().hex()*32)[:64],1,"active",1))
    if edited_flags is not None: _insert_synthetic_text_commits(db,edited_flags)
    if bypass_vote_gate: db.execute("DROP TRIGGER trg_gameplay_social_vote_gate")
    if create_parent: db.execute("INSERT INTO gameplay_social_votes VALUES(?,?,?,?,?)",("vote-synth","battle-synth",trigger_reason,parent_status,100))
    db.executescript((MIGRATIONS/"0011_chat05b_vote_deadlines_and_fill.sql").read_text())
    if configure and create_parent:
        db.execute("UPDATE gameplay_social_vote_deadlines SET status='open',duration_ms=10,deadline_at_ms=110,quorum=3 WHERE vote_id='vote-synth'")
        for person,choice in (("voter-a","A"),("voter-b","B")):
            db.execute("INSERT INTO gameplay_social_ballots VALUES(?,?,?,?,?,?)",("vote-synth",person,choice,(person.encode().hex()*32)[:64],1,105))
        db.execute("INSERT INTO gameplay_social_npc_ballots VALUES(?,?,?,?,?)",("vote-synth",1,"chat05b-deterministic-fixture-v1","A",110))
        if close: db.execute("UPDATE gameplay_social_vote_deadlines SET status='closed',closed_at_ms=110,human_count=2,npc_count=1,count_a=2,count_b=1,final_choice='A' WHERE vote_id='vote-synth'")
    db.commit(); return db

class SnapshotTests(unittest.TestCase):
    def test_recount_no_mutation_and_repeatable_snapshot(self):
        db=fixture_db()
        tables=("gameplay_social_votes","gameplay_social_vote_deadlines","gameplay_social_ballots","gameplay_social_npc_ballots")
        before=[db.execute("SELECT * FROM "+t+" ORDER BY 1").fetchall() for t in tables]
        x=internal_closed_vote_snapshot(db,battle_id="battle-synth",vote_id="vote-synth")
        y=internal_closed_vote_snapshot(db,battle_id="battle-synth",vote_id="vote-synth")
        self.assertEqual(before,[db.execute("SELECT * FROM "+t+" ORDER BY 1").fetchall() for t in tables]); self.assertEqual(x,y)
        self.assertEqual(x["verdict"],"INTERNAL_CLOSED_VOTE_SNAPSHOT"); self.assertEqual(x["terminalAuthority"],"NOT_ESTABLISHED")
        self.assertEqual(x["ballotRecount"],{"human":2,"npc":1,"A":2,"B":1,"quorum":3,"majorityChoice":"A"})
        self.assertEqual(x["parentVote"]["immutableLegacyStatus"],"open"); self.assertEqual(x["sidecar"]["status"],"closed")
        self.assertEqual(x["ballots"][0]["parentVoteId"],"vote-synth"); self.assertEqual(x["ballots"][0]["identity"],{"personId":"voter-a"})
        self.assertEqual(x["ballots"][2]["identity"],{"fixtureSlot":1,"fixtureVersion":"chat05b-deterministic-fixture-v1"})
        self.assertEqual(x["sidecarDigestStatus"],"COMPUTED_ONLY_NOT_PERSISTED_BY_0011")
        self.assertEqual(x["consumerCompatibility"]["terminalRecordSidecarShape"],"COMPATIBLE")
        self.assertEqual(x["consumerCompatibility"]["terminalRecordClosedVoteValidation"],"BLOCKED_NO_VERIFIED_V129_FINAL_RECEIPT_OR_PERSISTED_DIGEST")
    def test_legacy_parent_status_is_not_lifecycle_finality(self):
        x=internal_closed_vote_snapshot(fixture_db(),battle_id="battle-synth",vote_id="vote-synth")
        self.assertEqual(x["sidecar"]["status"],"closed"); self.assertEqual(x["parentVote"]["immutableLegacyStatus"],"open")
    def test_wrong_battle_or_vote_identity_rejected(self):
        db=fixture_db()
        with self.assertRaisesRegex(SnapshotRejected,"PARENT_VOTE_BATTLE_BINDING_MISMATCH"): internal_closed_vote_snapshot(db,battle_id="wrong",vote_id="vote-synth")
        with self.assertRaisesRegex(SnapshotRejected,"PARENT_VOTE_NOT_FOUND_OR_CONFLICTING"): internal_closed_vote_snapshot(db,battle_id="battle-synth",vote_id="missing")
    def test_unconfigured_open_and_legacy_closed_rejected(self):
        db=fixture_db(configure=False)
        with self.assertRaisesRegex(SnapshotRejected,"CLOSED_SIDECAR_REQUIRED"): internal_closed_vote_snapshot(db,battle_id="battle-synth",vote_id="vote-synth")
        db=fixture_db(close=False)
        with self.assertRaisesRegex(SnapshotRejected,"CLOSED_SIDECAR_REQUIRED"): internal_closed_vote_snapshot(db,battle_id="battle-synth",vote_id="vote-synth")
        db=fixture_db(parent_status="closed",configure=False)
        self.assertEqual(db.execute("SELECT status FROM gameplay_social_vote_deadlines").fetchone()[0],"legacy_closed")
        with self.assertRaisesRegex(SnapshotRejected,"CLOSED_SIDECAR_REQUIRED"): internal_closed_vote_snapshot(db,battle_id="battle-synth",vote_id="vote-synth")
    def test_missing_sidecar_rejected(self):
        db=fixture_db(); db.execute("DROP TRIGGER trg_gameplay_social_vote_deadline_no_delete"); db.execute("PRAGMA foreign_keys=OFF"); db.execute("DELETE FROM gameplay_social_vote_deadlines")
        with self.assertRaisesRegex(SnapshotRejected,"CLOSED_SIDECAR_MISSING_OR_CONFLICTING"): internal_closed_vote_snapshot(db,battle_id="battle-synth",vote_id="vote-synth")
    def test_sidecar_tally_corruption_rejected(self):
        db=fixture_db(); db.execute("DROP TRIGGER trg_gameplay_social_vote_deadline_update_guard"); db.execute("UPDATE gameplay_social_vote_deadlines SET count_a=1,count_b=2,final_choice='B'")
        with self.assertRaisesRegex(SnapshotRejected,"CLOSED_SIDECAR_BALLOT_TALLY_MISMATCH"): internal_closed_vote_snapshot(db,battle_id="battle-synth",vote_id="vote-synth")
    def test_missing_ballot_row_conflict_rejected(self):
        db=fixture_db(); db.execute("DROP TRIGGER trg_gameplay_social_ballot_no_delete"); db.execute("DELETE FROM gameplay_social_ballots WHERE person_id='voter-a'")
        with self.assertRaisesRegex(SnapshotRejected,"CLOSED_SIDECAR_BALLOT_SOURCE_COUNT_MISMATCH"): internal_closed_vote_snapshot(db,battle_id="battle-synth",vote_id="vote-synth")
    def test_actual_schema_blocks_reopening_and_duplicate_ballot_identity(self):
        db=fixture_db(); old=db.execute("SELECT * FROM gameplay_social_vote_deadlines").fetchone()
        with self.assertRaises(sqlite3.IntegrityError): db.execute("UPDATE gameplay_social_vote_deadlines SET status='open'")
        with self.assertRaises(sqlite3.IntegrityError): db.execute("INSERT INTO gameplay_social_ballots VALUES(?,?,?,?,?,?)",("vote-synth","person-a","B","f"*64,1,105))
        self.assertEqual(db.execute("SELECT * FROM gameplay_social_vote_deadlines").fetchone(),old)
    def test_actual_terminal_projection_and_canonical_digest(self):
        from tools.chat05c_k2_terminal_record import terminal_record
        db=fixture_db(); x=internal_closed_vote_snapshot(db,battle_id="battle-synth",vote_id="vote-synth")
        self.assertEqual(x["canonicalSidecarSha256"],terminal_record.sha256_text(terminal_record.canonical(x["sidecar"])))
        row=db.execute("SELECT vote_id,status,final_choice,count_a,count_b,human_count,npc_count,quorum,deadline_at_ms,closed_at_ms FROM gameplay_social_vote_deadlines").fetchone()
        self.assertEqual(terminal_record._sidecar_context(row),x["sidecar"])
    def test_npc_cast_at_closed_at_boundary_is_included(self):
        db=fixture_db()
        x=internal_closed_vote_snapshot(db,battle_id="battle-synth",vote_id="vote-synth")
        npc=db.execute("SELECT cast_at_ms FROM gameplay_social_npc_ballots WHERE vote_id='vote-synth'").fetchone()[0]
        self.assertEqual(npc,x["sidecar"]["closed_at_ms"])
        self.assertEqual(x["ballotRecount"]["npc"],1)

    def test_npc_cast_after_close_rejected_without_mutation_and_preserves_caller_transaction(self):
        db=fixture_db()
        db.execute("DROP TRIGGER trg_gameplay_social_npc_ballot_no_update")
        db.execute("UPDATE gameplay_social_npc_ballots SET cast_at_ms=111 WHERE vote_id='vote-synth'")
        db.commit()
        db.execute("BEGIN")
        db.execute("INSERT INTO gameplay_persons VALUES('caller-rejection-sentinel',1)")
        tables=("gameplay_social_votes","gameplay_social_vote_deadlines","gameplay_social_ballots","gameplay_social_npc_ballots")
        before=[db.execute("SELECT * FROM "+t+" ORDER BY 1").fetchall() for t in tables]
        with self.assertRaisesRegex(SnapshotRejected,"NPC_BALLOT_IDENTITY_OR_TIME_INVALID"):
            internal_closed_vote_snapshot(db,battle_id="battle-synth",vote_id="vote-synth")
        self.assertTrue(db.in_transaction)
        self.assertEqual(before,[db.execute("SELECT * FROM "+t+" ORDER BY 1").fetchall() for t in tables])
        self.assertEqual(db.execute("SELECT person_id FROM gameplay_persons WHERE person_id='caller-rejection-sentinel'").fetchone(),("caller-rejection-sentinel",))
        db.rollback()
        self.assertFalse(db.in_transaction)
        self.assertIsNone(db.execute("SELECT person_id FROM gameplay_persons WHERE person_id='caller-rejection-sentinel'").fetchone())

    def test_snapshot_preserves_caller_transaction_on_success(self):
        db=fixture_db()
        db.execute("BEGIN")
        db.execute("INSERT INTO gameplay_persons VALUES('caller-success-sentinel',1)")
        x=internal_closed_vote_snapshot(db,battle_id="battle-synth",vote_id="vote-synth")
        self.assertEqual(x["verdict"],"INTERNAL_CLOSED_VOTE_SNAPSHOT")
        self.assertTrue(db.in_transaction)
        self.assertEqual(db.execute("SELECT person_id FROM gameplay_persons WHERE person_id='caller-success-sentinel'").fetchone(),("caller-success-sentinel",))
        db.rollback()
        self.assertFalse(db.in_transaction)
        self.assertIsNone(db.execute("SELECT person_id FROM gameplay_persons WHERE person_id='caller-success-sentinel'").fetchone())

    def test_both_snapshot_accepts_actual_draw_with_two_commits_and_an_edit(self):
        db=fixture_db(trigger_reason="BOTH",edited_flags=((1,0),(0,0)))
        tables=("gameplay_battles","gameplay_battle_text_catalogs","gameplay_battle_text_commits","gameplay_social_votes","gameplay_social_vote_deadlines","gameplay_social_ballots","gameplay_social_npc_ballots")
        before=[db.execute("SELECT * FROM "+t+" ORDER BY 1").fetchall() for t in tables]
        x=internal_closed_vote_snapshot(db,battle_id="battle-synth",vote_id="vote-synth")
        after=[db.execute("SELECT * FROM "+t+" ORDER BY 1").fetchall() for t in tables]
        self.assertEqual(before,after)
        self.assertEqual(x["parentVote"]["triggerReason"],"BOTH")
        self.assertEqual(x["verdict"],"INTERNAL_CLOSED_VOTE_SNAPSHOT")
        self.assertEqual(x["terminalAuthority"],"NOT_ESTABLISHED")
        self.assertEqual(x["ballotRecount"],{"human":2,"npc":1,"A":2,"B":1,"quorum":3,"majorityChoice":"A"})

    def test_both_actual_0010_guard_rejects_missing_or_unedited_commits(self):
        for flags in (None,((0,0),(0,0))):
            with self.subTest(flags=flags):
                db=fixture_db(trigger_reason="BOTH",edited_flags=flags,create_parent=False,configure=False)
                with self.assertRaisesRegex(sqlite3.IntegrityError,"SOCIAL_VOTE_TRIGGER_NOT_MET"):
                    db.execute("INSERT INTO gameplay_social_votes VALUES(?,?,?,?,?)",("vote-synth","battle-synth","BOTH","open",100))
                self.assertEqual(db.execute("SELECT COUNT(*) FROM gameplay_social_votes").fetchone()[0],0)
                self.assertEqual(db.execute("SELECT COUNT(*) FROM gameplay_social_vote_deadlines").fetchone()[0],0)

    def test_both_snapshot_rejects_missing_edited_commit_without_mutation(self):
        db=fixture_db(trigger_reason="BOTH",bypass_vote_gate=True)
        tables=("gameplay_battles","gameplay_battle_text_catalogs","gameplay_battle_text_commits","gameplay_social_votes","gameplay_social_vote_deadlines","gameplay_social_ballots","gameplay_social_npc_ballots")
        before=[db.execute("SELECT * FROM "+t+" ORDER BY 1").fetchall() for t in tables]
        with self.assertRaisesRegex(SnapshotRejected,"PARENT_VOTE_BOTH_EDITED_COMMITS_REQUIRED"):
            internal_closed_vote_snapshot(db,battle_id="battle-synth",vote_id="vote-synth")
        self.assertEqual(before,[db.execute("SELECT * FROM "+t+" ORDER BY 1").fetchall() for t in tables])

    def test_both_snapshot_rejects_non_draw_and_mismatched_state(self):
        cases=(
            ({"mechanical_outcome":"A_WIN","edited_flags":((1,0),(0,0))},"PARENT_VOTE_TRIGGER_MECHANICAL_OUTCOME_INVALID"),
            ({"social_vote_trigger":"DRAW","edited_flags":((1,0),(0,0))},"PARENT_VOTE_TRIGGER_STATE_MISMATCH"),
        )
        for options,code in cases:
            with self.subTest(code=code):
                db=fixture_db(trigger_reason="BOTH",bypass_vote_gate=True,**options)
                with self.assertRaisesRegex(SnapshotRejected,code):
                    internal_closed_vote_snapshot(db,battle_id="battle-synth",vote_id="vote-synth")

    def test_duplicate_json_key_uses_sqlite_0010_first_key_semantics(self):
        duplicate_state='{"phase":"revealed","mechanicalOutcome":"DRAW","socialVoteTrigger":"DRAW","socialVoteTrigger":"BOTH"}'
        self.assertEqual(sqlite3.connect(":memory:").execute("SELECT json_extract(?, '$.socialVoteTrigger')",(duplicate_state,)).fetchone()[0],"DRAW")
        db=fixture_db(trigger_reason="BOTH",edited_flags=((1,0),(0,0)),bypass_vote_gate=True,state_json_raw=duplicate_state)
        tables=("gameplay_battles","gameplay_battle_text_catalogs","gameplay_battle_text_commits","gameplay_social_votes","gameplay_social_vote_deadlines","gameplay_social_ballots","gameplay_social_npc_ballots")
        before=[db.execute("SELECT * FROM "+t+" ORDER BY 1").fetchall() for t in tables]
        with self.assertRaisesRegex(SnapshotRejected,"PARENT_VOTE_TRIGGER_STATE_MISMATCH"):
            internal_closed_vote_snapshot(db,battle_id="battle-synth",vote_id="vote-synth")
        self.assertEqual(before,[db.execute("SELECT * FROM "+t+" ORDER BY 1").fetchall() for t in tables])

    def test_draw_snapshot_preserves_catalog_and_two_unedited_commit_path(self):
        db=fixture_db(trigger_reason="DRAW",edited_flags=((0,0),(0,0)))
        x=internal_closed_vote_snapshot(db,battle_id="battle-synth",vote_id="vote-synth")
        self.assertEqual(x["parentVote"]["triggerReason"],"DRAW")
        self.assertEqual(x["verdict"],"INTERNAL_CLOSED_VOTE_SNAPSHOT")

    def test_draw_actual_0010_guard_rejects_edited_text_commits(self):
        db=fixture_db(trigger_reason="DRAW",edited_flags=((1,0),(0,0)),create_parent=False,configure=False)
        with self.assertRaisesRegex(sqlite3.IntegrityError,"SOCIAL_VOTE_TRIGGER_NOT_MET"):
            db.execute("INSERT INTO gameplay_social_votes VALUES(?,?,?,?,?)",("vote-synth","battle-synth","DRAW","open",100))
        self.assertEqual(db.execute("SELECT COUNT(*) FROM gameplay_social_votes").fetchone()[0],0)

    def test_authored_text_remains_unsupported_by_internal_snapshot(self):
        db=fixture_db(trigger_reason="AUTHORED_TEXT",mechanical_outcome="A_WIN",edited_flags=((1,0),(0,0)))
        before=db.execute("SELECT * FROM gameplay_social_votes").fetchall()
        with self.assertRaisesRegex(SnapshotRejected,"PARENT_VOTE_TRIGGER_UNSUPPORTED"):
            internal_closed_vote_snapshot(db,battle_id="battle-synth",vote_id="vote-synth")
        self.assertEqual(before,db.execute("SELECT * FROM gameplay_social_votes").fetchall())

    def test_authority_blockers_are_explicit(self):
        self.assertEqual(terminal_authority_blockers(),("NO_VERIFIED_V129_FINAL_RECEIPT_OR_ISSUER_PROOF","NO_PERSISTED_05B_SIDECAR_DIGEST","NO_CONFIRMED_BATTLE_SNAPSHOT_BINDING","NO_AUTHENTICATED_TERMINAL_WRITE_AUTHORITY"))

if __name__=="__main__": unittest.main()
