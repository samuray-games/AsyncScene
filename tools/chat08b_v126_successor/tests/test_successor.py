from __future__ import annotations

import importlib.util
import dataclasses
import os
import sqlite3
import sys
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from src.oracle import (
    Candidate, CandidateEvidence, CandidateSubtype, EvidenceCandidate,
    InjectedProof, SyntheticAuthority, candidate_snapshot, commit_action,
    initialize, readback, rows, source_cap,
)
from tests.authority_fixture import seed_authoritative_candidate_set

ROOT = Path(__file__).resolve().parents[1]
FIXTURE_PATH = ROOT / "fixtures" / "pr477" / "oracle.py"
_spec = importlib.util.spec_from_file_location("pr477_v126_source_cap_fixture", FIXTURE_PATH)
_fixture = importlib.util.module_from_spec(_spec)
assert _spec.loader is not None
sys.modules[_spec.name] = _fixture
_spec.loader.exec_module(_fixture)


class V126SuccessorTests(unittest.TestCase):
    def setUp(self):
        configured = os.environ.get("CHAT08B_TEST_DB_ROOT")
        if not configured:
            raise RuntimeError("Run through python run_regressions.py to checkpoint before testing.")
        self.test_root = Path(configured)
        self.test_root.mkdir(parents=True, exist_ok=True)
        self.db = self.test_root / (self.id().rsplit(".", 1)[-1] + ".sqlite3")
        if self.db.exists():
            self.db.unlink()
        initialize(self.db)
        self.authority = SyntheticAuthority(self.db)
        self.prepare_authority()

    def prepare_authority(self, *, npc="npc-A", event="battle-e1:final", system="gameplay"):
        self.assertEqual(self.authority.register_final(event=event, system=system), "REGISTERED")
        self.authority.grant(npc=npc)
        self.authority.effect(npc=npc, event=event, system=system)
        self.authority.policy(npc=npc, target="human-A")
        self.authority.policy(npc=npc, target="human-B")

    def proof(self):
        return InjectedProof(npc="npc-A")

    def test_R268_17_both_arrival_orders_seal_same_complete_authority(self):
        candidates = {
            "support": Candidate(target="human-A", action="PUBLIC_SUPPORT"),
            "challenge": Candidate(target="human-B", action="CHALLENGE_PROPOSAL"),
        }
        snapshots = []
        digests = []

        for suffix, order in (
            ("support-first", ("support", "challenge")),
            ("challenge-first", ("challenge", "support")),
        ):
            db = self.test_root / f"{self.id().rsplit('.', 1)[-1]}-{suffix}.sqlite3"
            initialize(db)
            auth = SyntheticAuthority(db)
            self.assertEqual(auth.register_final(), "REGISTERED")
            auth.grant()
            auth.effect()
            auth.policy(target="human-A")
            auth.policy(target="human-B")
            self.assertEqual(seed_authoritative_candidate_set(
                db, "npc-A", "battle-e1:final", tuple(candidates.items())), "SEEDED")

            self.assertEqual(auth.stage_candidate("npc-A", "battle-e1:final",
                                                  order[0], candidates[order[0]]), "STAGED")
            before_seal = candidate_snapshot(db)
            self.assertEqual(commit_action(db, self.proof()).status, "STOP_NO_SEALED_CANDIDATE_SET")
            self.assertEqual(candidate_snapshot(db), before_seal)
            self.assertEqual(rows(db), (0, 0, 0))

            self.assertEqual(auth.stage_candidate("npc-A", "battle-e1:final",
                                                  order[1], candidates[order[1]]), "STAGED")
            seal_status, set_digest = auth.seal_candidate_set("npc-A", "battle-e1:final")
            self.assertEqual(seal_status, "SEALED")
            digests.append(set_digest)

            sealed = candidate_snapshot(db)
            self.assertEqual(auth.stage_candidate("npc-A", "battle-e1:final",
                                                  "support", candidates["support"]),
                             "DENY_CANDIDATE_SET_SEALED")
            self.assertEqual(candidate_snapshot(db), sealed)

            barrier = threading.Barrier(2)
            def submit():
                barrier.wait(timeout=5)
                return commit_action(db, self.proof())
            with ThreadPoolExecutor(max_workers=2) as pool:
                results = [future.result(timeout=15) for future in
                           [pool.submit(submit), pool.submit(submit)]]
            self.assertEqual({result.status for result in results},
                             {"NO_ACTION", "ALREADY_NO_ACTION"})
            self.assertEqual(rows(db), (1, 0, 0))
            snapshots.append(candidate_snapshot(db))

        self.assertEqual(digests[0], digests[1])
        self.assertEqual(snapshots[0], snapshots[1])
        # A multi-option complete set is unresolved in this synthetic candidate.
        # This is not a newly approved production NO_ACTION policy.

    def test_incomplete_set_stays_open_and_retry_seals_only_after_missing_member(self):
        authoritative = (('one', Candidate()),
                         ('two', Candidate(target="human-B", action="CHALLENGE_PROPOSAL")))
        self.assertEqual(seed_authoritative_candidate_set(
            self.db, "npc-A", "battle-e1:final", authoritative), "SEEDED")
        self.assertEqual(self.authority.stage_candidate(
            "npc-A", "battle-e1:final", "one", Candidate()), "STAGED")
        staged = candidate_snapshot(self.db)
        self.assertEqual(self.authority.seal_candidate_set(
            "npc-A", "battle-e1:final"), ("INCOMPLETE_CANDIDATE_SET", None))
        self.assertEqual(candidate_snapshot(self.db), staged)
        self.assertEqual(commit_action(self.db, self.proof()).status,
                         "STOP_NO_SEALED_CANDIDATE_SET")

        self.assertEqual(self.authority.stage_candidate(
            "npc-A", "battle-e1:final", "two",
            Candidate(target="human-B", action="CHALLENGE_PROPOSAL")), "STAGED")
        self.assertEqual(self.authority.seal_candidate_set(
            "npc-A", "battle-e1:final")[0], "SEALED")
        self.assertEqual(commit_action(self.db, self.proof()).status, "NO_ACTION")
        self.assertEqual(rows(self.db), (1, 0, 0))

    def test_R274_supported_subtype_serializes_before_seal_and_commits(self):
        subtype = EvidenceCandidate(
            target="human-A",
            action="PUBLIC_SUPPORT",
            rules="rules-v1",
            payload="synthetic approved text",
            evidence=CandidateEvidence("synthetic://source-1", CandidateSubtype.VERIFIED_VARIANT),
        )
        self.assertEqual(seed_authoritative_candidate_set(
            self.db, "npc-A", "battle-e1:final", (("typed", subtype),)), "SEEDED")
        self.assertEqual(self.authority.stage_candidate(
            "npc-A", "battle-e1:final", "typed", subtype), "STAGED")
        staged = candidate_snapshot(self.db)
        status, set_digest = self.authority.seal_candidate_set("npc-A", "battle-e1:final")
        self.assertEqual(status, "SEALED")
        self.assertTrue(set_digest)
        stored = candidate_snapshot(self.db)
        canonical = stored["members"][0][2]
        self.assertIn("candidate-evidence.v1", canonical)
        self.assertIn("VERIFIED_VARIANT", canonical)
        result = commit_action(self.db, self.proof())
        self.assertEqual(result.status, "CONFIRMED")
        self.assertEqual(rows(self.db), (1, 1, 1))
        self.assertNotEqual(staged, stored)

    def test_malformed_subtype_does_not_stage_and_valid_retry_uses_same_member(self):
        @dataclasses.dataclass(frozen=True)
        class UnsupportedCandidate(Candidate):
            unsupported: object = object()

        self.assertEqual(seed_authoritative_candidate_set(
            self.db, "npc-A", "battle-e1:final", (("candidate-1", Candidate()),)), "SEEDED")
        before = candidate_snapshot(self.db)
        self.assertEqual(self.authority.stage_candidate(
            "npc-A", "battle-e1:final", "candidate-1", UnsupportedCandidate()),
            "MALFORMED_CANDIDATE")
        self.assertEqual(candidate_snapshot(self.db), before)

        self.assertEqual(self.authority.stage_candidate(
            "npc-A", "battle-e1:final", "candidate-1",
            Candidate(target="human-B", action="CHALLENGE_PROPOSAL")),
            "CONFLICT_CANDIDATE_AUTHORITY")
        self.assertEqual(candidate_snapshot(self.db), before)

        malformed = Candidate(payload=object())
        self.assertEqual(self.authority.stage_candidate(
            "npc-A", "battle-e1:final", "candidate-1", malformed),
            "MALFORMED_CANDIDATE")
        self.assertEqual(candidate_snapshot(self.db), before)

        self.assertEqual(self.authority.stage_candidate(
            "npc-A", "battle-e1:final", "candidate-1", Candidate()), "STAGED")
        self.assertEqual(self.authority.stage_candidate(
            "npc-A", "battle-e1:final", "candidate-1", Candidate()), "ALREADY_STAGED")
        self.assertEqual(self.authority.seal_candidate_set(
            "npc-A", "battle-e1:final")[0], "SEALED")
        self.assertEqual(commit_action(self.db, self.proof()).status, "CONFIRMED")

    def test_malformed_nested_subtype_fields_fail_closed_then_retry(self):
        valid = EvidenceCandidate(
            evidence=CandidateEvidence("synthetic://source-2", CandidateSubtype.DIRECT))
        self.assertEqual(seed_authoritative_candidate_set(
            self.db, "npc-A", "battle-e1:final", (("typed", valid),)), "SEEDED")
        before = candidate_snapshot(self.db)
        malformed = EvidenceCandidate(evidence=CandidateEvidence(
            "synthetic://source-2", "DIRECT"))
        self.assertEqual(self.authority.stage_candidate(
            "npc-A", "battle-e1:final", "typed", malformed), "MALFORMED_CANDIDATE")
        self.assertEqual(candidate_snapshot(self.db), before)
        self.assertEqual(self.authority.stage_candidate(
            "npc-A", "battle-e1:final", "typed", valid), "STAGED")
        self.assertEqual(self.authority.seal_candidate_set(
            "npc-A", "battle-e1:final")[0], "SEALED")
        self.assertEqual(commit_action(self.db, self.proof()).status, "CONFIRMED")

    def test_seal_decision_and_sealed_marker_are_atomic_and_retryable(self):
        options = (
            ("a", Candidate(target="human-A", action="PUBLIC_SUPPORT")),
            ("b", Candidate(target="human-B", action="CHALLENGE_PROPOSAL")),
        )
        self.assertEqual(seed_authoritative_candidate_set(
            self.db, "npc-A", "battle-e1:final", options), "SEEDED")
        for candidate_id, candidate in options:
            self.assertEqual(self.authority.stage_candidate(
                "npc-A", "battle-e1:final", candidate_id, candidate), "STAGED")
        before = candidate_snapshot(self.db)

        with self.assertRaisesRegex(sqlite3.OperationalError, "INJECTED_ABORT_BEFORE_SEAL"):
            self.authority.seal_candidate_set(
                "npc-A", "battle-e1:final", injected_abort=True)
        self.assertEqual(candidate_snapshot(self.db), before)
        self.assertEqual(commit_action(self.db, self.proof()).status,
                         "STOP_NO_SEALED_CANDIDATE_SET")

        sealed_status, sealed_digest = self.authority.seal_candidate_set(
            "npc-A", "battle-e1:final")
        self.assertEqual(sealed_status, "SEALED")
        self.assertTrue(sealed_digest)
        after = candidate_snapshot(self.db)
        self.assertEqual(self.authority.seal_candidate_set(
            "npc-A", "battle-e1:final"), ("ALREADY_SEALED", sealed_digest))
        self.assertEqual(candidate_snapshot(self.db), after)
        self.assertEqual(commit_action(self.db, self.proof()).status, "NO_ACTION")

    def test_action_commit_rolls_back_cap_reservation_and_outbox_as_one_unit(self):
        candidate = Candidate()
        self.assertEqual(seed_authoritative_candidate_set(
            self.db, "npc-A", "battle-e1:final", (("only", candidate),)), "SEEDED")
        self.assertEqual(self.authority.stage_candidate(
            "npc-A", "battle-e1:final", "only", candidate), "STAGED")
        self.assertEqual(self.authority.seal_candidate_set(
            "npc-A", "battle-e1:final")[0], "SEALED")
        before = candidate_snapshot(self.db)

        with self.assertRaisesRegex(sqlite3.OperationalError, "INJECTED_ABORT_BEFORE_OUTBOX"):
            commit_action(self.db, self.proof(), injected_abort=True)
        self.assertEqual(candidate_snapshot(self.db), before)
        self.assertEqual(rows(self.db), (0, 0, 0))

        retry = commit_action(self.db, self.proof())
        self.assertEqual(retry.status, "CONFIRMED")
        self.assertEqual(rows(self.db), (1, 1, 1))

    def test_source_cap_key_and_replay_are_preserved_from_pinned_V126(self):
        self.assertEqual(
            source_cap("npc-A", "gameplay", "battle-e1:final"),
            _fixture.source_cap("npc-A", "gameplay", "battle-e1:final"),
        )
        candidate = Candidate()
        self.assertEqual(seed_authoritative_candidate_set(
            self.db, "npc-A", "battle-e1:final", (("only", candidate),)), "SEEDED")
        self.assertEqual(self.authority.stage_candidate(
            "npc-A", "battle-e1:final", "only", candidate), "STAGED")
        self.assertEqual(self.authority.seal_candidate_set(
            "npc-A", "battle-e1:final")[0], "SEALED")
        first = commit_action(self.db, self.proof())
        self.assertEqual(first.status, "CONFIRMED")
        before = (candidate_snapshot(self.db), readback(self.db))
        self.assertEqual(commit_action(self.db, self.proof()), type(first)(
            "ALREADY_CONFIRMED", first.cap, first.inner, first.action_id, first.receipt))
        self.assertEqual((candidate_snapshot(self.db), readback(self.db)), before)
        self.assertEqual(first.cap, source_cap("npc-A", "gameplay", "battle-e1:final"))
        self.assertEqual(seed_authoritative_candidate_set(
            self.db, "npc-A", "battle-e1:final",
            (("different", Candidate(target="human-B", action="CHALLENGE_PROPOSAL")),)),
            "CONFLICT_QUARANTINE")
        self.assertEqual(rows(self.db), (1, 1, 1))


if __name__ == "__main__":
    unittest.main()
