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
  remove() {
    if (!this.parentNode) return;
    const index = this.parentNode.children.indexOf(this);
    if (index >= 0) this.parentNode.children.splice(index, 1);
    this.parentNode = null;
  }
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
    const attributeName = selector.match(/^\[([^\]]+)\]$/)?.[1] || null;
    const visit = (node) => {
      if (className && String(node.className).split(/\s+/).includes(className)) matches.push(node);
      if (attributeName && Object.prototype.hasOwnProperty.call(node.attributes, attributeName)) matches.push(node);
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
    battleId: "synthetic-battle", version: 1, schemaVersion: 1, rulesVersion: "tactical_v1",
    deadlineAt: 1, phase: "final", revealed: true, selfSide: "A",
    selfCommitted: true, opponentCommitted: true,
    participants: { self: "viewer", opponent: "other" },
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

async function createControllerHarness({ initialView, createApi, sessionId = "synthetic", draft = null }) {
  const document = new FakeDocument();
  let currentSession = sessionId;
  const listeners = {};
  const intervals = new Map();
  let nextIntervalId = 0;
  const window = {
    document,
    setInterval(callback) {
      const id = ++nextIntervalId;
      intervals.set(id, callback);
      return id;
    },
    clearInterval(id) { intervals.delete(id); },
    addEventListener(type, listener) { (listeners[type] ||= []).push(listener); },
    sessionStorage: { length: 0, key: () => null, getItem: () => JSON.stringify(draft), setItem() {}, removeItem() {} },
    Game: {
      SocialConfig: { read: () => ({ enabled: true, apiOrigin: "http://synthetic.invalid" }) },
      SocialSession: {
        SESSION_EVENT: "synthetic-session",
        getSession: async () => ({ sessionId: currentSession })
      },
      SocialApi: {
        create: (options) => createApi ? createApi(options) : ({
          me: async () => ({ actorId: "viewer", allowedColors: ["y"] }),
          players: async () => ({ players: [] }),
          listBattles: async () => ({ battles: [{ battleId: initialView.battleId, phase: "final" }] }),
          getBattle: async () => initialView
        })
      }
    }
  };
  class Option extends FakeNode {
    constructor(text, value) { super("option", text); this.value = value; }
  }
  const source = await fs.readFile(UI_FILE, "utf8");
  vm.runInNewContext(source, { window, document, Option, TextEncoder });
  const controller = await window.Game.SocialBattles.boot();
  return {
    controller, document, window, listeners,
    setSession(value) { currentSession = value; },
    async pollExpanded() {
      const poll = intervals.values().next().value;
      if (poll) await poll();
    },
    async emitSessionChange() {
      for (const listener of listeners["synthetic-session"] || []) listener();
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
    }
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

  const noVote = await renderParticipantCard(projection({
    mechanicalOutcome: "A_WIN", recognizedOutcome: "A_WIN",
    socialOutcome: "NONE", socialVoteTrigger: "NONE"
  }));
  assert.match(noVote.text, /Признанный победитель: Аня/);
  assert.equal(noVote.waitingCount, 0);
  assert.equal(noVote.recognizedCount, 1);

  for (const trigger of ["DRAW", "AUTHORED_TEXT", "BOTH"]) {
    const pendingVote = await renderParticipantCard(projection({
      recognizedOutcome: "PENDING", socialOutcome: "PENDING", socialVoteTrigger: trigger
    }));
    assert.match(pendingVote.text, /Толпа решает\. Признанный итог появится после голосования/);
    assert.equal(pendingVote.waitingCount, 1, `${trigger} keeps the real pending vote state`);
    assert.equal(pendingVote.recognizedCount, 0);
  }

});

test("final PENDING vote suppresses a conflicting recognized result for both participants", async () => {
  const conflict = {
    mechanicalOutcome: "A_WIN", recognizedOutcome: "B_WIN",
    socialOutcome: "PENDING", socialVoteTrigger: "AUTHORED_TEXT"
  };
  const a = await renderParticipantCard(projection({ selfSide: "A", ...conflict }));
  const b = await renderParticipantCard(projection({
    selfSide: "B", participantNames: { self: "Боря", opponent: "Аня" }, ...conflict
  }));
  for (const card of [a, b]) {
    assert.match(card.text, /Толпа решает\. Признанный итог появится после голосования/);
    assert.match(card.text, /Механический итог:/);
    assert.doesNotMatch(card.text, /Признанный победитель|Признанный итог: ничья/);
    assert.equal(card.waitingCount, 1);
    assert.equal(card.recognizedCount, 0);
  }
});

test("controller rejects mismatched no-vote outcome and accepts matching no-vote DRAW", async () => {
  const mismatch = projection({
    mechanicalOutcome: "A_WIN", recognizedOutcome: "B_WIN",
    socialOutcome: "NONE", socialVoteTrigger: "NONE"
  });
  const rejected = await createControllerHarness({ initialView: mismatch });
  assert.equal(rejected.controller.state.views.has(mismatch.battleId), false);
  assert.match(rejected.controller.state.error, /Ответ боя неполный/);
  assert.equal(rejected.document.getElementById("socialBattlesBlock").querySelectorAll(".sb-result").length, 0);

  const draw = projection({
    mechanicalOutcome: "DRAW", recognizedOutcome: "DRAW",
    socialOutcome: "NONE", socialVoteTrigger: "NONE"
  });
  const accepted = await createControllerHarness({ initialView: draw });
  assert.equal(accepted.controller.state.views.get(draw.battleId), draw);
  assert.match(accepted.document.getElementById("socialBattlesBlock").innerText, /Признанный итог: ничья/);
  assert.equal(accepted.document.getElementById("socialBattlesBlock").querySelectorAll(".sb-social").length, 0);
  rejected.controller.dispose();
  accepted.controller.dispose();
});

test("stale battle response cannot replace a complete newer final snapshot", async () => {
  const current = projection({ version: 2, mechanicalOutcome: "DRAW", recognizedOutcome: "DRAW" });
  const stale = projection({ version: 1, recognizedOutcome: "B_WIN" });
  const changed = projection({ version: 99, mechanicalOutcome: "DRAW", recognizedOutcome: "B_WIN" });
  let calls = 0;
  const harness = await createControllerHarness({
    initialView: current,
    createApi: () => ({
      me: async () => ({ actorId: "viewer", allowedColors: ["y"] }),
      players: async () => ({ players: [] }),
      listBattles: async () => ({ battles: [{ battleId: current.battleId, phase: "final" }] }),
      getBattle: async () => [current, stale, changed][calls++]
    })
  });
  await harness.controller.refresh();
  assert.equal(harness.controller.state.views.get(current.battleId), current);
  await harness.controller.refresh();
  assert.equal(harness.controller.state.views.get(current.battleId), current, "even a higher version cannot replace a saved result");
  assert.match(harness.document.getElementById("socialBattlesBlock").innerText, /Признанный итог: ничья/);
  harness.controller.dispose();
});

test("a saved recognized result resolves a final support PENDING projection at the same or newer version", async () => {
  const cases = [
    { support: "A_SUPPORT", outcome: "A_WIN", version: 1, winner: "Аня" },
    { support: "B_SUPPORT", outcome: "B_WIN", version: 2, winner: "Боря" }
  ];
  for (const scenario of cases) {
    let view = projection({
      phase: "final", version: 1, mechanicalOutcome: "A_WIN",
      recognizedOutcome: "PENDING", socialOutcome: scenario.support,
      socialVoteTrigger: "AUTHORED_TEXT"
    });
    const harness = await createControllerHarness({
      initialView: view,
      createApi: () => ({
        me: async () => ({ actorId: "viewer", allowedColors: ["y"] }),
        players: async () => ({ players: [] }),
        listBattles: async () => ({ battles: [{ battleId: view.battleId, phase: view.phase, awaitingMyAction: false }] }),
        getBattle: async () => view
      })
    });
    const block = harness.document.getElementById("socialBattlesBlock");
    assert.match(block.innerText, /Толпа решает/);
    assert.equal(block.querySelectorAll(".sb-recognized-outcome").length, 0);
    const pending = harness.controller.state.views.get(view.battleId);
    view = { ...pending, version: scenario.version, recognizedOutcome: scenario.outcome };
    await harness.pollExpanded();
    const saved = harness.controller.state.views.get(view.battleId);
    assert.equal(saved, view);
    assert.match(block.innerText, new RegExp("Признанный победитель: " + scenario.winner));
    assert.equal(block.querySelectorAll(".sb-recognized-outcome").length, 1);
    assert.equal(block.querySelectorAll(".sb-social").length, 0);
    assert.equal(block.querySelectorAll(".sb-outcome").length, 1);
    assert.equal(block.querySelectorAll(".sb-card").length, 1);

    view = { ...pending, version: pending.version - 1, recognizedOutcome: "PENDING" };
    await harness.controller.refresh();
    assert.equal(harness.controller.state.views.get(view.battleId), saved, "an older response cannot replace the saved result");

    view = { ...saved, version: saved.version + 1, mechanicalOutcome: "DRAW" };
    await harness.controller.refresh();
    assert.equal(harness.controller.state.views.get(view.battleId), saved, "a recognized result and mechanical outcome stay immutable");
    harness.controller.dispose();
  }
});

test("a saved public tally is shown once only after a recognized result and matching card", async () => {
  let view = projection({
    phase: "final", version: 1, recognizedOutcome: "PENDING",
    socialOutcome: "PENDING", socialVoteTrigger: "AUTHORED_TEXT"
  });
  const harness = await createControllerHarness({
    initialView: view,
    createApi: () => ({
      me: async () => ({ actorId: "viewer", allowedColors: ["y"] }),
      players: async () => ({ players: [] }),
      listBattles: async () => ({ battles: [{ battleId: view.battleId, phase: view.phase, awaitingMyAction: false }] }),
      getBattle: async () => view
    })
  });
  const block = harness.document.getElementById("socialBattlesBlock");
  const tally = { battleId: view.battleId, winnerName: "Аня", winnerVotes: 5, otherVotes: 2 };
  assert.match(block.innerText, /Толпа решает/);
  assert.equal(harness.controller.showChatResult(tally, "synthetic"), true);
  assert.equal(block.querySelectorAll(".sb-score").length, 0);
  assert.equal(harness.controller.showChatResult({ ...tally, battleId: "missing-card" }, "synthetic"), false);
  assert.equal(block.querySelectorAll(".sb-score").length, 0);

  view = { ...view, version: 2, socialOutcome: "A_SUPPORT", recognizedOutcome: "A_WIN" };
  await harness.controller.refresh();
  assert.match(block.innerText, /Признанный победитель: Аня/);
  assert.equal(harness.controller.showChatResult(tally, "synthetic"), true);
  assert.equal(block.querySelectorAll(".sb-score").length, 1);
  assert.match(block.querySelector(".sb-score").textContent, /5:2/);
  assert.equal(harness.controller.showChatResult(tally, "synthetic"), true);
  assert.equal(block.querySelectorAll(".sb-score").length, 1);
  harness.controller.dispose();
});

test("overlapping participant refreshes share a slow read and use the resulting version", async () => {
  const current = projection({ phase: "revealed", socialOutcome: "PENDING", recognizedOutcome: "PENDING" });
  const next = projection({ version: 2 });
  const held = Promise.withResolvers();
  let calls = 0;
  const { controller } = await createControllerHarness({
    initialView: current,
    createApi: () => ({
      me: async () => ({ actorId: "viewer", allowedColors: ["y"] }),
      players: async () => ({ players: [] }),
      listBattles: async () => ({ battles: [{ battleId: current.battleId, phase: "revealed" }] }),
      getBattle: async () => ++calls === 1 ? current : held.promise
    })
  });
  const first = controller.refresh();
  await new Promise(resolve => setImmediate(resolve));
  const second = controller.refresh();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 2, "initial read plus one in-flight read");
  held.resolve(next);
  await Promise.all([first, second]);
  assert.equal(controller.state.views.get(current.battleId), next);
  controller.dispose();
});

