#!/usr/bin/env python3
"""Focused runtime regressions for the Stage 7 Task 1 corrective slice."""

from pathlib import Path
import subprocess
import textwrap


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "AsyncScene/Web/ui"
DOCS = ROOT / "docs/ui"


def require(condition, message):
    if not condition:
        raise AssertionError(message)


MIRRORS = [
    "ui-core.js",
    "ui-chat.js",
    "ui-profile-visual-tone-repair.js",
    "ui-stage7-first-experience.js",
    "ui-battles.js",
    "ui-events.js",
    "ui-dm.js",
    "../conflict/conflict-core.js",
]
for filename in MIRRORS:
    require((SOURCE / filename).read_bytes() == (DOCS / filename).read_bytes(), f"source/docs mirror mismatch: {filename}")

core = (SOURCE / "ui-core.js").read_text(encoding="utf-8")
chat = (SOURCE / "ui-chat.js").read_text(encoding="utf-8")
profile = (SOURCE / "ui-profile-visual-tone-repair.js").read_text(encoding="utf-8")
boot = (SOURCE / "ui-boot.js").read_text(encoding="utf-8")
docs_boot = (DOCS / "ui-boot.js").read_text(encoding="utf-8")
stage7 = (SOURCE / "ui-stage7-first-experience.js").read_text(encoding="utf-8")

for line in (
    "из общей кассы пропали деньги!!!",
    "пропажу заметили ещё до появления новичка!",
    "новичок пришёл - и деньги исчезли, странное совпадение",
    "без доказательств никого не обвиняем!",
):
    require(line in stage7, f"Stage 7 authored copy missing: {line}")

require("[mention игрока]" not in stage7, "literal mention placeholder remains in Stage 7 source")
require("@${playerName}, это сделал ты!!! деньги пропали после твоего появления!" in stage7, "dynamic player mention missing")
require("preserveText: true" in stage7, "Stage 7 authored messages are not explicitly marked")
require("preserveText: entry.preserveText === true" in stage7, "Stage 7 does not forward preserveText to chat ingress")
require("preserveText=false" in core, "ui-core pushChat has no preserveText parameter")
require("system || preserveText ? String(text || \"\")" in core, "ui-core still normalizes authored text")
require("m.preserveText !== true" in chat, "ui-chat has no explicit authored-text gate")
require("hasMentions" not in chat, "ui-chat still uses mentions as a normalization bypass")
require("STARTUP_NAME_STORAGE_KEY" in profile and "stage7_startup_stat_name_toasts_v5" in profile, "simultaneous startup session key missing")
require("requestStartupNameToasts" in profile and "stage7:player-entered-game" in profile, "authoritative game-enter transition missing")
require("STARTUP_NAME_VISIBLE_MS" not in profile and "STARTUP_NAME_GAP_MS" not in profile, "startup still has auto-dismiss timing")
require("setTimeout(requestStartupNameToasts" not in profile, "startup still starts from a timer")
require("stage6StartupNameToast" in profile, "dedicated startup toast node missing")
require("positionStartupNameToast" in profile, "startup toast positioning function missing")
require("startupStatValueAnchor" in profile, "startup toast is not anchored to visible stat values")
require("r.top - height - 6" in profile, "startup toast is not positioned above the visible stat value")
require("pointerEvents = \"auto\"" in profile, "startup toast is not user-dismissible")
require("startupNameToastId" in profile and "stage6StartupNameToast_${kind}" in profile, "startup toasts are not independently keyed")
require("нажми, чтобы закрыть" in profile, "reputation onboarding hint missing")
require("repDismissed" in profile and "pointsDismissed" in profile, "startup partial-dismiss state missing")
require("dispatchEvent(new Event(\"stage7:player-entered-game\"))" in boot, "boot does not publish authoritative game-enter transition")
require("dispatchEvent(new Event(\"stage7:player-entered-game\"))" in docs_boot, "docs boot mirror lacks authoritative game-enter transition")

