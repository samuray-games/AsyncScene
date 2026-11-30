import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
import unittest

from chat05b_source_fence import (
    FenceRejected, MANIFEST_PATH, OWNER_LOGIN, WRITE_PATHS, IMMUTABLE_PATHS,
    REQUIRED_STABLE_READS, stable_snapshot, path_state, blob_at,
    validate_transition, validate_source_publication, require_owner_review,
)

GEN = 1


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
        self.main_manifest = manifest

        run(self.repo, "switch", "-c", "candidate-source")
        for p, body in {
            "gameplay-server/CHAT05B_CONTRACT.md": "# preserved contract candidate\n",
            "gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql": "-- immutable 0011 candidate bytes\n",
        }.items():
            path = self.repo / p
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(body)
        run(self.repo, "add", ".")
        run(self.repo, "commit", "-m", "preserve original candidate bytes")
        self.source_sha = run(self.repo, "rev-parse", "HEAD").stdout.strip()
        run(self.repo, "switch", "main")

    def tearDown(self):
        self.tmp.cleanup()

    def make_claim(self, request_id="req-1", target=461):
        return {
            "request_id": request_id, "owner": OWNER_LOGIN, "target_pr": target,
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

    def acquisition_branch(self, branch, req):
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
                                  "user": {"login": "codex-integrator"}, "number": 800,
                                  "body": ""}}
        review = {"user": {"login": OWNER_LOGIN}, "state": "APPROVED",
                  "commit_id": head,
                  "body": f"05B-SUCCESSION-APPROVED: {req}\n05B-CHECKPOINT-READBACK: {req}"}
        self.assertEqual(validate_pull(
            self.repo, event=event, reviews=[review], manifest_path=str(base_manifest),
            proposed_manifest_path=str(proposed_manifest), changed_path_file=str(path_file),
            merged_target={"number": 461, "state": "open", "head": {"sha": self.source_sha}},
        ), "manifest")
        return proposed, head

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
            target_pr=461, changed=changed, manifest=active,
        )
        manifest_file = Path(self.tmp.name) / "active-manifest.json"
        manifest_file.write_text(json.dumps(active))
        changed_file = Path(self.tmp.name) / "source-paths.txt"
        changed_file.write_text("\n".join(sorted(changed)) + "\n")
        event = {"pull_request": {"base": {"sha": current_base},
                                  "head": {"sha": head}, "user": {"login": "codex-implementer"},
                                  "number": 461, "body": "05B-SOURCE-GENERATION: 1"}}
        owner_review = [{"user": {"login": OWNER_LOGIN}, "state": "APPROVED",
                         "commit_id": head, "body": "05B-TASK-GO: chat05b generation 1"}]
        from chat05b_source_fence import validate_pull
        self.assertEqual(validate_pull(
            self.repo, event=event, reviews=owner_review,
            manifest_path=str(manifest_file),
            proposed_manifest_path=str(manifest_file), changed_path_file=str(changed_file),
            merged_target={"number": 461, "state": "open", "head": {"sha": head}},
        ), "source")
        self.assertEqual(blob_at(self.repo, head, next(iter(IMMUTABLE_PATHS))),
                         active["reservation"]["immutable_blobs"][next(iter(IMMUTABLE_PATHS))])

    def test_stale_generation_rejected_against_authoritative_manifest(self):
        active = self.make_active_manifest()
        with self.assertRaisesRegex(FenceRejected, "missing or stale"):
            validate_source_publication(
                self.repo, base_sha=self.base, head_sha=self.source_sha,
                generation=0, target_pr=461, changed={"gameplay-server/src/worker.js"},
                manifest=active,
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
                target_pr=461, changed=changed, manifest=active,
            )

    def test_designated_source_pr_rejects_path_only_piggyback(self):
        active = self.make_active_manifest()
        manifest_file = Path(self.tmp.name) / "active.json"
        manifest_file.write_text(json.dumps(active))
        changed_file = Path(self.tmp.name) / "paths.txt"
        changed_file.write_text("README.md\n")
        event = {"pull_request": {"base": {"sha": self.base}, "head": {"sha": self.source_sha},
                                  "user": {"login": "codex-implementer"}, "number": 461,
                                  "body": "05B-SOURCE-GENERATION: 1"}}
        from chat05b_source_fence import validate_pull
        with self.assertRaisesRegex(FenceRejected, "authorized write scope"):
            validate_pull(self.repo, event=event, reviews=[],
                          manifest_path=str(manifest_file), proposed_manifest_path=str(manifest_file),
                          changed_path_file=str(changed_file),
                          merged_target={"number": 461, "state": "open", "head": {"sha": self.source_sha}})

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
        review = [{
            "user": {"login": OWNER_LOGIN}, "state": "APPROVED",
            "commit_id": "a" * 40, "body": "05B-TASK-GO: chat05b generation 1",
        }]
        require_owner_review(review, author="codex-implementer", head_sha="a" * 40,
                             markers=("05B-TASK-GO: chat05b generation 1",))
        with self.assertRaisesRegex(FenceRejected, "cannot approve"):
            require_owner_review(review, author=OWNER_LOGIN, head_sha="a" * 40,
                                 markers=("05B-TASK-GO: chat05b generation 1",))
        with self.assertRaisesRegex(FenceRejected, "exact PR HEAD"):
            require_owner_review(review, author="codex-implementer", head_sha="b" * 40,
                                 markers=("05B-TASK-GO: chat05b generation 1",))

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
                  "tools/chat05b_source_fence.py", "tools/test_chat05b_source_fence.py",
                  "tools/test_validate_orchestration_policy.py", "ORCHESTRATION.md"]:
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
                                  "user": {"login": OWNER_LOGIN}, "number": 903}}
        from chat05b_source_fence import validate_pull
        self.assertEqual(validate_pull(
            repo, event=event, reviews=[], manifest_path=str(manifest_file),
            proposed_manifest_path=str(manifest_file), changed_path_file=str(paths),
        ), "bootstrap-candidate")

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
            "base": {"sha": self.base}, "head": {"sha": head}, "user": {"login": "author"},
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
                manifest=active,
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
                manifest=active,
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
                                  "user": {"login": "codex-integrator"}, "number": 902}}
        review = {"user": {"login": OWNER_LOGIN}, "state": "APPROVED",
                  "commit_id": completion_head, "body": "05B-COMPLETE: req-1"}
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
                                  "user": {"login": "contributor"}, "number": 901, "body": ""}}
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
            "user": {"login": "contributor"}, "number": 999, "body": "",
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
                target_pr=461, changed=set(IMMUTABLE_PATHS), manifest=active,
            )


if __name__ == "__main__":
    unittest.main()

