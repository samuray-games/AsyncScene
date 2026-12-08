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

test("eligible open projection without optional myBallot confirms the receipt through vote closure", async () => {
  const receipt = deferred();
  const calls = [];
  let projection = makeProjection();
  delete projection.vote.myBallot;
  const api = {
    listPublicBattles: async () => ({ battles: [{ battleId: ID_A, phase: "revealed", participantNames: { A: "Аня", B: "Боря" } }] }),
    getBattle: async () => projection,
    castVote: (battleId, choice) => { calls.push([battleId, choice]); return receipt.promise; },
    dispose() {}
  };
  const app = harness({ api });
  let slot = await openBattle(app);
  let buttons = findAll(slot, ".sp-vote-button");
  assert.deepEqual(buttons.map((b) => b.textContent), ["Поддержать Аня", "Поддержать Боря"]);

  const first = buttons[0].click();
  const second = buttons[0].click();
  await tick();
  assert.deepEqual(calls, [[ID_A, "A"]], "simultaneous clicks issue one API request");
  assert.equal(findAll(slot, ".sp-vote-button").every((b) => b.disabled), true);
  assert.doesNotMatch(slot.textContent, /Голос учтён/);

  receipt.resolve({ choice: "A", replayed: false });
  await Promise.all([first, second]);
  assert.match(slot.textContent, /Твой голос учтён: за Аня/);
  assert.equal(findAll(slot, ".sp-vote-button").length, 0);
  assert.doesNotMatch(slot.textContent, /\b\d+:\d+\b/);

  projection = makeProjection(ID_A, { vote: { status: "closed", eligible: false } });
  await app.active().start();
  await tick();
  slot = findAll(app.body, ".sp-card-slot")[0];
  assert.match(slot.textContent, /Твой голос учтён: за Аня/, "a fresh closed projection cannot clear the confirmed receipt");
  assert.match(slot.textContent, /Голосование закрыто\. Итог подводится/);
  assert.equal(findAll(slot, ".sp-vote-button").length, 0);
});

test("closed/error response never claims success and refreshes neutral closed state", async () => {
  let projection = makeProjection();
  let callCount = 0;
  const api = {
    listPublicBattles: async () => ({ battles: [{ battleId: ID_A, phase: "revealed", participantNames: { A: "Аня", B: "Боря" } }] }),
    getBattle: async () => projection,
    castVote: async () => {
      callCount++;
      projection = makeProjection(ID_A, { vote: { status: "closed", eligible: false, myBallot: null } });
      const error = new Error("VOTE_CLOSED");
      error.code = "VOTE_CLOSED";
      throw error;
    },
    dispose() {}
  };
  const app = harness({ api });
  let slot = await openBattle(app);
  let buttons = findAll(slot, ".sp-vote-button");
  const first = buttons[0].click();
  const second = buttons[1].click();
  await Promise.all([first, second]);
  await tick();
  slot = findAll(app.body, ".sp-card-slot")[0];
  assert.equal(callCount, 1, "a second side cannot race the pending submission");
  assert.match(slot.textContent, /Голосование закрыто\. Итог подводится/);
  assert.doesNotMatch(slot.textContent, /Голос учтён|Толпа поддержала|\b\d+:\d+\b/);
  assert.equal(findAll(slot, ".sp-vote-button").length, 0);
});

