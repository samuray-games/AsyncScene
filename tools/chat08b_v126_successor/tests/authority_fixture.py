"""Trusted synthetic source fixture. Publishes the entire candidate set before arrival tests."""
from __future__ import annotations

import json
from pathlib import Path

from src.oracle import (
    Candidate, _candidate_set_digest, _valid_candidate, connect,
    serialize_candidate, source_cap,
)


def seed_authoritative_candidate_set(path: Path, npc: str, event: str,
                                    candidates: tuple[tuple[str, Candidate], ...],
                                    system: str = "gameplay") -> str:
    """Atomically freeze the complete fixture-authoritative candidate list.

    Runtime/caller arrivals cannot call this test helper. The immutable authority
    row is created before any staged candidate bytes are delivered.
    """
    entries = []
    seen = set()
    try:
        for candidate_id, candidate in candidates:
            if (type(candidate_id) is not str or not candidate_id
                    or candidate_id != candidate_id.strip() or candidate_id in seen
                    or not _valid_candidate(candidate)):
                return "MALFORMED_AUTHORITATIVE_FIXTURE"
            seen.add(candidate_id)
            entries.append({"id": candidate_id,
                            "candidate": json.loads(serialize_candidate(candidate))})
    except (TypeError, ValueError, OverflowError):
        return "MALFORMED_AUTHORITATIVE_FIXTURE"
    if not entries:
        return "MALFORMED_AUTHORITATIVE_FIXTURE"
    entries.sort(key=lambda entry: entry["id"])
    authoritative_json = json.dumps(entries, ensure_ascii=False, sort_keys=True,
                                    separators=(",", ":"))
    cap = source_cap(npc, system, event)
    set_digest = _candidate_set_digest(cap, entries)
    with connect(path) as db:
        db.execute("BEGIN IMMEDIATE")
        prior = db.execute("SELECT authoritative_set_json,set_digest "
                           "FROM synthetic_candidate_authority WHERE cap_key=?",
                           (cap,)).fetchone()
        if prior:
            db.execute("COMMIT")
            return ("ALREADY_SEEDED" if prior == (authoritative_json, set_digest)
                    else "CONFLICT_QUARANTINE")
        db.execute("INSERT INTO synthetic_candidate_authority VALUES(?,?,?,?,?,?)",
                   (cap, npc, system, event, authoritative_json, set_digest))
        db.execute("INSERT INTO synthetic_candidate_sets VALUES(?,'OPEN',NULL)", (cap,))
        db.execute("COMMIT")
    return "SEEDED"
