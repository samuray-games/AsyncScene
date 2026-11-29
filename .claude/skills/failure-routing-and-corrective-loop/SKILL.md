---
name: failure-routing-and-corrective-loop
description: Define deterministic failure classification, next-action routing, bounded corrective-loop limits, and fail-closed escalation rules for Asynchronia acceptance workflows without implementing orchestration or persistence.
---

# Failure Routing and Corrective Loop (Claude Code wrapper)

Canonical skill: `plugins/asynchronia/skills/failure-routing-and-corrective-loop/SKILL.md`. Read that file in full before acting and follow it exactly. This wrapper adds no project rules of its own and is not a summary of the canonical skill.

When applying it in Claude Code:

- Repository authority remains `AGENTS.override.md`, `AGENTS.md` and `ORCHESTRATION.md`. If they conflict with the canonical skill, they prevail and the conflict is reported.
- Do not substitute product names mechanically. Read each mention of Codex in context:
  - Rules on what an implementer or evidence producer may claim, own or do bind Claude Code equally whenever it is the implementer, because `AGENTS.md` makes Claude Code and Codex peer implementers under the same scope, safety and review rules.
  - Rules about Codex models, reasoning effort, Codex-credit costs, `.codex/` configuration, Codex sandbox modes or Codex agent-team routing remain Codex-specific. They neither configure nor authorize anything in Claude Code, and Claude Code does not change them.
- Statements in a skill are instructions, not technical permission boundaries. Claude-side model and tool restrictions are expressed in `.claude/agents/*.md` and `.claude/settings.json` where those exist, but actual effective permissions depend on session-level and managed settings that may differ from or override repository files; verify effective permissions in the active session before claiming a restriction is enforced.
- User-owned evidence (runtime, Safari, owner decisions) stays user-owned; never claim or upgrade it.
- **Corrective-action ownership gap (BLOCKED):** The canonical skill's corrective-action schema (§ owner field) permits only `controller`, `Codex`, `user`, `external dependency`, or `approval gate`. None of these truthfully describes Claude Code as implementer. Do not assign `Codex`, `controller` or any other value as a substitute. When recording a corrective action whose owner is Claude Code, set `owner: PENDING_SCHEMA_DELTA` and include this note: *"Schema does not include an applicable owner value for Claude Code; a minimal canonical delta is required — see PR-B review finding P2."* Minimal delta needed for separate owner authorization: add `claude-implementer` as an allowed `owner` value in the canonical schema at `plugins/asynchronia/skills/failure-routing-and-corrective-loop/SKILL.md`. Do not apply that change without separate explicit authorization.
