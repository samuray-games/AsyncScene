// R399 scoped integration candidate: actual browser client + accepted vote model,
// joined only through an in-process fetch adapter. No socket, browser, or production code.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";
import { createCrossRouteVoteModel } from "../chat05b_k2_cross_route_privacy_cloud_successor/cross_route_vote_model.mjs";

const apiSource = await readFile(new URL("../../AsyncScene/Web/social/social-api.js", import.meta.url), "utf8");
const uiSource = await readFile(new URL("../../AsyncScene/Web/social/social-spectator-ui.js", import.meta.url), "utf8");

function makeModel() {
  return createCrossRouteVoteModel({ now: () => 1000, createId: () => "r399-vote-id" });
}
function seed(model, action, body) {
  const result = model.route({ method: "POST", path: "/__seed__/" + action, body });
  assert.equal(result.status, 200, "seed " + action);
  return result.body;
}
function seedBattle(model, battleId, extra = {}) {
  seed(model, "battle", {
    battleId,
    phase: "revealed",
    deadlineAt: 3_601_000,
    deadlineAtMs: 2_000,
    openedAtMs: 500,
    quorum: 3,
    participants: { A: "actor-a", B: "actor-b" },
    participantNames: { A: "Alpha", B: "Beta" },
    socialVoteTrigger: "DRAW",
    voteLifecycle: "open",
    legacyVoteStatus: "open",
    npcBallots: [],
    finalChoice: null,
    ...extra,
  });
}
function validSpectatorDto(value) {
  return !!value &&
    value.schemaVersion === 2 &&
    typeof value.battleId === "string" &&
    ["waiting", "revealed", "final", "expired"].includes(value.phase) &&
    value.participantNames && typeof value.participantNames.A === "string" &&
    typeof value.participantNames.B === "string" &&
    value.vote && ["none", "open", "closed"].includes(value.vote.status) &&
    typeof value.vote.eligible === "boolean" &&
    (value.vote.myBallot === undefined || ["A", "B"].includes(value.vote.myBallot));
}

