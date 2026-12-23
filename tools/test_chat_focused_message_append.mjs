import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const webSource = fs.readFileSync("AsyncScene/Web/ui/ui-chat.js", "utf8");
const docsSource = fs.readFileSync("docs/ui/ui-chat.js", "utf8");

class FakeElement {
  constructor(tagName) {
    this.tagName = String(tagName).toUpperCase();
    this.className = "";
    this.dataset = {};
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.listeners = {};
    this.scrollTop = 0;
    this.clientHeight = 100;
    this._innerHTML = "";
    this._textContent = "";
    this.classList = {
      contains: name => this.className.split(/\\s+/).includes(name),
      add: (...names) => {
        const all = new Set(this.className.split(/\\s+/).filter(Boolean));
        names.forEach(name => all.add(name));
        this.className = [...all].join(" ");
      },
      remove: (...names) => {
        const removed = new Set(names);
        this.className = this.className.split(/\\s+/).filter(name => name && !removed.has(name)).join(" ");
      },
      toggle: (name, force) => {
        const shouldAdd = force === undefined ? !this.classList.contains(name) : !!force;
        this.classList[shouldAdd ? "add" : "remove"](name);
        return shouldAdd;
      },
    };
  }
  get scrollHeight() { return this.children.length * 100; }
  get innerHTML() { return this._innerHTML; }
  set innerHTML(value) {
    this._innerHTML = String(value);
    for (const child of this.children) child.parentNode = null;
    this.children = [];
  }
  get textContent() { return this._textContent; }
  set textContent(value) { this._textContent = String(value); }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    this.children.push(child);
    child.parentNode = this;
    return child;
  }
  insertBefore(child, before) {
    if (child.parentNode) child.parentNode.removeChild(child);
    const index = before == null ? -1 : this.children.indexOf(before);
    if (index < 0) this.children.push(child);
    else this.children.splice(index, 0, child);
    child.parentNode = this;
    return child;
  }
  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    child.parentNode = null;
    return child;
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(target) {
    if (this === target) return true;
    return this.children.some(child => child.contains(target));
  }
  addEventListener(type, listener) {
    (this.listeners[type] ||= []).push(listener);
  }
}

function makeMessage(id, text = id, extra = {}) {
  return {id, speakerId: "player-1", name: "Player", text, t: "12:00", ...extra};
}

function makeRig(initialMessages = []) {
  const chatLog = new FakeElement("div");
  chatLog.id = "chatLog";
  const document = {
    activeElement: null,
    body: new FakeElement("body"),
    createElement: tag => new FakeElement(tag),
    getElementById: id => id === "chatLog" ? chatLog : null,
    addEventListener() {},
  };
  const state = {chat: [...initialMessages], battles: [], players: {}, me: {name: "Viewer"}};
  const opened = [];
  let pointerHeld = false;
  const UI = {
    S: state,
    $: id => id === "chatLog" ? chatLog : null,
    escapeHtml: value => String(value ?? ""),
    nameHTMLWithPill: value => String(value ?? ""),
    isDevBalanceEnabled: () => true,
    isLocalDuelPointerHeld: () => pointerHeld || document.activeElement?.classList.contains("localDraftPhraseEditor") === true,
    openDMBySpeakerId: id => opened.push(id),
    openDMByName: name => opened.push(name),
    requestRenderAll() {},
  };
  const Game = {UI, __S: state, Data: {t: key => key}};
  vm.runInNewContext(webSource, {
    window: {Game},
    document,
    setTimeout: () => 0,
    clearTimeout() {},
    console,
  });
  return {
    chatLog,
    document,
    state,
    UI,
    opened,
    setPointerHeld(value) { pointerHeld = value; },
  };
}

function attachEditor(rig) {
  const host = new FakeElement("section");
  host.className = "inlineNpcChatDuel";
  host.dataset.inlineNpcDuel = "battle-one";
  const editor = new FakeElement("textarea");
  editor.className = "localDraftPhraseEditor";
  editor.selectionStart = 2;
  editor.selectionEnd = 6;
  editor.selectionDirection = "forward";
  host.appendChild(editor);
  rig.chatLog.appendChild(host);
  rig.document.activeElement = editor;
  return {host, editor};
}

function bubbleIds(root) {
  return root.children
    .filter(node => node.classList.contains("bubble"))
    .map(node => String(node.dataset.msgId));
}

