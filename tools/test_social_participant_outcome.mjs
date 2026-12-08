import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const UI_FILE = path.join(ROOT, "AsyncScene", "Web", "social", "social-battles-ui.js");

async function renderProjection(projection) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<main><div id="battlesBlock"></div></main>');
    await page.evaluate((view) => {
      window.Game = {
        SocialConfig: { read: () => ({ enabled: true, apiOrigin: "http://synthetic.invalid" }) },
        SocialSession: { SESSION_EVENT: "synthetic-session", getSession: async () => ({ sessionId: "synthetic" }) },
        SocialApi: { create: () => ({
          me: async () => ({ actorId: "viewer", allowedColors: ["y"] }),
          players: async () => ({ players: [] }),
          listBattles: async () => ({ battles: [{ battleId: "synthetic-battle", phase: "final", awaitingMyAction: false, opponentName: "Боря" }] }),
          getBattle: async () => view
        }) }
      };
    }, projection);
    await page.addScriptTag({ path: UI_FILE });
    await page.locator("#socialBattlesBlock .sb-result").waitFor();
    const card = page.locator("#socialBattlesBlock .sb-result");
    return {
      text: await card.innerText(),
      recognizedCount: await card.locator(".sb-recognized-outcome").count(),
      waitingCount: await card.locator(".sb-social").count(),
      mechanicalCount: await card.locator(".sb-outcome").count(),
      resultCount: await card.locator(".sb-result").count()
    };
  } finally {
    await browser.close();
  }
}

function projection(overrides = {}) {
  return {
    battleId: "synthetic-battle", version: 1, phase: "final", revealed: true,
    selfSide: "A", participantNames: { self: "Аня", opponent: "Боря" },
    mechanicalOutcome: "A_WIN", recognizedOutcome: "A_WIN", socialOutcome: "A_SUPPORT",
    socialVoteTrigger: "WORD_CHANGE", resolution: { hitA: true, hitB: false, pressureA: 2, pressureB: 1 },
    selections: { A: { attackType: "P", defenseType: "S", attackColor: "y", defenseColor: "y" },
      B: { attackType: "N", defenseType: "S", attackColor: "y", defenseColor: "y" } },
    committedTexts: { A: { attack: { text: "a" }, defense: { text: "b" } },
      B: { attack: { text: "c" }, defense: { text: "d" } } },
    ...overrides
  };
}

test("participant result card uses the common recognized outcome and fails closed", async (t) => {
  const aWins = await renderProjection(projection({ selfSide: "A", recognizedOutcome: "A_WIN" }));
  const bSeesSameWinner = await renderProjection(projection({ selfSide: "B", participantNames: { self: "Боря", opponent: "Аня" }, recognizedOutcome: "A_WIN" }));
  assert.match(aWins.text, /Признанный победитель: Аня/);
  assert.match(bSeesSameWinner.text, /Признанный победитель: Аня/);
  assert.equal(aWins.recognizedCount, 1);
  assert.equal(bSeesSameWinner.recognizedCount, 1);
  assert.equal(aWins.mechanicalCount, 1);
  assert.equal(bSeesSameWinner.mechanicalCount, 1);

  await t.test("recognized result is independent of mechanical outcome and raw vote bucket", async () => {
    const result = await renderProjection(projection({ mechanicalOutcome: "B_WIN", recognizedOutcome: "A_WIN", socialOutcome: "B_SUPPORT" }));
    assert.match(result.text, /Механический итог: Поражение/);
    assert.match(result.text, /Признанный победитель: Аня/);
    assert.doesNotMatch(result.text, /A_SUPPORT|B_SUPPORT|Поддержка толпы/);
  });

  await t.test("draw is shown once", async () => {
    const result = await renderProjection(projection({ mechanicalOutcome: "DRAW", recognizedOutcome: "DRAW" }));
    assert.match(result.text, /Признанный итог: ничья/);
    assert.equal(result.recognizedCount, 1);
    assert.equal(result.resultCount, 1);
  });

  for (const [label, recognizedOutcome, phase] of [
    ["pending", "PENDING", "final"], ["missing", undefined, "final"], ["invalid", "SIDEWAYS", "final"],
    ["not yet final", "A_WIN", "revealed"]
  ]) {
    await t.test(`${label} recognized data remains waiting`, async () => {
      const overrides = { phase };
      if (recognizedOutcome !== undefined) overrides.recognizedOutcome = recognizedOutcome;
      else delete overrides.recognizedOutcome;
      const result = await renderProjection(projection(overrides));
      assert.match(result.text, /Признанный итог появится после голосования/);
      assert.equal(result.recognizedCount, 0);
      assert.equal(result.waitingCount, 1);
    });
  }
});