// Small DOM surface sufficient to run the unmodified spectator UI module.
class FakeElement {
  constructor(tag, doc) {
    this.tagName = tag;
    this.ownerDocument = doc;
    this.parentNode = null;
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.className = "";
    this.id = "";
    this._text = "";
  }
  set textContent(value) {
    this._text = value == null ? "" : String(value);
    for (const child of this.children) child.parentNode = null;
    this.children = [];
  }
  get textContent() {
    return this._text + this.children.map((child) => child.textContent).join("");
  }
  append(...nodes) {
    this._text = "";
    for (const node of nodes) {
      node.parentNode = this;
      this.children.push(node);
    }
  }
  replaceChildren(...nodes) {
    for (const child of this.children) child.parentNode = null;
    this._text = "";
    this.children = [];
    this.append(...nodes);
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener(name, callback) {
    (this.listeners[name] ||= []).push(callback);
  }
  dispatch(name) {
    for (const callback of this.listeners[name] || []) callback({ type: name, target: this });
  }
  querySelector(selector) {
    if (selector === ".sp-root") {
      return this.find((node) => String(node.className).split(/\s+/).includes("sp-root"));
    }
    return null;
  }
  find(predicate) {
    if (predicate(this)) return this;
    for (const child of this.children) {
      const found = child.find(predicate);
      if (found) return found;
    }
    return null;
  }
  findAll(predicate, out = []) {
    if (predicate(this)) out.push(this);
    for (const child of this.children) child.findAll(predicate, out);
    return out;
  }
  get isConnected() {
    let node = this;
    while (node) {
      if (node === this.ownerDocument) return true;
      node = node.parentNode;
    }
    return false;
  }
  insertBefore(node, reference) {
    const at = reference ? this.children.indexOf(reference) : -1;
    if (at < 0) this.children.push(node);
    else this.children.splice(at, 0, node);
    node.parentNode = this;
  }
}
class FakeDocument {
  constructor() {
    this.readyState = "loading";
    this.listeners = {};
    this.body = new FakeElement("body", this);
    this.body.parentNode = this;
    const parent = new FakeElement("main", this);
    parent.parentNode = this.body;
    this.body.children.push(parent);
    const anchor = new FakeElement("div", this);
    anchor.id = "socialBattlesBlock";
    anchor.parentNode = parent;
    parent.children.push(anchor);
  }
  createElement(tag) { return new FakeElement(tag, this); }
  getElementById(id) { return this.body.find((node) => node.id === id); }
  addEventListener(name, callback) { (this.listeners[name] ||= []).push(callback); }
  fire(name) { for (const callback of this.listeners[name] || []) callback(); }
}

function response(status, body) {
  return { status, ok: status >= 200 && status < 300, json: async () => body };
}
function createHarness({ model, battleIds, token }) {
  const doc = new FakeDocument();
  const callLog = [];
  let activeToken = token;
  let hold = null;
  let timerId = 0;
  const root = {
    document: doc,
    localStorage: { getItem: (key) => key === "asynchronia.spectator.v1" ? '{"enabled":true}' : null },
    Game: {
      SocialConfig: { read: () => ({ enabled: true, apiOrigin: "mock://r399" }) },
      SocialSession: {
        SESSION_EVENT: "r399-session-change",
        getSession: async () => ({ sessionId: activeToken }),
        signRequest: async ({ sessionId }) => ({ Authorization: "Bearer " + sessionId }),
      },
    },
    addEventListener(name, callback) { (this.listeners[name] ||= []).push(callback); },
    listeners: {},
    dispatchEvent(event) {
      for (const callback of this.listeners[event.type] || []) callback(event);
    },
  };
  const timers = new Map();
  const fakeSetTimeout = (callback) => {
    const id = ++timerId;
    timers.set(id, callback);
    return id;
  };
  const fakeClearTimeout = (id) => timers.delete(id);

  async function fetchImpl(url, options = {}) {
    const parsed = new URL(url);
    const path = parsed.pathname + parsed.search;
    const auth = options.headers && options.headers.Authorization || "";
    const bearer = auth.startsWith("Bearer ") ? auth.slice(7) : null;
    const method = options.method || "GET";
    let body = {};
    if (options.body) body = JSON.parse(options.body);
    callLog.push({ method, path, bearer });

    // The accepted model has no public-list route. This test-only discovery shim
    // derives safe summary DTOs by calling the real model's per-battle route.
    if (method === "GET" && path === "/v1/battles?scope=public") {
      const battles = [];
      for (const battleId of battleIds) {
        const projected = model.route({ method: "GET", path: "/v1/battles/" + encodeURIComponent(battleId), token: bearer });
        if (projected.status !== 200) return response(projected.status, projected.body);
        if (!validSpectatorDto(projected.body)) return response(502, { error: "SPECTATOR_DTO_MISMATCH" });
        battles.push({
          battleId: projected.body.battleId,
          phase: projected.body.phase,
          participantNames: projected.body.participantNames,
        });
      }
      return response(200, { battles });
    }

    const result = model.route({ method, path, token: bearer, body });
    if (hold && method === "GET" && /^\/v1\/battles\/[^/]+$/.test(path) && bearer === hold.token && !hold.used) {
      hold.used = true;
      hold.started();
      await hold.promise;
    }
    // SocialApi has no DTO validator. The scoped seam gate rejects participant,
    // malformed, or otherwise non-K2 responses before the actual UI sees them.
    if (method === "GET" && /^\/v1\/battles\/[^/]+$/.test(path) &&
        result.status === 200 && !validSpectatorDto(result.body)) {
      return response(502, { error: "SPECTATOR_DTO_MISMATCH" });
    }
    return response(result.status, result.body);
  }
  root.fetch = fetchImpl;
  const sandbox = { window: root, AbortController, setTimeout: fakeSetTimeout, clearTimeout: fakeClearTimeout, URL };
  vm.runInNewContext(apiSource, sandbox, { filename: "social-api.js" });
  vm.runInNewContext(uiSource, sandbox, { filename: "social-spectator-ui.js" });

  function findBattleItem(battleId) {
    return doc.body.find((node) => node.attributes["data-battle-id"] === battleId &&
      String(node.className).includes("sp-item"));
  }
  function setToken(next) { activeToken = next; }
  function delayNextDetail(token) {
    let resolve;
    let startedResolve;
    const promise = new Promise((r) => { resolve = r; });
    const started = new Promise((r) => { startedResolve = r; });
    hold = { token, promise, resolve, started: startedResolve, startedPromise: started, used: false };
    return hold;
  }
  return {
    doc, root, callLog, timers,
    start: async () => { doc.fire("DOMContentLoaded"); await flush(); },
    findBattleItem,
    setToken,
    delayNextDetail,
    api: (sessionId = activeToken) => root.Game.SocialApi.create({
      apiOrigin: "mock://r399", sessionId,
    }),
    close: () => { const active = root.Game.SocialSpectator.getActive(); if (active) active.dispose(); },
  };
}
async function flush() {
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setImmediate(resolve));
}
async function waitFor(predicate, message) {
  for (let i = 0; i < 80; i++) {
    if (predicate()) return;
    await flush();
  }
  assert.fail(message || "timed out waiting for condition");
}
function rootText(app) {
  return app.doc.getElementById("socialSpectatorRoot").textContent;
}
async function expand(app, battleId) {
  await waitFor(() => !!app.findBattleItem(battleId), "public summary did not render");
  app.findBattleItem(battleId).dispatch("click");
  await waitFor(() => app.doc.body.find((node) =>
    node.attributes["data-for-battle-id"] === battleId && node.children.length > 0),
  "K2 battle projection did not render");
}

