import os
import tempfile
import threading
import unittest
from contextlib import closing

from chat05b_write_reservation import (
    CANONICAL_PATHS, PERMITTED_OPERATION, Request, TrustedRefSnapshot,
    ReservationError, SQLiteWriteReservation, Successor,
)

MAIN = "a" * 40
HEAD = "b" * 40
CHECKPOINT = "c" * 64
EVIDENCE = "d" * 64
T0 = 1_800_000_000_000


class TestVerifier:
    def assigned_writer(self, authenticated_writer_id, assigned_writer_id):
        return authenticated_writer_id == assigned_writer_id and authenticated_writer_id in {"writer-a", "writer-b"}

    def successor(self, proof, *, scope, old_generation, new_writer_id, invalidates_generation, authorization_id):
        return proof == f"signed:{scope}:{old_generation}:{new_writer_id}:{authorization_id}"


def request(*, writer="writer-a", authenticated=None, request_id="req-1", generation=0, paths=CANONICAL_PATHS,
            main=MAIN, head=HEAD, state="KNOWN", expiry=T0 + 10_000, observed=T0,
            successor=None, operation=PERMITTED_OPERATION):
    return Request(request_id, authenticated or writer, writer, main, head, paths, operation, "auth-1",
                   CHECKPOINT, EVIDENCE, expiry, generation, state, successor)


def refs(main=MAIN, head=HEAD, observed=T0):
    return TrustedRefSnapshot(main, head, observed)


class ReservationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.db_path = os.path.join(self.temp.name, "synthetic.sqlite")
        self.ledger = SQLiteWriteReservation(self.db_path, TestVerifier())

    def tearDown(self):
        self.temp.cleanup()

    def test_exact_initial_acquire_and_receipt_binds_future_cas(self):
        r = self.ledger.acquire(request(), refs=refs(), trusted_now_ms=T0)
        self.assertEqual(r.generation, 1)
        self.assertEqual(r.paths, CANONICAL_PATHS)
        self.assertEqual(r.main_sha, MAIN)
        self.assertEqual(r.expected_head_sha, HEAD)
        self.assertEqual(r.publisher_precondition, "CAS live head == expected_head_sha")

    def test_two_connections_linearize_one_winner(self):
        barrier = threading.Barrier(2)
        results = []
        lock = threading.Lock()

        def contender(name):
            ledger = SQLiteWriteReservation(self.db_path, TestVerifier())
            barrier.wait()
            try:
                result = ledger.acquire(request(writer=name, request_id=f"{name}-request"), refs=refs(), trusted_now_ms=T0)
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
            self.ledger.acquire(request(writer="writer-b", generation=1, expiry=late + 10_000), refs=refs(observed=late), trusted_now_ms=late)
        s = Successor("writer-b", 1, "succ-auth", "signed:chat05b-two-path-write:1:writer-b:succ-auth")
        second = self.ledger.acquire(request(writer="writer-b", request_id="req-2", generation=1, expiry=late + 10_000,
                                             observed=late, successor=s), refs=refs(observed=late), trusted_now_ms=late)
        self.assertEqual(second.generation, 2)
        with closing(self.ledger._connect()) as db:
            events = [row[0] for row in db.execute("SELECT event FROM events ORDER BY event_id")]
        self.assertEqual(events, ["ACQUIRED", "INVALIDATED", "ACQUIRED"])

    def test_released_generation_still_requires_explicit_successor(self):
        first = self.ledger.acquire(request(), refs=refs(), trusted_now_ms=T0)
        self.ledger.release(first, authenticated_writer_id="writer-a", trusted_now_ms=T0 + 1)
        with self.assertRaisesRegex(ReservationError, "requires exact successor"):
            self.ledger.acquire(request(writer="writer-b", generation=1), refs=refs(observed=T0 + 2), trusted_now_ms=T0 + 2)

    def test_rejects_wrong_writer_paths_alias_duplicates_unknown_state_and_operation(self):
        bad_requests = [
            request(writer="writer-b", authenticated="writer-a"),
            request(paths=(CANONICAL_PATHS[0], "./" + CANONICAL_PATHS[1])),
            request(paths=(CANONICAL_PATHS[0], CANONICAL_PATHS[0])),
            request(state="UNKNOWN"),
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
            self.ledger.acquire(request(writer="writer-b", generation=1, expiry=late + 1,
                                        observed=late, successor=bad), refs=refs(observed=late), trusted_now_ms=late)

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