test("Web and docs ui-chat mirrors stay byte-identical", () => {
  assert.equal(webSource, docsSource);
});

test("one ordinary append is idempotent and preserves editor, host, scroll, root state, and click routing", () => {
  const rig = makeRig([makeMessage("old")]);
  rig.UI.renderChatSmart();
  const root = rig.chatLog;
  root.classList.add("collapsed");
  const {host, editor} = attachEditor(rig);
  const notice = new FakeElement("a");
  notice.className = "inlineDuelNotice";
  root.appendChild(notice);
  root.scrollTop = 200;
  editor.value = "typed draft text";
  editor.selectionStart = 3;
  editor.selectionEnd = 8;
  editor.selectionDirection = "backward";

  rig.state.chat.push(makeMessage("new"));
  rig.UI.renderChatSmart();

  assert.equal(rig.chatLog, root);
  assert.equal(root.classList.contains("collapsed"), true);
  assert.deepEqual(bubbleIds(root), ["old", "new"]);
  assert.equal(root.children.indexOf(host) < root.children.indexOf(root.children.find(n => n.dataset.msgId === "new")), true);
  assert.equal(root.children.at(-1), notice);
  assert.equal(rig.document.activeElement, editor);
  assert.equal(editor.parentNode, host);
  assert.equal(editor.value, "typed draft text");
  assert.equal(editor.selectionStart, 3);
  assert.equal(editor.selectionEnd, 8);
  assert.equal(editor.selectionDirection, "backward");
  assert.equal(root.scrollTop, 200, "keep the active inline duel still even at the bottom (#547)");

  const afterFirstAppend = root.children.slice();
  rig.UI.renderChatSmart();
  assert.deepEqual(root.children, afterFirstAppend);
  assert.deepEqual(bubbleIds(root), ["old", "new"]);

  root.children.find(node => node.dataset.msgId === "new").onclick({
    preventDefault() {},
    stopPropagation() {},
  });
  assert.deepEqual(rig.opened, ["player-1"]);
});

test("ordinary chat follows the bottom while signed controls stay above new messages", () => {
  const rig = makeRig([makeMessage("old")]);
  const root = rig.chatLog;
  rig.UI.renderChatSmart();
  const participant = new FakeElement("div");
  const spectator = new FakeElement("div");
  participant.id = "socialBattlesBlock";
  spectator.id = "socialSpectatorRoot";
  root.appendChild(participant);
  root.appendChild(spectator);
  root.scrollTop = root.scrollHeight - root.clientHeight;
  rig.state.chat.push(makeMessage("new"));
  for (let i = 0; i < 2; i++) {
    rig.UI.renderChatSmart();
    assert.equal(root.scrollTop, root.scrollHeight, "follow the bottom only when already at the bottom");
    assert.deepEqual(bubbleIds(root), ["old", "new"]);
    assert.equal(root.children[1], participant);
    assert.equal(root.children[2], spectator);
    assert.equal(rig.state.chat.length, 2);
  }
  rig.state.chat.shift();
  rig.UI.renderChatSmart();
  assert.equal(root.children[0], participant);
  assert.equal(root.children[1], spectator);
  assert.deepEqual(bubbleIds(root), ["new"]);
});

test("two missing messages append in state order without moving the user's scroll position", () => {
  const rig = makeRig([makeMessage("old")]);
  rig.UI.renderChatSmart();
  const {host, editor} = attachEditor(rig);
  rig.chatLog.classList.add("expanded");
  rig.chatLog.clientHeight = 40;
  rig.chatLog.scrollTop = 12;

  rig.state.chat.push(makeMessage("second"), makeMessage("third"));
  rig.UI.renderChatSmart();

  assert.deepEqual(bubbleIds(rig.chatLog), ["old", "second", "third"]);
  assert.equal(rig.chatLog.scrollTop, 12);
  assert.equal(rig.chatLog.classList.contains("expanded"), true);
  assert.equal(rig.chatLog.children.includes(host), true);
  assert.equal(rig.document.activeElement, editor);
});

