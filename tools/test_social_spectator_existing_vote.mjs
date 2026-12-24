import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";

const source = fs.readFileSync(new URL("../AsyncScene/Web/social/social-spectator-ui.js", import.meta.url), "utf8");

const configSource = fs.readFileSync(new URL("../AsyncScene/Web/social/social-config.js", import.meta.url), "utf8");
const GAME_API = "https://polemia-gameplay-prod.raykhalit.workers.dev";

class FakeElement {
  constructor(tag, document) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = document;
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.parentNode = null;
    this.className = "";
    this._text = "";
    this.disabled = false;
  }
  set textContent(value) { this._text = String(value ?? ""); this.children = []; }
  get textContent() { return this._text + this.children.map(child => child.textContent).join(""); }
  setAttribute(key, value) { this.attributes[key] = String(value); }
  append(...nodes) {
    for (const node of nodes) {
      if (node.parentNode) node.parentNode.children = node.parentNode.children.filter(child => child !== node);
      node.parentNode = this;
      this.children.push(node);
    }
  }
  replaceChildren(...nodes) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this.append(...nodes);
  }
  addEventListener(type, callback) { (this.listeners[type] ||= []).push(callback); }
  dispatch(type) { for (const callback of this.listeners[type] || []) callback({ target: this }); }
  click() { this.dispatch("click"); }
  get isConnected() {
    let node = this;
    while (node) {
      if (node === this.ownerDocument.root) return true;
      node = node.parentNode;
    }
    return false;
  }
  get nextSibling() {
    if (!this.parentNode) return null;
    const index = this.parentNode.children.indexOf(this);
    return this.parentNode.children[index + 1] || null;
  }
  insertBefore(node, reference) {
    if (node.parentNode) node.parentNode.children = node.parentNode.children.filter(child => child !== node);
    node.parentNode = this;
    const index = reference ? this.children.indexOf(reference) : -1;
    if (index < 0) this.children.push(node);
    else this.children.splice(index, 0, node);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  querySelectorAll(selector) {
    const matches = [];
    const testMatch = node => selector[0] === "."
      ? node.className.split(/\\s+/).includes(selector.slice(1))
      : selector[0] === "#"
        ? node.attributes.id === selector.slice(1)
        : node.tagName.toLowerCase() === selector.toLowerCase();
    const visit = node => {
      for (const child of node.children) {
        if (testMatch(child)) matches.push(child);
        visit(child);
      }
    };
    visit(this);
    return matches;
  }
}

function makeHarness({ enabled = true, projection, votePromise, inChat = false, summaryId = 'battle-1', serverEligible = false, published = false, invited = true, signedIn = true, chatResult = null } = {}) {
  const document = {
    readyState: "loading",
    addEventListener() {},
    createElement(tag) { return new FakeElement(tag, document); },
    getElementById(id) { return this.root.querySelector("#" + id); }
  };
  document.root = new FakeElement("body", document);
  const parent = new FakeElement("main", document);
  const anchor = new FakeElement("section", document);
  anchor.setAttribute("id", "socialBattlesBlock");
  document.root.append(parent);
  parent.append(anchor);
  if (inChat) { const chat = new FakeElement('div', document); chat.setAttribute('id', 'chatLog'); parent.append(chat); }

  let castCalls = 0;
  let disposed = false;
  const api = {
    async listPublicBattles() {
      return chatResult ? { battles: [], chatResult } : { battles: [{ battleId: summaryId, phase: "revealed", participantNames: { A: "Красный", B: "Синий" } }] };
    },
    async getBattle() { return projection; },
    async getVoteEligibility(id) { assert.equal(id, summaryId); return serverEligible; },
    castVote(battleId, choice) {
      castCalls++;
      assert.equal(battleId, summaryId);
      assert.ok(choice === "A" || choice === "B");
      return votePromise();
    },
    dispose() { disposed = true; }
  };
  const storage = new Map();
  if (enabled) storage.set("asynchronia.spectator.v1", JSON.stringify({ enabled: true }));
  const root = {
    document,
    location: published ? new URL("https://samuray-games.github.io/AsyncScene/") : undefined,
    localStorage: { getItem(key) { return storage.get(key) ?? null; }, setItem(key, value) { storage.set(key, value); } },
    Game: {
      SocialConfig: { read: () => ({ enabled: true, apiOrigin: "https://example.invalid" }) },
      SocialSession: { getSession: async () => signedIn ? { sessionId: "synthetic-session" } : null, SESSION_EVENT: "session" },
      SocialApi: { create: () => api }
    },
    addEventListener() {}
  };
  if (published) {
    vm.runInNewContext(configSource, { window: root }, { filename: "social-config.js" });
    if (invited) root.Game.SocialConfig.confirmInvitedEntry(GAME_API);
  }
  vm.runInNewContext(source, { window: root, clearTimeout() {}, setTimeout() { return 1; } }, { filename: "social-spectator-ui.js" });
  return {
    async openCard() {
      await root.Game.SocialSpectator.boot();
      document.root.querySelector(".sp-item").click();
      await flush();
      return document.root.querySelector(".sp-card-slot");
    },
    root, document, api,
    get castCalls() { return castCalls; },
    get disposed() { return disposed; }
  };
}

