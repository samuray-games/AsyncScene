from __future__ import annotations
from pathlib import Path
import importlib.util, json, sqlite3, sys
from typing import Any

class SnapshotRejected(ValueError):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code

def _terminal_module():
    p = Path(__file__).resolve().parents[1] / "chat05c_k2_terminal_record" / "terminal_record.py"
    if not p.is_file(): raise RuntimeError("PINNED_TERMINAL_RECORD_DEPENDENCY_MISSING")
    spec = importlib.util.spec_from_file_location("_r400_terminal_record", p)
    if spec is None or spec.loader is None: raise RuntimeError("PINNED_TERMINAL_RECORD_DEPENDENCY_UNLOADABLE")
    m = importlib.util.module_from_spec(spec); sys.modules[spec.name] = m; spec.loader.exec_module(m); return m

_TERMINAL = _terminal_module()
FIELDS = ("vote_id","status","final_choice","count_a","count_b","human_count","npc_count","quorum","deadline_at_ms","closed_at_ms")
BLOCKERS = ("NO_VERIFIED_V129_FINAL_RECEIPT_OR_ISSUER_PROOF","NO_PERSISTED_05B_SIDECAR_DIGEST","NO_CONFIRMED_BATTLE_SNAPSHOT_BINDING","NO_AUTHENTICATED_TERMINAL_WRITE_AUTHORITY")

def _one(db, sql, params, code):
    rows = db.execute(sql, params).fetchall()
    if len(rows) != 1: raise SnapshotRejected(code)
    return rows[0]

def _ints(values, code):
    if any(type(v) is not int for v in values): raise SnapshotRejected(code)

def _validate_sidecar(side):
    values=(side["count_a"],side["count_b"],side["human_count"],side["npc_count"],side["quorum"],side["deadline_at_ms"],side["closed_at_ms"])
    _ints(values,"CLOSED_SIDECAR_INTEGER_FIELDS_REQUIRED")
    a,b,h,n,q,deadline,closed=values
    if min(a,b,h,n)<0 or not (3<=q<=101 and q%2): raise SnapshotRejected("CLOSED_SIDECAR_INVALID_COUNTS")
    if a+b!=q or h+n!=q: raise SnapshotRejected("CLOSED_SIDECAR_QUORUM_MISMATCH")
    if side["final_choice"] not in ("A","B") or a==b: raise SnapshotRejected("CLOSED_SIDECAR_WINNER_TIE_OR_INVALID")
    if closed<deadline: raise SnapshotRejected("CLOSED_SIDECAR_CLOSED_BEFORE_DEADLINE")
    winner="A" if a>b else "B"
    if side["final_choice"]!=winner: raise SnapshotRejected("CLOSED_SIDECAR_WINNER_MISMATCH")
    return winner

