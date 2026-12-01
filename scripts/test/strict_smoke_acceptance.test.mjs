import test from "node:test";
import assert from "node:assert/strict";

import {
  buildContainmentProbeInvocation,
  computeStrictVerdict,
  interpretSubprocessResult,
  isExplicitTestMode,
  parseSmokeBoundedFrame,
  validateLoopbackTarget,
} from "../run-asyncscene-acceptance.mjs";

const EXPECTED = { smokeName: "testSmoke", authorizedOrigin: "http://localhost:8080" };

function makeFrame(overrides = {}) {
  return {
    ok: true,
    phase: "invoke_smoke",
    smokeName: "testSmoke",
    pageTitle: "Test",
    pageUrl: "http://localhost:8080",
    consoleMessages: [],
    pageErrors: [],
    smokeResult: { ok: true },
    smokeDurationMs: 42,
    ...overrides,
  };
}

function wrapFrame(frame) {
  return `BEGIN_SMOKE_RESULT\n${JSON.stringify(frame, null, 2)}\nEND_SMOKE_RESULT\n`;
}

function interpret(frame, status = 0) {
  return interpretSubprocessResult({ status, signal: null, stdout: wrapFrame(frame) }, EXPECTED);
}

test("validateLoopbackTarget accepts local http and returns exact origin", () => {
  const target = validateLoopbackTarget("http://localhost:8080/app");
  assert.equal(target.ok, true);
  assert.equal(target.origin, "http://localhost:8080");
});

test("validateLoopbackTarget accepts IPv4 and IPv6 loopback", () => {
  assert.equal(validateLoopbackTarget("http://127.0.0.1:3000").ok, true);
  assert.equal(validateLoopbackTarget("http://[::1]:8080").ok, true);
});

test("validateLoopbackTarget accepts HTTPS localhost", () => {
  assert.equal(validateLoopbackTarget("https://localhost").ok, true);
});

test("validateLoopbackTarget rejects external host and private LAN address", () => {
  assert.equal(validateLoopbackTarget("https://example.com").reason, "url_not_loopback");
  assert.equal(validateLoopbackTarget("http://192.168.1.1:8080").reason, "url_not_loopback");
});

test("validateLoopbackTarget rejects non-http protocol, malformed URL and empty input", () => {
  assert.equal(validateLoopbackTarget("file:///tmp/index.html").reason, "url_protocol_not_http");
  assert.equal(validateLoopbackTarget("not a url").reason, "url_parse_failed");
  assert.equal(validateLoopbackTarget("").reason, "url_missing");
});

test("validateLoopbackTarget rejects URL credentials", () => {
  assert.equal(validateLoopbackTarget("http://user:pass@localhost:8080").reason, "url_credentials_not_allowed");
});

test("parseSmokeBoundedFrame returns one valid frame and ignores surrounding output", () => {
  const output = `prefix\n${wrapFrame(makeFrame())}suffix\n`;
  const parsed = parseSmokeBoundedFrame(output);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.frame.smokeName, "testSmoke");
});

test("parseSmokeBoundedFrame rejects missing, empty and non-string output", () => {
  assert.equal(parseSmokeBoundedFrame("noise").reason, "frame_missing");
  assert.equal(parseSmokeBoundedFrame("").reason, "frame_missing");
  assert.equal(parseSmokeBoundedFrame(null).reason, "stdout_not_string");
});

test("parseSmokeBoundedFrame rejects duplicate, nested and unclosed markers", () => {
  assert.equal(parseSmokeBoundedFrame(wrapFrame(makeFrame()) + wrapFrame(makeFrame())).reason, "frame_duplicate");
  assert.equal(parseSmokeBoundedFrame("BEGIN_SMOKE_RESULT\nBEGIN_SMOKE_RESULT\n{}\nEND_SMOKE_RESULT\n").reason, "duplicate_frame_open");
  assert.equal(parseSmokeBoundedFrame("BEGIN_SMOKE_RESULT\n{}\n").reason, "frame_unclosed");
  assert.equal(parseSmokeBoundedFrame("END_SMOKE_RESULT\n").reason, "frame_close_without_open");
});

test("parseSmokeBoundedFrame rejects invalid JSON and non-object JSON", () => {
  assert.equal(parseSmokeBoundedFrame("BEGIN_SMOKE_RESULT\nnot json\nEND_SMOKE_RESULT\n").reason, "frame_json_parse_failed");
  assert.equal(parseSmokeBoundedFrame("BEGIN_SMOKE_RESULT\n[]\nEND_SMOKE_RESULT\n").reason, "frame_not_object");
});

test("computeStrictVerdict accepts an exact smoke and origin binding", () => {
  const result = computeStrictVerdict(makeFrame(), EXPECTED);
  assert.equal(result.verdict, "ACCEPTANCE_PASS");
  assert.equal(result.smokeName, "testSmoke");
});

test("computeStrictVerdict requires the requested smoke and authorized origin", () => {
  assert.equal(computeStrictVerdict(makeFrame(), { ...EXPECTED, smokeName: "other" }).reason, "smoke_name_mismatch");
  assert.equal(computeStrictVerdict(makeFrame({ pageUrl: "http://127.0.0.1:8080/" }), EXPECTED).reason, "page_origin_mismatch");
  assert.equal(computeStrictVerdict(makeFrame({ pageUrl: "https://example.com" }), EXPECTED).reason, "page_origin_mismatch");
  assert.equal(computeStrictVerdict(makeFrame(), { smokeName: "testSmoke" }).reason, "binding_expectation_missing");
});

test("computeStrictVerdict requires a valid pageUrl", () => {
  const { pageUrl: _removed, ...missing } = makeFrame();
  assert.equal(computeStrictVerdict(missing, EXPECTED).reason, "page_url_missing");
  assert.equal(computeStrictVerdict(makeFrame({ pageUrl: "not a URL" }), EXPECTED).reason, "page_url_invalid");
});

