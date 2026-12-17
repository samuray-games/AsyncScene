#!/usr/bin/env python3
"""Static and negative tests for the Claude subagent roles and PreToolUse guard.

These tests only feed synthetic hook JSON to the guard on stdin. Denied
commands are never executed, and nothing contacts a remote resource.
"""

from __future__ import annotations

import hashlib
import json
import re
import subprocess
import tempfile
import time
import unittest
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
AGENTS = ROOT / ".claude" / "agents"
GUARD = ROOT / ".claude" / "hooks" / "subagent-guard.mjs"
SETTINGS = ROOT / ".claude" / "settings.json"

# Owner-approved matrix (Notion R319).
APPROVED = {
    "explorer": ("claude-haiku-5-5", "low"),
    "researcher": ("claude-sonnet-5-5", "medium"),
    "tester": ("claude-sonnet-5-5", "medium"),
    "reviewer": ("claude-opus-5-5", "medium"),
    "critical-reviewer": ("claude-opus-5-5", "high"),
}
READ_ONLY_ROLES = ("explorer", "researcher", "reviewer", "critical-reviewer")
# Tools that write, execute, delegate, load more tools or reach other sessions.
NEVER_FOR_READERS = {
    "Bash", "Write", "Edit", "NotebookEdit", "Agent", "Task", "Skill", "ToolSearch",
    "SendMessage", "TaskCreate", "TaskUpdate", "TaskStop", "CronCreate", "CronDelete",
    "EnterWorktree", "ExitWorktree", "Artifact", "ArtifactData", "ArtifactComments",
    "PushNotification", "SendUserFile", "Monitor",
}
READ_MCP = re.compile(
    r"^mcp__github__(get_[a-z_]+|list_[a-z_]+|pull_request_read|issue_read)$"
)
WRITE_MCP_SAMPLES = [
    "mcp__github__create_pull_request", "mcp__github__merge_pull_request",
    "mcp__github__push_files", "mcp__github__create_or_update_file",
    "mcp__github__delete_file", "mcp__github__actions_run_trigger",
    "mcp__github__add_issue_comment", "mcp__github__pull_request_review_write",
    "mcp__Notion__notion-update-page", "mcp__Notion__notion-create-pages",
    "mcp__claude-code-remote__create_session", "mcp__claude-code-remote__update_environment",
    "mcp__Claude_Docs__update", "mcp__Google_Drive__create_file",
]


def frontmatter(path: Path) -> dict[str, str]:
    text = path.read_text(encoding="utf-8")
    match = re.match(r"^---\n(.*?)\n---\n", text, re.S)
    if not match:
        raise AssertionError(f"no frontmatter: {path}")
    fields: dict[str, str] = {}
    for line in match.group(1).splitlines():
        key, _, value = line.partition(":")
        fields[key.strip()] = value.strip()
    return fields


def tool_list(fields: dict[str, str]) -> list[str]:
    return [t.strip() for t in fields.get("tools", "").split(",") if t.strip()]


def run_guard(payload: object | str) -> subprocess.CompletedProcess[str]:
    data = payload if isinstance(payload, str) else json.dumps(payload)
    return subprocess.run(
        ["node", str(GUARD)], input=data, capture_output=True, text=True, timeout=20, check=False
    )


def guard_role_tools() -> dict[str, list[str]]:
    out = subprocess.run(
        ["node", str(GUARD), "--print-role-tools"], capture_output=True, text=True, timeout=20, check=True
    )
    return json.loads(out.stdout)["roles"]


def guard_harness_return_tools() -> list[str]:
    out = subprocess.run(
        ["node", str(GUARD), "--print-role-tools"], capture_output=True, text=True, timeout=20, check=True
    )
    return json.loads(out.stdout)["harnessReturn"]


