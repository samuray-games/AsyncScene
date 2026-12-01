import test from "node:test";
import assert from "node:assert/strict";
import { computeStrictVerdict } from "../run-asyncscene-acceptance.mjs";

// Isolated regression suite for computeStrictVerdict.
// No browser or network access required; all inputs are plain objects.

test("ACCEPTANCE_PASS: evalResult.ok:true + smokeResult.ok:true + no failure fields", () => {
  const result = computeStrictVerdict({ ok: true, value: { ok: true } });
  assert.equal(result.verdict, "ACCEPTANCE_PASS");
  assert.deepEqual(result.smokeResult, { ok: true });
});

test("ACCEPTANCE_PASS: evalResult.ok:true + smokeResult.ok:true + empty failures array", () => {
  const result = computeStrictVerdict({ ok: true, value: { ok: true, failures: [] } });
  assert.equal(result.verdict, "ACCEPTANCE_PASS");
});

test("ACCEPTANCE_PASS: evalResult.ok:true + smokeResult.ok:true + empty failedChecks array", () => {
  const result = computeStrictVerdict({ ok: true, value: { ok: true, failedChecks: [] } });
  assert.equal(result.verdict, "ACCEPTANCE_PASS");
});

test("ACCEPTANCE_PASS: evalResult.ok:true + rich smokeResult with both empty arrays", () => {
  const result = computeStrictVerdict({
    ok: true,
    value: { ok: true, failures: [], failedChecks: [], checkedCount: 42, smokeVersion: "v1" },
  });
  assert.equal(result.verdict, "ACCEPTANCE_PASS");
  assert.equal(result.smokeResult.checkedCount, 42);
});

test("ACCEPTANCE_FAIL: evalResult.ok:false (browser/infra error)", () => {
  const result = computeStrictVerdict({ ok: false, reason: "page_load_failed", error: { message: "net::ERR_CONNECTION_REFUSED" } });
  assert.equal(result.verdict, "ACCEPTANCE_FAIL");
  assert.equal(result.reason, "page_load_failed");
});

test("ACCEPTANCE_FAIL: evalResult.ok:false with smoke_timeout reason", () => {
  const result = computeStrictVerdict({ ok: false, reason: "smoke_timeout", error: { message: "Smoke timeout after 30000ms" } });
  assert.equal(result.verdict, "ACCEPTANCE_FAIL");
  assert.equal(result.reason, "smoke_timeout");
});

test("ACCEPTANCE_FAIL: evalResult.ok:false with smoke_exception reason", () => {
  const result = computeStrictVerdict({ ok: false, reason: "smoke_exception", error: { message: "ReferenceError: fn is not defined" } });
  assert.equal(result.verdict, "ACCEPTANCE_FAIL");
  assert.equal(result.reason, "smoke_exception");
});

test("ACCEPTANCE_FAIL: evalResult.ok:true + smokeResult.ok:false", () => {
  const result = computeStrictVerdict({ ok: true, value: { ok: false, failures: ["assertion failed"] } });
  assert.equal(result.verdict, "ACCEPTANCE_FAIL");
  assert.equal(result.reason, "smoke_ok_not_true");
});

test("ACCEPTANCE_FAIL: evalResult.ok:true + smokeResult.ok:true + non-empty failures", () => {
  const result = computeStrictVerdict({ ok: true, value: { ok: true, failures: ["row 42 missing", "row 7 mismatch"] } });
  assert.equal(result.verdict, "ACCEPTANCE_FAIL");
  assert.equal(result.reason, "smoke_failures");
  assert.equal(result.failureCount, 2);
});

test("ACCEPTANCE_FAIL: evalResult.ok:true + smokeResult.ok:true + non-empty failedChecks", () => {
  const result = computeStrictVerdict({ ok: true, value: { ok: true, failedChecks: ["check1"] } });
  assert.equal(result.verdict, "ACCEPTANCE_FAIL");
  assert.equal(result.reason, "smoke_failed_checks");
  assert.equal(result.failureCount, 1);
});

test("ACCEPTANCE_FAIL: evalResult.ok:true + smokeResult is null", () => {
  const result = computeStrictVerdict({ ok: true, value: null });
  assert.equal(result.verdict, "ACCEPTANCE_FAIL");
  assert.equal(result.reason, "smoke_result_not_object");
});

test("ACCEPTANCE_FAIL: evalResult.ok:true + smokeResult is safeSerialize(undefined) = {__type:'undefined'}", () => {
  // safeSerialize converts undefined to { __type: 'undefined' } which lacks ok:true
  const result = computeStrictVerdict({ ok: true, value: { __type: "undefined" } });
  assert.equal(result.verdict, "ACCEPTANCE_FAIL");
  assert.equal(result.reason, "smoke_ok_not_true");
});

test("ACCEPTANCE_FAIL: evalResult.ok:true + smokeResult is a plain string (non-object)", () => {
  const result = computeStrictVerdict({ ok: true, value: "PASS" });
  assert.equal(result.verdict, "ACCEPTANCE_FAIL");
  assert.equal(result.reason, "smoke_result_not_object");
});

test("ACCEPTANCE_FAIL: evalResult.ok:true + smokeResult is an array (non-plain-object)", () => {
  const result = computeStrictVerdict({ ok: true, value: [{ ok: true }] });
  assert.equal(result.verdict, "ACCEPTANCE_FAIL");
  assert.equal(result.reason, "smoke_result_not_object");
});

test("ACCEPTANCE_FAIL: evalResult itself is null", () => {
  const result = computeStrictVerdict(null);
  assert.equal(result.verdict, "ACCEPTANCE_FAIL");
  assert.equal(result.reason, "eval_not_ok");
});

test("ACCEPTANCE_FAIL: evalResult itself is undefined", () => {
  const result = computeStrictVerdict(undefined);
  assert.equal(result.verdict, "ACCEPTANCE_FAIL");
  assert.equal(result.reason, "eval_not_ok");
});

test("ACCEPTANCE_FAIL: evalResult.ok:true but no value field present", () => {
  const result = computeStrictVerdict({ ok: true });
  assert.equal(result.verdict, "ACCEPTANCE_FAIL");
  assert.equal(result.reason, "smoke_result_not_object");
});
