"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const sourcePath = path.resolve(__dirname, "../docs/ui/ui-profile-visual-tone-repair.js");
const source = fs.readFileSync(sourcePath, "utf8");

function boot() {
  const timers = [];
  const listeners = Object.create(null);
  const microtasks = [];
  const nodes = new Map();
  const chips = new Map();
  const observers = [];
  const viewportListeners = Object.create(null);
  const frames = [];

  class Element {
    constructor(id = "") {
      this.id = id;
      this.className = "";
      this.dataset = {};
      this.style = {};
      this.hidden = false;
      this.isConnected = false;
      this.textContent = "";
      this.children = [];
      this.attributes = {};
      this.rect = { left: 0, top: 0, width: 0, height: 0 };
      this.handlers = Object.create(null);
      this.testHeight = null;
      this.visibleHeightAfterPosition = null;
      this.parentElement = null;
    }
    appendChild(child) {
      child.isConnected = true;
      child.parentElement = this;
      this.children.push(child);
      if (child.id) nodes.set(child.id, child);
      return child;
    }
    remove() {
      const parent = this.parentElement;
      this.isConnected = false;
      nodes.delete(this.id);
      if (parent) {
        parent.children = parent.children.filter((child) => child !== this);
        dispatchMutation(parent, "childList", undefined, [this]);
      }
      this.parentElement = null;
    }
    setAttribute(key, value) { this.attributes[key] = String(value); }
    addEventListener(type, fn) { (this.handlers[type] ||= []).push(fn); }
    querySelector(selector) {
      if (selector === ".pointsValue") return this.pointsValue || null;
      if (selector === ".statValue") return this.statValue || null;
      return null;
    }
    querySelectorAll() { return []; }
    getBoundingClientRect() {
      if (this.id !== "stage6UnifiedStatToast" && !this.id.startsWith("stage6DeltaToast_") && !this.id.startsWith("stage6DeltaNameToast_")) {
        return { ...this.rect, right: this.rect.left + this.rect.width, bottom: this.rect.top + this.rect.height };
      }
      const rawWidth = Math.max(90, this.textContent.length * 7 + 24);
      const cap = Number.parseFloat(this.style.maxWidth) || 1000;
      const width = Math.min(rawWidth, cap);
      const lines = Math.max(1, Math.ceil(rawWidth / Math.max(1, width)));
      const isPlacedVisible = this.style.display === "block" && this.style.visibility !== "hidden" && this.style.top !== undefined;
      const height = (isPlacedVisible && this.visibleHeightAfterPosition) || this.testHeight || 34 * lines;
      const positionedLeft = Number.parseFloat(this.style.left) || 0;
      const left = this.style.transform === "translateX(-50%)" ? positionedLeft - width / 2 : positionedLeft;
      const top = Number.parseFloat(this.style.top) || 0;
      return { left, top, width, height, right: left + width, bottom: top + height };
    }
    get offsetWidth() { return this.getBoundingClientRect().width; }
    get offsetHeight() { return this.getBoundingClientRect().height; }
    get scrollWidth() { return this.getBoundingClientRect().width; }
    get scrollHeight() { return this.getBoundingClientRect().height; }
  }

  const body = new Element("body");
  const app = new Element("app");
  const doc = {
    body,
    documentElement: { clientWidth: 320, clientHeight: 500 },
    fonts: { ready: { then() {} } },
    getElementById(id) { return id === "app" ? app : (nodes.get(id) || null); },
    createElement() { return new Element(); },
    querySelector(selector) {
      const match = String(selector).match(/data-profile-stat="([^"]+)"/);
      if (match) return chips.get(match[1]) || null;
      if (selector === ".statToast--delta") return [...nodes.values()].find((node) => node.className.includes("statToast--delta")) || null;
      return null;
    },
    querySelectorAll(selector) {
      if (selector.includes("statToast--delta")) return [...nodes.values()].filter((node) => node.className.includes("statToast--delta"));
      return [];
    },
    createTreeWalker() { return { nextNode() { return null; } }; }
  };

  const window = {
    Game: {
      Data: {
        UI_PROFILE: "millennial",
        getUiProfile() { return this.UI_PROFILE; },
        normalizeUiProfile(value) { return value || "millennial"; },
        TEXTS: {}, START_SCREEN_PROFILE_TEXTS: {},
        setUiProfile(value) { this.UI_PROFILE = value; },
        t() { return "События"; }
      },
      UI: {},
      System: {
        profileText(_key, fallback) { return String(fallback || ""); },
        say(_kind, _code, ctx) { return String(ctx || ""); },
        deliveryPolicy(_kind, _code, ctx) { return { toast: true, statKind: "points", text: String(ctx || "") }; },
        deliver() {}
      },
      Util: { parseInteger(value, fallback) { const n = Number(value); return Number.isSafeInteger(n) ? n : fallback; } },
      __DEV: {}
    },
    innerWidth: 320,
    innerHeight: 500,
    visualViewport: {
      offsetLeft: 0, offsetTop: 0, width: 320, height: 500,
      addEventListener(type, fn) { (viewportListeners[type] ||= []).push(fn); }
    },
    sessionStorage: { getItem() { return null; }, setItem() {} },
    getComputedStyle(node) {
      return { display: node.style.display || "block", visibility: node.style.visibility || "visible", opacity: node.style.opacity || "1" };
    },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    requestAnimationFrame(fn) { frames.push(fn); return frames.length; }
  };

  class MutationObserver {
    constructor(fn) { this.fn = fn; this.observations = []; this.calls = 0; this.disconnected = false; observers.push(this); }
    observe(target, options = {}) { this.disconnected = false; this.observations.push({ target, options }); }
    disconnect() { this.disconnected = true; this.observations = []; }
  }
  const resizeObservers = [];
  class ResizeObserver {
    constructor(fn) { this.fn = fn; this.targets = new Set(); resizeObservers.push(this); }
    observe(target) { this.targets.add(target); }
    unobserve(target) { this.targets.delete(target); }
    disconnect() { this.targets.clear(); }
  }
  const context = {
    window, document: doc, MutationObserver, ResizeObserver, NodeFilter: { SHOW_TEXT: 4 },
    console: { warn() {}, error() {} },
    setTimeout(fn, delay = 0) { const timer = { fn, delay, cleared: false }; timers.push(timer); return timer; },
    clearTimeout(timer) { if (timer) timer.cleared = true; },
    setInterval(fn, delay) { const timer = { fn, delay, interval: true }; timers.push(timer); return timer; },
    clearInterval() {},
    queueMicrotask(fn) { microtasks.push(fn); },
    Date, Math, Number, String, Object, Array, Set, Map, RegExp, JSON
  };
  vm.runInNewContext(source, context, { filename: sourcePath });

  function advanceTimers(maxDelay = Infinity) {
    let ran = true;
    while (ran) {
      ran = false;
      const index = timers.findIndex((timer) => !timer.cleared && !timer.interval && timer.delay <= maxDelay);
      if (index >= 0) {
        const [timer] = timers.splice(index, 1);
        timer.cleared = true;
        timer.fn();
        while (microtasks.length) microtasks.shift()();
        ran = true;
      }
    }
  }
  function isWithin(target, root) {
    for (let node = target; node; node = node.parentElement) if (node === root) return true;
    return false;
  }
  function dispatchMutation(target, type, attributeName, removedNodes = []) {
    observers.forEach((observer) => {
      const matched = observer.observations.some(({ target: root, options }) => {
        const direct = target === root;
        if (!direct && !(options.subtree && isWithin(target, root))) return false;
        if (type === "attributes" && !options.attributes) return false;
        if (type === "childList" && !options.childList) return false;
        if (type === "characterData" && !options.characterData) return false;
        if (type === "attributes" && options.attributeFilter && !options.attributeFilter.includes(attributeName)) return false;
        return true;
      });
      if (matched) {
        const deliver = () => {
          if (observer.disconnected) return;
          observer.calls += 1;
          observer.fn([{ target, type, attributeName, removedNodes: removedNodes || [] }]);
        };
        if (target === body && type === "childList" && removedNodes.length) microtasks.push(deliver);
        else deliver();
      }
    });
  }
  function mutate(target = app, type = "childList", attributeName) {
    dispatchMutation(target, type, attributeName);
  }
  function focus() {
    app.attributes["data-chat-focus"] = "true";
    dispatchMutation(app, "attributes", "data-chat-focus");
    runFrames();
  }
  function attributeChange(target, attributeName) {
    dispatchMutation(target, "attributes", attributeName);
    runFrames();
  }
  function resizeAnchor(target) {
    resizeObservers.filter((observer) => observer.targets.has(target)).forEach((observer) => observer.fn([{ target }]));
    runFrames();
  }
  function resizeElement(target) {
    resizeObservers.filter((observer) => observer.targets.has(target)).forEach((observer) => observer.fn([{ target }]));
    runFrames();
  }
  function runMicrotasks() { while (microtasks.length) microtasks.shift()(); }
  function runFrames() {
    while (frames.length) frames.shift()(0);
  }
  function load() { (listeners.load || []).forEach((fn) => fn()); }
  function resize() {
    (listeners.resize || []).forEach((fn) => fn());
    (viewportListeners.resize || []).forEach((fn) => fn());
    runFrames();
  }
  function queueScroll() {
    (listeners.scroll || []).forEach((fn) => fn());
    (viewportListeners.scroll || []).forEach((fn) => fn());
  }
  function scroll() { queueScroll(); runFrames(); }
  function anchor(id, rect, options = {}) {
    const node = new Element(id);
    node.rect = { ...rect };
    node.hidden = !!options.hidden;
    node.parentElement = app;
    if (options.display) node.style.display = options.display;
    nodes.set(id, node);
    return node;
  }
  function chip(kind, rect) {
    const node = new Element(`chip-${kind}`);
    node.rect = { ...rect };
    node.parentElement = app;
    chips.set(kind, node);
    return node;
  }
  return { window, nodes, chips, anchor, chip, advanceTimers, mutate, resize, queueScroll, scroll, focus, load, attributeChange, resizeAnchor, resizeElement, runFrames, runMicrotasks, pendingFrames: () => frames.length, pendingMicrotasks: () => microtasks.length, observers, resizeObservers, app, body };
}

