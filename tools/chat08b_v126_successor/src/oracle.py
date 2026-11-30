"""V126-derived isolated source-cap successor. Entirely synthetic; never production authority."""
from __future__ import annotations

import dataclasses
import hashlib
import json
import math
import secrets
import sqlite3
from dataclasses import dataclass
from enum import Enum
from pathlib import Path
from typing import ClassVar, Iterable

DOMAIN = "npc-proactive-source-cap/v1"
ACTIONS = frozenset(("PUBLIC_SUPPORT", "CHALLENGE_PROPOSAL"))


def compact(values: list[str]) -> str:
    return json.dumps(values, ensure_ascii=False, separators=(",", ":"))


def source_cap(npc: str, system: str, event: str) -> str:
    # Preserved from pinned V126. Candidate order/type never enters this key.
    return compact([DOMAIN, npc, system, event])


def inner_r01(npc: str, target: str, system: str, event: str, action: str, rules: str) -> str:
    return compact([npc, target, system, event, action, rules])


def digest(value: str) -> str:
    return hashlib.sha256(value.encode("utf8")).hexdigest()


@dataclass(frozen=True)
class InjectedProof:
    """Synthetic fixture only; not a 05C issuer proof."""
    npc: str
    system: str = "gameplay"
    event: str = "battle-e1:final"
    battle: str = "battle-e1"
    kind: str = "VERIFIED_OUTCOME"
    authority_class: str = "BATTLE_TERMINAL_FINAL"
    recipient: str = "npc-A"
    grant_epoch: int = 1
    issuer: str = "synthetic-05c"
    relay: str = "direct"
    knowledge_key: str = "test-knowledge"


@dataclass(frozen=True)
class Candidate:
    target: str = "human-A"
    action: str = "PUBLIC_SUPPORT"
    rules: str = "rules-v1"
    payload: str = "synthetic approved text"
    SERIALIZATION_TAG: ClassVar[str] = "chat08b.candidate.v1"

    def fingerprint(self) -> str:
        # Kept byte-compatible with the V126 decision fingerprint.
        return digest(json.dumps(
            [self.target, self.action, self.rules, self.payload],
            ensure_ascii=False, separators=(",", ":")
        ))


class CandidateSubtype(str, Enum):
    DIRECT = "DIRECT"
    VERIFIED_VARIANT = "VERIFIED_VARIANT"


@dataclass(frozen=True)
class CandidateEvidence:
    source_ref: str
    subtype: CandidateSubtype
    SERIALIZATION_TAG: ClassVar[str] = "chat08b.candidate-evidence.v1"


@dataclass(frozen=True)
class EvidenceCandidate(Candidate):
    """Supported dataclass subtype used to exercise R274 serialization."""
    evidence: CandidateEvidence = CandidateEvidence("synthetic://fixture", CandidateSubtype.DIRECT)
    SERIALIZATION_TAG: ClassVar[str] = "chat08b.evidence-candidate.v1"


@dataclass(frozen=True)
class Result:
    status: str
    cap: str | None = None
    inner: str | None = None
    action_id: str | None = None
    receipt: str | None = None


class ClosingConnection(sqlite3.Connection):
    def __exit__(self, exc_type, exc_val, exc_tb):
        try:
            return super().__exit__(exc_type, exc_val, exc_tb)
        finally:
            self.close()


def connect(path: Path) -> sqlite3.Connection:
    db = sqlite3.connect(str(path), timeout=10, isolation_level=None, factory=ClosingConnection)
    db.execute("PRAGMA busy_timeout = 10000")
    db.execute("PRAGMA foreign_keys = ON")
    return db


