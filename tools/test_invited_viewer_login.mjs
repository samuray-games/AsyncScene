import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import test from "node:test";

const SOURCE_URL = new URL("../AsyncScene/Web/social/invited-viewer-login.js", import.meta.url);
const SOURCE = readFileSync(SOURCE_URL, "utf8");
const EXPECTED_ORIGIN = "https://game.example";
const SESSION_A = "session_identifier_0001";
const SESSION_B = "session_identifier_0002";

function makeHarness(complete, setSession = async () => {}) {
  const context = vm.createContext({
    URL,
    completeImpl: complete,
    setSessionImpl: setSession,
  });
  context.window = context;
  vm.runInContext(SOURCE, context, { filename: fileURLToPath(SOURCE_URL) });
  const setup = [
    "window.Game.InvitedViewerLogin.create({",
    "expectedApiOrigin: 'https://game.example',",
    "completeTrustedLogin: async loginContext => {",
    "const payload = await completeImpl(loginContext);",
    "if (payload === '__getter__') {",
    "const malformed = {};",
    "Object.defineProperty(malformed, 'outcome', { get() { throw new Error('accessor'); } });",
    "return malformed;",
    "}",
    "return JSON.parse(payload);",
    "},",
    "socialSession: { setSession: (id, origin) => setSessionImpl(id, origin) },",
    "})",
  ].join("\\n");
  const client = vm.runInContext(setup, context);
  return { client, context };
}

function committed(sessionId) {
  return JSON.stringify({ outcome: "committed", sessionId });
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

test("requires a canonical HTTPS origin and the existing session API", () => {
  const context = vm.createContext({ URL });
  context.window = context;
  vm.runInContext(SOURCE, context);

  assert.throws(() => vm.runInContext(
    "window.Game.InvitedViewerLogin.create({expectedApiOrigin:'http://game.example',completeTrustedLogin(){},socialSession:{setSession(){}}})",
    context,
  ), /canonical HTTPS API origin/);

  assert.throws(() => vm.runInContext(
    "window.Game.InvitedViewerLogin.create({expectedApiOrigin:'https://game.example/path',completeTrustedLogin(){},socialSession:{setSession(){}}})",
    context,
  ), /canonical HTTPS API origin/);

  assert.throws(() => vm.runInContext(
    "window.Game.InvitedViewerLogin.create({expectedApiOrigin:'https://game.example',completeTrustedLogin(){},socialSession:{}})",
    context,
  ), /SocialSession.setSession/);
});

test("passes only the fixed expected origin and installs an exact committed receipt", async () => {
  const calls = [];
  const installed = [];
  const { client } = makeHarness(async loginContext => {
    calls.push(loginContext);
    return committed(SESSION_A);
  }, async (...args) => installed.push(args));

  const result = await client.login();
  assert.equal(result.outcome, "authenticated");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].expectedApiOrigin, EXPECTED_ORIGIN);
  assert.deepEqual(Reflect.ownKeys(calls[0]), ["expectedApiOrigin"]);
  assert.equal(Object.isFrozen(calls[0]), true);
  assert.deepEqual(installed, [[SESSION_A, EXPECTED_ORIGIN]]);
  assert.equal(Object.hasOwn(result, "sessionId"), false);
});

test("does not install replay, rejection, malformed, extended, or accessor receipts", async () => {
  const receipts = [
    JSON.stringify({ outcome: "already_committed" }),
    JSON.stringify({ outcome: "rejected" }),
    JSON.stringify({ outcome: "unavailable" }),
    JSON.stringify({ outcome: "committed", sessionId: "short" }),
    JSON.stringify({ outcome: "committed", sessionId: SESSION_A, actorId: "extra" }),
    JSON.stringify({ outcome: "rejected", reason: "extra" }),
    "__getter__",
  ];
  const installed = [];
  for (const payload of receipts) {
    const { client } = makeHarness(async () => payload, async (...args) => installed.push(args));
    const result = await client.login();
    assert.ok(["already_committed", "rejected", "unavailable"].includes(result.outcome));
  }
  assert.deepEqual(installed, []);
});

test("maps transport and session-store failures to unavailable without exposing details", async () => {
  const failedTransport = makeHarness(async () => { throw new Error("private transport detail"); });
  const transportResult = await failedTransport.client.login();
  assert.equal(transportResult.outcome, "unavailable");
  assert.equal(Object.hasOwn(transportResult, "message"), false);

  const failedStore = makeHarness(async () => committed(SESSION_A), async () => {
    throw new Error("private storage detail");
  });
  const storeResult = await failedStore.client.login();
  assert.equal(storeResult.outcome, "unavailable");
  assert.equal(Object.hasOwn(storeResult, "message"), false);
});

test("a late earlier ceremony cannot overwrite a newer committed session", async () => {
  const first = deferred();
  const second = deferred();
  let calls = 0;
  const installed = [];
  const { client } = makeHarness(() => (++calls === 1 ? first.promise : second.promise),
    async (sessionId, origin) => installed.push([sessionId, origin]));

  const older = client.login();
  const newer = client.login();
  second.resolve(committed(SESSION_B));
  assert.equal((await newer).outcome, "authenticated");
  first.resolve(committed(SESSION_A));
  assert.equal((await older).outcome, "superseded");
  assert.deepEqual(installed, [[SESSION_B, EXPECTED_ORIGIN]]);
});

test("serializes session writes so a newer login finishes after an in-flight older write", async () => {
  const entered = deferred();
  const unblock = deferred();
  const installed = [];
  let calls = 0;
  const { client } = makeHarness(async () => committed(++calls === 1 ? SESSION_A : SESSION_B),
    async (sessionId, origin) => {
      if (sessionId === SESSION_A) {
        entered.resolve();
        await unblock.promise;
      }
      installed.push([sessionId, origin]);
    });

  const older = client.login();
  await entered.promise;
  const newer = client.login();
  await Promise.resolve();
  unblock.resolve();
  assert.equal((await older).outcome, "superseded");
  assert.equal((await newer).outcome, "authenticated");
  assert.deepEqual(installed, [
    [SESSION_A, EXPECTED_ORIGIN],
    [SESSION_B, EXPECTED_ORIGIN],
  ]);
  assert.deepEqual(installed.at(-1), [SESSION_B, EXPECTED_ORIGIN]);
});

test("cancel invalidates an unresolved trusted ceremony", async () => {
  const pending = deferred();
  const installed = [];
  const { client } = makeHarness(() => pending.promise,
    async (...args) => installed.push(args));

  const attempt = client.login();
  assert.equal(client.cancel().outcome, "cancelled");
  pending.resolve(committed(SESSION_A));
  assert.equal((await attempt).outcome, "superseded");
  assert.deepEqual(installed, []);
});
