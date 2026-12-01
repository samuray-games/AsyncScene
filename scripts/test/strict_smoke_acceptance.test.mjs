import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  computeSyntheticVerdict,
  interpretSyntheticSubprocessResult,
  MAX_SUBPROCESS_STDOUT_BYTES,
  parseSmokeBoundedFrame,
  validateLoopbackTarget,
} from "../run-asyncscene-acceptance.mjs";

const EXPECTED = { smokeName: "testSmoke", authorizedOrigin: "http://localhost:8080" };
const SOURCE = readFileSync(new URL("../run-asyncscene-acceptance.mjs", import.meta.url), "utf8");

function makeFrame(overrides = {}) {
  return {
    ok: true,
    phase: "invoke_smoke",
    smokeName: "testSmoke",
    pageTitle: "Test",
    pageUrl: "http://localhost:8080/app",
    consoleMessages: [],
    pageErrors: [],
    smokeResult: { ok: true },
    ...overrides,
  };
}

function wrapFrame(frame) {
  return `BEGIN_SMOKE_RESULT\n${JSON.stringify(frame)}\nEND_SMOKE_RESULT\n`;
}

function syntheticChild(frame, status = 0) {
  return { status, signal: null, stdout: wrapFrame(frame) };
}

test("validateLoopbackTarget accepts loopback hosts and returns an exact origin", () => {
  assert.equal(validateLoopbackTarget("http://localhost:8080/path").origin, "http://localhost:8080");
  assert.equal(validateLoopbackTarget("http://127.0.0.1:8080").ok, true);
  assert.equal(validateLoopbackTarget("http://[::1]:8080").ok, true);
});

test("validateLoopbackTarget rejects external, malformed, credentialed and non-http URLs", () => {
  assert.equal(validateLoopbackTarget("https://example.com").reason, "url_not_loopback");
  assert.equal(validateLoopbackTarget("http://192.168.1.3").reason, "url_not_loopback");
  assert.equal(validateLoopbackTarget("file:///tmp/index.html").reason, "url_protocol_not_http");
  assert.equal(validateLoopbackTarget("http://a:b@localhost").reason, "url_credentials_not_allowed");
  assert.equal(validateLoopbackTarget("bad url").reason, "url_parse_failed");
  assert.equal(validateLoopbackTarget("").reason, "url_missing");
});

test("parseSmokeBoundedFrame accepts one frame and ignores outside lines", () => {
  const result = parseSmokeBoundedFrame(`noise\n${wrapFrame(makeFrame())}tail\n`);
  assert.equal(result.ok, true);
  assert.equal(result.frame.smokeName, "testSmoke");
});

test("parseSmokeBoundedFrame rejects absent, non-string and malformed frames", () => {
  assert.equal(parseSmokeBoundedFrame("").reason, "frame_missing");
  assert.equal(parseSmokeBoundedFrame(null).reason, "stdout_not_string");
  assert.equal(parseSmokeBoundedFrame("BEGIN_SMOKE_RESULT\nnope\nEND_SMOKE_RESULT\n").reason, "frame_json_parse_failed");
  assert.equal(parseSmokeBoundedFrame("BEGIN_SMOKE_RESULT\n[]\nEND_SMOKE_RESULT\n").reason, "frame_not_object");
});

test("parseSmokeBoundedFrame rejects duplicate and unbalanced markers", () => {
  assert.equal(parseSmokeBoundedFrame(wrapFrame(makeFrame()) + wrapFrame(makeFrame())).reason, "frame_duplicate");
  assert.equal(parseSmokeBoundedFrame("BEGIN_SMOKE_RESULT\nBEGIN_SMOKE_RESULT\n{}\nEND_SMOKE_RESULT\n").reason, "duplicate_frame_open");
  assert.equal(parseSmokeBoundedFrame("BEGIN_SMOKE_RESULT\n{}\n").reason, "frame_unclosed");
  assert.equal(parseSmokeBoundedFrame("END_SMOKE_RESULT\n").reason, "frame_close_without_open");
});

test("parser enforces the explicit UTF-8 byte output cap", () => {
  assert.equal(MAX_SUBPROCESS_STDOUT_BYTES, 1_048_576);
  const result = parseSmokeBoundedFrame("x".repeat(MAX_SUBPROCESS_STDOUT_BYTES + 1));
  assert.equal(result.ok, false);
  assert.equal(result.reason, "stdout_too_large");
  assert.equal(result.maxBytes, MAX_SUBPROCESS_STDOUT_BYTES);
});

test("synthetic verdict uses a distinct pass label", () => {
  const result = computeSyntheticVerdict(makeFrame(), EXPECTED);
  assert.equal(result.verdict, "SYNTHETIC_PASS");
  assert.notEqual(result.verdict, "ACCEPTANCE_PASS");
});

test("synthetic verdict requires requested smoke name and exact authorized origin", () => {
  assert.equal(computeSyntheticVerdict(makeFrame({ smokeName: "other" }), EXPECTED).reason, "smoke_name_mismatch");
  assert.equal(computeSyntheticVerdict(makeFrame({ pageUrl: "http://127.0.0.1:8080" }), EXPECTED).reason, "page_origin_mismatch");
  assert.equal(computeSyntheticVerdict(makeFrame({ pageUrl: "https://example.com" }), EXPECTED).reason, "page_origin_mismatch");
  assert.equal(computeSyntheticVerdict(makeFrame(), { smokeName: "testSmoke" }).reason, "binding_expectation_missing");
});