SCHEMA = """
CREATE TABLE synthetic_finals(
  source_system TEXT NOT NULL, canonical_event_id TEXT NOT NULL,
  battle_id TEXT NOT NULL, issuer TEXT NOT NULL,
  authority_class TEXT NOT NULL CHECK(authority_class='BATTLE_TERMINAL_FINAL'),
  PRIMARY KEY(source_system,canonical_event_id), UNIQUE(source_system,battle_id)
);
CREATE TABLE synthetic_grants(
  npc_id TEXT PRIMARY KEY, grant_epoch INTEGER NOT NULL, active INTEGER NOT NULL,
  can_proact INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE synthetic_effects(
  npc_id TEXT NOT NULL, source_system TEXT NOT NULL, canonical_event_id TEXT NOT NULL,
  effect_kind TEXT NOT NULL CHECK(effect_kind='verified_outcome'),
  PRIMARY KEY(npc_id,source_system,canonical_event_id)
);
CREATE TABLE synthetic_policy(
  npc_id TEXT NOT NULL, target_actor_id TEXT NOT NULL, allowed INTEGER NOT NULL,
  PRIMARY KEY(npc_id,target_actor_id)
);
CREATE TABLE synthetic_knowledge(
  npc_id TEXT NOT NULL, recipient_id TEXT NOT NULL,source_system TEXT NOT NULL,
  canonical_event_id TEXT NOT NULL, kind TEXT NOT NULL,relay_receipt_id TEXT NOT NULL,
  text_digest TEXT NOT NULL,
  PRIMARY KEY(npc_id,recipient_id,source_system,canonical_event_id,kind,relay_receipt_id)
);
CREATE TABLE synthetic_candidate_authority(
  cap_key TEXT PRIMARY KEY, npc_id TEXT NOT NULL, source_system TEXT NOT NULL,
  canonical_event_id TEXT NOT NULL, authoritative_set_json TEXT NOT NULL,
  set_digest TEXT NOT NULL
);
CREATE TABLE synthetic_candidate_sets(
  cap_key TEXT PRIMARY KEY REFERENCES synthetic_candidate_authority(cap_key),
  state TEXT NOT NULL CHECK(state IN ('OPEN','SEALED')),
  set_digest TEXT
);
CREATE TABLE synthetic_candidate_members(
  cap_key TEXT NOT NULL REFERENCES synthetic_candidate_sets(cap_key),
  candidate_id TEXT NOT NULL, canonical_candidate_json TEXT NOT NULL,
  PRIMARY KEY(cap_key,candidate_id)
);
CREATE TABLE synthetic_decisions(
  cap_key TEXT PRIMARY KEY REFERENCES synthetic_candidate_sets(cap_key),
  verdict TEXT NOT NULL CHECK(verdict IN ('SELECT','NO_ACTION')),
  target_actor_id TEXT, action_kind TEXT, rules_version TEXT, payload TEXT,
  fingerprint TEXT, candidate_set_digest TEXT NOT NULL,
  CHECK((verdict='NO_ACTION' AND target_actor_id IS NULL AND action_kind IS NULL
         AND rules_version IS NULL AND payload IS NULL AND fingerprint IS NULL)
     OR (verdict='SELECT' AND target_actor_id IS NOT NULL AND action_kind IS NOT NULL
         AND rules_version IS NOT NULL AND payload IS NOT NULL AND fingerprint IS NOT NULL))
);
CREATE TABLE source_caps(
  cap_key TEXT PRIMARY KEY, npc_id TEXT NOT NULL, source_system TEXT NOT NULL,
  canonical_event_id TEXT NOT NULL, verdict TEXT NOT NULL CHECK(verdict IN ('ACTION','NO_ACTION')),
  action_id TEXT UNIQUE, inner_key TEXT UNIQUE, receipt TEXT NOT NULL UNIQUE,
  CHECK((verdict='ACTION' AND action_id IS NOT NULL AND inner_key IS NOT NULL)
     OR (verdict='NO_ACTION' AND action_id IS NULL AND inner_key IS NULL)),
  UNIQUE(npc_id,source_system,canonical_event_id)
);
CREATE TABLE r01_reservations(
  inner_key TEXT PRIMARY KEY, cap_key TEXT NOT NULL UNIQUE REFERENCES source_caps(cap_key),
  npc_id TEXT NOT NULL,target_actor_id TEXT NOT NULL,source_system TEXT NOT NULL,
  source_event_id TEXT NOT NULL,action_kind TEXT NOT NULL,rules_version TEXT NOT NULL,
  payload_fingerprint TEXT NOT NULL,action_id TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL CHECK(state='CONFIRMED'),
  UNIQUE(npc_id,target_actor_id,source_system,source_event_id,action_kind,rules_version)
);
CREATE TABLE action_outbox(
  action_id TEXT PRIMARY KEY, cap_key TEXT NOT NULL UNIQUE REFERENCES source_caps(cap_key),
  inner_key TEXT NOT NULL UNIQUE REFERENCES r01_reservations(inner_key),
  payload_fingerprint TEXT NOT NULL, status TEXT NOT NULL CHECK(status='PENDING_DELIVERY')
);
"""


