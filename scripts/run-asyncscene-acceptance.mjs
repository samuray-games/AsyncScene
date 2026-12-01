import process from "node:process";
import { fileURLToPath } from "node:url";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
export const MAX_SUBPROCESS_STDOUT_BYTES = 1_048_576;
const FRAME_BEGIN = "BEGIN_SMOKE_RESULT";
const FRAME_END = "END_SMOKE_RESULT";

export function validateLoopbackTarget(urlString) {
  if (typeof urlString !== "string" || urlString.length === 0) {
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

export function parseSmokeBoundedFrame(stdout) {
  if (typeof stdout !== "string") {
    return { ok: false, reason: "stdout_not_string" };
  }
  const outputBytes = Buffer.byteLength(stdout, "utf8");
  if (outputBytes > MAX_SUBPROCESS_STDOUT_BYTES) {
    return {
      ok: false,
      reason: "stdout_too_large",
      outputBytes,
      maxBytes: MAX_SUBPROCESS_STDOUT_BYTES,
    };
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

  let frame;
  try {
    frame = JSON.parse(frames[0]);
  } catch (error) {
    return { ok: false, reason: "frame_json_parse_failed", detail: error.message };
  }
  if (!frame || typeof frame !== "object" || Array.isArray(frame)) {
    return { ok: false, reason: "frame_not_object" };
  }
  return { ok: true, frame };
}

function syntheticFailure(reason, detail = {}) {
  return { verdict: "SYNTHETIC_FAIL", reason, ...detail };
}

export function computeSyntheticVerdict(frame, expected = {}) {
  if (!frame || typeof frame !== "object" || Array.isArray(frame)) {
    return syntheticFailure("frame_not_object");
  }
  if (frame.ok !== true) {
    return syntheticFailure("frame_ok_not_true", {
      detail: { smokeReason: frame.reason ?? null, phase: frame.phase ?? null },
    });
  }
  if (typeof expected.smokeName !== "string" || expected.smokeName.length === 0 ||
      typeof expected.authorizedOrigin !== "string" || expected.authorizedOrigin.length === 0) {
    return syntheticFailure("binding_expectation_missing");
  }
  if (frame.smokeName !== expected.smokeName) {
    return syntheticFailure("smoke_name_mismatch", { smokeName: frame.smokeName });
  }
  if (typeof frame.pageUrl !== "string" || frame.pageUrl.length === 0) {
    return syntheticFailure("page_url_missing");
  }
  let pageUrl;
  try {
    pageUrl = new URL(frame.pageUrl);
  } catch {
    return syntheticFailure("page_url_invalid");
  }
  const finalTarget = validateLoopbackTarget(frame.pageUrl);
  if (!finalTarget.ok || pageUrl.origin !== expected.authorizedOrigin) {
    return syntheticFailure("page_origin_mismatch", { pageUrl: frame.pageUrl });
  }
  if (!Array.isArray(frame.pageErrors)) {
    return syntheticFailure("page_errors_malformed");
  }
  if (frame.pageErrors.length > 0) {
    return syntheticFailure("page_errors_present", {
      errorCount: frame.pageErrors.length,
      detail: frame.pageErrors,
    });
  }
  const { smokeResult } = frame;
  if (!smokeResult || typeof smokeResult !== "object" || Array.isArray(smokeResult) ||
      Object.prototype.hasOwnProperty.call(smokeResult, "__type")) {
    return syntheticFailure("smoke_result_not_object");
  }
  if (smokeResult.ok !== true) {
    return syntheticFailure("smoke_ok_not_true", { detail: smokeResult });
  }
  for (const [field, malformedReason, failureReason] of [
    ["failures", "smoke_failures_malformed", "smoke_failures"],
    ["failedChecks", "smoke_failed_checks_malformed", "smoke_failed_checks"],
  ]) {
    const value = smokeResult[field];
    if (value !== undefined && value !== null) {
      if (!Array.isArray(value)) return syntheticFailure(malformedReason);
      if (value.length > 0) return syntheticFailure(failureReason, { failureCount: value.length, detail: value });
    }
  }
  return { verdict: "SYNTHETIC_PASS", smokeName: frame.smokeName, smokeResult };
}

export function interpretSyntheticSubprocessResult(child, expected) {
  if (!child || typeof child !== "object") {
    return syntheticFailure("child_result_invalid");
  }
  if (child.error) {
    return syntheticFailure(child.error.code === "ETIMEDOUT" ? "child_timeout" : "child_spawn_failed", {
      detail: { message: child.error.message, code: child.error.code ?? null },
    });
  }
  if (child.status === null && child.signal) {
    return syntheticFailure("child_timeout", { signal: child.signal });
  }
  const stdout = typeof child.stdout === "string" ? child.stdout : "";
  const parsed = parseSmokeBoundedFrame(stdout);
  if (!parsed.ok) {
    return syntheticFailure(parsed.reason === "stdout_too_large" ? "child_output_overflow" : "frame_parse_failed", {
      detail: parsed,
      childStatus: child.status,
    });
  }
  if (child.status !== 0) {
    return syntheticFailure("child_nonzero_exit", { childStatus: child.status, smokeName: expected?.smokeName });
  }
  return computeSyntheticVerdict(parsed.frame, expected);
}

function isEntryPoint() {
  try {
    return process.argv[1] === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  const smokeName = process.argv[2];
  const targetUrl = process.env.ASYNCSCENE_ACCEPTANCE_URL || "http://localhost:8080";
  const report = (result, exitCode) => {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    process.exitCode = exitCode;
  };

  if (!smokeName) {
    report({ verdict: "REAL_EXECUTION_BLOCKED", reason: "arg_missing" }, 2);
  } else {
    const target = validateLoopbackTarget(targetUrl);
    if (!target.ok) {
      report({ verdict: "REAL_EXECUTION_BLOCKED", reason: "target_url_rejected", detail: target }, 1);
    } else {
      report({
        verdict: "REAL_EXECUTION_BLOCKED",
        reason: "execution_containment_unavailable",
        details: [
          "No enforceable browser egress containment is available in this environment.",
          "No authorized server is established as reachable inside an isolated network namespace.",
        ],
        smokeName,
        authorizedOrigin: target.origin,
      }, 1);
    }
  }
}