function delta(env, id) { return env.nodes.get(`stage6DeltaToast_${id}`); }
function toastResizeObserver(env) {
  return env.resizeObservers.find((observer) => observer.targets.has(env.nodes.get("chatLog")));
}
function activeToastRemovalObserver(env) {
  return env.observers.find((observer) => observer.observations.some((entry) => entry.target === env.body));
}
function flush(env) { env.advanceTimers(90); }
function inside(rect, left, top, right, bottom) {
  assert.ok(rect.left >= left && rect.top >= top && rect.right <= right && rect.bottom <= bottom, JSON.stringify(rect));
}

// Existing profile/startup smoke remains healthy before any notification is emitted.
{
  const env = boot();
  assert.equal(env.window.Game.__DEV.smokeStage6FinalVisualToneRepairOnce().ok, true);
}

// Original public APIs keep independent per-stat state, amounts, classes and dismissal.
{
  const env = boot();
  const balance = env.anchor("balance", { left: 0, top: 8, width: 320, height: 36 });
  env.anchor("topBar", { left: 0, top: 0, width: 320, height: 44 });
  const pointsChip = env.chip("points", { left: 20, top: 10, width: 70, height: 24 });
  const repChip = env.chip("rep", { left: 110, top: 10, width: 70, height: 24 });

  env.window.Game.UI.showStatToast("points", "Вы получили +2 💰.");
  env.window.Game.UI.showStatToast("points", "Вы получили +2 💰.");
  env.window.Game.UI.emitStatDelta("rep", -1);
  flush(env);
  const points = delta(env, "points");
  const rep = delta(env, "rep");
  assert.ok(points && rep && points !== rep);
  assert.equal(points.className, "statToast statToast--delta statToast--stage6-delta");
  assert.equal(points.textContent, "Баланс: +4");
  assert.equal(rep.textContent, "Репутация: -1");
  assert.equal(points.style.left, "55px");
  assert.equal(points.style.top, "42px");
  assert.equal(rep.style.left, "145px");
  assert.equal(rep.style.top, "42px");
  assert.equal(env.nodes.has("stage6UnifiedStatToast"), false);

  // Hiding the ordinary profile row moves both active items into separate chat-stack slots.
  balance.hidden = true;
  env.nodes.get("topBar").style.display = "none";
  pointsChip.style.display = "none";
  repChip.style.display = "none";
  env.anchor("chatLog", { left: 20, top: 80, width: 280, height: 300 });
  env.focus();
  assert.equal(points.style.display, "block");
  assert.equal(rep.style.display, "block");
  const pointsRect = points.getBoundingClientRect();
  const repRect = rep.getBoundingClientRect();
  inside(pointsRect, 28, 88, 292, 372);
  inside(repRect, 28, 88, 292, 372);
  assert.ok(repRect.bottom + 8 <= pointsRect.top, "per-stat toasts must stack by measured height and gap");

  // A message remains a separate unified notification above the per-stat stack.
  env.window.Game.UI.showStatToast("wins", "Награда сохранена.");
  flush(env);
  const message = env.nodes.get("stage6UnifiedStatToast");
  assert.ok(message && message !== points && message !== rep);
  assert.ok(message.className.includes("statToast--stage6-unified"));
  assert.ok(message.textContent.includes("Награда сохранена."));
  inside(message.getBoundingClientRect(), 28, 88, 292, 372);
  assert.ok(message.getBoundingClientRect().bottom + 8 <= repRect.top, "unified message must stack by measured height and gap");

  // Focus exit restores the unchanged normal-mode coordinates.
  balance.hidden = false;
  env.nodes.get("topBar").style.display = "block";
  pointsChip.style.display = "block";
  repChip.style.display = "block";
  env.resize();
  assert.equal(points.style.left, "55px");
  assert.equal(points.style.top, "42px");

  // Dismiss points, then reflow; rep and message remain active while points stays gone.
  points.onclick({ stopPropagation() {} });
  balance.hidden = true;
  env.nodes.get("topBar").style.display = "none";
  pointsChip.style.display = "none";
  repChip.style.display = "none";
  env.focus();
  assert.equal(points.isConnected, false);
  assert.equal(rep.style.display, "block");
  assert.equal(message.style.display, "block");
  env.resize();
  assert.equal(points.isConnected, false);
  message.remove();
  env.resize();
  assert.equal(env.nodes.has("stage6UnifiedStatToast"), false);
}

