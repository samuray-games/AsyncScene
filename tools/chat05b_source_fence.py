"""Fail-closed 05B source publication validator.

GitHub serializes reservation changes as commits to protected main. This check
validates those commits and later source PRs. A required, fresh check on protected
main is necessary for enforcement; this program alone is not a lock.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import time
from datetime import datetime
from pathlib import Path

SCOPE_ID = "chat05b"
OWNER_LOGIN = "samuray-games"
OWNER_GITHUB_ID = 254195349
OWNER_CONTROLLED_LOGINS = frozenset({OWNER_LOGIN.casefold(), "raykhalit-sys"})
MANIFEST_PATH = ".github/05b-source-fence.json"
WRITE_PATHS = frozenset({
    "gameplay-server/CHAT05B_CONTRACT.md",
    "gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql",
    "gameplay-server/src/worker.js",
    "gameplay-server/test/private_api_local_test.mjs",
    "gameplay-server/test/test_chat05a_vote_registry_sql.py",
})
IMMUTABLE_PATHS = frozenset({
    "gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql",
})
IMMUTABLE_BLOB_SHA = {
    "gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql":
        "2079bebb53132bdcacc7c0dee308147db8563c83",
}
REQUIRED_STABLE_READS = frozenset({
    "AGENTS.md", "AGENTS.override.md", "TASKS.md", "PROJECT_MEMORY.md",
    "ORCHESTRATION.md", ".github/workflows/orchestration-policy.yml",
    "tools/test_validate_orchestration_policy.py", "gameplay-server/src/worker.js",
    "gameplay-server/test/private_api_local_test.mjs",
    "gameplay-server/test/test_chat05a_vote_registry_sql.py",
})
FENCE_CONTROL_PATHS = frozenset({
    MANIFEST_PATH, ".github/workflows/chat05b-source-fence.yml",
    "tools/chat05b_source_fence.py", "tools/test_chat05b_source_fence.py",
})
# R646 permits one positively bounded front-end-only progression, not a general
# exemption for paths outside the protected sets. Both exact mirror files must
# change together and remain byte-identical and locally scoped CSS.
UNRELATED_FRONTEND_CSS_MIRROR = frozenset({
    "AsyncScene/Web/social/social-battles.css",
    "docs/social/social-battles.css",
})
# A future repair may change only the validator and its regression tests. The
# workflow and manifest remain outside this route because they define the trust
# boundary and reservation state themselves.
CONTROL_UPGRADE_PATHS = frozenset({
    "tools/chat05b_source_fence.py", "tools/test_chat05b_source_fence.py",
})
CONTROL_UPGRADE_REVIEW_MARKER = "05B-CONTROL-UPGRADE: R372 F1"
# General repository policy and policy-test edits do not change this fence.
# Keeping them out prevents an unrelated policy fix from being self-locked.
CONTROL_PATHS = FENCE_CONTROL_PATHS
HEX40 = re.compile(r"^[0-9a-f]{40}$")
HEX64 = re.compile(r"^[0-9a-f]{64}$")
GITHUB_LOGIN = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$")


class FenceRejected(ValueError):
    pass


def _normalized_github_identity(user: dict | None) -> dict:
    if not isinstance(user, dict):
        raise FenceRejected("reserved target has no valid GitHub author identity")
    github_id = user.get("id")
    login = user.get("login")
    if (not isinstance(github_id, int) or isinstance(github_id, bool) or github_id <= 0
            or not isinstance(login, str) or not GITHUB_LOGIN.fullmatch(login)):
        raise FenceRejected("reserved target has no valid GitHub author identity")
    return {"github_id": github_id, "login": login.casefold()}


def validate_successor_identity(reservation: dict) -> dict:
    binding = reservation.get("successor_identity")
    if not isinstance(binding, dict) or set(binding) != {"github_id", "login"}:
        raise FenceRejected("active reservation requires an explicit valid successor identity binding")
    normalized = _normalized_github_identity({"id": binding.get("github_id"), "login": binding.get("login")})
    if normalized != binding:
        raise FenceRejected("active reservation successor identity binding must be normalized")
    return binding


def require_successor_author(reservation: dict, github_user: dict | None) -> None:
    binding = validate_successor_identity(reservation)
    if _normalized_github_identity(github_user) != binding:
        raise FenceRejected("reserved target GitHub author does not match successor identity binding")


def git(repo: str | Path, *args: str, check: bool = True) -> str:
    result = subprocess.run(["git", "-C", str(repo), *args], text=True,
                            capture_output=True)
    if check and result.returncode:
        raise FenceRejected(result.stderr.strip() or "git operation failed")
    return result.stdout.strip()


def is_ancestor(repo: str | Path, older: str, newer: str) -> bool:
    return subprocess.run(["git", "-C", str(repo), "merge-base", "--is-ancestor",
                           older, newer], capture_output=True).returncode == 0


def blob_at(repo: str | Path, commit: str, path: str) -> str | None:
    exists = subprocess.run(["git", "-C", str(repo), "cat-file", "-e", f"{commit}^{{commit}}"],
                            text=True, capture_output=True)
    if exists.returncode:
        raise FenceRejected(f"authoritative commit is unavailable: {commit}")
    result = subprocess.run(["git", "-C", str(repo), "rev-parse",
                             f"{commit}:{path}"], text=True, capture_output=True)
    if result.returncode:
        return None
    return result.stdout.strip()


def path_state(repo: str | Path, commit: str, paths=WRITE_PATHS) -> dict[str, str | None]:
    return {p: blob_at(repo, commit, p) for p in sorted(paths)}


def stable_snapshot(repo: str | Path, commit: str) -> dict[str, str | None]:
    # The manifest is mutable state and deliberately is not a stable dependency.
    return {p: blob_at(repo, commit, p) for p in sorted(REQUIRED_STABLE_READS)}


def changed_paths(repo: str | Path, base: str, head: str) -> frozenset[str]:
    names = git(repo, "diff", "--name-only", "--no-renames", base, head)
    return frozenset(line for line in names.splitlines() if line)


def _tokenize_css_selector_list(selector_list: str) -> list[str] | None:
    """Split top-level selector commas while preserving quoted attribute values."""
    selectors: list[str] = []
    start = 0
    bracket_depth = 0
    quote: str | None = None
    for index, char in enumerate(selector_list):
        if quote is not None:
            if char == "\\":
                return None
            if char == quote:
                quote = None
            continue
        if char in {"\"", "'"}:
            if bracket_depth != 1:
                return None
            quote = char
        elif char == "[":
            bracket_depth += 1
            if bracket_depth > 1:
                return None
        elif char == "]":
            if bracket_depth != 1:
                return None
            bracket_depth = 0
        elif char == "," and bracket_depth == 0:
            selectors.append(selector_list[start:index].strip())
            start = index + 1
    if quote is not None or bracket_depth != 0:
        return None
    selectors.append(selector_list[start:].strip())
    return selectors


def is_proven_unrelated_css_progression(repo: str | Path, base_sha: str,
                                       intervening: frozenset[str]) -> bool:
    """Accept only the one exact, mirrored, locally scoped CSS pair authorized by R646."""
    if intervening != {MANIFEST_PATH} | UNRELATED_FRONTEND_CSS_MIRROR:
        return False
    source_path = "AsyncScene/Web/social/social-battles.css"
    mirror_path = "docs/social/social-battles.css"
    source_blob = blob_at(repo, base_sha, source_path)
    mirror_blob = blob_at(repo, base_sha, mirror_path)
    if not source_blob or source_blob != mirror_blob:
        return False
    try:
        css = git(repo, "show", f"{base_sha}:{source_path}")
    except FenceRejected:
        return False
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    if "/*" in css or "*/" in css:
        return False
    if not css.strip() or "\\" in css or "'" in css:
        return False
    if re.search(r"(?i)@|url\s*\(|expression\s*\(|-moz-binding|behavior\s*:", css):
        return False
    if css.count("{") != css.count("}"):
        return False
    rules = re.findall(r"([^{}]+)\{([^{}]*)\}", css, flags=re.S)
    residual = re.sub(r"([^{}]+)\{([^{}]*)\}", "", css, flags=re.S)
    if not rules or residual.strip():
        return False
    scoped_descendant = re.compile(
        r"#socialBattlesBlock(?:\s+(?:[A-Za-z][A-Za-z0-9_-]*|[.#][A-Za-z0-9_-]+)"
        r"(?:(?:\.[A-Za-z0-9_-]+)|(?::[A-Za-z][A-Za-z0-9_-]*))*?)*"
    )
    allowed_context = {
        "#blocks[data-active-tab] > #socialBattlesBlock",
        '#blocks[data-active-tab="battles"] > #socialBattlesBlock',
    }
    for selectors, declarations in rules:
        tokenized = _tokenize_css_selector_list(selectors)
        if tokenized is None:
            return False
        for selector in tokenized:
            if ('"' in selector or "'" in selector) and selector not in allowed_context:
                return False
            if selector not in allowed_context and not scoped_descendant.fullmatch(selector):
                return False
        if not declarations.strip() or '"' in declarations or "'" in declarations:
            return False
    return True


def read_manifest(repo: str | Path, commit: str) -> dict:
    raw = git(repo, "show", f"{commit}:{MANIFEST_PATH}")
    try:
        return json.loads(raw)
    except (json.JSONDecodeError, TypeError) as exc:
        raise FenceRejected("manifest is missing or invalid") from exc


def validate_shape(manifest: dict) -> None:
    if manifest.get("scope_id") != SCOPE_ID or manifest.get("historical_claim") != "UNKNOWN":
        raise FenceRejected("scope or historical UNKNOWN changed")
    if not isinstance(manifest.get("generation"), int) or isinstance(manifest.get("generation"), bool):
        raise FenceRejected("generation is missing or invalid")
    status = manifest.get("status")
    if status not in {"blocked", "active", "fence_lost", "completed",
                      "release_pending", "released"}:
        raise FenceRejected("invalid reservation status")
    if manifest.get("reservation") is not None and not isinstance(manifest["reservation"], dict):
        raise FenceRejected("reservation must be an object or null")
    if status == "active":
        if not isinstance(manifest.get("reservation"), dict):
            raise FenceRejected("active reservation requires an explicit valid successor identity binding")
        validate_successor_identity(manifest["reservation"])
    if status in {"release_pending", "released"}:
        reservation = manifest.get("reservation")
        release = manifest.get("release")
        if not isinstance(reservation, dict) or not isinstance(release, dict):
            raise FenceRejected("release state requires the preserved reservation and release record")
        decision_id = release.get("decision_id")
        request_id = release.get("request_id")
        published_head = release.get("published_head_sha")
        if not isinstance(decision_id, str) or not decision_id.strip():
            raise FenceRejected("release decision ID is missing")
        if request_id != reservation.get("request_id"):
            raise FenceRejected("release request does not match the preserved reservation")
        if decision_id == request_id:
            raise FenceRejected("release decision must be distinct from the reservation request")
        if not isinstance(published_head, str) or not HEX40.fullmatch(published_head):
            raise FenceRejected("release must preserve the exact published source head")
        if manifest.get("published_head_sha") != published_head:
            raise FenceRejected("release source head differs from completed evidence")
        if release.get("generation") != manifest.get("generation"):
            raise FenceRejected("release generation differs from manifest generation")
        if status == "release_pending" and release.get("approval_id") is not None:
            raise FenceRejected("pending release cannot contain final approval")
        if status == "released":
            approval_id = release.get("approval_id")
            if not isinstance(approval_id, str) or not approval_id.strip():
                raise FenceRejected("released state requires a distinct approval ID")
            if approval_id == decision_id:
                raise FenceRejected("release approval must be distinct from the request decision")


def _review_order(review: dict) -> tuple[datetime, int]:
    submitted_at = review.get("submitted_at") or review.get("submittedAt")
    review_id = review.get("id")
    if (not isinstance(submitted_at, str) or not submitted_at.strip()
            or not isinstance(review_id, int) or isinstance(review_id, bool) or review_id <= 0):
        raise FenceRejected("owner review provenance/order is incomplete")
    try:
        submitted = datetime.fromisoformat(submitted_at.replace("Z", "+00:00"))
    except ValueError as exc:
        raise FenceRejected("owner review provenance/order is malformed") from exc
    if submitted.tzinfo is None or submitted.utcoffset() is None:
        raise FenceRejected("owner review timestamp must include a timezone")
    return submitted, review_id


def require_owner_review(reviews: list[dict], *, author: dict | None, head_sha: str,
                         markers: tuple[str, ...]) -> None:
    author_identity = _normalized_github_identity(author)
    author_login = author_identity["login"]
    if (author_login in OWNER_CONTROLLED_LOGINS
            or author_identity["github_id"] == OWNER_GITHUB_ID):
        raise FenceRejected("owner cannot approve their own PR; use a distinct authorized author")
    owner_decisions = []
    seen_ids = set()
    for review in reviews:
        if not isinstance(review, dict):
            raise FenceRejected("review response contains ambiguous provenance")
        reviewer = _normalized_github_identity(review.get("user"))
        is_owner_login = reviewer["login"] == OWNER_LOGIN.casefold()
        is_owner_id = reviewer["github_id"] == OWNER_GITHUB_ID
        if is_owner_login != is_owner_id:
            raise FenceRejected("owner review GitHub identity does not match approved login and ID")
        if not is_owner_login:
            continue
        state = review.get("state")
        if state == "PENDING":
            continue
        if state not in {"APPROVED", "CHANGES_REQUESTED", "COMMENTED", "DISMISSED"}:
            raise FenceRejected("owner review has an unknown effective decision")
        order = _review_order(review)
        if order[1] in seen_ids:
            raise FenceRejected("owner review order is ambiguous: duplicate review ID")
        seen_ids.add(order[1])
        owner_decisions.append((order[0], review))
    if not owner_decisions:
        raise FenceRejected("missing authenticated owner approval on exact PR HEAD")
    latest_timestamp = max(timestamp for timestamp, _ in owner_decisions)
    latest_reviews = [review for timestamp, review in owner_decisions
                      if timestamp == latest_timestamp]

    def decision_signature(review: dict) -> tuple:
        dismissed = bool(review.get("dismissed_at") or review.get("dismissedAt"))
        body = review.get("body") or ""
        markers_present = all(marker in body for marker in markers)
        return (review.get("state"), review.get("commit_id"), dismissed, markers_present)

    if len({decision_signature(review) for review in latest_reviews}) != 1:
        raise FenceRejected("owner review decisions at the same latest timestamp conflict")
    review = latest_reviews[0]
    if (review.get("commit_id") != head_sha or review.get("state") != "APPROVED"
            or review.get("dismissed_at") or review.get("dismissedAt")):
        raise FenceRejected("newest owner review is not an active approval on exact PR HEAD")
    body = review.get("body") or ""
    if any(marker not in body for marker in markers):
        raise FenceRejected("owner review lacks the required task/checkpoint decision markers")


def validate_transition(previous: dict, proposed: dict, *, changed: set[str],
                        repo: str | Path, base_sha: str, head_sha: str) -> None:
    validate_shape(previous)
    validate_shape(proposed)
    if changed != {MANIFEST_PATH}:
        raise FenceRejected("reservation transition must change only the manifest")
    if not is_ancestor(repo, base_sha, head_sha):
        raise FenceRejected("PR head is not based on current main")
    if proposed["historical_claim"] != "UNKNOWN":
        raise FenceRejected("historical claim must remain UNKNOWN")
    old, new = previous["generation"], proposed["generation"]
    if new != old + 1:
        raise FenceRejected("transition must advance exactly one generation")
    old_status, new_status = previous["status"], proposed["status"]
    old_claim = previous.get("reservation")
    new_claim = proposed.get("reservation")
    old_ids = previous.get("history_request_ids", [])
    new_ids = proposed.get("history_request_ids", [])
    if not isinstance(old_ids, list) or len(set(old_ids)) != len(old_ids):
        raise FenceRejected("malformed request history")
    if not isinstance(new_ids, list) or len(set(new_ids)) != len(new_ids):
        raise FenceRejected("request IDs must be unique")
    if new_status == "active":
        if old_status not in {"blocked", "completed", "fence_lost", "released"}:
            raise FenceRejected("an active reservation already exists")
        if not isinstance(new_claim, dict):
            raise FenceRejected("reservation is missing")
        if new_claim.get("generation") != new:
            raise FenceRejected("reservation generation mismatch")
        request = new_claim.get("request_id")
        if not isinstance(request, str) or not request.strip() or request in old_ids:
            raise FenceRejected("duplicate or missing request ID")
        if new_ids != old_ids + [request]:
            raise FenceRejected("request history must append exactly one ID")
        if frozenset(new_claim.get("paths", [])) != WRITE_PATHS:
            raise FenceRejected("reservation must name the exact authorized #461 path set")
        if new_claim.get("base_sha") != base_sha:
            raise FenceRejected("reservation base must be the exact acquisition PR base")
        if new_claim.get("stable_reads") != stable_snapshot(repo, base_sha):
            raise FenceRejected("stable-read snapshot differs from authoritative Git blobs")
        if new_claim.get("main_path_state") != path_state(repo, base_sha):
            raise FenceRejected("main presence/absence snapshot differs from authoritative Git")
        source_sha = new_claim.get("source_sha")
        if not isinstance(source_sha, str) or not HEX40.fullmatch(source_sha):
            raise FenceRejected("exact source-start SHA is required")
        if new_claim.get("source_path_state") != path_state(repo, source_sha):
            raise FenceRejected("source candidate bytes differ from the recorded source SHA")
        expected_immutable = {p: IMMUTABLE_BLOB_SHA[p] for p in sorted(IMMUTABLE_PATHS)}
        if new_claim.get("immutable_blobs") != expected_immutable:
            raise FenceRejected("immutable migration must match its historically approved blob")
        if any(blob_at(repo, source_sha, p) != IMMUTABLE_BLOB_SHA[p]
               for p in IMMUTABLE_PATHS):
            raise FenceRejected("reserved source SHA does not contain the approved immutable migration")
        if new_claim.get("owner") != OWNER_LOGIN:
            raise FenceRejected("reservation owner is not the authorized repository owner")
        expires_at = new_claim.get("expires_at")
        if not isinstance(expires_at, int) or isinstance(expires_at, bool) or expires_at <= int(time.time()):
            raise FenceRejected("reservation requires a future expiry timestamp")
        if old_status == "fence_lost":
            if not new_claim.get("recovery_decision_id"):
                raise FenceRejected("fence-loss recovery requires a fresh owner decision")
            if new_claim.get("recovery_readback_attested") is not True:
                raise FenceRejected("recovery requires owner review of private checkpoint raw-byte readback")
        else:
            if old_status in {"blocked", "completed", "released"} and not new_claim.get("succession_decision_id"):
                raise FenceRejected("new acquisition requires owner succession record")
    elif new_status == "fence_lost":
        if old_status != "active" or not isinstance(old_claim, dict):
            raise FenceRejected("only an active fence can be invalidated")
        if proposed.get("invalidated_generation") != old:
            raise FenceRejected("lost generation must be recorded")
        if new_claim != old_claim or new_ids != old_ids:
            raise FenceRejected("fence loss must preserve claim and history")
    elif new_status == "completed":
        if old_status != "active" or new_claim != old_claim or new_ids != old_ids:
            raise FenceRejected("completion must preserve reservation audit record")
        if proposed.get("invalidated_generation") != old:
            raise FenceRejected("completion must invalidate the published generation")
        published_head = proposed.get("published_head_sha")
        if not isinstance(published_head, str) or not HEX40.fullmatch(published_head):
            raise FenceRejected("completion must identify the exact reviewed source head")
    elif new_status == "release_pending":
        if old_status != "completed" or new_claim != old_claim or new_ids != old_ids:
            raise FenceRejected("release request requires completed state and preserved claim history")
        if proposed.get("invalidated_generation") != previous.get("invalidated_generation"):
            raise FenceRejected("release request must preserve completion invalidation")
        if previous.get("invalidated_generation") != (old_claim or {}).get("generation"):
            raise FenceRejected("completed state does not identify the invalidated reservation")
        if proposed.get("published_head_sha") != previous.get("published_head_sha"):
            raise FenceRejected("release request must preserve exact completion evidence")
        release = proposed.get("release") or {}
        if release.get("published_head_sha") != previous.get("published_head_sha"):
            raise FenceRejected("release request is not bound to the exact completed source head")
        if release.get("request_id") != (old_claim or {}).get("request_id"):
            raise FenceRejected("release request must preserve the original reservation identity")
        if release.get("approval_id") is not None:
            raise FenceRejected("release request must remain pending for separate approval")
    elif new_status == "released":
        if old_status != "release_pending" or new_claim != old_claim or new_ids != old_ids:
            raise FenceRejected("release approval requires a pending phase and preserved claim history")
        if proposed.get("invalidated_generation") != previous.get("invalidated_generation"):
            raise FenceRejected("release approval must invalidate the original reservation generation")
        if proposed.get("published_head_sha") != previous.get("published_head_sha"):
            raise FenceRejected("release approval must preserve exact completion evidence")
        old_release = previous.get("release") or {}
        new_release = proposed.get("release") or {}
        for key in ("decision_id", "request_id", "published_head_sha"):
            if new_release.get(key) != old_release.get(key):
                raise FenceRejected("release approval must preserve the pending release record")
        if new_release.get("generation") != new:
            raise FenceRejected("release approval generation differs from manifest generation")
        approval_id = new_release.get("approval_id")
        if not isinstance(approval_id, str) or not approval_id.strip():
            raise FenceRejected("release approval ID is missing")
        if approval_id == new_release.get("decision_id"):
            raise FenceRejected("release approval must be distinct from its request decision")
    else:
        raise FenceRejected("direct release or idle state is forbidden")


def validate_source_publication(repo: str | Path, *, base_sha: str, head_sha: str,
                                generation: int | None, target_pr: int,
                                changed: set[str], manifest: dict,
                                target_author: dict | None = None) -> None:
    validate_shape(manifest)
    if manifest["status"] == "released":
        claim = manifest["reservation"]
        if CONTROL_PATHS & changed:
            raise FenceRejected("release does not authorize validator or workflow control changes")
        if target_pr == claim.get("target_pr"):
            raise FenceRejected("original reserved PR is not reopened by the release transition")
        if IMMUTABLE_PATHS & changed:
            raise FenceRejected("released routing never permits rewriting immutable migration 0011")
        if not changed:
            raise FenceRejected("empty released-routing diff")
        if not is_ancestor(repo, base_sha, head_sha):
            raise FenceRejected("released-routing PR head is not based on current main")
        return
    if manifest["status"] != "active" or not isinstance(manifest.get("reservation"), dict):
        raise FenceRejected("there is no active reservation on current main")
    claim = manifest["reservation"]
    if generation != manifest["generation"] or generation != claim.get("generation"):
        raise FenceRejected("generation is missing or stale")
    expires_at = claim.get("expires_at")
    if not isinstance(expires_at, int) or isinstance(expires_at, bool) or int(time.time()) >= expires_at:
        raise FenceRejected("reservation expired; invalidate its generation before reacquiring")
    if target_pr != claim.get("target_pr"):
        raise FenceRejected("PR does not match the reserved publication")
    require_successor_author(claim, target_author)
    if frozenset(claim.get("paths", [])) != WRITE_PATHS:
        raise FenceRejected("reservation scope differs from exact authorized paths")
    reserved_base = claim.get("base_sha")
    source_start = claim.get("source_sha")
    if not (isinstance(reserved_base, str) and HEX40.fullmatch(reserved_base)
            and is_ancestor(repo, reserved_base, base_sha)):
        raise FenceRejected("current main is not descended from reservation base")
    intervening = changed_paths(repo, reserved_base, base_sha)
    if intervening != {MANIFEST_PATH} and not is_proven_unrelated_css_progression(
            repo, base_sha, intervening):
        raise FenceRejected("main changed beyond the reservation manifest and proven CSS mirror")
    if stable_snapshot(repo, reserved_base) != claim.get("stable_reads"):
        raise FenceRejected("reservation stable-read evidence is invalid")
    if path_state(repo, reserved_base) != claim.get("main_path_state"):
        raise FenceRejected("main path presence/absence baseline is invalid")
    if not (isinstance(source_start, str) and HEX40.fullmatch(source_start)
            and is_ancestor(repo, source_start, head_sha)):
        raise FenceRejected("source head does not descend from reserved source SHA")
    if not is_ancestor(repo, base_sha, head_sha):
        raise FenceRejected("source PR branch is stale; update it to current main")
    if not changed:
        raise FenceRejected("empty source publication")
    extra = changed - WRITE_PATHS
    if extra:
        raise FenceRejected("full PR changed-path set contains out-of-scope paths: " + ", ".join(sorted(extra)))
    for path in IMMUTABLE_PATHS:
        if path in changed:
            if claim.get("main_path_state", {}).get(path) is not None:
                raise FenceRejected("immutable migration already exists on main; do not replace it")
            expected = IMMUTABLE_BLOB_SHA[path]
            if expected is None or blob_at(repo, head_sha, path) != expected:
                raise FenceRejected("migration 0011 must be published byte-for-byte from reserved source")
    # No other path may be introduced if the authoritative main snapshot said absent
    # unless that exact path is part of the authorized task and present in source.
    for path in WRITE_PATHS - IMMUTABLE_PATHS:
        if claim.get("main_path_state", {}).get(path) is None and path in changed:
            if blob_at(repo, source_start, path) is None:
                raise FenceRejected(f"new path was not present in reserved source candidate: {path}")


def validate_pull(repo: str | Path, *, event: dict, reviews: list[dict],
                  manifest_path: str, proposed_manifest_path: str,
                  changed_path_file: str, merged_target: dict | None = None) -> str:
    pr = event.get("pull_request") or {}
    base_sha = (pr.get("base") or {}).get("sha")
    head_sha = (pr.get("head") or {}).get("sha")
    author = pr.get("user")
    pr_number = pr.get("number")
    body = pr.get("body") or ""
    if not all([base_sha, head_sha, author, pr_number]):
        raise FenceRejected("incomplete pull request event")
    changed = {x.strip() for x in Path(changed_path_file).read_text().splitlines() if x.strip()}
    source_paths = changed & WRITE_PATHS
    control_paths = changed & CONTROL_PATHS
    manifest = json.loads(Path(manifest_path).read_text())
    reservation = manifest.get("reservation") or {}
    designated_source = manifest.get("status") == "active" and reservation.get("target_pr") == int(pr_number)
    if designated_source or source_paths:
        if control_paths:
            raise FenceRejected("gameplay publication cannot modify its validator, workflow, manifest, or tests")
        if manifest.get("status") == "released":
            validate_source_publication(repo, base_sha=base_sha, head_sha=head_sha,
                                        generation=None, target_pr=int(pr_number),
                                        changed=changed, manifest=manifest)
            return "released-routing"
        if not changed or not changed <= WRITE_PATHS:
            raise FenceRejected("designated source PR must contain only the complete authorized write scope")
        m = re.search(r"(?m)^05B-SOURCE-GENERATION:\s*(\d+)\s*$", body)
        gen = int(m.group(1)) if m else None
        target = merged_target or {}
        if (target.get("number") != int(pr_number) or target.get("state") != "open"
                or (target.get("head") or {}).get("sha") != head_sha):
            raise FenceRejected("GitHub source PR state/head differs from checked event")
        validate_source_publication(repo, base_sha=base_sha, head_sha=head_sha,
                                    generation=gen, target_pr=int(pr_number),
                                    changed=changed, manifest=manifest,
                                    target_author=target.get("user"))
        require_owner_review(
            reviews, author=author, head_sha=head_sha,
            markers=(f"05B-TASK-GO: {SCOPE_ID} generation {gen}",),
        )
        return "source"
    if MANIFEST_PATH in changed and blob_at(repo, base_sha, MANIFEST_PATH) is None:
        proposed = json.loads(Path(manifest_path).read_text())
        validate_shape(proposed)
        if (proposed.get("status") != "blocked" or proposed.get("generation") != 0
                or proposed.get("reservation") is not None
                or proposed.get("history_request_ids") != []):
            raise FenceRejected("bootstrap manifest must begin blocked at generation zero")
        if any(blob_at(repo, base_sha, p) is not None for p in FENCE_CONTROL_PATHS):
            raise FenceRejected("bootstrap is only valid before fence control files exist")
        allowed_bootstrap = CONTROL_PATHS
        if not changed <= allowed_bootstrap:
            raise FenceRejected("bootstrap contains unrelated changes")
        return "bootstrap-candidate"
    if MANIFEST_PATH in changed:
        if changed != {MANIFEST_PATH}:
            raise FenceRejected("manifest transition must be the complete PR diff")
        previous = read_manifest(repo, base_sha)
        proposed = json.loads(Path(proposed_manifest_path).read_text())
        validate_transition(previous, proposed, changed=changed, repo=repo,
                            base_sha=base_sha, head_sha=head_sha)
        if proposed.get("status") == "active":
            c = proposed["reservation"]
            target = merged_target or {}
            target_head = (target.get("head") or {}).get("sha")
            if (target.get("number") != c.get("target_pr") or target.get("state") != "open"
                    or target_head != c.get("source_sha")):
                raise FenceRejected("reserved source PR is not open at the exact captured source SHA")
            require_successor_author(c, target.get("user"))
            request_id = c.get("request_id")
            markers = [f"05B-SUCCESSION-APPROVED: {request_id}",
                       f"05B-CHECKPOINT-READBACK: {request_id}"]
            if previous.get("status") == "fence_lost":
                markers.append(f"05B-FENCE-RECOVERY: {request_id}")
            require_owner_review(reviews, author=author, head_sha=head_sha,
                                 markers=tuple(markers))
        elif proposed.get("status") == "fence_lost":
            require_owner_review(
                reviews, author=author, head_sha=head_sha,
                markers=(f"05B-FENCE-LOST: generation {previous['generation']}",),
            )
        elif proposed.get("status") == "completed":
            target = merged_target or {}
            claim = previous.get("reservation") or {}
            merge_sha = target.get("merge_commit_sha")
            if (not target.get("merged") or target.get("number") != claim.get("target_pr")
                    or (target.get("head") or {}).get("sha") != proposed.get("published_head_sha")
                    or not isinstance(merge_sha, str) or not HEX40.fullmatch(merge_sha)
                    or not is_ancestor(repo, merge_sha, base_sha)):
                raise FenceRejected("completion requires exact authoritative merged target source PR in current main")
            require_owner_review(
                reviews, author=author, head_sha=head_sha,
                markers=(f"05B-COMPLETE: {claim.get('request_id')}",),
            )
        elif proposed.get("status") == "release_pending":
            release = proposed["release"]
            require_owner_review(
                reviews, author=author, head_sha=head_sha,
                markers=(f"05B-RELEASE-REQUEST: {release['decision_id']}",
                         f"05B-RELEASE-COMPLETION: {release['published_head_sha']}"),
            )
        elif proposed.get("status") == "released":
            release = proposed["release"]
            require_owner_review(
                reviews, author=author, head_sha=head_sha,
                markers=(f"05B-RELEASE-APPROVED: {release['approval_id']}",
                         f"05B-RELEASE-REQUEST: {release['decision_id']}",
                         f"05B-RELEASE-COMPLETION: {release['published_head_sha']}"),
            )
        return "manifest"
    if control_paths:
        if changed and changed <= CONTROL_UPGRADE_PATHS:
            installed = {p for p in FENCE_CONTROL_PATHS
                         if blob_at(repo, base_sha, p) is not None}
            if installed == FENCE_CONTROL_PATHS:
                if not is_ancestor(repo, base_sha, head_sha):
                    raise FenceRejected("control upgrade must descend from its exact base")
                require_owner_review(
                    reviews, author=author, head_sha=head_sha,
                    markers=(CONTROL_UPGRADE_REVIEW_MARKER,),
                )
                return "control-upgrade-candidate"
            raise FenceRejected("controlled upgrade requires all installed fence controls")
        # Bootstrap may add control files only while none existed in the trusted base.
        preexisting = {p for p in FENCE_CONTROL_PATHS if blob_at(repo, base_sha, p) is not None}
        if preexisting:
            raise FenceRejected("validator/control-path modification is fail-closed")
        return "bootstrap-candidate"
    return "unrelated"


def normalize_reviews(payload) -> list[dict]:
    if not isinstance(payload, list):
        raise FenceRejected("review response is malformed")
    if payload and all(isinstance(x, list) for x in payload):
        if any(not isinstance(review, dict) for page in payload for review in page):
            raise FenceRejected("review response contains ambiguous provenance")
        return [review for page in payload for review in page]
    if all(isinstance(x, dict) for x in payload):
        return payload
    raise FenceRejected("review response is malformed")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--event", required=True)
    parser.add_argument("--reviews", required=True)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--changed-paths", required=True)
    parser.add_argument("--base-sha", required=True)
    parser.add_argument("--head-sha", required=True)
    parser.add_argument("--repo", default=".")
    args = parser.parse_args()
    try:
        event = json.loads(Path(args.event).read_text())
        reviews = normalize_reviews(json.loads(Path(args.reviews).read_text()))
        pr = event.get("pull_request") or {}
        base_sha = (pr.get("base") or {}).get("sha")
        head_sha = (pr.get("head") or {}).get("sha")
        if base_sha != args.base_sha or head_sha != args.head_sha:
            raise FenceRejected("event refs differ from checked refs")
        event_paths = {x.strip() for x in Path(args.changed_paths).read_text().splitlines() if x.strip()}
        actual_paths = set(changed_paths(args.repo, args.base_sha, args.head_sha))
        if event_paths != actual_paths:
            raise FenceRejected("supplied changed-path list differs from complete Git diff")
        # Acquisition reads prior state on base and proposed state on head.
        # Source publication reads the active state on base.
        proposed_path = Path(args.manifest).with_name("05b-proposed-manifest.json")
        head_manifest = blob_at(args.repo, args.head_sha, MANIFEST_PATH)
        if head_manifest is not None:
            proposed_path.write_text(git(args.repo, "show", f"{args.head_sha}:{MANIFEST_PATH}"))
        else:
            proposed_path.write_text("{}")
        # target merge status is separately fetched read-only by the trusted workflow.
        merged_target_path = Path(args.reviews).with_name("05b-target-pr.json")
        merged_target = json.loads(merged_target_path.read_text()) if merged_target_path.exists() else None
        outcome = validate_pull(args.repo, event=event, reviews=reviews,
                                manifest_path=args.manifest,
                                proposed_manifest_path=str(proposed_path),
                                changed_path_file=args.changed_paths,
                                merged_target=merged_target)
    except (FenceRejected, OSError, json.JSONDecodeError) as exc:
        raise SystemExit(f"BLOCKED: {exc}")
    print(f"PASS: {outcome}")
    if outcome == "bootstrap-candidate":
        print("LIMIT: bootstrap candidate is not enforcement until the check is required by protected main")
    elif outcome == "control-upgrade-candidate":
        print("LIMIT: F1 control-upgrade validation is candidate-only; it does not establish "
              "required-check status, protected-branch policy, or production enforcement")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())