test("switching between two simultaneous battles preserves separate tactics across a list reorder", async () => {
  const views = new Map(["one", "two"].map(id => [id, {
    battleId: id, version: 0, selfSide: "A", phase: "created", revealed: false,
    participants: { self: "viewer", opponent: "other-" + id }, selfCommitted: false, opponentCommitted: false,
    readyTextOffers: { offers: [
      { offerId: "p-" + id, tacticType: "P", channel: "attack", text: "P " + id },
      { offerId: "n-" + id, tacticType: "N", channel: "attack", text: "N " + id },
      { offerId: "s-" + id, tacticType: "S", channel: "defense", text: "S " + id }
    ] }
  }]));
  const battles = [...views.keys()].map(battleId => ({ battleId, phase: "created", awaitingMyAction: true }));
  const { controller, document } = await createControllerHarness({
    initialView: views.get("one"),
    createApi: () => ({
      me: async () => ({ actorId: "viewer", allowedColors: ["y"] }),
      players: async () => ({ players: [] }),
      listBattles: async () => ({ battles, awaitingMyAction: 2 }),
      getBattle: async id => views.get(id)
    })
  });
  const block = document.getElementById("socialBattlesBlock");
  const select = block.querySelector(".sb-type-select");
  select.value = "N";
  select.listeners.change[0]();
  const open = async (id, expected) => {
    const card = block.querySelectorAll(".sb-card").find(node => node.dataset.battleId === id);
    await card.querySelector(".sb-card-head").listeners.click[0]();
    assert.equal(block.querySelectorAll(".sb-body").length, 1);
    assert.equal(block.querySelector(".sb-own").textContent, expected);
    assert.equal(block.querySelectorAll(".sb-c-hidden").length, 2);
    assert.equal(controller.state.expanded, id);
  };
  await open("two", "P two");
  battles.reverse();
  await controller.refresh();
  assert.equal(controller.state.awaiting, 2);
  assert.equal(block.querySelectorAll(".sb-card").length, 2);
  await open("one", "N one");
  await open("two", "P two");
  controller.dispose();
});

