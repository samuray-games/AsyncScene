import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const DOCS_HANDOFF = readFileSync(new URL("../docs/social/invited-session-handoff.js", import.meta.url), "utf8");
const WEB_HANDOFF = readFileSync(new URL("../AsyncScene/Web/social/invited-session-handoff.js", import.meta.url), "utf8");
const DOCS_WIRING = readFileSync(new URL("../docs/social/invited-session-host-wiring.js", import.meta.url), "utf8");
const WEB_WIRING = readFileSync(new URL("../AsyncScene/Web/social/invited-session-host-wiring.js", import.meta.url), "utf8");

function portsRecord(trustedTransport, getActiveContext, getAcceptedRegistrationResult) {
  const value = Object.create(null);
  value.trustedTransport = trustedTransport;
  value.getActiveContext = getActiveContext;
  if (getAcceptedRegistrationResult !== undefined) {
    value.getAcceptedRegistrationResult = getAcceptedRegistrationResult;
  }
  return value;
}

function makeHarness() {
  const calls = { transport: 0, writes: [] };
  const current = { context: { invocation: 1 } };
  const lifecycle = { beforeStorageGuard: null };
  let releaseTransport;
  let transportStarted;
  let waitForTransport = false;
  const context = vm.createContext({ URL, writes: calls.writes, registeredHandoff: undefined, lifecycle });
  vm.runInContext(`
    Game = {
      SocialConfig: { read: () => ({ enabled: true, apiOrigin: "https://vote.example" }) },
      SocialSession: {
        getSessionContext: async () => ({
          generation: 4, hasSession: false, matchesApiOrigin: true, validSession: false
        }),
        setSessionIfGenerationAndContext: async (sessionId, apiOrigin, expectedGeneration, contextGuard) => {
          if (expectedGeneration !== 4 || typeof contextGuard !== "function") return false;
          if (typeof lifecycle.beforeStorageGuard === "function") {
            const before = lifecycle.beforeStorageGuard;
            lifecycle.beforeStorageGuard = null;
            before();
          }
          if (contextGuard() !== true) return false;
          writes.push([sessionId, apiOrigin, expectedGeneration]);
          return true;
        }
      },
      SocialSpectator: {
        setInviteSessionHandoff(value) { registeredHandoff = value; }
      }
    };
  `, context);
  vm.runInContext(DOCS_HANDOFF, context);
  vm.runInContext(DOCS_WIRING, context);

  const trustedTransport = async () => {
    calls.transport += 1;
    if (waitForTransport) {
      transportStarted();
      await new Promise(resolve => { releaseTransport = resolve; });
    }
    return vm.runInContext('({ outcome: "committed", sessionId: "session_invited_0123456789" })', context);
  };
  const getActiveContext = () => current.context;
  const bind = ports => context.Game.InvitedSessionHostWiring.bindTrustedHost(ports);
  const currentHandoff = () => context.registeredHandoff;
  const setWait = () => {
    waitForTransport = true;
    const started = new Promise(resolve => { transportStarted = resolve; });
    return started;
  };
  const finishWait = () => releaseTransport();
  return {
    calls, current, context, lifecycle, bind, currentHandoff, setWait, finishWait,
    ports: portsRecord(trustedTransport, getActiveContext)
  };
}

test("mirrors match and the host adapter does not auto-register", () => {
  assert.equal(DOCS_HANDOFF, WEB_HANDOFF);
  assert.equal(DOCS_WIRING, WEB_WIRING);
  const h = makeHarness();
  assert.equal(h.currentHandoff(), undefined);
  assert.equal(h.calls.transport, 0);
});

test("missing, malformed, or unavailable context ports fail closed", async () => {
  const h = makeHarness();
  assert.equal(h.bind(), null);
  assert.equal(h.currentHandoff(), null);

  const getterPorts = Object.create(null);
  Object.defineProperty(getterPorts, "trustedTransport", {
    enumerable: true, get() { throw new Error("must not invoke injected getters"); }
  });
  Object.defineProperty(getterPorts, "getActiveContext", { enumerable: true, value: () => ({}) });
  assert.equal(h.bind(getterPorts), null);
  assert.equal(h.currentHandoff(), null);

  const extraPort = Object.assign(Object.create(null), h.ports, { notApproved: true });
  assert.equal(h.bind(extraPort), null);
  assert.equal(h.currentHandoff(), null);

  assert.equal(h.bind(portsRecord(h.ports.trustedTransport, () => null)), null);
  assert.equal(h.currentHandoff(), null);

  assert.equal(h.bind(portsRecord(h.ports.trustedTransport, () => { throw new Error("context unavailable"); })), null);
  assert.equal(h.currentHandoff(), null);
  assert.equal(h.calls.transport, 0);
});

test("the exact task baseline's missing session API keeps the invitation disabled", () => {
  const context = vm.createContext({ URL, registeredHandoff: "stale" });
  vm.runInContext(`
    Game = {
      SocialConfig: { read: () => ({ enabled: true, apiOrigin: "https://vote.example" }) },
      SocialSession: { getSession: async () => null },
      SocialSpectator: { setInviteSessionHandoff(value) { registeredHandoff = value; } }
    };
  `, context);
  vm.runInContext(DOCS_HANDOFF, context);
  vm.runInContext(DOCS_WIRING, context);
  const ports = portsRecord(() => {
    throw new Error("must not reach transport when required SocialSession methods are absent");
  }, () => ({ invocation: 1 }));
  assert.equal(context.Game.InvitedSessionHostWiring.bindTrustedHost(ports), null);
  assert.equal(context.registeredHandoff, null);
});

