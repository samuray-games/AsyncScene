#!/usr/bin/env python3
"""Parity tests: every canonical plugin skill has exactly one thin Claude wrapper.

The canonical content stays in plugins/asynchronia/skills/<name>/SKILL.md.
The wrapper under .claude/skills/<name>/SKILL.md only points to it and must
not duplicate its body, widen permissions or change model routing.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "plugins" / "asynchronia" / "skills"
WRAPPERS = ROOT / ".claude" / "skills"
EXPECTED_COUNT = 14
ALLOWED_WRAPPER_FIELDS = {"name", "description", "disable-model-invocation"}
REFERENCE_ONLY = {"model-selector"}
MAX_WRAPPER_LINES = 30
MIN_SHARED_LINE = 40


def split(path: Path) -> tuple[dict[str, str], str]:
    text = path.read_text(encoding="utf-8")
    match = re.match(r"^---\n(.*?)\n---\n(.*)$", text, re.S)
    if not match:
        raise AssertionError(f"no frontmatter: {path}")
    fields: dict[str, str] = {}
    for line in match.group(1).splitlines():
        key, sep, value = line.partition(":")
        if not sep:
            raise AssertionError(f"bad frontmatter line in {path}: {line!r}")
        fields[key.strip()] = value.strip()
    return fields, match.group(2)


def source_names() -> list[str]:
    return sorted(p.name for p in SOURCE.iterdir() if (p / "SKILL.md").is_file())


class SkillWrapperParityTests(unittest.TestCase):
    def test_one_wrapper_per_canonical_skill(self) -> None:
        names = source_names()
        self.assertEqual(len(names), EXPECTED_COUNT)
        wrappers = sorted(p.name for p in WRAPPERS.iterdir() if p.is_dir())
        self.assertEqual(wrappers, names)
        for name in names:
            files = sorted(f.name for f in (WRAPPERS / name).iterdir())
            self.assertEqual(files, ["SKILL.md"], name)

    def test_name_and_description_match_source(self) -> None:
        for name in source_names():
            src, _ = split(SOURCE / name / "SKILL.md")
            wrap, _ = split(WRAPPERS / name / "SKILL.md")
            self.assertEqual(wrap["name"], name)
            self.assertEqual(src["name"], name)
            self.assertEqual(wrap["description"], src["description"], name)

    def test_wrappers_do_not_widen_permissions_or_route_models(self) -> None:
        for name in source_names():
            wrap, _ = split(WRAPPERS / name / "SKILL.md")
            extra = set(wrap) - ALLOWED_WRAPPER_FIELDS
            self.assertFalse(extra, f"{name} declares {extra}")
            if name in REFERENCE_ONLY:
                self.assertEqual(wrap.get("disable-model-invocation"), "true", name)
            else:
                self.assertNotIn("disable-model-invocation", wrap, name)

    def test_wrapper_points_to_canonical_file_and_keeps_codex_specific_rules(self) -> None:
        for name in source_names():
            _, body = split(WRAPPERS / name / "SKILL.md")
            self.assertIn(f"`plugins/asynchronia/skills/{name}/SKILL.md`", body)
            self.assertIn("Read that file in full", body)
            self.assertIn("Do not substitute product names mechanically", body)
            self.assertIn("remain Codex-specific", body)
            self.assertIn("not technical permission boundaries", body)

    def test_wrapper_is_thin_and_does_not_copy_canonical_body(self) -> None:
        for name in source_names():
            _, src_body = split(SOURCE / name / "SKILL.md")
            wrap_text = (WRAPPERS / name / "SKILL.md").read_text(encoding="utf-8")
            self.assertLessEqual(len(wrap_text.splitlines()), MAX_WRAPPER_LINES, name)
            src_lines = {l.strip() for l in src_body.splitlines() if len(l.strip()) >= MIN_SHARED_LINE}
            _, wrap_body = split(WRAPPERS / name / "SKILL.md")
            shared = [l for l in wrap_body.splitlines() if l.strip() in src_lines]
            self.assertEqual(shared, [], f"{name} duplicates canonical lines")

    def test_canonical_skills_still_describe_codex_routing(self) -> None:
        # The source plugin stays the Codex-format authority and is not rewritten.
        self.assertTrue((ROOT / "plugins" / "asynchronia" / ".codex-plugin" / "plugin.json").is_file())
        _, body = split(SOURCE / "model-selector" / "SKILL.md")
        self.assertIn("Codex", body)

    def test_wrappers_use_verify_effective_permissions_language(self) -> None:
        # All 14 wrappers must acknowledge that effective permissions depend on
        # session/managed settings, not only repository files.
        for name in source_names():
            _, body = split(WRAPPERS / name / "SKILL.md")
            self.assertIn("verify effective permissions", body, f"{name} missing verify effective permissions language")

    def test_wrappers_do_not_claim_restrictions_come_only_from_repo(self) -> None:
        # The old inaccurate claim "come only from .claude/agents/*.md" must be absent.
        for name in source_names():
            text = (WRAPPERS / name / "SKILL.md").read_text(encoding="utf-8")
            self.assertNotIn("come only from", text, f"{name} still uses 'come only from' claim")

    def test_failure_routing_ownership_uses_claude_implementer(self) -> None:
        # R331: schema extended. Wrapper must instruct use of claude-implementer,
        # must not contain PENDING_SCHEMA_DELTA, and canonical must list it.
        _, wrap_body = split(WRAPPERS / "failure-routing-and-corrective-loop" / "SKILL.md")
        self.assertIn("claude-implementer", wrap_body, "wrapper must name claude-implementer as the correct owner value")
        self.assertNotIn("PENDING_SCHEMA_DELTA", wrap_body, "PENDING_SCHEMA_DELTA must be removed after R331 fix")
        _, canon_body = split(SOURCE / "failure-routing-and-corrective-loop" / "SKILL.md")
        self.assertIn("claude-implementer", canon_body, "canonical schema must list claude-implementer")

    def test_failure_routing_does_not_assign_codex_or_controller(self) -> None:
        # The wrapper must prohibit using Codex or controller as the owner value.
        _, body = split(WRAPPERS / "failure-routing-and-corrective-loop" / "SKILL.md")
        # Wrapper says "Do not use `Codex`, `controller`..." — confirm prohibition is present.
        self.assertIn("Do not use", body)


if __name__ == "__main__":
    unittest.main()