test("the rankless client checks the whole UTF-8 commit before signing and retains an oversized draft", async () => {
  const commandId = "00000000-0000-4000-8000-000000000001";
  const selection = { attackColor: "y", defenseColor: "y", attackType: "N", defenseType: "S", role: "cop" };
  const view = {
    battleId: "size-budget", version: 0, selfSide: "A", phase: "created", revealed: false,
    participants: { self: "viewer", opponent: "other" }, selfCommitted: false, opponentCommitted: false,
    readyTextOffers: { offers: [
      { offerId: "a", tacticType: "N", channel: "attack", text: "Начало" },
      { offerId: "d", tacticType: "S", channel: "defense", text: "Ответ" }
    ] }
  };
  // Use a long synthetic catalog ID. A pilot move never carries custom text.
  const length = offerId => Buffer.byteLength(JSON.stringify({ commandId, selection,
    textIntent: { attack: { offerId }, defense: { offerId: "d" } } }));
  const prefix = 'Он сказал "да" ' + "я".repeat(110);
  for (const size of [512, 513]) {
    const offerId = prefix + "x".repeat(size - length(prefix));
    view.readyTextOffers.offers[0].offerId = offerId;
    const sent = [];
    const { controller, document } = await createControllerHarness({
      initialView: view,
      draft: { commandId, battleId: view.battleId, actorId: "viewer", apiOrigin: "http://synthetic.invalid", side: "A",
        attack: { type: "N", color: "y", offerId, text: "Начало" },
        defense: { type: "S", color: "y", offerId: "d", text: "Ответ" } },
      createApi: () => ({
        me: async () => ({ actorId: "viewer", role: "cop", allowedColors: ["y"], ranklessFirstBattle: true }),
        players: async () => ({ players: [] }),
        listBattles: async () => ({ battles: [{ battleId: view.battleId, phase: "created" }] }),
        getBattle: async () => view,
        async commit(id, commandId, selection, textIntent) {
          sent.push(Buffer.byteLength(JSON.stringify({ commandId, selection, textIntent })));
          throw { code: "INVALID_INPUT" }; // stop at the client boundary
        }
      })
    });
    const block = document.getElementById("socialBattlesBlock");
    await block.querySelector(".sb-commit").listeners.click[0]();
    assert.deepEqual(sent, size === 512 ? [512] : []);
    assert.equal(block.querySelector(".sb-own").textContent, "Начало");
    assert.equal(controller.state.me.actorId, "viewer");
    if (size === 513) assert.match(block.innerText, /Ход не отправлен/);
    controller.dispose();
  }
});

