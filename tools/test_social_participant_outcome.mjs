import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const UI_FILE = path.join(ROOT, "AsyncScene", "Web", "social", "social-battles-ui.js");
const MIRROR_FILE = path.join(ROOT, "docs", "social", "social-battles-ui.js");

async function loadFormatter() {
  const source = await fs.readFile(UI_FILE, "utf8");
  const document = { readyState: "loading", addEventListener() {} };
  const window = { document, Game: {}, addEventListener() {}, clearInterval() {}, setInterval() {} };
  vm.runInNewContext(source, { window, document });
  return { format: window.Game.SocialBattles.recognizedOutcomeLabel, source };
}

function projection(overrides = {}) {
  return {
    phase: "final", selfSide: "A", recognizedOutcome: "A_WIN", mechanicalOutcome: "A_WIN",
    socialOutcome: "A_SUPPORT", ...overrides
  };
}

test("participant result formatter uses the canonical recognized outcome", async () => {
  const { format, source } = await loadFormatter();
  const aView = projection({ selfSide: "A", recognizedOutcome: "A_WIN" });
  const bView = projection({ selfSide: "B", recognizedOutcome: "A_WIN" });
  const aLabel = format(aView, { self: "Аня", opponent: "Боря" });
  const bLabel = format(bView, { self: "Боря", opponent: "Аня" });
  assert.equal(aLabel, "Признанный победитель: Аня");
  assert.equal(bLabel, aLabel, "both participant projections name the same winner");

  assert.equal(format(projection({ recognizedOutcome: "B_WIN" }), { self: "Аня", opponent: "Боря" }),
    "Признанный победитель: Боря");
  assert.equal(format(projection({ recognizedOutcome: "DRAW" }), { self: "Аня", opponent: "Боря" }),
    "Признанный итог: ничья");

  assert.equal(format(projection({ mechanicalOutcome: "B_WIN", socialOutcome: "B_SUPPORT", recognizedOutcome: "A_WIN" }),
    { self: "Аня", opponent: "Боря" }), "Признанный победитель: Аня", "mechanical and raw vote fields do not override the winner");
  for (const outcome of ["PENDING", undefined, "SIDEWAYS"]) {
    const view = projection({ recognizedOutcome: outcome });
    if (outcome === undefined) delete view.recognizedOutcome;
    assert.equal(format(view, { self: "Аня", opponent: "Боря" }), null, "missing or invalid result remains waiting");
  }
  assert.equal(format(projection({ phase: "revealed", recognizedOutcome: "A_WIN" }), { self: "Аня", opponent: "Боря" }), null,
    "a valid looking value before the canonical final phase is not treated as final");

  const renderBlock = source.slice(source.indexOf("function renderResult(view, names)"), source.indexOf("function dispose()", source.indexOf("function renderResult(view, names)")));
  assert.equal((renderBlock.match(/recognizedOutcomeLabel\(view, names\)/g) || []).length, 1, "renderer emits one recognized result");
  assert.doesNotMatch(renderBlock, /view\.socialOutcome|finalChoice|Поддержка толпы/,
    "the participant result card does not infer a winner from raw vote or spectator fields");
  assert.equal(await fs.readFile(UI_FILE, "utf8"), await fs.readFile(MIRROR_FILE, "utf8"), "source and docs mirror stay byte-identical");
});