test("trusted ports run only through the registered handoff", async () => {
  const h = makeHarness();
  const cleanup = h.bind(h.ports);
  const handoff = h.currentHandoff();
  assert.equal(typeof cleanup, "function");
  assert.equal(typeof handoff, "function");
  assert.equal(h.calls.transport, 0, "binding must not start transport");

  assert.equal(await handoff(), true);
  assert.equal(h.calls.transport, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls.writes)),
    [["session_invited_0123456789", "https://vote.example", 4]]);
});

test("context changes during transport reject stale results before session write", async () => {
  const h = makeHarness();
  h.bind(h.ports);
  const started = h.setWait();
  const pending = h.currentHandoff()();
  await started;
  h.current.context = { invocation: 2 };
  h.finishWait();
  assert.equal(await pending, false);
  assert.equal(h.calls.writes.length, 0);
});

test("context changes at the storage boundary abort before a session write", async () => {
  const h = makeHarness();
  h.lifecycle.beforeStorageGuard = () => {
    h.current.context = { invocation: 2 };
  };
  const cleanup = h.bind(h.ports);
  const handoff = h.currentHandoff();

  assert.equal(await handoff(), false);
  assert.equal(h.calls.transport, 1);
  assert.equal(h.calls.writes.length, 0);
  cleanup();
});

test("cleanup disables the handoff and invalidates in-flight work", async () => {
  const h = makeHarness();
  const cleanup = h.bind(h.ports);
  const started = h.setWait();
  const pending = h.currentHandoff()();
  await started;
  assert.equal(cleanup(), true);
  assert.equal(h.currentHandoff(), null);
  h.finishWait();
  assert.equal(await pending, false);
  assert.equal(h.calls.writes.length, 0);
  assert.equal(cleanup(), false);
});

test("old cleanup cannot clear a newer registration", async () => {
  const h = makeHarness();
  const oldCleanup = h.bind(h.ports);
  const secondContext = { context: { invocation: 2 } };
  const newerTransport = async () => {
    h.calls.transport += 1;
    return vm.runInContext('({ outcome: "committed", sessionId: "session_invited_0123456789" })', h.context);
  };
  const newerPorts = portsRecord(newerTransport, () => secondContext.context);
  const newCleanup = h.bind(newerPorts);
  assert.equal(oldCleanup(), false);
  assert.equal(typeof h.currentHandoff(), "function");
  assert.equal(await h.currentHandoff()(), true);
  assert.equal(h.calls.transport, 1);
  assert.equal(newCleanup(), true);
  assert.equal(h.currentHandoff(), null);
});


test("explicit opt-in forwards only a current accepted first registration to the existing finish port", async () => {
  const h = makeHarness();
  const registeredResult = vm.runInContext(
    'Object.freeze({ outcome: "registered", loginCeremony: Object.freeze({ ceremonyId: "ceremony_000000000001", challenge: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", ceremonyDigest: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", expiresAtMs: 1900000000000 }) })',
    h.context
  );
  let resultReads = 0;
  let finishCalls = 0;
  let forwardedResult;
  let forwardedContext;
  const existingFinishPort = async (context, registrationResult) => {
    finishCalls += 1;
    forwardedContext = context;
    forwardedResult = registrationResult;
    return vm.runInContext(
      '({ outcome: "committed", sessionId: "session_invited_0123456789" })',
      h.context
    );
  };
  const getAcceptedRegistrationResult = async context => {
    resultReads += 1;
    assert.equal(context, h.current.context);
    return registeredResult;
  };
  const cleanup = h.bind(portsRecord(
    existingFinishPort, h.ports.getActiveContext, getAcceptedRegistrationResult
  ));
  assert.equal(typeof cleanup, "function");
  assert.equal(h.calls.transport, 0);
  assert.equal(resultReads, 0);
  assert.equal(finishCalls, 0);
  assert.equal(await h.currentHandoff()(), true);
  assert.equal(resultReads, 1);
  assert.equal(finishCalls, 1);
  assert.equal(forwardedResult, registeredResult);
  assert.deepEqual(JSON.parse(JSON.stringify(forwardedResult)), {
    outcome: "registered",
    loginCeremony: {
      ceremonyId: "ceremony_000000000001",
      challenge: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      ceremonyDigest: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      expiresAtMs: 1900000000000,
    },
  });
  assert.equal(forwardedContext, h.current.context);
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls.writes)),
    [["session_invited_0123456789", "https://vote.example", 4]]);
  cleanup();

  const rejected = makeHarness();
  let rejectedFinishCalls = 0;
  rejected.bind(portsRecord(
    async () => {
      rejectedFinishCalls += 1;
      return vm.runInContext(
        '({ outcome: "committed", sessionId: "session_invited_0123456789" })',
        rejected.context
      );
    },
    rejected.ports.getActiveContext,
    async () => vm.runInContext('Object.freeze({ outcome: "already_registered" })', rejected.context)
  ));
  assert.equal(await rejected.currentHandoff()(), false);
  assert.equal(rejectedFinishCalls, 0);
  assert.equal(rejected.calls.writes.length, 0);

  const stale = makeHarness();
  let staleFinishCalls = 0;
  const originalContext = stale.current.context;
  const staleRegistrationResult = vm.runInContext(
    'Object.freeze({ outcome: "registered", registrationAttemptId: "registration_attempt_000001" })',
    stale.context
  );
  stale.bind(portsRecord(
    async () => {
      staleFinishCalls += 1;
      return vm.runInContext(
        '({ outcome: "committed", sessionId: "session_invited_0123456789" })',
        stale.context
      );
    },
    stale.ports.getActiveContext,
    async context => {
      assert.equal(context, originalContext);
      stale.current.context = { invocation: 2 };
      return staleRegistrationResult;
    }
  ));
  assert.equal(await stale.currentHandoff()(), false);
  assert.equal(staleFinishCalls, 0);
  assert.equal(stale.calls.writes.length, 0);
});