test("simultaneous confirmations retry one identical pilot move only after an authorized opponent commit", async () => {
  for (const scenario of ["race", "second rejection", "unrelated", "withdrawn", "different offer", "different opponent",
    "changed deadline", "already mine", "stale version", "unauthorized", "immutable", "non-pilot"]) {
    const original = {
      battleId: "parallel", version: 0, phase: "created", selfSide: "B", revealed: false, deadlineAt: 100,
      participants: { self: "viewer", opponent: "other" }, selfCommitted: false, opponentCommitted: false,
      readyTextOffers: { offers: [
        { channel: "attack", offerId: "n", tacticType: "N", text: "Начало" },
        { channel: "defense", offerId: "s", tacticType: "S", text: "Ответ" }
      ] }
    };
    const commandId = "existing-choice";
    let next = original;
    const moves = [];
    const { controller, document } = await createControllerHarness({
      initialView: original,
      draft: { battleId: original.battleId, actorId: "viewer", apiOrigin: "http://synthetic.invalid", side: "B", commandId,
        attack: { type: "N", color: "y", offerId: "n", text: "Начало" },
        defense: { type: "S", color: "y", offerId: "s", text: "Ответ" } },
      createApi: () => ({
        me: async () => ({ actorId: "viewer", role: "neutral", allowedColors: ["y"], ranklessFirstBattle: scenario !== "non-pilot" }),
        players: async () => ({ players: [] }),
        listBattles: async () => ({ battles: [{ battleId: next.battleId, phase: next.phase, version: next.version,
          awaitingMyAction: next === original || scenario !== "withdrawn" && !next.selfCommitted }] }),
        getBattle: async () => next,
        async commit(...args) {
          moves.push(JSON.stringify(args));
          if (moves.length === 1) {
            next = { ...original, version: 1, phase: "waiting", opponentCommitted: true };
            if (scenario === "unrelated") next = original;
            if (scenario === "different offer") next.readyTextOffers = { offers: original.readyTextOffers.offers
              .map(line => ({ ...line, text: "Замена" })) };
            if (scenario === "different opponent") next.participants = { self: "viewer", opponent: "stranger" };
            if (scenario === "changed deadline") next.deadlineAt++;
            if (scenario === "already mine") { next.selfCommitted = true; next.opponentCommitted = false; }
            if (scenario === "stale version") next.version = 2;
            if (scenario === "unauthorized") throw { code: "UNAUTHORIZED", status: 401 };
            if (scenario === "immutable") throw { code: "COMMIT_IMMUTABLE", status: 409 };
            throw { code: "COMMIT_REJECTED", status: 409 };
          }
          if (scenario === "second rejection") throw { code: "COMMIT_REJECTED", status: 409 };
          next = { ...next, phase: "committed", version: 2, selfCommitted: true };
          return { code: "COMMITTED", replayed: false, view: next };
        }
      })
    });
    const block = document.getElementById("socialBattlesBlock");
    await block.querySelector(".sb-commit").listeners.click[0]();
    const race = ["race", "second rejection"].includes(scenario);
    assert.equal(moves.length, race ? 2 : 1, scenario);
    if (race) assert.equal(moves[1], moves[0], "same battle, idempotency key, tactics and text");
    if (scenario === "race") assert.equal(block.querySelector(".sb-commit"), null);
    if (scenario === "second rejection") assert.match(block.innerText, /Сервер не принял ход/);
    controller.dispose();
  }
});

