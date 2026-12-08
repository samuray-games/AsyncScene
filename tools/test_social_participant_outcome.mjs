import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const UI_FILE = path.join(ROOT, "AsyncScene", "Web", "social", "social-battles-ui.js");

const projection = (overrides = {}) => ({
  battleId: "synthetic-battle", version: 1, phase: "final", revealed: true, selfSide: "A",
  participantNames: { self: "Аня", opponent: "Боря" }, mechanicalOutcome: "A_WIN",
  recognizedOutcome: "A_WIN", socialOutcome: "A_SUPPORT", socialVoteTrigger: "AUTHORED_TEXT",
  resolution: { hitA: true, hitB: false, pressureA: 2, pressureB: 1 },
  selections: {
    A: { attackType: "P", defenseType: "S", attackColor: "y", defenseColor: "y" },
    B: { attackType: "N", defenseType: "S", attackColor: "y", defenseColor: "y" }
  },
  committedTexts: {
    A: { attack: { text: "a" }, defense: { text: "b" } },
    B: { attack: { text: "c" }, defense: { text: "d" } }
  },
  ...overrides
});

async function resultCard(browser, view) {
  const page = await browser.newPage();
  try {
    await page.setContent('<main><div id="battlesBlock"></div></main>');
    await page.evaluate((battle) => {
      window.Game = {
        SocialConfig: { read: () => ({ enabled: true, apiOrigin: "http://synthetic.invalid" }) },
        SocialSession: { SESSION_EVENT: "synthetic-session", getSession: async () => ({ sessionId: "synthetic" }) },
        SocialApi: { create: () => ({
          me: async () => ({ actorId: "viewer", allowedColors: ["y"] }),
          players: async () => ({ players: [] }),
          listBattles: async () => ({ battles: [{ battleId: battle.battleId, phase: battle.phase, awaitingMyAction: false }]}),
          getBattle: async () => battle
        }) }
      };
    }, view);
    await page.addScriptTag({ path: UI_FILE });
    const card = page.locator("#socialBattlesBlock .sb-result");
    await card.waitFor();
    return {
      text: await card.innerText(),
      winnerCount: await card.locator(".sb-recognized-outcome").count(),
      waitingCount: await card.locator(".sb-social").count(),
      mechanicalCount: await card.locator(".sb-outcome").count(),
      cardCount: await page.locator("#socialBattlesBlock .sb-result").count()
    };
  } finally {
    await page.close();
  }
}

test("participant result card distinguishes no-vote from an active vote", async (t) => {
  const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--no-sandbox"] });
  t.after(() => browser.close());

  const aWins = await resultCard(browser, projection({ selfSide: "A", recognizedOutcome: "A_WIN" }));
  const bSeesSameWinner = await resultCard(browser, projection({
    selfSide: "B", participantNames: { self: "Боря", opponent: "Аня" }, recognizedOutcome: "A_WIN"
  }));
  assert.match(aWins.text, /Признанный победитель: Аня/);
  assert.match(bSeesSameWinner.text, /Признанный победитель: Аня/);
  assert.equal(aWins.winnerCount, 1);
  assert.equal(bSeesSameWinner.winnerCount, 1);
  assert.equal(aWins.cardCount, 1);

  const draw = await resultCard(browser, projection({ mechanicalOutcome: "DRAW", recognizedOutcome: "DRAW" }));
  assert.match(draw.text, /Признанный итог: ничья/);
  assert.equal(draw.winnerCount, 1);

  const overriddenMechanics = await resultCard(browser, projection({
    mechanicalOutcome: "B_WIN", recognizedOutcome: "A_WIN", socialOutcome: "B_SUPPORT"
  }));
  assert.match(overriddenMechanics.text, /Механический итог: Поражение/);
  assert.match(overriddenMechanics.text, /Признанный победитель: Аня/);
  assert.doesNotMatch(overriddenMechanics.text, /A_SUPPORT|B_SUPPORT|Поддержка толпы/);

  for (const trigger of ["NONE", undefined, "INVALID"]) {
    const noVote = projection({ socialOutcome: "NONE", recognizedOutcome: "PENDING", socialVoteTrigger: trigger });
    if (trigger === undefined) delete noVote.socialVoteTrigger;
    const card = await resultCard(browser, noVote);
    assert.match(card.text, /Механический итог:/);
    assert.doesNotMatch(card.text, /Толпа решает|Признанный итог появится после голосования/);
    assert.equal(card.waitingCount, 0, `trigger=${String(trigger)} must not imply a vote`);
    assert.equal(card.winnerCount, 0);
  }

  for (const trigger of ["DRAW", "AUTHORED_TEXT", "BOTH"]) {
    const pendingVote = await resultCard(browser, projection({ recognizedOutcome: "PENDING", socialOutcome: "PENDING", socialVoteTrigger: trigger }));
    assert.match(pendingVote.text, /Толпа решает\. Признанный итог появится после голосования/);
    assert.equal(pendingVote.waitingCount, 1, `${trigger} keeps the real pending vote state`);
    assert.equal(pendingVote.winnerCount, 0);
  }

  const missingOutcome = await resultCard(browser, projection({ recognizedOutcome: undefined, socialOutcome: "NONE", socialVoteTrigger: "NONE" }));
  assert.doesNotMatch(missingOutcome.text, /Толпа решает|Признанный итог появится после голосования/);
  assert.equal(missingOutcome.waitingCount, 0);
});
