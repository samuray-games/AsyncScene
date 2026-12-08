import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
import unittest
import base64
import zlib

from chat05b_source_fence import (
    FenceRejected, MANIFEST_PATH, OWNER_LOGIN, OWNER_GITHUB_ID, WRITE_PATHS, IMMUTABLE_PATHS,
    CONTROL_PATHS,
    IMMUTABLE_BLOB_SHA,
    REQUIRED_STABLE_READS, stable_snapshot, path_state, blob_at,
    validate_transition, validate_source_publication, require_owner_review, normalize_reviews,
)


def github_user(login):
    return {"id": OWNER_GITHUB_ID if login.casefold() == OWNER_LOGIN.casefold() else 987654321,
            "login": login}


def make_owner_review(head_sha, *, state="APPROVED", body="", review_id=1,
                 submitted_at="2026-12-08T04:00:00Z", **extra):
    return {"id": review_id, "user": github_user(OWNER_LOGIN), "state": state,
            "commit_id": head_sha, "body": body, "submitted_at": submitted_at, **extra}

_ORIGINAL_0011_ZLIB_B64 = (
    "eNrNWG1z2kYQ/s6vuHzogGqgkCZN3YTM8HJOmGDJFXKcfNII6Yw1ERKVhBv+ffdOJ3R3kkB2aaaZIca3t7vPvtzds+710PTBSQevJ38gf7PZpc4qICjaktAP12gbBb6776KExI8k7qX+hqCH3cYJ0coJgihFayclXeSEXqvXg11bJ4aFYN+LYn/th/DdQx5JSbzxQz9JfRfpN1N0739PdzHhNpI+1cXfqRxcDgaDYQ8+AxRHfyfIgX0xSR0/JF4fLcjacfcMHnqMUpLJ3Si899dg0UNR6BJqbrVH6QNBd1H8jcRol1DLdAE+YY9830JYfsrDA9wpdZ28pWI/Rhx8QA25MaFR2E5qbxJAsgEkCTPlEccLABbfzqKwHvwEJb5HXCdGfrYvCoN9nmOG/Bc3iBLAGvj3xN27kG5nlz6AlXTfBwsMf1GKTHMMmd6QbeDs7SRyfSewWfj9JHXSnYwrBThrCDombhR7/VZrauKxhZE1nixwpRk7DyVBnRZiibV9D1n4i4V0Az63iwW6MefXY/Mr+oS/wh6ETHyFTaxP8bIaWoeb0ZChoxleYIBg4qVlzqdWFyzQTBzyOtct/AGbhbfpRzz9xNAglO63JLrviAraqO2HKYEw22isz2RjE2zdYayjARNdDgZvhpeXL1+/evNqcHk5BJMa9e/toFX9KBTdi14l+TJDZZiow9EIYhWMqJljGTLJb4NXvw/oP+2AgmdeyYMERNlSgUXaUYIj6x/PzgHYX7so3m0qAeWiMpBMogLg+3PHv7LF4WAoCn9CL9EIFe55X8styEFw2VxHnfYuLA5/u9umfQA/sgMGXwJ2X9j8d42Zzn45knB5QzlKUa7GKuk2TDW7UG032oWpikcSlZEIYhWIqPl+hAZZ7OHWrXYkCMpuDkLVSaFVuGC/247q4LBckc9MVEol11BNr6pNr+pNr6pNrwTT9/S+t92HyHdJ1nXcuCQQPMjrtBXH0G8T3mNiOx3rV6U/S9cHd8jsoKrTnCMSjpK4VNXKgrGq9pLrKhmTSyjYUStA16oSpzEdwxTzMsoObWXo+cGvCZyLa7MzEp+FC8G4oCEkTfRWeQfUpEyw1ihxZ0gZb5j/e9JEoZq4Mg45eZJhIYHl9VWNvVI6+RZ28ba0ty1KtGYRCoHHeiQAmgpUDmjTaucHHqNSOfeiVIbKOOllxCzpF5yVpowayyjpN0K2CpM8EGrGoIEuV/FW+A8wx0kKfJX0W3N9iU2LXnbGSdbGuVZXrF03axattQTyNbVyWteVGG13Ol5idPcRXin5OFp0Sb6uEF7AXuXOQlifta5M47qaBb49QT9pzfkYcIR7nuCaRSZOkU4+edgJLWMd6eRvh7hXfUAkOzLHA2Kjia5gbkrgAFVTGWUTHGzWcaueNDT1+Lbe47CdPYTCO6WarHuSXCdJn8C2i+2lx7Mw1IxpC5ND0alSdtlhzPvEnH+g4NJ4bR8tth1GdkzFMPFN8JVhYsSPDNT+eJu0WMPjL/OltUQdfj6GqLaNhaMGmuCIRzHS8V0/bzkA8WGuQ7zcnjmeL3FnPDFMq9teGtP5eGF/Nixsz/B4tpjr2J5fX9+yY9GG+OEcPScJ9LTadAp/Xg5oC+R5KKAfSUWCHmEfz0K/Ig+sFR775cf9sS/dPExHvK9aGuVVdDXTfZEr89WagYyKZObTQgeVSrJ0VA756KjILhT3zym1/nm8mM/+RaF3Ww+SZ693Tuzltb69mVEjDWttLGaHssiXeJYRUS4JxOryHNG9fKnYI4/0xUapymx3R/RVtEinqs7cSJmJHC0iU5El5Wbh+/jYqvFIaAtkdEtEKT+FFG3RqjwGgXvUBHJgLmUgCnmpj+zkxtGp/lW0a7kuFdaNCFRWYruq4QreW6yvSutV/FcwmV/UU+NWtzo/a9WXVM4mVvySWh0uKaFntXejogIyxa7uTLHWxdmoy+L7Ubn9lO1CXkfnDExxcyhRQyciHwu5o7CJIyGeC9lxccKq2+Oc4TPbq37WQiPgPzlMhC7OnIBsZKlwpXT5fxje5MeFN6kJz7kQQz1V6hcjYbd4sjvq8acJVbXfC8pF4PQ1KWtPVO2VoO1oWjYDNn3GpwtjeWue4xUHzpqNmvkTzoeU00/4D2KXWXMUgCW+Uc8teU+pKIvpUiGaTaimwLo9ppK1q1fLOr2ai7uYWN555VtZy2bdo8XHM9swD6lta4jlsyJMKbbnnnghLorv4glGj59vxTD9+6dkmzOSRhU5Vo0GWf3z1jBvr21oSBg+Z3lGG7dpEWfD4UdIzDMnH6Udn9iMLek6PDTk+5FXxRMKRvTUvw+0zsWWpNH2jG+MaBeOI38uGt3F+s3Uvpov4Ith2ePFwrjDT7uLha6BizibqE7PUmLrNEQ5oeisZ17BMsqmz8U5Uf4DdXIXpg=="
)