test("open voting: actual UI consumes accepted K2 projection without aggregate fields", async () => {
  const model = makeModel();
  const battleId = "r399-open";
  seedBattle(model, battleId);
  seed(model, "capability", { token: "passive", actorId: "observer", battleId, eligible: false });
  const directList = model.route({ method: "GET", path: "/v1/battles?scope=public", token: "passive" });
  assert.equal(directList.status, 404, "accepted model lacks the client's public-list route");
  const app = createHarness({ model, battleIds: [battleId], token: "passive" });
  await app.start();
  await expand(app, battleId);
  const text = rootText(app);
  assert.match(text, /Толпа решает/);
  const dto = await app.api().getBattle(battleId);
  assert.equal(dto.vote.status, "open");
  assert.equal(dto.vote.eligible, false);
  for (const field of ["countA", "countB", "humanVotes", "npcVotes", "finalChoice", "socialOutcome", "finalScore"]) {
    assert.equal(Object.hasOwn(dto, field), false, "premature field " + field);
    assert.equal(text.includes(field), false, "premature disclosure " + field);
  }
  assert.equal(app.callLog.some((call) => call.path.endsWith("/votes")), false,
    "K2 spectator client does not call the unresolved legacy votes route");
  app.close();
});

test("closed-awaiting-05C: legacy route differs while K2 UI remains aggregate-free", async () => {
  const model = makeModel();
  const battleId = "r399-closed";
  seedBattle(model, battleId);
  seed(model, "capability", { token: "passive", actorId: "observer", battleId, eligible: false });
  seed(model, "close_vote", { battleId, withFinal: false, npcBallots: ["A", "B"], finalChoice: "A" });
  const legacy = model.route({ method: "GET", path: "/v1/battles/" + battleId + "/votes", token: "passive" });
  assert.equal(legacy.status, 200);
  assert.equal(legacy.body.countA, 1);
  assert.equal(legacy.body.countB, 1);
  assert.equal(legacy.body.finalChoice, "A");
  const app = createHarness({ model, battleIds: [battleId], token: "passive" });
  await app.start();
  await expand(app, battleId);
  const dto = await app.api().getBattle(battleId);
  const text = rootText(app);
  assert.equal(dto.vote.status, "closed");
  for (const field of ["countA", "countB", "humanVotes", "npcVotes", "finalChoice", "socialOutcome", "finalScore"]) {
    assert.equal(Object.hasOwn(dto, field), false, "K2 withheld " + field);
    assert.equal(text.includes(field), false, "K2 UI withheld " + field);
  }
  assert.match(text, /Голосование закрыто\. Итог подводится\./);
  assert.equal(app.callLog.some((call) => call.path.endsWith("/votes")), false);
  app.close();
});

test("finalized battle: actual UI renders public outcome only after finalization", async () => {
  const model = makeModel();
  const battleId = "r399-final";
  seedBattle(model, battleId);
  seed(model, "capability", { token: "passive", actorId: "observer", battleId, eligible: false });
  seed(model, "close_vote", {
    battleId, withFinal: true, npcBallots: ["A", "A", "B"], finalChoice: "A",
    socialOutcome: "A_SUPPORT", recognizedOutcome: "A_WIN", finalScore: { A: 4, B: 3, total: 7 },
  });
  const app = createHarness({ model, battleIds: [battleId], token: "passive" });
  await app.start();
  await expand(app, battleId);
  const dto = await app.api().getBattle(battleId);
  assert.equal(dto.phase, "final");
  assert.equal(dto.socialOutcome, "A_SUPPORT");
  assert.equal(rootText(app).includes("Толпа поддержала Alpha"), true);
  assert.equal(rootText(app).includes("Итог признан"), true);
  app.close();
});

