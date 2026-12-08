"""UNCONNECTED local admission ledger for a future two-path writer.

This module reserves a scope in SQLite only. It is not wired to an application,
repository, or production database. A future trusted publisher must consume the
receipt and perform its own atomic compare-and-swap against the live provider
head. Checking a head here and updating it later is a TOCTOU race and does not
enforce a write reservation.
"""
from __future__ import annotations

from dataclasses import dataclass
from contextlib import closing
import json
import re
import sqlite3
import time
import uuid
from typing import Protocol

SCOPE = "chat05b-two-path-write"
CANONICAL_PATHS = (
    "gameplay-server/src/worker.js",
    "gameplay-server/test/private_api_local_test.mjs",
)
PERMITTED_OPERATION = "write-exact-paths"
_SHA1 = re.compile(r"^[0-9a-f]{40}$")
_SHA256 = re.compile(r"^[0-9a-f]{64}$")
_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")


class ReservationError(Exception):
    """Fail-closed admission error."""


class AuthorityVerifier(Protocol):
    """Trusted adapter; implementations must verify server-side identity/proofs."""
    def assigned_writer(self, authenticated_writer_id: str, assigned_writer_id: str) -> bool: ...
    def successor(self, proof: str, *, scope: str, old_generation: int,
                  new_writer_id: str, invalidates_generation: int,
                  authorization_id: str) -> bool: ...


@dataclass(frozen=True)
class TrustedRefSnapshot:
    """Provider read obtained by the trusted adapter, never decoded from user input."""
    main_sha: str
    head_sha: str
    observed_at_ms: int


@dataclass(frozen=True)
class Successor:
    writer_id: str
    invalidates_generation: int
    authorization_id: str
    proof: str


@dataclass(frozen=True)
class Request:
    request_id: str
    authenticated_writer_id: str
    assigned_writer_id: str
    main_sha: str
    expected_head_sha: str
    paths: tuple[str, ...]
    operation: str
    authorization_id: str
    checkpoint_sha256: str
    evidence_sha256: str
    expires_at_ms: int
    expected_generation: int
    application_state: str = "KNOWN"
    successor: Successor | None = None


@dataclass(frozen=True)
class Receipt:
    reservation_id: str
    generation: int
    writer_id: str
    main_sha: str
    expected_head_sha: str
    paths: tuple[str, ...]
    operation: str
    authorization_id: str
    checkpoint_sha256: str
    evidence_sha256: str
    issued_at_ms: int
    expires_at_ms: int
    publisher_precondition: str