test("a signed withdrawn turn disables stale controls without declaring expiry or discarding a draft", async () => {
  const view = {
    battleId: "deadline", version: 1, phase: "waiting", selfSide: "A", revealed: false,
    participants: { self: "viewer", opponent: "other" }, selfCommitted: false, opponentCommitted: true,
    readyTextOffers: { offers: [
      { channel: "attack", offerId: "p", tacticType: "P", text: "Начало" },
      { channel: "attack", offerId: "n", tacticType: "N", text: "Сохранённый выбор" },
      { channel: "defense", offerId: "s", tacticType: "S", text: "Ответ" }
    ] }
  };
  let allowed = true;
  let commits = 0;
  let current = view;
  const { controller, document } = await createControllerHarness({
    initialView: view,
    createApi: () => ({
      me: async () => ({ actorId: "viewer", allowedColors: ["y"], ranklessFirstBattle: true }),
      players: async () => ({ players: [] }),
      listBattles: async () => ({ battles: [{ battleId: view.battleId, phase: current.phase,
        version: current.version, awaitingMyAction: allowed }], awaitingMyAction: Number(allowed) }),
      getBattle: async () => current,
      commit: async () => { commits++; }
    })
  });
  const block = document.getElementById("socialBattlesBlock");
  const select = block.querySelector(".sb-type-select");
  select.value = "N";
  select.listeners.change[0]();
  const stale = block.querySelector(".sb-commit");
  allowed = false;
  await controller.refresh();
  assert.equal(block.querySelector(".sb-commit"), null);
  assert.equal(block.querySelector(".sb-type-select"), null);
  assert.match(block.innerText, /Ход недоступен/);
  assert.doesNotMatch(block.innerText, /Время на ход вышло/);
  await stale.listeners.click[0]();
  assert.equal(commits, 0);
  allowed = true;
  await controller.refresh();
  assert.equal(block.querySelector(".sb-own").textContent, "Сохранённый выбор");
  current = { ...view, phase: "expired", version: 2 };
  allowed = false;
  await controller.refresh();
  assert.match(block.innerText, /Время на ход вышло/);
  assert.equal(block.querySelector(".sb-commit"), null);
  controller.dispose();
});

