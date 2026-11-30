"""Fail-closed reference logic for the narrowly scoped Chat05B source fence.

This module is a deterministic transition model and PR validator. Its in-memory
lock demonstrates state-machine behavior only; GitHub enforcement still
requires this check to be mandatory on protected main and an authoritative
reservation transition on main.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import hashlib
import json
import re
from threading import Lock
from typing import Iterable

SCOPE_ID = "chat05b"
OWNER_LOGIN = "samuray-games"
MANIFEST_PATH = ".github/05b-source-fence.json"
ALLOWED_PATHS = frozenset({
    "gameplay-server/CHAT05B_CONTRACT.md",
    "gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql",
    "gameplay-server/src/worker.js",
    "gameplay-server/test/private_api_local_test.mjs",
    "gameplay-server/test/test_chat05a_vote_registry_sql.py",
    "tools/test_validate_orchestration_policy.py",
})
IMMUTABLE_PATHS = frozenset({
    "gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql",
})
REQUIRED_STABLE_READ_PATHS = frozenset({
    "AGENTS.md",
    "AGENTS.override.md",
    "TASKS.md",
    "PROJECT_MEMORY.md",
    "ORCHESTRATION.md",
    ".github/05b-source-fence.json",
    ".github/workflows/chat05b-source-fence.yml",
    ".github/workflows/orchestration-policy.yml",
    "tools/chat05b_source_fence.py",
    "tools/test_chat05b_source_fence.py",
    "tools/test_validate_orchestration_policy.py",
    "gameplay-server/CHAT05B_CONTRACT.md",
    "gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql",
    "gameplay-server/src/worker.js",
    "gameplay-server/test/private_api_local_test.mjs",
    "gameplay-server/test/test_chat05a_vote_registry_sql.py",
})
HEX40 = re.compile(r"^[0-9a-f]{40}$")
HEX64 = re.compile(r"^[0-9a-f]{64}$")


class FenceRejected(ValueError):
    """An unsafe, stale, or ambiguous operation was rejected."""


@dataclass(frozen=True)
class Claim:
    request_id: str
    owner: str
    target_pr: int
    generation: int
    base_sha: str
    source_sha: str
    checkpoint_sha256: str
    paths: frozenset[str]
    stable_reads: dict[str, str]
    recovery_decision_id: str | None = None
    recovery_readback_sha256: str | None = None

    def fingerprint(self) -> str:
        payload = {
            "request_id": self.request_id,
            "owner": self.owner,
            "target_pr": self.target_pr,
            "generation": self.generation,
            "base_sha": self.base_sha,
            "source_sha": self.source_sha,
            "checkpoint_sha256": self.checkpoint_sha256,
            "paths": sorted(self.paths),
            "stable_reads": dict(sorted(self.stable_reads.items())),
            "recovery_decision_id": self.recovery_decision_id,
            "recovery_readback_sha256": self.recovery_readback_sha256,
        }
        return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


@dataclass
class State:
    generation: int = 0
    status: str = "idle"
    claim: Claim | None = None
    request_fingerprints: dict[str, str] = field(default_factory=dict)
    request_claims: dict[str, Claim] = field(default_factory=dict)
    invalidated_generation: int | None = None


def _validate_stable_reads(stable_reads: dict) -> None:
    if not isinstance(stable_reads, dict) or set(stable_reads) != REQUIRED_STABLE_READ_PATHS:
        raise FenceRejected("reservation must pin every exact R333 stable-read dependency")
    if any(not isinstance(sha, str) or not HEX40.fullmatch(sha) for sha in stable_reads.values()):
        raise FenceRejected("stable-read dependencies require full Git blob SHAs")


def validate_stable_read_snapshot(expected: dict, actual: dict) -> None:
    _validate_stable_reads(expected)
    if actual != expected:
        raise FenceRejected("a stable-read dependency changed after reservation")


def _git_stable_read_snapshot(base_sha: str) -> dict[str, str]:
    import subprocess
    snapshot = {}
    for path in sorted(REQUIRED_STABLE_READ_PATHS):
        result = subprocess.run(
            ["git", "rev-parse", f"{base_sha}:{path}"],
            check=False, capture_output=True, text=True,
        )
        if result.returncode != 0:
            raise FenceRejected(f"stable-read dependency is unavailable: {path}")
        snapshot[path] = result.stdout.strip()
    return snapshot


def _validate_claim(claim: Claim) -> None:
    if not claim.request_id.strip() or not claim.owner.strip():
        raise FenceRejected("request id and owner are required")
    if claim.target_pr < 1:
        raise FenceRejected("target PR is required")
    if not HEX40.fullmatch(claim.base_sha) or not HEX40.fullmatch(claim.source_sha):
        raise FenceRejected("base and source commit SHAs must be full 40-character hashes")
    if not HEX64.fullmatch(claim.checkpoint_sha256):
        raise FenceRejected("checkpoint SHA-256 must be present")
    if not claim.paths or not claim.paths <= ALLOWED_PATHS or claim.paths & IMMUTABLE_PATHS:
        raise FenceRejected("claim paths are empty or outside the writable 05B scope")
    _validate_stable_reads(claim.stable_reads)
    if (claim.recovery_readback_sha256 is not None
            and not HEX64.fullmatch(claim.recovery_readback_sha256)):
        raise FenceRejected("recovery readback hash must be a full SHA-256")


class AtomicReservationModel:
    """Thread-safe reference model; not a GitHub-backed lock or enforcement."""

    def __init__(self, checkpoint_sha256: str):
        if not HEX64.fullmatch(checkpoint_sha256):
            raise FenceRejected("checkpoint SHA-256 must be present")
        self.state = State()
        self.checkpoint_sha256 = checkpoint_sha256
        self._lock = Lock()

    def acquire(self, claim: Claim, expected_generation: int) -> Claim:
        _validate_claim(claim)
        with self._lock:
            if not isinstance(expected_generation, int) or isinstance(expected_generation, bool):
                raise FenceRejected("expected generation is missing or invalid")
            if claim.generation != expected_generation:
                raise FenceRejected("claim generation is missing or stale")
            prior = self.state.request_fingerprints.get(claim.request_id)
            if prior is not None:
                if prior != claim.fingerprint():
                    raise FenceRejected("duplicate request id has conflicting contents")
                return self.state.request_claims[claim.request_id]
            if claim.checkpoint_sha256 != self.checkpoint_sha256:
                raise FenceRejected("claim checkpoint differs from verified checkpoint")
            if expected_generation != self.state.generation:
                raise FenceRejected("stale or missing generation")
            if self.state.status == "active":
                raise FenceRejected("a competing claim is already active")
            if self.state.status == "fence_lost":
                if not claim.recovery_decision_id:
                    raise FenceRejected("fence loss requires a fresh owner succession decision")
                if claim.recovery_readback_sha256 != self.checkpoint_sha256:
                    raise FenceRejected("fence loss requires verified checkpoint raw-byte readback")
            elif self.state.status != "idle":
                raise FenceRejected("reservation state is not recoverable")
            next_claim = Claim(
                request_id=claim.request_id,
                owner=claim.owner,
                target_pr=claim.target_pr,
                generation=self.state.generation + 1,
                base_sha=claim.base_sha,
                source_sha=claim.source_sha,
                checkpoint_sha256=claim.checkpoint_sha256,
                paths=claim.paths,
                stable_reads=claim.stable_reads,
                recovery_decision_id=claim.recovery_decision_id,
                recovery_readback_sha256=claim.recovery_readback_sha256,
            )
            self.state.generation = next_claim.generation
            self.state.status = "active"
            self.state.claim = next_claim
            self.state.request_fingerprints[claim.request_id] = claim.fingerprint()
            self.state.request_claims[claim.request_id] = next_claim
            return next_claim

    def validate_publication(
        self, *, generation: int | None, target_pr: int, base_sha: str,
        source_sha: str, changed_paths: Iterable[str],
    ) -> None:
        with self._lock:
            current = self.state.claim
            if generation is None:
                raise FenceRejected("generation is missing")
            if self.state.status != "active" or current is None:
                raise FenceRejected("there is no active reservation")
            if generation != self.state.generation or generation != current.generation:
                raise FenceRejected("stale generation")
            if target_pr != current.target_pr or base_sha != current.base_sha or source_sha != current.source_sha:
                raise FenceRejected("PR, base, or source SHA does not match the reservation")
            paths = frozenset(changed_paths)
            if not paths or not paths <= current.paths:
                raise FenceRejected("publication exceeds the reserved write scope")

    def invalidate_on_fence_loss(self, generation: int) -> None:
        with self._lock:
            if self.state.status != "active" or self.state.claim is None:
                raise FenceRejected("no active generation to invalidate")
            if generation != self.state.generation:
                raise FenceRejected("cannot invalidate a non-current generation")
            self.state.invalidated_generation = generation
            self.state.generation += 1
            self.state.status = "fence_lost"
            # Keep the old claim and checkpoint identity for preservation/audit.

    def snapshot(self) -> dict:
        with self._lock:
            claim = self.state.claim
            return {
                "scope_id": SCOPE_ID,
                "generation": self.state.generation,
                "status": self.state.status,
                "invalidated_generation": self.state.invalidated_generation,
                "claim": None if claim is None else {
                    "request_id": claim.request_id,
                    "owner": claim.owner,
                    "target_pr": claim.target_pr,
                    "generation": claim.generation,
                    "base_sha": claim.base_sha,
                    "source_sha": claim.source_sha,
                    "checkpoint_sha256": claim.checkpoint_sha256,
                    "paths": sorted(claim.paths),
                    "stable_reads": dict(sorted(claim.stable_reads.items())),
                },
                "history_request_ids": sorted(self.state.request_fingerprints),
            }


def validate_manifest_for_source_pr(
    manifest: dict, *, target_pr: int, base_sha: str, source_sha: str,
    generation: int | None, changed_paths: Iterable[str],
) -> None:
    """Validate a source PR against the reservation snapshot on its base."""
    paths = frozenset(changed_paths)
    if not paths or not paths <= ALLOWED_PATHS or paths & IMMUTABLE_PATHS:
        raise FenceRejected("PR changes paths outside the writable 05B scope or changes immutable migration 0011")
    if generation is None:
        raise FenceRejected("PR does not declare a generation")
    if manifest.get("scope_id") != SCOPE_ID or manifest.get("historical_claim") != "UNKNOWN":
        raise FenceRejected("manifest scope or historical UNKNOWN state is invalid")
    reservation = manifest.get("reservation")
    if manifest.get("status") != "active" or not isinstance(reservation, dict):
        raise FenceRejected("no authoritative active reservation exists")
    if generation != manifest.get("generation") or generation != reservation.get("generation"):
        raise FenceRejected("PR generation is missing or stale")
    if target_pr != reservation.get("target_pr"):
        raise FenceRejected("PR is not the reservation's designated publication")
    if base_sha != reservation.get("base_sha") or source_sha != reservation.get("source_sha"):
        raise FenceRejected("base or source SHA changed after reservation")
    reserved = frozenset(reservation.get("paths", []))
    if not reserved or not paths <= reserved or not reserved <= ALLOWED_PATHS or reserved & IMMUTABLE_PATHS:
        raise FenceRejected("PR paths exceed or disagree with the exact writable reservation scope")
    _validate_stable_reads(reservation.get("stable_reads"))
    if not HEX40.fullmatch(base_sha) or not HEX40.fullmatch(source_sha):
        raise FenceRejected("full base and source SHAs are required")
    if not HEX64.fullmatch(reservation.get("checkpoint_sha256", "")):
        raise FenceRejected("verified checkpoint digest is required")
    if reservation.get("owner") != OWNER_LOGIN:
        raise FenceRejected("reservation must identify the verified repository owner")



def normalize_review_pages(payload) -> list[dict]:
    if not isinstance(payload, list):
        raise FenceRejected("GitHub review data is malformed")
    if all(isinstance(item, dict) for item in payload):
        return payload
    if all(isinstance(page, list) for page in payload):
        return [review for page in payload for review in page if isinstance(review, dict)]
    raise FenceRejected("GitHub review pages are malformed")


def require_owner_approval(reviews: list[dict], *, head_sha: str, marker: str) -> None:
    """Require an owner approval tied to this exact PR head and operation marker."""
    for review in reversed(reviews):
        user = review.get("user") or {}
        if user.get("login") == OWNER_LOGIN and review.get("commit_id") == head_sha:
            if review.get("state") == "APPROVED" and marker in (review.get("body") or ""):
                return
            raise FenceRejected("latest exact-HEAD owner review does not approve the required 05B decision")
    raise FenceRejected("missing exact-HEAD owner approval for the required 05B decision")


def validate_manifest_transition(previous: dict, proposed: dict, changed_paths: Iterable[str]) -> None:
    """Validate one serialized reservation or fence-loss transition.

    GitHub main's merged commit is the serialization point. This validator is
    enforceable only when its check is required by the active ruleset.
    """
    paths = frozenset(changed_paths)
    if paths != {MANIFEST_PATH}:
        raise FenceRejected("reservation transitions must be isolated to the manifest")
    if previous.get("scope_id") != SCOPE_ID or proposed.get("scope_id") != SCOPE_ID:
        raise FenceRejected("manifest scope mismatch")
    if previous.get("historical_claim") != "UNKNOWN" or proposed.get("historical_claim") != "UNKNOWN":
        raise FenceRejected("historical claim must remain UNKNOWN")
    old_generation = previous.get("generation")
    if not isinstance(old_generation, int) or isinstance(old_generation, bool):
        raise FenceRejected("base generation is missing or invalid")
    if not isinstance(proposed.get("generation"), int) or isinstance(proposed.get("generation"), bool) or proposed.get("generation") != old_generation + 1:
        raise FenceRejected("transition must advance exactly one generation")
    old_status = previous.get("status")
    new_status = proposed.get("status")
    old_history = previous.get("history_request_ids", [])
    new_history = proposed.get("history_request_ids", [])
    if not isinstance(old_history, list) or len(set(old_history)) != len(old_history):
        raise FenceRejected("base request history is malformed")
    if not isinstance(new_history, list) or len(set(new_history)) != len(new_history):
        raise FenceRejected("request history must be unique")
    old_claim = previous.get("reservation")
    if new_status == "fence_lost":
        if old_status != "active" or not isinstance(old_claim, dict):
            raise FenceRejected("fence loss can invalidate only an active reservation")
        if proposed.get("invalidated_generation") != old_generation:
            raise FenceRejected("fence loss must name the invalidated generation")
        if proposed.get("reservation") != old_claim or new_history != old_history:
            raise FenceRejected("fence loss must preserve claim and request history")
        return
    if new_status != "active":
        raise FenceRejected("expiry or direct release cannot advance a reservation")
    if old_status == "active":
        raise FenceRejected("a competing reservation already owns this scope")
    reservation = proposed.get("reservation")
    if not isinstance(reservation, dict) or reservation.get("generation") != old_generation + 1:
        raise FenceRejected("new reservation generation is missing")
    request_id = reservation.get("request_id")
    if not isinstance(request_id, str) or not request_id.strip() or request_id in old_history:
        raise FenceRejected("duplicate or missing request id")
    if sorted(set(old_history) | {request_id}) != new_history or len(new_history) != len(old_history) + 1:
        raise FenceRejected("acquisition must append exactly one unique request")
    claim_paths = frozenset(reservation.get("paths", []))
    if not claim_paths or not claim_paths <= ALLOWED_PATHS or claim_paths & IMMUTABLE_PATHS:
        raise FenceRejected("reservation paths exceed the recorded writable 05B scope")
    _validate_stable_reads(reservation.get("stable_reads"))
    if not HEX40.fullmatch(reservation.get("base_sha", "")) or not HEX40.fullmatch(reservation.get("source_sha", "")):
        raise FenceRejected("reservation requires exact full base and source SHAs")
    if not HEX64.fullmatch(reservation.get("checkpoint_sha256", "")):
        raise FenceRejected("reservation requires a verified checkpoint digest")
    if (not isinstance(reservation.get("target_pr"), int)
            or isinstance(reservation.get("target_pr"), bool)
            or reservation.get("target_pr", 0) < 1):
        raise FenceRejected("reservation target PR is required")
    if reservation.get("owner") != OWNER_LOGIN:
        raise FenceRejected("reservation must identify the verified repository owner")
    if old_status == "fence_lost":
        if not reservation.get("recovery_decision_id"):
            raise FenceRejected("fence-loss recovery requires a fresh owner decision")
        old_checkpoint = (old_claim or {}).get("checkpoint_sha256") if isinstance(old_claim, dict) else None
        if reservation.get("checkpoint_sha256") != old_checkpoint:
            raise FenceRejected("fence-loss recovery must preserve the prior checkpoint identity")
        if reservation.get("recovery_readback_sha256") != old_checkpoint:
            raise FenceRejected("fence-loss recovery checkpoint readback does not match")
    elif old_status in ("blocked", "idle"):
        if not reservation.get("succession_decision_id"):
            raise FenceRejected("new succession requires an owner decision record")
        if reservation.get("recovery_readback_sha256") != reservation.get("checkpoint_sha256"):
            raise FenceRejected("succession requires checkpoint raw-byte readback")
    else:
        raise FenceRejected("base reservation state is not recoverable")


def main() -> int:
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest")
    parser.add_argument("--proposed-manifest")
    parser.add_argument("--event")
    parser.add_argument("--changed-paths")
    parser.add_argument("--reviews")
    args = parser.parse_args()
    if args.manifest:
        with open(args.manifest, encoding="utf-8") as f:
            manifest = json.load(f)
        if manifest.get("scope_id") != SCOPE_ID or manifest.get("historical_claim") != "UNKNOWN":
            raise SystemExit("invalid 05B manifest or historical UNKNOWN was changed")
        if not isinstance(manifest.get("generation"), int):
            raise SystemExit("05B generation is missing")
        changed = set()
        if args.changed_paths:
            with open(args.changed_paths, encoding="utf-8") as f:
                changed = {line.strip() for line in f if line.strip()}
        if MANIFEST_PATH in changed:
            if not args.proposed_manifest:
                raise SystemExit("proposed reservation manifest is unavailable")
            with open(args.proposed_manifest, encoding="utf-8") as f:
                proposed = json.load(f)
            validate_manifest_transition(manifest, proposed, changed)
            if proposed.get("status") == "active":
                if not args.event or not args.reviews:
                    raise SystemExit("owner approval evidence is unavailable")
                with open(args.event, encoding="utf-8") as f:
                    event = json.load(f)
                with open(args.reviews, encoding="utf-8") as f:
                    reviews = normalize_review_pages(json.load(f))
                pr = event.get("pull_request", {})
                new_reservation = proposed["reservation"]
                base_sha = pr.get("base", {}).get("sha", "")
                if new_reservation.get("base_sha") != base_sha:
                    raise SystemExit("reservation base SHA differs from the PR base")
                validate_stable_read_snapshot(
                    new_reservation["stable_reads"],
                    _git_stable_read_snapshot(base_sha),
                )
                request_id = new_reservation["request_id"]
                require_owner_approval(
                    reviews, head_sha=pr.get("head", {}).get("sha", ""),
                    marker=f"05B-SUCCESSION-APPROVED: {request_id}",
                )
        source_paths = changed & ALLOWED_PATHS
        if source_paths:
            if MANIFEST_PATH in changed or not args.event:
                raise SystemExit("source publication cannot acquire/change its reservation in the same PR")
            with open(args.event, encoding="utf-8") as f:
                event = json.load(f)
            pr = event.get("pull_request", {})
            body = pr.get("body") or ""
            match = re.search(r"(?m)^05B-SOURCE-GENERATION:\s*(\d+)\s*$", body)
            generation = int(match.group(1)) if match else None
            validate_manifest_for_source_pr(
                manifest, target_pr=pr.get("number", 0),
                base_sha=pr.get("base", {}).get("sha", ""),
                source_sha=pr.get("head", {}).get("sha", ""),
                generation=generation, changed_paths=source_paths,
            )
            reservation = manifest["reservation"]
            validate_stable_read_snapshot(
                reservation["stable_reads"],
                _git_stable_read_snapshot(pr.get("base", {}).get("sha", "")),
            )
            if not args.reviews:
                raise SystemExit("owner task-GO review evidence is unavailable")
            with open(args.reviews, encoding="utf-8") as f:
                reviews = normalize_review_pages(json.load(f))
            require_owner_approval(
                reviews, head_sha=pr.get("head", {}).get("sha", ""),
                marker=f"05B-TASK-GO: {SCOPE_ID} generation {generation}",
            )
        print("PASS: 05B reservation transition/source metadata is structurally valid")
        print("LIMIT: this check is advisory until required by the active main ruleset")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