class SQLiteWriteReservation:
    """Single fixed-scope reservation ledger, using SQLite transaction CAS."""

    def __init__(self, database: str, verifier: AuthorityVerifier,
                 *, max_ref_age_ms: int = 30_000, max_future_skew_ms: int = 2_000):
        self.database = database
        self.verifier = verifier
        self.max_ref_age_ms = max_ref_age_ms
        self.max_future_skew_ms = max_future_skew_ms
        self._initialize()

    def _connect(self) -> sqlite3.Connection:
        db = sqlite3.connect(self.database, timeout=10, isolation_level=None)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON")
        db.execute("PRAGMA busy_timeout = 10000")
        return db

    def _initialize(self) -> None:
        with closing(self._connect()) as db:
            db.execute("PRAGMA journal_mode = WAL")
            db.executescript("""
                CREATE TABLE IF NOT EXISTS scope_state (
                    scope TEXT PRIMARY KEY,
                    generation INTEGER NOT NULL CHECK(generation >= 0),
                    reservation_id TEXT,
                    writer_id TEXT,
                    main_sha TEXT,
                    expected_head_sha TEXT,
                    paths_json TEXT,
                    operation TEXT,
                    authorization_id TEXT,
                    checkpoint_sha256 TEXT,
                    evidence_sha256 TEXT,
                    issued_at_ms INTEGER,
                    expires_at_ms INTEGER,
                    state TEXT NOT NULL CHECK(state IN ('EMPTY','HELD','RELEASED','INVALIDATED'))
                );
                CREATE TABLE IF NOT EXISTS reservation_history (
                    reservation_id TEXT PRIMARY KEY,
                    scope TEXT NOT NULL,
                    generation INTEGER NOT NULL,
                    request_id TEXT NOT NULL UNIQUE,
                    writer_id TEXT NOT NULL,
                    main_sha TEXT NOT NULL,
                    expected_head_sha TEXT NOT NULL,
                    paths_json TEXT NOT NULL,
                    operation TEXT NOT NULL,
                    authorization_id TEXT NOT NULL,
                    checkpoint_sha256 TEXT NOT NULL,
                    evidence_sha256 TEXT NOT NULL,
                    issued_at_ms INTEGER NOT NULL,
                    expires_at_ms INTEGER NOT NULL,
                    successor_authorization_id TEXT
                );
                CREATE TABLE IF NOT EXISTS events (
                    event_id INTEGER PRIMARY KEY AUTOINCREMENT,
                    scope TEXT NOT NULL,
                    generation INTEGER NOT NULL,
                    event TEXT NOT NULL,
                    reservation_id TEXT NOT NULL,
                    at_ms INTEGER NOT NULL,
                    detail_json TEXT NOT NULL
                );
                CREATE TRIGGER IF NOT EXISTS history_no_update
                    BEFORE UPDATE ON reservation_history BEGIN SELECT RAISE(ABORT,'append-only history'); END;
                CREATE TRIGGER IF NOT EXISTS history_no_delete
                    BEFORE DELETE ON reservation_history BEGIN SELECT RAISE(ABORT,'append-only history'); END;
                CREATE TRIGGER IF NOT EXISTS events_no_update
                    BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT,'append-only events'); END;
                CREATE TRIGGER IF NOT EXISTS events_no_delete
                    BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT,'append-only events'); END;
            """)
            db.execute("INSERT OR IGNORE INTO scope_state(scope,generation,state) VALUES(?,0,'EMPTY')", (SCOPE,))

    @staticmethod
    def _valid_id(value: str, label: str) -> None:
        if not isinstance(value, str) or not _ID.fullmatch(value):
            raise ReservationError(f"invalid {label}")

    @staticmethod
    def _valid_sha(value: str, pattern: re.Pattern[str], label: str) -> None:
        if not isinstance(value, str) or not pattern.fullmatch(value):
            raise ReservationError(f"invalid {label}")

    def _validate(self, r: Request, now: int, refs: TrustedRefSnapshot) -> None:
        for name, value in (("request_id", r.request_id), ("authenticated_writer_id", r.authenticated_writer_id),
                            ("assigned_writer_id", r.assigned_writer_id), ("authorization_id", r.authorization_id)):
            self._valid_id(value, name)
        self._valid_sha(r.main_sha, _SHA1, "main SHA")
        self._valid_sha(r.expected_head_sha, _SHA1, "expected head SHA")
        self._valid_sha(r.checkpoint_sha256, _SHA256, "checkpoint digest")
        self._valid_sha(r.evidence_sha256, _SHA256, "evidence digest")
        if r.paths != CANONICAL_PATHS:
            raise ReservationError("path set must equal the exact canonical ordered tuple")
        if r.operation != PERMITTED_OPERATION:
            raise ReservationError("operation is not permitted")
        if r.application_state != "KNOWN":
            raise ReservationError("unknown application state")
        if type(r.expected_generation) is not int or r.expected_generation < 0:
            raise ReservationError("invalid expected generation")
        if not isinstance(refs, TrustedRefSnapshot):
            raise ReservationError("trusted provider ref snapshot is required")
        self._valid_sha(refs.main_sha, _SHA1, "observed main SHA")
        self._valid_sha(refs.head_sha, _SHA1, "observed head SHA")
        if refs.main_sha != r.main_sha or refs.head_sha != r.expected_head_sha:
            raise ReservationError("main/base or expected head differs from trusted fresh refs")
        if type(refs.observed_at_ms) is not int or refs.observed_at_ms <= 0:
            raise ReservationError("missing trusted ref observation time")
        if now - refs.observed_at_ms > self.max_ref_age_ms or refs.observed_at_ms - now > self.max_future_skew_ms:
            raise ReservationError("stale or future-dated main/head observation")
        if type(r.expires_at_ms) is not int or r.expires_at_ms <= now:
            raise ReservationError("reservation must expire in the future")
        if not self.verifier.assigned_writer(r.authenticated_writer_id, r.assigned_writer_id):
            raise ReservationError("writer identity is not authenticated and assigned")

    @staticmethod
    def _receipt(row: sqlite3.Row) -> Receipt:
        return Receipt(
            reservation_id=row["reservation_id"], generation=row["generation"], writer_id=row["writer_id"],
            main_sha=row["main_sha"], expected_head_sha=row["expected_head_sha"],
            paths=tuple(json.loads(row["paths_json"])), operation=row["operation"],
            authorization_id=row["authorization_id"], checkpoint_sha256=row["checkpoint_sha256"],
            evidence_sha256=row["evidence_sha256"], issued_at_ms=row["issued_at_ms"],
            expires_at_ms=row["expires_at_ms"], publisher_precondition="CAS live head == expected_head_sha",
        )

    def acquire(self, r: Request, *, refs: TrustedRefSnapshot,
                trusted_now_ms: int | None = None) -> Receipt:
        # refs and trusted_now_ms must come from trusted adapters, never request data.
        now = int(time.time() * 1000) if trusted_now_ms is None else trusted_now_ms
        if type(now) is not int or now <= 0:
            raise ReservationError("invalid trusted clock")
        self._validate(r, now, refs)
        db = self._connect()
        try:
            db.execute("BEGIN IMMEDIATE")
            state = db.execute("SELECT * FROM scope_state WHERE scope=?", (SCOPE,)).fetchone()
            if state is None:
                raise ReservationError("scope state missing")
            if r.expected_generation != state["generation"]:
                raise ReservationError("stale generation")
            cas_state = state["state"]
            if state["state"] == "HELD":
                # Expiry by itself never grants a takeover. Only verified explicit invalidation does.
                s = r.successor
                if s is None or state["generation"] < 1:
                    raise ReservationError("held generation requires authenticated successor authority")
                self._valid_id(s.writer_id, "successor writer")
                self._valid_id(s.authorization_id, "successor authorization")
                if s.invalidates_generation != state["generation"] or s.writer_id != r.assigned_writer_id:
                    raise ReservationError("successor must name this exact generation and assigned writer")
                if now < state["expires_at_ms"]:
                    raise ReservationError("active generation cannot be invalidated before expiry")
                if not self.verifier.successor(s.proof, scope=SCOPE, old_generation=state["generation"],
                    new_writer_id=s.writer_id, invalidates_generation=s.invalidates_generation,
                    authorization_id=s.authorization_id):
                    raise ReservationError("successor authority is not authenticated")
                old_id = state["reservation_id"]
                db.execute("INSERT INTO events(scope,generation,event,reservation_id,at_ms,detail_json) VALUES(?,?,?,?,?,?)",
                    (SCOPE, state["generation"], "INVALIDATED", old_id, now,
                     json.dumps({"authorization_id": s.authorization_id, "successor_writer_id": s.writer_id}, sort_keys=True)))
                changed = db.execute("UPDATE scope_state SET state='INVALIDATED' WHERE scope=? AND generation=? AND state='HELD'",
                                     (SCOPE, state["generation"])).rowcount
                if changed != 1:
                    raise ReservationError("generation invalidation CAS failed")
                cas_state = "INVALIDATED"
                successor_auth = s.authorization_id
            elif state["state"] in ("RELEASED", "INVALIDATED"):
                s = r.successor
                if s is None or s.invalidates_generation != state["generation"] or s.writer_id != r.assigned_writer_id:
                    raise ReservationError("next generation requires exact successor authority")
                if not self.verifier.successor(s.proof, scope=SCOPE, old_generation=state["generation"],
                    new_writer_id=s.writer_id, invalidates_generation=s.invalidates_generation,
                    authorization_id=s.authorization_id):
                    raise ReservationError("successor authority is not authenticated")
                successor_auth = s.authorization_id
            else:
                if r.successor is not None:
                    raise ReservationError("successor proof is not applicable to initial generation")
                successor_auth = None
            generation = state["generation"] + 1
            reservation_id = str(uuid.uuid4())
            changed = db.execute("""UPDATE scope_state SET generation=?,reservation_id=?,writer_id=?,main_sha=?,
                expected_head_sha=?,paths_json=?,operation=?,authorization_id=?,checkpoint_sha256=?,evidence_sha256=?,
                issued_at_ms=?,expires_at_ms=?,state='HELD' WHERE scope=? AND generation=? AND state=?""",
                (generation, reservation_id, r.assigned_writer_id, r.main_sha, r.expected_head_sha,
                 json.dumps(r.paths), r.operation, r.authorization_id, r.checkpoint_sha256, r.evidence_sha256,
                 now, r.expires_at_ms, SCOPE, state["generation"], cas_state)).rowcount
            if changed != 1:
                raise ReservationError("generation acquire CAS failed")
            db.execute("""INSERT INTO reservation_history VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (reservation_id, SCOPE, generation, r.request_id, r.assigned_writer_id, r.main_sha,
                 r.expected_head_sha, json.dumps(r.paths), r.operation, r.authorization_id,
                 r.checkpoint_sha256, r.evidence_sha256, now, r.expires_at_ms, successor_auth))
            db.execute("INSERT INTO events(scope,generation,event,reservation_id,at_ms,detail_json) VALUES(?,?,?,?,?,?)",
                (SCOPE, generation, "ACQUIRED", reservation_id, now,
                 json.dumps({"request_id": r.request_id, "main_sha": r.main_sha,
                             "expected_head_sha": r.expected_head_sha}, sort_keys=True)))
            row = db.execute("SELECT * FROM scope_state WHERE scope=?", (SCOPE,)).fetchone()
            db.commit()
            return self._receipt(row)
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    def release(self, receipt: Receipt, *, authenticated_writer_id: str,
                trusted_now_ms: int | None = None) -> None:
        self._valid_id(authenticated_writer_id, "authenticated writer")
        now = int(time.time() * 1000) if trusted_now_ms is None else trusted_now_ms
        db = self._connect()
        try:
            db.execute("BEGIN IMMEDIATE")
            changed = db.execute("""UPDATE scope_state SET state='RELEASED'
                WHERE scope=? AND state='HELD' AND generation=? AND reservation_id=? AND writer_id=?""",
                (SCOPE, receipt.generation, receipt.reservation_id, authenticated_writer_id)).rowcount
            if changed != 1:
                raise ReservationError("release identity or generation mismatch")
            db.execute("INSERT INTO events(scope,generation,event,reservation_id,at_ms,detail_json) VALUES(?,?,?,?,?,?)",
                (SCOPE, receipt.generation, "RELEASED", receipt.reservation_id, now, "{}"))
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    def current(self) -> dict[str, object]:
        with closing(self._connect()) as db:
            row = db.execute("SELECT * FROM scope_state WHERE scope=?", (SCOPE,)).fetchone()
            if row is None:
                raise ReservationError("scope state missing")
            return dict(row)