test("the signed client separates an unrecognized direct win from a saved final", async () => {
  let view = projection({ phase: "revealed", socialVoteTrigger: "NONE", socialOutcome: "NONE", recognizedOutcome: "PENDING" });
  const { controller, document } = await createControllerHarness({
    initialView: view,
    createApi: () => ({
      me: async () => ({ actorId: "viewer", allowedColors: ["y"], ranklessFirstBattle: true }),
      players: async () => ({ players: [] }),
      listBattles: async () => ({ battles: [{ battleId: view.battleId, phase: view.phase }] }),
      getBattle: async () => view
    })
  });
  const block = document.getElementById("socialBattlesBlock");
  assert.match(block.innerText, /Голосование не требуется. Итог ещё не подтверждён/);
  assert.equal(block.querySelector(".sb-recognized-outcome"), null);
  assert.equal(block.querySelector(".sb-social"), null);
  view = { ...view, phase: "final", version: 2, recognizedOutcome: "A_WIN" };
  await controller.refresh();
  assert.doesNotMatch(block.innerText, /ещё не подтверждён/);
  assert.match(block.querySelector(".sb-recognized-outcome").textContent, /Признанный победитель: Аня/);
  controller.dispose();
});

test("a legacy pilot reveal with edited words never promises a vote or invents a winner", async () => {
  for (const trigger of ["AUTHORED_TEXT", "BOTH"]) {
    const view = projection({ phase: "revealed", socialVoteTrigger: trigger, socialOutcome: "PENDING",
      mechanicalOutcome: trigger === "BOTH" ? "DRAW" : "A_WIN", recognizedOutcome: "PENDING" });
    const { controller, document } = await createControllerHarness({
      initialView: view,
      createApi: () => ({
        me: async () => ({ actorId: "viewer", allowedColors: ["y"], ranklessFirstBattle: true }),
        players: async () => ({ players: [] }),
        listBattles: async () => ({ battles: [{ battleId: view.battleId, phase: view.phase }] }),
        getBattle: async () => view
      })
    });
    const block = document.getElementById("socialBattlesBlock");
    assert.match(block.querySelector(".sb-card-head").textContent, /Голосование недоступно/);
    assert.match(block.querySelector(".sb-social").textContent, /пока недоступен/);
    assert.equal(block.querySelector(".sb-recognized-outcome"), null);
    assert.equal(block.querySelector(".sb-outcome").textContent, trigger === "BOTH" ? "Ничья" : "Победа");
    controller.dispose();
  }
});

test("a signed list does not authorize another actor's projection", async () => {
  const foreign = projection({ participants: { self: "other", opponent: "viewer" } });
  const harness = await createControllerHarness({ initialView: foreign });
  assert.equal(harness.controller.state.views.size, 0);
  assert.match(harness.controller.state.error, /Ответ боя неполный/);
  assert.doesNotMatch(harness.document.getElementById("socialBattlesBlock").innerText, /Аня|Боря/);
  harness.controller.dispose();
});

test("UNAUTHORIZED clears cached projections", async () => {
  const initial = projection();
  let revoked = false;
  const harness = await createControllerHarness({
    initialView: initial,
    createApi: () => ({
      me: async () => ({ actorId: "viewer", allowedColors: ["y"] }),
      players: async () => ({ players: [] }),
      listBattles: async () => ({ battles: [{ battleId: initial.battleId, phase: "final" }] }),
      getBattle: async () => {
        if (revoked) throw { code: "UNAUTHORIZED" };
        return initial;
      }
    })
  });
  const { controller, document, window } = harness;
  const block = document.getElementById("socialBattlesBlock");
  assert.equal(controller.state.views.get(initial.battleId), initial);
  assert.match(block.innerText, /Признанный победитель: Аня/);
  revoked = true;
  await controller.refresh();
  assert.equal(window.Game.SocialBattles.controller, controller);
  assert.equal(controller.state.views.size, 0);
  assert.equal(controller.state.me, null);
  assert.equal(block.querySelectorAll(".sb-result").length, 0);
  assert.match(block.innerText, /Сессия недействительна/);
  controller.dispose();
});