// Profile-copy observation stays baseline-bounded; unrelated attributes do not trigger copy sync or toast layout.
{
  const env = boot();
  env.anchor("balance", { left: 0, top: 8, width: 320, height: 36 }, { hidden: true });
  env.anchor("topBar", { left: 0, top: 0, width: 320, height: 44 }, { display: "none" });
  const chip = env.chip("points", { left: 10, top: 10, width: 70, height: 24 });
  chip.style.display = "none";
  const chat = env.anchor("chatLog", { left: 20, top: 50, width: 280, height: 260 });
  env.window.Game.UI.emitStatDelta("points", 2);
  flush(env);

  const profileObserver = env.window.Game.__DEV.__stage6FinalPresentationV4Observer;
  const profileObservation = profileObserver.observations.find((entry) => entry.target === env.app);
  assert.ok(profileObservation);
  assert.equal(profileObservation.options.childList, true);
  assert.equal(profileObservation.options.subtree, true);
  assert.equal(profileObservation.options.characterData, true);
  assert.equal(profileObservation.options.attributes, undefined, "profile-copy observer must not scan attributes");
  assert.equal(profileObservation.options.attributeFilter, undefined);

  const unrelated = env.anchor("unrelated", { left: 0, top: 0, width: 10, height: 10 });
  env.attributeChange(unrelated, "class");
  env.attributeChange(unrelated, "style");
  env.attributeChange(unrelated, "hidden");
  assert.equal(env.pendingMicrotasks(), 0, "unrelated class/style/hidden changes must not queue profile copy sync");
  assert.equal(env.pendingFrames(), 0, "unrelated class/style/hidden changes must not queue toast layout");

  env.mutate(unrelated, "characterData");
  assert.equal(env.pendingMicrotasks(), 1, "baseline characterData observation should still queue profile copy sync");
  env.runMicrotasks();
  assert.equal(env.pendingFrames(), 0, "generic profile-copy sync must not reposition toasts");

  const toast = delta(env, "points");
  const before = toast.getBoundingClientRect();
  chat.rect.top += 24;
  env.focus();
  assert.equal(toast.getBoundingClientRect().top, before.top + 24, "focus-root attribute should reposition an active toast");
  const afterFocus = toast.getBoundingClientRect();
  chat.rect.left += 12;
  const layoutObserver = env.observers.find((observer) => observer.observations.some((entry) => entry.target === chat));
  assert.ok(layoutObserver, "toast observer should watch the actual chat anchor directly");
  env.attributeChange(chat, "style");
  assert.equal(toast.getBoundingClientRect().left, afterFocus.left + 12, "direct anchor visibility/style change should reposition");
  const callbackCount = layoutObserver.calls;
  chat.rect.top += 11;
  env.resizeAnchor(chat);
  assert.equal(toast.getBoundingClientRect().top, afterFocus.top + 11, "ResizeObserver should track real anchor geometry changes");
  assert.equal(layoutObserver.calls, callbackCount, "toast style writes must not recursively fire the anchor observer");
  assert.equal(env.pendingFrames(), 0, "reflow must not create another scheduled frame");
}