test("baseline tag guard rejected ambient NPC producer; focused path appends it once before normal chat", () => {
  const ambient = makeMessage("ambient-1", "ambient line", {
    speakerId: "npc-1",
    sourceTag: "ambient_npc_chat",
  });
  // The previous focused predicate ended with !message.sourceTag and rejected this producer shape.
  assert.equal(!ambient.sourceTag, false);

  const rig = makeRig([makeMessage("old")]);
  rig.UI.renderChatSmart();
  const {host, editor} = attachEditor(rig);
  editor.selectionStart = 4;
  editor.selectionEnd = 9;
  editor.selectionDirection = "backward";

  rig.state.chat.push(ambient, makeMessage("normal-after-ambient"));
  rig.UI.renderChatSmart();

  assert.deepEqual(bubbleIds(rig.chatLog), ["old", "ambient-1", "normal-after-ambient"]);
  assert.equal(rig.chatLog.children.indexOf(host) < rig.chatLog.children.findIndex(node => node.dataset.msgId === "ambient-1"), true);
  assert.equal(rig.document.activeElement, editor);
  assert.equal(editor.selectionStart, 4);
  assert.equal(editor.selectionEnd, 9);
  assert.equal(editor.selectionDirection, "backward");

  const afterAppend = rig.chatLog.children.slice();
  rig.UI.renderChatSmart();
  assert.deepEqual(rig.chatLog.children, afterAppend);
  assert.deepEqual(bubbleIds(rig.chatLog), ["old", "ambient-1", "normal-after-ambient"]);
});

test("unknown source tags and events stay deferred during focused append", () => {
  const unknown = makeRig([makeMessage("old")]);
  unknown.UI.renderChatSmart();
  const {editor: unknownEditor} = attachEditor(unknown);
  unknownEditor.selectionStart = 3;
  unknownEditor.selectionEnd = 7;
  unknown.state.chat.push(makeMessage("unknown", "unknown", {sourceTag: "future_event_tag"}));
  unknown.UI.renderChatSmart();
  assert.deepEqual(bubbleIds(unknown.chatLog), ["old"]);
  assert.equal(unknown.document.activeElement, unknownEditor);
  assert.equal(unknownEditor.selectionStart, 3);
  assert.equal(unknownEditor.selectionEnd, 7);

  const event = makeRig([makeMessage("old")]);
  event.UI.renderChatSmart();
  const {editor: eventEditor} = attachEditor(event);
  event.state.chat.push(makeMessage("event", "event", {
    eventId: "event-1",
    sourceTag: "ambient_npc_chat",
  }));
  event.UI.renderChatSmart();
  assert.deepEqual(bubbleIds(event.chatLog), ["old"]);
  assert.equal(event.document.activeElement, eventEditor);
});

test("pointer hold without the active phrase editor does not incrementally append", () => {
  const rig = makeRig([makeMessage("old")]);
  rig.UI.renderChatSmart();
  rig.setPointerHeld(true);
  rig.state.chat.push(makeMessage("later"));
  rig.UI.renderChatSmart();

  assert.deepEqual(bubbleIds(rig.chatLog), ["old"]);
});

test("mixed ordinary and system/event suffix fails safe without a partial append", () => {
  const rig = makeRig([makeMessage("old")]);
  rig.UI.renderChatSmart();
  const {editor} = attachEditor(rig);
  rig.state.chat.push(makeMessage("ordinary"), makeMessage("event", "event", {eventId: "event-1"}));

  rig.UI.renderChatSmart();

  assert.deepEqual(bubbleIds(rig.chatLog), ["old"]);
  assert.equal(rig.document.activeElement, editor);
});

test("unknown tail order and repeated message keys fail safe", () => {
  const outOfOrder = makeRig([makeMessage("first"), makeMessage("second")]);
  outOfOrder.UI.renderChatSmart();
  attachEditor(outOfOrder);
  const first = outOfOrder.chatLog.children.find(node => node.dataset.msgId === "first");
  const second = outOfOrder.chatLog.children.find(node => node.dataset.msgId === "second");
  const host = outOfOrder.chatLog.children.find(node => node.classList.contains("inlineNpcChatDuel"));
  outOfOrder.chatLog.children = [second, first, host];
  outOfOrder.state.chat.push(makeMessage("third"));
  outOfOrder.UI.renderChatSmart();
  assert.deepEqual(bubbleIds(outOfOrder.chatLog), ["second", "first"]);

  const repeated = makeRig([makeMessage("same")]);
  repeated.UI.renderChatSmart();
  attachEditor(repeated);
  repeated.state.chat.push(makeMessage("same"));
  repeated.UI.renderChatSmart();
  assert.deepEqual(bubbleIds(repeated.chatLog), ["same"]);
});