class AgentDefinitionTests(unittest.TestCase):
    def test_exact_role_set_and_names(self) -> None:
        files = sorted(p.stem for p in AGENTS.glob("*.md"))
        self.assertEqual(files, sorted(APPROVED))
        for role in APPROVED:
            self.assertEqual(frontmatter(AGENTS / f"{role}.md")["name"], role)

    def test_models_and_effort_match_owner_matrix(self) -> None:
        for role, (model, effort) in APPROVED.items():
            fields = frontmatter(AGENTS / f"{role}.md")
            self.assertEqual(fields.get("model"), model, role)
            self.assertEqual(fields.get("effort"), effort, role)

    def test_every_role_has_explicit_allowlist_and_no_escalation_fields(self) -> None:
        for role in APPROVED:
            fields = frontmatter(AGENTS / f"{role}.md")
            self.assertTrue(tool_list(fields), f"{role} must not inherit all tools")
            for forbidden in ("mcpServers", "hooks", "skills", "isolation", "background"):
                self.assertNotIn(forbidden, fields, f"{role} declares {forbidden}")
            self.assertEqual(fields.get("permissionMode"), "dontAsk", role)

    def test_readers_have_no_bash_write_delegation_or_dynamic_tools(self) -> None:
        for role in READ_ONLY_ROLES:
            tools = set(tool_list(frontmatter(AGENTS / f"{role}.md")))
            self.assertFalse(tools & NEVER_FOR_READERS, f"{role}: {tools & NEVER_FOR_READERS}")
            for tool in tools:
                if tool.startswith("mcp__"):
                    self.assertRegex(tool, READ_MCP, f"{role} has non-read MCP tool")

    def test_tester_has_only_local_tools(self) -> None:
        tools = tool_list(frontmatter(AGENTS / "tester.md"))
        self.assertEqual(sorted(tools), sorted(["Read", "Grep", "Glob"]))

    def test_tester_has_no_bash_pending_isolation(self) -> None:
        tools = set(tool_list(frontmatter(AGENTS / "tester.md")))
        self.assertNotIn("Bash", tools, "tester Bash blocked pending proven isolation (R319)")

    def test_guard_allowlists_match_agent_frontmatter(self) -> None:
        roles = guard_role_tools()
        self.assertEqual(sorted(roles), sorted(APPROVED))
        for role, tools in roles.items():
            self.assertEqual(sorted(tools), sorted(tool_list(frontmatter(AGENTS / f"{role}.md"))), role)


class SettingsTests(unittest.TestCase):
    def guard_hooks(self) -> list[dict]:
        settings = json.loads(SETTINGS.read_text(encoding="utf-8"))
        return [
            hook for entry in settings["hooks"]["PreToolUse"] if entry.get("matcher") == "*"
            for hook in entry["hooks"]
            if hook.get("type") == "command"
            and hook.get("command") == 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/subagent-guard.mjs"'
        ]

    def test_guard_registered_for_every_tool(self) -> None:
        self.assertEqual(len(self.guard_hooks()), 1)

    def test_guard_hook_fails_closed(self) -> None:
        # Live probe on Claude Code 2.1.332: without onFailure a missing executable,
        # import error, exit 1 and timeout all let the tool run; with "block" all deny.
        hook = self.guard_hooks()[0]
        self.assertEqual(hook.get("onFailure"), "block")
        self.assertIsInstance(hook.get("timeout"), int)

    def test_session_wide_remote_and_publish_denies(self) -> None:
        deny = set(json.loads(SETTINGS.read_text(encoding="utf-8"))["permissions"]["deny"])
        for rule in ("Bash(* --remote *)", "Bash(* --remote)", "Bash(*wrangler deploy*)",
                     "Bash(*wrangler secret*)", "Bash(*wrangler login*)", "Bash(npm publish*)"):
            self.assertIn(rule, deny)
        self.assertNotIn("allow", json.loads(SETTINGS.read_text(encoding="utf-8"))["permissions"])


def child(role: object, tool: str, tool_input: object | None = None, agent_id: object = "a0123456789abcdef") -> dict:
    return {"agent_id": agent_id, "agent_type": role, "tool_name": tool, "tool_input": tool_input or {}}


def iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def receipt(excerpts: str = "R319 excerpt line\nR332 excerpt line", *, age_s: float = 60,
            memory_rev: str | None = None, run_id: str = "probe-run-0001", sha: str | None = None,
            edited_age_s: float | None = None) -> str:
    now = time.time()
    fetched = now - age_s
    edited = fetched - 600 if edited_age_s is None else now - edited_age_s
    rev = memory_rev or datetime.fromtimestamp(fetched, timezone.utc).strftime("%Y-%m-%d") + "-TEST-REV-R999"
    digest = sha or hashlib.sha256(excerpts.encode("utf-8")).hexdigest()
    return "\n".join([
        "CANON_RECEIPT", f"MEMORY_REV: {rev}", f"PAGE_LAST_EDITED_AT: {iso(edited)}",
        f"FETCHED_AT: {iso(fetched)}", f"RUN_ID: {run_id}", f"EXCERPTS_SHA256: {digest}",
        "CANON_EXCERPTS_BEGIN", excerpts, "CANON_EXCERPTS_END",
    ])