test("uncertain vote stays locked until a confirmed ballot or closure", async () => {
  let projection = makeProjection();
  delete projection.vote.myBallot;
  let voteCalls = 0;
  let battleReads = 0;
  const api = {
    listPublicBattles: async () => ({ battles: [{ battleId: ID_A, phase: "revealed", participantNames: { A: "Аня", B: "Боря" } }] }),
    getBattle: async () => { battleReads++; return projection; },
    castVote: async () => {
      voteCalls++;
      throw new TypeError("Failed to fetch");
    },
    dispose() {}
  };
  const app = harness({ api });
  let slot = await openBattle(app);
  assert.equal(findAll(slot, ".sp-vote-button").length, 2, "eligible OPEN without myBallot permits the first vote");

  await findAll(slot, ".sp-vote-button")[0].click();
  await tick();
  slot = findAll(app.body, ".sp-card-slot")[0];
  assert.equal(voteCalls, 1, "a transport error must not automatically repeat the POST");
  assert.ok(battleReads >= 2, "the controller refreshes authoritative projection state");
  assert.doesNotMatch(slot.textContent, /Твой голос учтён/);
  assert.match(slot.textContent, /Проверяем, был ли учтён голос/);
  assert.equal(findAll(slot, ".sp-vote-button").length, 0, "refreshed omission does not prove the vote was not recorded");

  for (const vote of [
    { status: "open", eligible: true, myBallot: null },
    { status: "open", eligible: true, myBallot: "invalid" },
    { status: "unknown", eligible: true },
    { status: "open", eligible: true }
  ]) {
    projection = makeProjection(ID_A, { vote });
    await app.active().start();
    await tick();
    slot = findAll(app.body, ".sp-card-slot")[0];
    assert.equal(findAll(slot, ".sp-vote-button").length, 0);
    assert.doesNotMatch(slot.textContent, /Твой голос учтён/);
  }
  assert.equal(voteCalls, 1);

  projection = makeProjection(ID_A, { vote: { status: "open", eligible: true, myBallot: "B" } });
  await app.active().start();
  await tick();
  slot = findAll(app.body, ".sp-card-slot")[0];
  assert.match(slot.textContent, /Твой голос учтён: за Боря/);
  assert.equal(findAll(slot, ".sp-vote-button").length, 0);

  projection = makeProjection(ID_A, { vote: { status: "closed", eligible: false } });
  await app.active().start();
  await tick();
  slot = findAll(app.body, ".sp-card-slot")[0];
  assert.equal(voteCalls, 1);
  assert.match(slot.textContent, /Твой голос учтён: за Боря/);
  assert.match(slot.textContent, /Голосование закрыто\. Итог подводится/);

  projection = makeProjection(ID_A, { vote: { status: "open", eligible: true } });
  await app.active().start();
  await tick();
  slot = findAll(app.body, ".sp-card-slot")[0];
  assert.match(slot.textContent, /Твой голос учтён: за Боря/);
  assert.match(slot.textContent, /Голосование закрыто/);
  assert.doesNotMatch(slot.textContent, /Толпа решает/);
  assert.equal(findAll(slot, ".sp-vote-button").length, 0);
});

test("closure resolves the wait without allowing a stale OPEN to retry", async () => {
  const open = makeProjection(ID_A, { vote: { status: "open", eligible: true } });
  let projection = open;
  let calls = 0;
  const app = harness({ api: {
    listPublicBattles: async () => ({ battles: [{ battleId: ID_A, phase: "revealed" }] }),
    getBattle: async () => projection,
    castVote: async () => { calls++; throw new TypeError("Failed to fetch"); },
    dispose() {}
  }});
  let slot = await openBattle(app);
  await findAll(slot, ".sp-vote-button")[0].click();
  await tick();
  projection = makeProjection(ID_A, { vote: { status: "closed", eligible: false } });
  await app.active().start();
  await tick();
  slot = findAll(app.body, ".sp-card-slot")[0];
  assert.match(slot.textContent, /Голосование закрыто/);
  assert.doesNotMatch(slot.textContent, /Проверяем, был ли учтён голос|Твой голос учтён/);
  projection = open;
  await app.active().start();
  await tick();
  slot = findAll(app.body, ".sp-card-slot")[0];
  assert.match(slot.textContent, /Голосование закрыто/);
  assert.doesNotMatch(slot.textContent, /Толпа решает|Проверяем, был ли учтён голос|Твой голос учтён/);
  assert.equal(findAll(slot, ".sp-vote-button").length, 0);
  assert.equal(calls, 1);
});

test("a stale OPEN projection cannot submit after a newer CLOSED response", async () => {
  const openProjection = makeProjection();
  delete openProjection.vote.myBallot;
  const closedProjection = makeProjection(ID_A, { vote: { status: "closed", eligible: false } });
  let projection = openProjection;
  let voteCalls = 0;
  const api = {
    listPublicBattles: async () => ({ battles: [{ battleId: ID_A, phase: "revealed", participantNames: { A: "Аня", B: "Боря" } }] }),
    getBattle: async () => projection,
    castVote: async (_battleId, choice) => { voteCalls++; return { choice, replayed: false }; },
    dispose() {}
  };
  const app = harness({ api });
  const slot = await openBattle(app);
  const staleButton = findAll(slot, ".sp-vote-button")[0];
  assert.ok(staleButton);

  projection = closedProjection;
  await app.active().start();
  await tick();
  const refreshedSlot = findAll(app.body, ".sp-card-slot")[0];
  assert.equal(findAll(refreshedSlot, ".sp-vote-button").length, 0, "the newer server response closes voting");
  await staleButton.click();
  assert.equal(voteCalls, 0, "a detached control cannot submit from its stale OPEN projection");
});

