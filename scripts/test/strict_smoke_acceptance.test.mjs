import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import os from "node:os";

import {
  validateLoopbackTarget,
  parseSmokeBoundedFrame,
  computeStrictVerdict,
} from "../run-asyncscene-acceptance.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const acceptanceScript = path.resolve(__dirname, "../run-asyncscene-acceptance.mjs");

// Helpers ─────────────────────────────────────────────────────────────────────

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

function strictVerdict(frame, expected = { smokeName: "testSmoke", authorizedOrigin: "http://localhost:8080" }) {
  return computeStrictVerdict(frame, expected);
}

function wrapFrame(obj) {
  return `BEGIN_SMOKE_RESULT\n${JSON.stringify(obj, null, 2)}\nEND_SMOKE_RESULT\n`;
}

// ── Section 1: validateLoopbackTarget ─────────────────────────────────────────

test("validateLoopbackTarget: http://localhost:8080 accepted", () => {
  assert.equal(validateLoopbackTarget("http://localhost:8080").ok, true);
  assert.equal(validateLoopbackTarget("http://localhost:8080").origin, "http://localhost:8080");
});

test("validateLoopbackTarget: http://127.0.0.1:3000 accepted", () => {
  assert.equal(validateLoopbackTarget("http://127.0.0.1:3000").ok, true);
});

test("validateLoopbackTarget: http://[::1]:8080 accepted", () => {
  assert.equal(validateLoopbackTarget("http://[::1]:8080").ok, true);
});

test("validateLoopbackTarget: https://localhost accepted", () => {
  assert.equal(validateLoopbackTarget("https://localhost").ok, true);
});

test("validateLoopbackTarget: external hostname rejected", () => {
  const r = validateLoopbackTarget("https://samuray-games.github.io");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "url_not_loopback");
});

test("validateLoopbackTarget: 192.168.x.x rejected", () => {
  const r = validateLoopbackTarget("http://192.168.1.1:8080");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "url_not_loopback");
});

test("validateLoopbackTarget: non-HTTP protocol rejected", () => {
  const r = validateLoopbackTarget("file:///Users/User/index.html");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "url_protocol_not_http");
});

test("validateLoopbackTarget: malformed URL rejected", () => {
  const r = validateLoopbackTarget("not a url");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "url_parse_failed");
});

test("validateLoopbackTarget: empty string rejected", () => {
  const r = validateLoopbackTarget("");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "url_missing");
});

// ── Section 2: parseSmokeBoundedFrame ─────────────────────────────────────────

test("parseSmokeBoundedFrame: single valid frame returned", () => {
  const r = parseSmokeBoundedFrame(wrapFrame(makeFrame()));
  assert.equal(r.ok, true);
  assert.equal(r.frame.ok, true);
  assert.equal(r.frame.smokeName, "testSmoke");
});

test("parseSmokeBoundedFrame: non-frame output lines before/after are ignored", () => {
  const stdout = "prefix line\n" + wrapFrame(makeFrame()) + "suffix line\n";
  assert.equal(parseSmokeBoundedFrame(stdout).ok, true);
});

test("parseSmokeBoundedFrame: missing frame → frame_missing", () => {
  const r = parseSmokeBoundedFrame("some output without markers\n");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "frame_missing");
});

test("parseSmokeBoundedFrame: empty stdout → frame_missing", () => {
  const r = parseSmokeBoundedFrame("");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "frame_missing");
});

test("parseSmokeBoundedFrame: duplicate frames → frame_duplicate", () => {
  const stdout = wrapFrame(makeFrame()) + wrapFrame(makeFrame());
  const r = parseSmokeBoundedFrame(stdout);
  assert.equal(r.ok, false);
  assert.equal(r.reason, "frame_duplicate");
  assert.equal(r.frameCount, 2);
});

test("parseSmokeBoundedFrame: unclosed frame → frame_unclosed", () => {
  const r = parseSmokeBoundedFrame("BEGIN_SMOKE_RESULT\n{\"ok\":true}\n");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "frame_unclosed");
});

test("parseSmokeBoundedFrame: END without BEGIN → frame_close_without_open", () => {
  const r = parseSmokeBoundedFrame("END_SMOKE_RESULT\n");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "frame_close_without_open");
});

test("parseSmokeBoundedFrame: nested BEGIN inside open frame → duplicate_frame_open", () => {
  const r = parseSmokeBoundedFrame("BEGIN_SMOKE_RESULT\nBEGIN_SMOKE_RESULT\n{}\nEND_SMOKE_RESULT\n");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "duplicate_frame_open");
});

test("parseSmokeBoundedFrame: invalid JSON in frame → frame_json_parse_failed", () => {
  const r = parseSmokeBoundedFrame("BEGIN_SMOKE_RESULT\nnot json\nEND_SMOKE_RESULT\n");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "frame_json_parse_failed");
});