def dispatch(target: object, prompt: object, tool: str = "Agent") -> dict:
    return {"tool_name": tool, "tool_input": {"description": "d", "subagent_type": target, "prompt": prompt}}


class GuardNegativeTests(unittest.TestCase):
    def assert_denied(self, payload: object | str) -> None:
        result = run_guard(payload)
        self.assertEqual(result.returncode, 2, f"{payload!r} -> {result.stdout} {result.stderr}")
        self.assertIn("ASYNCHRONIA_GUARD_DENY", result.stderr)

    def assert_allowed(self, payload: object) -> None:
        result = run_guard(payload)
        self.assertEqual(result.returncode, 0, f"{payload!r} -> {result.stderr}")
        self.assertEqual(result.stdout, "")

    def test_parent_session_passes_through(self) -> None:
        # Parent calls carry neither agent_id nor agent_type (observed live).
        self.assert_allowed({"tool_name": "Bash", "tool_input": {"command": "git status"}})
        self.assert_allowed({"tool_name": "Write", "tool_input": {}})
        self.assert_allowed(dispatch("general-purpose", "no receipt needed"))
        self.assert_allowed(dispatch("explorer", "no receipt needed"))
        self.assert_allowed({"tool_name": "Agent", "tool_input": {"prompt": "default agent"}})

    def test_wellformed_builtin_child_keeps_normal_permission_flow(self) -> None:
        for agent_type in ("general-purpose", "Explore", "Plan", "fork", "web-fetch"):
            self.assert_allowed(child(agent_type, "Bash", {"command": "git status"}))

    def test_malformed_child_identity_denied(self) -> None:
        payloads = [
            {"agent_id": "a0123456789abcdef", "tool_name": "Bash", "tool_input": {}},
            {"agent_type": "general-purpose", "tool_name": "Bash", "tool_input": {}},
            {"agent_type": "tester", "tool_name": "Read", "tool_input": {}},
            child(None, "Bash"), child("", "Bash"), child("   ", "Bash"), child(7, "Bash"),
            child(["tester"], "Read"), child("general-purpose", "Bash", agent_id=None),
            child("general-purpose", "Bash", agent_id=""), child("explorer", "Read", agent_id=5),
        ]
        for payload in payloads:
            self.assert_denied(payload)

    def test_non_object_input_denied(self) -> None:
        for payload in ("not json", "[]", "null", "7", '"x"', "{}"):
            self.assert_denied(payload)

    def test_guarded_role_name_variants_denied(self) -> None:
        for name in ("Tester", "TESTER", "asynchronia:tester", "plugin:critical-reviewer", "Reviewer"):
            self.assert_denied(child(name, "Read"))
            self.assert_denied(dispatch(name, receipt()))

    def test_readers_denied_everything_outside_allowlist(self) -> None:
        for role in READ_ONLY_ROLES:
            for tool in sorted(NEVER_FOR_READERS) + WRITE_MCP_SAMPLES:
                self.assert_denied(child(role, tool))

    def test_roles_allowed_their_read_tools(self) -> None:
        for role, tools in guard_role_tools().items():
            for tool in tools:
                self.assert_allowed(child(role, tool))

    def test_explorer_has_no_network_or_mcp(self) -> None:
        for tool in ("WebFetch", "WebSearch", "mcp__github__get_file_contents", "mcp__Notion__notion-fetch"):
            self.assert_denied(child("explorer", tool))

    def test_no_role_has_session_dependent_notion_tools(self) -> None:
        for role in APPROVED:
            self.assert_denied(child(role, "mcp__Notion__notion-fetch"))
            self.assertFalse([t for t in tool_list(frontmatter(AGENTS / f"{role}.md")) if "Notion" in t], role)

    def test_every_role_can_hand_back_its_report(self) -> None:
        self.assertEqual(guard_harness_return_tools(), ["SubagentHandback"])
        for role in APPROVED:
            self.assert_allowed(child(role, "SubagentHandback", {"report": "x"}))

    def test_tester_denied_write_tools_and_mcp(self) -> None:
        for tool in ["Write", "Edit", "NotebookEdit", "Agent", "Skill", "ToolSearch", "WebFetch"] + WRITE_MCP_SAMPLES:
            self.assert_denied(child("tester", tool))

    def test_tester_denied_bash(self) -> None:
        for command in ["git status", "node --test tools/a.mjs", "python3 -m unittest tools.x", ""]:
            self.assert_denied(child("tester", "Bash", {"command": command}))

    def test_fail_closed_on_bad_input_for_guarded_roles(self) -> None:
        self.assert_denied({"agent_id": "a0123456789abcdef", "agent_type": "explorer"})
        self.assert_denied(child("explorer", ""))
        self.assert_denied({"tool_input": {}})

    def test_guard_comment_has_no_stale_bash_claims(self) -> None:
        source = GUARD.read_text(encoding="utf-8")
        for stale in ("limits Bash", "guarded Bash", "no supported onFailure", "local test command shapes"):
            self.assertNotIn(stale, source)


