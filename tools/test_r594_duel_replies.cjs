"use strict";
// Real Chromium interactions on the shipped chat renderer, local rules/API and synthetic NPC data.
// Usage: PLAYWRIGHT_MODULE=/path/to/playwright CHROMIUM=/usr/bin/chromium node tools/test_r594_duel_replies.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || "playwright");
// The package is ESM. Read the browser export just as the shipped page does.
const localWindow = { Game: {} };
const duelPath = path.join(root, "docs/conflict/local-draft-duel.js");
require("node:vm").runInNewContext(require("node:fs").readFileSync(duelPath, "utf8"),
  { window: localWindow }, { filename: duelPath });
const model = localWindow.Game.LocalDraftDuel;
(async () => {
  for (const incoming of [false, true]) {
    for (const kind of ["attack", "defense"]) for (let index = 0; index < 3; index++) {
      let lines = Array.from({length:model.LINE_VARIANTS}, (_,v) => model.playerLine(kind,index,incoming,v));
      assert.equal(new Set(lines).size,3); assert.ok(lines.every(Boolean));
    }
    for (let attack=0;attack<3;attack++) for (let defense=0;defense<3;defense++) {
      const plain = model.reveal(attack,defense,incoming);
      const rewritten = model.reveal(attack,defense,incoming,{attack:"Новый выпад",defense:"Новая защита"});
      assert.equal(plain.verdict,rewritten.verdict);
      assert.deepEqual(plain.sequence.filter(([who]) => who==="npc"),rewritten.sequence.filter(([who]) => who==="npc"));
      assert.equal(plain.ours,rewritten.ours); assert.equal(plain.theirs,rewritten.theirs);
    }
  }
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM || "/usr/bin/chromium",args:["--no-sandbox","--disable-dev-shm-usage"]});
  try {
    const context = await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:"block"});
    await context.route("**/*", route => route.abort());
    for (const incoming of [false,true]) {
      const page = await context.newPage();
      page.setDefaultTimeout(4000);
      const errors=[];page.on("pageerror", error => errors.push(error.message));
      await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><div id="host" class="inlineNpcChatDuel" data-inline-npc-duel></div>');
      await page.addStyleTag({path:path.join(root,"docs/ui/ui-local-draft-duel.css")});
      await page.evaluate(fromThem => {
        const battle={id:"fixture-test",opponentId:"npc-1",fromThem,localDraftMode:"two-role-v1",status:fromThem?"pickDefense":"pickAttack"};
        window.Game={__S:{battles:[battle],players:{"npc-1":{npc:true,role:"crowd",name:"Соперник"}},me:{name:"Игрок"}},UI:{}};
        window.mount=()=>{const card=document.createElement("div");card.className="battleCard";document.querySelector("#host").replaceChildren(card);Game.UI.renderLocalDraftDuel(card,battle,"Соперник");};
        Game.UI.requestRenderAll=()=>{if(!Game.UI.isLocalDuelPointerHeld())window.mount();};
      }, incoming);
      for (const name of ["conflict/local-draft-duel.js","conflict/conflict-core.js","conflict/conflict-api.js","ui/ui-local-draft-duel.js"]) {
        await page.addScriptTag({path:path.join(root,"docs",name)});
      }
      await page.evaluate(()=>window.mount());
      const attackBox=page.locator(".isPick").nth(incoming?1:0), defenseBox=page.locator(".isPick").nth(incoming?0:1);
      const ai=incoming?1:0;
      const attack=attackBox.locator(".localDraftChoices button").nth(ai);
      const defense=defenseBox.locator(".localDraftChoices button").first();
      const ap=attackBox.locator(".localDraftPreview"),dp=defenseBox.locator(".localDraftPreview");
      assert.equal(await ap.isVisible(),false);
      await attack.tap();
      for(let v=0;v<3;v++){
        assert.equal(await ap.innerText(),model.playerLine("attack",ai,incoming,v));
        assert.equal(await attack.getAttribute("aria-pressed"),"true");
        await attack.tap();
      }
      assert.equal(await ap.innerText(),model.playerLine("attack",ai,incoming,0));
      await defense.tap();await defense.tap();
      assert.equal(await dp.innerText(),model.playerLine("defense",0,incoming,1));
      await ap.tap();
      let ed=attackBox.locator("textarea"); await ed.fill("Исправленный выпад <b>как текст</b>");
      await page.evaluate(()=>Game.UI.requestRenderAll());
      assert.equal(await ed.inputValue(),"Исправленный выпад <b>как текст</b>");
      await ed.press("Enter");
      assert.equal(await ap.innerText(),"Исправленный выпад <b>как текст</b>");
      await ap.tap();await ed.fill("Отмена");await ed.press("Escape");
      assert.equal(await ap.innerText(),"Исправленный выпад <b>как текст</b>");
      await dp.tap();await defenseBox.locator("textarea").fill("Мой защитный ответ");
      await page.getByRole("button",{name:"Раскрыть бой"}).tap();
      const actual=await page.evaluate(()=>Game.__S.battles[0].localDraftExchange);
      assert.equal(actual.verdict,"draw");
      assert.deepEqual(actual.sequence.filter(([who])=>who==="me").map(([, ,txt])=>txt),
        incoming?["Мой защитный ответ","Исправленный выпад <b>как текст</b>"]:["Исправленный выпад <b>как текст</b>","Мой защитный ответ"]);
      await page.locator('[data-duel-phase="revealed"]').waitFor();
      assert.equal(await page.locator('.localDraftTurns [data-duel-side="me"] b').count(),0);
      assert.equal(await page.locator(".localDraftPhraseEditor").count(),0);
      assert.deepEqual(errors,[]);
      await page.close();
    }
  } finally { await browser.close(); }
  console.log("PASS: three variants, mobile taps and edits, both roles, real core/API reveal, no result or NPC changes");
})().catch(error=>{console.error(error);process.exitCode=1;});
