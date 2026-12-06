import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

const root = path.resolve(new URL("..", import.meta.url).pathname);
const docsPath = path.join(root, "docs/ui/ui-profile-visual-tone-repair.js");
const mirrorPath = path.join(root, "AsyncScene/Web/ui/ui-profile-visual-tone-repair.js");
const source = fs.readFileSync(docsPath, "utf8");
const mirror = fs.readFileSync(mirrorPath, "utf8");
assert.equal(source, mirror, "the two shipped mirrors must stay byte-identical");

function between(start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, "source extraction markers must exist: " + start);
  return source.slice(from, to);
}

const productionFunctions = [
  between("  function visibleLayoutRect(node) {", "\n  let toastLayoutMutationObserver = null;"),
  between("  function renderedToastSize(el) {", "\n  function hasActiveToastLayout() {"),
  between("  function repositionToastStack() {", "\n  function ensureUnifiedToast() {"),
].join("\n\n");

class FakeElement {
  constructor(id, rect, toast = false) {
    this.id = id;
    this.rect = rect;
    this.isToast = toast;
    this.style = { display: "block", visibility: "visible", opacity: "1" };
    this.hidden = false;
    this.isConnected = true;
    this.textContent = "Уведомление";
    this.dataset = {};
    this.width = 180;
    this.height = 34;
  }
  getBoundingClientRect() {
    if (!this.isToast) {
      return { ...this.rect, right: this.rect.left + this.rect.width, bottom: this.rect.top + this.rect.height };
    }
    const cap = Number.parseFloat(this.style.maxWidth) || this.width;
    const width = Math.min(this.width, cap);
    const leftValue = Number.parseFloat(this.style.left) || 0;
    const left = this.style.transform === "translateX(-50%)" ? leftValue - width / 2 : leftValue;
    const top = Number.parseFloat(this.style.top) || 0;
    return { left, top, width, height: this.height, right: left + width, bottom: top + this.height };
  }
  get offsetWidth() { return this.getBoundingClientRect().width; }
  get offsetHeight() { return this.getBoundingClientRect().height; }
  get scrollWidth() { return this.getBoundingClientRect().width; }
  get scrollHeight() { return this.getBoundingClientRect().height; }
}

function makeLayout({ expanded, viewportHeight, chatTop, chatBottom, anchorTop, withExistingDelta = false }) {
  const toast = new FakeElement("stage6UnifiedStatToast", null, true);
  const delta = new FakeElement("stage6DeltaToast_points", null, true);
  const app = {
    style: {}, hidden: false,
    hasAttribute(name) { return name === "data-chat-focus" && expanded; },
  };
  const nodes = new Map([
    ["app", app],
    ["chatLog", new FakeElement("chatLog", { left: 0, top: chatTop, width: 320, height: chatBottom - chatTop })],
    ["topBar", new FakeElement("topBar", { left: 0, top: anchorTop, width: 320, height: 26 })],
    ["stage6UnifiedStatToast", toast],
    ["stage6DeltaToast_points", delta],
    ["chatInputRow", new FakeElement("chatInputRow", { left: 0, top: chatBottom, width: 320, height: 48 })],
  ]);
  const context = {
    Number, Math, Set, Array,
    STAT_KINDS: withExistingDelta ? ["points"] : [],
    deltaToastStates: withExistingDelta ? { points: { total: 1, el: delta } } : {},
    toastState: { el: toast },
    document: {
      documentElement: { clientWidth: 320, clientHeight: viewportHeight },
      getElementById(id) { return nodes.get(id) || null; },
    },
    window: {
      innerWidth: 320,
      innerHeight: viewportHeight,
      visualViewport: { offsetLeft: 0, offsetTop: 0, width: 320, height: viewportHeight },
      getComputedStyle(node) {
        return { display: node.style?.display || "block", visibility: node.style?.visibility || "visible", opacity: node.style?.opacity || "1" };
      },
    },
    pruneDisconnectedToastElements() {},
    hasActiveToastLayout() { return true; },
    syncToastRemovalTracking() {},
    observeRelevantToastAnchors() {},
    observeToastElements() {},
    deltaAnchor() { return null; },
    hasVisibleToastState() { return true; },
  };
  vm.runInNewContext(productionFunctions + "\nthis.run = repositionToastStack;", context);
  return { context, toast, delta, input: nodes.get("chatInputRow"), chatLog: nodes.get("chatLog") };
}

function rect(node) { return node.getBoundingClientRect(); }

test("expanded mobile chat falls back for a top anchor outside safe bounds and keeps stack/input clear", () => {
  const layout = makeLayout({ expanded: true, viewportHeight: 220, chatTop: 30, chatBottom: 220, anchorTop: 178, withExistingDelta: true });
  assert.equal(layout.context.run(), true);
  const safeTop = 38;
  const safeBottom = 212;
  const deltaRect = rect(layout.delta);
  const toastRect = rect(layout.toast);
  assert.equal(layout.delta.style.top, "178px", "existing fallback items retain their lower-first stack order");
  assert.equal(layout.toast.style.top, "136px", "out-of-bounds unified toast moves through the existing stack fallback");
  assert.ok(toastRect.top >= safeTop && toastRect.bottom <= safeBottom);
  assert.ok(toastRect.bottom + 8 <= deltaRect.top, "unified toast remains above the existing delta toast");
  assert.ok(toastRect.bottom < rect(layout.input).top, "toast stays above the input row");
});

test("expanded mobile chat keeps an in-bounds anchor at a normal tall viewport", () => {
  const layout = makeLayout({ expanded: true, viewportHeight: 800, chatTop: 30, chatBottom: 700, anchorTop: 60 });
  assert.equal(layout.context.run(), true);
  assert.equal(layout.toast.style.top, "94px", "a safe balance/topBar anchor remains in its original position");
});

test("non-expanded desktop/split layout preserves a safe top anchor", () => {
  const layout = makeLayout({ expanded: false, viewportHeight: 800, chatTop: 30, chatBottom: 700, anchorTop: 60 });
  assert.equal(layout.context.run(), true);
  assert.equal(layout.toast.style.top, "94px", "desktop/split anchor placement remains unchanged");
});

test("non-expanded layout does not apply the mobile expanded-chat bounds rule", () => {
  const layout = makeLayout({ expanded: false, viewportHeight: 220, chatTop: 30, chatBottom: 220, anchorTop: 178 });
  assert.equal(layout.context.run(), true);
  assert.equal(layout.toast.style.top, "212px", "non-fullscreen anchor placement remains unchanged");
  assert.ok(rect(layout.toast).bottom > 212);
});
