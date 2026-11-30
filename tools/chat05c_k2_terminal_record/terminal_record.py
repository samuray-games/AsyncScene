"""Synthetic-only K2 terminal-record adapter derived from PR474 V129.

No production issuer, D1 binding, worker, economy, or live authority is included.
All verifiers are injected; tests use synthetic HMAC fixtures only.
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
    expected_version: int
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
    expected_version: int
    mechanical_outcome: str


@dataclass(frozen=True)
class ConfirmedBattleSnapshot:
    battle_id: str
    version: int
    mechanical_outcome: str
    tactical_snapshot_json: str
    snapshot_sha256: str
    confirmation_signature: str


def snapshot_material(battle_id: str, version: int, mechanical: str, tactical_json: str) -> dict:
    return {
        "battleId": battle_id,
        "version": version,
        "mechanicalOutcome": mechanical,
        "tacticalSnapshot": json.loads(tactical_json),
    }


def install(db: sqlite3.Connection) -> None:
    db.executescript("""
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS battles(
      battle_id TEXT PRIMARY KEY,
      version INTEGER NOT NULL,
      mechanical_outcome TEXT NOT NULL CHECK(mechanical_outcome IN ('A_WIN','B_WIN','DRAW')),
      tactical_snapshot_json TEXT NOT NULL CHECK(json_valid(tactical_snapshot_json)),
      snapshot_sha256 TEXT NOT NULL CHECK(length(snapshot_sha256)=64),
      confirmation_signature TEXT NOT NULL,
      social_outcome TEXT CHECK(social_outcome IS NULL OR social_outcome IN ('A_SUPPORT','B_SUPPORT','NONE')),
      recognized_outcome TEXT CHECK(recognized_outcome IS NULL OR recognized_outcome IN ('A_WIN','B_WIN','DRAW')),
      final_score_record_json TEXT CHECK(final_score_record_json IS NULL OR json_valid(final_score_record_json))
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS votes(
      vote_id TEXT PRIMARY KEY,
      battle_id TEXT NOT NULL REFERENCES battles(battle_id),
      status TEXT NOT NULL CHECK(status IN ('open','closed')),
      final_choice TEXT CHECK(final_choice IS NULL OR final_choice IN ('A','B')),
      count_a,
      count_b,
      human_count,
      npc_count,
      quorum,
      deadline_at_ms,
      closed_at_ms,
      sidecar_digest TEXT NOT NULL,
      UNIQUE(vote_id,battle_id)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS ballots(
      ballot_id TEXT PRIMARY KEY,
      vote_id TEXT NOT NULL,
      battle_id TEXT NOT NULL REFERENCES battles(battle_id),
      source TEXT NOT NULL CHECK(source IN ('human','npc')),
      choice TEXT NOT NULL CHECK(choice IN ('A','B')),
      FOREIGN KEY(vote_id,battle_id) REFERENCES votes(vote_id,battle_id)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS terminal_records(
      battle_id TEXT PRIMARY KEY REFERENCES battles(battle_id),
      terminal_kind TEXT NOT NULL CHECK(terminal_kind IN ('K2_DRAW_VOTE_FINAL','K1_DIRECT_NO_VOTE')),
      canonical_event_id TEXT NOT NULL UNIQUE,
      receipt_sha256 TEXT NOT NULL UNIQUE,
      record_json TEXT NOT NULL CHECK(json_valid(record_json))
    ) WITHOUT ROWID;
    CREATE TRIGGER IF NOT EXISTS battles_no_replace_after_terminal BEFORE INSERT ON battles
      WHEN EXISTS(SELECT 1 FROM terminal_records WHERE battle_id=NEW.battle_id)
      BEGIN SELECT RAISE(ABORT,'BATTLE_TERMINAL_FIELDS_IMMUTABLE'); END;
    CREATE TRIGGER IF NOT EXISTS votes_no_replace_after_terminal BEFORE INSERT ON votes
      WHEN EXISTS(SELECT 1 FROM terminal_records WHERE battle_id=NEW.battle_id)
        OR EXISTS(SELECT 1 FROM votes prior JOIN terminal_records t ON t.battle_id=prior.battle_id WHERE prior.vote_id=NEW.vote_id)
      BEGIN SELECT RAISE(ABORT,'VOTE_SET_IMMUTABLE_AFTER_TERMINAL'); END;
    CREATE TRIGGER IF NOT EXISTS ballots_no_replace_after_terminal BEFORE INSERT ON ballots
      WHEN EXISTS(SELECT 1 FROM terminal_records WHERE battle_id=NEW.battle_id)
        OR EXISTS(SELECT 1 FROM votes v JOIN terminal_records t ON t.battle_id=v.battle_id WHERE v.vote_id=NEW.vote_id)
        OR EXISTS(SELECT 1 FROM ballots prior LEFT JOIN votes v ON v.vote_id=prior.vote_id
                  WHERE prior.ballot_id=NEW.ballot_id
                    AND (EXISTS(SELECT 1 FROM terminal_records t WHERE t.battle_id=prior.battle_id)
                      OR EXISTS(SELECT 1 FROM terminal_records t WHERE t.battle_id=v.battle_id)))
      BEGIN SELECT RAISE(ABORT,'BALLOT_SET_IMMUTABLE_AFTER_TERMINAL'); END;
    CREATE TRIGGER IF NOT EXISTS terminal_records_no_replace BEFORE INSERT ON terminal_records
      WHEN EXISTS(SELECT 1 FROM terminal_records prior
                  WHERE prior.battle_id=NEW.battle_id
                     OR prior.canonical_event_id=NEW.canonical_event_id
                     OR prior.receipt_sha256=NEW.receipt_sha256)
      BEGIN SELECT RAISE(ABORT,'TERMINAL_RECORD_IMMUTABLE'); END;
    CREATE TRIGGER IF NOT EXISTS battle_terminal_fields_no_update BEFORE UPDATE ON battles
      WHEN EXISTS(SELECT 1 FROM terminal_records WHERE battle_id=OLD.battle_id)
        OR EXISTS(SELECT 1 FROM terminal_records WHERE battle_id=NEW.battle_id)
      BEGIN SELECT RAISE(ABORT,'BATTLE_TERMINAL_FIELDS_IMMUTABLE'); END;
    CREATE TRIGGER IF NOT EXISTS votes_no_insert_after_terminal BEFORE INSERT ON votes
      WHEN EXISTS(SELECT 1 FROM terminal_records WHERE battle_id=NEW.battle_id)
      BEGIN SELECT RAISE(ABORT,'VOTE_SET_IMMUTABLE_AFTER_TERMINAL'); END;
    CREATE TRIGGER IF NOT EXISTS votes_no_update_after_terminal BEFORE UPDATE ON votes
      WHEN EXISTS(SELECT 1 FROM terminal_records WHERE battle_id=OLD.battle_id)
        OR EXISTS(SELECT 1 FROM terminal_records WHERE battle_id=NEW.battle_id)
        OR EXISTS(SELECT 1 FROM votes prior JOIN terminal_records t ON t.battle_id=prior.battle_id
                  WHERE prior.vote_id=NEW.vote_id AND prior.vote_id<>OLD.vote_id)
      BEGIN SELECT RAISE(ABORT,'VOTE_SET_IMMUTABLE_AFTER_TERMINAL'); END;
    CREATE TRIGGER IF NOT EXISTS votes_no_delete_after_terminal BEFORE DELETE ON votes
      WHEN EXISTS(SELECT 1 FROM terminal_records WHERE battle_id=OLD.battle_id)
      BEGIN SELECT RAISE(ABORT,'VOTE_SET_IMMUTABLE_AFTER_TERMINAL'); END;
    CREATE TRIGGER IF NOT EXISTS ballots_no_insert_after_terminal BEFORE INSERT ON ballots
      WHEN EXISTS(SELECT 1 FROM terminal_records WHERE battle_id=NEW.battle_id)
        OR EXISTS(SELECT 1 FROM votes v JOIN terminal_records t ON t.battle_id=v.battle_id WHERE v.vote_id=NEW.vote_id)
      BEGIN SELECT RAISE(ABORT,'BALLOT_SET_IMMUTABLE_AFTER_TERMINAL'); END;
    CREATE TRIGGER IF NOT EXISTS ballots_no_update_after_terminal BEFORE UPDATE ON ballots
      WHEN EXISTS(SELECT 1 FROM terminal_records WHERE battle_id=OLD.battle_id)
        OR EXISTS(SELECT 1 FROM terminal_records WHERE battle_id=NEW.battle_id)
        OR EXISTS(SELECT 1 FROM votes v JOIN terminal_records t ON t.battle_id=v.battle_id WHERE v.vote_id=OLD.vote_id)
        OR EXISTS(SELECT 1 FROM votes v JOIN terminal_records t ON t.battle_id=v.battle_id WHERE v.vote_id=NEW.vote_id)
        OR EXISTS(SELECT 1 FROM ballots prior LEFT JOIN votes v ON v.vote_id=prior.vote_id
                  WHERE prior.ballot_id=NEW.ballot_id AND prior.ballot_id<>OLD.ballot_id
                    AND (EXISTS(SELECT 1 FROM terminal_records t WHERE t.battle_id=prior.battle_id)
                      OR EXISTS(SELECT 1 FROM terminal_records t WHERE t.battle_id=v.battle_id)))
      BEGIN SELECT RAISE(ABORT,'BALLOT_SET_IMMUTABLE_AFTER_TERMINAL'); END;
    CREATE TRIGGER IF NOT EXISTS ballots_no_delete_after_terminal BEFORE DELETE ON ballots
      WHEN EXISTS(SELECT 1 FROM terminal_records WHERE battle_id=OLD.battle_id)
        OR EXISTS(SELECT 1 FROM votes v JOIN terminal_records t ON t.battle_id=v.battle_id WHERE v.vote_id=OLD.vote_id)
      BEGIN SELECT RAISE(ABORT,'BALLOT_SET_IMMUTABLE_AFTER_TERMINAL'); END;
    CREATE TRIGGER IF NOT EXISTS terminal_records_no_update BEFORE UPDATE ON terminal_records
      BEGIN SELECT RAISE(ABORT,'TERMINAL_RECORD_IMMUTABLE'); END;
    CREATE TRIGGER IF NOT EXISTS terminal_records_no_delete BEFORE DELETE ON terminal_records
      BEGIN SELECT RAISE(ABORT,'TERMINAL_RECORD_IMMUTABLE'); END;
    """)


def _verified(verifier: Callable[..., bool], label: str, *evidence: Any) -> None:
    if not callable(verifier) or verifier(*evidence) is not True:
        raise Rejected("UNTRUSTED_" + label)


def _snapshot(db: sqlite3.Connection, battle_id: str) -> tuple[ConfirmedBattleSnapshot, tuple]:
    row = db.execute(
        "SELECT version,mechanical_outcome,tactical_snapshot_json,snapshot_sha256,confirmation_signature,social_outcome,recognized_outcome,final_score_record_json FROM battles WHERE battle_id=?",
        (battle_id,),
    ).fetchone()
    if row is None:
        raise Rejected("BATTLE_NOT_FOUND")
    version, mechanical, tactical_json, snapshot_sha, signature = row[:5]
    snap = ConfirmedBattleSnapshot(battle_id, version, mechanical, tactical_json, snapshot_sha, signature)
    calculated = sha256_text(canonical(snapshot_material(battle_id, version, mechanical, tactical_json)))
    if calculated != snapshot_sha:
        raise Rejected("BATTLE_SNAPSHOT_DIGEST_MISMATCH")
    return snap, row


def _sidecar_context(row: tuple) -> dict:
    names = ("vote_id", "status", "final_choice", "count_a", "count_b", "human_count",
             "npc_count", "quorum", "deadline_at_ms", "closed_at_ms")
    return dict(zip(names, row[:10]))


def _validate_closed_vote(db: sqlite3.Connection, battle_id: str, receipt: V129FinalReceipt) -> tuple[dict, dict]:
    rows = db.execute(
        "SELECT vote_id,status,final_choice,count_a,count_b,human_count,npc_count,quorum,deadline_at_ms,closed_at_ms,sidecar_digest FROM votes WHERE battle_id=?",
        (battle_id,),
    ).fetchall()
    if len(rows) != 1:
        raise Rejected("VOTE_CARDINALITY_NOT_ONE")
    row = rows[0]
    side = _sidecar_context(row)
    if side["status"] != "closed":
        raise Rejected("CLOSED_SIDECAR_REQUIRED")
    numeric = (side["count_a"], side["count_b"], side["human_count"], side["npc_count"], side["quorum"],
               side["deadline_at_ms"], side["closed_at_ms"])
    if any(type(value) is not int for value in numeric):
        raise Rejected("CLOSED_SIDECAR_INTEGER_FIELDS_REQUIRED")
    count_a, count_b = side["count_a"], side["count_b"]
    human_count, npc_count, quorum = side["human_count"], side["npc_count"], side["quorum"]
    if min(count_a, count_b, human_count, npc_count) < 0 or quorum <= 0 or quorum % 2 != 1:
        raise Rejected("CLOSED_SIDECAR_INVALID_COUNTS")
    if count_a + count_b != quorum or human_count + npc_count != quorum:
        raise Rejected("CLOSED_SIDECAR_QUORUM_MISMATCH")
    if count_a == count_b:
        raise Rejected("CLOSED_SIDECAR_WINNER_TIE")
    winner = "A" if count_a > count_b else "B"
    if side["final_choice"] != winner:
        raise Rejected("CLOSED_SIDECAR_WINNER_MISMATCH")
    ballot_rows = db.execute(
        "SELECT battle_id,source,choice FROM ballots WHERE vote_id=? ORDER BY ballot_id", (side["vote_id"],)
    ).fetchall()
    if len(ballot_rows) != quorum or any(x[0] != battle_id or x[1] not in ("human", "npc") or x[2] not in ("A", "B") for x in ballot_rows):
        raise Rejected("CLOSED_SIDECAR_BALLOT_SHAPE_MISMATCH")
    ballot_a = sum(1 for _, _, choice in ballot_rows if choice == "A")
    ballot_b = sum(1 for _, _, choice in ballot_rows if choice == "B")
    ballot_human = sum(1 for _, source, _ in ballot_rows if source == "human")
    ballot_npc = sum(1 for _, source, _ in ballot_rows if source == "npc")
    if (ballot_a, ballot_b, ballot_human, ballot_npc) != (count_a, count_b, human_count, npc_count):
        raise Rejected("CLOSED_SIDECAR_BALLOT_TALLY_MISMATCH")
    side_digest = sha256_text(canonical(side))
    stored_digest = row[10]
    if stored_digest != side_digest or receipt.sidecar_digest != side_digest:
        raise Rejected("SIDECAR_DIGEST_MISMATCH")
    if (receipt.vote_id != side["vote_id"] or receipt.social_choice != winner
            or receipt.mechanical_outcome != "DRAW"):
        raise Rejected("V129_RECEIPT_SIDECAR_BINDING_MISMATCH")
    recognized = "A_WIN" if winner == "A" else "B_WIN"
    if receipt.recognized_outcome != recognized:
        raise Rejected("V129_RECOGNIZED_OUTCOME_MISMATCH")
    aggregate = {"A": count_a, "B": count_b, "total": quorum}
    if set(aggregate) != {"A", "B", "total"} or aggregate["A"] + aggregate["B"] != aggregate["total"]:
        raise Rejected("FINAL_SCORE_AGGREGATE_INVALID")
    return side, aggregate


def _existing(db: sqlite3.Connection, battle_id: str, expected: str):
    row = db.execute("SELECT record_json FROM terminal_records WHERE battle_id=?", (battle_id,)).fetchone()
    if row is None:
        return None
    if row[0] != expected:
        raise Rejected("CONFLICTING_TERMINAL_RECORD")
    return json.loads(row[0])


def _rollback(db: sqlite3.Connection) -> None:
    if db.in_transaction:
        db.execute("ROLLBACK")


def apply_k2_draw_vote_final(
    db: sqlite3.Connection,
    receipt: V129FinalReceipt,
    *,
    verify_v129: Callable[[V129FinalReceipt], bool],
    verify_snapshot: Callable[[V129FinalReceipt, ConfirmedBattleSnapshot], bool],
    after_record_insert: Callable[[], None] | None = None,
) -> dict:
    if not isinstance(receipt, V129FinalReceipt):
        raise Rejected("INCOMPLETE_V129_FINAL")
    if (receipt.kind != "FINAL" or not receipt.battle_id or not receipt.canonical_event_id
            or not receipt.receipt_sha256 or type(receipt.expected_version) is not int
            or receipt.expected_version < 0 or not receipt.vote_id or not receipt.sidecar_digest):
        raise Rejected("INCOMPLETE_V129_FINAL")
    if receipt.mechanical_outcome != "DRAW":
        raise Rejected("NON_DRAW_MAPPING_NOT_AUTHORIZED")

    db.execute("BEGIN IMMEDIATE")
    try:
        snap, battle = _snapshot(db, receipt.battle_id)
        if snap.version != receipt.expected_version or snap.mechanical_outcome != "DRAW":
            raise Rejected("CONFIRMED_DRAW_VERSION_MISMATCH")
        _verified(verify_v129, "V129_FINAL", receipt)
        _verified(verify_snapshot, "BATTLE_SNAPSHOT", receipt, snap)
        side, score = _validate_closed_vote(db, receipt.battle_id, receipt)
        social = "A_SUPPORT" if side["final_choice"] == "A" else "B_SUPPORT"
        recognized = "A_WIN" if side["final_choice"] == "A" else "B_WIN"
        record = {
            "battleId": receipt.battle_id,
            "terminalKind": "K2_DRAW_VOTE_FINAL",
            "canonicalEventId": receipt.canonical_event_id,
            "v129ReceiptSha256": receipt.receipt_sha256,
            "expectedVersion": receipt.expected_version,
            "voteId": receipt.vote_id,
            "sidecarDigest": receipt.sidecar_digest,
            "snapshotSha256": snap.snapshot_sha256,
            "mechanicalOutcome": "DRAW",
            "socialOutcome": social,
            "recognizedOutcome": recognized,
            "finalScore": score,
        }
        record_json = canonical(record)
        prior = _existing(db, receipt.battle_id, record_json)
        if prior is not None:
            db.execute("COMMIT")
            return prior
        if any(value is not None for value in battle[5:]):
            raise Rejected("BATTLE_ALREADY_HAS_TERMINAL_FIELDS")
        db.execute(
            "UPDATE battles SET social_outcome=?,recognized_outcome=?,final_score_record_json=? WHERE battle_id=?",
            (social, recognized, canonical(score), receipt.battle_id),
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
    except BaseException:
        _rollback(db)
        raise


def apply_k1_direct_no_vote(
    db: sqlite3.Connection,
    receipt: K1DirectReceipt,
    *,
    verify_k1: Callable[[K1DirectReceipt], bool],
    verify_snapshot: Callable[[K1DirectReceipt, ConfirmedBattleSnapshot], bool],
    after_record_insert: Callable[[], None] | None = None,
) -> dict:
    if not isinstance(receipt, K1DirectReceipt):
        raise Rejected("INCOMPLETE_K1_RECEIPT")
    if (not receipt.battle_id or not receipt.canonical_event_id or not receipt.receipt_sha256
            or type(receipt.expected_version) is not int or receipt.expected_version < 0
            or receipt.mechanical_outcome not in ("A_WIN", "B_WIN")):
        raise Rejected("INCOMPLETE_K1_RECEIPT")
    db.execute("BEGIN IMMEDIATE")
    try:
        snap, battle = _snapshot(db, receipt.battle_id)
        if snap.version != receipt.expected_version or snap.mechanical_outcome != receipt.mechanical_outcome:
            raise Rejected("K1_MECHANICAL_VERSION_MISMATCH")
        _verified(verify_k1, "K1_DIRECT", receipt)
        _verified(verify_snapshot, "K1_SNAPSHOT", receipt, snap)
        if db.execute("SELECT 1 FROM votes WHERE battle_id=?", (receipt.battle_id,)).fetchone():
            raise Rejected("K1_NO_VOTE_PATH_HAS_VOTE")
        record = {
            "battleId": receipt.battle_id,
            "terminalKind": "K1_DIRECT_NO_VOTE",
            "canonicalEventId": receipt.canonical_event_id,
            "k1ReceiptSha256": receipt.receipt_sha256,
            "expectedVersion": receipt.expected_version,
            "snapshotSha256": snap.snapshot_sha256,
            "mechanicalOutcome": receipt.mechanical_outcome,
            "socialOutcome": "NONE",
            "recognizedOutcome": receipt.mechanical_outcome,
        }
        record_json = canonical(record)
        prior = _existing(db, receipt.battle_id, record_json)
        if prior is not None:
            db.execute("COMMIT")
            return prior
        if any(value is not None for value in battle[5:]):
            raise Rejected("BATTLE_ALREADY_HAS_TERMINAL_FIELDS")
        db.execute(
            "UPDATE battles SET social_outcome='NONE',recognized_outcome=?,final_score_record_json=NULL WHERE battle_id=?",
            (receipt.mechanical_outcome, receipt.battle_id),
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
    except BaseException:
        _rollback(db)
        raise