def initialize(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with connect(path) as db:
        db.executescript(SCHEMA)
        for table in ("source_caps", "r01_reservations", "action_outbox",
                      "synthetic_finals", "synthetic_candidate_authority",
                      "synthetic_candidate_members", "synthetic_decisions"):
            for op in ("UPDATE", "DELETE"):
                db.execute(f"CREATE TRIGGER {table}_{op.lower()} BEFORE {op} ON {table} "
                           f"BEGIN SELECT RAISE(ABORT,'IMMUTABLE_{table}'); END")
        db.execute("CREATE TRIGGER synthetic_candidate_sets_seal_once BEFORE UPDATE ON synthetic_candidate_sets "
                   "WHEN OLD.state!='OPEN' OR NEW.state!='SEALED' OR OLD.set_digest IS NOT NULL "
                   "OR NEW.set_digest IS NULL OR OLD.cap_key!=NEW.cap_key "
                   "BEGIN SELECT RAISE(ABORT,'CANDIDATE_SET_SEAL_ONCE'); END")
        db.execute("CREATE TRIGGER synthetic_candidate_sets_delete BEFORE DELETE ON synthetic_candidate_sets "
                   "BEGIN SELECT RAISE(ABORT,'IMMUTABLE_CANDIDATE_SET'); END")


def _json_value(value):
    if value is None or type(value) in (str, int, bool):
        return value
    if type(value) is float:
        if not math.isfinite(value):
            raise TypeError("non-finite numbers are not canonical JSON")
        return value
    if type(value) is CandidateSubtype:
        return {"$enum": "chat08b.candidate-subtype.v1", "value": value.value}
    if type(value) in (Candidate, EvidenceCandidate, CandidateEvidence):
        tag = type(value).SERIALIZATION_TAG
        return {"$type": tag, "fields": {
            field.name: _json_value(getattr(value, field.name))
            for field in dataclasses.fields(value)
        }}
    if isinstance(value, (tuple, list)):
        return [_json_value(item) for item in value]
    if isinstance(value, dict) and all(type(k) is str for k in value):
        return {k: _json_value(value[k]) for k in sorted(value)}
    raise TypeError(f"unsupported candidate field type: {type(value).__name__}")


def serialize_candidate(candidate: Candidate) -> str:
    if type(candidate) not in (Candidate, EvidenceCandidate):
        raise TypeError("unsupported candidate subtype")
    if not _valid_candidate(candidate):
        raise TypeError("malformed candidate fields")
    value = _json_value(candidate)
    # Explicit parse/re-encode validates JSON shape before opening a transaction.
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


def _valid_candidate(candidate: Candidate) -> bool:
    if (type(candidate) not in (Candidate, EvidenceCandidate)
            or not all(type(x) is str and x and x == x.strip()
                       for x in (candidate.target, candidate.action, candidate.rules, candidate.payload))
            or candidate.action not in ACTIONS):
        return False
    if type(candidate) is EvidenceCandidate:
        evidence = candidate.evidence
        return (type(evidence) is CandidateEvidence
                and type(evidence.source_ref) is str
                and bool(evidence.source_ref)
                and evidence.source_ref == evidence.source_ref.strip()
                and type(evidence.subtype) is CandidateSubtype)
    return True


class SyntheticAuthority:
    """A test-only authoritative candidate-set registry, not production authority."""
    def __init__(self, path: Path):
        self.path = path

    def register_final(self, event="battle-e1:final", battle="battle-e1", system="gameplay"):
        try:
            with connect(self.path) as db:
                db.execute("INSERT INTO synthetic_finals VALUES(?,?,?,?,?)",
                           (system,event,battle,"synthetic-05c","BATTLE_TERMINAL_FINAL"))
            return "REGISTERED"
        except sqlite3.IntegrityError:
            return "CONFLICT_QUARANTINE"

    def grant(self, npc="npc-A", epoch=1, active=True, can_proact=True):
        with connect(self.path) as db:
            db.execute("INSERT INTO synthetic_grants VALUES(?,?,?,?) ON CONFLICT(npc_id) DO UPDATE SET "
                       "grant_epoch=excluded.grant_epoch,active=excluded.active,can_proact=excluded.can_proact",
                       (npc,epoch,int(active),int(can_proact)))

    def effect(self, npc="npc-A", event="battle-e1:final", system="gameplay"):
        with connect(self.path) as db:
            db.execute("INSERT OR IGNORE INTO synthetic_effects VALUES(?,?,?,'verified_outcome')",
                       (npc,system,event))

    def policy(self, npc="npc-A", target="human-A", allowed=True):
        with connect(self.path) as db:
            db.execute("INSERT INTO synthetic_policy VALUES(?,?,?) ON CONFLICT(npc_id,target_actor_id) "
                       "DO UPDATE SET allowed=excluded.allowed",(npc,target,int(allowed)))

    def register_knowledge(self, *, npc="npc-A", recipient="npc-A", system="gameplay",
                           event="battle-e1:final", kind="HEARD_CLAIM", relay="relay-1",
                           text_digest="digest-1"):
        with connect(self.path) as db:
            old=db.execute("SELECT text_digest FROM synthetic_knowledge WHERE npc_id=? AND recipient_id=? "
                           "AND source_system=? AND canonical_event_id=? AND kind=? AND relay_receipt_id=?",
                           (npc,recipient,system,event,kind,relay)).fetchone()
            if old:
                return "ALREADY" if old[0]==text_digest else "CONFLICT_QUARANTINE"
            db.execute("INSERT INTO synthetic_knowledge VALUES(?,?,?,?,?,?,?)",
                       (npc,recipient,system,event,kind,relay,text_digest))
            return "REGISTERED"

    def stage_candidate(self, npc: str, event: str, candidate_id: str,
                        candidate: Candidate, system: str="gameplay") -> str:
        cap=source_cap(npc,system,event)
        if type(candidate_id) is not str or not candidate_id or candidate_id!=candidate_id.strip():
            return "MALFORMED_CANDIDATE_ID"
        try:
            canonical=serialize_candidate(candidate)
        except (TypeError,ValueError,OverflowError):
            return "MALFORMED_CANDIDATE"
        if not _valid_candidate(candidate):
            return "MALFORMED_CANDIDATE"
        with connect(self.path) as db:
            db.execute("BEGIN IMMEDIATE")
            authority=db.execute("SELECT authoritative_set_json,set_digest FROM synthetic_candidate_authority "
                                 "WHERE cap_key=?",(cap,)).fetchone()
            seal=db.execute("SELECT state FROM synthetic_candidate_sets WHERE cap_key=?",(cap,)).fetchone()
            if not authority or not seal:
                db.execute("ROLLBACK")
                return "STOP_NO_AUTHORITATIVE_CANDIDATE_SET"
            if seal[0]!="OPEN":
                db.execute("ROLLBACK")
                return "DENY_CANDIDATE_SET_SEALED"
            expected={entry["id"]:entry["candidate"]
                      for entry in json.loads(authority[0])}
            if candidate_id not in expected:
                db.execute("ROLLBACK")
                return "DENY_CANDIDATE_NOT_DECLARED"
            if json.loads(canonical)!=expected[candidate_id]:
                db.execute("ROLLBACK")
                return "CONFLICT_CANDIDATE_AUTHORITY"
            prior=db.execute("SELECT canonical_candidate_json FROM synthetic_candidate_members "
                             "WHERE cap_key=? AND candidate_id=?",(cap,candidate_id)).fetchone()
            if prior:
                db.execute("COMMIT")
                return "ALREADY_STAGED" if prior[0]==canonical else "CONFLICT_QUARANTINE"
            db.execute("INSERT INTO synthetic_candidate_members VALUES(?,?,?)",(cap,candidate_id,canonical))
            db.execute("COMMIT")
        return "STAGED"

    def seal_candidate_set(self, npc: str, event: str, system: str="gameplay",
                           *, injected_abort: bool=False) -> tuple[str,str|None]:
        cap=source_cap(npc,system,event)
        db=connect(self.path)
        try:
            db.execute("BEGIN IMMEDIATE")
            authority=db.execute("SELECT authoritative_set_json,set_digest FROM synthetic_candidate_authority "
                                 "WHERE cap_key=?",(cap,)).fetchone()
            seal=db.execute("SELECT state,set_digest FROM synthetic_candidate_sets WHERE cap_key=?",(cap,)).fetchone()
            if not authority or not seal:
                db.execute("ROLLBACK")
                return "STOP_NO_AUTHORITATIVE_CANDIDATE_SET",None
            authoritative=json.loads(authority[0])
            members=db.execute("SELECT candidate_id,canonical_candidate_json FROM synthetic_candidate_members "
                               "WHERE cap_key=? ORDER BY candidate_id",(cap,)).fetchall()
            if seal[0]=="SEALED":
                current_digest=_staged_candidate_set_digest(cap,authoritative,members)
                db.execute("COMMIT")
                return (("ALREADY_SEALED",seal[1]) if current_digest==seal[1]
                        else ("CONFLICT_QUARANTINE",None))
            expected_ids=sorted(entry["id"] for entry in authoritative)
            if [x[0] for x in members]!=expected_ids:
                db.execute("ROLLBACK")
                return "INCOMPLETE_CANDIDATE_SET",None
            set_digest=_staged_candidate_set_digest(cap,authoritative,members)
            if set_digest!=authority[1]:
                db.execute("ROLLBACK")
                return "CONFLICT_CANDIDATE_AUTHORITY",None
            parsed=[entry["candidate"] for entry in authoritative]
            selected=parsed[0] if len(parsed)==1 else None
            # No action lottery: multiple candidates are intentionally unresolved in this synthetic model.
            if selected is None:
                decision=("NO_ACTION",None,None,None,None,None,set_digest)
            else:
                fields=selected.get("fields",{})
                target,action,rules,payload=(fields.get("target"),fields.get("action"),
                                             fields.get("rules"),fields.get("payload"))
                if (type(target),type(action),type(rules),type(payload))!=(str,str,str,str) or action not in ACTIONS:
                    db.execute("ROLLBACK")
                    return "MALFORMED_CANDIDATE",None
                fingerprint=digest(json.dumps([target,action,rules,payload],ensure_ascii=False,separators=(",",":")))
                decision=("SELECT",target,action,rules,payload,fingerprint,set_digest)
            db.execute("INSERT INTO synthetic_decisions VALUES(?,?,?,?,?,?,?,?)",(cap,*decision))
            if injected_abort:
                raise sqlite3.OperationalError("INJECTED_ABORT_BEFORE_SEAL")
            db.execute("UPDATE synthetic_candidate_sets SET state='SEALED',set_digest=? WHERE cap_key=?",
                       (set_digest,cap))
            db.execute("COMMIT")
            return "SEALED",set_digest
        except Exception:
            if db.in_transaction:
                db.execute("ROLLBACK")
            raise
        finally:
            db.close()


def _candidate_set_digest(cap: str, entries: list[dict]) -> str:
    stable=sorted((entry["id"],entry["candidate"]) for entry in entries)
    value={"capKey":cap,"members":[[candidate_id,candidate]
                                      for candidate_id,candidate in stable]}
    return digest(json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(",",":")))


