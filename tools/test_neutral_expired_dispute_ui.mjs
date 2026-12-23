import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

class Node {
  constructor(tag, cls, text = "") { this.tag = tag; this.cls = cls; this.text = text; this.children = []; this.attributes = {}; }
  append(...children) { this.children.push(...children); }
  setAttribute(name, value) { this.attributes[name] = value; }
  get textContent() { return this.text + this.children.map(c => c.textContent).join(" "); }
}
const el = (tag, cls, text) => new Node(tag, cls, text);
function isolate(source, start, end, context) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, "renderer boundaries are present");
  return vm.runInNewContext("(" + source.slice(from, to).trim() + ")", context);
}
for (const dir of ["docs", "AsyncScene/Web"]) {
  const participant = fs.readFileSync(new URL("../" + dir + "/social/social-battles-ui.js", import.meta.url), "utf8");
  const spectator = fs.readFileSync(new URL("../" + dir + "/social/social-spectator-ui.js", import.meta.url), "utf8");
  const p = isolate(participant, "    function renderBattleBody(view)", "    function renderSlot(", {el});
  const s = isolate(spectator, "  function renderCard(proj, voteUi = {})", "  function createController(", {el, PHASE_LABEL:{expired:"Время вышло",waiting:"Ждём ходы"}});
  for (const selfSide of ["A","B"]) {
    test(dir + " participant " + selfSide + ": ordinary expired status", () => {
      const view = {phase:"expired", selfSide, participantNames:{A:"Анна",B:"Борис"}};
      const card = p(view);
      assert.equal(card.children.length,1);
      assert.equal(card.children[0].text,"Время на ход вышло. Бой завершён без победителя.");
    });
  }
  test(dir + " spectator: ordinary expired card", () => {
    const card = s({battleId:"fictional",phase:"expired",participantNames:{A:"Анна",B:"Борис"}});
    assert.equal(card.children.length,2);
    assert.equal(card.children[1].text,"Время вышло. Бой завершён без победителя.");
  });
  test(dir + " spectator: ordinary waiting card remains unchanged", () => {
    const card = s({battleId:"fictional",phase:"waiting"});
    assert.equal(card.children[1].text,"Выбирают ход… Реплики откроются после ходов обоих.");
  });
}
