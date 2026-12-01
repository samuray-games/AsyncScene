import { spawnSync } from "node:child_process";
import process from "node:process";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Strict acceptance adapter — subprocess wrapper around run-asyncscene-smoke.mjs.
// Does NOT perform browser navigation directly. Spawns the legacy runner and
// parses exactly one BEGIN_SMOKE_RESULT / END_SMOKE_RESULT bounded frame from
// its stdout, then applies a strict semantic verdict.

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const CHILD_TIMEOUT_MS = 120000;
const FRAME_BEGIN = "BEGIN_SMOKE_RESULT";
const FRAME_END = "END_SMOKE_RESULT";

// ── Exported pure functions (for offline regression testing) ─────────────────

/**
 * Validates that urlString is an http/https URL targeting a loopback host only.
 * Returns { ok: true } or { ok: false, reason, ... }.
 */
export function validateLoopbackTarget(urlString) {
  if (typeof urlString !== "string" || !urlString) {
    return { ok: false, reason: "url_missing" };
  }
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch {
    return { ok: false, reason: "url_parse_failed" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, reason: "url_protocol_not_http" };
  }
  const host = parsed.hostname.toLowerCase();
  if (!LOOPBACK_HOSTS.has(host)) {
    return { ok: false, reason: "url_not_loopback", host };
  }
  return { ok: true };
}

/**
 * Parses the legacy runner's stdout for exactly one bounded frame.
 * Returns { ok: true, frame: <parsed object> } or { ok: false, reason, ... }.
 */
export function parseSmokeBoundedFrame(stdout) {
  if (typeof stdout !== "string") {
    return { ok: false, reason: "stdout_not_string" };
  }
  const lines = stdout.split("\n");
  const frames = [];
  let inFrame = false;
  let frameLines = [];

  for (const line of lines) {
    if (line === FRAME_BEGIN) {
      if (inFrame) return { ok: false, reason: "duplicate_frame_open" };
      inFrame = true;
      frameLines = [];
    } else if (line === FRAME_END) {
      if (!inFrame) return { ok: false, reason: "frame_close_without_open" };
      frames.push(frameLines.join("\n"));
      inFrame = false;
      frameLines = [];
    } else if (inFrame) {
      frameLines.push(line);
    }
  }

  if (inFrame) return { ok: false, reason: "frame_unclosed" };
  if (frames.length === 0) return { ok: false, reason: "frame_missing" };
  if (frames.length > 1) return { ok: false, reason: "frame_duplicate", frameCount: frames.length };

  let parsed;
  try {
    parsed = JSON.parse(frames[0]);
  } catch (err) {
    return { ok: false, reason: "frame_json_parse_failed", detail: err.message };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "frame_not_object" };
  }
  return { ok: true, frame: parsed };
}

/**
 * Applies strict acceptance verdict to a parsed smoke frame.
 * Checks: frame.ok, pageErrors gate, redirect gate, smokeResult schema,
 * failures/failedChecks type and emptiness.
 * Returns { verdict: 'ACCEPTANCE_PASS'|'ACCEPTANCE_FAIL', reason?, ... }.
 */
