#!/usr/bin/env node
// Asynchronia PreToolUse guard for the project Claude subagent roles.
//
// DEFENSE IN DEPTH ONLY. The primary restriction is each agent's explicit
// `tools` allowlist in .claude/agents/*.md. This hook re-checks every tool call
// made inside a guarded role (identified by the hook input `agent_type`) and
// denies anything outside the role allowlist. For `tester` it additionally
// limits Bash to a fixed set of local test command shapes. Pattern matching of
// shell commands is not an isolation boundary: an allowed test still executes
// repository code with the session's own operating-system privileges.
//
// Fail closed for guarded roles: any parse or evaluation error exits 2.
// Calls from the main session or from other agent types pass through unchanged
// (exit 0, no output) to the normal permission flow.
//
// This hook never writes files, never logs and never contacts the network.

import { readFileSync } from "node:fs";

const READ_LOCAL = ["Read", "Grep", "Glob"];

const GITHUB_READ = [
  "mcp__github__get_file_contents",
  "mcp__github__get_commit",
  "mcp__github__list_commits",
  "mcp__github__list_branches",
  "mcp__github__pull_request_read",
  "mcp__github__list_pull_requests",
  "mcp__github__issue_read",
  "mcp__github__list_issues",
  "mcp__github__get_check_run",
  "mcp__github__get_job_logs",
];

// Harness-provided tool a subagent uses to return its final report to the
// caller. It carries no file, shell, network or MCP capability.
export const HARNESS_RETURN_TOOLS = Object.freeze(["SubagentHandback"]);

// tester has no Bash: execution is blocked pending proven technical isolation (R319).
// Hook startup/timeout failures are fail-open in Claude Code (no supported onFailure:block).
// With Bash absent from all five roles the only tools exposed by a hook failure are
// the read-only tools that are already the primary allowed set.
export const ROLE_TOOLS = Object.freeze({
  explorer: Object.freeze([...READ_LOCAL]),
  researcher: Object.freeze([...READ_LOCAL, "WebFetch", "WebSearch", ...GITHUB_READ]),
  tester: Object.freeze([...READ_LOCAL]),
  reviewer: Object.freeze([...READ_LOCAL, ...GITHUB_READ]),
  "critical-reviewer": Object.freeze([...READ_LOCAL, ...GITHUB_READ]),
});


export function decide(input) {
  if (!input || typeof input !== "object") throw new Error("hook input is not an object");
  const role = input.agent_type;
  if (typeof role !== "string" || !Object.prototype.hasOwnProperty.call(ROLE_TOOLS, role)) {
    return { guarded: false };
  }
  const tool = input.tool_name;
  if (typeof tool !== "string" || tool === "") throw new Error("missing tool_name for guarded role");
  if (HARNESS_RETURN_TOOLS.includes(tool)) return { guarded: true, deny: null };
  if (!ROLE_TOOLS[role].includes(tool)) {
    return { guarded: true, deny: `tool ${tool} is outside the ${role} allowlist` };
  }
  return { guarded: true, deny: null };
}

function main() {
  if (process.argv[2] === "--print-role-tools") {
    process.stdout.write(JSON.stringify({ roles: ROLE_TOOLS, harnessReturn: HARNESS_RETURN_TOOLS }));
    return 0;
  }
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch (error) {
    process.stderr.write("ASYNCHRONIA_GUARD_DENY: unreadable hook input\n");
    return 2;
  }
  let result;
  try {
    result = decide(input);
  } catch (error) {
    process.stderr.write("ASYNCHRONIA_GUARD_DENY: " + error.message + "\n");
    return 2;
  }
  if (!result.guarded || !result.deny) return 0;
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: "ASYNCHRONIA_GUARD_DENY: " + result.deny,
    },
  }));
  process.stderr.write("ASYNCHRONIA_GUARD_DENY: " + result.deny + "\n");
  return 2;
}

process.exitCode = main();
