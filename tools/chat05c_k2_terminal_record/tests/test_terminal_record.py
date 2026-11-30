import hashlib
import hmac
import json
import sqlite3
import unittest
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from terminal_record import (Rejected, V129FinalReceipt, K1DirectReceipt, install,
    apply_k2_draw_vote_final, apply_k1_direct_no_vote, canonical, sha256_text, snapshot_material)


TEST_KEY = b"synthetic-only-k2-confirmation-key"


def signature(material):
    return hmac.new(TEST_KEY, canonical(material).encode(), hashlib.sha256).hexdigest()


def battle_fixture(battle="b1", version=3, mechanical="DRAW", score=None):
    score = score or {"A": {"pressure": 12}, "B": {"pressure": 12}, "rule": "fixture-v1"}
    score_json = canonical(score)
    material = snapshot_material(battle, version, mechanical, score_json)
    return score_json, sha256_text(canonical(material)), signature(material)


class TerminalRecordTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:", isolation_level=None)
        install(self.db)
        self.score = {"A": {"pressure": 12}, "B": {"pressure": 12}, "rule": "fixture-v1"}
        score_json, snap_sha, snap_sig = battle_fixture(score=self.score)
        self.db.execute("INSERT INTO battles VALUES(?,?,?,?,?,?,?,?,?)", ("b1", 3, "DRAW", score_json, snap_sha, snap_sig, None, None, None))
        self.db.execute("INSERT INTO votes VALUES(?,?,?,?,?)", ("v1", "b1", "closed", "A", "sidecar-sha"))
        self.receipt = V129FinalReceipt("b1", "FINAL", "e1", "r1", 3, "v1", "A", "DRAW", "A_WIN", "sidecar-sha")
        self.verify_v129 = lambda r: isinstance(r, V129FinalReceipt)
        self.verify_k1 = lambda r: isinstance(r, K1DirectReceipt)
        self.verify_snapshot = self.check_snapshot
    def tearDown(self):
        self.db.close()
    def check_snapshot(self, receipt, snapshot):
        material = snapshot_material(snapshot.battle_id, snapshot.version, snapshot.mechanical_outcome, snapshot.final_score_json)
        return (receipt.expected_version == snapshot.version
                and receipt.mechanical_outcome == snapshot.mechanical_outcome
                and snapshot.snapshot_sha256 == sha256_text(canonical(material))
                and hmac.compare_digest(snapshot.confirmation_signature, signature(material)))
    def snapshot_state(self):
        return (self.db.execute("SELECT * FROM battles ORDER BY battle_id").fetchall(),
                self.db.execute("SELECT * FROM votes ORDER BY vote_id").fetchall(),
                self.db.execute("SELECT * FROM terminal_records ORDER BY battle_id").fetchall())
    def run_k2(self, receipt=None, **kwargs):
        return apply_k2_draw_vote_final(self.db, receipt or self.receipt,
            verify_v129=kwargs.pop("verify_v129", self.verify_v129),
            verify_snapshot=kwargs.pop("verify_snapshot", self.verify_snapshot), **kwargs)
    def set_confirmed_battle(self, mechanical):
        score_json, snap_sha, snap_sig = battle_fixture(mechanical=mechanical, score=self.score)
        self.db.execute("UPDATE battles SET mechanical_outcome=?,final_score_json=?,snapshot_sha256=?,confirmation_signature=? WHERE battle_id='b1'",
                        (mechanical, score_json, snap_sha, snap_sig))

    def test_draw_final_records_immutable_three_outcomes(self):
        result = self.run_k2()
        self.assertEqual((result["mechanicalOutcome"], result["socialOutcome"], result["recognizedOutcome"]), ("DRAW", "A_SUPPORT", "A_WIN"))
        self.assertEqual(result["finalScore"], self.score)
        self.assertEqual(self.db.execute("SELECT mechanical_outcome,social_outcome,recognized_outcome FROM battles").fetchone(), ("DRAW", "A_SUPPORT", "A_WIN"))

    def test_exact_replay_returns_same_terminal_and_vote_basis_is_frozen(self):
        first = self.run_k2()
        before = self.snapshot_state()
        with self.assertRaisesRegex(sqlite3.IntegrityError, "VOTE_SET_IMMUTABLE_AFTER_TERMINAL"):
            self.db.execute("UPDATE votes SET final_choice='B' WHERE vote_id='v1'")
        with self.assertRaisesRegex(sqlite3.IntegrityError, "VOTE_SET_IMMUTABLE_AFTER_TERMINAL"):
            self.db.execute("DELETE FROM votes WHERE vote_id='v1'")
        again = self.run_k2()
        self.assertEqual(first, again)
        self.assertEqual(before, self.snapshot_state())

    def test_conflicting_terminal_receipt_rejected_without_state_change(self):
        self.run_k2()
        before = self.snapshot_state()
        conflict = V129FinalReceipt("b1", "FINAL", "e2", "r2", 3, "v1", "A", "DRAW", "A_WIN", "sidecar-sha")
        with self.assertRaisesRegex(Rejected, "CONFLICTING_TERMINAL_RECORD"):
            self.run_k2(conflict)
        self.assertEqual(before, self.snapshot_state())

    def test_exception_and_baseexception_roll_back_all_writes(self):
        for error in (RuntimeError("synthetic abort"), KeyboardInterrupt("synthetic interrupt"), SystemExit("synthetic exit")):
            with self.subTest(error=type(error).__name__):
                def fail(error=error): raise error
                before = self.snapshot_state()
                with self.assertRaises(type(error)):
                    self.run_k2(after_record_insert=fail)
                self.assertFalse(self.db.in_transaction)
                self.assertEqual(before, self.snapshot_state())

    def test_untrusted_or_incomplete_receipt_rejected(self):
        before = self.snapshot_state()
        with self.assertRaisesRegex(Rejected, "UNTRUSTED_V129_FINAL"):
            self.run_k2(verify_v129=lambda _: False)
        incomplete = V129FinalReceipt("b1", "FINAL", "e1", "r1", 3, "v1", "A", "DRAW", "A_WIN", "")
        with self.assertRaisesRegex(Rejected, "INCOMPLETE_V129_FINAL"):
            self.run_k2(incomplete)
        self.assertEqual(before, self.snapshot_state())

    def test_confirmed_score_tampering_is_rejected(self):
        altered = canonical({"A": {"pressure": 0}, "B": {"pressure": 12}, "rule": "forged"})
        self.db.execute("UPDATE battles SET final_score_json=? WHERE battle_id='b1'", (altered,))
        before = self.snapshot_state()
        with self.assertRaisesRegex(Rejected, "BATTLE_SNAPSHOT_DIGEST_MISMATCH"):
            self.run_k2()
        self.assertEqual(before, self.snapshot_state())

    def test_rehashed_but_unsigned_score_is_rejected(self):
        altered = canonical({"A": {"pressure": 0}, "B": {"pressure": 12}, "rule": "forged"})
        material = snapshot_material("b1", 3, "DRAW", altered)
        self.db.execute("UPDATE battles SET final_score_json=?,snapshot_sha256=? WHERE battle_id='b1'",
                        (altered, sha256_text(canonical(material))))
        before = self.snapshot_state()
        with self.assertRaisesRegex(Rejected, "UNTRUSTED_BATTLE_SNAPSHOT"):
            self.run_k2()
        self.assertEqual(before, self.snapshot_state())

    def test_b_vote_records_b_support_without_changing_draw(self):
        self.db.execute("UPDATE votes SET final_choice='B',sidecar_digest='sidecar-b' WHERE vote_id='v1'")
        receipt = V129FinalReceipt("b1", "FINAL", "e-b", "r-b", 3, "v1", "B", "DRAW", "B_WIN", "sidecar-b")
        got = self.run_k2(receipt)
        self.assertEqual((got["mechanicalOutcome"], got["socialOutcome"], got["recognizedOutcome"]), ("DRAW", "B_SUPPORT", "B_WIN"))

    def test_open_or_mismatched_sidecar_rejected(self):
        self.db.execute("UPDATE votes SET status='open' WHERE vote_id='v1'")
        before = self.snapshot_state()
        with self.assertRaisesRegex(Rejected, "CLOSED_V129_SIDECAR_MISMATCH"):
            self.run_k2()
        self.assertEqual(before, self.snapshot_state())

    def test_cancel_and_non_draw_vote_mapping_are_not_supported(self):
        before = self.snapshot_state()
        non_draw = V129FinalReceipt("b1", "FINAL", "e1", "r1", 3, "v1", "A", "A_WIN", "A_WIN", "sidecar-sha")
        with self.assertRaisesRegex(Rejected, "NON_DRAW_MAPPING_NOT_AUTHORIZED"):
            self.run_k2(non_draw)
        cancel = V129FinalReceipt("b1", "CANCEL", "e1", "r1", 3, "v1", "A", "DRAW", "A_WIN", "sidecar-sha")
        with self.assertRaisesRegex(Rejected, "INCOMPLETE_V129_FINAL"):
            self.run_k2(cancel)
        self.assertEqual(before, self.snapshot_state())

    def test_k1_direct_no_vote_remains_separate_and_replayable(self):
        self.db.execute("DELETE FROM votes WHERE battle_id='b1'")
        self.set_confirmed_battle("A_WIN")
        rec = K1DirectReceipt("b1", "k1-event", "k1-sha", 3, "A_WIN")
        apply = lambda: apply_k1_direct_no_vote(self.db, rec, verify_k1=self.verify_k1, verify_snapshot=self.verify_snapshot)
        got = apply()
        self.assertEqual(got["terminalKind"], "K1_DIRECT_NO_VOTE")
        self.assertEqual((got["socialOutcome"], got["recognizedOutcome"], got["finalScore"]), ("NONE", "A_WIN", self.score))
        with self.assertRaisesRegex(sqlite3.IntegrityError, "VOTE_SET_IMMUTABLE_AFTER_TERMINAL"):
            self.db.execute("INSERT INTO votes VALUES('v2','b1','closed','A','sha')")
        score_json, snap_sha, snap_sig = battle_fixture(battle='b2', mechanical='A_WIN', score=self.score)
        self.db.execute("INSERT INTO battles VALUES(?,?,?,?,?,?,?,?,?)", ('b2', 1, 'A_WIN', score_json, snap_sha, snap_sig, None, None, None))
        self.db.execute("INSERT INTO votes VALUES('v3','b2','closed','B','sha-b2')")
        before = self.snapshot_state()
        with self.assertRaisesRegex(sqlite3.IntegrityError, "VOTE_SET_IMMUTABLE_AFTER_TERMINAL"):
            self.db.execute("UPDATE votes SET battle_id='b1' WHERE vote_id='v3'")
        self.assertEqual(got, apply())
        self.assertEqual(before, self.snapshot_state())

    def test_k1_draw_and_vote_present_are_rejected(self):
        draw = K1DirectReceipt("b1", "k1-event", "k1-sha", 3, "DRAW")
        with self.assertRaisesRegex(Rejected, "INCOMPLETE_K1_RECEIPT"):
            apply_k1_direct_no_vote(self.db, draw, verify_k1=self.verify_k1, verify_snapshot=self.verify_snapshot)
        self.set_confirmed_battle("A_WIN")
        direct = K1DirectReceipt("b1", "k1-event", "k1-sha", 3, "A_WIN")
        before = self.snapshot_state()
        with self.assertRaisesRegex(Rejected, "K1_NO_VOTE_PATH_HAS_VOTE"):
            apply_k1_direct_no_vote(self.db, direct, verify_k1=self.verify_k1, verify_snapshot=self.verify_snapshot)
        self.assertEqual(before, self.snapshot_state())

    def test_terminal_and_source_score_cannot_be_changed_after_record(self):
        self.run_k2()
        for sql in ("UPDATE terminal_records SET record_json='{}' WHERE battle_id='b1'",
                    "DELETE FROM terminal_records WHERE battle_id='b1'",
                    "UPDATE battles SET social_outcome='B_SUPPORT' WHERE battle_id='b1'",
                    "UPDATE battles SET final_score_json='{}' WHERE battle_id='b1'"):
            with self.subTest(sql=sql), self.assertRaises(sqlite3.IntegrityError):
                self.db.execute(sql)

if __name__ == "__main__":
    unittest.main()