active_toast_files = {
    "battles": (SOURCE / "ui-battles.js").read_text(encoding="utf-8"),
    "events": (SOURCE / "ui-events.js").read_text(encoding="utf-8"),
    "menu": (SOURCE / "ui-menu.js").read_text(encoding="utf-8"),
}
active_toast_contracts = [
    (profile, "function showStartupNameToast"), (profile, "function showNamedDeltaToast"), (profile, "function ensureUnifiedToast"),
    (core, "function showDeltaToastInstant"), (core, "UI.showStatToast = (kind, text) =>"), (core, "UI.showActionToast ="),
    (active_toast_files["battles"], "function showBtnToastRight"), (active_toast_files["battles"], "function showChipToastAbove"),
    (active_toast_files["events"], "function showVoteBtnToast"), (active_toast_files["menu"], "function showLotteryToast"),
]
for source_text, marker in active_toast_contracts:
    start = source_text.find(marker)
    require(start >= 0, f"active toast implementation missing: {marker}")
    end = source_text.find("\n  function ", start + len(marker))
    body = source_text[start:end if end >= 0 else start + 2600]
    require("onclick" in body, f"{marker} has no explicit click/tap dismissal")
    require("setTimeout" not in body, f"{marker} has timer-based disappearance")

require("document.body.appendChild(el)" in active_toast_files["battles"], "battle toast is not body-owned")
require("document.body.appendChild(el)" in active_toast_files["events"], "event/vote toast is not body-owned")
require("style.transition" not in active_toast_files["battles"], "battle toast still uses a CSS transition lifecycle")
require("style.transition" not in active_toast_files["events"], "event/vote toast still uses a CSS transition lifecycle")
require("stage7StartupToastAwareLayoutHook" in profile, "startup toast is not attached to the authoritative layout hooks")
require("MutationObserver" in profile and "ResizeObserver" in profile, "startup toast has no event-driven layout tracking")
require("showNamedDeltaToast(entry.key, shownTotal)" not in profile, "numeric delta dismissal still creates a replacement toast")
require("Свидетель Насти раскрыл цвет аргумента." in (SOURCE / "ui-battles.js").read_text(encoding="utf-8"), "neutral witness copy missing")
require("первого аргумента" not in (SOURCE / "ui-battles.js").read_text(encoding="utf-8"), "ordinal remains in witness battle copy")
require("Цвет аргумента Райхана раскрыт." in stage7, "Stage 7 witness copy missing")
require("Цвет первого аргумента Райхана раскрыт." not in stage7, "ordinal remains in Stage 7 witness copy")
require('hint.style.color = "var(--muted)"' in profile, "startup reputation hint is not theme-aware")
require('hint.style.color = "rgba(255,255,255,.68)"' not in profile, "startup reputation hint still forces white text")
for forbidden in ("вброс", "вкинули"):
    require(forbidden not in (SOURCE / "ui-battles.js").read_text(encoding="utf-8").lower(), f"battle UI still exposes forbidden vocabulary: {forbidden}")
    require(forbidden not in (SOURCE / "ui-stage7-first-experience.js").read_text(encoding="utf-8").lower(), f"Stage 7 UI still exposes forbidden vocabulary: {forbidden}")
    require(forbidden not in (ROOT / "AsyncScene/Web/conflict/conflict-core.js").read_text(encoding="utf-8").lower().split("// cop rule")[0], f"conflict player copy still exposes forbidden vocabulary: {forbidden}")