// Narrow chat wrapping is measured, all fallback toast kinds share one ordered stack, and scroll-only movement reflows once.
{
  const env = boot();
  const balance = env.anchor("balance", { left: 0, top: 8, width: 320, height: 36 }, { hidden: true });
  const topBar = env.anchor("topBar", { left: 0, top: 0, width: 320, height: 44 }, { display: "none" });
  const pointsChip = env.chip("points", { left: 10, top: 10, width: 70, height: 24 });
  const repChip = env.chip("rep", { left: 100, top: 10, width: 70, height: 24 });
  pointsChip.style.display = "none";
  repChip.style.display = "none";
  const chat = env.anchor("chatLog", { left: 40, top: 60, width: 110, height: 240 });
  env.window.Game.UI.showStatToast("points", "Вы получили +2 💰.");
  env.window.Game.UI.showStatToast("points", "Вы получили +2 💰.");
  env.window.Game.UI.emitStatDelta("rep", -1);
  env.window.Game.UI.showStatToast("wins", "Награда сохранена.");
  flush(env);

  const points = delta(env, "points");
  const rep = delta(env, "rep");
  const message = env.nodes.get("stage6UnifiedStatToast");
  assert.equal(points.textContent, "Баланс: +4", "identical successive amounts must still accumulate");
  assert.ok(points && rep && message);
  const pointsRect = points.getBoundingClientRect();
  const repRect = rep.getBoundingClientRect();
  const messageRect = message.getBoundingClientRect();
  assert.ok(repRect.height > 40, `narrow width should wrap a toast taller than 40px (got ${repRect.height})`);
  assert.ok(repRect.bottom + 8 <= pointsRect.top, "wrapped rep toast must not overlap points toast");
  assert.ok(messageRect.bottom + 8 <= repRect.top, "non-delta notice must not overlap the wrapped stat stack");
  inside(pointsRect, 48, 68, 142, 292);
  inside(repRect, 48, 68, 142, 292);
  inside(messageRect, 48, 68, 142, 292);

  // Simulate a scroll-only move: neither resize nor a profile mutation fires.
  const before = { ...message.getBoundingClientRect() };
  chat.rect.left += 15;
  chat.rect.top += 25;
  env.window.visualViewport.offsetLeft += 15;
  env.window.visualViewport.offsetTop += 25;
  env.queueScroll();
  assert.equal(env.pendingFrames(), 1, "window and visualViewport scroll should coalesce into one frame");
  env.runFrames();
  const after = message.getBoundingClientRect();
  assert.equal(after.left, before.left + 15);
  assert.equal(after.top, before.top + 25);
  assert.equal(points.style.display, "block");
  assert.equal(rep.style.display, "block");
  assert.equal(message.style.display, "block");
}