test("parseSmokeBoundedFrame: frame containing a JSON array → frame_not_object", () => {
  const r = parseSmokeBoundedFrame("BEGIN_SMOKE_RESULT\n[1,2,3]\nEND_SMOKE_RESULT\n");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "frame_not_object");
});

// ── Section 3: computeStrictVerdict ───────────────────────────────────────────

test("computeStrictVerdict: ACCEPTANCE_PASS on clean ok frame", () => {
  const r = strictVerdict(makeFrame());
  assert.equal(r.verdict, "ACCEPTANCE_PASS");
  assert.equal(r.smokeName, "testSmoke");
});

test("computeStrictVerdict: PASS with empty failures and failedChecks arrays", () => {
  const r = strictVerdict(makeFrame({ smokeResult: { ok: true, failures: [], failedChecks: [] } }));
  assert.equal(r.verdict, "ACCEPTANCE_PASS");
});

test("computeStrictVerdict: FAIL when frame.ok is false", () => {
  const r = strictVerdict({ ok: false, reason: "page_load_failed", phase: "page_load", pageErrors: [] });
  assert.equal(r.verdict, "ACCEPTANCE_FAIL");
  assert.equal(r.reason, "frame_ok_not_true");
});

test("computeStrictVerdict: FAIL when pageErrors is non-empty", () => {
  const r = strictVerdict(makeFrame({ pageErrors: [{ message: "ReferenceError: x not defined" }] }));
  assert.equal(r.verdict, "ACCEPTANCE_FAIL");
  assert.equal(r.reason, "page_errors_present");
  assert.equal(r.errorCount, 1);
});

test("computeStrictVerdict: FAIL when pageErrors is non-array (malformed)", () => {
  const r = strictVerdict(makeFrame({ pageErrors: "error string" }));
  assert.equal(r.verdict, "ACCEPTANCE_FAIL");
  assert.equal(r.reason, "page_errors_malformed");
});

test("computeStrictVerdict: FAIL on redirect to external URL", () => {
  const r = strictVerdict(makeFrame({ pageUrl: "https://samuray-games.github.io/AsyncScene/" }));
  assert.equal(r.verdict, "ACCEPTANCE_FAIL");
  assert.equal(r.reason, "page_origin_mismatch");
});

test("computeStrictVerdict: FAIL when smokeResult.ok is false", () => {
  const r = strictVerdict(makeFrame({ smokeResult: { ok: false, failures: ["assertion failed"] } }));
  assert.equal(r.verdict, "ACCEPTANCE_FAIL");
  assert.equal(r.reason, "smoke_ok_not_true");
});

test("computeStrictVerdict: FAIL on contradictory ok:true + non-empty failures", () => {
  const r = strictVerdict(makeFrame({ smokeResult: { ok: true, failures: ["row 42 missing", "row 7 mismatch"] } }));
  assert.equal(r.verdict, "ACCEPTANCE_FAIL");
  assert.equal(r.reason, "smoke_failures");
  assert.equal(r.failureCount, 2);
});

test("computeStrictVerdict: FAIL when failures is a non-array (malformed)", () => {
  const r = strictVerdict(makeFrame({ smokeResult: { ok: true, failures: "not an array" } }));
  assert.equal(r.verdict, "ACCEPTANCE_FAIL");
  assert.equal(r.reason, "smoke_failures_malformed");
});

test("computeStrictVerdict: FAIL when failedChecks is non-empty", () => {
  const r = strictVerdict(makeFrame({ smokeResult: { ok: true, failedChecks: ["check1"] } }));
  assert.equal(r.verdict, "ACCEPTANCE_FAIL");
  assert.equal(r.reason, "smoke_failed_checks");
  assert.equal(r.failureCount, 1);
});

test("computeStrictVerdict: FAIL when failedChecks is a non-array (malformed)", () => {
  const r = strictVerdict(makeFrame({ smokeResult: { ok: true, failedChecks: 42 } }));
  assert.equal(r.verdict, "ACCEPTANCE_FAIL");
  assert.equal(r.reason, "smoke_failed_checks_malformed");
});

test("computeStrictVerdict: FAIL when smokeResult is null", () => {
  const r = strictVerdict(makeFrame({ smokeResult: null }));
  assert.equal(r.verdict, "ACCEPTANCE_FAIL");
  assert.equal(r.reason, "smoke_result_not_object");
});

test("computeStrictVerdict: FAIL when smokeResult is safeSerialize sentinel {__type:'undefined'}", () => {
  const r = strictVerdict(makeFrame({ smokeResult: { __type: "undefined" } }));
  assert.equal(r.verdict, "ACCEPTANCE_FAIL");
  assert.equal(r.reason, "smoke_result_not_object");
});

