import assert from "node:assert/strict";
import test from "node:test";
import { createInvitedEntryHttpAdapter } from "./invited-entry-http-adapter.mjs";

const PAGE_ORIGIN = "https://game.example.test";
const API_ORIGIN = "https://api.example.test";
const GAME_KEY = "server-only-game-key";
const REGISTRATION_PATH = "/v1/invited/registration";
const LOGIN_PATH = "/v1/invited/login";
const LOGIN_BEGIN_PATH = "/v1/invited/login/begin";
const SESSION_ID = "opaque_session_id_0001";
const CEREMONY_ID = "ceremony_000000000001";
const DIGEST = "a".repeat(64);
const DEVICE_HASH = "b".repeat(64);
const utf8 = new TextEncoder();

function registrationAuthority(register) {
  return Object.freeze({ register });
}

function loginComposition(finishInvitedLoginV1) {
  return Object.freeze({ finishInvitedLoginV1 });
}

function loginBeginAuthority(beginInvitedLoginV1) {
  return Object.freeze({ beginInvitedLoginV1 });
}

function adapter({ register = async () => Object.freeze({ outcome: "registered" }),
  finish = async () => Object.freeze({ outcome: "committed", sessionId: SESSION_ID }),
  begin = async () => Object.freeze({ outcome: "unavailable" }), enableBegin = false,
  gameKey = GAME_KEY, destinationOrigin = API_ORIGIN,
  allowedPageOrigins = [PAGE_ORIGIN] } = {}) {
  return createInvitedEntryHttpAdapter({
    registrationAuthority: registrationAuthority(register),
    loginComposition: loginComposition(finish),
    loginBeginAuthority: loginBeginAuthority(begin),
    enableLoginBegin: enableBegin,
    gameKey,
    expectedDestinationOrigin: destinationOrigin,
    allowedPageOrigins,
  });
}

