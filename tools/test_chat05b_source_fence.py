import threading
import unittest

from chat05b_source_fence import (
    ALLOWED_PATHS, AtomicReservationModel, Claim, FenceRejected,
    validate_manifest_for_source_pr, validate_manifest_transition, require_owner_approval,
    MANIFEST_PATH, OWNER_LOGIN, REQUIRED_STABLE_READ_PATHS,
    validate_stable_read_snapshot,
)

BASE = "1" * 40
HEAD = "2" * 40
CHECKPOINT = "a" * 64
PATHS = frozenset({"gameplay-server/src/worker.js"})
STABLE_READS = {path: "c" * 40 for path in REQUIRED_STABLE_READ_PATHS}


def claim(request_id="req-1", **kwargs):
    owner = kwargs.pop("owner", "codex")
    paths = kwargs.pop("paths", PATHS)
    generation = kwargs.pop("generation", 0)
    return Claim(
        request_id=request_id, owner=owner, target_pr=461, generation=generation,
        base_sha=BASE, source_sha=HEAD, checkpoint_sha256=CHECKPOINT,
        paths=paths, stable_reads=kwargs.pop("stable_reads", STABLE_READS), **kwargs,
    )


class FenceTests(unittest.TestCase):
    def setUp(self):
        self.store = AtomicReservationModel(CHECKPOINT)

    def test_atomic_competing_acquisition_only_one_wins(self):
        barrier = threading.Barrier(3)
        results = []
        failures = []
        def run(n):
            barrier.wait()
            try:
                results.append(self.store.acquire(claim(f"req-{n}"), 0))
            except FenceRejected as e:
                failures.append(str(e))
        threads = [threading.Thread(target=run, args=(n,)) for n in (1, 2)]
        for t in threads: t.start()
        barrier.wait()
        for t in threads: t.join()
        self.assertEqual(len(results), 1)
        self.assertEqual(len(failures), 1)
        self.assertEqual(results[0].generation, 1)

    def test_identical_duplicate_request_is_idempotent(self):
        first = self.store.acquire(claim(), 0)
        second = self.store.acquire(claim(), 0)
        self.assertEqual(first, second)
        self.assertEqual(self.store.snapshot()["generation"], 1)

    def test_duplicate_request_id_with_changed_payload_fails(self):
        self.store.acquire(claim(), 0)
        with self.assertRaisesRegex(FenceRejected, "conflicting"):
            self.store.acquire(claim(owner="other"), 0)



    def test_stable_read_sha_drift_fails_closed(self):
        validate_stable_read_snapshot(STABLE_READS, dict(STABLE_READS))
        changed = dict(STABLE_READS)
        changed["ORCHESTRATION.md"] = "d" * 40
        with self.assertRaisesRegex(FenceRejected, "stable-read dependency changed"):
            validate_stable_read_snapshot(STABLE_READS, changed)

    def test_missing_stable_read_dependency_fails_closed(self):
        incomplete = dict(STABLE_READS)
        incomplete.pop("ORCHESTRATION.md")
        with self.assertRaisesRegex(FenceRejected, "stable-read dependency"):
            self.store.acquire(claim("missing-read", stable_reads=incomplete), 0)

    def test_stale_and_missing_generation_fail_closed(self):
        with self.assertRaisesRegex(FenceRejected, "missing or invalid"):
            self.store.acquire(claim(), None)
        with self.assertRaisesRegex(FenceRejected, "claim generation"):
            self.store.acquire(claim(generation=4), 0)
        active = self.store.acquire(claim(), 0)
        with self.assertRaisesRegex(FenceRejected, "stale"):
            self.store.acquire(claim("req-2"), 0)
        with self.assertRaisesRegex(FenceRejected, "missing"):
            self.store.validate_publication(
                generation=None, target_pr=461, base_sha=BASE, source_sha=HEAD,
                changed_paths=PATHS,
            )
        with self.assertRaisesRegex(FenceRejected, "stale"):
            self.store.validate_publication(
                generation=active.generation - 1, target_pr=461, base_sha=BASE,
                source_sha=HEAD, changed_paths=PATHS,
            )

    def test_scope_violation_and_sha_drift_fail(self):
        active = self.store.acquire(claim(), 0)
        with self.assertRaisesRegex(FenceRejected, "scope"):
            self.store.validate_publication(
                generation=active.generation, target_pr=461, base_sha=BASE,
                source_sha=HEAD, changed_paths={"gameplay-server/secret.txt"},
            )
        with self.assertRaisesRegex(FenceRejected, "SHA"):
            self.store.validate_publication(
                generation=active.generation, target_pr=461, base_sha=BASE,
                source_sha="3" * 40, changed_paths=PATHS,
            )

    def test_fence_loss_invalidates_old_generation_and_requires_recovery(self):
        active = self.store.acquire(claim(), 0)
        self.store.invalidate_on_fence_loss(active.generation)
        snap = self.store.snapshot()
        self.assertEqual(snap["status"], "fence_lost")
        self.assertEqual(snap["invalidated_generation"], 1)
        self.assertEqual(snap["generation"], 2)
        with self.assertRaisesRegex(FenceRejected, "succession"):
            self.store.acquire(claim("req-2", generation=2), 2)
        with self.assertRaisesRegex(FenceRejected, "readback"):
            self.store.acquire(
                claim("req-3", generation=2, recovery_decision_id="owner-decision",
                      recovery_readback_sha256="b" * 64), 2,
            )
        recovered = self.store.acquire(
            claim("req-4", generation=2, recovery_decision_id="owner-decision",
                  recovery_readback_sha256=CHECKPOINT), 2,
        )
        self.assertEqual(recovered.generation, 3)

    def test_source_pr_manifest_requires_exact_binding(self):
        manifest = {
            "scope_id": "chat05b", "historical_claim": "UNKNOWN",
            "status": "active", "generation": 7,
            "reservation": {
                "generation": 7, "target_pr": 461, "owner": OWNER_LOGIN,
                "base_sha": BASE, "source_sha": HEAD, "checkpoint_sha256": CHECKPOINT,
                "paths": sorted(PATHS), "stable_reads": STABLE_READS,
            },
        }
        validate_manifest_for_source_pr(
            manifest, target_pr=461, base_sha=BASE, source_sha=HEAD,
            generation=7, changed_paths=PATHS,
        )
        with self.assertRaisesRegex(FenceRejected, "designated"):
            validate_manifest_for_source_pr(
                manifest, target_pr=462, base_sha=BASE, source_sha=HEAD,
                generation=7, changed_paths=PATHS,
            )

    def test_source_pr_rejects_stale_duplicate_or_scope_mismatch(self):
        manifest = {
            "scope_id": "chat05b", "historical_claim": "UNKNOWN",
            "status": "active", "generation": 7,
            "reservation": {
                "generation": 7, "target_pr": 461, "owner": OWNER_LOGIN,
                "base_sha": BASE, "source_sha": HEAD, "checkpoint_sha256": CHECKPOINT,
                "paths": sorted(PATHS), "stable_reads": STABLE_READS,
            },
        }
        with self.assertRaisesRegex(FenceRejected, "stale"):
            validate_manifest_for_source_pr(
                manifest, target_pr=461, base_sha=BASE, source_sha=HEAD,
                generation=6, changed_paths=PATHS,
            )
        with self.assertRaisesRegex(FenceRejected, "scope"):
            validate_manifest_for_source_pr(
                manifest, target_pr=461, base_sha=BASE, source_sha=HEAD,
                generation=7, changed_paths=ALLOWED_PATHS,
            )



    def test_migration_0011_is_read_only_and_never_publishable(self):
        with self.assertRaisesRegex(FenceRejected, "outside"):
            self.store.acquire(
                claim("immut", paths=frozenset({"gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql"})),
                0,
            )
        manifest = {
            "scope_id": "chat05b", "historical_claim": "UNKNOWN",
            "status": "active", "generation": 1,
            "reservation": {
                "generation": 1, "target_pr": 461, "owner": OWNER_LOGIN,
                "base_sha": BASE, "source_sha": HEAD, "checkpoint_sha256": CHECKPOINT,
                "paths": ["gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql"], "stable_reads": STABLE_READS,
            },
        }
        with self.assertRaisesRegex(FenceRejected, "immutable migration"):
            validate_manifest_for_source_pr(
                manifest, target_pr=461, base_sha=BASE, source_sha=HEAD,
                generation=1,
                changed_paths={"gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql"},
            )

    def test_owner_approval_is_exact_head_author_and_operation(self):
        good = [{
            "user": {"login": OWNER_LOGIN}, "state": "APPROVED",
            "commit_id": HEAD, "body": "05B-TASK-GO: chat05b generation 7",
        }]
        require_owner_approval(
            good, head_sha=HEAD,
            marker="05B-TASK-GO: chat05b generation 7",
        )
        for bad in (
            [{**good[0], "commit_id": BASE}],
            [{**good[0], "user": {"login": "another-user"}}],
            [{**good[0], "body": "approved"}],
            [good[0], {**good[0], "state": "CHANGES_REQUESTED", "body": "stop"}],
        ):
            with self.assertRaises(FenceRejected):
                require_owner_approval(
                    bad, head_sha=HEAD,
                    marker="05B-TASK-GO: chat05b generation 7",
                )

    def test_serialized_manifest_claim_and_competing_claim(self):
        base = {
            "scope_id": "chat05b", "historical_claim": "UNKNOWN",
            "status": "blocked", "generation": 0, "reservation": None,
            "history_request_ids": [],
        }
        proposal = {
            "scope_id": "chat05b", "historical_claim": "UNKNOWN",
            "status": "active", "generation": 1, "history_request_ids": ["claim-A"],
            "reservation": {
                "request_id": "claim-A", "owner": OWNER_LOGIN, "target_pr": 461,
                "generation": 1, "base_sha": BASE, "source_sha": HEAD,
                "checkpoint_sha256": CHECKPOINT, "paths": sorted(PATHS), "stable_reads": STABLE_READS,
                "succession_decision_id": "owner-decision",
                "recovery_readback_sha256": CHECKPOINT,
            },
        }
        validate_manifest_transition(base, proposal, {MANIFEST_PATH})
        stale_competitor = dict(proposal)
        stale_competitor["reservation"] = dict(proposal["reservation"], request_id="claim-B")
        stale_competitor["history_request_ids"] = ["claim-B"]
        with self.assertRaisesRegex(FenceRejected, "exactly one generation"):
            validate_manifest_transition(proposal, stale_competitor, {MANIFEST_PATH})

    def test_manifest_fence_loss_preserves_claim_then_recovery_requires_evidence(self):
        active = {
            "scope_id": "chat05b", "historical_claim": "UNKNOWN",
            "status": "active", "generation": 3, "history_request_ids": ["req-3"],
            "reservation": {"request_id": "req-3", "generation": 3, "checkpoint_sha256": CHECKPOINT, "stable_reads": STABLE_READS},
        }
        lost = {
            **active, "status": "fence_lost", "generation": 4,
            "invalidated_generation": 3,
        }
        validate_manifest_transition(active, lost, {MANIFEST_PATH})
        recovered = {
            "scope_id": "chat05b", "historical_claim": "UNKNOWN",
            "status": "active", "generation": 5, "history_request_ids": ["req-3", "req-5"],
            "reservation": {
                "request_id": "req-5", "owner": OWNER_LOGIN, "target_pr": 461,
                "generation": 5, "base_sha": BASE, "source_sha": HEAD,
                "checkpoint_sha256": CHECKPOINT, "paths": sorted(PATHS), "stable_reads": STABLE_READS,
                "recovery_decision_id": "new-owner-decision",
                "recovery_readback_sha256": CHECKPOINT,
            },
        }
        with self.assertRaisesRegex(FenceRejected, "readback does not match"):
            validate_manifest_transition(lost, {**recovered, "reservation": dict(recovered["reservation"], recovery_readback_sha256="b" * 64)}, {MANIFEST_PATH})
        with self.assertRaisesRegex(FenceRejected, "preserve the prior checkpoint"):
            validate_manifest_transition(lost, {**recovered, "reservation": dict(recovered["reservation"], checkpoint_sha256="b" * 64, recovery_readback_sha256="b" * 64)}, {MANIFEST_PATH})
        validate_manifest_transition(lost, recovered, {MANIFEST_PATH})

    def test_manifest_rejects_scope_expansion_expiry_and_duplicate_request(self):
        base = {
            "scope_id": "chat05b", "historical_claim": "UNKNOWN",
            "status": "blocked", "generation": 0, "reservation": None,
            "history_request_ids": ["prior"],
        }
        candidate = {
            "scope_id": "chat05b", "historical_claim": "UNKNOWN",
            "status": "active", "generation": 1, "history_request_ids": ["prior", "prior"],
            "reservation": {
                "request_id": "prior", "owner": "owner", "target_pr": 461,
                "generation": 1, "base_sha": BASE, "source_sha": HEAD,
                "checkpoint_sha256": CHECKPOINT, "paths": sorted(ALLOWED_PATHS | {"gameplay-server/extra.sql"}), "stable_reads": STABLE_READS,
                "succession_decision_id": "owner-decision",
                "recovery_readback_sha256": CHECKPOINT,
            },
        }
        with self.assertRaisesRegex(FenceRejected, "unique"):
            validate_manifest_transition(base, candidate, {MANIFEST_PATH})
        fresh_base = {**base, "history_request_ids": []}
        expanded = {
            **candidate,
            "history_request_ids": ["new"],
            "reservation": dict(
                candidate["reservation"], request_id="new",
                paths=sorted(ALLOWED_PATHS | {"gameplay-server/extra.sql"}),
            ),
        }
        with self.assertRaisesRegex(FenceRejected, "paths exceed"):
            validate_manifest_transition(fresh_base, expanded, {MANIFEST_PATH})
        with self.assertRaisesRegex(FenceRejected, "expiry or direct release"):
            validate_manifest_transition(base, {**base, "status": "idle", "generation": 1}, {MANIFEST_PATH})

    def test_blocked_state_cannot_be_used_as_a_reservation(self):
        manifest = {
            "scope_id": "chat05b", "historical_claim": "UNKNOWN",
            "status": "blocked", "generation": 0, "reservation": None,
        }
        with self.assertRaisesRegex(FenceRejected, "active reservation"):
            validate_manifest_for_source_pr(
                manifest, target_pr=461, base_sha=BASE, source_sha=HEAD,
                generation=1, changed_paths=PATHS,
            )


if __name__ == "__main__":
    unittest.main()