// A no-fit item reserves no space for later items and recovers when its measured height fits again.
{
  const env = boot();
  env.anchor("balance", { left: 0, top: 8, width: 320, height: 36 }, { hidden: true });
  env.anchor("topBar", { left: 0, top: 0, width: 320, height: 44 }, { display: "none" });
  const pointsChip = env.chip("points", { left: 10, top: 10, width: 70, height: 24 });
  const repChip = env.chip("rep", { left: 100, top: 10, width: 70, height: 24 });
  pointsChip.style.display = "none";
  repChip.style.display = "none";
  const chat = env.anchor("chatLog", { left: 20, top: 40, width: 280, height: 220 });
  env.window.Game.UI.emitStatDelta("points", 2);
  env.window.Game.UI.emitStatDelta("rep", 1);
  flush(env);
  const points = delta(env, "points");
  const rep = delta(env, "rep");
  const safeBottom = chat.rect.top + chat.rect.height - 8;

  points.testHeight = 400;
  env.scroll();
  assert.equal(points.style.display, "none", "oversized toast must fail closed");
  assert.equal(rep.style.display, "block");
  assert.equal(rep.style.top, `${Math.round(safeBottom - rep.getBoundingClientRect().height)}px`, "no-fit toast must not reserve stack height");

  points.testHeight = null;
  env.scroll();
  assert.equal(points.style.display, "block", "active toast should recover when viewport space returns");
  assert.equal(rep.style.display, "block");
  assert.ok(rep.getBoundingClientRect().bottom + 8 <= points.getBoundingClientRect().top);
}

