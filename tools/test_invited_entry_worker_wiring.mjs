import assert from "node:assert/strict";
import test from "node:test";
import defaultWorker, { createGameplayWorker } from "../gameplay-server/src/worker.js";

const origin = "https://game.example.test";
const env = { DB: {}, ADMIN_CONTROL_TOKEN: "fixture-token".padEnd(32, "_"),
  COMMIT_WINDOW_MS: "60000", ALLOWED_ORIGIN: origin };
const start = "/v1/invited/registration/start";
const login = "/v1/invited/login";
function request(path, pageOrigin = origin, method = "POST") {
  return new Request("https://api.example.test" + path, { method, headers: { Origin: pageOrigin } });
}

test("default gameplay worker does not opt into invited entry", async () => {
  const response = await defaultWorker.fetch(request(start), env);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "NOT_FOUND" });
});

test("explicit entry handler receives just the existing entry paths, after the origin gate", async () => {
  const received = [];
  const worker = createGameplayWorker({ invitedEntry: async input => {
    received.push([input.method, new URL(input.url).pathname]);
    return new Response(null, { status: 204 });
  } });
  assert.equal((await worker.fetch(request(start, origin, "OPTIONS"), env)).status, 204);
  assert.equal((await worker.fetch(request("/v1/invited/registration"), env)).status, 204);
  assert.equal((await worker.fetch(request(login), env)).status, 204);
  assert.equal((await worker.fetch(request(login, "https://other.example.test"), env)).status, 403);
  assert.equal((await worker.fetch(request("/v1/invited/issue"), env)).status, 404);
  assert.deepEqual(received, [["OPTIONS", start], ["POST", "/v1/invited/registration"], ["POST", login]]);
});

test("explicit signed vote uses the existing endpoint without diverting legacy requests", async () => {
  const vote = "/v1/battles/01234567-1234-1234-1234-123456789abc/votes";
  const calls = [];
  const worker = createGameplayWorker({ signedVote: async (input, binding) => {
    assert.equal(binding, env);
    calls.push(input.headers.get("Session-Id"));
    return new Response(null, { status: 401 });
  } });
  function ballot(method, headers = {}, pageOrigin = origin) {
    return new Request("https://api.example.test" + vote, { method, headers: { Origin: pageOrigin, ...headers } });
  }
  const preflight = { "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "Content-Type, Session-Id, Signature, Signature-Nonce, Signature-Timestamp" };
  const allowed = await worker.fetch(ballot("OPTIONS", preflight), env);
  assert.equal(allowed.status, 204);
  assert.match(allowed.headers.get("Access-Control-Allow-Headers"), /signature-nonce/);
  assert.equal((await worker.fetch(ballot("OPTIONS",
    { ...preflight, "Access-Control-Request-Headers": "Session-Id, Authorization" }), env)).status, 403);
  assert.equal((await worker.fetch(ballot("POST", { "Session-Id": "fixture" }, "https://other.example.test"), env)).status, 403);
  assert.equal((await worker.fetch(ballot("POST"), env)).status, 401);
  assert.deepEqual(calls, []);
  const signed = await worker.fetch(ballot("POST", { "Session-Id": "fixture" }), env);
  assert.equal(signed.status, 401);
  assert.equal(signed.headers.get("Access-Control-Allow-Origin"), origin);
  assert.deepEqual(calls, ["fixture"]);
  assert.doesNotMatch((await defaultWorker.fetch(ballot("OPTIONS", preflight), env))
    .headers.get("Access-Control-Allow-Headers"), /signature-nonce/i);
});


test("invited entry needs its DB and origin but not unrelated admin settings", async () => {
  const entryEnv = { DB: {}, ALLOWED_ORIGIN: origin };
  let called = 0;
  const worker = createGameplayWorker({ invitedEntry: async (_input, binding) => {
    assert.equal(binding, entryEnv);
    called++;
    return new Response(null, { status: 204 });
  } });
  assert.equal((await worker.fetch(request(start), entryEnv)).status, 204);
  assert.equal((await worker.fetch(request(login, "https://other.example.test"), entryEnv)).status, 403);
  assert.equal((await worker.fetch(request(start), { ALLOWED_ORIGIN: origin })).status, 503);
  assert.equal((await worker.fetch(request(start), { DB: {} })).status, 503);
  assert.equal((await worker.fetch(request("/v1/invited/issue"), env)).status, 404);
  assert.equal(called, 1);
});
