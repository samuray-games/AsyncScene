import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const UI_FILE = path.join(ROOT, "AsyncScene", "Web", "social", "social-battles-ui.js");

class FakeNode {
  constructor(tagName, text = "") {
    this.tagName = tagName;
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.attributes = {};
    this.className = "";
    this.hidden = false;
    this._text = String(text);
    this.listeners = {};
  }
  set textContent(value) { this._text = String(value ?? ""); this.children = []; }
  get textContent() { return this._text + this.children.map((child) => child.textContent).join(""); }
  get innerText() { return this.textContent; }
  append(...nodes) {
    for (const node of nodes) {
      if (typeof node === "string") { this.children.push(new FakeNode("#text", node)); continue; }
      node.parentNode = this;
      this.children.push(node);
    }
  }
  appendChild(node) { this.append(node); return node; }
  replaceChildren(...nodes) { this.children = []; this._text = ""; this.append(...nodes); }
  addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  removeAttribute(name) { delete this.attributes[name]; }
  after(node) { if (!this.parentNode) return; this.parentNode.insertBefore(node, this.nextSibling); }
  insertBefore(node, reference) {
    node.parentNode = this;
    const index = this.children.indexOf(reference);
    if (index < 0) this.children.push(node); else this.children.splice(index, 0, node);
  }
  get nextSibling() {
    if (!this.parentNode) return null;
    const i = this.parentNode.children.indexOf(this);
    return this.parentNode.children[i + 1] || null;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  querySelectorAll(selector) {
    const matches = [];
    const className = selector.startsWith(".") ? selector.slice(1) : null;
    const visit = (node) => {
      if (className && String(node.className).split(/\s+/).includes(className)) matches.push(node);
      for (const child of node.children) visit(child);
    };
    visit(this);
    return matches;
  }
  classList = { add: () => {}, remove: () => {}, contains: (name) => String(this.className).split(/\s+/).includes(name) };
}

class FakeDocument {
  constructor() {
    this.readyState = "loading";
    this.hidden = false;
    this.listeners = {};
    this.root = new FakeNode("main");
    this.anchor = new FakeNode("div");
    this.anchor.id = "battlesBlock";
    this.root.append(this.anchor);
  }
  createElement(tag) { return new FakeNode(tag); }
  createTextNode(text) { return new FakeNode("#text", text); }
  addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); }
  removeEventListener() {}
  getElementById(id) {
    let found = null;
    const visit = (node) => {
      if (node.id === id) found = node;
      for (const child of node.children) if (!found) visit(child);
    };
    visit(this.root);
    return found;
  }
}

function projection(overrides = {}) {
  return {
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
  };
}

async function renderParticipantCard(view) {
  const document = new FakeDocument();
  const window = {
    document, setInterval: () => 1, clearInterval() {}, addEventListener() {},
    sessionStorage: { length: 0, key: () => null, getItem: () => null, setItem() {}, removeItem() {} },
    Game: {
      SocialConfig: { read: () => ({ enabled: true, apiOrigin: "http://synthetic.invalid" }) },
      SocialSession: { SESSION_EVENT: "synthetic-session", getSession: async () => ({ sessionId: "synthetic" }) },
      SocialApi: { create: () => ({
        me: async () => ({ actorId: "viewer", allowedColors: ["y"] }),
        players: async () => ({ players: [] }),
        listBattles: async () => ({ battles: [{ battleId: view.battleId, phase: view.phase, awaitingMyAction: false }] }),
        getBattle: async () => view
      }) }
    }
  };
  class Option extends FakeNode {
    constructor(text, value) { super("option", text); this.value = value; }
  }
  const source = await fs.readFile(UI_FILE, "utf8");
  vm.runInNewContext(source, { window, document, Option });
  await window.Game.SocialBattles.boot();
  const card = document.getElementById("socialBattlesBlock").querySelector(".sb-result");
  assert.ok(card, "the actual participant renderer produced a result card");
  const output = {
    text: card.innerText,
    recognizedCount: card.querySelectorAll(".sb-recognized-outcome").length,
    waitingCount: card.querySelectorAll(".sb-social").length,
    mechanicalCount: card.querySelectorAll(".sb-outcome").length,
    cardCount: document.getElementById("socialBattlesBlock").querySelectorAll(".sb-result").length
  };
  window.Game.SocialBattles.controller.dispose();
  return output;
}

test("participant result card distinguishes no-vote from an active vote", async () => {
  const aWins = await renderParticipantCard(projection({ selfSide: "A", recognizedOutcome: "A_WIN" }));
  const bSeesSameWinner = await renderParticipantCard(projection({
    selfSide: "B", participantNames: { self: "Боря", opponent: "Аня" }, recognizedOutcome: "A_WIN"
  }));
  assert.match(aWins.text, /Признанный победитель: Аня/);
  assert.match(bSeesSameWinner.text, /Признанный победитель: Аня/);
  assert.equal(aWins.recognizedCount, 1);
  assert.equal(bSeesSameWinner.recognizedCount, 1);
  assert.equal(aWins.cardCount, 1);

  const draw = await renderParticipantCard(projection({ mechanicalOutcome: "DRAW", recognizedOutcome: "DRAW" }));
  assert.match(draw.text, /Признанный итог: ничья/);
  assert.equal(draw.recognizedCount, 1);

  const mechanicsDiffer = await renderParticipantCard(projection({
    mechanicalOutcome: "B_WIN", recognizedOutcome: "A_WIN", socialOutcome: "B_SUPPORT"
  }));
  assert.match(mechanicsDiffer.text, /Механический итог: Поражение/);
  assert.match(mechanicsDiffer.text, /Признанный победитель: Аня/);
  assert.doesNotMatch(mechanicsDiffer.text, /A_SUPPORT|B_SUPPORT|Поддержка толпы/);

  for (const trigger of ["NONE", undefined, "INVALID"]) {
    const noVote = projection({ socialOutcome: "NONE", recognizedOutcome: "PENDING", socialVoteTrigger: trigger });
    if (trigger === undefined) delete noVote.socialVoteTrigger;
    const result = await renderParticipantCard(noVote);
    assert.match(result.text, /Механический итог:/);
    assert.doesNotMatch(result.text, /Толпа решает|Признанный итог появится после голосования/);
    assert.equal(result.waitingCount, 0, `trigger=${String(trigger)} must not imply a vote`);
    assert.equal(result.recognizedCount, 0);
  }

  for (const trigger of ["DRAW", "AUTHORED_TEXT", "BOTH"]) {
    const pendingVote = await renderParticipantCard(projection({
      recognizedOutcome: "PENDING", socialOutcome: "PENDING", socialVoteTrigger: trigger
    }));
    assert.match(pendingVote.text, /Толпа решает\. Признанный итог появится после голосования/);
    assert.equal(pendingVote.waitingCount, 1, `${trigger} keeps the real pending vote state`);
    assert.equal(pendingVote.recognizedCount, 0);
  }

  const missingOutcome = await renderParticipantCard(projection({
    recognizedOutcome: undefined, socialOutcome: "NONE", socialVoteTrigger: "NONE"
  }));
  assert.doesNotMatch(missingOutcome.text, /Толпа решает|Признанный итог появится после голосования/);
  assert.equal(missingOutcome.waitingCount, 0);
});