test("computeStrictVerdict: FAIL when smokeResult is an array", () => {
  const r = strictVerdict(makeFrame({ smokeResult: [{ ok: true }] }));
  assert.equal(r.verdict, "ACCEPTANCE_FAIL");
  assert.equal(r.reason, "smoke_result_not_object");
});

test("computeStrictVerdict: FAIL when frame is null", () => {
  const r = strictVerdict(null);
  assert.equal(r.verdict, "ACCEPTANCE_FAIL");
  assert.equal(r.reason, "frame_not_object");
});

// ── Section 4: Synthetic subprocess integration (explicit test-only override) ─

function makeFakeRunner(code) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "strict-smoke-acceptance-"));
  const file = path.join(dir, "fake-runner.mjs");
  writeFileSync(file, code);
  return { dir, file };
}

function runAcceptance(fakeRunnerPath, smokeName, url = "http://localhost:8080") {
  return spawnSync(process.execPath, [acceptanceScript, smokeName], {
    env: {
      ...process.env,
      NODE_ENV: "test",
      ASYNCSCENE_ACCEPTANCE_TEST_ONLY: "1",
      ASYNCSCENE_ACCEPTANCE_URL: url,
      ACCEPTANCE_RUNNER_PATH: fakeRunnerPath,
    },
    encoding: "utf8",
  });
}

