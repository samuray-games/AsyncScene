#!/usr/bin/env node
"use strict";

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const docsPath = path.join(root, "docs/ui/ui-local-draft-duel.js");
const runtimePath = path.join(root, "AsyncScene/Web/ui/ui-local-draft-duel.js");
const docsSource = fs.readFileSync(docsPath, "utf8");
const runtimeSource = fs.readFileSync(runtimePath, "utf8");
assert.equal(docsSource, runtimeSource, "duel runtime mirrors differ");

function removeOnce(source, before, after, label) {
  const first = source.indexOf(before);
  assert.notEqual(first, -1, label + " anchor is missing");
  assert.equal(source.indexOf(before, first + before.length), -1, label + " anchor is duplicated");
  return source.slice(0, first) + after + source.slice(first + before.length);
}

let beforeFix = docsSource;
beforeFix = removeOnce(beforeFix, "    const commitOpenEditors = [];\n", "", "editor registry");
beforeFix = removeOnce(beforeFix, "      commitOpenEditors.forEach(commit => commit());\n", "", "reveal commit");
beforeFix = removeOnce(beforeFix, "      commitOpenEditors.push(() => finishEdit(true, false));\n", "", "editor registration");
assert.equal(beforeFix.includes("commitOpenEditors"), false, "pre-fix control still contains the fix");