def _validate_parent_trigger_context(db, battle_id, trigger):
    if trigger not in ("DRAW","BOTH"):
        raise SnapshotRejected("PARENT_VOTE_TRIGGER_UNSUPPORTED")
    row=_one(db,"SELECT state_json FROM gameplay_battles WHERE battle_id=?",(battle_id,),"PARENT_BATTLE_STATE_MISSING_OR_CONFLICTING")
    try:
        state=json.loads(row[0])
    except (TypeError,ValueError):
        raise SnapshotRejected("PARENT_VOTE_TRIGGER_STATE_INVALID")
    if not isinstance(state,dict): raise SnapshotRejected("PARENT_VOTE_TRIGGER_STATE_INVALID")
    if state.get("phase")!="revealed" or state.get("socialVoteTrigger")!=trigger:
        raise SnapshotRejected("PARENT_VOTE_TRIGGER_STATE_MISMATCH")
    if state.get("mechanicalOutcome")!="DRAW":
        raise SnapshotRejected("PARENT_VOTE_TRIGGER_MECHANICAL_OUTCOME_INVALID")
    participants=_one(db,"SELECT COUNT(*) FROM gameplay_battle_persons WHERE battle_id=?",(battle_id,),"PARENT_BATTLE_PARTICIPANT_BINDING_INVALID")[0]
    if type(participants) is not int or participants!=2:
        raise SnapshotRejected("PARENT_BATTLE_PARTICIPANT_BINDING_INVALID")
    catalogs=db.execute("SELECT sealed FROM gameplay_battle_text_catalogs WHERE battle_id=?",(battle_id,)).fetchall()
    commits=db.execute("SELECT side,attack_words_edited,defense_words_edited FROM gameplay_battle_text_commits WHERE battle_id=? ORDER BY side",(battle_id,)).fetchall()
    if len(catalogs)>1: raise SnapshotRejected("PARENT_VOTE_TEXT_COMMIT_CONTEXT_INVALID")
    if any(type(row[1]) is not int or row[1] not in (0,1) or type(row[2]) is not int or row[2] not in (0,1) for row in commits):
        raise SnapshotRejected("PARENT_VOTE_TEXT_COMMIT_FLAGS_INVALID")
    sides={row[0] for row in commits}
    edited=any(row[1]==1 or row[2]==1 for row in commits)
    sealed=len(catalogs)==1 and type(catalogs[0][0]) is int and catalogs[0][0]==1
    if trigger=="BOTH":
        if not sealed or len(commits)!=2 or sides!={"A","B"} or not edited:
            raise SnapshotRejected("PARENT_VOTE_BOTH_EDITED_COMMITS_REQUIRED")
        return
    if not catalogs and not commits:
        return
    if sealed and len(commits)==2 and sides=={"A","B"} and not edited:
        return
    raise SnapshotRejected("PARENT_VOTE_DRAW_TEXT_COMMIT_CONTEXT_INVALID")

