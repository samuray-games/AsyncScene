import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("policy", Path(__file__).with_name("validate-orchestration-policy.py"))
policy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(policy)


class OrchestrationPolicyRetirementTests(unittest.TestCase):
    def test_retired_git_protocol_documents_are_fail_closed(self):
        self.assertIn("GIT_PULL.md", policy.RETIRED_PATHS)
        self.assertIn("GIT_PUSH.md", policy.RETIRED_PATHS)
        self.assertIn("tools/repository_bridge_authority.py", policy.RETIRED_PATHS)

    def test_current_policy_surface_has_no_retired_bridge_aliases(self):
        for path in policy.active_text_files():
            text = path.read_text(encoding="utf-8", errors="replace")
            for alias in policy.RETIRED_ALIASES:
                self.assertNotIn(alias, text, f"{path} still contains {alias}")


class FiveBScopeRecoveryPolicyTests(unittest.TestCase):
    """Text-presence checks for R333/R657 policy wording; not a fence or reservation enforcement test."""
    @classmethod
    def setUpClass(cls):
        root = Path(__file__).resolve().parents[1]
        text = (root / "ORCHESTRATION.md").read_text(encoding="utf-8")
        start = text.index("### Recovering orphaned shared-server scope 05B (R333)")
        end = text.index("\n## Risk and independent review", start)
        cls.section = text[start:end]

    def test_exact_05b_scope_and_historical_state_are_preserved(self):
        for path in (
            "gameplay-server/CHAT05B_CONTRACT.md",
            "gameplay-server/migrations/0011_chat05b_vote_deadlines_and_fill.sql",
            "gameplay-server/src/worker.js",
            "gameplay-server/test/private_api_local_test.mjs",
            "gameplay-server/test/test_chat05a_vote_registry_sql.py",
        ):
            with self.subTest(path=path):
                self.assertIn(path, self.section)
        self.assertIn("previous claim owner and release remain `UNKNOWN`", self.section)
        self.assertIn("Migration 0011 remains immutable", self.section)
        self.assertIn("whether it is applied remains `UNKNOWN`", self.section)
        self.assertIn("candidate 0012", self.section)
        for path in ("AGENTS.md", "AGENTS.override.md", "TASKS.md", "PROJECT_MEMORY.md", "ORCHESTRATION.md"):
            with self.subTest(stable_read=path):
                self.assertIn(f"`{path}`", self.section)

    def test_old_data_and_private_checkpoints_must_be_preserved_and_read_back(self):
        self.assertIn("Retain old refs, worktrees and all accessible dirty data in place", self.section)
        self.assertIn("raw bytes", self.section)
        self.assertIn("independently read the copy back against its manifest", self.section)
        self.assertIn("Do not reset, clean, stash, rebase, delete, overwrite", self.section)
        self.assertIn("Keep candidate 0012 and its recovery material owner-private", self.section)

    def test_no_absence_or_age_claim_substitutes_for_writer_fencing(self):
        self.assertIn("Lack of a local worktree", self.section)
        self.assertIn("is not proof that a writer is excluded", self.section)
        self.assertIn("enforceable single-writer control", self.section)
        self.assertIn("including an unidentifiable old generation", self.section)
        self.assertIn("rejects every prior, absent, or stale generation across every in-scope write and publication surface", self.section)
        self.assertIn("without enforcement by writers and publishers, is insufficient", self.section)
        self.assertIn("BLOCKED_NO_ENFORCEABLE_FENCE", self.section)
        self.assertIn("independent review of the captured", self.section)
        self.assertIn("No authoritative reservation store is established by this policy", self.section)

    def test_policy_mentions_atomic_fenced_non_overwriting_reservation(self):
        for required in (
            "monotonically increasing reservation generation",
            "atomic create-if-absent or compare-and-swap",
            "current base/source SHAs",
            "Preserve prior reservation records append-only",
            "All writers and publishers must validate the current generation",
            "Expiry alone does not release a generation",
            "without overwrite or write",
        ):
            with self.subTest(required=required):
                self.assertIn(required, self.section)

    def test_negative_scenarios_fail_closed(self):
        cases = (
            "UNKNOWN_OLD_CLAIM",
            "ACTIVE_COMPETITOR",
            "MISSING_CHECKPOINT",
            "STALE_CLAIM",
            "R56_OVERLAP",
            "STALE_HEAD",
            "DUPLICATE_RESERVATION",
        )
        for case in cases:
            with self.subTest(case=case):
                self.assertIn(f"`{case}`", self.section)
        self.assertIn("preserve R56 `UNKNOWN` and its reservation", self.section)
        self.assertIn("cannot be shown not to overlap", self.section)
        self.assertIn("R56's exact scope is recorded", self.section)
        self.assertIn("dispatch/execution remains `UNKNOWN`", self.section)
        self.assertIn("do not resend it", self.section)
        self.assertIn("non-overlapping", self.section)
        self.assertIn("Only the atomic compare-and-swap winner", self.section)

    def test_r657_pins_source_only_non_overlap_and_keeps_release_unknown(self):
        required = (
            "R56 scope and source-only comparison (pinned snapshot)",
            "7178918023",
            "c954283cc3512e13685793318c4ff4ef36587ed6",
            "595532694fb2556637b55b27671237b41d52b7a6",
            "territory-gate.mjs",
            "territory_gate_isolated_test.mjs",
            "CHAT09A.md",
            "no path in common",
            "not itself evidence of non-overlap",
            "source-snapshot path/import/schema non-overlap",
            "does not establish runtime or deployment state",
            "Keep R56 `UNKNOWN`, preserve its original reservation",
            "do not resend it, and do not infer release",
            "does not clear that reservation or authorize a shared write",
        )
        for evidence in required:
            with self.subTest(evidence=evidence):
                self.assertIn(evidence, self.section)

    def test_separate_authorization_review_and_non_goals_remain_explicit(self):
        self.assertIn("owner records a new succession decision", self.section)
        self.assertIn("A valid reservation is necessary but not sufficient", self.section)
        self.assertIn("independent high-risk critical review on the exact HEAD", self.section)
        self.assertIn("No gameplay change", self.section)
        self.assertIn("merge, or deploy is authorized here", self.section)
        self.assertNotIn("#480", self.section)



if __name__ == "__main__":
    unittest.main()