test("synthetic verdict requires pageUrl and pageErrors", () => {
  const { pageUrl: _pageUrl, ...noUrl } = makeFrame();
  const { pageErrors: _pageErrors, ...noErrors } = makeFrame();
  assert.equal(computeSyntheticVerdict(noUrl, EXPECTED).reason, "page_url_missing");
  assert.equal(computeSyntheticVerdict(makeFrame({ pageUrl: "not a URL" }), EXPECTED).reason, "page_url_invalid");
  assert.equal(computeSyntheticVerdict(noErrors, EXPECTED).reason, "page_errors_malformed");
  assert.equal(computeSyntheticVerdict(makeFrame({ pageErrors: "bad" }), EXPECTED).reason, "page_errors_malformed");
  assert.equal(computeSyntheticVerdict(makeFrame({ pageErrors: [{ message: "bad" }] }), EXPECTED).reason, "page_errors_present");
});

test("synthetic verdict requires frame and smoke success", () => {
  assert.equal(computeSyntheticVerdict(null, EXPECTED).reason, "frame_not_object");
  assert.equal(computeSyntheticVerdict(makeFrame({ ok: false }), EXPECTED).reason, "frame_ok_not_true");
  assert.equal(computeSyntheticVerdict(makeFrame({ smokeResult: null }), EXPECTED).reason, "smoke_result_not_object");
  assert.equal(computeSyntheticVerdict(makeFrame({ smokeResult: { __type: "undefined" } }), EXPECTED).reason, "smoke_result_not_object");
  assert.equal(computeSyntheticVerdict(makeFrame({ smokeResult: { ok: false } }), EXPECTED).reason, "smoke_ok_not_true");
});

test("synthetic verdict rejects malformed and non-empty failures", () => {
  assert.equal(computeSyntheticVerdict(makeFrame({ smokeResult: { ok: true, failures: "bad" } }), EXPECTED).reason, "smoke_failures_malformed");
  assert.equal(computeSyntheticVerdict(makeFrame({ smokeResult: { ok: true, failures: ["bad"] } }), EXPECTED).reason, "smoke_failures");
  assert.equal(computeSyntheticVerdict(makeFrame({ smokeResult: { ok: true, failedChecks: 42 } }), EXPECTED).reason, "smoke_failed_checks_malformed");
  assert.equal(computeSyntheticVerdict(makeFrame({ smokeResult: { ok: true, failedChecks: ["bad"] } }), EXPECTED).reason, "smoke_failed_checks");
});

test("synthetic subprocess result remains synthetic on success", () => {
  const result = interpretSyntheticSubprocessResult(syntheticChild(makeFrame()), EXPECTED);
  assert.equal(result.verdict, "SYNTHETIC_PASS");
});

test("synthetic subprocess errors, signals, nonzero status and malformed frames fail", () => {
  assert.equal(interpretSyntheticSubprocessResult({ error: Object.assign(new Error("timeout"), { code: "ETIMEDOUT" }) }, EXPECTED).reason, "child_timeout");
  assert.equal(interpretSyntheticSubprocessResult({ status: null, signal: "SIGTERM" }, EXPECTED).reason, "child_timeout");
  assert.equal(interpretSyntheticSubprocessResult(syntheticChild(makeFrame(), 3), EXPECTED).reason, "child_nonzero_exit");
  assert.equal(interpretSyntheticSubprocessResult({ status: 0, stdout: "" }, EXPECTED).reason, "frame_parse_failed");
});

test("synthetic subprocess output overflow is a failure", () => {
  const result = interpretSyntheticSubprocessResult({
    status: 0,
    stdout: "x".repeat(MAX_SUBPROCESS_STDOUT_BYTES + 1),
  }, EXPECTED);
  assert.equal(result.verdict, "SYNTHETIC_FAIL");
  assert.equal(result.reason, "child_output_overflow");
});

test("real browser mode is unconditionally fail-closed without established containment", () => {
  assert.match(SOURCE, /REAL_EXECUTION_BLOCKED/);
  assert.match(SOURCE, /execution_containment_unavailable/);
  assert.match(SOURCE, /No authorized server is established as reachable inside an isolated network namespace/);
});

test("adapter has no arbitrary runner, browser launcher, broad root bind or ordinary pass label", () => {
  assert.doesNotMatch(SOURCE, /ACCEPTANCE_RUNNER_PATH/);
  assert.doesNotMatch(SOURCE, /spawnSync|child_process|bwrap/);
  assert.doesNotMatch(SOURCE, /--ro-bind\s+\/\s+\//);
  assert.doesNotMatch(SOURCE, /ACCEPTANCE_PASS/);
});

test("legacy runner remains outside the acceptance adapter source", () => {
  assert.doesNotMatch(SOURCE, /run-asyncscene-smoke\.mjs/);
  assert.equal(fileURLToPath(new URL("../run-asyncscene-acceptance.mjs", import.meta.url)).endsWith("run-asyncscene-acceptance.mjs"), true);
});
