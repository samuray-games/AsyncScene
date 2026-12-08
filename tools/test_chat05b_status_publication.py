"""Offline tests for the disabled exact-PR-head check publication candidate."""
from __future__ import annotations

import json
from pathlib import Path
import re
import textwrap
import unittest
from types import SimpleNamespace

WORKFLOW_PATH = Path(__file__).resolve().parents[1] / ".github/workflows/chat05b-source-fence.yml"
STEP_MARKER = "      - name: Publish inactive exact-head check candidate"
BASE_SHA = "a" * 40
HEAD_SHA = "b" * 40
REPOSITORY = "samuray-games/AsyncScene"


def load_candidate(workflow: str) -> dict[str, object]:
    start = workflow.find(STEP_MARKER)
    if start < 0:
        raise AssertionError("inactive publication candidate step is missing")
    run_marker = "        run: |\n"
    run_start = workflow.find(run_marker, start)
    if run_start < 0:
        raise AssertionError("candidate run block is missing")
    body_start = run_start + len(run_marker)
    launcher_end = workflow.find(chr(10), body_start)
    if workflow[body_start:launcher_end].strip() != "python3 - <<'PY'":
        raise AssertionError("candidate Python heredoc is missing")
    body_start = launcher_end + 1
    end_marker = "          PY\n"
    body_end = workflow.find(end_marker, body_start)
    if body_end < 0:
        raise AssertionError("candidate heredoc is not closed")
    script = textwrap.dedent(workflow[body_start:body_end])
    namespace: dict[str, object] = {"__name__": "offline_candidate_test"}
    exec(compile(script, "<workflow-publication-candidate>", "exec"), namespace)
    return namespace


def valid_pull_request() -> dict[str, object]:
    return {
        "state": "open",
        "base": {
            "ref": "main",
            "sha": BASE_SHA,
            "repo": {"full_name": REPOSITORY},
        },
        "head": {
            "sha": HEAD_SHA,
            "repo": {"full_name": REPOSITORY},
        },
    }


def candidate_request(candidate: dict[str, object], **overrides: object) -> dict[str, str]:
    values: dict[str, object] = {
        "repository": REPOSITORY,
        "workflow_ref": "refs/heads/main",
        "workflow_sha": BASE_SHA,
        "pr_number": "556",
        "expected_head_sha": HEAD_SHA,
        "expected_base_sha": BASE_SHA,
        "validator_outcome": "success",
        "final_recheck_outcome": "success",
        "live_main_sha": BASE_SHA,
        "pull_request": valid_pull_request(),
    }
    values.update(overrides)
    return candidate["build_check_request"](**values)  # type: ignore[operator,return-value]


class ExactStatusPublicationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.workflow = WORKFLOW_PATH.read_text(encoding="utf-8")
        cls.candidate = load_candidate(cls.workflow)

    def test_publication_is_manual_only_and_unconditionally_inactive(self) -> None:
        trigger_block = self.workflow.split("\npermissions:", 1)[0]
        self.assertIn("workflow_dispatch:", trigger_block)
        self.assertNotIn("pull_request:", trigger_block)
        permissions = self.workflow.split("\npermissions:\n", 1)[1].split("\njobs:", 1)[0]
        self.assertIn("contents: read", permissions)
        self.assertIn("pull-requests: read", permissions)
        self.assertNotIn("checks:", permissions)
        step = self.workflow[self.workflow.index(STEP_MARKER):]
        self.assertIn(
            "if: ${{ false && steps.chat05b_validation.outcome == 'success' "
            "&& steps.final_ref_recheck.outcome == 'success' }}",
            step,
        )
        self.assertIn("checks:write", step)

    def test_trusted_validator_never_checks_out_or_executes_pr_code(self) -> None:
        self.assertIn("ref: ${{ github.sha }}", self.workflow)
        self.assertIn("python3 tools/chat05b_source_fence.py", self.workflow)
        self.assertIn("git fetch --no-tags origin", self.workflow)
        self.assertNotRegex(self.workflow, r"git\s+checkout\s+.*EXPECTED_HEAD_SHA")
        self.assertNotRegex(self.workflow, r"python3?\s+.*EXPECTED_HEAD_SHA")

    def test_positive_result_is_bound_to_exact_expected_pr_head(self) -> None:
        request = candidate_request(self.candidate)
        self.assertEqual(
            request,
            {
                "name": "chat05b-source-fence",
                "head_sha": HEAD_SHA,
                "status": "completed",
                "conclusion": "success",
            },
        )

    def test_wrong_refs_or_failed_validation_fail_closed(self) -> None:
        cases = [
            {"repository": "attacker/fork"},
            {"workflow_ref": "refs/heads/attacker"},
            {"workflow_sha": "c" * 40},
            {"live_main_sha": "c" * 40},
            {"expected_head_sha": "not-a-sha"},
            {"validator_outcome": "failure"},
            {"validator_outcome": "skipped"},
            {"final_recheck_outcome": "failure"},
            {"pr_number": "0"},
            {"pull_request": {**valid_pull_request(), "state": "closed"}},
            {"pull_request": {**valid_pull_request(), "head": {
                "sha": "c" * 40, "repo": {"full_name": REPOSITORY},
            }}},
            {"pull_request": {**valid_pull_request(), "base": {
                "ref": "main", "sha": "c" * 40, "repo": {"full_name": REPOSITORY},
            }}},
            {"pull_request": {**valid_pull_request(), "head": {
                "sha": HEAD_SHA, "repo": {"full_name": "attacker/fork"},
            }}},
        ]
        for overrides in cases:
            with self.subTest(overrides=overrides), self.assertRaises(ValueError):
                candidate_request(self.candidate, **overrides)

    def test_post_uses_exact_head_and_checks_github_readback(self) -> None:
        request = candidate_request(self.candidate)
        calls: list[list[str]] = []

        def fake_runner(command: list[str], **kwargs: object) -> SimpleNamespace:
            calls.append(command)
            return SimpleNamespace(stdout=json.dumps({
                "id": 123,
                **request,
            }))

        result = self.candidate["publish_check"](REPOSITORY, request, runner=fake_runner)  # type: ignore[operator]
        self.assertEqual(result["head_sha"], HEAD_SHA)  # type: ignore[index]
        self.assertIn(f"head_sha={HEAD_SHA}", calls[0])
        self.assertIn("conclusion=success", calls[0])

    def test_post_response_for_another_head_is_rejected(self) -> None:
        request = candidate_request(self.candidate)

        def fake_runner(command: list[str], **kwargs: object) -> SimpleNamespace:
            return SimpleNamespace(stdout=json.dumps({
                "id": 123,
                **request,
                "head_sha": "c" * 40,
            }))

        with self.assertRaises(ValueError):
            self.candidate["publish_check"](REPOSITORY, request, runner=fake_runner)  # type: ignore[operator]


if __name__ == "__main__":
    unittest.main()