test("subprocess: non-loopback URL rejected before spawning (no runner needed)", () => {
  const result = spawnSync(process.execPath, [acceptanceScript, "testSmoke"], {
    env: { ...process.env, ASYNCSCENE_ACCEPTANCE_URL: "https://samuray-games.github.io" },
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  const out = JSON.parse(result.stdout);
  assert.equal(out.verdict, "ACCEPTANCE_FAIL");
  assert.equal(out.reason, "target_url_rejected");
});

test("computeStrictVerdict: missing pageUrl is rejected", () => {
  const { pageUrl, ...frame } = makeFrame();
  const r = strictVerdict(frame);
  assert.equal(r.reason, "page_url_missing");
});

test("computeStrictVerdict: malformed pageUrl is rejected", () => {
  const r = strictVerdict(makeFrame({ pageUrl: "not a URL" }));
  assert.equal(r.reason, "page_url_invalid");
});

test("computeStrictVerdict: missing pageErrors is rejected", () => {
  const { pageErrors, ...frame } = makeFrame();
  const r = strictVerdict(frame);
  assert.equal(r.reason, "page_errors_malformed");
});

test("computeStrictVerdict: returned smokeName must match request", () => {
  const r = strictVerdict(makeFrame({ smokeName: "otherSmoke" }));
  assert.equal(r.reason, "smoke_name_mismatch");
});

test("computeStrictVerdict: exact authorized origin is required", () => {
  const r = strictVerdict(makeFrame({ pageUrl: "http://127.0.0.1:8080/" }));
  assert.equal(r.reason, "page_origin_mismatch");
});

test("computeStrictVerdict: missing origin binding is rejected", () => {
  const r = computeStrictVerdict(makeFrame(), { smokeName: "testSmoke" });
  assert.equal(r.reason, "binding_expectation_missing");
});

test("subprocess: missing smoke name exits 2", () => {
  const result = spawnSync(process.execPath, [acceptanceScript], {
    env: { ...process.env, ASYNCSCENE_ACCEPTANCE_URL: "http://localhost:8080" },
    encoding: "utf8",
  });
  assert.equal(result.status, 2);
  const out = JSON.parse(result.stdout);
  assert.equal(out.reason, "arg_missing");
});

test("subprocess: runner override is rejected outside explicit test-only mode", () => {
  const { dir, file } = makeFakeRunner("throw new Error('must not execute');\n");
  try {
    const result = spawnSync(process.execPath, [acceptanceScript, "testSmoke"], {
      env: {
        PATH: process.env.PATH,
        NODE_ENV: "production",
        ASYNCSCENE_ACCEPTANCE_URL: "http://localhost:8080",
        ACCEPTANCE_RUNNER_PATH: file,
      },
      encoding: "utf8",
    });
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stdout).reason, "test_runner_override_rejected");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("subprocess: valid PASS frame + exit 0 → ACCEPTANCE_PASS", () => {
  const { dir, file } = makeFakeRunner([
    "import process from 'node:process';",
    "const f = {ok:true,phase:'invoke_smoke',smokeName:process.argv[2],pageTitle:'T',pageUrl:'http://localhost:8080',consoleMessages:[],pageErrors:[],smokeResult:{ok:true},smokeDurationMs:1};",
    "process.stdout.write('BEGIN_SMOKE_RESULT\\n' + JSON.stringify(f,null,2) + '\\nEND_SMOKE_RESULT\\n');",
    "process.exit(0);",
  ].join("\n"));
  try {
    const result = runAcceptance(file, "testSmoke");
    assert.equal(result.status, 0);
    assert.equal(JSON.parse(result.stdout).verdict, "ACCEPTANCE_PASS");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("subprocess: frame with page errors → ACCEPTANCE_FAIL page_errors_present", () => {
  const { dir, file } = makeFakeRunner([
    "import process from 'node:process';",
    "const f = {ok:true,phase:'invoke_smoke',smokeName:process.argv[2],pageTitle:'T',pageUrl:'http://localhost:8080',consoleMessages:[],pageErrors:[{message:'ReferenceError'}],smokeResult:{ok:true},smokeDurationMs:1};",
    "process.stdout.write('BEGIN_SMOKE_RESULT\\n' + JSON.stringify(f,null,2) + '\\nEND_SMOKE_RESULT\\n');",
    "process.exit(0);",
  ].join("\n"));
  try {
    const result = runAcceptance(file, "testSmoke");
    assert.equal(result.status, 1);
    const out = JSON.parse(result.stdout);
    assert.equal(out.verdict, "ACCEPTANCE_FAIL");
    assert.equal(out.reason, "page_errors_present");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("subprocess: child exits nonzero → ACCEPTANCE_FAIL child_nonzero_exit", () => {
  const { dir, file } = makeFakeRunner([
    "import process from 'node:process';",
    "const f = {ok:false,reason:'smoke_exception',phase:'invoke_smoke',smokeName:process.argv[2],pageTitle:null,pageUrl:'http://localhost:8080',consoleMessages:[],pageErrors:[]};",
    "process.stdout.write('BEGIN_SMOKE_RESULT\\n' + JSON.stringify(f,null,2) + '\\nEND_SMOKE_RESULT\\n');",
    "process.exit(1);",
  ].join("\n"));
  try {
    const result = runAcceptance(file, "testSmoke");
    assert.equal(result.status, 1);
    const out = JSON.parse(result.stdout);
    assert.equal(out.verdict, "ACCEPTANCE_FAIL");
    assert.equal(out.reason, "child_nonzero_exit");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("subprocess: no frame output → ACCEPTANCE_FAIL frame_parse_failed", () => {
  const { dir, file } = makeFakeRunner([
    "import process from 'node:process';",
    "process.stdout.write('no frame here\\n');",
    "process.exit(0);",
  ].join("\n"));
  try {
    const result = runAcceptance(file, "testSmoke");
    assert.equal(result.status, 1);
    const out = JSON.parse(result.stdout);
    assert.equal(out.verdict, "ACCEPTANCE_FAIL");
    assert.equal(out.reason, "frame_parse_failed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("subprocess: contradictory ok:true + non-empty failures → ACCEPTANCE_FAIL smoke_failures", () => {
  const { dir, file } = makeFakeRunner([
    "import process from 'node:process';",
    "const f = {ok:true,phase:'invoke_smoke',smokeName:process.argv[2],pageTitle:'T',pageUrl:'http://localhost:8080',consoleMessages:[],pageErrors:[],smokeResult:{ok:true,failures:['row 1 mismatch']},smokeDurationMs:1};",
    "process.stdout.write('BEGIN_SMOKE_RESULT\\n' + JSON.stringify(f,null,2) + '\\nEND_SMOKE_RESULT\\n');",
    "process.exit(0);",
  ].join("\n"));
  try {
    const result = runAcceptance(file, "testSmoke");
    assert.equal(result.status, 1);
    const out = JSON.parse(result.stdout);
    assert.equal(out.verdict, "ACCEPTANCE_FAIL");
    assert.equal(out.reason, "smoke_failures");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("subprocess: malformed failures field (non-array) → ACCEPTANCE_FAIL smoke_failures_malformed", () => {
  const { dir, file } = makeFakeRunner([
    "import process from 'node:process';",
    "const f = {ok:true,phase:'invoke_smoke',smokeName:process.argv[2],pageTitle:'T',pageUrl:'http://localhost:8080',consoleMessages:[],pageErrors:[],smokeResult:{ok:true,failures:'not an array'},smokeDurationMs:1};",
    "process.stdout.write('BEGIN_SMOKE_RESULT\\n' + JSON.stringify(f,null,2) + '\\nEND_SMOKE_RESULT\\n');",
    "process.exit(0);",
  ].join("\n"));
  try {
    const result = runAcceptance(file, "testSmoke");
    assert.equal(result.status, 1);
    const out = JSON.parse(result.stdout);
    assert.equal(out.verdict, "ACCEPTANCE_FAIL");
    assert.equal(out.reason, "smoke_failures_malformed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