// Fullscreen placement uses the final visible height and reacts to a later real size change.
{
  const env = boot();
  env.window.innerWidth = 390;
  env.window.innerHeight = 844;
  env.window.visualViewport.width = 390;
  env.window.visualViewport.height = 844;
  env.anchor("balance", { left: 0, top: 8, width: 320, height: 36 }, { hidden: true });
  env.anchor("topBar", { left: 0, top: 0, width: 320, height: 44 }, { display: "none" });
  env.chip("points", { left: 10, top: 10, width: 70, height: 24 }).style.display = "none";
  env.chip("rep", { left: 100, top: 10, width: 70, height: 24 }).style.display = "none";
  env.anchor("chatLog", { left: 1, top: 67, width: 388, height: 707 });
  env.window.Game.UI.showStatToast("points", "Вы получили +2 💰.");
  env.window.Game.UI.emitStatDelta("rep", -1);
  const longNotice = "Важное длинное уведомление для игрока, которое переносится на несколько строк и должно оставаться выше интерактивных уведомлений.";
  env.window.Game.UI.showStatToast("wins", longNotice);
  flush(env);

  const points = delta(env, "points");
  const rep = delta(env, "rep");
  const unified = env.nodes.get("stage6UnifiedStatToast");
  assert.ok(points && rep && unified);
  unified.visibleHeightAfterPosition = 252;
  env.resizeElement(unified);
  let pointsRect = points.getBoundingClientRect();
  let repRect = rep.getBoundingClientRect();
  let unifiedRect = unified.getBoundingClientRect();
  assert.equal(unifiedRect.height, 252, "final rendered height may be taller than hidden preflight measurement");
  assert.ok(repRect.bottom + 8 <= pointsRect.top, "two independent fullscreen stat toasts must stay separated");
  assert.ok(unifiedRect.bottom + 8 <= repRect.top, "long unified notice must not overlap either stat toast");
  inside(pointsRect, 9, 75, 381, 766);
  inside(repRect, 9, 75, 381, 766);
  inside(unifiedRect, 9, 75, 381, 766);

  unified.visibleHeightAfterPosition = 300;
  env.resizeElement(unified);
  pointsRect = points.getBoundingClientRect();
  repRect = rep.getBoundingClientRect();
  unifiedRect = unified.getBoundingClientRect();
  assert.equal(unifiedRect.height, 300);
  assert.ok(unifiedRect.bottom + 8 <= repRect.top, "ResizeObserver reflow must reserve the latest visible height");
  assert.ok(repRect.bottom + 8 <= pointsRect.top);
  inside(unifiedRect, 9, 75, 381, 766);

  unified.visibleHeightAfterPosition = 700;
  env.resizeElement(unified);
  assert.equal(unified.style.display, "none", "a no-fit long notice must yield space to the stat hit targets");
  assert.equal(points.style.display, "block");
  assert.equal(rep.style.display, "block");
  assert.ok(rep.getBoundingClientRect().bottom <= points.getBoundingClientRect().top);
}

