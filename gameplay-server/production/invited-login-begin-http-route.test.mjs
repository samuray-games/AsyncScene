import assert from "node:assert/strict";
import test from "node:test";
import { createInvitedLoginBeginHttpRoute } from "./invited-login-begin-http-route.mjs";

const api = "https://api.example.test";
const page = "https://game.example.test";
const path = "/v1/invited/login/begin";
const ceremony = Object.freeze({ ceremonyId: "ceremony_000000000001",
  challenge: "c".repeat(43), ceremonyDigest: "d".repeat(64), expiresAtMs: 1_800_000_300_000 });
function fixture(begin = async () => ({ outcome: "begun", ceremony })) {
  let calls = 0;
  const handler = createInvitedLoginBeginHttpRoute({
    beginAuthority: { async beginInvitedLoginV1(input) { calls++; assert.deepEqual(Object.keys(input), ["proofEnvelope"]); return begin(input); } },
    expectedDestinationOrigin: api, allowedPageOrigins: [page],
  });
  return { handler, get calls() { return calls; } };
}
function request(body, { origin = page, headers = {}, url = api + path } = {}) {
  return new Request(url, { method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin, ...headers },
    body: JSON.stringify(body) });
}

test("allowed JSON preflight is narrow", async () => {
  const f = fixture();
  const request = new Request(api + path, { method: "OPTIONS", headers: {
    Origin: page, "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "Content-Type",
  } });
  const response = await f.handler(request);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), page);
  assert.equal(response.headers.get("Access-Control-Allow-Methods"), "POST");
  assert.equal(f.calls, 0);
});

test("valid invitation returns bounded no-store ceremony and no session", async () => {
  const f = fixture();
  const res = await f.handler(request({ proofEnvelope: { signed: "synthetic" } }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(await res.json(), { outcome: "begun", ceremony });
  assert.equal(f.calls, 1);
});

test("rejected invitation and failed persistence expose no ceremony/session", async () => {
  for (const [outcome, status] of [["rejected", 401], ["unavailable", 503]]) {
    const f = fixture(async () => ({ outcome }));
    const res = await f.handler(request({ proofEnvelope: { signed: "synthetic" } }));
    assert.equal(res.status, status);
    assert.deepEqual(await res.json(), { outcome });
  }
});

test("caller identity claims, cookies and foreign origins are rejected before authority", async () => {
  const f = fixture();
  for (const body of [{ proofEnvelope: {}, actorId: "caller" }, { proofEnvelope: {}, deviceId: "caller" },
    { proofEnvelope: {}, sessionEpoch: 9 }, { proofEnvelope: {}, credentialId: "caller" }, []]) {
    assert.equal((await f.handler(request(body)).then(r => r)).status, 400);
  }
  assert.equal((await f.handler(request({ proofEnvelope: {} }, { headers: { Cookie: "session=x" } }))).status, 401);
  assert.equal((await f.handler(request({ proofEnvelope: {} }, { origin: "https://evil.example.test" }))).status, 403);
  assert.equal(await f.handler(request({ proofEnvelope: {} }, { url: api + "/elsewhere" })), null);
  assert.equal(f.calls, 0);
});
