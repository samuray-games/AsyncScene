import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const SESSION_SOURCE_PATH = new URL("../AsyncScene/Web/social/social-session.js", import.meta.url);
const SESSION_DOCS_PATH = new URL("../docs/social/social-session.js", import.meta.url);
const HANDOFF_SOURCE_PATH = new URL("../AsyncScene/Web/social/invited-session-handoff.js", import.meta.url);
const HANDOFF_DOCS_PATH = new URL("../docs/social/invited-session-handoff.js", import.meta.url);
const SESSION_SOURCE = readFileSync(SESSION_SOURCE_PATH, "utf8");
const HANDOFF_SOURCE = readFileSync(HANDOFF_SOURCE_PATH, "utf8");
const ORIGIN = "https://vote.example";
const OTHER_ORIGIN = "https://other.example";
const COMMITTED_SESSION = "session_invited_0123456789";
const SWITCHED_SESSION = "session_active_9876543210";
const ORIGINAL_SESSION = "session_original_0123456789";

function dataRecord(value) {
  const copy = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    Object.defineProperty(copy, key, Object.getOwnPropertyDescriptor(value, key));
  }
  return copy;
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

class FakeRequest {
  result = undefined;
  error = null;
  onsuccess = null;
  onerror = null;
}

class FakeObjectStore {
  constructor(transaction) {
    this.transaction = transaction;
  }

  get(key) {
    const request = new FakeRequest();
    this.transaction.operations.push({ type: "get", key, request });
    return request;
  }

  put(value, key) {
    const request = new FakeRequest();
    this.transaction.operations.push({ type: "put", key, value, request });
    return request;
  }

  delete(key) {
    const request = new FakeRequest();
    this.transaction.operations.push({ type: "delete", key, request });
    return request;
  }
}

class FakeTransaction {
  constructor(database, mode) {
    this.database = database;
    this.mode = mode;
    this.operations = [];
    this.aborted = false;
    this.error = null;
    this.oncomplete = null;
    this.onerror = null;
    this.onabort = null;
  }

  objectStore() {
    return new FakeObjectStore(this);
  }

  abort() {
    this.aborted = true;
  }

  async run() {
    const draft = new Map(this.database.indexedDB.data);
    let index = 0;
    try {
      while (index < this.operations.length && !this.aborted) {
        const operation = this.operations[index++];
        if (operation.type === "get") {
          if (this.database.indexedDB.failReads) throw Error("SYNTHETIC_READ_FAILURE");
          operation.request.result = draft.get(operation.key);
        } else if (operation.type === "put") {
          if (this.database.indexedDB.failWrites) throw Error("SYNTHETIC_WRITE_FAILURE");
          draft.set(operation.key, structuredClone(operation.value));
        } else if (operation.type === "delete") {
          if (this.database.indexedDB.failWrites) throw Error("SYNTHETIC_WRITE_FAILURE");
          draft.delete(operation.key);
        }
        operation.request.onsuccess?.();
        await new Promise(resolve => setImmediate(resolve));
      }
      if (this.aborted) {
        this.onabort?.();
        return;
      }
      this.database.indexedDB.data = draft;
      for (const operation of this.operations) {
        if (operation.type === "put" && operation.key === "session") {
          this.database.indexedDB.sessionWrites.push(structuredClone(operation.value));
        }
      }
      this.oncomplete?.();
    } catch (error) {
      this.error = error;
      this.onerror?.();
      this.onabort?.();
    }
  }
}

class FakeDatabase {
  constructor(indexedDB) {
    this.indexedDB = indexedDB;
  }

  createObjectStore() {}

  transaction(_storeName, mode) {
    const transaction = new FakeTransaction(this, mode);
    this.indexedDB.tail = this.indexedDB.tail.then(() => transaction.run(), () => transaction.run());
    return transaction;
  }

  close() {}
}

class FakeIndexedDB {
  constructor() {
    this.data = new Map();
    this.sessionWrites = [];
    this.failReads = false;
    this.failWrites = false;
    this.created = false;
    this.tail = Promise.resolve();
  }

  open() {
    const request = new FakeRequest();
    queueMicrotask(() => {
      request.result = new FakeDatabase(this);
      if (!this.created) {
        this.created = true;
        request.onupgradeneeded?.();
      }
      queueMicrotask(() => request.onsuccess?.());
    });
    return request;
  }
}