test("computeStrictVerdict requires an empty pageErrors array", () => {
  const { pageErrors: _removed, ...missing } = makeFrame();
  assert.equal(computeStrictVerdict(missing, EXPECTED).reason, "page_errors_malformed");
  assert.equal(computeStrictVerdict(makeFrame({ pageErrors: "error" }), EXPECTED).reason, "page_errors_malformed");
  assert.equal(computeStrictVerdict(makeFrame({ pageErrors: [{ message: "error" }] }), EXPECTED).reason, "page_errors_present");
});

test("computeStrictVerdict fails when frame infrastructure status is false", () => {
  assert.equal(computeStrictVerdict({ ok: false, reason: "page_load_failed" }, EXPECTED).reason, "frame_ok_not_true");
  assert.equal(computeStrictVerdict(null, EXPECTED).reason, "frame_not_object");
});

test("computeStrictVerdict requires explicit smoke success", () => {
  assert.equal(computeStrictVerdict(makeFrame({ smokeResult: null }), EXPECTED).reason, "smoke_result_not_object");
  assert.equal(computeStrictVerdict(makeFrame({ smokeResult: [] }), EXPECTED).reason, "smoke_result_not_object");
  assert.equal(computeStrictVerdict(makeFrame({ smokeResult: { __type: "undefined" } }), EXPECTED).reason, "smoke_result_not_object");
  assert.equal(computeStrictVerdict(makeFrame({ smokeResult: { ok: false } }), EXPECTED).reason, "smoke_ok_not_true");
});

test("computeStrictVerdict rejects malformed or non-empty failures and failedChecks", () => {
  assert.equal(computeStrictVerdict(makeFrame({ smokeResult: { ok: true, failures: "bad" } }), EXPECTED).reason, "smoke_failures_malformed");
  assert.equal(computeStrictVerdict(makeFrame({ smokeResult: { ok: true, failures: ["bad"] } }), EXPECTED).reason, "smoke_failures");
  assert.equal(computeStrictVerdict(makeFrame({ smokeResult: { ok: true, failedChecks: 42 } }), EXPECTED).reason, "smoke_failed_checks_malformed");
  assert.equal(computeStrictVerdict(makeFrame({ smokeResult: { ok: true, failedChecks: ["bad"] } }), EXPECTED).reason, "smoke_failed_checks");
  assert.equal(computeStrictVerdict(makeFrame({ smokeResult: { ok: true, failures: [], failedChecks: [] } }), EXPECTED).verdict, "ACCEPTANCE_PASS");
});

test("synthetic child result: clean bounded frame passes", () => {
  const outcome = interpret(makeFrame());
  assert.equal(outcome.exitCode, 0);
  assert.equal(outcome.result.verdict, "ACCEPTANCE_PASS");
});

test("synthetic child result: page errors and origin/name mismatch fail", () => {
  assert.equal(interpret(makeFrame({ pageErrors: [{ message: "error" }] })).result.reason, "page_errors_present");
  assert.equal(interpret(makeFrame({ smokeName: "different" })).result.reason, "smoke_name_mismatch");
  assert.equal(interpret(makeFrame({ pageUrl: "https://example.com" })).result.reason, "page_origin_mismatch");
});

test("synthetic child result: nonzero exit fails even with a valid frame", () => {
  const outcome = interpret(makeFrame(), 7);
  assert.equal(outcome.exitCode, 1);
  assert.equal(outcome.result.reason, "child_nonzero_exit");
});

test("synthetic child result: absent or malformed frame fails closed", () => {
  assert.equal(interpretSubprocessResult({ status: 0, stdout: "" }, EXPECTED).result.reason, "frame_parse_failed");
  assert.equal(interpretSubprocessResult({ status: 0, stdout: "BEGIN_SMOKE_RESULT\nnope\nEND_SMOKE_RESULT\n" }, EXPECTED).result.reason, "frame_parse_failed");
});

test("synthetic child result: contradictory success and malformed failure fields fail", () => {
  assert.equal(interpret(makeFrame({ smokeResult: { ok: true, failures: ["mismatch"] } })).result.reason, "smoke_failures");
  assert.equal(interpret(makeFrame({ smokeResult: { ok: true, failures: "bad" } })).result.reason, "smoke_failures_malformed");
});

test("synthetic child result: timeout errors and signals fail closed", () => {
  assert.equal(interpretSubprocessResult({ error: Object.assign(new Error("timeout"), { code: "ETIMEDOUT" }) }, EXPECTED).result.reason, "child_timeout");
  assert.equal(interpretSubprocessResult({ status: null, signal: "SIGTERM" }, EXPECTED).result.reason, "child_timeout");
});

test("ACCEPTANCE_RUNNER_PATH is only enabled by explicit test-only mode", () => {
  assert.equal(isExplicitTestMode({ NODE_ENV: "production", ASYNCSCENE_ACCEPTANCE_TEST_ONLY: "1" }), false);
  assert.equal(isExplicitTestMode({ NODE_ENV: "test", ASYNCSCENE_ACCEPTANCE_TEST_ONLY: "1" }), true);
  assert.equal(isExplicitTestMode({ NODE_ENV: "test" }), false);
});

test("network containment preflight requires a kernel network namespace", () => {
  const invocation = buildContainmentProbeInvocation();
  assert.equal(invocation.command, "/usr/bin/bwrap");
  assert.ok(invocation.args.includes("--unshare-net"));
  assert.ok(invocation.args.includes("--unshare-pid"));
  assert.ok(invocation.args.includes("/run"));
  assert.ok(invocation.args.includes("/bin/true"));
});
