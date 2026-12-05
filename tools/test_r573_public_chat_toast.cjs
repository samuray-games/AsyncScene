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
  const observers = [];
  const viewportListeners = Object.create(null);

  class Element {
    constructor(id = "") {
      this.id = id;
      this.className = "";
      this.dataset = {};
      this.style = {};
      this.hidden = false;
      this.textContent = "";
      this.children = [];
      this.attributes = {};
      this.rect = { left: 0, top: 0, width: 0, height: 0 };
    }
    appendChild(child) {
      this.children.push(child);
      if (child.id) nodes.set(child.id, child);
      return child;
    }
    remove() { nodes.delete(this.id); }
    setAttribute(key, value) { this.attributes[key] = String(value); }
    querySelector() { return null; }
    querySelectorAll() { return []; }
    getBoundingClientRect() {
      if (this.id !== "stage6UnifiedStatToast") return { ...this.rect, right: this.rect.left + this.rect.width, bottom: this.rect.top + this.rect.height };
      const rawWidth = Math.max(90, this.textContent.length * 7 + 24);
      const cap = Number.parseFloat(this.style.maxWidth) || 1000;
      const width = Math.min(rawWidth, cap);
      const lines = Math.max(1, Math.ceil(rawWidth / Math.max(1, width)));
      const height = 34 * lines;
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
    createElement(tag) { return new Element(tag === "div" ? "" : tag); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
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
      width: 320,
      height: 500,
      addEventListener(type, fn) { (viewportListeners[type] ||= []).push(fn); }
    },
    sessionStorage: { getItem() { return null; }, setItem() {} },
    getComputedStyle(node) { return { display: node.style.display || "block", visibility: node.style.visibility || "visible" }; },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    requestAnimationFrame(fn) { return setTimeout(fn, 0); }
  };

  class MutationObserver {
    constructor(fn) { this.fn = fn; observers.push(this); }
    observe() {}
  }
  const context = {
    window, document: doc, MutationObserver, NodeFilter: { SHOW_TEXT: 4 },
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
  function mutate() {
    observers.forEach((observer) => observer.fn());
    while (microtasks.length) microtasks.shift()();
    advanceTimers(0);
  }
  function resize() { (listeners.resize || []).forEach((fn) => fn()); }
  function anchor(id, rect) {
    const node = new Element(id);
    node.rect = { ...rect };
    nodes.set(id, node);
    return node;
  }
  return { window, nodes, anchor, advanceTimers, mutate, resize, observers, viewportListeners };
}

function emitAndFlush(env, text = "Вы получили +2 💰.") {
  env.window.Game.UI.showStatToast("points", text);
  env.advanceTimers(90);
  return env.nodes.get("stage6UnifiedStatToast");
}

// Ordinary mode keeps the established balance-anchor coordinates exactly.
{
  const env = boot();
  env.anchor("balance", { left: 10, top: 10, width: 100, height: 32 });
  const toast = emitAndFlush(env);
  assert.equal(toast.style.display, "block");
  assert.equal(toast.style.left, "60px");
  assert.equal(toast.style.top, "50px");
}

// Focus mode hides the balance/top bar; the visible chat becomes the anchor.
{
  const env = boot();
  const balance = env.anchor("balance", { left: 0, top: 0, width: 100, height: 30 });
  const topbar = env.anchor("topBar", { left: 0, top: 0, width: 200, height: 30 });
  const toast = emitAndFlush(env);
  assert.equal(toast.style.display, "block");
  assert.equal(toast.style.left, "50px");
  balance.hidden = true;
  topbar.style.display = "none";
  env.anchor("chatLog", { left: 20, top: 80, width: 280, height: 300 });
  env.mutate();
  assert.equal(toast.style.display, "block");
  const rect = toast.getBoundingClientRect();
  assert.ok(rect.left >= 8 && rect.right <= 312);
  assert.ok(rect.top >= 88 && rect.bottom <= 372);

  // Leaving focus mode immediately restores the normal anchor without changing it.
  balance.hidden = false;
  balance.rect = { left: 12, top: 4, width: 96, height: 30 };
  env.resize();
  assert.equal(toast.style.left, "60px");
  assert.equal(toast.style.top, "42px");
}

// A missing/zero-sized chat anchor and an undersized viewport fail closed.
{
  const missing = boot();
  const hidden = missing.anchor("balance", { left: 0, top: 0, width: 80, height: 20 });
  hidden.hidden = true;
  assert.equal(emitAndFlush(missing).style.display, "none");

  const zero = boot();
  const zeroAnchor = zero.anchor("chatLog", { left: 0, top: 0, width: 0, height: 0 });
  zeroAnchor.style.display = "none";
  const zeroToast = emitAndFlush(zero);
  assert.equal(zeroToast.style.display, "none");

  const tiny = boot();
  tiny.anchor("chatLog", { left: 0, top: 0, width: 20, height: 20 });
  const tinyToast = emitAndFlush(tiny);
  assert.equal(tinyToast.style.display, "none");
}

// A hidden active toast returns when geometry becomes safe; dismissal clears it permanently.
{
  const env = boot();
  env.anchor("chatLog", { left: 0, top: 0, width: 0, height: 0 });
  const toast = emitAndFlush(env);
  assert.equal(toast.style.display, "none");
  env.nodes.get("chatLog").rect = { left: 10, top: 60, width: 300, height: 400 };
  env.mutate();
  assert.equal(toast.style.display, "block");
  toast.onclick();
  env.anchor("balance", { left: 10, top: 10, width: 100, height: 30 });
  env.resize();
  env.mutate();
  assert.equal(toast.style.display, "none");
}

console.log("R573 public chat stat-toast synthetic scenarios passed");