_PINNED_SOCIAL_BATTLES_CSS_ZLIB_B64 = (
    "eNqtV81u4zYQvucpprsomgSRYyVer2GhPexeChTbS4pcih4ocWQRpkiBpOK4xV72ZXropT3vLU+QfaMOKdmxY0neFIUBweLPN8Nv"
    "Zr6hLs/hRmeCSUiZcxItnP4Un43gJtMVcnAaXtsw/66Zfid1thzBey21sWCwtgiuQFiwEr+zkBWigjtmBEtp8QjOL0869sPIppGr"
    "jYI/IPNIc7/nNIrK2iE/SyDXykUrFIvCzWE6HifwsRfHaO0IhwtbSbaeQy7xPgnPiAuDmRNazb2ZulQJ+VnNIR5XtKRinAu12Lz2"
    "W0BjtHnuqqE38rRkZiEIf9BFLCu3voC+aeuYq20fF19lISuYlKgWeMhEOPGs2nCyMv7dP/vwLEpirdvdtHZOU9hOIMRoDkIVaIRL"
    "9n13eO/I9ZRly4XRteKbCZ8fP2PtDOEuzhKCSbXhSBvj6h6sloJ3rAxLPF74ExnGRW1py9VeGOmM7VApVFS02TPxwT3pPunmNJDV"
    "xnrvKy2UQ9PHTLN+TgT79Oa0UVcsE464Hk2TLQrHnNXSDcaLGb+97/BSKOw479QfTt+hyaVezaEQnKM6ZoaYYN7WSnBX+GQff5uA"
    "D1DEpFhQYknMXbJ1ZXxgdjDxUs3X/0/1XZ7D+wKthdYRvVKkL5UUpEnexQsiu9IKldsOGx9iOP2FkZmMJOw2hoc/4yncvjkblB5O"
    "g3pR40sdvxrWCSuDEpWMqqwhezYlrl9iYjpswfNAFkLgIqrTvAH1CmIG861hqmMnKp60o8JhaXeHh08aOUGD/arm1pUnOEi5Fb/j"
    "hr9Okes35bSWtkfVpi9QNY9FAA6pYawO8fYoyLBRgd2QUHrekEwbQuCQCykvQJIyI3BmlqGeLqgRCrIUBI8WNWUEp7ez4WwMXgVJ"
    "3dTg9X/QwtlBUUE88dIHeyF465d5edkKZDy6frONyus4jp8kpqWVqfWKVB5ponZ+7xwUFWKfqvoz+eJ9klXPztG4jISNkAtH/gdl"
    "pKwuGPc6Nw4/Sp797jIge5HXpMPus37ibS8L1yk/gqc78XQPnj6KZzrx2jtFF6Q5CrnshFz2Qy4D5CbweZ4P4zfdpsnTzr7+Y1jg"
    "23qnuZ0lmxzuv/u12Trp791Ne1MZypA1Xnd3uv71dK8cJr4ajtzyMl2W4rlGWmfQZcWzG+nbIzdStNT+t+2dJKzqbfGti82a2bCH"
    "VH3kJIYW094J6TcJIrhD2hEUvKdyE2rgOtp8DzxZ8ewNHpijY4JUutrZdNVs6lF7L6cfdCokEgMKJZSak++2IG0mFbXtqFZyTVdM"
    "K3jzlfHw1+M/j39/+fTl0+Pnh8/gWNooa+pdsb9y5ljkLwN3GNHcb/BD5yF3xN/rGHwjykobx1QjUt1g379qP5BefQWs7yl7sH1N"
    "/+PJv86cqH8="
)
PINNED_SOCIAL_BATTLES_CSS_BLOB = "1075ce53b3829d3dd6ede833126edbb83912aeeb"

GEN = 1
SUCCESSOR_AUTHOR = {"id": 987654321, "login": "codex-implementer"}
SUCCESSOR_IDENTITY = {"github_id": 987654321, "login": "codex-implementer"}


def run(repo, *args, check=True):
    r = subprocess.run(["git", "-C", str(repo), *args], text=True, capture_output=True)
    if check and r.returncode:
        raise AssertionError(r.stderr)
    return r


class GitLifecycleTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="05b-real-git-")
        self.repo = Path(self.tmp.name) / "repo"
        self.repo.mkdir()
        run(self.repo, "init", "-b", "main")
        run(self.repo, "config", "user.name", "Fence Test")
        run(self.repo, "config", "user.email", "fence-test@example.invalid")
        for p in REQUIRED_STABLE_READS:
            path = self.repo / p
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("stable " + p + "\n")
        css_pair = zlib.decompress(
            base64.b64decode(_PINNED_SOCIAL_BATTLES_CSS_ZLIB_B64))
        css_paths = ("AsyncScene/Web/social/social-battles.css",
                     "docs/social/social-battles.css")
        for p in css_paths:
            path = self.repo / p
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(css_pair)
        # Main has authoritative absence for both historical candidate files.
        manifest = {
            "schema_version": 1, "scope_id": "chat05b", "historical_claim": "UNKNOWN",
            "status": "blocked", "generation": 0, "invalidated_generation": None,
            "reservation": None, "history_request_ids": [],
        }
        (self.repo / MANIFEST_PATH).parent.mkdir(parents=True, exist_ok=True)
        (self.repo / MANIFEST_PATH).write_text(json.dumps(manifest, sort_keys=True) + "\n")
        run(self.repo, "add", ".")
        run(self.repo, "commit", "-m", "main baseline")
        self.base = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        for path in css_paths:
            self.assertEqual(blob_at(self.repo, self.base, path),
                             PINNED_SOCIAL_BATTLES_CSS_BLOB)
        self.main_manifest = manifest

        run(self.repo, "switch", "-c", "candidate-source")
        for p, body in {
            "gameplay-server/CHAT05B_CONTRACT.md": "# preserved contract candidate\n",
        }.items():
            path = self.repo / p
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(body)
        migration = "gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql"
        migration_path = self.repo / migration
        migration_path.parent.mkdir(parents=True, exist_ok=True)
        migration_path.write_bytes(zlib.decompress(base64.b64decode(_ORIGINAL_0011_ZLIB_B64)))
        run(self.repo, "add", ".")
        run(self.repo, "commit", "-m", "preserve original candidate bytes")
        self.source_sha = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        run(self.repo, "switch", "main")

    def tearDown(self):
        self.tmp.cleanup()

    def make_claim(self, request_id="req-1", target=461):
        return {
            "request_id": request_id, "owner": OWNER_LOGIN, "target_pr": target,
            "successor_identity": dict(SUCCESSOR_IDENTITY),
            "generation": 1, "base_sha": self.base, "source_sha": self.source_sha,
            "expires_at": int(time.time()) + 3600,
            "paths": sorted(WRITE_PATHS),
            "stable_reads": stable_snapshot(self.repo, self.base),
            "main_path_state": path_state(self.repo, self.base),
            "source_path_state": path_state(self.repo, self.source_sha),
            "immutable_blobs": {
                p: blob_at(self.repo, self.source_sha, p) for p in sorted(IMMUTABLE_PATHS)
            },
            "succession_decision_id": "owner-record-05b",
        }

    def make_active_manifest(self, claim=None):
        claim = claim or self.make_claim()
        return {
            "schema_version": 1, "scope_id": "chat05b", "historical_claim": "UNKNOWN",
            "status": "active", "generation": 1, "invalidated_generation": None,
            "reservation": claim, "history_request_ids": [claim["request_id"]],
        }

    def make_completed_manifest(self):
        active = self.make_active_manifest()
        return {**active, "status": "completed", "generation": 2,
                "invalidated_generation": 1, "published_head_sha": self.source_sha}

    def make_release_pending_manifest(self, completed=None, decision_id="release-decision-1"):
        completed = completed or self.make_completed_manifest()
        generation = completed["generation"] + 1
        return {**completed, "status": "release_pending", "generation": generation,
                "invalidated_generation": completed["invalidated_generation"],
                "release": {"decision_id": decision_id,
                            "request_id": completed["reservation"]["request_id"],
                            "published_head_sha": completed["published_head_sha"],
                            "generation": generation, "approval_id": None}}

    def make_released_manifest(self, pending=None, approval_id="release-approval-1"):
        pending = pending or self.make_release_pending_manifest()
        generation = pending["generation"] + 1
        return {**pending, "status": "released", "generation": generation,
                "invalidated_generation": pending["invalidated_generation"],
                "release": {**pending["release"], "generation": generation,
                            "approval_id": approval_id}}

    def acquisition_branch(self, branch, req, *, target_user=SUCCESSOR_AUTHOR):
        run(self.repo, "switch", "-c", branch, self.base)
        claim = self.make_claim(req)
        proposed = self.make_active_manifest(claim)
        (self.repo / MANIFEST_PATH).write_text(json.dumps(proposed, sort_keys=True) + "\n")
        run(self.repo, "add", MANIFEST_PATH)
        run(self.repo, "commit", "-m", "acquire " + req)
        head = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        changed = {" .github/05b-source-fence.json".strip()}
        validate_transition(self.main_manifest, proposed, changed=changed, repo=self.repo,
                            base_sha=self.base, head_sha=head)
        base_manifest = Path(self.tmp.name) / (branch + "-base.json")
        base_manifest.write_text(json.dumps(self.main_manifest))
        proposed_manifest = Path(self.tmp.name) / (branch + "-proposed.json")
        proposed_manifest.write_text(json.dumps(proposed))
        path_file = Path(self.tmp.name) / (branch + "-paths.txt")
        path_file.write_text(MANIFEST_PATH + "\n")
        from chat05b_source_fence import validate_pull
        event = {"pull_request": {"base": {"sha": self.base}, "head": {"sha": head},
                                  "user": github_user("codex-integrator"), "number": 800,
                                  "body": ""}}
        review = make_owner_review(head,
                              body=f"05B-SUCCESSION-APPROVED: {req}\n05B-CHECKPOINT-READBACK: {req}")
        self.assertEqual(validate_pull(
            self.repo, event=event, reviews=[review], manifest_path=str(base_manifest),
            proposed_manifest_path=str(proposed_manifest), changed_path_file=str(path_file),
            merged_target={"number": 461, "state": "open", "head": {"sha": self.source_sha},
                           "user": target_user},
        ), "manifest")
        return proposed, head

    def test_active_acquisition_requires_valid_successor_identity_binding(self):
        malformed = [
            None,
            {"github_id": True, "login": "codex-implementer"},
            {"github_id": 0, "login": "codex-implementer"},
            {"github_id": 987654321, "login": "Codex-Implementer"},
            {"github_id": 987654321, "login": "not a login"},
            {"github_id": 987654321, "login": "codex-implementer", "extra": "ignored"},
        ]
        claim = self.make_claim()
        claim.pop("successor_identity")
        claims = [claim]
        claims.extend({**self.make_claim(), "successor_identity": value} for value in malformed)
        for candidate in claims:
            with self.subTest(binding=candidate.get("successor_identity")):
                proposed = self.make_active_manifest(candidate)
                with self.assertRaisesRegex(FenceRejected, "successor identity|GitHub author identity"):
                    validate_transition(self.main_manifest, proposed, changed={MANIFEST_PATH},
                                        repo=self.repo, base_sha=self.base, head_sha=self.base)

    def test_acquisition_requires_matching_fetched_github_target_author(self):
        cases = [
            ({"id": 987654322, "login": "other-user"}, "does not match successor identity"),
            ({"login": "codex-implementer"}, "valid GitHub author identity"),
            (None, "valid GitHub author identity"),
        ]
        for index, (target_user, expected) in enumerate(cases):
            with self.subTest(target_user=target_user):
                with self.assertRaisesRegex(FenceRejected, expected):
                    self.acquisition_branch(f"acquisition-author-{index}",
                                            f"req-author-{index}", target_user=target_user)

    def test_competing_acquisitions_serialize_to_one_current_main_winner(self):
        first, first_head = self.acquisition_branch("claim-one", "req-1")
        run(self.repo, "switch", "main")
        run(self.repo, "merge", "--ff-only", first_head)
        second, second_head = self.acquisition_branch("claim-two", "req-2")
        current = run(self.repo, "rev-parse", "main").stdout.strip()
        self.assertEqual(current, first_head)
        with self.assertRaisesRegex(FenceRejected, "already exists|exactly one generation|current main"):
            validate_transition(first, second, changed={MANIFEST_PATH}, repo=self.repo,
                                base_sha=current, head_sha=second_head)

    def test_legitimate_reservation_to_source_publication_uses_git_ancestry(self):
        active, acquisition_head = self.acquisition_branch("claim", "req-1")
        run(self.repo, "switch", "main")
        run(self.repo, "merge", "--ff-only", acquisition_head)
        current_base = run(self.repo, "rev-parse", "main").stdout.strip()

        run(self.repo, "switch", "-c", "source-publication", self.source_sha)
        run(self.repo, "merge", "--no-ff", "main", "-m", "update source branch to reservation base")
        worker = self.repo / "gameplay-server/src/worker.js"
        worker.write_text(worker.read_text() + "// authorized generation 1 source edit\n")
        run(self.repo, "add", "gameplay-server/src/worker.js")
        run(self.repo, "commit", "-m", "publish generation 1")
        head = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        changed = set(run(self.repo, "diff", "--name-only", current_base, head).stdout.splitlines())
        self.assertEqual(changed, {
            "gameplay-server/CHAT05B_CONTRACT.md",
            "gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql",
            "gameplay-server/src/worker.js",
        })
        validate_source_publication(
            self.repo, base_sha=current_base, head_sha=head, generation=1,
            target_pr=461, changed=changed, manifest=active, target_author=SUCCESSOR_AUTHOR,
        )
        manifest_file = Path(self.tmp.name) / "active-manifest.json"
        manifest_file.write_text(json.dumps(active))
        changed_file = Path(self.tmp.name) / "source-paths.txt"
        changed_file.write_text("\n".join(sorted(changed)) + "\n")
        event = {"pull_request": {"base": {"sha": current_base},
                                  "head": {"sha": head}, "user": github_user("codex-implementer"),
                                  "number": 461, "body": "05B-SOURCE-GENERATION: 1"}}
        owner_review = [make_owner_review(head, body="05B-TASK-GO: chat05b generation 1")]
        from chat05b_source_fence import validate_pull
        self.assertEqual(validate_pull(
            self.repo, event=event, reviews=owner_review,
            manifest_path=str(manifest_file),
            proposed_manifest_path=str(manifest_file), changed_path_file=str(changed_file),
            merged_target={"number": 461, "state": "open", "head": {"sha": head}, "user": SUCCESSOR_AUTHOR},
        ), "source")
        normalized_target = {"number": 461, "state": "open", "head": {"sha": head},
                             "user": {"id": SUCCESSOR_AUTHOR["id"], "login": "CodeX-Implementer"}}
        self.assertEqual(validate_pull(
            self.repo, event=event, reviews=owner_review,
            manifest_path=str(manifest_file), proposed_manifest_path=str(manifest_file),
            changed_path_file=str(changed_file), merged_target=normalized_target,
        ), "source")
        invalid_target_users = [
            {"id": 987654322, "login": "another-user"},
            {"login": "codex-implementer"},
            {"id": True, "login": "codex-implementer"},
            None,
        ]
        for target_user in invalid_target_users:
            bad_target = {"number": 461, "state": "open", "head": {"sha": head},
                          "user": target_user}
            with self.subTest(target_user=target_user):
                with self.assertRaisesRegex(FenceRejected, "GitHub author identity|successor identity"):
                    validate_pull(
                        self.repo, event=event, reviews=owner_review,
                        manifest_path=str(manifest_file),
                        proposed_manifest_path=str(manifest_file),
                        changed_path_file=str(changed_file), merged_target=bad_target,
                    )
        stale_target = {"number": 461, "state": "open", "head": {"sha": "f" * 40},
                        "user": SUCCESSOR_AUTHOR}
        with self.assertRaisesRegex(FenceRejected, "state/head differs from checked event"):
            validate_pull(
                self.repo, event=event, reviews=owner_review,
                manifest_path=str(manifest_file), proposed_manifest_path=str(manifest_file),
                changed_path_file=str(changed_file), merged_target=stale_target,
            )
        stale_event = json.loads(json.dumps(event))
        stale_event["pull_request"]["body"] = "05B-SOURCE-GENERATION: 0"
        with self.assertRaisesRegex(FenceRejected, "generation is missing or stale"):
            validate_pull(
                self.repo, event=stale_event, reviews=owner_review,
                manifest_path=str(manifest_file), proposed_manifest_path=str(manifest_file),
                changed_path_file=str(changed_file),
                merged_target={"number": 461, "state": "open", "head": {"sha": head},
                               "user": SUCCESSOR_AUTHOR},
            )
        self.assertEqual(blob_at(self.repo, head, next(iter(IMMUTABLE_PATHS))),
                         active["reservation"]["immutable_blobs"][next(iter(IMMUTABLE_PATHS))])

    def _commit_unrelated_css_pair(self, body, *, mirror_body=None, extra_path=None):
        for p, content in (
            ("AsyncScene/Web/social/social-battles.css", body),
            ("docs/social/social-battles.css", body if mirror_body is None else mirror_body),
        ):
            path = self.repo / p
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content)
        if extra_path:
            path = self.repo / extra_path
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("intervening extra change\n")
        run(self.repo, "add", ".")
        run(self.repo, "commit", "-m", "unrelated front-end styles")
        return run(self.repo, "rev-parse", "HEAD").stdout.strip()

    def test_exact_scoped_css_mirror_progression_advances_reservation(self):
        safe_css = "#socialBattlesBlock .sb-root { display: grid; gap: 8px; }\n"
        active, claim_head = self.acquisition_branch("claim-css", "req-css")
        run(self.repo, "switch", "main")
        run(self.repo, "merge", "--ff-only", claim_head)
        current = self._commit_unrelated_css_pair(safe_css)
        run(self.repo, "switch", "-c", "source-css-progress", self.source_sha)
        run(self.repo, "merge", "--no-ff", current, "-m", "advance source to current main")
        worker = self.repo / "gameplay-server/src/worker.js"
        worker.write_text(worker.read_text() + "// authorized source update\n")
        run(self.repo, "add", "gameplay-server/src/worker.js")
        run(self.repo, "commit", "-m", "publish authorized generation")
        head = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        changed = {"gameplay-server/src/worker.js"}
        validate_source_publication(
            self.repo, base_sha=current, head_sha=head, generation=1,
            target_pr=461, changed=changed, manifest=active, target_author=SUCCESSOR_AUTHOR,
        )

    def test_pinned_real_css_mirror_accepts_exact_quoted_tab_context_selector(self):
        css = zlib.decompress(base64.b64decode(_PINNED_SOCIAL_BATTLES_CSS_ZLIB_B64)).decode("utf-8")
        quoted_selector = '#blocks[data-active-tab="battles"] > #socialBattlesBlock'
        self.assertIn(quoted_selector, css)
        changed_css = css.replace(
            '#blocks[data-active-tab="battles"] > #socialBattlesBlock { display: flex !important;',
            '#blocks[data-active-tab="battles"] > #socialBattlesBlock { display: grid !important;',
            1,
        )
        self.assertNotEqual(changed_css, css)
        active, claim_head = self.acquisition_branch("claim-pinned-css", "req-pinned-css")
        run(self.repo, "switch", "main")
        run(self.repo, "merge", "--ff-only", claim_head)
        current = self._commit_unrelated_css_pair(changed_css)
        run(self.repo, "switch", "-c", "source-pinned-css-progress", self.source_sha)
        run(self.repo, "merge", "--no-ff", current, "-m", "advance source to current main")
        worker = self.repo / "gameplay-server/src/worker.js"
        worker.write_text(worker.read_text() + "// authorized source update\n")
        run(self.repo, "add", "gameplay-server/src/worker.js")
        run(self.repo, "commit", "-m", "publish authorized generation")
        head = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        validate_source_publication(
            self.repo, base_sha=current, head_sha=head, generation=1,
            target_pr=461, changed={"gameplay-server/src/worker.js"}, manifest=active, target_author=SUCCESSOR_AUTHOR,
        )

    def test_quotes_remain_rejected_in_declarations_and_other_selectors(self):
        css_cases = (
            ('#blocks[data-active-tab="other"] > #socialBattlesBlock { display: none; }\n', "other-selector"),
            ('#socialBattlesBlock .sb-root { content: "quoted"; }\n', "declaration"),
        )
        for css, label in css_cases:
            with self.subTest(label=label):
                active, claim_head = self.acquisition_branch("claim-quote-" + label,
                                                             "req-quote-" + label)
                run(self.repo, "switch", "main")
                run(self.repo, "merge", "--ff-only", claim_head)
                current = self._commit_unrelated_css_pair(css)
                with self.assertRaisesRegex(FenceRejected, "main changed beyond"):
                    validate_source_publication(
                        self.repo, base_sha=current, head_sha=current, generation=1,
                        target_pr=461, changed={"gameplay-server/src/worker.js"},
                        manifest=active, target_author=SUCCESSOR_AUTHOR,
                    )
                run(self.repo, "switch", "-C", "main", self.base)

    def test_protected_unknown_and_mixed_intervening_paths_still_stop(self):
        for path, suffix in (("ORCHESTRATION.md", "protected"),
                             ("README.md", "unknown")):
            with self.subTest(path=path):
                active, claim_head = self.acquisition_branch("claim-" + suffix, "req-" + suffix)
                run(self.repo, "switch", "main")
                run(self.repo, "merge", "--ff-only", claim_head)
                css = "#socialBattlesBlock .sb-root { display: grid; }\n"
                current = self._commit_unrelated_css_pair(css, extra_path=path)
                with self.assertRaisesRegex(FenceRejected, "main changed beyond"):
                    validate_source_publication(
                        self.repo, base_sha=current, head_sha=current, generation=1,
                        target_pr=461, changed={"gameplay-server/src/worker.js"},
                        manifest=active, target_author=SUCCESSOR_AUTHOR,
                    )
                run(self.repo, "switch", "-C", "main", self.base)
        active, claim_head = self.acquisition_branch("claim-mixed", "req-mixed")
        run(self.repo, "switch", "main")
        run(self.repo, "merge", "--ff-only", claim_head)
        css = "#socialBattlesBlock .sb-root { display: grid; }\n"
        current = self._commit_unrelated_css_pair(css, extra_path="README.md")
        with self.assertRaisesRegex(FenceRejected, "main changed beyond"):
            validate_source_publication(
                self.repo, base_sha=current, head_sha=current, generation=1,
                target_pr=461, changed={"gameplay-server/src/worker.js"},
                manifest=active, target_author=SUCCESSOR_AUTHOR,
            )

    def test_css_dependency_or_unscoped_selector_still_stops(self):
        for unsafe_css, label in (("@import url(https://example.invalid/x);\n#socialBattlesBlock { color: red; }\n", "dependency"),
                                  ("#socialBattlesBlock, body { color: red; }\n", "unscoped")):
            with self.subTest(label=label):
                active, claim_head = self.acquisition_branch("claim-" + label, "req-" + label)
                run(self.repo, "switch", "main")
                run(self.repo, "merge", "--ff-only", claim_head)
                current = self._commit_unrelated_css_pair(unsafe_css)
                with self.assertRaisesRegex(FenceRejected, "main changed beyond"):
                    validate_source_publication(
                        self.repo, base_sha=current, head_sha=current, generation=1,
                        target_pr=461, changed={"gameplay-server/src/worker.js"},
                        manifest=active, target_author=SUCCESSOR_AUTHOR,
                    )
                run(self.repo, "switch", "-C", "main", self.base)
        active, claim_head = self.acquisition_branch("claim-diverged", "req-diverged")
        run(self.repo, "switch", "main")
        run(self.repo, "merge", "--ff-only", claim_head)
        good = "#socialBattlesBlock .sb-root { display: grid; }\n"
        other = "#socialBattlesBlock .sb-root { display: flex; }\n"
        current = self._commit_unrelated_css_pair(good, mirror_body=other)
        with self.assertRaisesRegex(FenceRejected, "main changed beyond"):
            validate_source_publication(
                self.repo, base_sha=current, head_sha=current, generation=1,
                target_pr=461, changed={"gameplay-server/src/worker.js"},
                manifest=active, target_author=SUCCESSOR_AUTHOR,
            )

    def test_stale_generation_rejected_against_authoritative_manifest(self):
        active = self.make_active_manifest()
        with self.assertRaisesRegex(FenceRejected, "missing or stale"):
            validate_source_publication(
                self.repo, base_sha=self.base, head_sha=self.source_sha,
                generation=0, target_pr=461, changed={"gameplay-server/src/worker.js"},
                manifest=active, target_author=SUCCESSOR_AUTHOR,
            )

    def test_mixed_scope_rejects_full_changed_path_set(self):
        active, acquisition_head = self.acquisition_branch("claim", "req-1")
        run(self.repo, "switch", "main")
        run(self.repo, "merge", "--ff-only", acquisition_head)
        current = run(self.repo, "rev-parse", "main").stdout.strip()
        run(self.repo, "switch", "-c", "mixed", self.source_sha)
        run(self.repo, "merge", "--no-ff", "main", "-m", "sync")
        p = self.repo / "gameplay-server/src/worker.js"
        p.write_text(p.read_text() + "// allowed\n")
        (self.repo / "README.md").write_text("unrelated piggyback\n")
        run(self.repo, "add", ".")
        run(self.repo, "commit", "-m", "mixed scope")
        head = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        changed = set(run(self.repo, "diff", "--name-only", current, head).stdout.splitlines())
        with self.assertRaisesRegex(FenceRejected, "out-of-scope"):
            validate_source_publication(
                self.repo, base_sha=current, head_sha=head, generation=1,
                target_pr=461, changed=changed, manifest=active, target_author=SUCCESSOR_AUTHOR,
            )

    def test_designated_source_pr_rejects_path_only_piggyback(self):
        active = self.make_active_manifest()
        manifest_file = Path(self.tmp.name) / "active.json"
        manifest_file.write_text(json.dumps(active))
        changed_file = Path(self.tmp.name) / "paths.txt"
        changed_file.write_text("README.md\n")
        event = {"pull_request": {"base": {"sha": self.base}, "head": {"sha": self.source_sha},
                                  "user": github_user("codex-implementer"), "number": 461,
                                  "body": "05B-SOURCE-GENERATION: 1"}}
        from chat05b_source_fence import validate_pull
        with self.assertRaisesRegex(FenceRejected, "authorized write scope"):
            validate_pull(self.repo, event=event, reviews=[],
                          manifest_path=str(manifest_file), proposed_manifest_path=str(manifest_file),
                          changed_path_file=str(changed_file),
                          merged_target={"number": 461, "state": "open", "head": {"sha": self.source_sha}, "user": SUCCESSOR_AUTHOR})

    def test_authorized_write_scope_is_exact_historical_461_set(self):
        self.assertEqual(WRITE_PATHS, frozenset({
            "gameplay-server/CHAT05B_CONTRACT.md",
            "gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql",
            "gameplay-server/src/worker.js",
            "gameplay-server/test/private_api_local_test.mjs",
            "gameplay-server/test/test_chat05a_vote_registry_sql.py",
        }))
        self.assertNotIn("tools/test_validate_orchestration_policy.py", WRITE_PATHS)

    def test_mutable_manifest_is_not_a_stable_read(self):
        self.assertNotIn(MANIFEST_PATH, REQUIRED_STABLE_READS)
        before = stable_snapshot(self.repo, self.base)
        changed = dict(before)
        self.assertEqual(changed, before)

    def test_unknown_commit_is_not_treated_as_authoritative_absence(self):
        with self.assertRaisesRegex(FenceRejected, "commit is unavailable"):
            blob_at(self.repo, "f" * 40, "gameplay-server/CHAT05B_CONTRACT.md")

    def test_absence_on_main_and_original_0011_candidate_are_bound_explicitly(self):
        state = path_state(self.repo, self.base)
        self.assertIsNone(state["gameplay-server/CHAT05B_CONTRACT.md"])
        self.assertIsNone(state["gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql"])
        claim = self.make_claim()
        self.assertIsNotNone(claim["immutable_blobs"]["gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql"])

    def test_owner_review_is_exact_head_authenticated_and_not_self_approval(self):
        review = [make_owner_review("a" * 40, body="05B-TASK-GO: chat05b generation 1")]
        require_owner_review(review, author=github_user("codex-implementer"), head_sha="a" * 40,
                             markers=("05B-TASK-GO: chat05b generation 1",))
        with self.assertRaisesRegex(FenceRejected, "cannot approve"):
            require_owner_review(review, author=github_user(OWNER_LOGIN), head_sha="a" * 40,
                                 markers=("05B-TASK-GO: chat05b generation 1",))
        with self.assertRaisesRegex(FenceRejected, "exact PR HEAD"):
            require_owner_review(review, author=github_user("codex-implementer"), head_sha="b" * 40,
                                 markers=("05B-TASK-GO: chat05b generation 1",))

    def test_owner_review_requires_matching_numeric_identity_and_rejects_owner_aliases(self):
        review = [make_owner_review("a" * 40, body="05B-TASK-GO: chat05b generation 1")]
        markers = ("05B-TASK-GO: chat05b generation 1",)
        require_owner_review(review, author=github_user("codex-implementer"),
                             head_sha="a" * 40, markers=markers)
        with self.assertRaisesRegex(FenceRejected, "identity does not match"):
            require_owner_review(
                [{**review[0], "user": {"id": OWNER_GITHUB_ID + 1, "login": OWNER_LOGIN}}],
                author=github_user("codex-implementer"), head_sha="a" * 40, markers=markers)
        with self.assertRaisesRegex(FenceRejected, "identity does not match"):
            require_owner_review(
                [{**review[0], "user": {"id": OWNER_GITHUB_ID, "login": "different-login"}}],
                author=github_user("codex-implementer"), head_sha="a" * 40, markers=markers)
        with self.assertRaisesRegex(FenceRejected, "cannot approve"):
            require_owner_review(review, author=github_user("raykhalit-sys"),
                                 head_sha="a" * 40, markers=markers)
        with self.assertRaisesRegex(FenceRejected, "cannot approve"):
            require_owner_review(review, author={"id": OWNER_GITHUB_ID, "login": "other-login"},
                                 head_sha="a" * 40, markers=markers)
        with self.assertRaisesRegex(FenceRejected, "valid GitHub author identity"):
            require_owner_review(review, author={"login": "codex-implementer"},
                                 head_sha="a" * 40, markers=markers)

    def test_owner_review_uses_newest_effective_decision_not_input_order(self):
        head = "a" * 40
        markers = ("05B-TASK-GO: chat05b generation 1",)
        old_rejection = make_owner_review(
            head, state="CHANGES_REQUESTED", review_id=10,
            submitted_at="2026-12-08T03:00:00Z")
        fresh_approval = make_owner_review(
            head, body=markers[0], review_id=11,
            submitted_at="2026-12-08T04:00:00Z")
        require_owner_review([fresh_approval, old_rejection],
                             author=github_user("codex-implementer"),
                             head_sha=head, markers=markers)
        for newer, expected in (
            (make_owner_review(head, state="CHANGES_REQUESTED", review_id=12,
                               submitted_at="2026-12-08T05:00:00Z"), "newest owner review"),
            (make_owner_review("b" * 40, body=markers[0], review_id=12,
                               submitted_at="2026-12-08T05:00:00Z"), "newest owner review"),
            (make_owner_review(head, body=markers[0], review_id=12,
                               submitted_at="2026-12-08T05:00:00Z",
                               dismissed_at="2026-12-08T05:05:00Z"), "newest owner review"),
            (make_owner_review(head, body=markers[0], review_id=12,
                               submitted_at="not-a-timestamp"), "provenance/order"),
            (make_owner_review(head, body=markers[0], review_id=11,
                               submitted_at="2026-12-08T05:00:00Z"), "duplicate review ID"),
        ):
            with self.subTest(newer=newer):
                with self.assertRaisesRegex(FenceRejected, expected):
                    require_owner_review([fresh_approval, newer],
                                         author=github_user("codex-implementer"),
                                         head_sha=head, markers=markers)

    def test_conflicting_owner_decisions_at_same_latest_timestamp_fail_closed(self):
        head = "a" * 40
        markers = ("05B-TASK-GO: chat05b generation 1",)
        timestamp = "2026-12-08T05:00:00Z"
        for approval_id, rejection_id, rows in (
            (99, 2, "approval-first"),
            (2, 99, "rejection-first"),
        ):
            approval = make_owner_review(head, body=markers[0], review_id=approval_id,
                                         submitted_at=timestamp)
            rejection = make_owner_review(head, state="CHANGES_REQUESTED",
                                          review_id=rejection_id, submitted_at=timestamp)
            ordered = [approval, rejection] if rows == "approval-first" else [rejection, approval]
            with self.subTest(approval_id=approval_id, order=rows):
                with self.assertRaisesRegex(FenceRejected, "same timestamp conflict"):
                    require_owner_review(ordered, author=github_user("codex-implementer"),
                                         head_sha=head, markers=markers)

        same_decision = [
            make_owner_review(head, body=markers[0], review_id=20,
                              submitted_at=timestamp),
            make_owner_review(head, body=markers[0], review_id=21,
                              submitted_at=timestamp),
        ]
        for ordered in (same_decision, list(reversed(same_decision))):
            require_owner_review(ordered, author=github_user("codex-implementer"),
                                 head_sha=head, markers=markers)

    def test_review_normalization_fails_closed_on_malformed_paginated_rows(self):
        self.assertEqual(normalize_reviews([[{"id": 1}], [{"id": 2}]]),
                         [{"id": 1}, {"id": 2}])
        with self.assertRaisesRegex(FenceRejected, "ambiguous provenance"):
            normalize_reviews([[{"id": 1}, None]])
        with self.assertRaisesRegex(FenceRejected, "review response is malformed"):
            normalize_reviews([[{"id": 1}], {"id": 2}])

    def test_initial_control_bootstrap_is_a_candidate_not_a_reservation(self):
        repo = Path(self.tmp.name) / "bootstrap-repo"
        repo.mkdir()
        run(repo, "init", "-b", "main")
        run(repo, "config", "user.name", "Bootstrap Test")
        run(repo, "config", "user.email", "bootstrap@example.invalid")
        (repo / "README.md").write_text("base\n")
        run(repo, "add", ".")
        run(repo, "commit", "-m", "unfenced base")
        base = run(repo, "rev-parse", "HEAD").stdout.strip()
        run(repo, "switch", "-c", "bootstrap")
        initial = {"schema_version": 1, "scope_id": "chat05b", "historical_claim": "UNKNOWN",
                   "status": "blocked", "generation": 0, "invalidated_generation": None,
                   "reservation": None, "history_request_ids": []}
        (repo / MANIFEST_PATH).parent.mkdir(parents=True, exist_ok=True)
        (repo / MANIFEST_PATH).write_text(json.dumps(initial))
        for p in [".github/workflows/chat05b-source-fence.yml",
                  "tools/chat05b_source_fence.py", "tools/test_chat05b_source_fence.py"]:
            path = repo / p
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("candidate\n")
        run(repo, "add", ".")
        run(repo, "commit", "-m", "bootstrap controls")
        head = run(repo, "rev-parse", "HEAD").stdout.strip()
        manifest_file = Path(self.tmp.name) / "bootstrap-manifest.json"
        manifest_file.write_text(json.dumps(initial))
        paths = Path(self.tmp.name) / "bootstrap-paths.txt"
        paths.write_text("\n".join(sorted(
            set(run(repo, "diff", "--name-only", base, head).stdout.splitlines()))) + "\n")
        event = {"pull_request": {"base": {"sha": base}, "head": {"sha": head},
                                  "user": github_user(OWNER_LOGIN), "number": 903}}
        from chat05b_source_fence import validate_pull
        self.assertEqual(validate_pull(
            repo, event=event, reviews=[], manifest_path=str(manifest_file),
            proposed_manifest_path=str(manifest_file), changed_path_file=str(paths),
        ), "bootstrap-candidate")

    def _make_installed_control_upgrade(self, *, include_workflow=False,
                                        include_manifest=False, test_only=False):
        from chat05b_source_fence import (
            CONTROL_UPGRADE_REVIEW_MARKER, FENCE_CONTROL_PATHS, MANIFEST_PATH,
        )
        installed_branch = "installed-controls"
        run(self.repo, "switch", "-c", installed_branch, "main")
        for path in FENCE_CONTROL_PATHS:
            if path == MANIFEST_PATH:
                continue
            target = self.repo / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text("installed trusted control\n")
        run(self.repo, "add", ".")
        run(self.repo, "commit", "-m", "install fence controls for upgrade fixture")
        installed_base = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        run(self.repo, "switch", "-c", "control-upgrade", installed_base)
        upgrade_paths = ("tools/test_chat05b_source_fence.py",) if test_only else (
            "tools/chat05b_source_fence.py",
            "tools/test_chat05b_source_fence.py",
        )
        for path in upgrade_paths:
            (self.repo / path).write_text("repaired control\n")
        if include_workflow:
            (self.repo / ".github/workflows/chat05b-source-fence.yml").write_text(
                "unapproved workflow mutation\n")
        if include_manifest:
            manifest_path = self.repo / MANIFEST_PATH
            manifest = json.loads(manifest_path.read_text())
            manifest["generation"] += 1
            manifest_path.write_text(json.dumps(manifest, sort_keys=True) + "\n")
        run(self.repo, "add", ".")
        run(self.repo, "commit", "-m", "controlled F1 upgrade fixture")
        head = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        changed = run(self.repo, "diff", "--name-only", installed_base, head).stdout.splitlines()
        paths = Path(self.tmp.name) / "control-upgrade-paths.txt"
        paths.write_text("\n".join(sorted(changed)) + "\n")
        manifest = Path(self.tmp.name) / "control-upgrade-manifest.json"
        manifest.write_text(run(self.repo, "show", f"{installed_base}:{MANIFEST_PATH}").stdout)
        event = {"pull_request": {"base": {"sha": installed_base},
                                  "head": {"sha": head},
                                  "user": github_user("distinct-implementer"),
                                  "number": 907, "body": ""}}
        review = make_owner_review(head, body=CONTROL_UPGRADE_REVIEW_MARKER,
                                   dismissed_at=None)
        return event, review, manifest, paths

    def test_control_upgrade_candidate_requires_fresh_distinct_owner_approval(self):
        from chat05b_source_fence import FenceRejected, validate_pull
        event, review, manifest, paths = self._make_installed_control_upgrade()
        args = {"repo": self.repo, "event": event, "manifest_path": str(manifest),
                "proposed_manifest_path": str(manifest), "changed_path_file": str(paths)}
        self.assertEqual(validate_pull(reviews=[review], **args),
                         "control-upgrade-candidate")
        head = event["pull_request"]["head"]["sha"]
        with self.assertRaisesRegex(FenceRejected, "missing authenticated owner approval"):
            validate_pull(reviews=[], **args)
        with self.assertRaisesRegex(FenceRejected, "exact PR HEAD"):
            validate_pull(reviews=[{**review, "commit_id": "f" * 40}], **args)
        with self.assertRaisesRegex(FenceRejected, "not an active approval"):
            validate_pull(reviews=[{**review, "dismissed_at": "2026-12-05T00:00:00Z"}], **args)
        with self.assertRaisesRegex(FenceRejected, "required task/checkpoint"):
            validate_pull(reviews=[{**review, "body": "05B-CONTROL-UPGRADE: stale"}], **args)
        owner_authored = {**event, "pull_request": {
            **event["pull_request"], "user": github_user("samuray-games")}}
        with self.assertRaisesRegex(FenceRejected, "cannot approve"):
            validate_pull(reviews=[review], **{**args, "event": owner_authored})

    def test_control_upgrade_rejects_workflow_or_manifest_piggyback(self):
        from chat05b_source_fence import FenceRejected, validate_pull
        event, review, manifest, paths = self._make_installed_control_upgrade(
            include_workflow=True)
        with self.assertRaisesRegex(FenceRejected, "validator/control-path modification"):
            validate_pull(self.repo, event=event, reviews=[review],
                          manifest_path=str(manifest), proposed_manifest_path=str(manifest),
                          changed_path_file=str(paths))

    def test_control_upgrade_rejects_manifest_change_mixed_with_validator_test(self):
        from chat05b_source_fence import FenceRejected, MANIFEST_PATH, validate_pull
        event, review, manifest, paths = self._make_installed_control_upgrade(
            include_manifest=True, test_only=True)
        self.assertEqual(set(paths.read_text().splitlines()), {
            MANIFEST_PATH, "tools/test_chat05b_source_fence.py",
        })
        with self.assertRaisesRegex(FenceRejected,
                                    "manifest transition must be the complete PR diff"):
            validate_pull(self.repo, event=event, reviews=[review],
                          manifest_path=str(manifest), proposed_manifest_path=str(manifest),
                          changed_path_file=str(paths))

    def test_unrelated_pr_is_classified_without_reservation(self):
        run(self.repo, "switch", "-c", "unrelated", "main")
        (self.repo / "README.md").write_text("normal unrelated change\n")
        run(self.repo, "add", "README.md")
        run(self.repo, "commit", "-m", "unrelated")
        head = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        base_manifest = self.repo / "base-manifest.json"
        base_manifest.write_text(json.dumps(self.main_manifest))
        changed_file = self.repo / "changed.txt"
        changed_file.write_text("README.md\n")
        from chat05b_source_fence import validate_pull
        event_file = self.repo / "event.json"
        event_file.write_text(json.dumps({"pull_request": {
            "base": {"sha": self.base}, "head": {"sha": head}, "user": github_user("author"),
            "number": 900, "body": "",
        }}))
        self.assertEqual(validate_pull(
            self.repo, event=json.loads(event_file.read_text()), reviews=[],
            manifest_path=str(base_manifest), proposed_manifest_path=str(base_manifest),
            changed_path_file=str(changed_file),
        ), "unrelated")

    def test_expiry_blocks_publication_without_releasing_generation(self):
        active = self.make_active_manifest()
        active["reservation"]["expires_at"] = int(time.time()) - 1
        with self.assertRaisesRegex(FenceRejected, "expired; invalidate"):
            validate_source_publication(
                self.repo, base_sha=self.base, head_sha=self.source_sha,
                generation=1, target_pr=461, changed={"gameplay-server/src/worker.js"},
                manifest=active, target_author=SUCCESSOR_AUTHOR,
            )
        self.assertEqual(active["status"], "active")

    def test_stale_source_branch_fails_post_reservation_base_binding(self):
        active, acquisition_head = self.acquisition_branch("claim", "req-1")
        run(self.repo, "switch", "main")
        run(self.repo, "merge", "--ff-only", acquisition_head)
        current_base = run(self.repo, "rev-parse", "main").stdout.strip()
        # The old source SHA is pinned, but its branch has not incorporated the
        # reservation commit. A stale source head cannot publish.
        with self.assertRaisesRegex(FenceRejected, "stale; update"):
            validate_source_publication(
                self.repo, base_sha=current_base, head_sha=self.source_sha,
                generation=1, target_pr=461,
                changed={"gameplay-server/CHAT05B_CONTRACT.md",
                         "gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql"},
                manifest=active, target_author=SUCCESSOR_AUTHOR,
            )

    def test_completion_invalidates_generation_only_after_source_is_in_main(self):
        active, acquisition_head = self.acquisition_branch("claim", "req-1")
        run(self.repo, "switch", "main")
        run(self.repo, "merge", "--ff-only", acquisition_head)
        current_base = run(self.repo, "rev-parse", "main").stdout.strip()
        run(self.repo, "switch", "-c", "source-publication", self.source_sha)
        run(self.repo, "merge", "--no-ff", "main", "-m", "sync reservation")
        worker = self.repo / "gameplay-server/src/worker.js"
        worker.write_text(worker.read_text() + "// source\n")
        run(self.repo, "add", "gameplay-server/src/worker.js")
        run(self.repo, "commit", "-m", "source")
        published = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        run(self.repo, "switch", "main")
        run(self.repo, "merge", "--no-ff", published, "-m", "merge source PR")
        main_after_publish = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        completed = {**active, "status": "completed", "generation": 2,
                     "invalidated_generation": 1, "published_head_sha": published}
        run(self.repo, "switch", "-c", "completion", "main")
        (self.repo / MANIFEST_PATH).write_text(json.dumps(completed, sort_keys=True) + "\n")
        run(self.repo, "add", MANIFEST_PATH)
        run(self.repo, "commit", "-m", "complete generation")
        completion_head = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        validate_transition(active, completed, changed={MANIFEST_PATH}, repo=self.repo,
                            base_sha=main_after_publish, head_sha=completion_head)
        manifest_file = Path(self.tmp.name) / "active-manifest.json"
        manifest_file.write_text(json.dumps(active))
        proposed_file = Path(self.tmp.name) / "completed-manifest.json"
        proposed_file.write_text(json.dumps(completed))
        path_file = Path(self.tmp.name) / "complete-paths.txt"
        path_file.write_text(MANIFEST_PATH + "\n")
        event = {"pull_request": {"base": {"sha": main_after_publish},
                                  "head": {"sha": completion_head},
                                  "user": github_user("codex-integrator"), "number": 902}}
        review = make_owner_review(completion_head, body="05B-COMPLETE: req-1")
        from chat05b_source_fence import validate_pull
        self.assertEqual(validate_pull(
            self.repo, event=event, reviews=[review], manifest_path=str(manifest_file),
            proposed_manifest_path=str(proposed_file), changed_path_file=str(path_file),
            merged_target={"number": 461, "merged": True, "merge_commit_sha": main_after_publish,
                           "head": {"sha": published}},
        ), "manifest")
        self.assertTrue(blob_at(self.repo, published, next(iter(IMMUTABLE_PATHS))))

    def test_trusted_validator_modification_fails_closed(self):
        run(self.repo, "switch", "-c", "install-control", "main")
        control = self.repo / ".github/workflows/chat05b-source-fence.yml"
        control.parent.mkdir(parents=True, exist_ok=True)
        control.write_text("name: trusted-base-validator\n")
        run(self.repo, "add", str(control.relative_to(self.repo)))
        run(self.repo, "commit", "-m", "install fence control")
        trusted_base = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        run(self.repo, "switch", "-c", "modify-validator")
        control.write_text("name: modified-validator\n")
        run(self.repo, "add", str(control.relative_to(self.repo)))
        run(self.repo, "commit", "-m", "attempt validator change")
        head = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        manifest = Path(self.tmp.name) / "base-manifest.json"
        manifest.write_text(json.dumps(self.main_manifest))
        paths = Path(self.tmp.name) / "paths.txt"
        paths.write_text(".github/workflows/chat05b-source-fence.yml\n")
        from chat05b_source_fence import validate_pull
        event = {"pull_request": {"base": {"sha": trusted_base}, "head": {"sha": head},
                                  "user": github_user("contributor"), "number": 901, "body": ""}}
        with self.assertRaisesRegex(FenceRejected, "fail-closed"):
            validate_pull(self.repo, event=event, reviews=[], manifest_path=str(manifest),
                          proposed_manifest_path=str(manifest), changed_path_file=str(paths))

    def test_cli_rejects_incomplete_changed_path_evidence(self):
        run(self.repo, "switch", "-c", "unrelated", "main")
        (self.repo / "README.md").write_text("one file\n")
        run(self.repo, "add", "README.md")
        run(self.repo, "commit", "-m", "unrelated")
        head = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        tmp = Path(self.tmp.name)
        event = tmp / "event.json"
        event.write_text(json.dumps({"pull_request": {
            "base": {"sha": self.base}, "head": {"sha": head},
            "user": github_user("contributor"), "number": 999, "body": "",
        }}))
        reviews = tmp / "reviews.json"
        reviews.write_text("[]")
        manifest = tmp / "manifest.json"
        manifest.write_text(json.dumps(self.main_manifest))
        changed = tmp / "changed.txt"
        changed.write_text("\n")
        script = Path(__file__).with_name("chat05b_source_fence.py")
        cmd = ["python3", str(script), "--repo", str(self.repo), "--event", str(event),
               "--reviews", str(reviews), "--manifest", str(manifest),
               "--changed-paths", str(changed), "--base-sha", self.base,
               "--head-sha", head]
        result = subprocess.run(cmd, text=True, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("complete Git diff", result.stderr)

    def test_migration_0011_is_never_rewritten_when_main_contains_it(self):
        active = self.make_active_manifest()
        current = self.source_sha
        # Move the immutable candidate into main to model a prior accepted publication.
        with self.assertRaisesRegex(FenceRejected, "main changed beyond"):
            validate_source_publication(
                self.repo, base_sha=current, head_sha=current, generation=1,
                target_pr=461, changed=set(IMMUTABLE_PATHS), manifest=active, target_author=SUCCESSOR_AUTHOR,
            )

    def test_reservation_rejects_arbitrary_0011_candidate_bytes(self):
        migration = "gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql"
        self.assertEqual(IMMUTABLE_BLOB_SHA[migration], "2079bebb53132bdcacc7c0dee308147db8563c83")
        self.assertEqual(blob_at(self.repo, self.source_sha, migration), IMMUTABLE_BLOB_SHA[migration])
        run(self.repo, "switch", "-c", "tampered-source", self.base)
        path = self.repo / migration
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("-- attacker-selected migration\n")
        run(self.repo, "add", migration)
        run(self.repo, "commit", "-m", "tampered migration candidate")
        source = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        claim = self.make_claim("req-tampered")
        claim["source_sha"] = source
        claim["source_path_state"] = path_state(self.repo, source)
        claim["immutable_blobs"] = {migration: blob_at(self.repo, source, migration)}
        proposed = self.make_active_manifest(claim)
        with self.assertRaisesRegex(FenceRejected, "historically approved|approved immutable"):
            validate_transition(self.main_manifest, proposed, changed={MANIFEST_PATH},
                                repo=self.repo, base_sha=self.base, head_sha=self.base)

    def test_workflow_does_not_execute_untrusted_pull_request_review_definition(self):
        workflow = Path(__file__).resolve().parents[1] / ".github/workflows/chat05b-source-fence.yml"
        text = workflow.read_text(encoding="utf-8")
        trigger_block = text.split("\non:\n", 1)[1].split("\n\n", 1)[0]
        triggers = [line.strip() for line in trigger_block.splitlines()
                    if line.startswith("  ") and not line.startswith("   ")]
        self.assertEqual(triggers, ["workflow_dispatch:"])
        self.assertNotIn("pull_request_target:", text)
        self.assertNotIn("pull_request_review:", text)
        self.assertIn('[[ "$GITHUB_REF" == "refs/heads/main" ]] || fail', text)
        self.assertIn("ref: ${{ github.sha }}", text)

    def test_general_policy_paths_do_not_depend_on_the_fence(self):
        self.assertNotIn("ORCHESTRATION.md", CONTROL_PATHS)
        self.assertNotIn(".github/workflows/orchestration-policy.yml", CONTROL_PATHS)
        self.assertNotIn("tools/test_validate_orchestration_policy.py", CONTROL_PATHS)

        run(self.repo, "switch", "-c", "install-controls", self.base)
        for rel, body in {
            ".github/workflows/chat05b-source-fence.yml": "trusted base workflow\n",
            "tools/chat05b_source_fence.py": "trusted base validator\n",
            "tools/test_chat05b_source_fence.py": "trusted base tests\n",
        }.items():
            path = self.repo / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(body)
        run(self.repo, "add", ".")
        run(self.repo, "commit", "-m", "install trusted fence controls")
        trusted_base = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        run(self.repo, "switch", "-c", "unrelated-policy-fix")
        (self.repo / "ORCHESTRATION.md").write_text("unrelated policy correction\n")
        run(self.repo, "add", "ORCHESTRATION.md")
        run(self.repo, "commit", "-m", "edit unrelated policy")
        head = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        from chat05b_source_fence import validate_pull
        manifest_file = Path(self.tmp.name) / "policy-manifest.json"
        manifest_file.write_text(json.dumps(self.main_manifest, sort_keys=True) + "\n")
        policy_paths = Path(self.tmp.name) / "policy-paths.txt"
        policy_paths.write_text("ORCHESTRATION.md\n")
        self.assertEqual(validate_pull(
            self.repo,
            event={"pull_request": {"base": {"sha": trusted_base},
                                    "head": {"sha": head}, "user": github_user("contributor"),
                                    "number": 904, "body": ""}},
            reviews=[], manifest_path=str(manifest_file),
            proposed_manifest_path=str(manifest_file),
            changed_path_file=str(policy_paths),
        ), "unrelated")

    def test_release_request_requires_completed_exact_generation_and_head(self):
        completed = self.make_completed_manifest()
        pending = self.make_release_pending_manifest(completed)
        validate_transition(completed, pending, changed={MANIFEST_PATH}, repo=self.repo,
                            base_sha=self.base, head_sha=self.source_sha)

        with self.assertRaises(FenceRejected):
            validate_transition(self.make_active_manifest(), pending, changed={MANIFEST_PATH},
                                repo=self.repo, base_sha=self.base, head_sha=self.source_sha)

        stale = self.make_release_pending_manifest(completed)
        stale["generation"] += 1
        stale["release"]["generation"] += 1
        with self.assertRaisesRegex(FenceRejected, "exactly one generation"):
            validate_transition(completed, stale, changed={MANIFEST_PATH}, repo=self.repo,
                                base_sha=self.base, head_sha=self.source_sha)

        wrong_head = self.make_release_pending_manifest(completed)
        wrong_head["release"]["published_head_sha"] = "f" * 40
        with self.assertRaisesRegex(FenceRejected, "release source head differs"):
            validate_transition(completed, wrong_head, changed={MANIFEST_PATH}, repo=self.repo,
                                base_sha=self.base, head_sha=self.source_sha)

    def test_release_approval_is_separate_and_preserves_completion(self):
        pending = self.make_release_pending_manifest()
        released = self.make_released_manifest(pending)
        validate_transition(pending, released, changed={MANIFEST_PATH}, repo=self.repo,
                            base_sha=self.base, head_sha=self.source_sha)

        self_approval = self.make_released_manifest(
            pending, approval_id=pending["release"]["decision_id"])
        with self.assertRaisesRegex(FenceRejected, "distinct"):
            validate_transition(pending, self_approval, changed={MANIFEST_PATH}, repo=self.repo,
                                base_sha=self.base, head_sha=self.source_sha)

        changed_completion = self.make_released_manifest(pending)
        changed_completion["published_head_sha"] = "e" * 40
        changed_completion["release"]["published_head_sha"] = "e" * 40
        with self.assertRaisesRegex(FenceRejected, "exact completion evidence"):
            validate_transition(pending, changed_completion, changed={MANIFEST_PATH},
                                repo=self.repo, base_sha=self.base, head_sha=self.source_sha)

        unknown = {**released, "status": "mystery"}
        from chat05b_source_fence import validate_shape
        with self.assertRaisesRegex(FenceRejected, "invalid reservation status"):
            validate_shape(unknown)

    def test_release_transitions_require_exact_owner_reviews_without_self_approval(self):
        completed = self.make_completed_manifest()
        base_sha = self.repo_manifest_commit(completed, "synthetic exact completed base")
        pending = self.make_release_pending_manifest(completed)
        pending_head = self.repo_manifest_commit(pending, "request release")
        base_file = Path(self.tmp.name) / "completed.json"
        proposed_file = Path(self.tmp.name) / "pending.json"
        paths_file = Path(self.tmp.name) / "pending-paths.txt"
        base_file.write_text(json.dumps(completed, sort_keys=True) + "\n")
        proposed_file.write_text(json.dumps(pending, sort_keys=True) + "\n")
        paths_file.write_text(MANIFEST_PATH + "\n")
        from chat05b_source_fence import validate_pull
        event = {"pull_request": {"base": {"sha": base_sha}, "head": {"sha": pending_head},
                                  "user": github_user("codex-implementer"), "number": 905,
                                  "body": ""}}
        release = pending["release"]
        markers = (f"05B-RELEASE-REQUEST: {release['decision_id']}\n"
                   f"05B-RELEASE-COMPLETION: {release['published_head_sha']}")
        review = make_owner_review(pending_head, body=markers)
        self.assertEqual(validate_pull(
            self.repo, event=event, reviews=[review], manifest_path=str(base_file),
            proposed_manifest_path=str(proposed_file), changed_path_file=str(paths_file),
        ), "manifest")
        with self.assertRaisesRegex(FenceRejected, "cannot approve"):
            validate_pull(
                self.repo,
                event={"pull_request": {**event["pull_request"],
                                        "user": github_user(OWNER_LOGIN)}},
                reviews=[review], manifest_path=str(base_file),
                proposed_manifest_path=str(proposed_file), changed_path_file=str(paths_file),
            )
        stale_review = {**review, "commit_id": "f" * 40}
        with self.assertRaisesRegex(FenceRejected, "exact PR HEAD"):
            validate_pull(self.repo, event=event, reviews=[stale_review],
                          manifest_path=str(base_file), proposed_manifest_path=str(proposed_file),
                          changed_path_file=str(paths_file))

        run(self.repo, "switch", "main")
        run(self.repo, "merge", "--ff-only", pending_head)
        pending_base = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        released = self.make_released_manifest(pending)
        released_head = self.repo_manifest_commit(released, "approve release")
        pending_file = Path(self.tmp.name) / "pending-base.json"
        released_file = Path(self.tmp.name) / "released.json"
        pending_file.write_text(json.dumps(pending, sort_keys=True) + "\n")
        released_file.write_text(json.dumps(released, sort_keys=True) + "\n")
        approval_markers = (f"05B-RELEASE-APPROVED: {released['release']['approval_id']}\n"
                            f"05B-RELEASE-REQUEST: {release['decision_id']}\n"
                            f"05B-RELEASE-COMPLETION: {release['published_head_sha']}")
        approval = make_owner_review(released_head, body=approval_markers, review_id=2)
        self.assertEqual(validate_pull(
            self.repo,
            event={"pull_request": {"base": {"sha": pending_base},
                                    "head": {"sha": released_head},
                                    "user": github_user("codex-implementer"),
                                    "number": 906, "body": ""}},
            reviews=[approval], manifest_path=str(pending_file),
            proposed_manifest_path=str(released_file), changed_path_file=str(paths_file),
        ), "manifest")

    def repo_manifest_commit(self, manifest, message):
        path = self.repo / MANIFEST_PATH
        path.write_text(json.dumps(manifest, sort_keys=True) + "\n")
        run(self.repo, "add", MANIFEST_PATH)
        run(self.repo, "commit", "-m", message)
        return run(self.repo, "rev-parse", "HEAD").stdout.strip()

    def test_released_routing_never_reopens_original_461_or_mutates_0011(self):
        released = self.make_released_manifest()
        validate_source_publication(
            self.repo, base_sha=self.base, head_sha=self.source_sha, generation=None,
            target_pr=902, changed={"gameplay-server/src/worker.js"}, manifest=released,
        )
        with self.assertRaisesRegex(FenceRejected, "original reserved PR"):
            validate_source_publication(
                self.repo, base_sha=self.base, head_sha=self.source_sha, generation=None,
                target_pr=461, changed={"gameplay-server/src/worker.js"}, manifest=released,
            )
        with self.assertRaisesRegex(FenceRejected, "immutable migration 0011"):
            validate_source_publication(
                self.repo, base_sha=self.base, head_sha=self.source_sha, generation=None,
                target_pr=902, changed=set(IMMUTABLE_PATHS), manifest=released,
            )


if __name__ == "__main__":
    unittest.main()