function request(path, body, { method = "POST", headers = {}, destinationOrigin = API_ORIGIN,
  pageOrigin = null } = {}) {
  return new Request(destinationOrigin + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(pageOrigin === null ? {} : { Origin: pageOrigin }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function assertNoStore(response) {
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
}

test("requires trusted ports and server-owned route configuration", () => {
  assert.throws(() => createInvitedEntryHttpAdapter(), /canonical HTTPS destination origin/);
  assert.throws(() => createInvitedEntryHttpAdapter({
    expectedDestinationOrigin: API_ORIGIN,
    allowedPageOrigins: [],
  }), /server-owned game key/);
  assert.throws(() => createInvitedEntryHttpAdapter({
    expectedDestinationOrigin: API_ORIGIN,
    allowedPageOrigins: [],
    gameKey: GAME_KEY,
  }), /Trusted registration and private login callbacks/);
  assert.throws(() => createInvitedEntryHttpAdapter({
    registrationAuthority: registrationAuthority(async () => ({ outcome: "registered" })),
    loginComposition: loginComposition(async () => ({ outcome: "rejected" })),
    gameKey: GAME_KEY,
    allowedPageOrigins: [PAGE_ORIGIN],
    expectedDestinationOrigin: "https://game.example.test/path",
  }), /canonical HTTPS destination origin/);
  assert.throws(() => createInvitedEntryHttpAdapter({
    registrationAuthority: registrationAuthority(async () => ({ outcome: "registered" })),
    loginComposition: loginComposition(async () => ({ outcome: "rejected" })),
    gameKey: GAME_KEY,
    expectedDestinationOrigin: API_ORIGIN,
  }), /explicit array of canonical HTTPS page origins/);
  assert.throws(() => createInvitedEntryHttpAdapter({
    registrationAuthority: registrationAuthority(async () => ({ outcome: "registered" })),
    loginComposition: loginComposition(async () => ({ outcome: "rejected" })),
    gameKey: GAME_KEY,
    expectedDestinationOrigin: API_ORIGIN,
    allowedPageOrigins: ["https://game.example.test/path"],
  }), /explicit array of canonical HTTPS page origins/);
});

test("registers through the existing authority with only server-owned gameKey", async () => {
  let received;
  const handle = adapter({
    register: async input => {
      received = input;
      return Object.freeze({ outcome: "registered" });
    },
  });
  const response = await handle(request(REGISTRATION_PATH, {
    proofEnvelope: { proof: "synthetic-proof" },
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { outcome: "registered" });
  assert.equal(received.gameKey, GAME_KEY);
  assert.deepEqual(Object.keys(received).sort(), ["gameKey", "proofEnvelope"]);
  assertNoStore(response);
});

test("registration exposes only bounded registered/already/rejected/unavailable outcomes", async () => {
  const body = { proofEnvelope: { proof: "synthetic-proof" } };
  for (const [outcome, status] of [
    ["already_registered", 200],
    ["rejected", 400],
    ["unavailable", 503],
  ]) {
    const handle = adapter({ register: async () => Object.freeze({ outcome }) });
    const response = await handle(request(REGISTRATION_PATH, body));
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { outcome });
    assertNoStore(response);
  }
  const invalidAuthority = adapter({ register: async () =>
    Object.freeze({ outcome: "registered", actorId: "must-not-leak" }) });
  const response = await invalidAuthority(request(REGISTRATION_PATH, body));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { outcome: "unavailable" });
});

test("rejects registration identity/configuration claims and malformed/oversized bodies before authority", async () => {
  let calls = 0;
  const handle = adapter({ register: async () => {
    calls += 1;
    return Object.freeze({ outcome: "registered" });
  } });
  for (const body of [
    { proofEnvelope: {}, gameKey: "client-key" },
    { proofEnvelope: {}, actorId: "client-identity" },
    { credentialEnrollmentEnvelope: {} },
    [],
    null,
  ]) {
    const response = await handle(request(REGISTRATION_PATH, body));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { outcome: "rejected" });
    assertNoStore(response);
  }
  const wrongType = await handle(new Request(API_ORIGIN + REGISTRATION_PATH, {
    method: "POST", headers: { "Content-Type": "text/plain" }, body: "{}",
  }));
  assert.equal(wrongType.status, 400);
  const oversized = await handle(new Request(API_ORIGIN + REGISTRATION_PATH, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Content-Length": "262145" },
    body: JSON.stringify({ proofEnvelope: { padding: "x".repeat(262_145) } }),
  }));
  assert.equal(oversized.status, 400);
  assert.equal(calls, 0);
});

test("login decodes bounded canonical bytes and returns only first committed session", async () => {
  let received;
  const assertionBytes = utf8.encode('{"id":"synthetic","type":"public-key"}');
  const encoded = Buffer.from(assertionBytes).toString("base64url");
  const handle = adapter({
    finish: async input => {
      received = input;
      return Object.freeze({ outcome: "committed", sessionId: SESSION_ID });
    },
  });
  const response = await handle(request(LOGIN_PATH, {
    ceremonyId: CEREMONY_ID,
    ceremonyDigest: DIGEST,
    devicePublicKeySha256: DEVICE_HASH,
    assertionBytesBase64url: encoded,
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { outcome: "committed", sessionId: SESSION_ID });
  assert.equal(received.ceremonyId, CEREMONY_ID);
  assert.deepEqual(received.assertionBytes, assertionBytes);
  assert.equal(received.assertionBytes instanceof Uint8Array, true);
  assertNoStore(response);
});

test("login rejects malformed, padded, noncanonical, unknown, empty, and oversized assertion input before authority", async () => {
  let calls = 0;
  const handle = adapter({ finish: async () => {
    calls += 1;
    return Object.freeze({ outcome: "committed", sessionId: SESSION_ID });
  } });
  const base = {
    ceremonyId: CEREMONY_ID,
    ceremonyDigest: DIGEST,
    devicePublicKeySha256: DEVICE_HASH,
    assertionBytesBase64url: "e30",
  };
  for (const body of [
    { ...base, assertionBytesBase64url: "" },
    { ...base, assertionBytesBase64url: "e30=" },
    { ...base, assertionBytesBase64url: "e3+" },
    { ...base, unexpected: true },
    { ...base, ceremonyId: "short" },
  ]) {
    const response = await handle(request(LOGIN_PATH, body));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { outcome: "rejected" });
    assertNoStore(response);
  }
  const oversized = Buffer.alloc(65_537).toString("base64url");
  const response = await handle(request(LOGIN_PATH, { ...base, assertionBytesBase64url: oversized }));
  assert.equal(response.status, 400);
  assert.equal(calls, 0);
});

test("login replay, rejection, and unavailable outcomes never issue a session", async () => {
  const body = {
    ceremonyId: CEREMONY_ID,
    ceremonyDigest: DIGEST,
    devicePublicKeySha256: DEVICE_HASH,
    assertionBytesBase64url: Buffer.from("synthetic").toString("base64url"),
  };
  for (const [outcome, status, expected] of [
    ["already_committed", 409, { outcome: "already_committed" }],
    ["rejected", 401, { outcome: "rejected" }],
    ["unavailable", 503, { outcome: "unavailable" }],
  ]) {
    const handle = adapter({ finish: async () => Object.freeze({ outcome }) });
    const response = await handle(request(LOGIN_PATH, body));
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), expected);
    assertNoStore(response);
  }
  const malformedAuthority = adapter({ finish: async () =>
    Object.freeze({ outcome: "committed", sessionId: "invalid", actorId: "must-not-leak" }) });
  const malformedResponse = await malformedAuthority(request(LOGIN_PATH, body));
  assert.equal(malformedResponse.status, 503);
  assert.deepEqual(await malformedResponse.json(), { outcome: "unavailable" });
});