// Toast ResizeObserver and direct-child removal observers stay bounded through dismissal and reactivation.
{
  const env = boot();
  env.anchor("balance", { left: 0, top: 8, width: 320, height: 36 }, { hidden: true });
  env.anchor("topBar", { left: 0, top: 0, width: 320, height: 44 }, { display: "none" });
  env.anchor("chatLog", { left: 0, top: 50, width: 320, height: 400 });
  let resizeObserver = null;
  let anchorTargetCount = 0;
  let lastRemovalObserver = null;

  for (let i = 0; i < 20; i += 1) {
    env.window.Game.UI.emitStatDelta("points", 1);
    flush(env);
    const toast = delta(env, "points");
    if (i === 0) {
      resizeObserver = toastResizeObserver(env);
      assert.ok(resizeObserver);
      anchorTargetCount = resizeObserver.targets.size - 1;
    }
    assert.ok(toast && resizeObserver.targets.has(toast), "active fallback toast should be observed");
    const removalObserver = activeToastRemovalObserver(env);
    assert.ok(removalObserver, "the cleanup observer should exist only while a toast is tracked");
    assert.equal(JSON.stringify(removalObserver.observations.at(-1).options), "{\"childList\":true}", "cleanup observes only direct child additions/removals");
    if (lastRemovalObserver) assert.notEqual(removalObserver, lastRemovalObserver, "a future toast safely creates a fresh cleanup observer");

    if (i === 0) {
      const calls = removalObserver.calls;
      const child = { parentElement: null, isConnected: false, id: "nested" };
      toast.appendChild(child);
      env.mutate(toast, "childList");
      env.attributeChange(toast, "style");
      assert.equal(removalObserver.calls, calls, "unrelated descendant and attribute mutations must be ignored");
    }

    toast.onclick({ stopPropagation() {} });
    assert.equal(resizeObserver.targets.has(toast), false, "dismissal must immediately unobserve the toast");
    assert.equal(activeToastRemovalObserver(env), undefined, "the last active dismissal must disconnect the removal observer");
    env.resize();
    assert.equal(env.nodes.has("stage6DeltaToast_points"), false, "a later layout event must not revive a dismissed toast");
    assert.equal(resizeObserver.targets.size, anchorTargetCount, "detached toast targets must not accumulate");
    lastRemovalObserver = removalObserver;
  }

  env.window.Game.UI.emitStatDelta("rep", 1);
  flush(env);
  const removed = delta(env, "rep");
  const removalObserver = activeToastRemovalObserver(env);
  assert.ok(resizeObserver.targets.has(removed));
  removed.remove();
  assert.ok(resizeObserver.targets.has(removed), "external removal cleanup is delivered asynchronously");
  assert.ok(activeToastRemovalObserver(env), "the cleanup observer remains until delivery");
  env.runMicrotasks();
  assert.equal(resizeObserver.targets.has(removed), false, "delivery must release a disconnected toast target");
  assert.equal(activeToastRemovalObserver(env), undefined, "the cleanup observer stops when its tracked set empties");
  assert.equal(removalObserver.calls, 1);
  env.resize();
  assert.equal(env.nodes.has("stage6DeltaToast_rep"), false, "external removal must not resurrect an old notice");

  env.window.Game.UI.emitStatDelta("rep", 2);
  flush(env);
  const replacement = delta(env, "rep");
  assert.ok(replacement && resizeObserver.targets.has(replacement));
  assert.ok(activeToastRemovalObserver(env), "the next toast safely starts a fresh cleanup observer");
  assert.notEqual(activeToastRemovalObserver(env), removalObserver);
  replacement.onclick({ stopPropagation() {} });
  assert.equal(activeToastRemovalObserver(env), undefined);
  assert.equal(resizeObserver.targets.size, anchorTargetCount);
}