test("session change discards a delayed response from the prior controller", async () => {
  const firstView = projection({ participants: { self: "first", opponent: "other" }, participantNames: { self: "first", opponent: "Opponent" } });
  const secondView = projection({
    version: 2, participants: { self: "second", opponent: "other" }, participantNames: { self: "second", opponent: "Opponent" }
  });
  let oldGetCalls = 0;
  let resolveOld;
  const harness = await createControllerHarness({
    initialView: firstView,
    sessionId: "first",
    createApi: ({ sessionId }) => ({
      me: async () => ({ actorId: sessionId, allowedColors: ["y"] }),
      players: async () => ({ players: [] }),
      listBattles: async () => ({ battles: [{ battleId: firstView.battleId, phase: "final" }] }),
      getBattle: async () => {
        if (sessionId === "first" && ++oldGetCalls > 1) {
          return new Promise((resolve) => { resolveOld = resolve; });
        }
        return sessionId === "first" ? firstView : secondView;
      }
    })
  });
  const firstController = harness.controller;
  const pendingOldRefresh = firstController.refresh();
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(typeof resolveOld, "function");
  harness.setSession("second");
  await harness.emitSessionChange();
  const secondController = harness.window.Game.SocialBattles.controller;
  assert.ok(secondController && secondController !== firstController);
  assert.equal(firstController.disposed, true);
  assert.equal(secondController.state.me.actorId, "second");
  assert.match(harness.document.getElementById("socialBattlesBlock").innerText, /Признанный победитель: second/);
  resolveOld(projection({ version: 99, recognizedOutcome: "B_WIN" }));
  await pendingOldRefresh;
  assert.equal(firstController.state.views.size, 0);
  assert.equal(secondController.state.views.get(secondView.battleId), secondView);
  secondController.dispose();
});
test("UI collapsed result: authoritative winner remains readable on the closed card",async()=>{
  for(const me of ["A","B"]){
    const view=projection({selfSide:me,participantNames:me==="A"?{self:"Аня",opponent:"Боря"}:{self:"Боря",opponent:"Аня"},mechanicalOutcome:"B_WIN",recognizedOutcome:"B_WIN"});
    const h=await createControllerHarness({initialView:view});
    const block=h.document.getElementById("socialBattlesBlock");
    await block.querySelector(".sb-card-head").listeners.click[0]();
    const head=block.querySelector(".sb-card-head");
    assert.equal(head.attributes["aria-expanded"],"false");
    assert.match(head.textContent,/Признанный победитель: Боря/);
    assert.equal(block.querySelectorAll(".sb-card").length,1);
    assert.equal(block.querySelectorAll(".sb-recognized-outcome").length,0);
    await head.listeners.click[0]();
    assert.equal(block.querySelectorAll(".sb-recognized-outcome").length,1);
    h.controller.dispose();
  }
});
test("UI collapsed result: completed draw remains readable",async()=>{
    const view=projection({mechanicalOutcome:"DRAW",recognizedOutcome:"DRAW"});
    const h=await createControllerHarness({initialView:view});
    const block=h.document.getElementById("socialBattlesBlock");
    await block.querySelector(".sb-card-head").listeners.click[0]();
    assert.match(block.querySelector(".sb-card-head").textContent,/Признанный итог: ничья/);
    h.controller.dispose();
});
test("UI collapsed result: pending recognition keeps ordinary status rather than showing a winner",async()=>{
  const view=projection({phase:"revealed",recognizedOutcome:"PENDING",socialOutcome:"PENDING",socialVoteTrigger:"DRAW"});
  const h=await createControllerHarness({initialView:view});
  const block=h.document.getElementById("socialBattlesBlock");
  await block.querySelector(".sb-card-head").listeners.click[0]();
  const head=block.querySelector(".sb-card-head");
  assert.match(head.textContent,/Голосование/);
  assert.doesNotMatch(head.textContent,/Признанный победитель|Признанный итог/);
  h.controller.dispose();
});
