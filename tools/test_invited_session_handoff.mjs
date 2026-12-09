import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const SOURCE_PATH = new URL("../AsyncScene/Web/social/invited-session-handoff.js", import.meta.url);
const DOCS_PATH = new URL("../docs/social/invited-session-handoff.js", import.meta.url);
const SOURCE = readFileSync(SOURCE_PATH, "utf8");
const ORIGIN = "https://vote.example";
const OTHER_ORIGIN = "https://other.example";
const COMMITTED_SESSION = "session_invited_0123456789";
const SWITCHED_SESSION = "session_active_9876543210";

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

function createHarness({
  transport = async () => ({ outcome: "committed", sessionId: COMMITTED_SESSION }),
  configRead = () => ({ enabled: true, apiOrigin: ORIGIN }),
  currentContext = {},
  initialSessionId = null,
  failSessionRead = false,
} = {}) {
  const state = {
    sessionId: initialSessionId,
    sessionApiOrigin: initialSessionId === null ? null : ORIGIN,
    writes: [],
    configRead,
    currentContext,
    failSessionRead,
  };
  const socialConfig = {
    read() {
      return dataRecord(state.configRead());
    },
  };
  const socialSession = {
    async getSession(apiOrigin) {
      if (state.failSessionRead) throw new Error("synthetic storage read failure");
      if (apiOrigin !== state.configRead().apiOrigin || state.sessionId === null
          || state.sessionApiOrigin !== apiOrigin) return null;
      return dataRecord({ sessionId: state.sessionId });
    },
    async setSession(sessionId, apiOrigin) {
      state.writes.push({ sessionId, apiOrigin });
      state.sessionId = sessionId;
      state.sessionApiOrigin = apiOrigin;
    },
  };
  const browser = {
    Game: {
      SocialConfig: socialConfig,
      SocialSession: socialSession,
    },
  };
  vm.runInNewContext(SOURCE, { window: browser, URL });
  const handoff = browser.Game.InvitedSessionHandoff.createInvitedSessionHandoff({
    transport: async context => dataRecord(await transport(context)),
    getCurrentContext: () => state.currentContext,
  });
  return { handoff, state };
}

test("committed result reaches the existing session store exactly once with the approved origin", async () => {
  const context = {};
  let transportCalls = 0;
  const { handoff, state } = createHarness({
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
  assert.equal(state.sessionId, COMMITTED_SESSION);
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
      const { handoff, state } = createHarness({ transport: async () => result });
      assert.equal(await handoff(), false);
      assert.equal(state.writes.length, 0);
      assert.equal(state.sessionId, null);
    });
  }
});

test("a changed approved API origin invalidates the pending result", async () => {
  let apiOrigin = ORIGIN;
  const { handoff, state } = createHarness({
    configRead: () => ({ enabled: true, apiOrigin }),
    transport: async () => {
      apiOrigin = OTHER_ORIGIN;
      return { outcome: "committed", sessionId: COMMITTED_SESSION };
    },
  });

  assert.equal(await handoff(), false);
  assert.equal(state.writes.length, 0);
  assert.equal(state.sessionId, null);
});

test("a replaced invocation context cannot install an old committed result", async () => {
  const oldContext = {};
  const nextContext = {};
  const pending = deferred();
  const started = deferred();
  const { handoff, state } = createHarness({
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
  assert.equal(state.sessionId, null);
});

test("a same-origin session switch while the trusted transport is pending is preserved", async () => {
  const pending = deferred();
  const started = deferred();
  const { handoff, state } = createHarness({
    transport: () => {
      started.resolve();
      return pending.promise;
    },
  });

  const result = handoff();
  await started.promise;
  state.sessionId = SWITCHED_SESSION;
  state.sessionApiOrigin = ORIGIN;
  pending.resolve({ outcome: "committed", sessionId: COMMITTED_SESSION });

  assert.equal(await result, false);
  assert.equal(state.writes.length, 0);
  assert.equal(state.sessionId, SWITCHED_SESSION);
});

test("a switched account at another API origin invalidates the selected session context", async () => {
  const oldContext = {};
  const nextContext = {};
  const pending = deferred();
  const started = deferred();
  const { handoff, state } = createHarness({
    currentContext: oldContext,
    transport: () => {
      started.resolve();
      return pending.promise;
    },
  });

  const result = handoff();
  await started.promise;
  state.sessionId = SWITCHED_SESSION;
  state.sessionApiOrigin = OTHER_ORIGIN;
  state.currentContext = nextContext;
  pending.resolve({ outcome: "committed", sessionId: COMMITTED_SESSION });

  assert.equal(await result, false);
  assert.equal(state.writes.length, 0);
  assert.equal(state.sessionId, SWITCHED_SESSION);
  assert.equal(state.sessionApiOrigin, OTHER_ORIGIN);
});

test("disabled or unapproved social config and storage read failures fail closed", async t => {
  const cases = [
    { name: "disabled", configRead: () => ({ enabled: false, apiOrigin: ORIGIN }) },
    { name: "unapproved-by-existing-config", configRead: () => ({ enabled: false, apiOrigin: OTHER_ORIGIN }) },
    { name: "storage-read-failure", failSessionRead: true },
  ];
  for (const scenario of cases) {
    await t.test(scenario.name, async () => {
      let transportCalls = 0;
      const { handoff, state } = createHarness({
        configRead: scenario.configRead,
        failSessionRead: scenario.failSessionRead,
        transport: async () => {
          transportCalls++;
          return { outcome: "committed", sessionId: COMMITTED_SESSION };
        },
      });
      assert.equal(await handoff(), false);
      assert.equal(transportCalls, 0);
      assert.equal(state.writes.length, 0);
    });
  }
});

test("overlapping calls cannot race two writes through one handoff instance", async () => {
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

test("the approved source and docs mirror are identical", () => {
  assert.equal(readFileSync(DOCS_PATH, "utf8"), SOURCE);
});