def internal_closed_vote_snapshot(db: sqlite3.Connection, *, battle_id: str, vote_id: str) -> dict[str, Any]:
    """Read actual 05A/05B rows; no writes, reopening, or terminal authority implied."""
    if not isinstance(db,sqlite3.Connection): raise TypeError("SQLITE_CONNECTION_REQUIRED")
    if not isinstance(battle_id,str) or not battle_id or not isinstance(vote_id,str) or not vote_id:
        raise SnapshotRejected("BATTLE_AND_PARENT_VOTE_IDENTITIES_REQUIRED")
    owns=not db.in_transaction
    if owns: db.execute("BEGIN")
    try:
        p=_one(db,"SELECT vote_id,battle_id,trigger_reason,status,created_at_ms FROM gameplay_social_votes WHERE vote_id=?",(vote_id,),"PARENT_VOTE_NOT_FOUND_OR_CONFLICTING")
        pv,pb,trigger,legacy,created=p
        if pv!=vote_id or pb!=battle_id: raise SnapshotRejected("PARENT_VOTE_BATTLE_BINDING_MISMATCH")
        _validate_parent_trigger_context(db,battle_id,trigger)
        if legacy not in ("open","closed") or type(created) is not int: raise SnapshotRejected("PARENT_VOTE_LEGACY_FIELDS_INVALID")
        parent_rows=db.execute("SELECT vote_id FROM gameplay_social_votes WHERE battle_id=? ORDER BY vote_id",(battle_id,)).fetchall()
        if len(parent_rows)!=1 or parent_rows[0][0]!=vote_id: raise SnapshotRejected("PARENT_VOTE_BATTLE_CARDINALITY_CONFLICT")
        raw=_one(db,"SELECT vote_id,status,final_choice,count_a,count_b,human_count,npc_count,quorum,deadline_at_ms,closed_at_ms,opened_at_ms,duration_ms FROM gameplay_social_vote_deadlines WHERE vote_id=?",(vote_id,),"CLOSED_SIDECAR_MISSING_OR_CONFLICTING")
        side=dict(zip(FIELDS,raw[:10]))
        if side["status"]!="closed": raise SnapshotRejected("CLOSED_SIDECAR_REQUIRED")
        _ints((raw[10],raw[11]),"CLOSED_SIDECAR_OPENING_FIELDS_REQUIRED")
        if raw[10]!=created or raw[11]<=0: raise SnapshotRejected("CLOSED_SIDECAR_PARENT_OPENING_MISMATCH")
        if side["deadline_at_ms"]!=raw[10]+raw[11]: raise SnapshotRejected("CLOSED_SIDECAR_DEADLINE_MISMATCH")
        winner=_validate_sidecar(side)
        if _TERMINAL._sidecar_context(tuple(side[k] for k in FIELDS))!=side: raise SnapshotRejected("TERMINAL_SIDECAR_SHAPE_INCOMPATIBLE")
        participants={r[0] for r in db.execute("SELECT person_id FROM gameplay_battle_persons WHERE battle_id=?",(battle_id,)).fetchall()}
        if len(participants)!=2: raise SnapshotRejected("PARENT_BATTLE_PARTICIPANT_BINDING_INVALID")
        human_rows=db.execute("SELECT person_id,choice,cast_at_ms FROM gameplay_social_ballots WHERE vote_id=? ORDER BY person_id",(vote_id,)).fetchall()
        npc_rows=db.execute("SELECT fixture_slot,fixture_version,choice,cast_at_ms FROM gameplay_social_npc_ballots WHERE vote_id=? ORDER BY fixture_slot",(vote_id,)).fetchall()
        ballots=[]
        for person,choice,cast in human_rows:
            if not isinstance(person,str) or person in participants or choice not in ("A","B") or type(cast) is not int or cast>=side["deadline_at_ms"]:
                raise SnapshotRejected("HUMAN_BALLOT_SPECTATOR_IDENTITY_OR_TIME_INVALID")
            ballots.append({"source":"human","parentVoteId":vote_id,"identity":{"personId":person},"choice":choice})
        for slot,version,choice,cast in npc_rows:
            if type(slot) is not int or not 1<=slot<=101 or version!="chat05b-deterministic-fixture-v1" or choice not in ("A","B") or type(cast) is not int or cast<side["deadline_at_ms"] or cast>side["closed_at_ms"]:
                raise SnapshotRejected("NPC_BALLOT_IDENTITY_OR_TIME_INVALID")
            ballots.append({"source":"npc","parentVoteId":vote_id,"identity":{"fixtureSlot":slot,"fixtureVersion":version},"choice":choice})
        if len(human_rows)!=side["human_count"] or len(npc_rows)!=side["npc_count"]: raise SnapshotRejected("CLOSED_SIDECAR_BALLOT_SOURCE_COUNT_MISMATCH")
        if len(ballots)!=side["quorum"]: raise SnapshotRejected("CLOSED_SIDECAR_BALLOT_QUORUM_MISMATCH")
        a=sum(x["choice"]=="A" for x in ballots); b=sum(x["choice"]=="B" for x in ballots)
        h=sum(x["source"]=="human" for x in ballots); n=sum(x["source"]=="npc" for x in ballots)
        if (a,b,h,n)!=(side["count_a"],side["count_b"],side["human_count"],side["npc_count"]): raise SnapshotRejected("CLOSED_SIDECAR_BALLOT_TALLY_MISMATCH")
        if ("A" if a>b else "B")!=winner: raise SnapshotRejected("CLOSED_SIDECAR_BALLOT_WINNER_MISMATCH")
        digest=_TERMINAL.sha256_text(_TERMINAL.canonical(side))
        return {"verdict":"INTERNAL_CLOSED_VOTE_SNAPSHOT","terminalAuthority":"NOT_ESTABLISHED","authorityBlockers":list(BLOCKERS),
            "parentVote":{"voteId":pv,"battleId":pb,"triggerReason":trigger,"immutableLegacyStatus":legacy,"createdAtMs":created},
            "sidecar":side,"canonicalSidecarSha256":digest,"sidecarDigestStatus":"COMPUTED_ONLY_NOT_PERSISTED_BY_0011",
            "ballotRecount":{"human":h,"npc":n,"A":a,"B":b,"quorum":side["quorum"],"majorityChoice":winner},
            "ballots":ballots,"consumerCompatibility":{"terminalRecordSidecarShape":"COMPATIBLE","terminalRecordClosedVoteValidation":"BLOCKED_NO_VERIFIED_V129_FINAL_RECEIPT_OR_PERSISTED_DIGEST"}}
    finally:
        if owns and db.in_transaction: db.execute("ROLLBACK")

def terminal_authority_blockers(): return BLOCKERS
