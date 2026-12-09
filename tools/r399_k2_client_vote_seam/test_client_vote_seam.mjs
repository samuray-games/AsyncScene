// R400 scoped integration candidate: actual client + accepted vote model,
// joined only through an in-process fetch adapter. No socket, browser, or production code.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";
import { validateSpectatorProjection, validatePublicBattleList } from "./spectator_dto_validator.mjs";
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
    dialogue: {
      A: { attack: { text: "Alpha attack", color: "y" }, defense: { text: "Alpha defense", color: "o" } },
      B: { attack: { text: "Beta attack", color: "r" }, defense: { text: "Beta defense", color: "y" } },
    },
    socialVoteTrigger: "DRAW",
    voteLifecycle: "open",
    legacyVoteStatus: "open",
    npcBallots: [],
    finalChoice: null,
    ...extra,
  });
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
        const projectionCheck = validateSpectatorProjection(projected.body, { expectedBattleId: battleId });
        if (!projectionCheck.ok) return response(502, { error: "SPECTATOR_DTO_MISMATCH", issues: projectionCheck.issues });
        battles.push({
          battleId: projected.body.battleId,
          phase: projected.body.phase,
          participantNames: projected.body.participantNames,
          voteStatus: projected.body.vote.status,
        });
      }
      const listDto = { battles };
      const listCheck = validatePublicBattleList(listDto, { expectedBattleIds: battleIds });
      if (!listCheck.ok) return response(502, { error: "LIST_DTO_MISMATCH", issues: listCheck.issues });
      return response(200, listDto);
    }

    const result = model.route({ method, path, token: bearer, body });
    if (hold && method === "GET" && /^\/v1\/battles\/[^/]+$/.test(path) && bearer === hold.token && !hold.used) {
      hold.used = true;
      hold.started();
      await hold.promise;
    }
    // SocialApi has no DTO validator. The scoped seam gate rejects participant,
    // malformed, or otherwise non-K2 responses before the actual UI sees them.
    if (method === "GET" && /^\/v1\/battles\/[^/]+$/.test(path) && result.status === 200) {
      const battleId = decodeURIComponent(path.slice("/v1/battles/".length));
      const projectionCheck = validateSpectatorProjection(result.body, { expectedBattleId: battleId });
      if (!projectionCheck.ok) return response(502, { error: "SPECTATOR_DTO_MISMATCH", issues: projectionCheck.issues });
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

test("strict validator rejects the accepted model own-ballot eligibility mismatch", async () => {
  const model = makeModel();
  const battleId = "r399-ballot";
  seedBattle(model, battleId);
  seed(model, "capability", { token: "passive", actorId: "observer", battleId, eligible: false });
  seed(model, "capability", { token: "eligible", actorId: "voter", battleId, eligible: true });
  const cast = model.route({
    method: "POST", path: "/v1/battles/" + battleId + "/votes", token: "eligible", body: { choice: "A" },
  });
  assert.equal(cast.status, 200);
  const actual = model.route({ method: "GET", path: "/v1/battles/" + battleId, token: "eligible" });
  assert.equal(actual.status, 200);
  assert.equal(actual.body.vote.myBallot, "A");
  assert.equal(actual.body.vote.eligible, true);
  const checked = validateSpectatorProjection(actual.body, { expectedBattleId: battleId });
  assert.equal(checked.ok, false);
  assert.ok(checked.issues.some((entry) => entry.code === "ELIGIBLE_WITH_OWN_BALLOT"));
  const app = createHarness({ model, battleIds: [battleId], token: "eligible" });
  await assert.rejects(app.api().getBattle(battleId),
    (error) => error.status === 502 && error.code === "SPECTATOR_DTO_MISMATCH");
  app.close();
});

test("participant projection is rejected as a spectator DTO", async () => {
  const model = makeModel();
  const battleId = "r399-participant";
  seedBattle(model, battleId);
  seed(model, "session", { token: "participant-session", actorId: "actor-a" });
  const actual = model.route({ method: "GET", path: "/v1/battles/" + battleId, token: "participant-session" });
  assert.equal(actual.status, 200);
  assert.equal(actual.body.schemaVersion, 1);
  assert.equal(actual.body.participantNames.self, "Alpha");
  assert.equal(actual.body.participantNames.A, undefined);
  const checked = validateSpectatorProjection(actual.body, { expectedBattleId: battleId });
  assert.equal(checked.ok, false);
  assert.ok(checked.issues.some((entry) => entry.code === "WRONG_SCHEMA_VERSION"));
  const app = createHarness({ model, battleIds: [battleId], token: "participant-session" });
  await app.start();
  await flush();
  const client = app.api();
  await assert.rejects(client.getBattle(battleId),
    (error) => error.status === 502 && error.code === "SPECTATOR_DTO_MISMATCH");
  assert.equal(rootText(app), "");
  client.dispose();
  app.close();
});

test("session change clears old UI synchronously and stale detail cannot restore it", async () => {
  const model = makeModel();
  const battleId = "r399-session-switch";
  seedBattle(model, battleId);
  seed(model, "capability", { token: "passive", actorId: "observer", battleId, eligible: false });
  seed(model, "capability", { token: "revoked", actorId: "former-observer", battleId, eligible: false });
  seed(model, "revoke", { token: "revoked" });
  const app = createHarness({ model, battleIds: [battleId], token: "passive" });
  await app.start();
  await waitFor(() => !!app.findBattleItem(battleId));
  const delayed = app.delayNextDetail("passive");
  app.findBattleItem(battleId).dispatch("click");
  await delayed.startedPromise;
  app.setToken("revoked");
  app.root.dispatchEvent({ type: "r399-session-change" });
  assert.equal(app.doc.getElementById("socialSpectatorRoot").children.length, 0,
    "session change clears the old projection before asynchronous session lookup");
  await flush();
  assert.equal(app.findBattleItem(battleId), null, "revoked new session renders no summary");
  delayed.resolve();
  await flush();
  assert.equal(app.doc.getElementById("socialSpectatorRoot").children.length, 0,
    "late response from the prior session cannot restore old projection");
  app.close();
});
test("session change clears stale detail; strict gate blocks own-ballot model mismatch", async () => {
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
  await waitFor(() => app.callLog.some((call) =>
    call.path === "/v1/battles?scope=public" && call.bearer === "eligible"),
  "new session did not request its own list");
  await flush();
  assert.equal(app.findBattleItem(battleId), null,
    "actual eligible response is blocked because the model returns eligible=true with myBallot");
  await assert.rejects(app.api("eligible").getBattle(battleId),
    (error) => error.status === 502 && error.code === "SPECTATOR_DTO_MISMATCH");
  delayed.resolve();
  await flush();
  assert.equal(rootText(app).includes("Твой голос учтён"), false,
    "late prior-session response cannot bypass the strict gate or restore an old ballot view");
  assert.equal(rootText(app).includes("Alpha"), false,
    "cleared prior-session projection remains absent");
  app.close();
});


function projectionFixture(options = {}) {
  const phase = options.phase || "revealed";
  const voteStatus = options.voteStatus || "none";
  const eligible = options.eligible ?? false;
  const dto = {
    schemaVersion: 2,
    battleId: options.battleId || "fixture-battle",
    projectionVersion: 1,
    rulesVersion: "tactical_v1",
    phase,
    participantNames: { A: "Alpha", B: "Beta" },
    vote: { status: voteStatus, eligible },
  };
  if (phase === "revealed" || phase === "final") {
    dto.dialogue = {
      A: { attack: { text: "a", color: "y" }, defense: { text: "b", color: "o" } },
      B: { attack: { text: "c", color: "r" }, defense: { text: "d", color: "k" } },
    };
    dto.mechanicalOutcome = options.mechanicalOutcome ?? "DRAW";
  }
  if (options.deadlineAt !== undefined) dto.vote.deadlineAt = options.deadlineAt;
  if (options.myBallot !== undefined) dto.vote.myBallot = options.myBallot;
  if (phase === "final" && voteStatus === "closed") {
    dto.socialOutcome = "A_SUPPORT";
    dto.recognizedOutcome = "A_WIN";
    dto.finalScore = { A: 4, B: 3, total: 7 };
  }
  if (phase === "final" && voteStatus === "none") {
    dto.socialOutcome = "NONE";
    dto.recognizedOutcome = dto.mechanicalOutcome;
  }
  return dto;
}
function issueCodes(result) {
  return new Set(result.issues.map((entry) => entry.code));
}
function actualModelProjection({ battleId, phase, trigger, lifecycle, eligible = false, close, noVoteFinal = false, mechanicalOutcome }) {
  const model = makeModel();
  seedBattle(model, battleId, {
    phase,
    socialVoteTrigger: trigger,
    voteLifecycle: lifecycle,
    ...(mechanicalOutcome === undefined ? {} : { mechanicalOutcome }),
  });
  seed(model, "capability", { token: "viewer", actorId: "viewer-actor", battleId, eligible });
  if (close) {
    seed(model, "close_vote", {
      battleId, withFinal: close === "final",
      npcBallots: close === "final" ? ["A", "A", "B"] : ["A", "B"],
      finalChoice: "A", socialOutcome: "A_SUPPORT",
      recognizedOutcome: "A_WIN", finalScore: { A: 4, B: 3, total: 7 },
    });
  }
  if (noVoteFinal) seed(model, "no_vote_final", { battleId, mechanicalOutcome: mechanicalOutcome ?? "A_WIN" });
  return model.route({ method: "GET", path: "/v1/battles/" + battleId, token: "viewer" });
}

test("actual model output validates across eight semantic states and preserves the revealed-none ambiguity", () => {
  const rows = [
    ["waiting", { phase: "waiting", trigger: "DRAW", lifecycle: "none" }, "waiting"],
    ["revealed-no-trigger", { phase: "revealed", trigger: "NONE", lifecycle: "none", mechanicalOutcome: "A_WIN" }, "revealed-none-wire-equivalent"],
    ["revealed-trigger-without-sidecar", { phase: "revealed", trigger: "AUTHORED_TEXT", lifecycle: "none", mechanicalOutcome: "A_WIN" }, "revealed-none-wire-equivalent"],
    ["vote-open", { phase: "revealed", trigger: "DRAW", lifecycle: "open", eligible: true }, "vote-open"],
    ["closed-awaiting-finalization", { phase: "revealed", trigger: "DRAW", lifecycle: "open", close: "closed" }, "closed-awaiting-finalization"],
    ["vote-final", { phase: "revealed", trigger: "DRAW", lifecycle: "open", close: "final" }, "vote-final"],
    ["no-vote-final", { phase: "revealed", trigger: "NONE", lifecycle: "none", noVoteFinal: true, mechanicalOutcome: "A_WIN" }, "no-vote-final"],
    ["expired", { phase: "expired", trigger: "DRAW", lifecycle: "none" }, "expired"],
  ];
  const outputs = [];
  for (const [id, config, expectedState] of rows) {
    const battleId = expectedState === "revealed-none-wire-equivalent" ? "revealed-none-wire-equivalent" : id;
    const result = actualModelProjection({ battleId, ...config });
    assert.equal(result.status, 200, id);
    const checked = validateSpectatorProjection(result.body, { expectedBattleId: battleId });
    assert.equal(checked.ok, true, id + ": " + JSON.stringify(checked.issues));
    assert.equal(checked.state, expectedState, id);
    outputs.push(result.body);
  }
  assert.deepEqual(outputs[1], outputs[2],
    "the two revealed/none states remain wire-equivalent; no hidden trigger is inferred");
});

test("strict top-level allowlist rejects premature tallies, private IDs and hidden tactics", () => {
  const forbidden = [
    "countA", "countB", "humanVotes", "npcVotes", "finalChoice",
    "voteId", "actorId", "personId", "capability", "socialVoteTrigger",
    "selections", "committedTexts", "resolution",
  ];
  for (const field of forbidden) {
    const dto = projectionFixture();
    dto[field] = "not-allowed";
    assert.equal(validateSpectatorProjection(dto).ok, false, field);
    assert.ok(issueCodes(validateSpectatorProjection(dto)).has("ADDITIONAL_PROPERTY"), field);
  }
  const hiddenTactic = projectionFixture();
  hiddenTactic.dialogue.A.attack.tacticType = "attack";
  assert.ok(issueCodes(validateSpectatorProjection(hiddenTactic)).has("ADDITIONAL_PROPERTY"));
});

test("strict nested allowlist rejects malformed dialogue, names and terminal score", () => {
  const badDialogue = projectionFixture();
  badDialogue.dialogue.A.attack = { text: 12, color: "blue" };
  const dialogueResult = validateSpectatorProjection(badDialogue);
  assert.ok(issueCodes(dialogueResult).has("EXPECTED_STRING"));
  assert.ok(issueCodes(dialogueResult).has("INVALID_ENUM"));
  const badNames = projectionFixture();
  badNames.participantNames.actorId = "hidden";
  assert.ok(issueCodes(validateSpectatorProjection(badNames)).has("ADDITIONAL_PROPERTY"));
  const badScore = projectionFixture({ phase: "final", voteStatus: "closed" });
  badScore.finalScore.extra = 1;
  assert.ok(issueCodes(validateSpectatorProjection(badScore)).has("ADDITIONAL_PROPERTY"));
});

test("participant projection and wrong battle identity fail closed", () => {
  const participant = {
    schemaVersion: 1, battleId: "fixture-battle", version: 1,
    rulesVersion: "tactical_v1", phase: "revealed",
    participantNames: { self: "Alpha", opponent: "Beta" }, selfSide: "A",
    selfCommitted: false, opponentCommitted: false, revealed: true,
    vote: { status: "open", eligible: false },
  };
  assert.ok(issueCodes(validateSpectatorProjection(participant)).has("WRONG_SCHEMA_VERSION"));
  const wrongId = validateSpectatorProjection(projectionFixture(), { expectedBattleId: "another-battle" });
  assert.ok(issueCodes(wrongId).has("BATTLE_ID_MISMATCH"));
});

test("eligibility combinations reject open ballot overlap and eligibility outside open", () => {
  const eligibleWithoutOpen = projectionFixture();
  eligibleWithoutOpen.vote.eligible = true;
  assert.ok(issueCodes(validateSpectatorProjection(eligibleWithoutOpen)).has("INELIGIBLE_STATE_MARKED_ELIGIBLE"));
  const openOverlap = projectionFixture({ voteStatus: "open", eligible: true, myBallot: "A" });
  const overlap = validateSpectatorProjection(openOverlap);
  assert.ok(issueCodes(overlap).has("ELIGIBLE_WITH_OWN_BALLOT"));
  const closedEligible = projectionFixture({ voteStatus: "closed", eligible: true });
  assert.ok(issueCodes(validateSpectatorProjection(closedEligible)).has("INVALID_STATE_COMBINATION"));
});

test("own-ballot value is shape-checked without claiming viewer ownership", () => {
  const validShape = projectionFixture({ voteStatus: "open", eligible: false, myBallot: "A", deadlineAt: 2000 });
  const accepted = validateSpectatorProjection(validShape, { expectedBattleId: "fixture-battle" });
  assert.equal(accepted.ok, true);
  assert.equal(accepted.state, "vote-open");
  const invalidShape = projectionFixture({ voteStatus: "open", eligible: false, myBallot: "actor-17", deadlineAt: 2000 });
  assert.ok(issueCodes(validateSpectatorProjection(invalidShape)).has("INVALID_ENUM"));
});


test("vote-final score must equal the safe A-plus-B aggregate", () => {
  const inconsistent = projectionFixture({ phase: "final", voteStatus: "closed" });
  inconsistent.finalScore = { A: 4, B: 3, total: 6 };
  assert.ok(issueCodes(validateSpectatorProjection(inconsistent)).has("FINAL_SCORE_TOTAL_MISMATCH"));

  const unsafeSum = projectionFixture({ phase: "final", voteStatus: "closed" });
  unsafeSum.finalScore = { A: Number.MAX_SAFE_INTEGER, B: 1, total: Number.MAX_SAFE_INTEGER };
  assert.ok(issueCodes(validateSpectatorProjection(unsafeSum)).has("UNSAFE_FINAL_SCORE_SUM"));
});

test("vote-final support agrees with a strict score majority without fixing a quorum size", () => {
  const contradicted = projectionFixture({ phase: "final", voteStatus: "closed" });
  contradicted.finalScore = { A: 3, B: 4, total: 7 };
  assert.ok(issueCodes(validateSpectatorProjection(contradicted)).has("SOCIAL_OUTCOME_SCORE_MISMATCH"));

  const tied = projectionFixture({ phase: "final", voteStatus: "closed" });
  tied.finalScore = { A: 3, B: 3, total: 6 };
  assert.ok(issueCodes(validateSpectatorProjection(tied)).has("FINAL_SCORE_NO_MAJORITY"));
});

test("DRAW vote-final recognition maps to the majority side", () => {
  const validA = projectionFixture({ phase: "final", voteStatus: "closed" });
  assert.equal(validateSpectatorProjection(validA).ok, true);

  const validB = projectionFixture({ phase: "final", voteStatus: "closed" });
  validB.socialOutcome = "B_SUPPORT";
  validB.recognizedOutcome = "B_WIN";
  validB.finalScore = { A: 3, B: 4, total: 7 };
  assert.equal(validateSpectatorProjection(validB).ok, true);

  const mismatch = projectionFixture({ phase: "final", voteStatus: "closed" });
  mismatch.recognizedOutcome = "B_WIN";
  assert.ok(issueCodes(validateSpectatorProjection(mismatch)).has("DRAW_RECOGNIZED_OUTCOME_MISMATCH"));
});

test("non-DRAW final keeps mechanical and social outcomes separate", () => {
  for (const recognizedOutcome of ["A_WIN", "B_WIN"]) {
    const dto = projectionFixture({
      phase: "final", voteStatus: "closed", mechanicalOutcome: "A_WIN",
    });
    dto.socialOutcome = "B_SUPPORT";
    dto.recognizedOutcome = recognizedOutcome;
    dto.finalScore = { A: 3, B: 4, total: 7 };
    const checked = validateSpectatorProjection(dto);
    assert.equal(checked.ok, true, recognizedOutcome + " remains permitted by the unspecified non-DRAW lead gate");
  }
});

test("no-vote final cannot claim DRAW because DRAW triggers voting", () => {
  const battleId = "r404-no-trigger-draw-final";
  const result = actualModelProjection({
    battleId, phase: "revealed", trigger: "NONE", lifecycle: "none",
    noVoteFinal: true, mechanicalOutcome: "DRAW",
  });
  assert.equal(result.status, 200, "model fixture returns the contradictory seeded projection");
  const checked = validateSpectatorProjection(result.body, { expectedBattleId: battleId });
  assert.equal(checked.ok, false);
  assert.ok(issueCodes(checked).has("DRAW_REQUIRES_VOTE_TRIGGER"));
});

test("terminal fields follow the vote-final and no-vote-final rows only", () => {
  const closedEarly = projectionFixture({ voteStatus: "closed" });
  closedEarly.socialOutcome = "A_SUPPORT";
  assert.ok(issueCodes(validateSpectatorProjection(closedEarly)).has("FIELD_NOT_ALLOWED_IN_STATE"));
  const prematureFinal = projectionFixture({ phase: "final", voteStatus: "closed" });
  delete prematureFinal.finalScore;
  assert.ok(issueCodes(validateSpectatorProjection(prematureFinal)).has("MISSING_PROPERTY"));
  const noVoteScore = projectionFixture({ phase: "final", voteStatus: "none" });
  noVoteScore.finalScore = { A: 1, B: 0, total: 1 };
  assert.ok(issueCodes(validateSpectatorProjection(noVoteScore)).has("FIELD_NOT_ALLOWED_IN_STATE"));
  const wrongNoVoteResult = projectionFixture({ phase: "final", voteStatus: "none" });
  wrongNoVoteResult.recognizedOutcome = "A_WIN";
  assert.ok(issueCodes(validateSpectatorProjection(wrongNoVoteResult)).has("NO_VOTE_OUTCOME_MISMATCH"));
  const expiredNarrative = projectionFixture({ phase: "expired", voteStatus: "none" });
  expiredNarrative.narrative = "not terminal";
  assert.ok(issueCodes(validateSpectatorProjection(expiredNarrative)).has("FIELD_NOT_ALLOWED_IN_STATE"));
});

test("public-list DTO validates nested summary allowlists, identity and phase/status pairs", () => {
  const list = {
    battles: [
      { battleId: "one", phase: "waiting", participantNames: { A: "Alpha", B: "Beta" }, voteStatus: "none" },
      { battleId: "two", phase: "revealed", participantNames: { A: "Gamma", B: "Delta" }, voteStatus: "open" },
      { battleId: "three", phase: "final", participantNames: { A: "Epsilon", B: "Zeta" }, voteStatus: "closed" },
      { battleId: "four", phase: "expired", participantNames: { A: "Eta", B: "Theta" }, voteStatus: "none" },
    ],
    nextCursor: "opaque-cursor",
  };
  assert.equal(validatePublicBattleList(list, { expectedBattleIds: ["one", "two", "three", "four"] }).ok, true);
  const extraRoot = { ...list, total: 4 };
  assert.ok(issueCodes(validatePublicBattleList(extraRoot)).has("ADDITIONAL_PROPERTY"));
  const extraNested = JSON.parse(JSON.stringify(list));
  extraNested.battles[0].participantNames.actorId = "hidden";
  assert.ok(issueCodes(validatePublicBattleList(extraNested)).has("ADDITIONAL_PROPERTY"));
  assert.ok(issueCodes(validatePublicBattleList(list, { expectedBattleIds: ["different"] })).has("BATTLE_ID_NOT_EXPECTED"));
  const badPair = JSON.parse(JSON.stringify(list));
  badPair.battles[0].voteStatus = "open";
  assert.ok(issueCodes(validatePublicBattleList(badPair)).has("INVALID_LIST_STATE_COMBINATION"));
  const duplicate = { battles: [list.battles[0], list.battles[0]] };
  assert.ok(issueCodes(validatePublicBattleList(duplicate)).has("DUPLICATE_BATTLE_ID"));
});

test("model output missing required revealed dialogue is rejected without repair", () => {
  const model = makeModel();
  const battleId = "r400-no-dialogue";
  seedBattle(model, battleId, { dialogue: null });
  seed(model, "capability", { token: "viewer", actorId: "viewer", battleId, eligible: false });
  const result = model.route({ method: "GET", path: "/v1/battles/" + battleId, token: "viewer" });
  assert.equal(result.status, 200);
  assert.equal(Object.hasOwn(result.body, "dialogue"), false);
  const checked = validateSpectatorProjection(result.body, { expectedBattleId: battleId });
  assert.equal(checked.ok, false);
  assert.ok(issueCodes(checked).has("MISSING_PROPERTY"));
});



test("final score consistency uses descriptor-normalized data without invoking accessors or proxy get traps", () => {
  let getTrapCalls = 0;
  const proxied = projectionFixture({ phase: "final", voteStatus: "closed" });
  proxied.finalScore = new Proxy({ A: 4, B: 3, total: 7 }, {
    get(target, key, receiver) {
      getTrapCalls++;
      return Reflect.get(target, key, receiver);
    },
  });
  assert.equal(validateSpectatorProjection(proxied).ok, true,
    "valid proxy-backed score remains accepted");
  assert.equal(getTrapCalls, 0, "proxy get trap must not run");

  let getterCalls = 0;
  const accessorScore = {};
  for (const key of ["A", "B", "total"]) {
    Object.defineProperty(accessorScore, key, {
      enumerable: true,
      get() {
        getterCalls++;
        throw new Error("score getter invoked");
      },
    });
  }
  const hostile = projectionFixture({ phase: "final", voteStatus: "closed" });
  hostile.finalScore = accessorScore;
  assert.equal(validateSpectatorProjection(hostile).ok, false,
    "accessor-backed score fails closed");
  assert.equal(getterCalls, 0, "score getters must not run");
});