test("begin route is unrecognized by default and accepts one synthetic trusted ceremony when enabled", async () => {
  let disabledCalls = 0;
  const disabled = adapter({ begin: async () => {
    disabledCalls += 1;
    return Object.freeze({ outcome: "unavailable" });
  } });
  assert.equal(await disabled(request(LOGIN_BEGIN_PATH, { proofEnvelope: { opaque: "synthetic" } })), null);
  assert.equal(disabledCalls, 0);

  const calls = [];
  const ceremony = Object.freeze({
    ceremonyId: CEREMONY_ID,
    challenge: "A".repeat(43),
    ceremonyDigest: "c".repeat(64),
    expiresAtMs: 1_800_000_000_000,
  });
  const enabled = adapter({ enableBegin: true, begin: async input => {
    calls.push(input);
    return Object.freeze({ outcome: "begun", ceremony });
  } });
  const proofEnvelope = { proof: "synthetic-invitation-proof" };
  const response = await enabled(request(LOGIN_BEGIN_PATH, { proofEnvelope }, { pageOrigin: PAGE_ORIGIN }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { outcome: "begun", ceremony });
  assert.deepEqual(Object.keys(calls[0]), ["proofEnvelope"]);
  assert.notEqual(calls[0].proofEnvelope, proofEnvelope);
  assert.deepEqual(calls[0].proofEnvelope, proofEnvelope);
  assert.equal(response.headers.get("access-control-allow-origin"), PAGE_ORIGIN);
  assertNoStore(response);

  for (const body of [
    { proofEnvelope: {}, actorId: "client-claimed" },
    { proofEnvelope: "not-an-object" },
    { proofEnvelope: {} },
  ]) {
    const rejected = await enabled(request(LOGIN_BEGIN_PATH, body));
    assert.equal(rejected.status, 400);
    assert.deepEqual(await rejected.json(), { outcome: "rejected" });
    assertNoStore(rejected);
  }
  assert.equal(calls.length, 1);
});

test("route selection, origin, query, method, and cookie failures are bounded", async () => {
  const handle = adapter();
  assert.equal(await handle(request("/v1/elsewhere", {})), null);
  const wrongMethod = await handle(request(LOGIN_PATH, undefined, { method: "GET" }));
  assert.equal(wrongMethod.status, 405);
  assertNoStore(wrongMethod);
  const wrongOrigin = await handle(request(LOGIN_PATH, {}, {
    destinationOrigin: "https://other.example.test",
  }));
  assert.equal(wrongOrigin.status, 404);
  const disallowedPage = await handle(request(LOGIN_PATH, {}, {
    pageOrigin: "https://other.example.test",
  }));
  assert.equal(disallowedPage.status, 403);
  assert.equal(disallowedPage.headers.get("access-control-allow-origin"), null);
  const query = await handle(request(LOGIN_PATH + "?next=elsewhere", {}));
  assert.equal(query.status, 404);
  const cookie = await handle(request(LOGIN_PATH, {}, { headers: { Cookie: "session=legacy" } }));
  assert.equal(cookie.status, 401);
});

test("browser POST checks page Origin separately and returns only the exact allowlisted CORS origin", async () => {
  let calls = 0;
  const handle = adapter({ register: async () => {
    calls += 1;
    return Object.freeze({ outcome: "registered" });
  } });
  const response = await handle(request(REGISTRATION_PATH, {
    proofEnvelope: { proof: "synthetic-proof" },
  }, { pageOrigin: PAGE_ORIGIN }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), PAGE_ORIGIN);
  assert.equal(response.headers.get("vary"), "Origin");
  assert.equal(response.headers.get("access-control-allow-credentials"), null);
  assertNoStore(response);

  const denied = await handle(request(REGISTRATION_PATH, {
    proofEnvelope: { proof: "synthetic-proof" },
  }, { pageOrigin: "https://unlisted.example.test" }));
  assert.equal(denied.status, 403);
  assert.deepEqual(await denied.json(), { outcome: "rejected" });
  assert.equal(denied.headers.get("access-control-allow-origin"), null);
  assert.equal(calls, 1);

  const noOrigin = await handle(request(REGISTRATION_PATH, {
    proofEnvelope: { proof: "synthetic-proof" },
  }));
  assert.equal(noOrigin.status, 200);
  assert.equal(noOrigin.headers.get("access-control-allow-origin"), null);
});

test("preflight is limited to both entry POST paths and Content-Type without credentials", async () => {
  const handle = adapter();
  for (const path of [REGISTRATION_PATH, LOGIN_PATH]) {
    const response = await handle(request(path, undefined, {
      method: "OPTIONS",
      pageOrigin: PAGE_ORIGIN,
      headers: {
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    }));
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-origin"), PAGE_ORIGIN);
    assert.equal(response.headers.get("access-control-allow-methods"), "POST");
    assert.equal(response.headers.get("access-control-allow-headers"), "Content-Type");
    assert.equal(response.headers.get("access-control-allow-credentials"), null);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.match(response.headers.get("vary"), /Origin/u);
    assert.match(response.headers.get("vary"), /Access-Control-Request-Method/u);
    assert.match(response.headers.get("vary"), /Access-Control-Request-Headers/u);
  }

  const deniedHeader = await handle(request(LOGIN_PATH, undefined, {
    method: "OPTIONS",
    pageOrigin: PAGE_ORIGIN,
    headers: {
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type, session-id, signature",
    },
  }));
  assert.equal(deniedHeader.status, 403);
  assert.equal(deniedHeader.headers.get("access-control-allow-headers"), null);

  const deniedMethod = await handle(request(LOGIN_PATH, undefined, {
    method: "OPTIONS",
    pageOrigin: PAGE_ORIGIN,
    headers: { "Access-Control-Request-Method": "GET" },
  }));
  assert.equal(deniedMethod.status, 403);

  const deniedOrigin = await handle(request(LOGIN_PATH, undefined, {
    method: "OPTIONS",
    pageOrigin: "https://unlisted.example.test",
    headers: { "Access-Control-Request-Method": "POST" },
  }));
  assert.equal(deniedOrigin.status, 403);

  assert.equal(await handle(request("/v1/votes", undefined, {
    method: "OPTIONS",
    pageOrigin: PAGE_ORIGIN,
    headers: { "Access-Control-Request-Method": "POST" },
  })), null);
});
