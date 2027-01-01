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
    document,crypto:{randomUUID:()=>"fictitious-operation-id"},setTimeout:()=>0,clearTimeout:()=>{},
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

for(const ordinary of [true,false])test(`actual create control refreshes own progress only in ordinary mode: ${ordinary}`,async()=>{
 let balance=10,reads=0,launches=0;
 const harness=await createControllerHarness({createApi:()=>({
  me:async()=>{reads++;return {actorId:'viewer',allowedColors:['y'],ranklessFirstBattle:!ordinary,...(ordinary?{ordinaryProgressMode:'server-owned',ordinaryProgress:{kind:'available',progress:{points:balance,rep:0,wins:0,influence:0,weekly:{gained:0,startAt:0}}}}:{})};},
  players:async()=>({players:[{actorId:'other',displayName:'Боря',allowedColors:['y']}]}),
  listBattles:async()=>({battles:[]}),
  getBattle:async()=>projection(),
  createBattle:async()=>{launches++;balance=9;return {battleId:'new-fictional-battle'};}
 })});
 const {controller,document}=harness;const panel=document.getElementById('socialBattlesBlock');assert.ok(panel);
 const select=panel.querySelector('.sb-opponent'),go=panel.querySelector('.sb-challenge-btn');assert.ok(select&&go);select.value='other';
 const initial=reads;await go.listeners.click[0]();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(launches,1);assert.equal(reads,initial+(ordinary?1:0));
 if(ordinary)assert.equal(controller.state.me.ordinaryProgress.progress.points,9);
 controller.dispose();
});