function createHarness({
  transport = async () => ({ outcome: "committed", sessionId: COMMITTED_SESSION }),
  configRead = () => ({ enabled: true, apiOrigin: ORIGIN }),
  currentContext = {},
  failReads = false,
  failWrites = false,
} = {}) {
  const indexedDB = new FakeIndexedDB();
  indexedDB.failReads = failReads;
  indexedDB.failWrites = failWrites;
  const state = {
    currentContext,
    indexedDB,
    writes: indexedDB.sessionWrites,
  };
  const browser = {
    indexedDB,
    sessionStorage: { get length() { return 0; }, key() { return null; }, removeItem() {} },
    dispatchEvent() {},
    CustomEvent: class CustomEvent { constructor(type) { this.type = type; } },
    Game: {
      SocialConfig: {
        read() {
          return dataRecord(configRead());
        },
      },
    },
  };
  const context = vm.createContext({ window: browser, URL });
  vm.runInContext(SESSION_SOURCE, context);
  vm.runInContext(HANDOFF_SOURCE, context);
  const socialSession = browser.Game.SocialSession;
  const handoff = browser.Game.InvitedSessionHandoff.createInvitedSessionHandoff({
    transport: async invocation => dataRecord(await transport(invocation)),
    getCurrentContext: () => state.currentContext,
  });
  return { handoff, socialSession, state };
}

async function assertSession(socialSession, apiOrigin, expectedSessionId) {
  const session = await socialSession.getSession(apiOrigin);
  assert.equal(session?.sessionId ?? null, expectedSessionId);
}

async function assertGenerationContext(socialSession, apiOrigin, expected) {
  const context = await socialSession.getSessionContext(apiOrigin);
  for (const [key, value] of Object.entries(expected)) assert.equal(context[key], value, key);
}

test("committed result reaches the existing session store exactly once with the approved origin", async () => {
  const context = {};
  let transportCalls = 0;
  const { handoff, socialSession, state } = createHarness({
    currentContext: context,
    transport: async receivedContext => {
      transportCalls++;
      assert.equal(receivedContext, context);
      return Object.freeze({ outcome: "committed", sessionId: COMMITTED_SESSION });
    },
  });

  assert.equal(await handoff(), true);
  assert.equal(transportCalls, 1);
  assert.deepEqual(state.writes, [{ sessionId: COMMITTED_SESSION, apiOrigin: ORIGIN }]);
  await assertSession(socialSession, ORIGIN, COMMITTED_SESSION);
  await assertGenerationContext(socialSession, ORIGIN, {
    generation: 1, hasSession: true, matchesApiOrigin: true, validSession: true,
  });
});

test("replay, rejected, malformed, and extra-field results never set a session", async t => {
  const deniedResults = [
    { outcome: "already_committed" },
    { outcome: "rejected" },
    { outcome: "unavailable" },
    { outcome: "committed", sessionId: "short" },
    { outcome: "committed", sessionId: COMMITTED_SESSION, actorId: "unexpected" },
  ];
  for (const result of deniedResults) {
    await t.test(result.outcome + ":" + Object.keys(result).join(","), async () => {
      const { handoff, socialSession, state } = createHarness({ transport: async () => result });
      assert.equal(await handoff(), false);
      assert.equal(state.writes.length, 0);
      await assertSession(socialSession, ORIGIN, null);
    });
  }
});

test("a changed approved API origin invalidates the pending result", async () => {
  let apiOrigin = ORIGIN;
  const { handoff, socialSession, state } = createHarness({
    configRead: () => ({ enabled: true, apiOrigin }),
    transport: async () => {
      apiOrigin = OTHER_ORIGIN;
      return { outcome: "committed", sessionId: COMMITTED_SESSION };
    },
  });

  assert.equal(await handoff(), false);
  assert.equal(state.writes.length, 0);
  await assertSession(socialSession, ORIGIN, null);
});

test("a replaced invocation context cannot install an old committed result", async () => {
  const oldContext = {};
  const nextContext = {};
  const pending = deferred();
  const started = deferred();
  const { handoff, socialSession, state } = createHarness({
    currentContext: oldContext,
    transport: receivedContext => {
      assert.equal(receivedContext, oldContext);
      started.resolve();
      return pending.promise;
    },
  });

  const result = handoff();
  await started.promise;
  state.currentContext = nextContext;
  pending.resolve({ outcome: "committed", sessionId: COMMITTED_SESSION });

  assert.equal(await result, false);
  assert.equal(state.writes.length, 0);
  await assertSession(socialSession, ORIGIN, null);
});

test("an intervening same-origin session write defeats the pending invited write", async () => {
  const pending = deferred();
  const started = deferred();
  const { handoff, socialSession, state } = createHarness({
    transport: () => {
      started.resolve();
      return pending.promise;
    },
  });

  const result = handoff();
  await started.promise;
  await socialSession.setSession(SWITCHED_SESSION, ORIGIN);
  pending.resolve({ outcome: "committed", sessionId: COMMITTED_SESSION });

  assert.equal(await result, false);
  await assertSession(socialSession, ORIGIN, SWITCHED_SESSION);
  assert.deepEqual(state.writes, [{ sessionId: SWITCHED_SESSION, apiOrigin: ORIGIN }]);
});

test("an active session for another API origin is never replaced by the handoff", async () => {
  let transportCalls = 0;
  const { handoff, socialSession, state } = createHarness({
    transport: async () => {
      transportCalls++;
      return { outcome: "committed", sessionId: COMMITTED_SESSION };
    },
  });
  await socialSession.setSession(SWITCHED_SESSION, OTHER_ORIGIN);

  assert.equal(await handoff(), false);
  assert.equal(transportCalls, 0);
  await assertSession(socialSession, OTHER_ORIGIN, SWITCHED_SESSION);
  assert.equal(state.writes.length, 1);
});