node_harness = r"""
const fs = require("fs");
const vm = require("vm");
const assert = require("assert");

function makeNode(tag, id) {
  const node = {
    tagName: String(tag || "div").toUpperCase(), id: id || "", className: "", hidden: false,
    textContent: "", innerHTML: "", style: {}, dataset: {}, attributes: {}, children: [],
    listeners: {}, offsetHeight: 28, clientHeight: 400, scrollHeight: 400, scrollTop: 0,
    isConnected: true,
    setAttribute(name, value) { this.attributes[name] = String(value); },
    addEventListener(name, fn) { this.listeners[name] = fn; },
    appendChild(child) { this.children.push(child); child._parent = this; child.isConnected = true; return child; },
    remove() {
      this.isConnected = false;
      this.hidden = true;
      if (this._onRemove) this._onRemove(this);
      if (this._parent && this._parent._onRemove) this._parent._onRemove(this);
      if (this._parent && Array.isArray(this._parent.children)) {
        const index = this._parent.children.indexOf(this);
        if (index >= 0) this._parent.children.splice(index, 1);
      }
      this._parent = null;
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getBoundingClientRect() { return this.rect || { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
    contains() { return false; },
    closest() { return null; },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  };
  return node;
}

function dispatchClick(target) {
  const event = {
    type: "click",
    target,
    stopped: false,
    preventDefault() {},
    stopPropagation() { this.stopped = true; },
  };
  let current = target;
  while (current) {
    const listener = current.listeners && current.listeners.click;
    if (listener) listener(event);
    if (!event.stopped && typeof current.onclick === "function") current.onclick(event);
    if (event.stopped) break;
    current = current._parent || null;
  }
  return event;
}

function runChatRenderRegression() {
  const source = fs.readFileSync("AsyncScene/Web/ui/ui-chat.js", "utf8");
  const chatLog = makeNode("div", "chatLog");
  Object.defineProperty(chatLog, "innerHTML", {
    get() { return this._innerHTML || ""; },
    set(value) {
      this._innerHTML = String(value);
      if (this._innerHTML === "") {
        this.children.forEach((child) => { child.isConnected = false; child._parent = null; });
        this.children = [];
      }
    },
  });
  const nodes = { chatLog };
  const player = { id: "me", name: "РайханИгрок", npc: false, influence: 7 };
  const npcs = [
    { id: "npc_mika", name: "Настя", npc: true, influence: 2 },
    { id: "npc_oleg", name: "Олег", npc: true, influence: 3 },
    { id: "npc_ken", name: "Райхан", npc: true, influence: 4 },
  ];
  const state = { me: player, players: { me: player }, chat: [] };
  npcs.forEach((npc) => { state.players[npc.id] = npc; });
  let openedBattles = 0;
  const UI = {
    S: state,
    $: (id) => nodes[id] || null,
    escapeHtml: (value) => String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\"/g, "&quot;"),
    nameHTMLWithPill: (p) => String(p.name),
    displayName: (p) => String(p.name),
    getPlayerByName: (name) => Object.values(state.players).find((p) => p && p.name === name) || null,
    isDevBalanceEnabled: () => false,
    requestRenderAll() {},
    pinBattleToTop() { openedBattles += 1; },
    openBattlesAndScroll() { openedBattles += 1; },
  };
  const sandbox = {
    window: null, Game: { UI, __S: state, NPC: { getAll: () => npcs }, Data: {} }, document: {
      body: makeNode("body"),
      createElement: (tag) => makeNode(tag),
      getElementById: (id) => nodes[id] || null,
      addEventListener() {},
    },
    console, setTimeout, clearTimeout, setInterval: () => 1, clearInterval: () => {}, Math, Date, JSON, Object, Array, String, Number, Boolean, RegExp,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "ui-chat.js" });

  // These are the actual authored Stage 7 entries handed to UI.pushChat by pushLine.
  state.chat = [
    { id: "mika", name: "Настя", speakerId: "npc_mika", text: "из общей кассы пропали деньги!!!", preserveText: true },
    { id: "oleg", name: "Олег", speakerId: "npc_oleg", text: "пропажу заметили ещё до появления новичка!", preserveText: true },
    { id: "ken", name: "Райхан", speakerId: "npc_ken", text: "новичок пришёл - и деньги исчезли, странное совпадение", preserveText: true },
    { id: "mika2", name: "Настя", speakerId: "npc_mika", text: "без доказательств никого не обвиняем!", preserveText: true },
    { id: "accuse", name: "Райхан", speakerId: "npc_ken", text: "@РайханИгрок, это сделал ты!!! деньги пропали после твоего появления!", preserveText: true },
  ];
  UI.renderChatSmart();
  assert.strictEqual(chatLog.children.length, 5);
  const visible = chatLog.children.map((node) => {
    const match = node.innerHTML.match(/<div class="txt">([\s\S]*?)<\/div>/);
    assert(match, "rendered chat text block missing");
    return match[1].replace(/<[^>]+>/g, "").replace(/&quot;/g, "\"").replace(/&amp;/g, "&").trim();
  });
  assert.deepStrictEqual(visible, [
    "из общей кассы пропали деньги!!!",
    "пропажу заметили ещё до появления новичка!",
    "новичок пришёл - и деньги исчезли, странное совпадение",
    "без доказательств никого не обвиняем!",
    "РайханИгрок, это сделал ты!!! деньги пропали после твоего появления!",
  ]);
  assert(visible.every((text) => !text.includes("[mention игрока]")));
  assert(visible[4].includes("РайханИгрок"));
  assert(visible[0].includes("!!!") && visible[1].endsWith("!"));

  state.battles = [{ id: "battle_r638" }];
  state.chat = [
    { id: "before", name: "Система", system: true, text: "До боя" },
    { id: "battle_ref_1", name: "Система", system: true, action: "battle", battleId: "battle_r638", text: "Событие боя" },
    { id: "battle_ref_2", name: "Система", system: true, action: "battle", battleId: "battle_r638", text: "Повторная ссылка" },
    { id: "after", name: "Система", system: true, text: "После боя" },
  ];
  UI.renderChatSmart();
  const firstBattleBubble = chatLog.children[1];
  const secondBattleBubble = chatLog.children[2];
  const host = UI.getInlineBattleEventCardHost("battle_r638");
  assert.strictEqual(chatLog.children.length, 4, "battle card must not add a duplicate chat row");
  assert.strictEqual(chatLog.children[0].dataset.msgId, "before");
  assert.strictEqual(chatLog.children[3].dataset.msgId, "after");
  assert.strictEqual(firstBattleBubble.children.length, 1, "the first canonical reference owns the inline host");
  assert.strictEqual(firstBattleBubble.children[0], host);
  assert.strictEqual(secondBattleBubble.children.length, 0, "duplicate references must not create duplicate hosts");
  assert.strictEqual(host.hidden, true, "the structural host stays inert until an authorized mount opts in");
  assert.strictEqual(host.dataset.battleId, "battle_r638");
  assert.strictEqual(UI.getInlineBattleEventCardHost("missing"), null);

  assert.strictEqual(host.children.length, 0, "hidden host begins empty");
  assert.strictEqual(openedBattles, 0);
  dispatchClick(firstBattleBubble);
  assert.strictEqual(openedBattles, 2, "a hidden empty host must preserve ordinary battle-bubble navigation");

  const futureCard = makeNode("div");
  host.appendChild(futureCard);
  host.hidden = false;
  const outsideCardBody = makeNode("span");
  firstBattleBubble.appendChild(outsideCardBody);
  openedBattles = 0;
  dispatchClick(outsideCardBody);
  assert.strictEqual(openedBattles, 2, "clicks elsewhere in an opted-in bubble must keep ordinary navigation");

  openedBattles = 0;
  const insideCardEvent = dispatchClick(futureCard);
  assert.strictEqual(insideCardEvent.stopped, true, "the opted-in host must stop only clicks from inside the card");
  assert.strictEqual(openedBattles, 0, "an inside-card click must not reach the ordinary bubble handler");

  UI.renderChatSmart();
  assert.strictEqual(UI.getInlineBattleEventCardHost("battle_r638"), host, "rerender must reuse the same host");
  assert.strictEqual(host.children[0], futureCard, "rerender must preserve future opt-in content");
  assert.strictEqual(chatLog.children.length, 4);

  state.chat = state.chat.filter((message) => message.id !== "battle_ref_1" && message.id !== "battle_ref_2");
  UI.renderChatSmart();
  assert.strictEqual(UI.getInlineBattleEventCardHost("battle_r638"), null, "host must be released when its reference disappears");
  assert.strictEqual(host.isConnected, false);

  state.chat = [
    { id: "battle_ref_3", name: "Система", system: true, action: "battle", battleId: "battle_r638", text: "Событие боя" },
  ];
  UI.renderChatSmart();
  const recreatedHost = UI.getInlineBattleEventCardHost("battle_r638");
  assert(recreatedHost && recreatedHost !== host, "a current reference must restore its host");
  state.battles = [];
  UI.renderChatSmart();
  assert.strictEqual(UI.getInlineBattleEventCardHost("battle_r638"), null, "host must be released when the battle disappears");
}

function runStartupLifecycleRegression(options = {}) {
  const source = fs.readFileSync("AsyncScene/Web/ui/ui-profile-visual-tone-repair.js", "utf8");
  const nodes = {};
  const repChip = makeNode("button", "repChip");
  const pointsChip = makeNode("button", "pointsChip");
  repChip.rect = { left: 24, top: 18, right: 64, bottom: 42, width: 40, height: 24 };
  pointsChip.rect = { left: 210, top: 18, right: 250, bottom: 42, width: 40, height: 24 };
  const repAnchor = makeNode("span"); repAnchor.rect = { left: 24, top: 18, right: 64, bottom: 42, width: 40, height: 24 };
  const pointsAnchor = makeNode("span"); pointsAnchor.rect = { left: 210, top: 18, right: 250, bottom: 42, width: 40, height: 24 };
  const repValue = makeNode("span", "meRep"); repValue.rect = { left: 58, top: 82, right: 70, bottom: 106, width: 12, height: 24 };
  const pointsValue = makeNode("span", "mePoints"); pointsValue.rect = { left: 224, top: 82, right: 236, bottom: 106, width: 12, height: 24 };
  repChip.querySelector = (selector) => selector === "#meRep" || selector === ".statValue" ? repValue : null;
  pointsChip.querySelector = (selector) => selector === "#mePoints" || selector === ".pointsValue" ? pointsValue : null;
  const anchorsReady = { value: true };
  const startScreenVisible = { value: true };
  const children = [];
  const timers = [];
  let timerSeq = 0;
  const storage = new Map(options.staleSession === true ? [
    ["stage7_startup_stat_name_toasts", "1"],
    ["stage7_startup_stat_name_toasts_v2", "completed"],
  ] : []);
  const body = makeNode("body");
  const startScreen = makeNode("div", "startScreen");
  startScreen.classList.contains = (name) => name === "hidden" && !startScreenVisible.value;
  body.appendChild = (child) => { children.push(child); child._parent = body; if (child.id) nodes[child.id] = child; return child; };
  body._onRemove = (child) => { const index = children.indexOf(child); if (index >= 0) children.splice(index, 1); if (child.id) delete nodes[child.id]; };
  function setTimer(fn, delay) { const item = { id: ++timerSeq, fn, delay: Number(delay) || 0, cleared: false, ran: false }; timers.push(item); return item.id; }
  function clearTimer(id) { const item = timers.find((entry) => entry.id === id); if (item) item.cleared = true; }
  const document = {
    body,
    documentElement: { clientWidth: 390, clientHeight: 844, classList: { toggle() {} } },
    createElement: (tag) => makeNode(tag),
    getElementById: (id) => id === "startScreen" ? startScreen : (nodes[id] || null),
    querySelector: (selectorText) => {
      if (selectorText === '[data-profile-stat="rep"]') return repChip;
      if (selectorText === '[data-profile-stat="points"]') return pointsChip;
      return null;
    },
    querySelectorAll: () => [],
    listeners: {},
    addEventListener(name, fn) { this.listeners[name] = fn; },
  };
  const UI = {
    S: { me: { name: "РайханИгрок" } },
    getStatAnchor: (kind) => !anchorsReady.value ? null : (kind === "rep" ? repAnchor : pointsAnchor),
    isDevBalanceEnabled: () => false,
    showStatToast() {},
    requestRenderAll() {}, renderAll() {},
  };
  const originalRenderAll = UI.renderAll;
  const Data = {
    TEXTS: {}, START_SCREEN_PROFILE_TEXTS: {},
    getUiProfile: () => "millennial", normalizeUiProfile: (value) => value || "millennial",
    setUiProfile() {}, t: () => "",
  };
  const OriginalSystem = { say: () => "", profileText: () => "", deliveryPolicy: () => ({}) };
  const sandbox = {
    window: null,
    Game: { UI, Data, System: OriginalSystem, __S: UI.S, __DEV: {} },
    document, console, Math, Date, JSON, Object, Array, String, Number, Boolean, RegExp,
    setTimeout: setTimer, clearTimeout: clearTimer, setInterval: () => 1, clearInterval: () => {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    MutationObserver: undefined,
  };
  sandbox.window = sandbox;
  sandbox.window.innerWidth = 390; sandbox.window.innerHeight = 844;
  sandbox.window.listeners = {};
  sandbox.window.addEventListener = (name, fn) => { sandbox.window.listeners[name] = fn; };
  sandbox.window.dispatchEvent = (event) => {
    const listener = sandbox.window.listeners[event.type];
    if (listener) listener(event);
  };
  sandbox.Event = function Event(type) { this.type = type; };
  sandbox.window.sessionStorage = { getItem: (key) => storage.get(key) || null, setItem: (key, value) => storage.set(key, String(value)) };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "ui-profile-visual-tone-repair.js" });
  assert.strictEqual(children.length, 0, "startup must not run while start screen is visible");
  sandbox.window.dispatchEvent(new sandbox.Event("stage7:player-entered-game"));
  assert.strictEqual(children.length, 0, "visible start screen must block startup hints");
  startScreenVisible.value = false;
  sandbox.window.dispatchEvent(new sandbox.Event("stage7:player-entered-game"));
  assert.strictEqual(children.length, 2);
  assert(nodes.stage6StartupNameToast_rep && nodes.stage6StartupNameToast_points, "both startup toasts must appear together");
  assert.strictEqual(nodes.stage6StartupNameToast_rep.children[0].textContent, "Репутация");
  assert.strictEqual(nodes.stage6StartupNameToast_rep.children[1].textContent, "нажми, чтобы закрыть");
  assert.strictEqual(nodes.stage6StartupNameToast_points.children.length, 1, "balance toast must not duplicate the onboarding hint");
  const repInitial = { ...repValue.rect };
  const pointsInitial = { ...pointsValue.rect };
  repValue.rect = { left: 92, top: 124, right: 104, bottom: 148, width: 12, height: 24 };
  pointsValue.rect = { left: 156, top: 136, right: 168, bottom: 160, width: 12, height: 24 };
  UI.renderAll();
  assert(repValue.rect.left !== repInitial.left || repValue.rect.top !== repInitial.top, "reflow fixture did not move reputation target");
  assert(pointsValue.rect.left !== pointsInitial.left || pointsValue.rect.top !== pointsInitial.top, "reflow fixture did not move balance target");
  ["rep", "points"].forEach((kind) => {
    const node = nodes[`stage6StartupNameToast_${kind}`];
    const target = kind === "rep" ? repValue : pointsValue;
    assert(Number.parseInt(node.style.top, 10) + node.offsetHeight < target.rect.top, `${kind} toast did not follow moved target`);
    assert(Math.abs(Number.parseInt(node.style.left, 10) - ((target.rect.left + target.rect.right) / 2)) <= 1, `${kind} toast did not recenter after reflow`);
  });
  assert.strictEqual(timers.filter((item) => !item.cleared && !item.ran).length, 0, "startup must not schedule auto-dismiss timers");
  for (let i = 0; i < 30; i += 1) {
    assert(nodes.stage6StartupNameToast_rep.isConnected, "Репутация disappeared without user action");
    assert(nodes.stage6StartupNameToast_points.isConnected, "Баланс disappeared without user action");
  }
  nodes.stage6StartupNameToast_rep.onclick({ stopPropagation() {} });
  assert.strictEqual(nodes.stage6StartupNameToast_rep, undefined, "reputation toast did not dismiss independently");
  assert(nodes.stage6StartupNameToast_points, "balance toast was affected by reputation dismissal");
  assert.strictEqual(JSON.parse(storage.get("stage7_startup_stat_name_toasts_v5")).completed, false);
  nodes.stage6StartupNameToast_points.onclick({ stopPropagation() {} });
  assert.strictEqual(nodes.stage6StartupNameToast_points, undefined);
  assert.strictEqual(JSON.parse(storage.get("stage7_startup_stat_name_toasts_v5")).completed, true);
  assert.strictEqual(UI.renderAll, originalRenderAll, "startup layout hook leaked after completion");
  assert(repChip.listeners.click);
  repChip.listeners.click();
  assert(nodes.stage6DeltaNameToast_rep, "manual stat tap no longer shows its name");
  sandbox.window.dispatchEvent(new sandbox.Event("stage7:player-entered-game"));
  assert.strictEqual(nodes.stage6StartupNameToast_rep, undefined, "completed startup session must not replay reputation");
  assert.strictEqual(nodes.stage6StartupNameToast_points, undefined, "completed startup session must not replay balance");
}

function runProfileVocabularyRegression() {
  const source = fs.readFileSync("AsyncScene/Web/ui/ui-profile-visual-tone-repair.js", "utf8");
  const forbidden = /вброс|вкинули/i;
  const sandbox = {
    window: null,
    Game: {
      UI: { S: { me: { name: "РайханИгрок" } }, renderAll() {}, requestRenderAll() {}, showStatToast() {} },
      Data: { TEXTS: {}, START_SCREEN_PROFILE_TEXTS: {}, getUiProfile: () => "millennial", normalizeUiProfile: (value) => value || "millennial", setUiProfile() {}, t: () => "" },
      System: { say: () => "", profileText: () => "", deliveryPolicy: () => ({}) },
      __S: { me: { name: "РайханИгрок" } }, __DEV: {}
    },
    document: {
      body: makeNode("body"), documentElement: { clientWidth: 390, classList: { toggle() {} } },
      createElement: (tag) => makeNode(tag), getElementById: () => null, querySelector: () => null,
      querySelectorAll: () => [], addEventListener() {},
    },
    console, setTimeout, clearTimeout, setInterval: () => 1, clearInterval: () => {}, Math, Date, JSON, Object, Array, String, Number, Boolean, RegExp,
    MutationObserver: undefined, ResizeObserver: undefined,
  };
  sandbox.window = sandbox;
  sandbox.window.addEventListener = () => {};
  sandbox.window.sessionStorage = { getItem: () => null, setItem() {} };
  sandbox.Event = function Event(type) { this.type = type; };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "ui-profile-visual-tone-repair.js" });
  ["boomer", "genX", "millennial", "zoomer", "alpha"].forEach((profile) => {
    const preview = sandbox.Game.__DEV.previewStage6FinalProfileV4(profile);
    const resolved = JSON.stringify(preview.controls);
    assert(!forbidden.test(resolved), `${profile} resolved profile battle controls expose forbidden vocabulary`);
  });
  [
    "AsyncScene/Web/ui/ui-battles.js",
    "AsyncScene/Web/ui/ui-stage7-first-experience.js",
    "AsyncScene/Web/conflict/conflict-core.js",
    "AsyncScene/Web/ui/ui-dm.js",
  ].forEach((path) => {
    const text = fs.readFileSync(path, "utf8");
    assert(!forbidden.test(text.replace(/\/\/[^\n]*/g, "")), `${path} active resolved copy exposes forbidden vocabulary`);
  });
}

runChatRenderRegression();
runStartupLifecycleRegression();
runStartupLifecycleRegression({ staleSession: true });
runProfileVocabularyRegression();
console.log("PASS_STAGE7_TASK1_RENDERED_RUNTIME");
"""

subprocess.run(["node", "-e", textwrap.dedent(node_harness)], cwd=ROOT, check=True)
