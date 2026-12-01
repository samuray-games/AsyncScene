"""Build one explicitly synthetic but real K2 terminal record for the seam tests."""
from __future__ import annotations
import hashlib, hmac, json, sqlite3, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools" / "chat05c_k2_terminal_record"))
from terminal_record import (V129FinalReceipt, apply_k2_draw_vote_final, canonical,
                             install, sha256_text, snapshot_material)

KEY = b"R399 synthetic-only fixture key; never production authority"

def signature(material: dict) -> str:
    return hmac.new(KEY, canonical(material).encode("utf-8"), hashlib.sha256).hexdigest()

def main() -> None:
    db = sqlite3.connect(":memory:", isolation_level=None)
    install(db)
    battle_id, version, mechanical = "B1", 3, "DRAW"
    tactical_json = canonical({"fixture": "synthetic", "secret": "not-score"})
    material = snapshot_material(battle_id, version, mechanical, tactical_json)
    snapshot_hash = sha256_text(canonical(material))
    db.execute("INSERT INTO battles VALUES(?,?,?,?,?,?,?,?,?)",
        (battle_id, version, mechanical, tactical_json, snapshot_hash,
         signature(material), None, None, None))
    side = {"vote_id":"VOTE-1","status":"closed","final_choice":"A",
        "count_a":4,"count_b":3,"human_count":7,"npc_count":0,"quorum":7,
        "deadline_at_ms":1000,"closed_at_ms":1001}
    side_hash = sha256_text(canonical(side))
    db.execute("INSERT INTO votes VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", (
        side["vote_id"], battle_id, side["status"], side["final_choice"],
        side["count_a"], side["count_b"], side["human_count"], side["npc_count"],
        side["quorum"], side["deadline_at_ms"], side["closed_at_ms"], side_hash))
    for index in range(1, 8):
        choice = "A" if index <= 4 else "B"
        db.execute("INSERT INTO ballots VALUES(?,?,?,?,?)",
                   (f"BALLOT-{index}", side["vote_id"], battle_id, "human", choice))
    receipt = V129FinalReceipt(battle_id, "FINAL", "EVENT-1",
        hashlib.sha256(b"synthetic V129 receipt").hexdigest(), version,
        side["vote_id"], "A", "DRAW", "A_WIN", side_hash)

    def verify_snapshot(candidate, snapshot):
        expected = signature(snapshot_material(snapshot.battle_id, snapshot.version,
            snapshot.mechanical_outcome, snapshot.tactical_snapshot_json))
        return (candidate.expected_version == snapshot.version and
                hmac.compare_digest(snapshot.confirmation_signature, expected))

    record = apply_k2_draw_vote_final(db, receipt,
        verify_v129=lambda candidate: isinstance(candidate, V129FinalReceipt),
        verify_snapshot=verify_snapshot)
    print(json.dumps(record, sort_keys=True, separators=(",", ":")))
    db.close()

if __name__ == "__main__":
    main()

