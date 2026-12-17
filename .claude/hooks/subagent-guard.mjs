#!/usr/bin/env node
// Asynchronia PreToolUse guard for the project Claude subagent roles.
//
// DEFENSE IN DEPTH ONLY. The primary restriction is each agent's explicit
// `tools` allowlist in .claude/agents/*.md. No role has Bash or any other
// execution, write or delegation tool; tester only analyses existing output
// (execution stays blocked pending proven isolation, R319).
//
// Identity (shape observed live on Claude Code 2.1.332): a parent-session call
// carries neither `agent_id` nor `agent_type`; a subagent call carries both as
// non-empty strings. Any other shape is malformed child identity and is denied.
// A well-formed agent_type outside the five roles (built-in general-purpose,
// Explore, Plan, fork, web-fetch) keeps the normal permission flow, unless it is
// a case/namespace variant of a guarded role name.
//
// Canon delivery: a parent `Agent`/`Task` call that dispatches reviewer or
// critical-reviewer must carry a CANON_RECEIPT block whose excerpt hash matches
// the delivered excerpts and whose fetch is fresh. The hook cannot attest that
// the parent really fetched Notion; the receipt makes the claim re-checkable.
//
// Hook failure: settings.json sets `onFailure: "block"`, so startup, import,
// non-0/2 exit and timeout failures deny the call. Inside the hook, any parse
// or evaluation error exits 2. The hook never writes files, never logs and
// never contacts the network.

import { createHash } from "node:crypto";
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

export const ROLE_TOOLS = Object.freeze({
  explorer: Object.freeze([...READ_LOCAL]),
  researcher: Object.freeze([...READ_LOCAL, "WebFetch", "WebSearch", ...GITHUB_READ]),
  tester: Object.freeze([...READ_LOCAL]),
  reviewer: Object.freeze([...READ_LOCAL, ...GITHUB_READ]),
  "critical-reviewer": Object.freeze([...READ_LOCAL, ...GITHUB_READ]),
});

export const CANON_ROLES = Object.freeze(["reviewer", "critical-reviewer"]);
const DISPATCH_TOOLS = ["Agent", "Task"];
export const CANON_MAX_AGE_MS = 60 * 60 * 1000;
const CLOCK_SKEW_MS = 5 * 60 * 1000;
const MEMORY_REV_RE = /^\d{4}-\d{2}-\d{2}-[A-Z0-9][A-Z0-9-]*-R\d+$/;
const RUN_ID_RE = /^[A-Za-z0-9._-]{8,64}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const JST_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
});
const BEGIN = "CANON_EXCERPTS_BEGIN";
const END = "CANON_EXCERPTS_END";
const FIELDS = ["MEMORY_REV", "PAGE_LAST_EDITED_AT", "FETCHED_AT", "RUN_ID", "EXCERPTS_SHA256"];

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const nonEmpty = (v) => typeof v === "string" && v.trim() !== "";

function guardedVariant(name) {
  const bare = name.toLowerCase().split(":").pop().trim();
  return has(ROLE_TOOLS, bare) && bare !== name ? bare : null;
}