async function flush() {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

function buttons(slot) { return slot.querySelectorAll("button"); }
function hasText(node, text) { return node.textContent.includes(text); }

test("spectator vote stays default-off", async () => {
  const h = makeHarness({ enabled: false, projection: { battleId: "battle-1" }, votePromise: async () => ({}) });
  await h.root.Game.SocialSpectator.boot();
  assert.equal(h.document.getElementById("socialSpectatorBlock"), null);
  assert.equal(h.castCalls, 0);
});

test("only an open, server-eligible ballot exposes vote buttons", async () => {
  for (const vote of [
    { status: "closed", eligible: true },
    { status: "open", eligible: false }
  ]) {
    const h = makeHarness({
      projection: { battleId: "battle-1", phase: "revealed", participantNames: { A: "Красный", B: "Синий" }, vote },
      votePromise: async () => ({ choice: "A", replayed: false })
    });
    const slot = await h.openCard();
    assert.equal(buttons(slot).length, 0);
    assert.equal(h.castCalls, 0);
  }

  const h = makeHarness({
    projection: { battleId: "battle-1", phase: "revealed", participantNames: { A: "Красный", B: "Синий" }, vote: { status: "open", eligible: true } },
    votePromise: async () => ({ choice: "A", replayed: false })
  });
  const slot = await h.openCard();
  assert.equal(buttons(slot).length, 2);
});

test("duplicate clicks are guarded and success appears only after a matching receipt", async () => {
  let resolveVote;
  const h = makeHarness({
    projection: { battleId: "battle-1", phase: "revealed", participantNames: { A: "Красный", B: "Синий" }, vote: { status: "open", eligible: true } },
    votePromise: () => new Promise(resolve => { resolveVote = resolve; })
  });
  const slot = await h.openCard();
  const firstButton = buttons(slot)[0];
  firstButton.click();
  assert.equal(h.castCalls, 1);
  assert.ok(hasText(slot, "Отправляем голос"));
  assert.ok(!hasText(slot, "Твой голос учтён"));
  assert.ok(buttons(slot).every(button => button.disabled));

  firstButton.click();
  assert.equal(h.castCalls, 1);
  resolveVote({ choice: "A", replayed: false });
  await flush();

  assert.ok(hasText(slot, "Твой голос учтён: за Красный"));
  assert.equal(buttons(slot).length, 0);
});

test("an ambiguous/rejected result is not presented as success or resent", async () => {
  const h = makeHarness({
    projection: { battleId: "battle-1", phase: "revealed", participantNames: { A: "Красный", B: "Синий" }, vote: { status: "open", eligible: true } },
    votePromise: async () => { throw new Error("synthetic unknown result"); }
  });
  const slot = await h.openCard();
  const firstButton = buttons(slot)[0];
  firstButton.click();
  await flush();
  assert.equal(h.castCalls, 1);
  assert.ok(!hasText(slot, "Твой голос учтён"));
  assert.ok(hasText(slot, "Не удалось подтвердить отправку"));
  assert.ok(buttons(slot).every(button => button.disabled));
});

test("card refresh cannot forget a pending or confirmed vote", async () => {
  let resolveVote;
  const promise = new Promise(resolve => { resolveVote = resolve; });
  const h = makeHarness({
    projection: { battleId: "battle-1", phase: "revealed", participantNames: { A: "Красный", B: "Синий" }, vote: { status: "open", eligible: true } },
    votePromise: () => promise
  });
  const original = await h.openCard();
  buttons(original)[0].click();
  await flush();
  h.document.root.querySelector(".sp-item").click();
  await flush();
  h.document.root.querySelector(".sp-item").click();
  await flush();
  const refreshed = h.document.root.querySelector(".sp-card-slot");
  assert.notEqual(refreshed, original);
  assert.equal(buttons(refreshed)[0].disabled, true);
  resolveVote({ choice: "A", replayed: false });
  await flush();
  assert.equal(buttons(refreshed).length, 0);
  assert.equal(hasText(refreshed, "Твой голос учтён"), true);
  assert.equal(h.castCalls, 1);
});


test("ordinary chat receives the exact server battle and does not open a second panel", async () => {
  const id = "a12b34cd-1234-4abc-8def-0123456789ab";
  const h = makeHarness({ inChat: true, summaryId: id, serverEligible: true,
    projection: { battleId: id, phase: "revealed", participantNames: { A: "Аня", B: "Боря" },
      vote: { status: "open", eligible: true } },
    votePromise: async () => ({ choice: "A", replayed: false })
  });
  await h.root.Game.SocialSpectator.boot();
  await flush();
  const chat = h.document.getElementById("chatLog");
  assert.equal(h.document.root.querySelector(".sp-block"), null);
  const host = h.document.root.querySelector(".sp-chat-vote");
  assert.equal(host.parentNode, chat);
  assert.equal(buttons(host).length, 2);
  const first = buttons(host)[0];
  chat.replaceChildren();
  h.root.Game.SocialSpectator.reattachChatCard(chat);
  first.click();
  await flush();
  assert.equal(h.castCalls, 1);
  assert.equal(buttons(host).length, 0);
});

test("ordinary chat hides a mismatched server projection", async () => {
  const h = makeHarness({ inChat: true, summaryId: "a12b34cd-1234-4abc-8def-0123456789ab",
    serverEligible: true, projection: { battleId: "b12b34cd-1234-4abc-8def-0123456789ab",
      phase: "revealed", vote: { status: "open", eligible: true } } });
  await h.root.Game.SocialSpectator.boot();
  await flush();
  assert.equal(buttons(h.document.getElementById("chatLog")).length, 0);
  assert.equal(h.castCalls, 0);
});

test("published invited chat renders an authorized ballot without any spectator flag", async () => {
  const id = "a12b34cd-1234-4abc-8def-0123456789ab";
  for (const [invited, signedIn, eligible, expected] of [
    [true, true, true, 2],
    [true, true, false, 0],
    [true, false, true, 0],
    [false, true, true, 0]
  ]) {
    const h = makeHarness({ enabled: false, inChat: true, published: true, invited, signedIn,
      summaryId: id, serverEligible: eligible,
      projection: { battleId: id, phase: "revealed", vote: { status: "open", eligible } }
    });
    await h.root.Game.SocialSpectator.boot();
    await flush();
    const chat = h.document.getElementById("chatLog");
    assert.equal(buttons(chat).length, expected);
    assert.equal(h.document.root.querySelector(".sp-block"), null);
    assert.equal(h.castCalls, 0);
  }
});

test("saved result survives a fresh ordinary chat without showing another vote button", async () => {
  const chatResult = { battleId: "a12b34cd-1234-4abc-8def-0123456789ab",
    winnerName: "Игрок 2", winnerVotes: 4, otherVotes: 3 };
  for (let i = 0; i < 2; i++) {
    const h = makeHarness({ enabled: false, inChat: true, published: true, chatResult });
    await h.root.Game.SocialSpectator.boot();
    await flush();
    const chat = h.document.getElementById("chatLog");
    assert.ok(hasText(chat, "Игрок 2 победил · 4:3"));
    assert.ok(hasText(chat, "Голосование завершено"));
    assert.equal(buttons(chat).length, 0);
  }
});
test("chat keeps distinct ballots, collapses duplicate IDs and rejects a participant view", async () => {
  const a = "a12b34cd-1234-4abc-8def-0123456789ab";
  const b = "b12b34cd-1234-4abc-8def-0123456789ab";
  const c = "c12b34cd-1234-4abc-8def-0123456789ab";
  const h = makeHarness({ inChat: true, summaryId: a, votePromise: async () => ({ choice: "B", replayed: false }) });
  const reads = [];
  h.api.listPublicBattles = async () => ({
    battles: [a, b, a, "bad-id", c].map(battleId => ({ battleId, phase: "revealed" }))
  });
  h.api.getBattle = async battleId => {
    reads.push(battleId);
    return { battleId, phase: "revealed", vote: { status: "open", eligible: true },
      ...(battleId === c ? { selfSide: "A", readyTextOffers: { text: "PRIVATE" } } : {}) };
  };
  await h.root.Game.SocialSpectator.boot();
  await flush();
  const chat = h.document.getElementById("chatLog");
  assert.deepEqual(reads, [a, b, c]);
  assert.equal(chat.querySelectorAll(".sp-card").length, 2);
  assert.equal(buttons(chat).length, 4);
  assert.ok(!hasText(chat, "PRIVATE"));
  buttons(chat)[1].click();
  await flush();
  assert.equal(h.castCalls, 1);
  assert.equal(buttons(chat).length, 2);
  assert.equal(chat.querySelectorAll(".sp-card").length, 2);
});

test("invalid ballots, private fields and early final scores never enter the chat", async () => {
  const battleId = "a12b34cd-1234-4abc-8def-0123456789ab";
  const h = makeHarness({ inChat: true, summaryId: battleId });
  const vote = { status: "open", eligible: false };
  const score = { A: 4, B: 3, total: 7 };
  const final = { phase: "final", vote: { status: "closed", eligible: false },
    socialOutcome: "A_SUPPORT", recognizedOutcome: "A_WIN", finalScore: score };
  const chat = h.document.getElementById("chatLog");
  for (const fields of [
    { vote: { ...vote, myBallot: "unknown" } },
    { vote: { ...vote, eligible: true, myBallot: "B" } },
    { vote: { ...vote, eligible: "false" } },
    { selfCommitted: false },
    { resolution: { private: "PRIVATE" } },
    { finalScore: score },
    { ...final, finalScore: { ...score, total: 9 } }
  ]) {
    h.api.getBattle = async () => ({ battleId, phase: "revealed", vote, ...fields });
    await h.root.Game.SocialSpectator.boot();
    await flush();
    assert.equal(chat.textContent, "");
    assert.equal(h.castCalls, 0);
  }
  h.api.getBattle = async () => ({ battleId, ...final });
  await h.root.Game.SocialSpectator.boot();
  await flush();
  assert.ok(hasText(chat, "4:3"));
  assert.equal(chat.querySelectorAll(".sp-recognized").length, 1);
  h.api.getBattle = async () => { throw { status: 403 }; };
  await h.root.Game.SocialSpectator.getActive().start();
  await flush();
  assert.equal(chat.textContent, "");
  assert.equal(h.disposed, true);
});

test("a directory poll keeps a slow card alive and discards it when its slot is removed", async () => {
  const id = "a12b34cd-1234-4abc-8def-0123456789ab";
  const h = makeHarness({ inChat: true, summaryId: id });
  const projection = { battleId: id, phase: "revealed", vote: { status: "open", eligible: true } };
  const first = Promise.withResolvers();
  let reads = 0;
  h.api.getBattle = () => { reads++; return first.promise; };
  await h.root.Game.SocialSpectator.boot();
  const ctrl = h.root.Game.SocialSpectator.getActive();
  const chat = h.document.getElementById("chatLog");
  await ctrl.start();
  await ctrl.start();
  assert.equal(reads, 1);
  first.resolve(projection);
  await flush();
  assert.equal(buttons(chat).length, 2, "a later poll must not invalidate the unchanged card");

  const late = Promise.withResolvers();
  h.api.getBattle = () => late.promise;
  await ctrl.start();
  const originalList = h.api.listPublicBattles;
  h.api.listPublicBattles = async () => ({ battles: [] });
  await ctrl.start();
  assert.equal(chat.textContent, "");
  h.api.listPublicBattles = originalList;
  h.api.getBattle = async () => ({ ...projection, vote: { status: "open", eligible: false, myBallot: "B" } });
  await ctrl.start();
  await flush();
  late.resolve(projection);
  await flush();
  assert.ok(hasText(chat, "Твой голос учтён"));
  assert.equal(buttons(chat).length, 0, "an old slot cannot reopen voting for the same ID");
  ctrl.dispose();
});

test("unknown ballot reconciles only through myBallot, then a revoked session clears all views", async () => {
  const id = "a12b34cd-1234-4abc-8def-0123456789ab";
  const h = makeHarness({ inChat: true, summaryId: id,
    projection: { battleId: id, phase: "revealed", vote: { status: "open", eligible: true } },
    votePromise: async () => { throw { code: "VOTE_OUTCOME_UNKNOWN" }; }
  });
  await h.root.Game.SocialSpectator.boot();
  await flush();
  const ctrl = h.root.Game.SocialSpectator.getActive();
  const chat = h.document.getElementById("chatLog");
  const first = buttons(chat)[0];
  first.click();
  await flush();
  first.click();
  assert.equal(h.castCalls, 1);
  assert.ok(hasText(chat, "Не удалось подтвердить"));
  h.api.getBattle = async () => ({ battleId: id, phase: "revealed",
    vote: { status: "open", eligible: false, myBallot: "A" } });
  await ctrl.start();
  await flush();
  assert.ok(hasText(chat, "Твой голос учтён"));
  assert.equal(buttons(chat).length, 0);
  h.api.listPublicBattles = async () => { throw { status: 401 }; };
  await ctrl.start();
  assert.equal(h.disposed, true);
  assert.equal(chat.textContent, "");
  first.click();
  assert.equal(h.castCalls, 1);
});

// Ordinary terminal directory cards: exercise actual boot and render, not extracted updateEvents.
for (const scenario of [
  {phase:"final", voteStatus:"none", vote:{status:"none",eligible:false}, mechanicalOutcome:"A_WIN",socialOutcome:"NONE",recognizedOutcome:"A_WIN",label:"Победитель: Красный"},
  {phase:"expired",voteStatus:"none",vote:{status:"none",eligible:false},label:"Время вышло"},
  {phase:"final",voteStatus:"closed",vote:{status:"closed",eligible:false},mechanicalOutcome:"DRAW",socialOutcome:"B_SUPPORT",recognizedOutcome:"B_WIN",finalScore:{A:3,B:4,total:7},label:"Победитель: Синий"}
]) test("terminal full directory jump "+scenario.phase+":"+scenario.voteStatus,async()=>{
  const id="a12b34cd-1234-4abc-8def-0123456789ab",names={A:"Красный",B:"Синий"};
  const {voteStatus,label,...view}=scenario;
  const h=makeHarness({inChat:true,summaryId:id,projection:{battleId:id,participantNames:names,...view}});
  const nav=h.document.createElement("nav");nav.setAttribute("id","socialVoteLinks");h.document.root.append(nav);
  const calls=[];
  h.root.Game.UI={updateMobileCounters(){},focusSignedChatCard(slot,selector){calls.push({slot,selector});}};
  h.api.listPublicBattles=async()=>({battles:[{battleId:id,phase:view.phase,participantNames:names,voteStatus}]});
  const slot=await h.openCard();
  assert.ok(slot&&slot.querySelector(".sp-card"));
  assert.equal(nav.querySelectorAll(".sp-event").length,0,"terminal must not count as active");
  assert.equal(nav.querySelectorAll(".sp-event-final").length,1);
  assert.ok(hasText(nav,label));
  const jump=nav.querySelector(".sp-jump");assert.ok(jump);jump.click();
  assert.equal(calls.length,1);assert.equal(calls[0].slot,slot);
  assert.equal(h.document.getElementById("chatLog").querySelectorAll(".sp-card").length,1);
  assert.equal(h.castCalls,0);assert.equal(slot.querySelectorAll(".sp-vote-button").length,0);
});
test("open vote remains one active nav row",async()=>{
 const id="a12b34cd-1234-4abc-8def-0123456789ab";
 const h=makeHarness({inChat:true,summaryId:id,projection:{battleId:id,phase:"revealed",vote:{status:"open",eligible:true}}});
 const nav=h.document.createElement("nav");nav.setAttribute("id","socialVoteLinks");h.document.root.append(nav);
 await h.root.Game.SocialSpectator.boot();await flush();
 assert.equal(nav.querySelectorAll(".sp-event").length,1);assert.equal(nav.querySelectorAll(".sp-event-final").length,0);
});
