"""Runs actual 05C transactions directly; all verifiers/records are synthetic."""
import unittest

from transaction_probe import run_case


class TransactionProbeTests(unittest.TestCase):
    def test_explicit_synthetic_transaction_and_exact_replay(self):
        result = run_case("compose_replay")
        self.assertEqual(result["classification"], "SYNTHETIC_ONLY")
        self.assertTrue(result["exactReplay"])
        self.assertEqual(result["outcome"]["mechanicalOutcome"], "DRAW")
        self.assertEqual(result["outcome"]["socialOutcome"], "A_SUPPORT")
        self.assertEqual(result["outcome"]["recognizedOutcome"], "A_WIN")
        self.assertEqual(result["outcome"]["finalScore"], {"A": 2, "B": 1, "total": 3})

    def test_mismatched_aggregate_fails_closed_without_mutation(self):
        result = run_case("mismatched_aggregate")
        self.assertEqual(result["rejected"], "CLOSED_SIDECAR_BALLOT_TALLY_MISMATCH")
        self.assertTrue(result["stateUnchanged"])

    def test_wrong_battle_and_version_fail_closed(self):
        result = run_case("wrong_battle_version")
        self.assertEqual(result["wrongBattle"], "BATTLE_NOT_FOUND")
        self.assertEqual(result["wrongVersion"], "CONFIRMED_DRAW_VERSION_MISMATCH")
        self.assertTrue(result["stateUnchanged"])

    def test_conflicting_receipt_fails_closed_without_mutation(self):
        result = run_case("conflicting_receipt")
        self.assertEqual(result["rejected"], "CONFLICTING_TERMINAL_RECORD")
        self.assertTrue(result["stateUnchanged"])

    def test_transaction_callback_failure_rolls_back(self):
        result = run_case("rollback")
        self.assertTrue(result["rolledBack"])
        self.assertTrue(result["stateUnchanged"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
