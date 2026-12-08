// Synthetic-DOM contract tests for the spectator vote card. No browser, server, or live API.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = path.join(ROOT, "AsyncScene", "Web", "social", "social-spectator-ui.js");
const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";

class Element {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.children = [];
    this.parentNode = null;
    this.attributes = {};
    this.listeners = {};
    this.className = "";
    this.id = "";
    this.disabled = false;
    this.type = "";
    this._text = null;
  }
  get isConnected() {
    let node = this;
    while (node) {
      if (node === this.ownerDocument.root) return true;
      node = node.parentNode;
    }
    return false;
  }
  get textContent() {
    return this._text !== null ? this._text : this.children.map((child) => child.textContent).join("");
  }
  set textContent(value) {
    this.replaceChildren();
    this._text = String(value);
  }
  append(...nodes) {
    for (const node of nodes) {
      if (node.parentNode) node.parentNode.removeChild(node);
      node.parentNode = this;
      this.children.push(node);
    }
  }
  insertBefore(node, reference) {
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    const index = this.children.indexOf(reference);
    this.children.splice(index < 0 ? this.children.length : index, 0, node);
  }
  removeChild(node) {
    const index = this.children.indexOf(node);
    if (index >= 0) this.children.splice(index, 1);
    node.parentNode = null;
  }
  replaceChildren(...nodes) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this._text = null;
    this.append(...nodes);
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  addEventListener(name, handler) {
    (this.listeners[name] ||= []).push(handler);
  }
  async click() {
    if (this.disabled) return;
    let result;
    for (const handler of this.listeners.click || []) result = handler({ target: this });
    return result;
  }
  querySelector(selector) {
    return descendants(this).find((node) => matches(node, selector)) || null;
  }
}

class Document {
  constructor() {
    this.readyState = "loading";
    this.listeners = {};
    this.root = new Element("document", this);
  }
  createElement(tag) { return new Element(tag, this); }
  getElementById(id) {
    return descendants(this.root).find((node) => node.id === id) || null;
  }
  addEventListener(name, handler) {
    (this.listeners[name] ||= []).push(handler);
  }
}

function matches(node, selector) {
  if (selector.startsWith(".")) return node.className.split(/\s+/).includes(selector.slice(1));
  if (selector.startsWith("#")) return node.id === selector.slice(1);
  return node.tagName.toLowerCase() === selector.toLowerCase();
}

function descendants(node) {
  const out = [];
  for (const child of node.children || []) {
    out.push(child);
    out.push(...descendants(child));
  }
  return out;
}

function findAll(node, selector) { return descendants(node).filter((item) => matches(item, selector)); }
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const tick = async () => {
  await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  await Promise.resolve();
};

function makeProjection(battleId = ID_A, overrides = {}) {
  return {
    battleId,
    phase: "revealed",
    participantNames: { A: "Аня", B: "Боря" },
    dialogue: null,
    vote: { status: "open", eligible: true, myBallot: null },
    ...overrides
  };
}

function harness({ api, sessionId = "session-a", onSession } = {}) {
  const document = new Document();
  const anchor = document.createElement("div");
  anchor.id = "socialBattlesBlock";
  document.root.append(anchor);
  let currentSession = { sessionId };
  const root = {
    document,
    localStorage: { getItem: () => JSON.stringify({ enabled: true }) },
    Game: {
      SocialConfig: { read: () => ({ enabled: true, apiOrigin: "https://unit.test" }) },
      SocialSession: {
        SESSION_EVENT: "social-session",
        getSession: async () => currentSession
      },
      SocialApi: {
        create: () => api
      }
    },
    addEventListener(name, handler) {
      if (name === "social-session") onSession = handler;
    }
  };
  const context = { window: root, setTimeout: () => 1, clearTimeout: () => {} };
  vm.runInNewContext(fs.readFileSync(SOURCE, "utf8"), context, { filename: SOURCE });
  return {
    root,
    document,
    setSession(value) { currentSession = value; },
    sessionChanged() { if (onSession) onSession(); },
    async boot() { await root.Game.SocialSpectator.boot(); await tick(); },
    get body() { return document.getElementById("socialSpectatorRoot"); },
    active() { return root.Game.SocialSpectator.getActive(); }
  };
}

async function openBattle(app, battleId = ID_A) {
  await app.boot();
  const item = findAll(app.body, ".sp-item").find((node) => node.getAttribute("data-battle-id") === battleId);
  assert.ok(item, "battle summary rendered");
  await item.click();
  await tick();
  return findAll(app.body, ".sp-card-slot").find((node) => node.getAttribute("data-for-battle-id") === battleId);
}


class HtmlCollectionLike {
  constructor(nodes) {
    this.length = nodes.length;
    nodes.forEach((node, index) => { this[index] = node; });
  }
  *[Symbol.iterator]() {
    for (let index = 0; index < this.length; index++) yield this[index];
  }
}

test("accepted vote receipt works with HTMLCollection-like parent children", async () => {
  const receipt = deferred();
  const calls = [];
  let battleReads = 0;
  const api = {
    listPublicBattles: async () => ({ battles: [{ battleId: ID_A, phase: "revealed", participantNames: { A: "Аня", B: "Боря" } }] }),
    getBattle: async () => { battleReads++; return makeProjection(); },
    castVote: (battleId, choice) => { calls.push([battleId, choice]); return receipt.promise; },
    dispose() {}
  };
  const app = harness({ api });
  const slot = await openBattle(app);
  const readsBeforeVote = battleReads;
  const send = findAll(slot, ".sp-vote-button")[0].click();
  await tick();
  assert.deepEqual(calls, [[ID_A, "A"]]);

  const parent = app.body;
  parent.children = new HtmlCollectionLike(Array.from(parent.children));
  assert.equal(typeof parent.children.find, "undefined", "the fixture must not provide Array methods");

  receipt.resolve({ choice: "A", replayed: false });
  await send;
  await tick();

  assert.match(slot.textContent, /Твой голос учтён: за Аня/);
  assert.doesNotMatch(slot.textContent, /Не удалось отправить голос|Статус обновляется/);
  assert.equal(findAll(slot, ".sp-vote-button").length, 0);
  assert.equal(battleReads, readsBeforeVote, "an accepted exact receipt must not trigger the error refresh");
});
