// Offline shared-session lifecycle smoke using exact, externally supplied reviewed sources.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createContext, runInContext } from "node:vm";
import { setImmediate } from "node:timers/promises";

const pinned = [
  ["SOCIAL_API_FIXTURE", "feb7b13cfa42dcb0fea7471016b21f050a4d1ff8"], // #559 157dd678
  ["SOCIAL_PARTICIPANT_FIXTURE", "89dbe7c765f831a2c284ba81c18d2cf80c22f4b5"], // #560 70dd75c
  ["SOCIAL_SPECTATOR_FIXTURE", "9f9285fde5cd79d6d82476e92e127a51011022dc"] // 913086b
];
function source([name, expected]) {
  const path = process.env[name];
  assert.ok(path, "Set " + name + " to the reviewed fixture");
  const bytes = readFileSync(path);
  assert.equal(createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex"), expected, name);
  return bytes.toString("utf8");
}

class Node {
  children = [];
  parentNode = null;
  className = "";
  dataset = {};
  get innerText() { return this.textContent; }
  get nextSibling() { return this.parentNode?.children[this.parentNode.children.indexOf(this) + 1] ?? null; }
  attrs = new Map();
  handlers = new Map();
  text = "";
  constructor(root = false) { this.root = root; }
  get isConnected() { return this.root || !!this.parentNode?.isConnected; }
  get textContent() { return this.text + this.children.map((child) => child.textContent).join(""); }
  set textContent(text) { this.replaceChildren(); this.text = text; }
  append(...nodes) { this.insertBeforeAll(this.children.length, nodes); }
  insertBefore(node, ref) { this.insertBeforeAll(this.children.indexOf(ref), [node]); }
  insertBeforeAll(i, nodes) {
    for (const node of nodes) {
      node.parentNode = this;
      this.children.splice(i++, 0, node);
    }
  }
  replaceChildren(...nodes) {
    for (const node of this.children) node.parentNode = null;
    this.children.length = 0;
    this.text = "";
    this.append(...nodes);
  }
  *all() {
    for (const child of this.children) { yield child; yield* child.all(); }
  }
  setAttribute(name, value) { this.attrs.set(name, String(value)); }
  getAttribute(name) { return this.attrs.get(name) ?? null; }
  addEventListener(name, callback) { this.handlers.set(name, callback); }
  async click() {
    assert.ok(this.isConnected && !this.disabled, "fixture only clicks enabled, attached buttons");
    return this.handlers.get("click")?.();
  }
  querySelector(selector) { return find(this, selector)[0] ?? null; }
}

function find(node, selector) {
  return [...node.all()].filter((n) => selector.startsWith("[")
    ? n.attrs.has(selector.slice(1, -1)) : n.className.split(/\s+/).includes(selector.slice(1)));
}


const origin = "https://fixture.invalid";
const owned = "11111111-1111-4111-8111-111111111111";
const watched = "22222222-2222-4222-8222-222222222222";
const names = { A: "Анна", B: "Борис" };

function finalView(session) {
  const displayName = session === "first" ? "Первый игрок" : "Второй игрок";
  const selection = { attackType: "P", defenseType: "S", attackColor: "y", defenseColor: "y" };
  const reply = { attack: { text: "ответ" }, defense: { text: "защита" } };
  return { battleId: owned, version: 1, schemaVersion: 1, rulesVersion: "tactical_v1",
    deadlineAt: 1, phase: "final", revealed: true, selfSide: "A", selfCommitted: true,
    opponentCommitted: true, participants: { self: session, opponent: "other" },
    participantNames: { self: displayName, opponent: "Другой" }, mechanicalOutcome: "A_WIN",
    recognizedOutcome: "A_WIN", socialOutcome: "NONE", socialVoteTrigger: "NONE",
    resolution: { hitA: true, hitB: false, pressureA: 2, pressureB: 1 },
    selections: { A: selection, B: selection }, committedTexts: { A: reply, B: reply } };
}

test("both ordinary panels reread on a shared session change without retaining the old outcome or ballot", async () => {
  const html = new Node(true);
  const anchor = new Node();
  anchor.id = "battlesBlock";
  html.append(anchor);
  const byId = (id) => [...html.all()].find((node) => node.id === id) ?? null;
  const document = { readyState: "loading", addEventListener() {}, createElement: () => new Node(),
    createTextNode: (text) => Object.assign(new Node(), { text }), getElementById: byId };
  let sessionId = "first";
  const listeners = [];
  const network = [];
  const unexpected = [];
  let releasePost;
  const response = (body) => ({ ok: true, json: async () => body });
  const watchedSummary = { battleId: watched, phase: "revealed", participantNames: names };
  const window = {
    document, setInterval: () => 1, clearInterval() {},
    addEventListener(name, cb) { if (name === "session-change") listeners.push(cb); },
    localStorage: { getItem: () => '{"enabled":true}' },
    sessionStorage: { length: 0, getItem: () => null, setItem() {}, removeItem() {} },
    Game: {
      SocialConfig: { read: () => ({ enabled: true, apiOrigin: origin }) },
      SocialSession: { SESSION_EVENT: "session-change", getSession: async () => ({ sessionId }),
        signRequest: async (terms) => ({ "Session-Id": terms.sessionId }) }
    },
    async fetch(url, init) {
      assert.ok(url.startsWith(origin + "/"), "synthetic origin only");
      const path = url.slice(origin.length), session = init.headers["Session-Id"];
      network.push({ path, session, method: init.method, signal: init.signal });
      if (init.method === "GET") {
        if (path === "/v1/me") return response({ actorId: session, allowedColors: ["y"] });
        if (path === "/v1/players?scope=challengeable") return response({ players: [] });
        if (path === "/v1/battles?scope=mine") return response({ battles: [{ battleId: owned, phase: "final" }] });
        if (path === "/v1/battles?scope=public") return response({ battles: [watchedSummary] });
        if (path === "/v1/battles/" + owned) return response(finalView(session));
        if (path === "/v1/battles/" + watched) return response({ ...watchedSummary, vote: { status: "open", eligible: true } });
      }
      if (path === "/v1/battles/" + watched + "/votes" && init.method === "POST" && session === "first") {
        assert.equal(init.body, '{"choice":"A"}');
        return new Promise((resolve) => { releasePost = () => resolve(response({ choice: "A", replayed: false })); });
      }
      unexpected.push([path, session, init.method]);
      throw new Error("Unrecognized synthetic request");
    }
  };
  class Option extends Node {}
  const vm = createContext({ window, Option, AbortController, setTimeout: () => 1, clearTimeout() {} });
  for (const spec of pinned) runInContext(source(spec), vm, { filename: spec[0] });
  const participant = window.Game.SocialBattles;
  const spectator = window.Game.SocialSpectator;
  const tick = async () => { await setImmediate(); await setImmediate(); };
  const host = () => byId("socialSpectatorBlock");
  const battlePanel = () => byId("socialBattlesBlock");
  const openWatched = async () => { await find(host(), ".sp-item")[0].click(); await tick(); };

  await participant.boot();
  await spectator.boot();
  await openWatched();
  assert.match(battlePanel().textContent, /Признанный победитель: Первый игрок/);
  assert.equal(find(host(), ".sp-vote-button").length, 2);
  const oldParticipant = network.find(x => x.session === "first" && x.path === "/v1/me");
  const oldSpectator = network.find(x => x.session === "first" && x.path === "/v1/battles?scope=public");
  assert.notEqual(oldParticipant.signal, oldSpectator.signal);
  const pending = find(host(), ".sp-vote-button")[0].click();
  await tick();
  assert.equal(typeof releasePost, "function");
  assert.doesNotMatch(host().textContent, /Твой голос учтён/);

  sessionId = "second";
  assert.equal(listeners.length, 2);
  for (const listener of listeners) listener();
  await tick();
  await openWatched();
  assert.equal(oldParticipant.signal.aborted, true);
  assert.equal(oldSpectator.signal.aborted, true);
  assert.match(battlePanel().textContent, /Признанный победитель: Второй игрок/);
  assert.doesNotMatch(battlePanel().textContent, /Первый игрок/);
  releasePost();
  await pending;
  await tick();
  assert.doesNotMatch(host().textContent, /Твой голос учтён/);
  assert.equal(find(host(), ".sp-vote-button").length, 2);
  for (const id of [owned, watched]) {
    assert.ok(network.some(x => x.session === "second" && x.path === "/v1/battles/" + id && x.method === "GET"));
  }

  const secondParticipant = network.find(x => x.session === "second" && x.path === "/v1/me");
  const secondSpectator = network.find(x => x.session === "second" && x.path === "/v1/battles?scope=public");
  participant.controller.dispose();
  assert.equal(secondParticipant.signal.aborted, true);
  assert.equal(secondSpectator.signal.aborted, false);
  const before = network.length;
  await spectator.getActive().start();
  await tick();
  assert.ok(network.slice(before).some(x => x.session === "second" && x.path === "/v1/battles/" + watched));
  assert.equal(find(host(), ".sp-vote-button").length, 2);
  assert.equal(network.filter(x => x.method === "POST").length, 1);
  assert.deepEqual(unexpected, []);
  spectator.getActive().dispose();
});
