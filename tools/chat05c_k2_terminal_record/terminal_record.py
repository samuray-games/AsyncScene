"""Synthetic-only K2 terminal-record candidate derived from PR474 V129.

No production issuer, D1 binding, worker, economy, or live authority is included.
All verification is injected. The included tests use synthetic proof fixtures only.
"""
from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
import sqlite3
from typing import Callable, Any


class Rejected(ValueError):
    pass


def canonical(value: Any) -> str:
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def sha256_text(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class V129FinalReceipt:
    battle_id: str
    kind: str
    canonical_event_id: str
    receipt_sha256: str
    vote_id: str
    social_choice: str
    mechanical_outcome: str
    recognized_outcome: str
    sidecar_digest: str


@dataclass(frozen=True)
class K1DirectReceipt:
    battle_id: str
    canonical_event_id: str
    receipt_sha256: str
    mechanical_outcome: str


def install(db: sqlite3.Connection) -> None:
    db.executescript("""
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS battles(
      battle_id TEXT PRIMARY KEY,
      mechanical_outcome TEXT NOT NULL CHECK(mechanical_outcome IN ('A_WIN','B_WIN','DRAW')),
      final_score_json TEXT NOT NULL CHECK(json_valid(final_score_json)),
      social_outcome TEXT CHECK(social_outcome IS NULL OR social_outcome IN ('A_SUPPORT','B_SUPPORT','NONE')),
      recognized_outcome TEXT CHECK(recognized_outcome IS NULL OR recognized_outcome IN ('A_WIN','B_WIN','DRAW')),
      final_score_record_json TEXT CHECK(final_score_record_json IS NULL OR json_valid(final_score_record_json))
    );
    CREATE TABLE IF NOT EXISTS votes(
      vote_id TEXT PRIMARY KEY,
      battle_id TEXT NOT NULL REFERENCES battles(battle_id),
      status TEXT NOT NULL CHECK(status IN ('open','closed')),
      final_choice TEXT CHECK(final_choice IS NULL OR final_choice IN ('A','B')),
      sidecar_digest TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS terminal_records(
      battle_id TEXT PRIMARY KEY REFERENCES battles(battle_id),
      terminal_kind TEXT NOT NULL CHECK(terminal_kind IN ('K2_DRAW_VOTE_FINAL','K1_DIRECT_NO_VOTE')),
      canonical_event_id TEXT NOT NULL UNIQUE,
      receipt_sha256 TEXT NOT NULL UNIQUE,
      record_json TEXT NOT NULL CHECK(json_valid(record_json))
    );
    CREATE TRIGGER IF NOT EXISTS battle_terminal_fields_no_update BEFORE UPDATE OF mechanical_outcome,final_score_json,social_outcome,recognized_outcome,final_score_record_json ON battles
      WHEN EXISTS(SELECT 1 FROM terminal_records WHERE battle_id=OLD.battle_id)
      BEGIN SELECT RAISE(ABORT,'BATTLE_TERMINAL_FIELDS_IMMUTABLE'); END;
    CREATE TRIGGER IF NOT EXISTS terminal_records_no_update BEFORE UPDATE ON terminal_records
      BEGIN SELECT RAISE(ABORT,'TERMINAL_RECORD_IMMUTABLE'); END;
    CREATE TRIGGER IF NOT EXISTS terminal_records_no_delete BEFORE DELETE ON terminal_records
      BEGIN SELECT RAISE(ABORT,'TERMINAL_RECORD_IMMUTABLE'); END;
    """)


def _verified(verifier: Callable[[Any], bool], receipt: Any, label: str) -> None:
    if not callable(verifier) or verifier(receipt) is not True:
        raise Rejected("UNTRUSTED_" + label)


def _existing(db: sqlite3.Connection, battle_id: str, expected: str):
    row = db.execute("SELECT record_json FROM terminal_records WHERE battle_id=?", (battle_id,)).fetchone()
    if row is None:
        return None
    if row[0] != expected:
        raise Rejected("CONFLICTING_TERMINAL_RECORD")
    return json.loads(row[0])


def apply_k2_draw_vote_final(
    db: sqlite3.Connection,
    receipt: V129FinalReceipt,
    *,
    verify_v129: Callable[[V129FinalReceipt], bool],
    after_record_insert: Callable[[], None] | None = None,
) -> dict:
    """Atomically seal K2 fields from a confirmed DRAW and closed V129 vote.

    V129 supplies the trusted FINAL receipt and closed sidecar result. This layer
    preserves mechanical DRAW, maps majority support to recognized A_WIN/B_WIN,
    and copies finalScore from the frozen battle state.
    """
    _verified(verify_v129, receipt, "V129_FINAL")
    if not isinstance(receipt, V129FinalReceipt):
        raise Rejected("INCOMPLETE_V129_FINAL")
    if (receipt.kind != "FINAL" or not receipt.battle_id or not receipt.canonical_event_id
            or not receipt.receipt_sha256 or not receipt.vote_id or not receipt.sidecar_digest):
        raise Rejected("INCOMPLETE_V129_FINAL")
    if receipt.mechanical_outcome != "DRAW":
        raise Rejected("NON_DRAW_MAPPING_NOT_AUTHORIZED")
    if receipt.social_choice not in ("A", "B"):
        raise Rejected("CLOSED_VOTE_WINNER_REQUIRED")
    expected_recognized = "A_WIN" if receipt.social_choice == "A" else "B_WIN"
    if receipt.recognized_outcome != expected_recognized:
        raise Rejected("V129_RECOGNIZED_OUTCOME_MISMATCH")

    db.execute("BEGIN IMMEDIATE")
    try:
        battle = db.execute(
            "SELECT mechanical_outcome,final_score_json,social_outcome,recognized_outcome,final_score_record_json FROM battles WHERE battle_id=?",
            (receipt.battle_id,),
        ).fetchone()
        if battle is None:
            raise Rejected("BATTLE_NOT_FOUND")
        if battle[0] != "DRAW":
            raise Rejected("MECHANICAL_DRAW_REQUIRED")
        vote = db.execute(
            "SELECT status,final_choice,sidecar_digest FROM votes WHERE vote_id=? AND battle_id=?",
            (receipt.vote_id, receipt.battle_id),
        ).fetchone()
        if vote != ("closed", receipt.social_choice, receipt.sidecar_digest):
            raise Rejected("CLOSED_V129_SIDECAR_MISMATCH")
        social = "A_SUPPORT" if receipt.social_choice == "A" else "B_SUPPORT"
        score = json.loads(battle[1])
        record = {
            "battleId": receipt.battle_id,
            "terminalKind": "K2_DRAW_VOTE_FINAL",
            "canonicalEventId": receipt.canonical_event_id,
            "v129ReceiptSha256": receipt.receipt_sha256,
            "mechanicalOutcome": "DRAW",
            "socialOutcome": social,
            "recognizedOutcome": expected_recognized,
            "finalScore": score,
        }
        record_json = canonical(record)
        prior = _existing(db, receipt.battle_id, record_json)
        if prior is not None:
            db.execute("COMMIT")
            return prior
        if any(value is not None for value in battle[2:]):
            raise Rejected("BATTLE_ALREADY_HAS_TERMINAL_FIELDS")
        db.execute(
            "UPDATE battles SET social_outcome=?,recognized_outcome=?,final_score_record_json=? WHERE battle_id=?",
            (social, expected_recognized, canonical(score), receipt.battle_id),
        )
        db.execute(
            "INSERT INTO terminal_records VALUES(?,?,?,?,?)",
            (receipt.battle_id, "K2_DRAW_VOTE_FINAL", receipt.canonical_event_id,
             receipt.receipt_sha256, record_json),
        )
        if after_record_insert is not None:
            after_record_insert()
        db.execute("COMMIT")
        return record
    except Exception:
        if db.in_transaction:
            db.execute("ROLLBACK")
        raise


def apply_k1_direct_no_vote(
    db: sqlite3.Connection,
    receipt: K1DirectReceipt,
    *,
    verify_k1: Callable[[K1DirectReceipt], bool],
    after_record_insert: Callable[[], None] | None = None,
) -> dict:
    """Preserve the independent direct K1 final path when no vote exists."""
    _verified(verify_k1, receipt, "K1_DIRECT")
    if not isinstance(receipt, K1DirectReceipt):
        raise Rejected("INCOMPLETE_K1_RECEIPT")
    if (not receipt.battle_id or not receipt.canonical_event_id or not receipt.receipt_sha256
            or receipt.mechanical_outcome not in ("A_WIN", "B_WIN")):
        raise Rejected("INCOMPLETE_K1_RECEIPT")
    db.execute("BEGIN IMMEDIATE")
    try:
        battle = db.execute(
            "SELECT mechanical_outcome,final_score_json,social_outcome,recognized_outcome,final_score_record_json FROM battles WHERE battle_id=?",
            (receipt.battle_id,),
        ).fetchone()
        if battle is None:
            raise Rejected("BATTLE_NOT_FOUND")
        if battle[0] != receipt.mechanical_outcome:
            raise Rejected("K1_MECHANICAL_OUTCOME_MISMATCH")
        if db.execute("SELECT 1 FROM votes WHERE battle_id=?", (receipt.battle_id,)).fetchone():
            raise Rejected("K1_NO_VOTE_PATH_HAS_VOTE")
        score = json.loads(battle[1])
        record = {
            "battleId": receipt.battle_id,
            "terminalKind": "K1_DIRECT_NO_VOTE",
            "canonicalEventId": receipt.canonical_event_id,
            "k1ReceiptSha256": receipt.receipt_sha256,
            "mechanicalOutcome": receipt.mechanical_outcome,
            "socialOutcome": "NONE",
            "recognizedOutcome": receipt.mechanical_outcome,
            "finalScore": score,
        }
        record_json = canonical(record)
        prior = _existing(db, receipt.battle_id, record_json)
        if prior is not None:
            db.execute("COMMIT")
            return prior
        if any(value is not None for value in battle[2:]):
            raise Rejected("BATTLE_ALREADY_HAS_TERMINAL_FIELDS")
        db.execute(
            "UPDATE battles SET social_outcome='NONE',recognized_outcome=?,final_score_record_json=? WHERE battle_id=?",
            (receipt.mechanical_outcome, canonical(score), receipt.battle_id),
        )
        db.execute(
            "INSERT INTO terminal_records VALUES(?,?,?,?,?)",
            (receipt.battle_id, "K1_DIRECT_NO_VOTE", receipt.canonical_event_id,
             receipt.receipt_sha256, record_json),
        )
        if after_record_insert is not None:
            after_record_insert()
        db.execute("COMMIT")
        return record
    except Exception:
        if db.in_transaction:
            db.execute("ROLLBACK")
        raise
