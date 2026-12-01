import { spawnSync } from "node:child_process";
import { realpathSync, statSync } from "node:fs";
import os from "node:os";
import process from "node:process";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Strict acceptance adapter — subprocess wrapper around run-asyncscene-smoke.mjs.
// Does NOT perform browser navigation directly. Spawns the legacy runner and
// parses exactly one BEGIN_SMOKE_RESULT / END_SMOKE_RESULT bounded frame from
// its stdout, then applies a strict semantic verdict.

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const CHILD_TIMEOUT_MS = 120000;
const CONTAINMENT_PROBE_TIMEOUT_MS = 5000;
const BWRAP_PATH = "/usr/bin/bwrap";
const SANDBOX_PATH = "/usr/bin:/bin";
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
  if (parsed.username || parsed.password) {
    return { ok: false, reason: "url_credentials_not_allowed" };
  }
  const host = parsed.hostname.toLowerCase();
  if (!LOOPBACK_HOSTS.has(host)) {
    return { ok: false, reason: "url_not_loopback", host };
  }
  return { ok: true, origin: parsed.origin };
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
export function computeStrictVerdict(frame, expected = {}) {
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

  if (typeof expected.smokeName !== "string" || expected.smokeName.length === 0 ||
      typeof expected.authorizedOrigin !== "string" || expected.authorizedOrigin.length === 0) {
    return { verdict: "ACCEPTANCE_FAIL", reason: "binding_expectation_missing" };
  }
  if (frame.smokeName !== expected.smokeName) {
    return { verdict: "ACCEPTANCE_FAIL", reason: "smoke_name_mismatch", smokeName: frame.smokeName };
  }

  // A successful frame must bind the final page to the exact requested origin.
  if (typeof frame.pageUrl !== "string" || frame.pageUrl.length === 0) {
    return { verdict: "ACCEPTANCE_FAIL", reason: "page_url_missing" };
  }
  let pageUrl;
  try {
    pageUrl = new URL(frame.pageUrl);
  } catch {
    return { verdict: "ACCEPTANCE_FAIL", reason: "page_url_invalid" };
  }
  const finalTargetCheck = validateLoopbackTarget(frame.pageUrl);
  if (!finalTargetCheck.ok || pageUrl.origin !== expected.authorizedOrigin) {
    return { verdict: "ACCEPTANCE_FAIL", reason: "page_origin_mismatch", pageUrl: frame.pageUrl };
  }

  // pageErrors is a mandatory field; only an empty array is acceptable.
  const { pageErrors } = frame;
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

export function isExplicitTestMode(env) {
  return env?.NODE_ENV === "test" && env?.ASYNCSCENE_ACCEPTANCE_TEST_ONLY === "1";
}

export function interpretSubprocessResult(child, expected) {
  if (child.error) {
    const isTimeout = child.error.code === "ETIMEDOUT";
    return {
      result: {
        verdict: "ACCEPTANCE_FAIL",
        reason: isTimeout ? "child_timeout" : "child_spawn_failed",
        detail: { message: child.error.message, code: child.error.code ?? null },
        smokeName: expected.smokeName,
      },
      exitCode: 1,
    };
  }
  if (child.status === null && child.signal) {
    return {
      result: { verdict: "ACCEPTANCE_FAIL", reason: "child_timeout", signal: child.signal, smokeName: expected.smokeName },
      exitCode: 1,
    };
  }

  const parseResult = parseSmokeBoundedFrame(child.stdout || "");
  if (!parseResult.ok) {
    return {
      result: {
        verdict: "ACCEPTANCE_FAIL",
        reason: "frame_parse_failed",
        detail: parseResult,
        childStatus: child.status,
        smokeName: expected.smokeName,
      },
      exitCode: 1,
    };
  }
  if (child.status !== 0) {
    return {
      result: {
        verdict: "ACCEPTANCE_FAIL",
        reason: "child_nonzero_exit",
        childStatus: child.status,
        frame: parseResult.frame,
        smokeName: expected.smokeName,
      },
      exitCode: 1,
    };
  }
  const verdict = computeStrictVerdict(parseResult.frame, expected);
  return { result: { ...verdict, childStatus: child.status }, exitCode: verdict.verdict === "ACCEPTANCE_PASS" ? 0 : 1 };
}

export function buildContainmentProbeInvocation() {
  return {
    command: BWRAP_PATH,
    args: ["--unshare-net", "--unshare-pid", "--die-with-parent", "--ro-bind", "/", "/", "--tmpfs", "/run", "--proc", "/proc", "--dev", "/dev", "--", "/bin/true"],
  };
}

function safeTestRunnerPath(candidate) {
  try {
    const tempRoot = realpathSync(os.tmpdir());
    const resolved = realpathSync(path.resolve(candidate));
    const relative = path.relative(tempRoot, resolved);
    const firstDirectory = relative.split(path.sep)[0];
    return relative.length > 0 && !relative.startsWith(`..${path.sep}`) &&
      firstDirectory.startsWith("strict-smoke-acceptance-") &&
      path.basename(resolved) === "fake-runner.mjs" && statSync(resolved).isFile()
      ? resolved
      : null;
  } catch {
    return null;
  }
}

function spawnOptions(timeout) {
  return {
    timeout,
    encoding: "utf8",
    env: { PATH: SANDBOX_PATH, LANG: "C", LC_ALL: "C" },
  };
}

function verifyNetworkContainment() {
  const probe = buildContainmentProbeInvocation();
  return spawnSync(probe.command, probe.args, spawnOptions(CONTAINMENT_PROBE_TIMEOUT_MS));
}

function runContainedLegacyRunner(legacyRunner, smokeName, targetUrl) {
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  return spawnSync(BWRAP_PATH, [
    "--unshare-net", "--unshare-pid", "--die-with-parent", "--ro-bind", "/", "/",
    "--tmpfs", "/run", "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp", "--clearenv",
    "--setenv", "PATH", SANDBOX_PATH,
    "--setenv", "HOME", "/tmp",
    "--setenv", "ASYNCSCENE_SMOKE_URL", targetUrl,
    "--chdir", projectRoot, "--", process.execPath, legacyRunner, smokeName,
  ], spawnOptions(CHILD_TIMEOUT_MS));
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

  const runnerOverride = process.env.ACCEPTANCE_RUNNER_PATH;
  const explicitTestOnly = isExplicitTestMode(process.env);
  let child;
  if (runnerOverride) {
    const testRunner = explicitTestOnly ? safeTestRunnerPath(runnerOverride) : null;
    if (!testRunner) {
      outputResult({ verdict: "ACCEPTANCE_FAIL", reason: "test_runner_override_rejected", smokeName }, 1);
    }
    // Test fixtures are synthetic Node children, never the legacy browser runner.
    child = spawnSync(process.execPath, [testRunner, smokeName], {
      ...spawnOptions(CHILD_TIMEOUT_MS),
      env: {
        PATH: SANDBOX_PATH,
        NODE_ENV: "test",
        ASYNCSCENE_SMOKE_URL: rawTargetUrl,
      },
    });
  } else {
    // Probe the kernel network namespace before any browser-capable child launch.
    const containment = verifyNetworkContainment();
    if (containment.error || containment.status !== 0) {
      outputResult({
        verdict: "ACCEPTANCE_FAIL",
        reason: "execution_containment_unavailable",
        detail: { code: containment.error?.code ?? null, status: containment.status, signal: containment.signal },
        smokeName,
      }, 1);
    }
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const legacyRunner = path.join(__dirname, "run-asyncscene-smoke.mjs");
    child = runContainedLegacyRunner(legacyRunner, smokeName, rawTargetUrl);
  }

  const outcome = interpretSubprocessResult(child, {
    smokeName,
    authorizedOrigin: urlCheck.origin,
  });
  outputResult(outcome.result, outcome.exitCode);
}
