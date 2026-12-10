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