def _staged_candidate_set_digest(cap: str, authoritative: list[dict], members) -> str:
    expected_digest=_candidate_set_digest(cap,authoritative)
    staged=[[candidate_id,json.loads(canonical)] for candidate_id,canonical in members]
    value={"capKey":cap,"members":staged}
    staged_digest=digest(json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(",",":")))
    # Return the expected digest only when every staged canonical member matches.
    expected=sorted((entry["id"],entry["candidate"]) for entry in authoritative)
    return expected_digest if staged==[[candidate_id,candidate] for candidate_id,candidate in expected] else staged_digest


def authorize(db: sqlite3.Connection, p: InjectedProof) -> bool:
    if p.kind!="VERIFIED_OUTCOME" or p.authority_class!="BATTLE_TERMINAL_FINAL" or p.recipient!=p.npc:
        return False
    src=db.execute("SELECT battle_id,issuer,authority_class FROM synthetic_finals "
                   "WHERE source_system=? AND canonical_event_id=?",(p.system,p.event)).fetchone()
    if src!=(p.battle,p.issuer,p.authority_class):
        return False
    grant=db.execute("SELECT grant_epoch,active,can_proact FROM synthetic_grants WHERE npc_id=?",(p.npc,)).fetchone()
    if grant!=(p.grant_epoch,1,1):
        return False
    effect=db.execute("SELECT 1 FROM synthetic_effects WHERE npc_id=? AND source_system=? "
                      "AND canonical_event_id=? AND effect_kind='verified_outcome'",
                      (p.npc,p.system,p.event)).fetchone()
    return effect is not None


