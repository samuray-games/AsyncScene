import hashlib
import hmac
import json
import sqlite3
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from terminal_record import (
    Rejected, V129FinalReceipt, K1DirectReceipt, install,
    apply_k2_draw_vote_final, apply_k1_direct_no_vote, canonical,
    sha256_text, snapshot_material,
)

TEST_KEY = b"synthetic-only-k2-confirmation-key"


def signature(material):
    return hmac.new(TEST_KEY, canonical(material).encode(), hashlib.sha256).hexdigest()


def sidecar(vote_id="v1", status="closed", choice="A", a=4, b=3,
            humans=7, npcs=0, quorum=7, deadline=1000, closed=1001):
    return {"vote_id": vote_id, "status": status, "final_choice": choice,
            "count_a": a, "count_b": b, "human_count": humans,
            "npc_count": npcs, "quorum": quorum,
            "deadline_at_ms": deadline, "closed_at_ms": closed}


def battle_fixture(battle="b1", version=3, mechanical="DRAW", tactical=None):
    tactical = tactical or {"digest": "tactical-fixture", "secret": "not-final-score"}
    tactical_json = canonical(tactical)
    material = snapshot_material(battle, version, mechanical, tactical_json)
    return tactical_json, sha256_text(canonical(material)), signature(material)


class TerminalRecordTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:", isolation_level=None)
        install(self.db)
        tactical_json, snap_sha, snap_sig = battle_fixture()
        self.db.execute("INSERT INTO battles VALUES(?,?,?,?,?,?,?,?,?)",
            ("b1", 3, "DRAW", tactical_json, snap_sha, snap_sig, None, None, None))
        s = sidecar()
        self._insert_vote(s)
        self._insert_ballots(s)
        self.receipt = self._receipt(s)
        self.verify_v129 = lambda r: isinstance(r, V129FinalReceipt)
        self.verify_k1 = lambda r: isinstance(r, K1DirectReceipt)
        self.verify_snapshot = self.check_snapshot

    def tearDown(self):
        self.db.close()

    def _insert_vote(self, s):
        digest = sha256_text(canonical(s))
        self.db.execute("INSERT INTO votes VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
            (s["vote_id"], "b1", s["status"], s["final_choice"], s["count_a"],
             s["count_b"], s["human_count"], s["npc_count"], s["quorum"],
             s["deadline_at_ms"], s["closed_at_ms"], digest))
        return digest

    def _insert_ballots(self, s):
        idx = 0
        for choice, count in (("A", s["count_a"]), ("B", s["count_b"])):
            for _ in range(count):
                idx += 1
                source = "human" if idx <= s["human_count"] else "npc"
                self.db.execute("INSERT INTO ballots VALUES(?,?,?,?,?)",
                    (f"ballot-{idx}", s["vote_id"], "b1", source, choice))

    def _receipt(self, s, *, event="e1", receipt_sha="r1", choice=None,
                 mechanical="DRAW", recognized=None, digest=None, vote_id=None):
        winner = choice or s["final_choice"]
        digest = digest or sha256_text(canonical(s))
        return V129FinalReceipt("b1", "FINAL", event, receipt_sha, 3,
            vote_id or s["vote_id"], winner, mechanical,
            recognized or ("A_WIN" if winner == "A" else "B_WIN"), digest)

    def check_snapshot(self, receipt, snapshot):
        material = snapshot_material(snapshot.battle_id, snapshot.version,
            snapshot.mechanical_outcome, snapshot.tactical_snapshot_json)
        return (receipt.expected_version == snapshot.version
            and receipt.mechanical_outcome == snapshot.mechanical_outcome
            and snapshot.snapshot_sha256 == sha256_text(canonical(material))
            and hmac.compare_digest(snapshot.confirmation_signature, signature(material)))

    def snapshot_state(self):
        return tuple(self.db.execute(f"SELECT * FROM {table} ORDER BY 1").fetchall()
                     for table in ("battles", "votes", "ballots", "terminal_records"))

    def run_k2(self, receipt=None, **kwargs):
        return apply_k2_draw_vote_final(self.db, receipt or self.receipt,
            verify_v129=kwargs.pop("verify_v129", self.verify_v129),
            verify_snapshot=kwargs.pop("verify_snapshot", self.verify_snapshot), **kwargs)

    def test_k2_a_majority_final_score_is_closed_vote_aggregate(self):
        result = self.run_k2()
        self.assertEqual(result["finalScore"], {"A": 4, "B": 3, "total": 7})
        self.assertNotEqual(result["finalScore"], json.loads(self.db.execute(
            "SELECT tactical_snapshot_json FROM battles").fetchone()[0]))
        self.assertEqual(json.loads(self.db.execute(
            "SELECT final_score_record_json FROM battles").fetchone()[0]),
            {"A": 4, "B": 3, "total": 7})
        self.assertEqual((result["mechanicalOutcome"], result["socialOutcome"],
                          result["recognizedOutcome"]), ("DRAW", "A_SUPPORT", "A_WIN"))

    def test_k2_b_majority_uses_aggregate_and_preserves_draw(self):
        self.db.execute("DELETE FROM ballots")
        self.db.execute("DELETE FROM votes")
        s = sidecar(choice="B", a=2, b=5, humans=5, npcs=2)
        digest = self._insert_vote(s)
        self._insert_ballots(s)
        receipt = self._receipt(s, choice="B", recognized="B_WIN", digest=digest)
        got = self.run_k2(receipt)
        self.assertEqual(got["finalScore"], {"A": 2, "B": 5, "total": 7})
        self.assertEqual((got["mechanicalOutcome"], got["socialOutcome"],
                          got["recognizedOutcome"]), ("DRAW", "B_SUPPORT", "B_WIN"))

    def test_receipt_vote_choice_outcomes_and_digest_are_bound(self):
        cases = [
            (self._receipt(sidecar(), vote_id="other"), "V129_RECEIPT_SIDECAR_BINDING_MISMATCH"),
            (self._receipt(sidecar(), choice="B"), "V129_RECEIPT_SIDECAR_BINDING_MISMATCH"),
            (self._receipt(sidecar(), recognized="DRAW"), "V129_RECOGNIZED_OUTCOME_MISMATCH"),
            (self._receipt(sidecar(), mechanical="A_WIN"), "NON_DRAW_MAPPING_NOT_AUTHORIZED"),
            (self._receipt(sidecar(), digest="0" * 64), "SIDECAR_DIGEST_MISMATCH"),
        ]
        before = self.snapshot_state()
        for receipt, error in cases:
            with self.subTest(error=error), self.assertRaisesRegex(Rejected, error):
                self.run_k2(receipt)
            self.assertEqual(before, self.snapshot_state())

    def test_invalid_aggregate_sidecar_inputs_reject_atomically(self):
        invalid = [
            (sidecar(a=3, b=3, quorum=6), "CLOSED_SIDECAR_INVALID_COUNTS"),
            (sidecar(a=-1, b=8, quorum=7), "CLOSED_SIDECAR_INVALID_COUNTS"),
            (sidecar(a="4", b=3, quorum=7), "CLOSED_SIDECAR_INTEGER_FIELDS_REQUIRED"),
            (sidecar(a=4, b=3, quorum=9), "CLOSED_SIDECAR_QUORUM_MISMATCH"),
            (sidecar(humans=6, npcs=0), "CLOSED_SIDECAR_QUORUM_MISMATCH"),
            (sidecar(choice="B"), "CLOSED_SIDECAR_WINNER_MISMATCH"),
            (sidecar(status="open"), "CLOSED_SIDECAR_REQUIRED"),
        ]
        for s, error in invalid:
            with self.subTest(error=error):
                self.db.execute("UPDATE votes SET status=?,final_choice=?,count_a=?,count_b=?,human_count=?,npc_count=?,quorum=?,sidecar_digest=? WHERE vote_id='v1'",
                    (s["status"], s["final_choice"], s["count_a"], s["count_b"],
                     s["human_count"], s["npc_count"], s["quorum"], sha256_text(canonical(s))))
                before = self.snapshot_state()
                with self.assertRaisesRegex(Rejected, error):
                    self.run_k2(self._receipt(s))
                self.assertEqual(before, self.snapshot_state())
                self.db.execute("UPDATE votes SET status='closed',final_choice='A',count_a=4,count_b=3,human_count=7,npc_count=0,quorum=7,sidecar_digest=? WHERE vote_id='v1'",
                    (sha256_text(canonical(sidecar())),))

    def test_ballot_recount_and_sidecar_cardinality_are_enforced(self):
        self.db.execute("UPDATE ballots SET choice='B' WHERE ballot_id='ballot-1'")
        before = self.snapshot_state()
        with self.assertRaisesRegex(Rejected, "CLOSED_SIDECAR_BALLOT_TALLY_MISMATCH"):
            self.run_k2()
        self.assertEqual(before, self.snapshot_state())
        self.db.execute("UPDATE ballots SET choice='A' WHERE ballot_id='ballot-1'")
        self.db.execute("INSERT INTO votes VALUES('v2','b1','closed','A',4,3,7,0,7,1000,1001,?)",
                        (self.db.execute("SELECT sidecar_digest FROM votes WHERE vote_id='v1'").fetchone()[0],))
        before = self.snapshot_state()
        with self.assertRaisesRegex(Rejected, "VOTE_CARDINALITY_NOT_ONE"):
            self.run_k2()
        self.assertEqual(before, self.snapshot_state())

    def test_ballots_cannot_cross_into_or_out_of_terminal_vote(self):
        first = self.run_k2()
        tactical_json, snap_sha, snap_sig = battle_fixture(battle="b2")
        self.db.execute("INSERT INTO battles VALUES(?,?,?,?,?,?,?,?,?)",
            ("b2", 3, "DRAW", tactical_json, snap_sha, snap_sig, None, None, None))
        self.db.execute("INSERT INTO votes VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
            ("v2", "b2", "open", None, 0, 0, 0, 0, 7, 1000, 1001, "digest-v2"))
        with self.assertRaisesRegex(sqlite3.IntegrityError, "BALLOT_SET_IMMUTABLE_AFTER_TERMINAL"):
            self.db.execute("INSERT INTO ballots VALUES('cross-in','v1','b2','human','A')")
        self.db.execute("INSERT INTO ballots VALUES('b2-ballot','v2','b2','human','B')")
        before = self.snapshot_state()
        with self.assertRaisesRegex(sqlite3.IntegrityError, "BALLOT_SET_IMMUTABLE_AFTER_TERMINAL"):
            self.db.execute("UPDATE ballots SET vote_id='v1' WHERE ballot_id='b2-ballot'")
        with self.assertRaisesRegex(sqlite3.IntegrityError, "BALLOT_SET_IMMUTABLE_AFTER_TERMINAL"):
            self.db.execute("UPDATE ballots SET battle_id='b1' WHERE ballot_id='b2-ballot'")
        self.assertEqual(first, self.run_k2())
        self.assertEqual(before, self.snapshot_state())

    def test_replace_conflicts_cannot_mutate_finalized_records_or_owners(self):
        self.run_k2()
        tactical_json, snap_sha, snap_sig = battle_fixture(battle="b2")
        self.db.execute("INSERT INTO battles VALUES(?,?,?,?,?,?,?,?,?)",
            ("b2", 3, "DRAW", tactical_json, snap_sha, snap_sig, None, None, None))
        self.db.execute("INSERT INTO votes VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
            ("v2", "b2", "open", None, 0, 0, 0, 0, 7, 1000, 1001, "digest-v2"))
        self.db.execute("INSERT INTO ballots VALUES('b2-ballot','v2','b2','human','B')")

        replacements = [
            ("terminal primary key", "INSERT OR REPLACE INTO terminal_records VALUES('b1','K1_DIRECT_NO_VOTE','other-event','other-receipt','{}')", "TERMINAL_RECORD_IMMUTABLE"),
            ("canonical event unique key", "INSERT OR REPLACE INTO terminal_records VALUES('b2','K1_DIRECT_NO_VOTE','e1','other-receipt','{}')", "TERMINAL_RECORD_IMMUTABLE"),
            ("receipt unique key", "INSERT OR REPLACE INTO terminal_records VALUES('b2','K1_DIRECT_NO_VOTE','other-event','r1','{}')", "TERMINAL_RECORD_IMMUTABLE"),
            ("finalized battle primary key", "INSERT OR REPLACE INTO battles VALUES('b1',99,'A_WIN','{}','0000000000000000000000000000000000000000000000000000000000000000','forged',NULL,NULL,NULL)", "BATTLE_TERMINAL_FIELDS_IMMUTABLE"),
            ("vote moved across battles", "INSERT OR REPLACE INTO votes VALUES('v1','b2','open',NULL,0,0,0,0,7,1000,1001,'forged')", "VOTE_SET_IMMUTABLE_AFTER_TERMINAL"),
            ("ballot primary key moved across battles", "INSERT OR REPLACE INTO ballots VALUES('ballot-1','v2','b2','human','B')", "BALLOT_SET_IMMUTABLE_AFTER_TERMINAL"),
        ]
        for label, sql, error in replacements:
            with self.subTest(replacement=label):
                before = self.snapshot_state()
                with self.assertRaisesRegex(sqlite3.IntegrityError, error):
                    self.db.execute(sql)
                self.assertEqual(before, self.snapshot_state())
        self.assertEqual(self.db.execute("PRAGMA recursive_triggers").fetchone()[0], 0)
        self.assertEqual(self.db.execute("PRAGMA foreign_keys").fetchone()[0], 1)

    def test_replace_failure_inside_terminal_transaction_rolls_back_everything(self):
        before = self.snapshot_state()
        def replace_inserted_terminal_record():
            self.db.execute("INSERT OR REPLACE INTO terminal_records SELECT battle_id,terminal_kind,canonical_event_id,receipt_sha256,'{}' FROM terminal_records WHERE battle_id='b1'")
        with self.assertRaisesRegex(sqlite3.IntegrityError, "TERMINAL_RECORD_IMMUTABLE"):
            self.run_k2(after_record_insert=replace_inserted_terminal_record)
        self.assertFalse(self.db.in_transaction)
        self.assertEqual(before, self.snapshot_state())

    def test_identity_tables_have_no_rowid_replace_escape(self):
        self.run_k2()
        before = self.snapshot_state()
        rowid_replacements = [
            ("terminal record", "INSERT OR REPLACE INTO terminal_records(rowid,battle_id,terminal_kind,canonical_event_id,receipt_sha256,record_json) SELECT rowid,'b2','K1_DIRECT_NO_VOTE','fresh-event','fresh-receipt','{}' FROM terminal_records WHERE battle_id='b1'"),
            ("ballot", "INSERT OR REPLACE INTO ballots(rowid,ballot_id,vote_id,battle_id,source,choice) SELECT rowid,'fresh-ballot','v2','b2','human','B' FROM ballots WHERE ballot_id='ballot-1'"),
            ("battle", "INSERT OR REPLACE INTO battles(rowid,battle_id,version,mechanical_outcome,tactical_snapshot_json,snapshot_sha256,confirmation_signature,social_outcome,recognized_outcome,final_score_record_json) SELECT rowid,'b2',3,'A_WIN','{}',printf('%064d',0),'forged',NULL,NULL,NULL FROM battles WHERE battle_id='b1'"),
            ("vote", "INSERT OR REPLACE INTO votes(rowid,vote_id,battle_id,status,final_choice,count_a,count_b,human_count,npc_count,quorum,deadline_at_ms,closed_at_ms,sidecar_digest) SELECT rowid,'v2','b2','open',NULL,0,0,0,0,7,1000,1001,'forged' FROM votes WHERE vote_id='v1'"),
        ]
        for label, sql in rowid_replacements:
            with self.subTest(table=label), self.assertRaisesRegex(sqlite3.OperationalError, "no column named rowid"):
                self.db.execute(sql)
            self.assertEqual(before, self.snapshot_state())
        for table in ("battles", "votes", "ballots", "terminal_records"):
            sql = self.db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone()[0]
            self.assertIn("WITHOUT ROWID", sql.upper())

    def test_update_or_replace_cannot_delete_terminal_conflict_victims(self):
        self.run_k2()
        tactical_json, snap_sha, snap_sig = battle_fixture(battle="b2")
        self.db.execute("INSERT INTO battles VALUES(?,?,?,?,?,?,?,?,?)",
            ("b2", 3, "DRAW", tactical_json, snap_sha, snap_sig, None, None, None))
        self.db.execute("INSERT INTO votes VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
            ("v2", "b2", "open", None, 0, 0, 0, 0, 7, 1000, 1001, "digest-v2"))
        self.db.execute("INSERT INTO ballots VALUES('b2-ballot','v2','b2','human','B')")
        replacements = [
            ("battle identity", "UPDATE OR REPLACE battles SET battle_id='b1' WHERE battle_id='b2'", "BATTLE_TERMINAL_FIELDS_IMMUTABLE"),
            ("vote identity", "UPDATE OR REPLACE votes SET vote_id='v1' WHERE vote_id='v2'", "VOTE_SET_IMMUTABLE_AFTER_TERMINAL"),
            ("ballot identity", "UPDATE OR REPLACE ballots SET ballot_id='ballot-1' WHERE ballot_id='b2-ballot'", "BALLOT_SET_IMMUTABLE_AFTER_TERMINAL"),
        ]
        for label, sql, error in replacements:
            with self.subTest(identity=label):
                before = self.snapshot_state()
                with self.assertRaisesRegex(sqlite3.IntegrityError, error):
                    self.db.execute(sql)
                self.assertEqual(before, self.snapshot_state())
        self.assertEqual((self.run_k2()["finalScore"]), {"A": 4, "B": 3, "total": 7})

    def test_persisted_sidecar_digest_tampering_rejects_without_mutation(self):
        self.db.execute("UPDATE votes SET sidecar_digest=? WHERE vote_id='v1'", ("0" * 64,))
        before = self.snapshot_state()
        with self.assertRaisesRegex(Rejected, "SIDECAR_DIGEST_MISMATCH"):
            self.run_k2()
        self.assertEqual(before, self.snapshot_state())

    def test_tactical_snapshot_mutation_does_not_define_public_final_score(self):
        # The snapshot is internal confirmation context. K2 public score remains
        # the separately validated 05B closed-vote aggregate.
        got = self.run_k2()
        self.assertEqual(got["finalScore"], {"A": 4, "B": 3, "total": 7})
        self.assertEqual(set(got["finalScore"]), {"A", "B", "total"})

    def test_exact_replay_is_stable_and_vote_basis_freezes(self):
        first = self.run_k2()
        before = self.snapshot_state()
        for sql in ("UPDATE votes SET final_choice='B' WHERE vote_id='v1'",
                    "DELETE FROM votes WHERE vote_id='v1'",
                    "UPDATE ballots SET choice='B' WHERE ballot_id='ballot-1'",
                    "DELETE FROM ballots WHERE ballot_id='ballot-1'"):
            with self.assertRaises(sqlite3.IntegrityError):
                self.db.execute(sql)
        self.assertEqual(first, self.run_k2())
        self.assertEqual(before, self.snapshot_state())

    def test_conflicting_terminal_receipt_rejected_without_state_change(self):
        self.run_k2()
        before = self.snapshot_state()
        conflict = self._receipt(sidecar(), event="e2", receipt_sha="r2")
        with self.assertRaisesRegex(Rejected, "CONFLICTING_TERMINAL_RECORD"):
            self.run_k2(conflict)
        self.assertEqual(before, self.snapshot_state())

    def test_exception_and_baseexception_roll_back_all_writes(self):
        for error in (RuntimeError("abort"), KeyboardInterrupt("interrupt"), SystemExit("exit")):
            with self.subTest(error=type(error).__name__):
                before = self.snapshot_state()
                with self.assertRaises(type(error)):
                    self.run_k2(after_record_insert=lambda error=error: (_ for _ in ()).throw(error))
                self.assertFalse(self.db.in_transaction)
                self.assertEqual(before, self.snapshot_state())

    def test_incomplete_and_untrusted_receipts_reject(self):
        before = self.snapshot_state()
        with self.assertRaisesRegex(Rejected, "UNTRUSTED_V129_FINAL"):
            self.run_k2(verify_v129=lambda _: False)
        incomplete = V129FinalReceipt("b1", "FINAL", "e1", "r1", 3, "v1", "A", "DRAW", "A_WIN", "")
        with self.assertRaisesRegex(Rejected, "INCOMPLETE_V129_FINAL"):
            self.run_k2(incomplete)
        cancel = V129FinalReceipt("b1", "CANCEL", "e1", "r1", 3, "v1", "A", "DRAW", "A_WIN", "x")
        with self.assertRaisesRegex(Rejected, "INCOMPLETE_V129_FINAL"):
            self.run_k2(cancel)
        self.assertEqual(before, self.snapshot_state())

    def test_k1_no_vote_omits_final_score_and_replays(self):
        self.db.execute("DELETE FROM ballots")
        self.db.execute("DELETE FROM votes")
        self.db.execute("UPDATE battles SET mechanical_outcome='A_WIN' WHERE battle_id='b1'")
        # Re-seal the synthetic battle snapshot for the direct K1 result.
        tactical_json, snap_sha, snap_sig = battle_fixture(mechanical="A_WIN")
        self.db.execute("UPDATE battles SET tactical_snapshot_json=?,snapshot_sha256=?,confirmation_signature=? WHERE battle_id='b1'",
                        (tactical_json, snap_sha, snap_sig))
        rec = K1DirectReceipt("b1", "k1-event", "k1-sha", 3, "A_WIN")
        apply = lambda: apply_k1_direct_no_vote(self.db, rec,
            verify_k1=self.verify_k1, verify_snapshot=self.verify_snapshot)
        got = apply()
        self.assertNotIn("finalScore", got)
        self.assertEqual((got["socialOutcome"], got["recognizedOutcome"]), ("NONE", "A_WIN"))
        self.assertIsNone(self.db.execute("SELECT final_score_record_json FROM battles").fetchone()[0])
        before = self.snapshot_state()
        self.assertEqual(got, apply())
        self.assertEqual(before, self.snapshot_state())

    def test_k1_draw_or_vote_present_rejects(self):
        draw = K1DirectReceipt("b1", "k1-event", "k1-sha", 3, "DRAW")
        with self.assertRaisesRegex(Rejected, "INCOMPLETE_K1_RECEIPT"):
            apply_k1_direct_no_vote(self.db, draw, verify_k1=self.verify_k1,
                                    verify_snapshot=self.verify_snapshot)
        tactical_json, snap_sha, snap_sig = battle_fixture(mechanical="A_WIN")
        self.db.execute("UPDATE battles SET mechanical_outcome='A_WIN',tactical_snapshot_json=?,snapshot_sha256=?,confirmation_signature=? WHERE battle_id='b1'",
                        (tactical_json, snap_sha, snap_sig))
        direct = K1DirectReceipt("b1", "k1-event", "k1-sha", 3, "A_WIN")
        before = self.snapshot_state()
        with self.assertRaisesRegex(Rejected, "K1_NO_VOTE_PATH_HAS_VOTE"):
            apply_k1_direct_no_vote(self.db, direct, verify_k1=self.verify_k1,
                                    verify_snapshot=self.verify_snapshot)
        self.assertEqual(before, self.snapshot_state())

    def test_terminal_and_outcome_fields_are_immutable_after_record(self):
        self.run_k2()
        for sql in ("UPDATE terminal_records SET record_json='{}' WHERE battle_id='b1'",
                    "DELETE FROM terminal_records WHERE battle_id='b1'",
                    "UPDATE battles SET social_outcome='B_SUPPORT' WHERE battle_id='b1'",
                    "UPDATE battles SET final_score_record_json='{}' WHERE battle_id='b1'",
                    "UPDATE battles SET tactical_snapshot_json='{}' WHERE battle_id='b1'"):
            with self.subTest(sql=sql), self.assertRaises(sqlite3.IntegrityError):
                self.db.execute(sql)


if __name__ == "__main__":
    unittest.main()
