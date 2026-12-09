import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const SOCIAL_DOCS = readFileSync(new URL("../docs/social/social-session.js", import.meta.url), "utf8");
const SOCIAL_WEB = readFileSync(new URL("../AsyncScene/Web/social/social-session.js", import.meta.url), "utf8");
const HANDOFF_DOCS = readFileSync(new URL("../docs/social/invited-session-handoff.js", import.meta.url), "utf8");
const HANDOFF_WEB = readFileSync(new URL("../AsyncScene/Web/social/invited-session-handoff.js", import.meta.url), "utf8");

class FakeTransaction {
  constructor(database, mode) {
    this.database = database;
    this.mode = mode;
    this.pendingReads = 0;
    this.writes = new Map();
    this.deletes = new Set();
    this.aborted = false;
    this.finished = false;
    this.error = null;
  }

  objectStore() {
    const tx = this;
    return {
      get(key) {
        const request = { result: undefined, onsuccess: null, onerror: null };
        tx.pendingReads += 1;
        setTimeout(() => {
          if (tx.aborted) return;
          request.result = tx.database.values.get(key);
          if (typeof request.onsuccess === "function") request.onsuccess();
          tx.pendingReads -= 1;
          if (tx.pendingReads === 0 && !tx.aborted) setTimeout(() => tx.complete(), 0);
        }, 0);
        return request;
      },
      put(value, key) {
        tx.writes.set(key, value);
        tx.deletes.delete(key);
      },
      delete(key) {
        tx.deletes.add(key);
        tx.writes.delete(key);
      }
    };
  }

  abort() {
    if (this.aborted || this.finished) return;
    this.aborted = true;
    setTimeout(() => {
      if (typeof this.onabort === "function") this.onabort();
    }, 0);
  }

  complete() {
    if (this.aborted || this.finished) return;
    this.finished = true;
    for (const key of this.deletes) this.database.values.delete(key);
    for (const [key, value] of this.writes) this.database.values.set(key, value);
    if (typeof this.oncomplete === "function") this.oncomplete();
  }
}

class FakeDatabase {
  constructor() {
    this.values = new Map();
    this.beforeNextWrite = null;
  }

  transaction(_storeName, mode) {
    if (mode === "readwrite" && this.beforeNextWrite) {
      const beforeWrite = this.beforeNextWrite;
      this.beforeNextWrite = null;
      beforeWrite();
    }
    return new FakeTransaction(this, mode);
  }

  close() {}
}

class FakeIndexedDB {
  constructor(database) {
    this.database = database;
  }

  open() {
    const request = { result: null, onsuccess: null, onerror: null, onupgradeneeded: null };
    setTimeout(() => {
      request.result = this.database;
      if (typeof request.onsuccess === "function") request.onsuccess();
    }, 0);
    return request;
  }
}

function makeHarness() {
  const database = new FakeDatabase();
  database.values.set("session", {
    sessionId: "session_existing_0123456789",
    apiOrigin: "https://vote.example"
  });
  database.values.set("sessionGeneration", 7);

  const sandbox = { URL, indexedDB: new FakeIndexedDB(database) };
  const context = vm.createContext(sandbox);
  context.window = context;
  vm.runInContext(SOCIAL_WEB, context);
  vm.runInContext(
    'Game.SocialConfig = Object.freeze({ read: () => ({ enabled: true, apiOrigin: "https://vote.example" }) });',
    context
  );
  vm.runInContext(HANDOFF_WEB, context);

  const state = { currentContext: Object.freeze({ player: "context-a" }), transportCalls: 0 };
  const transport = async () => {
    state.transportCalls += 1;
    return vm.runInContext(
      '({ outcome: "committed", sessionId: "session_invited_0123456789" })',
      context
    );
  };
  const getCurrentContext = () => state.currentContext;
  const handoff = context.Game.InvitedSessionHandoff.createInvitedSessionHandoff({
    transport,
    getCurrentContext
  });
  return { context, database, state, handoff };
}

test("mirrored lifecycle sources are byte-identical", () => {
  assert.equal(SOCIAL_DOCS, SOCIAL_WEB);
  assert.equal(HANDOFF_DOCS, HANDOFF_WEB);
});

test("a still-current player context commits and preserves the existing generation sequence", async () => {
  const h = makeHarness();
  const committed = await h.handoff();
  assert.equal(committed, true);
  assert.equal(h.state.transportCalls, 1);
  assert.equal(h.database.values.get("session").sessionId, "session_invited_0123456789");
  assert.equal(h.database.values.get("sessionGeneration"), 8);
});

test("a context change at the storage boundary aborts without altering the other context's session or generation", async () => {
  const h = makeHarness();
  const originalSession = { ...h.database.values.get("session") };
  h.database.beforeNextWrite = () => {
    h.state.currentContext = Object.freeze({ player: "context-b" });
  };

  const committed = await h.handoff();
  assert.equal(committed, false);
  assert.equal(h.state.transportCalls, 1);
  assert.deepEqual(h.database.values.get("session"), originalSession);
  assert.equal(h.database.values.get("sessionGeneration"), 7);
});