def commit_action(path: Path, p: InjectedProof, *,
                  injected_abort: bool=False, external_known_caps: frozenset[str]=frozenset()) -> Result:
    """Atomic synthetic source cap + R01 + outbox. Does not exercise D1 or production."""
    db=connect(path)
    try:
        db.execute("BEGIN IMMEDIATE")
        actual={row[0] for row in db.execute("SELECT cap_key FROM source_caps")}
        if not external_known_caps.issubset(actual):
            db.execute("ROLLBACK")
            return Result("STOP_RESTORE_ROLLBACK_DETECTED")
        cap=source_cap(p.npc,p.system,p.event)
        if not authorize(db,p):
            db.execute("ROLLBACK")
            return Result("DENIED")
        row=db.execute("SELECT verdict,inner_key,action_id,receipt FROM source_caps WHERE cap_key=?",(cap,)).fetchone()
        if row:
            db.execute("COMMIT")
            return Result("ALREADY_CONFIRMED" if row[0]=="ACTION" else "ALREADY_NO_ACTION",
                          cap,row[1],row[2],row[3])
        sealed=db.execute("SELECT state,set_digest FROM synthetic_candidate_sets WHERE cap_key=?",(cap,)).fetchone()
        authority=db.execute("SELECT authoritative_set_json,set_digest FROM synthetic_candidate_authority "
                             "WHERE cap_key=?",(cap,)).fetchone()
        decision=db.execute("SELECT verdict,target_actor_id,action_kind,rules_version,payload,fingerprint,"
                            "candidate_set_digest FROM synthetic_decisions WHERE cap_key=?",(cap,)).fetchone()
        members=db.execute("SELECT candidate_id,canonical_candidate_json FROM synthetic_candidate_members "
                           "WHERE cap_key=? ORDER BY candidate_id",(cap,)).fetchall()
        if not sealed or sealed[0]!="SEALED" or not decision or not authority:
            db.execute("ROLLBACK")
            return Result("STOP_NO_SEALED_CANDIDATE_SET")
        authoritative=json.loads(authority[0])
        if (not sealed[1] or sealed[1]!=authority[1] or sealed[1]!=decision[6]
                or _staged_candidate_set_digest(cap,authoritative,members)!=sealed[1]):
            db.execute("ROLLBACK")
            return Result("CONFLICT_QUARANTINE")
        verdict,target,kind,rules,payload,fp,_=decision
        permit=db.execute("SELECT allowed FROM synthetic_policy WHERE npc_id=? AND target_actor_id=?",
                          (p.npc,target)).fetchone() if target else None
        if verdict=="NO_ACTION" or not permit or permit[0]!=1:
            receipt="no-action:"+digest(cap)
            db.execute("INSERT INTO source_caps VALUES(?,?,?,?,?,?,?,?)",
                       (cap,p.npc,p.system,p.event,"NO_ACTION",None,None,receipt))
            if injected_abort:
                raise sqlite3.OperationalError("INJECTED_ABORT_BEFORE_COMMIT")
            db.execute("COMMIT")
            return Result("NO_ACTION",cap,None,None,receipt)
        if kind not in ACTIONS or fp!=Candidate(target,kind,rules,payload).fingerprint():
            db.execute("ROLLBACK")
            return Result("CONFLICT_QUARANTINE")
        inner=inner_r01(p.npc,target,p.system,p.event,kind,rules)
        action_id="synthetic-action:"+secrets.token_hex(16)
        receipt="synthetic-receipt:"+secrets.token_hex(16)
        db.execute("INSERT INTO source_caps VALUES(?,?,?,?,?,?,?,?)",
                   (cap,p.npc,p.system,p.event,"ACTION",action_id,inner,receipt))
        db.execute("INSERT INTO r01_reservations VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                   (inner,cap,p.npc,target,p.system,p.event,kind,rules,fp,action_id,"CONFIRMED"))
        if injected_abort:
            raise sqlite3.OperationalError("INJECTED_ABORT_BEFORE_OUTBOX")
        db.execute("INSERT INTO action_outbox VALUES(?,?,?,?,'PENDING_DELIVERY')",
                   (action_id,cap,inner,fp))
        db.execute("COMMIT")
        return Result("CONFIRMED",cap,inner,action_id,receipt)
    except Exception:
        if db.in_transaction:
            db.execute("ROLLBACK")
        raise
    finally:
        db.close()


def rows(path: Path) -> tuple[int,int,int]:
    with connect(path) as db:
        return tuple(db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
                     for table in ("source_caps","r01_reservations","action_outbox"))


def readback(path: Path):
    with connect(path) as db:
        return tuple(tuple(db.execute(f"SELECT * FROM {table} ORDER BY 1").fetchall())
                     for table in ("source_caps","r01_reservations","action_outbox"))


def candidate_snapshot(path: Path, npc="npc-A", event="battle-e1:final", system="gameplay"):
    cap=source_cap(npc,system,event)
    with connect(path) as db:
        return {
            "authority": tuple(db.execute("SELECT * FROM synthetic_candidate_authority WHERE cap_key=?",
                                          (cap,)).fetchall()),
            "sets": tuple(db.execute("SELECT * FROM synthetic_candidate_sets WHERE cap_key=?",(cap,)).fetchall()),
            "members": tuple(db.execute("SELECT * FROM synthetic_candidate_members WHERE cap_key=? "
                                        "ORDER BY candidate_id",(cap,)).fetchall()),
            "decisions": tuple(db.execute("SELECT * FROM synthetic_decisions WHERE cap_key=?",(cap,)).fetchall()),
            "caps": tuple(db.execute("SELECT * FROM source_caps WHERE cap_key=?",(cap,)).fetchall()),
            "reservations": tuple(db.execute("SELECT * FROM r01_reservations WHERE cap_key=?",(cap,)).fetchall()),
            "outbox": tuple(db.execute("SELECT * FROM action_outbox WHERE cap_key=?",(cap,)).fetchall()),
        }