test("API absence or an incomplete projection hides vote controls", async () => {
  const api = {
    listPublicBattles: async () => ({ battles: [{ battleId: ID_A, phase: "revealed", participantNames: { A: "Аня", B: "Боря" } }] }),
    getBattle: async () => makeProjection(),
    dispose() {}
  };
  const app = harness({ api });
  const slot = await openBattle(app);
  assert.equal(findAll(slot, ".sp-vote-button").length, 0);

  const api2 = {
    ...api,
    castVote: async () => ({ choice: "A", replayed: false }),
    getBattle: async () => makeProjection(ID_A, { participantNames: { A: "Аня", B: "?" } })
  };
  const app2 = harness({ api: api2 });
  const slot2 = await openBattle(app2);
  assert.equal(findAll(slot2, ".sp-vote-button").length, 0);

  for (const vote of [
    { status: "closed", eligible: true },
    { status: "unknown", eligible: true }
  ]) {
    const closedOrUnknown = harness({ api: {
      ...api,
      castVote: async () => ({ choice: "A", replayed: false }),
      getBattle: async () => makeProjection(ID_A, { vote })
    } });
    const closedOrUnknownSlot = await openBattle(closedOrUnknown);
    assert.equal(findAll(closedOrUnknownSlot, ".sp-vote-button").length, 0, `${vote.status} never shows controls`);
  }
});

test("a receipt from a session that became stale is ignored", async () => {
  const receipt = deferred();
  const calls = [];
  const api = {
    listPublicBattles: async () => ({ battles: [{ battleId: ID_A, phase: "revealed", participantNames: { A: "Аня", B: "Боря" } }] }),
    getBattle: async () => makeProjection(),
    castVote: (battleId, choice) => { calls.push([battleId, choice]); return receipt.promise; },
    dispose() {}
  };
  const app = harness({ api });
  let slot = await openBattle(app);
  const send = findAll(slot, ".sp-vote-button")[0].click();
  await tick();
  assert.deepEqual(calls, [[ID_A, "A"]]);

  app.setSession({ sessionId: "session-b" });
  await app.boot();
  await findAll(app.body, ".sp-item")[0].click();
  await tick();
  receipt.resolve({ choice: "A", replayed: false });
  await send;
  await tick();

  slot = findAll(app.body, ".sp-card-slot")[0];
  assert.ok(slot);
  assert.doesNotMatch(slot.textContent, /Твой голос учтён/);
  assert.equal(findAll(slot, ".sp-vote-button").length, 2);

  await openBattle(app);
  assert.equal(findAll(app.body, ".sp-vote-button").length, 2, "same B session stays independent");
  app.setSession({ sessionId: "session-a" });
  slot = await openBattle(app);
  assert.equal(findAll(slot, ".sp-vote-button").length, 0, "returning to A retains its uncertain vote");
  assert.match(slot.textContent, /Проверяем, был ли учтён голос/);
  assert.doesNotMatch(slot.textContent, /Твой голос учтён/);
  assert.deepEqual(calls, [[ID_A, "A"]]);
});

test("late projection for a collapsed battle cannot replace the selected battle card", async () => {
  const oldCard = deferred();
  const api = {
    listPublicBattles: async () => ({ battles: [
      { battleId: ID_A, phase: "revealed", participantNames: { A: "Старая Аня", B: "Старый Боря" } },
      { battleId: ID_B, phase: "revealed", participantNames: { A: "Новая Аня", B: "Новый Боря" } }
    ] }),
    getBattle: (battleId) => battleId === ID_A ? oldCard.promise : Promise.resolve(makeProjection(ID_B, { participantNames: { A: "Новая Аня", B: "Новый Боря" } })),
    dispose() {}
  };
  const app = harness({ api });
  await app.boot();
  await findAll(app.body, ".sp-item").find((item) => item.getAttribute("data-battle-id") === ID_A).click();
  await tick();
  await findAll(app.body, ".sp-item").find((item) => item.getAttribute("data-battle-id") === ID_B).click();
  await tick();
  oldCard.resolve(makeProjection(ID_A, { participantNames: { A: "Старая Аня", B: "Старый Боря" } }));
  await tick();
  const slots = findAll(app.body, ".sp-card-slot");
  assert.equal(slots.length, 1);
  assert.equal(slots[0].getAttribute("data-for-battle-id"), ID_B);
  assert.match(app.body.textContent, /Новая Аня/);
  assert.doesNotMatch(slots[0].textContent, /Старая Аня/);
});