// Unified and named fallback notices also retire direct-child cleanup observation when dismissed.
{
  const env = boot();
  env.anchor("balance", { left: 0, top: 8, width: 320, height: 36 }, { hidden: true });
  env.anchor("topBar", { left: 0, top: 0, width: 320, height: 44 }, { display: "none" });
  env.anchor("chatLog", { left: 0, top: 50, width: 320, height: 400 });
  const chip = env.chip("points", { left: 20, top: 10, width: 70, height: 24 });
  chip.style.display = "none";
  env.load();
  env.window.Game.UI.showStatToast("wins", "Уведомление для проверки очистки.");
  flush(env);
  const unified = env.nodes.get("stage6UnifiedStatToast");
  const resizeObserver = toastResizeObserver(env);
  const anchorTargetCount = resizeObserver.targets.size - 1;
  assert.ok(unified && resizeObserver.targets.has(unified));
  const unifiedRemovalObserver = activeToastRemovalObserver(env);
  assert.ok(unifiedRemovalObserver);
  unified.onclick();
  assert.equal(resizeObserver.targets.has(unified), false, "unified dismissal must unobserve its node");
  assert.equal(activeToastRemovalObserver(env), undefined);
  env.resize();
  assert.equal(unified.style.display, "none");
  assert.equal(resizeObserver.targets.size, anchorTargetCount);

  chip.handlers.click[0]();
  const named = env.nodes.get("stage6DeltaNameToast_points");
  assert.ok(named && resizeObserver.targets.has(named), "named fallback toast should be observed while active");
  const namedRemovalObserver = activeToastRemovalObserver(env);
  assert.ok(namedRemovalObserver && namedRemovalObserver !== unifiedRemovalObserver);
  named.onclick();
  assert.equal(resizeObserver.targets.has(named), false, "named dismissal must unobserve its node");
  assert.equal(activeToastRemovalObserver(env), undefined);
  env.resize();
  assert.equal(env.nodes.has("stage6DeltaNameToast_points"), false);
  assert.equal(resizeObserver.targets.size, anchorTargetCount);
}

// Missing/zero chat geometry hides active stat toasts; valid geometry recovers them.
{
  const env = boot();
  const chip = env.chip("points", { left: 0, top: 0, width: 0, height: 0 });
  chip.style.display = "none";
  env.window.Game.UI.showStatToast("points", "Вы получили +3 💰.");
  flush(env);
  const toast = delta(env, "points");
  assert.ok(toast);
  assert.equal(toast.style.display, "none");

  const zero = env.anchor("chatLog", { left: 0, top: 0, width: 0, height: 0 });
  zero.style.display = "none";
  env.resize();
  assert.equal(toast.style.display, "none");

  zero.style.display = "block";
  zero.rect = { left: 0, top: 0, width: 20, height: 20 };
  env.attributeChange(zero, "style");
  assert.equal(toast.style.display, "none");

  zero.rect = { left: 40, top: 60, width: 260, height: 380 };
  env.window.visualViewport.offsetLeft = 40;
  env.window.visualViewport.offsetTop = 20;
  env.window.visualViewport.width = 280;
  env.window.visualViewport.height = 400;
  env.resize();
  assert.equal(toast.style.display, "block");
  inside(toast.getBoundingClientRect(), 48, 68, 312, 412);

  // Removal represents an expired toast: later layout updates cannot recreate its old content.
  toast.remove();
  env.resize();
  assert.equal(env.nodes.has("stage6DeltaToast_points"), false);
}

console.log("R591 bounded removal observer and R588/R585 toast scenarios passed");