test("an intervening different-origin session write defeats the pending invited write", async () => {
  const pending = deferred();
  const started = deferred();
  const { handoff, socialSession, state } = createHarness({
    transport: () => {
      started.resolve();
      return pending.promise;
    },
  });

  const result = handoff();
  await started.promise;
  await socialSession.setSession(SWITCHED_SESSION, OTHER_ORIGIN);
  pending.resolve({ outcome: "committed", sessionId: COMMITTED_SESSION });

  assert.equal(await result, false);
  await assertSession(socialSession, OTHER_ORIGIN, SWITCHED_SESSION);
  assert.deepEqual(state.writes, [{ sessionId: SWITCHED_SESSION, apiOrigin: OTHER_ORIGIN }]);
});

test("clear followed by the same session value still defeats an old handoff (ABA)", async () => {
  const pending = deferred();
  const started = deferred();
  const { handoff, socialSession, state } = createHarness({
    transport: () => {
      started.resolve();
      return pending.promise;
    },
  });
  await socialSession.setSession(ORIGINAL_SESSION, ORIGIN);
  const result = handoff();
  await started.promise;
  await socialSession.clearSession();
  await socialSession.setSession(ORIGINAL_SESSION, ORIGIN);
  pending.resolve({ outcome: "committed", sessionId: COMMITTED_SESSION });

  assert.equal(await result, false);
  await assertSession(socialSession, ORIGIN, ORIGINAL_SESSION);
  await assertGenerationContext(socialSession, ORIGIN, {
    generation: 3, hasSession: true, matchesApiOrigin: true, validSession: true,
  });
  assert.deepEqual(state.writes, [
    { sessionId: ORIGINAL_SESSION, apiOrigin: ORIGIN },
    { sessionId: ORIGINAL_SESSION, apiOrigin: ORIGIN },
  ]);
});

test("normal set and clear operations advance one persisted generation", async () => {
  const { socialSession } = createHarness();
  assert.equal((await socialSession.getSessionContext(ORIGIN)).generation, 0);
  await socialSession.setSession(ORIGINAL_SESSION, ORIGIN);
  assert.equal((await socialSession.getSessionContext(ORIGIN)).generation, 1);
  await socialSession.setSession(ORIGINAL_SESSION, ORIGIN);
  assert.equal((await socialSession.getSessionContext(ORIGIN)).generation, 2);
  await socialSession.clearSession();
  await assertGenerationContext(socialSession, ORIGIN, {
    generation: 3, hasSession: false, matchesApiOrigin: true, validSession: true,
  });
});

test("disabled config, invalid stored session, generation errors, and storage failures fail closed", async t => {
  const cases = [
    { name: "disabled", configRead: () => ({ enabled: false, apiOrigin: ORIGIN }) },
    { name: "different-or-unapproved origin", configRead: () => ({ enabled: false, apiOrigin: OTHER_ORIGIN }) },
    { name: "read failure", failReads: true },
    { name: "write failure", failWrites: true, expectedTransportCalls: 1 },
  ];
  for (const scenario of cases) {
    await t.test(scenario.name, async () => {
      let transportCalls = 0;
      const { handoff, state } = createHarness({
        configRead: scenario.configRead,
        failReads: scenario.failReads,
        failWrites: scenario.failWrites,
        transport: async () => {
          transportCalls++;
          return { outcome: "committed", sessionId: COMMITTED_SESSION };
        },
      });
      assert.equal(await handoff(), false);
      assert.equal(transportCalls, scenario.expectedTransportCalls ?? 0);
      assert.equal(state.writes.length, 0);
    });
  }
});

test("an invalid persisted generation cannot be used to install a session", async () => {
  const { handoff, state } = createHarness();
  state.indexedDB.data.set("sessionGeneration", -1);
  assert.equal(await handoff(), false);
  assert.equal(state.writes.length, 0);
});

test("overlapping calls through one handoff instance make one storage write", async () => {
  const pending = deferred();
  const started = deferred();
  let transportCalls = 0;
  const { handoff, state } = createHarness({
    transport: () => {
      transportCalls++;
      started.resolve();
      return pending.promise;
    },
  });

  const first = handoff();
  await started.promise;
  assert.equal(await handoff(), false);
  pending.resolve({ outcome: "committed", sessionId: COMMITTED_SESSION });

  assert.equal(await first, true);
  assert.equal(transportCalls, 1);
  assert.equal(state.writes.length, 1);
});

test("source and docs mirrors remain identical", () => {
  assert.equal(readFileSync(SESSION_DOCS_PATH, "utf8"), SESSION_SOURCE);
  assert.equal(readFileSync(HANDOFF_DOCS_PATH, "utf8"), HANDOFF_SOURCE);
});