export function sha256(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function makeCanonReceipt({ memoryRev, pageLastEditedAt, fetchedAt, runId, excerpts }) {
  const body = excerpts.replace(/\r\n/g, "\n").replace(/\n+$/, "");
  return [
    "CANON_RECEIPT",
    `MEMORY_REV: ${memoryRev}`,
    `PAGE_LAST_EDITED_AT: ${pageLastEditedAt}`,
    `FETCHED_AT: ${fetchedAt}`,
    `RUN_ID: ${runId}`,
    `EXCERPTS_SHA256: ${sha256(body)}`,
    BEGIN,
    body,
    END,
  ].join("\n");
}

// Returns null when the receipt is valid, otherwise the deny reason.
export function checkCanonReceipt(prompt, now = Date.now()) {
  if (typeof prompt !== "string") return "dispatch prompt is not a string";
  const lines = prompt.replace(/\r\n/g, "\n").split("\n");
  const start = lines.indexOf("CANON_RECEIPT");
  if (start < 0) return "MISSING_CANON_RECEIPT";
  if (lines.indexOf("CANON_RECEIPT", start + 1) >= 0) return "more than one CANON_RECEIPT";
  const values = {};
  for (let i = 0; i < FIELDS.length; i += 1) {
    const line = lines[start + 1 + i] ?? "";
    const prefix = `${FIELDS[i]}: `;
    if (!line.startsWith(prefix)) return `CANON_RECEIPT line ${i + 1} must be ${FIELDS[i]}`;
    values[FIELDS[i]] = line.slice(prefix.length).trim();
  }
  const b = start + 1 + FIELDS.length;
  if (lines[b] !== BEGIN) return `CANON_RECEIPT missing ${BEGIN}`;
  const e = lines.indexOf(END, b + 1);
  if (e < 0) return `CANON_RECEIPT missing ${END}`;
  const body = lines.slice(b + 1, e).join("\n");
  if (body.trim() === "") return "CANON_RECEIPT has no excerpts";
  if (!MEMORY_REV_RE.test(values.MEMORY_REV)) return "CANON_RECEIPT MEMORY_REV is malformed";
  if (!RUN_ID_RE.test(values.RUN_ID)) return "CANON_RECEIPT RUN_ID is malformed";
  for (const k of ["PAGE_LAST_EDITED_AT", "FETCHED_AT"]) {
    if (!ISO_RE.test(values[k]) || Number.isNaN(Date.parse(values[k]))) return `CANON_RECEIPT ${k} is not UTC ISO-8601`;
  }
  const fetched = Date.parse(values.FETCHED_AT);
  const edited = Date.parse(values.PAGE_LAST_EDITED_AT);
  if (fetched > now + CLOCK_SKEW_MS) return "CANON_RECEIPT FETCHED_AT is in the future";
  if (now - fetched > CANON_MAX_AGE_MS) return "STALE_CANON_RECEIPT: fetch older than 60 minutes";
  if (edited > fetched) return "CANON_RECEIPT page edit time is after the fetch time";
  const dateParts = JST_DATE_FORMATTER.formatToParts(fetched);
  const part = (type) => dateParts.find((entry) => entry.type === type).value;
  const fetchedDateJst = `${part("year")}-${part("month")}-${part("day")}`;
  if (values.MEMORY_REV.slice(0, 10) > fetchedDateJst) return "CANON_RECEIPT MEMORY_REV date is after the fetch date";
  if (!/^[0-9a-f]{64}$/.test(values.EXCERPTS_SHA256)) return "CANON_RECEIPT EXCERPTS_SHA256 is malformed";
  if (sha256(body) !== values.EXCERPTS_SHA256) return "CANON_RECEIPT EXCERPTS_SHA256 does not match the delivered excerpts";
  return null;
}

function decideParentDispatch(input) {
  const tool = input.tool_name;
  if (!DISPATCH_TOOLS.includes(tool)) return { guarded: false };
  const ti = input.tool_input;
  if (!ti || typeof ti !== "object" || Array.isArray(ti)) throw new Error(`malformed ${tool} tool_input`);
  const target = ti.subagent_type;
  if (target === undefined || target === null) return { guarded: false };
  if (!nonEmpty(target)) throw new Error(`malformed ${tool} subagent_type`);
  const variant = guardedVariant(target);
  if (variant) return { guarded: true, deny: `subagent_type ${target} is an ambiguous variant of ${variant}` };
  if (!CANON_ROLES.includes(target)) return { guarded: false };
  const reason = checkCanonReceipt(ti.prompt);
  return reason ? { guarded: true, deny: `${target} dispatch rejected: ${reason}` } : { guarded: true, deny: null };
}

export function decide(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("hook input is not an object");
  const childKeys = has(input, "agent_id") || has(input, "agent_type");
  if (!childKeys) {
    if (!nonEmpty(input.tool_name)) throw new Error("missing tool_name");
    return decideParentDispatch(input);
  }
  if (!nonEmpty(input.agent_id) || !nonEmpty(input.agent_type)) {
    return { guarded: true, deny: "malformed child identity: agent_id and agent_type must both be non-empty strings" };
  }
  const role = input.agent_type;
  if (!has(ROLE_TOOLS, role)) {
    const variant = guardedVariant(role);
    if (variant) return { guarded: true, deny: `agent_type ${role} is an ambiguous variant of ${variant}` };
    return { guarded: false };
  }
  const tool = input.tool_name;
  if (!nonEmpty(tool)) throw new Error("missing tool_name for guarded role");
  if (HARNESS_RETURN_TOOLS.includes(tool)) return { guarded: true, deny: null };
  if (!ROLE_TOOLS[role].includes(tool)) {
    return { guarded: true, deny: `tool ${tool} is outside the ${role} allowlist` };
  }
  return { guarded: true, deny: null };
}

function argValue(name) {
  const i = process.argv.indexOf(name);
  if (i < 0 || i + 1 >= process.argv.length) throw new Error(`missing ${name}`);
  return process.argv[i + 1];
}

function main() {
  if (process.argv[2] === "--print-role-tools") {
    process.stdout.write(JSON.stringify({ roles: ROLE_TOOLS, harnessReturn: HARNESS_RETURN_TOOLS, canonRoles: CANON_ROLES }));
    return 0;
  }
  if (process.argv[2] === "--make-canon-receipt") {
    const receipt = makeCanonReceipt({
      memoryRev: argValue("--memory-rev"),
      pageLastEditedAt: argValue("--page-last-edited-at"),
      fetchedAt: argValue("--fetched-at"),
      runId: argValue("--run-id"),
      excerpts: readFileSync(0, "utf8"),
    });
    const reason = checkCanonReceipt(receipt);
    if (reason) {
      process.stderr.write("ASYNCHRONIA_CANON_RECEIPT_INVALID: " + reason + "\n");
      return 1;
    }
    process.stdout.write(receipt + "\n");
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
