import os
import hashlib
import json
import tempfile
import threading
import unittest
from contextlib import closing
from dataclasses import replace

from chat05b_write_reservation import (
    CANONICAL_PATHS, PERMITTED_OPERATION, InitialAdmission, Request, TrustedRefSnapshot,
    ReservationError, SQLiteWriteReservation, Successor,
)

MAIN = "a" * 40
HEAD = "b" * 40
CHECKPOINT = "c" * 64
PRESERVATION = "e" * 64
FENCING = "f" * 64
EVIDENCE = "d" * 64
T0 = 1_800_000_000_000
APPROVED_INITIALS = {}


def proof_payload(authorization):
    value = authorization.__dict__.copy()
    value.pop("proof")
    return json.dumps(value, sort_keys=True, separators=(",", ":"))


class TestVerifier:
    """Deterministic test-only authority adapter; it has no real signing key."""
    def assigned_writer(self, authenticated_writer_id, assigned_writer_id):
        return authenticated_writer_id == assigned_writer_id and authenticated_writer_id in {"writer-a", "writer-b"}

    def initial_admission(self, proof, *, scope, current_generation, request, authorization, trusted_now_ms):
        payload = proof_payload(authorization)
        return (
            APPROVED_INITIALS.get(proof) == payload
            and scope == "chat05b-two-path-write"
            and current_generation == 0
            and authorization.expected_generation == 0
            and authorization.previous_authority_status in {"VERIFIED_ABSENT", "VERIFIED_CLEARED"}
            and trusted_now_ms < authorization.expires_at_ms
            and request.task_id == authorization.task_id
        )

    def successor(self, proof, *, scope, old_generation, new_writer_id, invalidates_generation, authorization_id):
        return proof == f"signed:{scope}:{old_generation}:{new_writer_id}:{authorization_id}"


def refs(main=MAIN, head=HEAD, observed=T0):
    return TrustedRefSnapshot(main, head, observed)


def make_initial(*, task_id, writer, generation, authorization_id, main=MAIN, head=HEAD,
                 paths=CANONICAL_PATHS, operation=PERMITTED_OPERATION, checkpoint=CHECKPOINT,
                 preservation=PRESERVATION, fencing=FENCING, evidence=EVIDENCE,
                 expires=T0 + 10_000, previous_status="VERIFIED_ABSENT",
                 previous_evidence_id="prior-authority-proof-1", proof=None):
    authorization = InitialAdmission(
        authorization_id=authorization_id,
        task_id=task_id,
        expected_generation=generation,
        authenticated_writer_id=writer,
        assigned_writer_id=writer,
        previous_authority_status=previous_status,
        previous_authority_evidence_id=previous_evidence_id,
        main_sha=main,
        expected_head_sha=head,
        paths=paths,
        operation=operation,
        checkpoint_sha256=checkpoint,
        preservation_sha256=preservation,
        fencing_sha256=fencing,
        evidence_sha256=evidence,
        expires_at_ms=expires,
        proof="",
    )
    payload = proof_payload(authorization)
    if proof is None:
        proof = "synthetic-approved:" + hashlib.sha256(payload.encode("utf-8")).hexdigest()
        APPROVED_INITIALS[proof] = payload
    return replace(authorization, proof=proof)


def request(*, writer="writer-a", authenticated=None, request_id="req-1", task_id="task-1",
            generation=0, paths=CANONICAL_PATHS, main=MAIN, head=HEAD, expiry=T0 + 10_000,
            checkpoint=CHECKPOINT, preservation=PRESERVATION, fencing=FENCING, evidence=EVIDENCE,
            authorization_id="auth-1", initial="auto", successor=None, operation=PERMITTED_OPERATION):
    auth_writer = authenticated or writer
    initial_authorization = None
    if initial == "auto" and generation == 0:
        initial_authorization = make_initial(
            task_id=task_id, writer=writer, generation=generation, authorization_id=authorization_id,
            main=main, head=head, paths=paths, operation=operation, checkpoint=checkpoint,
            preservation=preservation, fencing=fencing, evidence=evidence, expires=expiry,
        )
    elif initial != "auto":
        initial_authorization = initial
    return Request(
        request_id=request_id,
        task_id=task_id,
        authenticated_writer_id=auth_writer,
        assigned_writer_id=writer,
        main_sha=main,
        expected_head_sha=head,
        paths=paths,
        operation=operation,
        authorization_id=authorization_id,
        checkpoint_sha256=checkpoint,
        preservation_sha256=preservation,
        fencing_sha256=fencing,
        evidence_sha256=evidence,
        expires_at_ms=expiry,
        expected_generation=generation,
        initial_authorization=initial_authorization,
        successor=successor,
    )


class ReservationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self.temp.name, "synthetic.sqlite")
        self.ledger = SQLiteWriteReservation(self.db_path, TestVerifier())

    def tearDown(self):
        self.temp.cleanup()

    def test_exact_initial_acquire_requires_and_records_verified_proof(self):
        r = self.ledger.acquire(request(), refs=refs(), trusted_now_ms=T0)
        self.assertEqual(r.generation, 1)
        self.assertEqual(r.task_id, "task-1")
        self.assertEqual(r.paths, CANONICAL_PATHS)
        self.assertEqual(r.main_sha, MAIN)
        self.assertEqual(r.expected_head_sha, HEAD)
        self.assertEqual(r.preservation_sha256, PRESERVATION)
        self.assertEqual(r.fencing_sha256, FENCING)
        self.assertEqual(r.admission_basis, "verified-initial-authority")
        self.assertEqual(r.initial_authorization_id, "auth-1")
        self.assertEqual(r.previous_authority_status, "VERIFIED_ABSENT")
        self.assertEqual(r.previous_authority_evidence_id, "prior-authority-proof-1")
        self.assertEqual(r.publisher_precondition, "CAS live head == expected_head_sha")
        with closing(self.ledger._connect()) as db:
            history = db.execute("SELECT * FROM reservation_history").fetchone()
            event = db.execute("SELECT detail_json FROM events WHERE event='ACQUIRED'").fetchone()[0]
        self.assertEqual(history["task_id"], "task-1")
        self.assertEqual(history["admission_basis"], "verified-initial-authority")
        self.assertIn("prior-authority-proof-1", event)

    def test_generation_zero_rejects_missing_or_declined_initial_proof(self):
        with self.assertRaisesRegex(ReservationError, "requires explicit trusted legacy-scope proof"):
            self.ledger.acquire(request(initial=None), refs=refs(), trusted_now_ms=T0)
        declined = make_initial(task_id="task-1", writer="writer-a", generation=0,
                                authorization_id="auth-1", proof="synthetic-declined")
        with self.assertRaisesRegex(ReservationError, "declined or could not be verified"):
            self.ledger.acquire(request(initial=declined), refs=refs(), trusted_now_ms=T0)
        self.assertEqual(self.ledger.current()["generation"], 0)

    def test_initial_proof_generation_must_be_an_integer_not_a_boolean(self):
        proof = make_initial(task_id="task-1", writer="writer-a", generation=0,
                             authorization_id="auth-1")
        malformed = replace(proof, expected_generation=False)
        with self.assertRaisesRegex(ReservationError, "integer generation zero"):
            self.ledger.acquire(request(initial=malformed), refs=refs(), trusted_now_ms=T0)

    def test_initial_proof_rejects_unknown_previous_authority_and_missing_evidence_id(self):
        unknown = make_initial(task_id="task-1", writer="writer-a", generation=0,
                               authorization_id="auth-1", previous_status="UNKNOWN")
        with self.assertRaisesRegex(ReservationError, "previous authority is unknown"):
            self.ledger.acquire(request(initial=unknown), refs=refs(), trusted_now_ms=T0)
        missing = make_initial(task_id="task-1", writer="writer-a", generation=0,
                               authorization_id="auth-1", previous_evidence_id="")
        with self.assertRaisesRegex(ReservationError, "previous authority evidence id"):
            self.ledger.acquire(request(initial=missing), refs=refs(), trusted_now_ms=T0)

    def test_initial_proof_binds_task_actor_base_head_and_all_evidence_digests(self):
        baseline = make_initial(task_id="task-1", writer="writer-a", generation=0,
                                authorization_id="auth-1", main="0" * 40)
        with self.assertRaisesRegex(ReservationError, "does not bind this task"):
            self.ledger.acquire(request(initial=baseline), refs=refs(), trusted_now_ms=T0)

        digest_mismatch = make_initial(task_id="task-1", writer="writer-a", generation=0,
                                       authorization_id="auth-1", fencing="0" * 64)
        with self.assertRaisesRegex(ReservationError, "does not bind this task"):
            self.ledger.acquire(request(initial=digest_mismatch), refs=refs(), trusted_now_ms=T0)

        task_mismatch = make_initial(task_id="another-task", writer="writer-a", generation=0,
                                     authorization_id="auth-1")
        with self.assertRaisesRegex(ReservationError, "does not bind this task"):
            self.ledger.acquire(request(initial=task_mismatch), refs=refs(), trusted_now_ms=T0)

        writer_mismatch = request(writer="writer-b", authenticated="writer-a")
        with self.assertRaisesRegex(ReservationError, "writer identity is not authenticated"):
            self.ledger.acquire(writer_mismatch, refs=refs(), trusted_now_ms=T0)

    def test_two_connections_linearize_one_winner(self):
        barrier = threading.Barrier(2)
        results = []
        lock = threading.Lock()

        def contender(name):
            ledger = SQLiteWriteReservation(self.db_path, TestVerifier())
            barrier.wait()
            try:
                result = ledger.acquire(request(writer=name, request_id=f"{name}-request", task_id="race-task"),
                                        refs=refs(), trusted_now_ms=T0)
            except ReservationError as exc:
                result = exc
            with lock:
                results.append(result)

        a = threading.Thread(target=contender, args=("writer-a",))
        b = threading.Thread(target=contender, args=("writer-b",))
        a.start(); b.start(); a.join(5); b.join(5)
        self.assertFalse(a.is_alive() or b.is_alive())
        self.assertEqual(sum(not isinstance(x, Exception) for x in results), 1)
        with closing(SQLiteWriteReservation(self.db_path, TestVerifier())._connect()) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM reservation_history").fetchone()[0], 1)

    def test_expiry_does_not_allow_takeover_without_exact_successor(self):
        first = self.ledger.acquire(request(), refs=refs(), trusted_now_ms=T0)
        late = T0 + 20_000
        with self.assertRaisesRegex(ReservationError, "requires authenticated successor"):
            self.ledger.acquire(request(writer="writer-b", generation=1, expiry=late + 10_000),
                                refs=refs(observed=late), trusted_now_ms=late)
        s = Successor("writer-b", 1, "succ-auth", "signed:chat05b-two-path-write:1:writer-b:succ-auth")
        second = self.ledger.acquire(request(writer="writer-b", request_id="req-2", task_id="task-2",
                                             generation=1, expiry=late + 10_000, successor=s),
                                     refs=refs(observed=late), trusted_now_ms=late)
        self.assertEqual(second.generation, 2)
        self.assertEqual(second.admission_basis, "verified-successor-authority")
        self.assertIsNone(second.initial_authorization_id)
        with closing(self.ledger._connect()) as db:
            events = [row[0] for row in db.execute("SELECT event FROM events ORDER BY event_id")]
        self.assertEqual(events, ["ACQUIRED", "INVALIDATED", "ACQUIRED"])

    def test_released_generation_still_requires_explicit_successor(self):
        first = self.ledger.acquire(request(), refs=refs(), trusted_now_ms=T0)
        self.ledger.release(first, authenticated_writer_id="writer-a", trusted_now_ms=T0 + 1)
        with self.assertRaisesRegex(ReservationError, "requires exact successor"):
            self.ledger.acquire(request(writer="writer-b", task_id="task-2", generation=1),
                                refs=refs(observed=T0 + 2), trusted_now_ms=T0 + 2)

    def test_rejects_wrong_writer_paths_alias_duplicates_unknown_state_and_operation(self):
        bad_requests = [
            request(writer="writer-b", authenticated="writer-a"),
            request(paths=(CANONICAL_PATHS[0], "./" + CANONICAL_PATHS[1])),
            request(paths=(CANONICAL_PATHS[0], CANONICAL_PATHS[0])),
            request(operation="write-anything"),
            request(main="0" * 40),
            request(head="0" * 40),
            request(expiry=T0),
        ]
        for bad in bad_requests:
            with self.subTest(bad=bad):
                with self.assertRaises(ReservationError):
                    self.ledger.acquire(bad, refs=refs(), trusted_now_ms=T0)
        with self.assertRaisesRegex(ReservationError, "stale or future-dated"):
            self.ledger.acquire(request(), refs=refs(observed=T0 - 60_000), trusted_now_ms=T0)

    def test_rejects_stale_generation_and_unverified_successor(self):
        self.ledger.acquire(request(), refs=refs(), trusted_now_ms=T0)
        with self.assertRaisesRegex(ReservationError, "stale generation"):
            self.ledger.acquire(request(generation=0), refs=refs(observed=T0 + 1), trusted_now_ms=T0 + 1)
        late = T0 + 20_000
        bad = Successor("writer-b", 1, "succ-auth", "forged")
        with self.assertRaisesRegex(ReservationError, "not authenticated"):
            self.ledger.acquire(request(writer="writer-b", task_id="task-2", generation=1,
                                        expiry=late + 1, successor=bad),
                                refs=refs(observed=late), trusted_now_ms=late)

    def test_release_requires_exact_writer_and_generation(self):
        receipt = self.ledger.acquire(request(), refs=refs(), trusted_now_ms=T0)
        with self.assertRaisesRegex(ReservationError, "identity or generation"):
            self.ledger.release(receipt, authenticated_writer_id="writer-b", trusted_now_ms=T0 + 1)
        self.ledger.release(receipt, authenticated_writer_id="writer-a", trusted_now_ms=T0 + 1)
        self.assertEqual(self.ledger.current()["state"], "RELEASED")

    def test_history_tables_are_append_only(self):
        self.ledger.acquire(request(), refs=refs(), trusted_now_ms=T0)
        with self.assertRaisesRegex(Exception, "append-only history"):
            with closing(self.ledger._connect()) as db:
                db.execute("DELETE FROM reservation_history")


if __name__ == "__main__":
    unittest.main()