test("revoked capability: model 401 stays fail-closed in API and UI", async () => {
  const model = makeModel();
  const battleId = "r399-revoked";
  seedBattle(model, battleId);
  seed(model, "capability", { token: "revoked", actorId: "observer", battleId, eligible: true });
  seed(model, "revoke", { token: "revoked" });
  const app = createHarness({ model, battleIds: [battleId], token: "revoked" });
  await app.start();
  await flush();
  assert.equal(app.findBattleItem(battleId), null);
  await assert.rejects(app.api().getBattle(battleId), (error) => error.status === 401);
  assert.equal(rootText(app).includes("Alpha"), false);
  app.close();
});

test("eligible own ballot is scoped to its actor; passive spectator sees no ballot", async () => {
  const model = makeModel();
  const battleId = "r399-ballot";
  seedBattle(model, battleId);
  seed(model, "capability", { token: "passive", actorId: "observer", battleId, eligible: false });
  seed(model, "capability", { token: "eligible", actorId: "voter", battleId, eligible: true });
  const cast = model.route({
    method: "POST", path: "/v1/battles/" + battleId + "/votes", token: "eligible", body: { choice: "A" },
  });
  assert.equal(cast.status, 200);
  const app = createHarness({ model, battleIds: [battleId], token: "passive" });
  const passive = await app.api("passive").getBattle(battleId);
  const voter = await app.api("eligible").getBattle(battleId);
  assert.equal(passive.vote.myBallot, undefined);
  assert.equal(voter.vote.myBallot, "A");
  assert.equal(voter.vote.eligible, true);
  assert.equal(passive.vote.eligible, false);
  app.close();
});

test("participant DTO mismatch is rejected before the spectator UI can render it", async () => {
  const model = makeModel();
  const battleId = "r399-participant";
  seedBattle(model, battleId);
  seed(model, "session", { token: "participant-session", actorId: "actor-a" });
  const actual = model.route({ method: "GET", path: "/v1/battles/" + battleId, token: "participant-session" });
  assert.equal(actual.status, 200);
  assert.equal(actual.body.schemaVersion, 1);
  assert.equal(actual.body.participantNames.self, "Alpha");
  assert.equal(actual.body.participantNames.A, undefined);
  assert.equal(validSpectatorDto(actual.body), false);
  const app = createHarness({ model, battleIds: [battleId], token: "participant-session" });
  await app.start();
  await flush();
  const client = app.api();
  await assert.rejects(client.getBattle(battleId), (error) => error.status === 502 && error.code === "SPECTATOR_DTO_MISMATCH");
  assert.equal(rootText(app), "");
  client.dispose();
  app.close();
});

test("session change clears old UI synchronously and stale detail cannot replace new ballot", async () => {
  const model = makeModel();
  const battleId = "r399-session-switch";
  seedBattle(model, battleId);
  seed(model, "capability", { token: "passive", actorId: "observer", battleId, eligible: false });
  seed(model, "capability", { token: "eligible", actorId: "voter", battleId, eligible: true });
  const cast = model.route({
    method: "POST", path: "/v1/battles/" + battleId + "/votes", token: "eligible", body: { choice: "A" },
  });
  assert.equal(cast.status, 200);
  const app = createHarness({ model, battleIds: [battleId], token: "passive" });
  await app.start();
  await waitFor(() => !!app.findBattleItem(battleId));
  const delayed = app.delayNextDetail("passive");
  app.findBattleItem(battleId).dispatch("click");
  await delayed.startedPromise;
  app.setToken("eligible");
  app.root.dispatchEvent({ type: "r399-session-change" });
  assert.equal(app.doc.getElementById("socialSpectatorRoot").children.length, 0,
    "session change clears the old projection before asynchronous session lookup");
  await waitFor(() => !!app.findBattleItem(battleId), "new session list did not render");
  app.findBattleItem(battleId).dispatch("click");
  await waitFor(() => rootText(app).includes("Твой голос учтён"),
    "new viewer's own ballot did not render");
  delayed.resolve();
  await flush();
  assert.equal(rootText(app).includes("Твой голос учтён"), true,
    "late passive response cannot overwrite the new session projection");
  app.close();
});

