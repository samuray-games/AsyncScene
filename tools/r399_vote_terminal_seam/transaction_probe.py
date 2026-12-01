"""Offline probes of the actual 05C transaction with explicit test-only inputs."""
from __future__ import annotations

import hashlib
import hmac
import json
import sqlite3
import sys
from dataclasses import replace
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "chat05c_k2_terminal_record"))

from terminal_record import (
    Rejected,
    V129FinalReceipt,
    apply_k2_draw_vote_final,
    canonical,
    install,
    sha256_text,
    snapshot_material,
)

TEST_KEY = b"R399 synthetic fixture key; never issuer authority"
TEST_BATTLE = "synthetic-terminal-battle"
TEST_VOTE = "synthetic-terminal-vote"
TEST_VERSION = 7
TEST_RECEIPT_SHA = "a" * 64


def _signature(material: dict) -> str:
    return hmac.new(TEST_KEY, canonical(material).encode(), hashlib.sha256).hexdigest()


def _state(db: sqlite3.Connection) -> tuple:
    return tuple(
        db.execute(f"SELECT * FROM {table} ORDER BY 1").fetchall()
        for table in ("battles", "votes", "ballots", "terminal_records")
    )


def _fixture():
    db = sqlite3.connect(":memory:", isolation_level=None)
    install(db)
    tactical = {"synthetic": "snapshot-context-only"}
    tactical_json = canonical(tactical)
    material = snapshot_material(TEST_BATTLE, TEST_VERSION, "DRAW", tactical_json)
    snapshot_sha = sha256_text(canonical(material))
    signature = _signature(material)
    db.execute(
        "INSERT INTO battles VALUES(?,?,?,?,?,?,?,?,?)",
        (TEST_BATTLE, TEST_VERSION, "DRAW", tactical_json, snapshot_sha, signature, None, None, None),
    )
    sidecar = {
        "vote_id": TEST_VOTE,
        "status": "closed",
        "final_choice": "A",
        "count_a": 2,
        "count_b": 1,
        "human_count": 3,
        "npc_count": 0,
        "quorum": 3,
        "deadline_at_ms": 1_000,
        "closed_at_ms": 1_001,
    }
    sidecar_digest = sha256_text(canonical(sidecar))
    db.execute(
        "INSERT INTO votes VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        (
            TEST_VOTE, TEST_BATTLE, sidecar["status"], sidecar["final_choice"],
            sidecar["count_a"], sidecar["count_b"], sidecar["human_count"],
            sidecar["npc_count"], sidecar["quorum"], sidecar["deadline_at_ms"],
            sidecar["closed_at_ms"], sidecar_digest,
        ),
    )
    for index, choice in enumerate(("A", "A", "B"), 1):
        db.execute(
            "INSERT INTO ballots VALUES(?,?,?,?,?)",
            (f"synthetic-ballot-{index}", TEST_VOTE, TEST_BATTLE, "human", choice),
        )
    receipt = V129FinalReceipt(
        TEST_BATTLE, "FINAL", "synthetic-event", TEST_RECEIPT_SHA, TEST_VERSION,
        TEST_VOTE, "A", "DRAW", "A_WIN", sidecar_digest,
    )

    def verify_v129(value):
        # Test callback only. No issuer or trusted signature verification exists.
        return isinstance(value, V129FinalReceipt) and value.receipt_sha256 == TEST_RECEIPT_SHA

    def verify_snapshot(value, snapshot):
        snap_material = snapshot_material(
            snapshot.battle_id, snapshot.version, snapshot.mechanical_outcome,
            snapshot.tactical_snapshot_json,
        )
        return (
            value.battle_id == snapshot.battle_id
            and value.expected_version == snapshot.version
            and snapshot.snapshot_sha256 == sha256_text(canonical(snap_material))
            and hmac.compare_digest(snapshot.confirmation_signature, _signature(snap_material))
        )

    def run(value=receipt, after_record_insert=None):
        return apply_k2_draw_vote_final(
            db, value, verify_v129=verify_v129, verify_snapshot=verify_snapshot,
            after_record_insert=after_record_insert,
        )

    return db, sidecar, receipt, run


def _synthetic_result(**fields):
    return {"classification": "SYNTHETIC_ONLY", **fields}


def run_case(name: str) -> dict:
    db, sidecar, receipt, run = _fixture()
    try:
        if name == "compose_replay":
            first = run()
            before_replay = _state(db)
            replay = run()
            assert first == replay
            assert before_replay == _state(db)
            assert first["mechanicalOutcome"] == "DRAW"
            assert first["recognizedOutcome"] == "A_WIN"
            assert first["finalScore"] == {"A": 2, "B": 1, "total": 3}
            return _synthetic_result(case=name, outcome=first, exactReplay=True)

        if name == "mismatched_aggregate":
            db.execute("UPDATE ballots SET choice='B' WHERE ballot_id='synthetic-ballot-1'")
            before = _state(db)
            try:
                run()
                raise AssertionError("aggregate mismatch unexpectedly accepted")
            except Rejected as error:
                assert str(error) == "CLOSED_SIDECAR_BALLOT_TALLY_MISMATCH"
                assert _state(db) == before
                return _synthetic_result(case=name, rejected=str(error), stateUnchanged=True)

        if name == "wrong_battle_version":
            before = _state(db)
            wrong_battle = replace(receipt, battle_id="synthetic-other-battle")
            try:
                run(wrong_battle)
                raise AssertionError("wrong battle unexpectedly accepted")
            except Rejected as error:
                assert str(error) == "BATTLE_NOT_FOUND"
                assert _state(db) == before
            wrong_version = replace(receipt, expected_version=TEST_VERSION + 1)
            try:
                run(wrong_version)
                raise AssertionError("wrong version unexpectedly accepted")
            except Rejected as error:
                assert str(error) == "CONFIRMED_DRAW_VERSION_MISMATCH"
                assert _state(db) == before
            return _synthetic_result(
                case=name, wrongBattle="BATTLE_NOT_FOUND",
                wrongVersion="CONFIRMED_DRAW_VERSION_MISMATCH", stateUnchanged=True,
            )

        if name == "conflicting_receipt":
            run()
            before = _state(db)
            conflict = replace(
                receipt, canonical_event_id="synthetic-conflicting-event",
                receipt_sha256="b" * 64,
            )
            try:
                run(conflict)
                raise AssertionError("conflicting receipt unexpectedly accepted")
            except Rejected as error:
                assert str(error) == "CONFLICTING_TERMINAL_RECORD"
                assert _state(db) == before
                return _synthetic_result(case=name, rejected=str(error), stateUnchanged=True)

        if name == "rollback":
            before = _state(db)
            def abort():
                raise RuntimeError("synthetic rollback probe")
            try:
                run(after_record_insert=abort)
                raise AssertionError("injected failure unexpectedly committed")
            except RuntimeError as error:
                assert str(error) == "synthetic rollback probe"
                assert not db.in_transaction
                assert _state(db) == before
                return _synthetic_result(case=name, rolledBack=True, stateUnchanged=True)

        raise ValueError(f"unknown scenario: {name}")
    finally:
        db.close()


if __name__ == "__main__":
    try:
        print(json.dumps(run_case(sys.argv[1]), sort_keys=True))
    except Exception as error:
        print(json.dumps({"classification": "SYNTHETIC_ONLY_FAIL", "error": type(error).__name__, "detail": str(error)}))
        raise