export function computeStrictVerdict(frame) {
  if (!frame || typeof frame !== "object" || Array.isArray(frame)) {
    return { verdict: "ACCEPTANCE_FAIL", reason: "frame_not_object" };
  }

  // Infrastructure must have succeeded
  if (frame.ok !== true) {
    return {
      verdict: "ACCEPTANCE_FAIL",
      reason: "frame_ok_not_true",
      detail: { smokeReason: frame.reason ?? null, phase: frame.phase ?? null },
    };
  }

  // Redirect gate: pageUrl must remain loopback if present
  if (frame.pageUrl !== undefined && frame.pageUrl !== null) {
    const urlCheck = validateLoopbackTarget(String(frame.pageUrl));
    if (!urlCheck.ok) {
      return { verdict: "ACCEPTANCE_FAIL", reason: "redirect_outside_loopback", pageUrl: frame.pageUrl };
    }
  }

  // Page errors must be absent or an empty array
  const { pageErrors } = frame;
  if (pageErrors !== undefined && pageErrors !== null) {
    if (!Array.isArray(pageErrors)) {
      return { verdict: "ACCEPTANCE_FAIL", reason: "page_errors_malformed" };
    }
    if (pageErrors.length > 0) {
      return {
        verdict: "ACCEPTANCE_FAIL",
        reason: "page_errors_present",
        errorCount: pageErrors.length,
        detail: pageErrors,
      };
    }
  }

  // smokeResult must be a plain non-null object
  const { smokeResult } = frame;
  if (
    smokeResult === null ||
    smokeResult === undefined ||
    typeof smokeResult !== "object" ||
    Array.isArray(smokeResult)
  ) {
    return { verdict: "ACCEPTANCE_FAIL", reason: "smoke_result_not_object" };
  }

  // Reject safeSerialize sentinel { __type: 'undefined' }
  if (Object.prototype.hasOwnProperty.call(smokeResult, "__type")) {
    return { verdict: "ACCEPTANCE_FAIL", reason: "smoke_result_not_object" };
  }

  // Semantic success must be explicit
  if (smokeResult.ok !== true) {
    return { verdict: "ACCEPTANCE_FAIL", reason: "smoke_ok_not_true", detail: smokeResult };
  }

  // failures: must be absent, null, or an empty Array
  const { failures } = smokeResult;
  if (failures !== undefined && failures !== null) {
    if (!Array.isArray(failures)) {
      return { verdict: "ACCEPTANCE_FAIL", reason: "smoke_failures_malformed" };
    }
    if (failures.length > 0) {
      return {
        verdict: "ACCEPTANCE_FAIL",
        reason: "smoke_failures",
        failureCount: failures.length,
        detail: failures,
      };
    }
  }

  // failedChecks: same rules
  const { failedChecks } = smokeResult;
  if (failedChecks !== undefined && failedChecks !== null) {
    if (!Array.isArray(failedChecks)) {
      return { verdict: "ACCEPTANCE_FAIL", reason: "smoke_failed_checks_malformed" };
    }
    if (failedChecks.length > 0) {
      return {
        verdict: "ACCEPTANCE_FAIL",
        reason: "smoke_failed_checks",
        failureCount: failedChecks.length,
        detail: failedChecks,
      };
    }
  }

  return { verdict: "ACCEPTANCE_PASS", smokeName: frame.smokeName, smokeResult };
}

// ── Entry point ───────────────────────────────────────────────────────────────

function isEntryPoint() {
  try {
    return process.argv[1] === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  const smokeName = process.argv[2];
  const rawTargetUrl = process.env.ASYNCSCENE_ACCEPTANCE_URL || "http://localhost:8080";

  function outputResult(result, exitCode) {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    process.exit(exitCode);
  }

  if (!smokeName) {
    outputResult({ verdict: "ACCEPTANCE_FAIL", reason: "arg_missing" }, 2);
  }

  // Egress gate: reject non-loopback targets before any execution
  const urlCheck = validateLoopbackTarget(rawTargetUrl);
  if (!urlCheck.ok) {
    outputResult({ verdict: "ACCEPTANCE_FAIL", reason: "target_url_rejected", detail: urlCheck }, 1);
  }

  // Runner path — overridable via env for offline testing
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const legacyRunner = process.env.ACCEPTANCE_RUNNER_PATH
    ? path.resolve(process.env.ACCEPTANCE_RUNNER_PATH)
    : path.join(__dirname, "run-asyncscene-smoke.mjs");

  // Spawn legacy runner as bounded child process
  const child = spawnSync(process.execPath, [legacyRunner, smokeName], {
    env: { ...process.env, ASYNCSCENE_SMOKE_URL: rawTargetUrl },
    timeout: CHILD_TIMEOUT_MS,
    encoding: "utf8",
  });

  // Spawn error (includes ETIMEDOUT on some Node versions)
  if (child.error) {
    const isTimeout = child.error.code === "ETIMEDOUT";
    outputResult(
      {
        verdict: "ACCEPTANCE_FAIL",
        reason: isTimeout ? "child_timeout" : "child_spawn_failed",
        detail: { message: child.error.message, code: child.error.code ?? null },
        smokeName,
      },
      1,
    );
  }

  // Killed by signal (SIGTERM from timeout)
  if (child.status === null && child.signal) {
    outputResult(
      { verdict: "ACCEPTANCE_FAIL", reason: "child_timeout", signal: child.signal, smokeName },
      1,
    );
  }

  // Parse exactly one bounded frame from stdout
  const parseResult = parseSmokeBoundedFrame(child.stdout || "");
  if (!parseResult.ok) {
    outputResult(
      {
        verdict: "ACCEPTANCE_FAIL",
        reason: "frame_parse_failed",
        detail: parseResult,
        childStatus: child.status,
        smokeName,
      },
      1,
    );
  }

  // Child process must exit cleanly
  if (child.status !== 0) {
    outputResult(
      {
        verdict: "ACCEPTANCE_FAIL",
        reason: "child_nonzero_exit",
        childStatus: child.status,
        frame: parseResult.frame,
        smokeName,
      },
      1,
    );
  }

  // Apply strict semantic verdict
  const verdict = computeStrictVerdict(parseResult.frame);
  outputResult(
    { ...verdict, childStatus: child.status },
    verdict.verdict === "ACCEPTANCE_PASS" ? 0 : 1,
  );
}