class FakeNode {
  constructor(tag, document) {
    this.tagName = String(tag).toUpperCase();
    this.document = document;
    this.className = "";
    this.textContent = "";
    this.value = "";
    this.hidden = false;
    this.disabled = false;
    this.dataset = {};
    this.attributes = {};
    this.children = [];
    this.listeners = {};
    this.parentNode = null;
    this.classList = {
      add: (...names) => {
        const current = new Set(this.className.split(" ").filter(Boolean));
        names.forEach(name => current.add(name));
        this.className = Array.from(current).join(" ");
      },
      contains: name => this.className.split(" ").includes(name),
      remove: name => {
        this.className = this.className.split(" ").filter(item => item !== name).join(" ");
      }
    };
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener(name, listener) { (this.listeners[name] ||= []).push(listener); }
  append(...items) {
    for (const item of items) {
      item.parentNode = this;
      this.children.push(item);
    }
  }
  after(item) {
    const siblings = this.parentNode.children;
    const index = siblings.indexOf(this);
    item.parentNode = this.parentNode;
    siblings.splice(index + 1, 0, item);
  }
  remove() {
    if (!this.parentNode) return;
    const siblings = this.parentNode.children;
    const index = siblings.indexOf(this);
    if (index >= 0) siblings.splice(index, 1);
    this.parentNode = null;
  }
  focus() { this.document.activeElement = this; }
  dispatch(name, extra = {}) {
    const event = {
      target: this,
      stopPropagation() {},
      preventDefault() {},
      isComposing: false,
      shiftKey: false,
      ...extra
    };
    for (const listener of this.listeners[name] || []) listener(event);
  }
  click() { this.dispatch("click"); }
  querySelector() { return null; }
}

function descendants(node) {
  return [node, ...node.children.flatMap(descendants)];
}

function runReveal(source, editSide, expectCurrent, outcomeOk = true) {
  const commits = [];
  let renders = 0;
  const document = {
    activeElement: null,
    addEventListener() {},
    createElement(tag) { return new FakeNode(tag, document); },
    getElementById() { return null; }
  };
  const UI = { requestRenderAll() { renders += 1; } };
  const Draft = {
    ATTACK: ["attack zero", "attack one", "attack two"],
    MAX_LINE_LENGTH: 180,
    LINE_VARIANTS: 2,
    cleanLine(value) { return String(value || "").trim(); },
    playerLine(key, index) { return key + " type " + index; }
  };
  const battle = {id: "duel-test", fromThem: false, resolved: false, finished: false, localDraftExchange: null, verdict: null, ours: null, theirs: null};
  const Game = {
    UI,
    LocalDraftDuel: Draft,
    Conflict: {
      commitLocalDraftExchange(id, attackIndex, defenseIndex, text) {
        commits.push({id, attackIndex, defenseIndex, text: {...text}});
        return outcomeOk ? {ok: true} : {ok: false};
      }
    }
  };
  vm.runInNewContext(source, {
    window: {Game},
    document,
    clearTimeout() {},
    setTimeout() { return 1; },
    requestAnimationFrame(callback) { callback(); }
  });

  const card = document.createElement("div");
  assert.equal(UI.renderLocalDraftDuel(card, battle, "NPC"), true);
  const boxes = descendants(card).filter(node => node.className.includes("isPick"));
  const group = label => boxes.find(box =>
    descendants(box).some(node => node.attributes["aria-label"] === label)
  );
  const attackBox = group("Я");
  const defenseBox = group("Я защищаюсь");
  assert.ok(attackBox && defenseBox, "attack/defense choices were not rendered");
  const attackIndex = 2;
  const defenseIndex = 1;
  attackBox.children[2].children[attackIndex].click();
  defenseBox.children[2].children[defenseIndex].click();

  const selected = editSide === "attack" ? attackBox : defenseBox;
  const initial = editSide === "attack" ? "attack type " + attackIndex : "defense type " + defenseIndex;
  const current = editSide === "attack" ? "my current attack line" : "my current defense line";
  selected.children[1].click();
  const editor = descendants(selected).find(node => node.tagName === "TEXTAREA");
  assert.ok(editor, "textarea editor did not open");
  editor.value = current;
  const reveal = descendants(card).find(node => node.classList.contains("localDraftReveal"));
  assert.ok(reveal, "reveal button was not rendered");

  // Deliberately dispatch Reveal without a blur event to reproduce the original stale value.
  reveal.click();
  assert.equal(commits.length, 1, "one Reveal click must call commitLocalDraftExchange once");
  assert.equal(commits[0].attackIndex, attackIndex, "attack type changed while editing text");
  assert.equal(commits[0].defenseIndex, defenseIndex, "defense type changed while editing text");
  const captured = commits[0].text[editSide];
  assert.equal(captured, expectCurrent ? current : initial,
    expectCurrent ? "Reveal did not capture the current edited line" : "pre-fix control did not reproduce stale text");
  assert.equal(renders, outcomeOk ? 1 : 0, "failed commit rendered a changed outcome or success rendered more than once");
  return {commits, editor, battle};
}

for (const side of ["attack", "defense"]) {
  runReveal(beforeFix, side, false);
  runReveal(docsSource, side, true);
}

const failedCommit = runReveal(docsSource, "attack", true, false);
assert.deepEqual({
  resolved: failedCommit.battle.resolved,
  finished: failedCommit.battle.finished,
  localDraftExchange: failedCommit.battle.localDraftExchange,
  verdict: failedCommit.battle.verdict,
  ours: failedCommit.battle.ours,
  theirs: failedCommit.battle.theirs
}, {
  resolved: false, finished: false, localDraftExchange: null,
  verdict: null, ours: null, theirs: null
}, "failed commit changed battle calculation or outcome");

function runEditorExit(mode) {
  const commits = [];
  const document = {
    activeElement: null,
    addEventListener() {},
    createElement(tag) { return new FakeNode(tag, document); },
    getElementById() { return null; }
  };
  const Game = {
    UI: {requestRenderAll() {}},
    LocalDraftDuel: {
      ATTACK: ["a"], MAX_LINE_LENGTH: 180, LINE_VARIANTS: 2,
      cleanLine(value) { return String(value || "").trim(); },
      playerLine(key, index) { return key + " type " + index; }
    },
    Conflict: {
      commitLocalDraftExchange(id, attackIndex, defenseIndex, text) {
        commits.push({attackIndex, defenseIndex, text: {...text}});
        return {ok: false};
      }
    }
  };
  vm.runInNewContext(docsSource, {
    window: {Game}, document, clearTimeout() {}, setTimeout() { return 1; },
    requestAnimationFrame(callback) { callback(); }
  });
  const card = document.createElement("div");
  const battle = {id: "duel-escape", fromThem: false};
  Game.UI.renderLocalDraftDuel(card, battle, "NPC");
  const nodes = descendants(card);
  const boxes = nodes.filter(node => node.className.includes("isPick"));
  const attackBox = boxes.find(box => descendants(box).some(node => node.attributes["aria-label"] === "Я"));
  const defenseBox = boxes.find(box => descendants(box).some(node => node.attributes["aria-label"] === "Я защищаюсь"));
  attackBox.children[2].children[0].click();
  defenseBox.children[2].children[0].click();
  attackBox.children[1].click();
  const editor = descendants(attackBox).find(node => node.tagName === "TEXTAREA");
  editor.value = "cancel this line";
  const cancel = descendants(attackBox).find(node =>
    node.attributes["aria-label"] === "Отменить редактирование реплики: Я");
  assert.ok(cancel, "mobile Cancel control is missing");
  assert.equal(cancel.tagName, "BUTTON");
  if (mode === "tap") {
    // Model a pointer sequence: only move focus if the pointer defaults allow it.
    for (const eventName of ["pointerdown", "mousedown"]) {
      let defaultPrevented = false;
      cancel.dispatch(eventName, {preventDefault() { defaultPrevented = true; }});
      if (!defaultPrevented) editor.dispatch("blur", {relatedTarget: null});
      assert.equal(defaultPrevented, true, eventName + " must not save the draft before click");
    }
    cancel.click();
  } else if (mode === "tab-cancel" || mode === "tab-away") {
    editor.dispatch("blur", {relatedTarget: cancel});
    assert.ok(editor.parentNode, "Tab to Cancel must not save yet");
    cancel.focus();
    assert.equal(Game.UI.isLocalDuelPointerHeld(), true, "chat refresh must preserve keyboard focus on Cancel");
    if (mode === "tab-cancel") cancel.click();
    else {
      document.createElement("button").focus();
      cancel.dispatch("blur", {relatedTarget: null});
    }
    assert.equal(Game.UI.isLocalDuelPointerHeld(), false, "closing the editor must release the chat refresh guard");
  } else if (mode === "outside") {
    editor.dispatch("blur", {relatedTarget: null});
  } else {
    editor.dispatch("keydown", {key: mode === "escape" ? "Escape" : "Enter"});
  }
  assert.equal(editor.parentNode, null, "editor should close");
  assert.equal(cancel.parentNode, null, "cancel should disappear with editor");
  if (["tap", "tab-cancel", "escape", "enter"].includes(mode)) {
    assert.equal(document.activeElement, attackBox.children[1], "focus must return to the phrase");
  }
  nodes.find(node => node.classList.contains("localDraftReveal")).click();
  assert.equal(commits.length, 1);
  const shouldSave = ["outside", "enter", "tab-away"].includes(mode);
  assert.equal(commits[0].text.attack, shouldSave ? "cancel this line" : "attack type 0", mode);
  assert.equal(commits[0].text.defense, "defense type 0");
}

for (const mode of ["tap", "tab-cancel", "escape", "outside", "enter", "tab-away"]) runEditorExit(mode);
console.log("Local duel edit regression: PASS (2 pre-fix reproductions, 2 reveal cases, failed-outcome preservation, 6 editor exit cases, one commit per reveal, mirrors equal)");

function testCompletedCollapse() {
  const document = {
    activeElement: null,
    addEventListener() {},
    createElement(tag) { return new FakeNode(tag, document); },
    getElementById() { return null; }
  };
  const Game = {
    UI: {requestRenderAll() { throw Error("toggle must not request a global render"); }},
    __S: {me: {name:"Игрок"}},
    LocalDraftDuel: {ATTACK:["a","b","c"]}
  };
  vm.runInNewContext(docsSource, {
    window:{Game}, document, clearTimeout(){}, setTimeout(){return 1;}
  });
  const fixture = (id, verdict, incoming) => ({
    id, fromThem:incoming, resolved:true, finished:true,
    localDraftExchange:{
      verdict, sequence:[["me","Атака","Мой выпад"],["npc","Защита","Ответ"]],
      defense:0, npcDefense:0, attack:0, npcAttack:0,
      ours:false,theirs:false,scene:"Итоговая сцена"
    }
  });
  function mount(battle) {
    const card=document.createElement("div");
    assert.equal(Game.UI.renderLocalDraftDuel(card,battle,"NPC"),true);
    const all=descendants(card);
    const get=cls=>all.find(n=>n.classList.contains(cls));
    return {card,toggle:get("localDraftCollapse"),turns:get("localDraftTurns"),
      details:get("localDraftResultDetails"),result:get("localDraftResult"),
      coach:get("localDraftCoach")};
  }
  function expectState(view,expanded,heading) {
    assert.equal(view.toggle.textContent,expanded?"Свернуть бой":"Развернуть бой");
    assert.equal(view.toggle.attributes["aria-expanded"],String(expanded));
    assert.equal(view.toggle.attributes["aria-controls"],view.turns.id+" "+view.details.id);
    assert.equal(view.turns.hidden,!expanded);
    assert.equal(view.details.hidden,!expanded);
    assert.equal(view.result.hidden,false);
    assert.equal(view.result.children[0].tagName,"H3");
    assert.equal(view.result.children[0].textContent,heading);
    assert.equal(view.result.children[0].tabIndex,-1);
  }
  const cases=[
    [fixture("npc-draw","draw",false),"Бой закончился вничью"],
    [fixture("npc-win","win",true),"Победитель боя: Игрок"],
    [fixture("npc-lose","lose",false),"Победитель боя: NPC"]
  ];
  for (const [battle,heading] of cases) {
    const original=JSON.stringify(battle);
    let view=mount(battle);
    expectState(view,true,heading);
    view.toggle.focus();
    view.toggle.click();
    expectState(view,false,heading);
    assert.equal(document.activeElement,view.toggle);
    const redraw=mount(battle);
    expectState(redraw,false,heading);
    assert.equal(redraw.result.id,Game.UI.localDraftDuelResultId(battle.id));
    redraw.toggle.click();
    expectState(redraw,true,heading);
    assert.equal(redraw.turns.children.length,2);
    assert.equal(redraw.details.children[0].textContent,"Итоговая сцена");
    assert.ok(redraw.coach);
    assert.equal(JSON.stringify(battle),original);
  }
  const a=mount(cases[0][0]);
  a.toggle.click();
  expectState(mount(cases[1][0]),true,cases[1][1]);
  const pending = mount({id:"active",fromThem:false});
  assert.equal(pending.toggle,undefined);
  assert.equal(pending.turns.hidden,false);
}
testCompletedCollapse();
console.log("NPC completed collapse: PASS (win/loss/draw, redraw, active unchanged, separate cards, retained outcome and focus)");