class CanonReceiptTests(unittest.TestCase):
    def test_jst_calendar_boundaries_with_fixed_test_process_clock(self) -> None:
        cases = (
            ("2026-12-31T14:59:59Z", "2026-12-31", 0, ""),
            ("2026-12-31T14:59:59Z", "2027-01-01", 2, "MEMORY_REV date is after the fetch date"),
            ("2026-12-31T15:00:00Z", "2027-01-01", 0, ""),
            ("2026-12-31T23:59:59Z", "2027-01-01", 0, ""),
            ("2027-01-01T00:00:00Z", "2027-01-01", 0, ""),
            ("2027-01-01T00:00:00Z", "2027-01-02", 2, "MEMORY_REV date is after the fetch date"),
            ("2027-01-01T00:00:00Z", "2027-01-01", 2, "STALE_CANON_RECEIPT"),
        )
        excerpts = "fixed calendar boundary test"
        digest = hashlib.sha256(excerpts.encode("utf-8")).hexdigest()
        with tempfile.TemporaryDirectory() as directory:
            clock = Path(directory) / "test-clock.cjs"
            for fetched_at, memory_date, code, reason in cases:
                with self.subTest(fetched_at=fetched_at, memory_date=memory_date, reason=reason):
                    fetched = datetime.fromisoformat(fetched_at.replace("Z", "+00:00")).timestamp()
                    epoch_ms = int((fetched + (3661 if reason == "STALE_CANON_RECEIPT" else 0)) * 1000)
                    clock.write_text(f"Date.now = () => {epoch_ms};", encoding="utf-8")
                    prompt = "\n".join([
                        "CANON_RECEIPT",
                        f"MEMORY_REV: {memory_date}-TEST-REV-R1",
                        f"PAGE_LAST_EDITED_AT: {iso(fetched - 1)}",
                        f"FETCHED_AT: {fetched_at}",
                        "RUN_ID: fixture-date-001",
                        f"EXCERPTS_SHA256: {digest}",
                        "CANON_EXCERPTS_BEGIN",
                        excerpts,
                        "CANON_EXCERPTS_END",
                    ])
                    result = subprocess.run(
                        ["node", "--require", str(clock), str(GUARD)],
                        input=json.dumps(dispatch("reviewer", prompt)),
                        capture_output=True, text=True, timeout=20, check=False,
                    )
                    self.assertEqual(result.returncode, code, result.stderr)
                    if reason:
                        self.assertIn(reason, result.stderr)

    assert_denied = GuardNegativeTests.assert_denied
    assert_allowed = GuardNegativeTests.assert_allowed

    def test_fresh_valid_receipt_allows_reviewer_dispatch(self) -> None:
        for role in ("reviewer", "critical-reviewer"):
            for tool in ("Agent", "Task"):
                self.assert_allowed(dispatch(role, "Review PR.\n" + receipt() + "\nEnd.", tool))

    def test_missing_receipt_denied(self) -> None:
        for prompt in ("Review PR. MEMORY_REV: 2026-11-29-X-R1", "", None, 7, ["CANON_RECEIPT"]):
            for role in ("reviewer", "critical-reviewer"):
                self.assert_denied(dispatch(role, prompt))

    def test_stale_or_future_receipt_denied(self) -> None:
        self.assert_denied(dispatch("reviewer", receipt(age_s=61 * 60)))
        self.assert_denied(dispatch("reviewer", receipt(age_s=-10 * 60)))
        self.assert_denied(dispatch("reviewer", receipt(edited_age_s=0, age_s=120)))

    def test_tampered_or_malformed_receipt_denied(self) -> None:
        good = receipt()
        self.assert_denied(dispatch("critical-reviewer", good.replace("R332 excerpt line", "R332 excerpt edited")))
        self.assert_denied(dispatch("critical-reviewer", receipt(sha="0" * 64)))
        self.assert_denied(dispatch("critical-reviewer", receipt(memory_rev="R333")))
        self.assert_denied(dispatch("critical-reviewer", receipt(memory_rev="2099-01-01-FUTURE-R1")))
        self.assert_denied(dispatch("critical-reviewer", receipt(run_id="x")))
        self.assert_denied(dispatch("critical-reviewer", receipt(excerpts="   ")))
        self.assert_denied(dispatch("critical-reviewer", good + "\n" + good))
        self.assert_denied(dispatch("critical-reviewer", good.replace("CANON_EXCERPTS_END", "")))
        self.assert_denied(dispatch("critical-reviewer", good.replace("RUN_ID", "RUNID")))

    def test_malformed_dispatch_input_denied(self) -> None:
        self.assert_denied({"tool_name": "Agent", "tool_input": "x"})
        self.assert_denied({"tool_name": "Agent", "tool_input": {"subagent_type": "", "prompt": "p"}})
        self.assert_denied({"tool_name": "Agent", "tool_input": {"subagent_type": 3, "prompt": "p"}})

    def test_make_canon_receipt_roundtrip(self) -> None:
        now = time.time()
        args = ["node", str(GUARD), "--make-canon-receipt",
                "--memory-rev", datetime.fromtimestamp(now, timezone.utc).strftime("%Y-%m-%d") + "-TEST-R1",
                "--page-last-edited-at", iso(now - 300), "--fetched-at", iso(now - 60), "--run-id", "roundtrip-0001"]
        out = subprocess.run(args, input="line one\nline two\n", capture_output=True, text=True, timeout=20, check=True)
        self.assertIn("EXCERPTS_SHA256: " + hashlib.sha256(b"line one\nline two").hexdigest(), out.stdout)
        self.assert_allowed(dispatch("critical-reviewer", out.stdout))
        bad = subprocess.run(args[:-1] + ["x"], input="a", capture_output=True, text=True, timeout=20, check=False)
        self.assertEqual(bad.returncode, 1)

    def test_reviewer_bodies_require_receipt(self) -> None:
        for role in ("reviewer", "critical-reviewer"):
            body = (AGENTS / f"{role}.md").read_text(encoding="utf-8")
            for needle in ("CANON_RECEIPT", "MISSING_CANON_RECEIPT", "RUN_ID", "EXCERPTS_SHA256"):
                self.assertIn(needle, body, f"{role} missing {needle}")

    def test_reviewer_bodies_distinguish_integrity_from_provenance(self) -> None:
        """CANON_RECEIPT integrity must not be conflated with authentic fresh canon provenance."""
        for role in ("reviewer", "critical-reviewer"):
            body = (AGENTS / f"{role}.md").read_text(encoding="utf-8")
            # Must instruct use of CANON_PROVENANCE_UNVERIFIED for unconfirmable provenance.
            self.assertIn("CANON_PROVENANCE_UNVERIFIED", body, f"{role} missing CANON_PROVENANCE_UNVERIFIED")
            # Must not claim receipt proves canonical authenticity.
            self.assertNotIn("verified canon", body, f"{role} must not claim receipt proves 'verified canon'")
            # Must state receipt proves only text integrity in transit.
            self.assertIn("not altered in transit", body, f"{role} missing integrity-only statement")
            # Must forbid treating unverified provenance as confirmed owner authorization.
            self.assertIn("confirmed owner authorization", body, f"{role} missing owner authorization caveat")


if __name__ == "__main__":
    unittest.main()
