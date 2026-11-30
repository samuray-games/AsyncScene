import json
import sqlite3
import unittest
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from terminal_record import (Rejected, V129FinalReceipt, K1DirectReceipt, install,
    apply_k2_draw_vote_final, apply_k1_direct_no_vote, canonical)


class TerminalRecordTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:", isolation_level=None)
        install(self.db)
        self.score = {"A": {"pressure": 12}, "B": {"pressure": 12}, "rule": "fixture-v1"}
        self.db.execute("INSERT INTO battles VALUES(?,?,?,?,?,?)", ("b1", "DRAW", canonical(self.score), None, None, None))
        self.db.execute("INSERT INTO votes VALUES(?,?,?,?,?)", ("v1", "b1", "closed", "A", "sidecar-sha"))
        self.receipt = V129FinalReceipt("b1", "FINAL", "e1", "r1", "v1", "A", "DRAW", "A_WIN", "sidecar-sha")
        self.verify = lambda r: isinstance(r, V129FinalReceipt)
    def tearDown(self):
        self.db.close()
    def snapshot(self):
        return (self.db.execute("SELECT * FROM battles ORDER BY battle_id").fetchall(),
                self.db.execute("SELECT * FROM terminal_records ORDER BY battle_id").fetchall())

    def test_draw_final_records_immutable_three_outcomes(self):
        result = apply_k2_draw_vote_final(self.db, self.receipt, verify_v129=self.verify)
        self.assertEqual(result["mechanicalOutcome"], "DRAW")
        self.assertEqual(result["socialOutcome"], "A_SUPPORT")
        self.assertEqual(result["recognizedOutcome"], "A_WIN")
        self.assertEqual(result["finalScore"], self.score)
        self.assertEqual(self.db.execute("SELECT mechanical_outcome,social_outcome,recognized_outcome FROM battles").fetchone(), ("DRAW", "A_SUPPORT", "A_WIN"))

    def test_exact_replay_returns_same_terminal_without_mutation(self):
        first = apply_k2_draw_vote_final(self.db, self.receipt, verify_v129=self.verify)
        snap = self.snapshot()
        again = apply_k2_draw_vote_final(self.db, self.receipt, verify_v129=self.verify)
        self.assertEqual(first, again)
        self.assertEqual(snap, self.snapshot())

    def test_conflicting_terminal_receipt_rejected_without_state_change(self):
        apply_k2_draw_vote_final(self.db, self.receipt, verify_v129=self.verify)
        before = self.snapshot()
        conflict = V129FinalReceipt("b1", "FINAL", "e2", "r2", "v1", "A", "DRAW", "A_WIN", "sidecar-sha")
        with self.assertRaisesRegex(Rejected, "CONFLICTING_TERMINAL_RECORD"):
            apply_k2_draw_vote_final(self.db, conflict, verify_v129=self.verify)
        self.assertEqual(before, self.snapshot())

    def test_insert_then_failure_rolls_back_record_and_battle(self):
        def fail(): raise RuntimeError("synthetic abort")
        before = self.snapshot()
        with self.assertRaisesRegex(RuntimeError, "synthetic abort"):
            apply_k2_draw_vote_final(self.db, self.receipt, verify_v129=self.verify, after_record_insert=fail)
        self.assertEqual(before, self.snapshot())

    def test_untrusted_or_incomplete_receipt_rejected(self):
        before = self.snapshot()
        with self.assertRaisesRegex(Rejected, "UNTRUSTED_V129_FINAL"):
            apply_k2_draw_vote_final(self.db, self.receipt, verify_v129=lambda _: False)
        incomplete = V129FinalReceipt("b1", "FINAL", "e1", "r1", "v1", "A", "DRAW", "A_WIN", "")
        with self.assertRaisesRegex(Rejected, "INCOMPLETE_V129_FINAL"):
            apply_k2_draw_vote_final(self.db, incomplete, verify_v129=self.verify)
        self.assertEqual(before, self.snapshot())

    def test_b_vote_records_b_support_without_changing_draw(self):
        self.db.execute("UPDATE votes SET final_choice='B',sidecar_digest='sidecar-b' WHERE vote_id='v1'")
        receipt = V129FinalReceipt("b1", "FINAL", "e-b", "r-b", "v1", "B", "DRAW", "B_WIN", "sidecar-b")
        got = apply_k2_draw_vote_final(self.db, receipt, verify_v129=self.verify)
        self.assertEqual((got["mechanicalOutcome"], got["socialOutcome"], got["recognizedOutcome"]), ("DRAW", "B_SUPPORT", "B_WIN"))

    def test_open_or_mismatched_sidecar_rejected(self):
        before = self.snapshot()
        self.db.execute("UPDATE votes SET status='open' WHERE vote_id='v1'")
        before = self.snapshot()
        with self.assertRaisesRegex(Rejected, "CLOSED_V129_SIDECAR_MISMATCH"):
            apply_k2_draw_vote_final(self.db, self.receipt, verify_v129=self.verify)
        self.assertEqual(before, self.snapshot())

    def test_non_draw_mapping_and_cancel_are_not_supported(self):
        before = self.snapshot()
        non_draw = V129FinalReceipt("b1", "FINAL", "e1", "r1", "v1", "A", "A_WIN", "A_WIN", "sidecar-sha")
        with self.assertRaisesRegex(Rejected, "NON_DRAW_MAPPING_NOT_AUTHORIZED"):
            apply_k2_draw_vote_final(self.db, non_draw, verify_v129=self.verify)
        cancel = V129FinalReceipt("b1", "CANCEL", "e1", "r1", "v1", "A", "DRAW", "A_WIN", "sidecar-sha")
        with self.assertRaisesRegex(Rejected, "INCOMPLETE_V129_FINAL"):
            apply_k2_draw_vote_final(self.db, cancel, verify_v129=self.verify)
        self.assertEqual(before, self.snapshot())

    def test_k1_direct_no_vote_remains_separate(self):
        self.db.execute("DELETE FROM votes WHERE battle_id='b1'")
        self.db.execute("UPDATE battles SET mechanical_outcome='A_WIN' WHERE battle_id='b1'")
        rec = K1DirectReceipt("b1", "k1-event", "k1-sha", "A_WIN")
        got = apply_k1_direct_no_vote(self.db, rec, verify_k1=lambda r: isinstance(r, K1DirectReceipt))
        self.assertEqual(got["terminalKind"], "K1_DIRECT_NO_VOTE")
        self.assertEqual((got["socialOutcome"], got["recognizedOutcome"], got["finalScore"]), ("NONE", "A_WIN", self.score))
        before = self.snapshot()
        self.assertEqual(got, apply_k1_direct_no_vote(self.db, rec, verify_k1=lambda r: True))
        self.assertEqual(before, self.snapshot())

    def test_k1_no_vote_rejects_draw_because_draw_requires_k2(self):
        self.db.execute("DELETE FROM votes WHERE battle_id='b1'")
        rec = K1DirectReceipt("b1", "k1-event", "k1-sha", "DRAW")
        before = self.snapshot()
        with self.assertRaisesRegex(Rejected, "INCOMPLETE_K1_RECEIPT"):
            apply_k1_direct_no_vote(self.db, rec, verify_k1=lambda r: True)
        self.assertEqual(before, self.snapshot())

    def test_k1_rejects_vote_and_k2_rejects_non_draw(self):
        before = self.snapshot()
        self.db.execute("UPDATE battles SET mechanical_outcome='A_WIN' WHERE battle_id='b1'")
        direct = K1DirectReceipt("b1", "k1-event", "k1-sha", "A_WIN")
        before = self.snapshot()
        with self.assertRaisesRegex(Rejected, "K1_NO_VOTE_PATH_HAS_VOTE"):
            apply_k1_direct_no_vote(self.db, direct, verify_k1=lambda r: True)
        self.assertEqual(before, self.snapshot())
        self.db.execute("DELETE FROM votes WHERE battle_id='b1'")
        non_draw = V129FinalReceipt("b1", "FINAL", "e1", "r1", "v1", "A", "A_WIN", "A_WIN", "sidecar-sha")
        before = self.snapshot()
        with self.assertRaisesRegex(Rejected, "NON_DRAW_MAPPING_NOT_AUTHORIZED"):
            apply_k2_draw_vote_final(self.db, non_draw, verify_v129=self.verify)
        self.assertEqual(before, self.snapshot())

    def test_record_cannot_be_updated_or_deleted(self):
        apply_k2_draw_vote_final(self.db, self.receipt, verify_v129=self.verify)
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE terminal_records SET record_json='{}' WHERE battle_id='b1'")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("DELETE FROM terminal_records WHERE battle_id='b1'")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE battles SET social_outcome='B_SUPPORT' WHERE battle_id='b1'")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE battles SET final_score_json='{}' WHERE battle_id='b1'")

if __name__ == "__main__":
    unittest.main()
