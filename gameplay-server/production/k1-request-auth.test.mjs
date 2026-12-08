import assert from "node:assert/strict";
import test from "node:test";
import { webcrypto } from "node:crypto";
import { createK1RequestVerifier } from "./k1-request-auth.mjs";

const DESTINATION = "https://game.invalid";
const METHOD = "POST";
const PATH = "/v1/test-signed-operation";
const SESSION_ID = "synthetic_session_id_01";
const ACTOR_ID = "trusted_fixture_actor";
const NONCE = "synthetic_nonce_0001";
const NOW_MS = 1_800_000_000_000;
const SETTINGS = Object.freeze({
  maxClockSkewMs: 60_000,
  maxBodyBytes: 1_024,
});

function makeTrustedSession(overrides = {}) {
  return {
    sessionId: SESSION_ID,
    active: true,
    revokedAt: null,
    apiOrigin: DESTINATION,
    actorId: ACTOR_ID,
    expiresAtMs: NOW_MS + 60_000,
    sessionEpoch: 4,
    currentSessionEpoch: 4,
    actorEpoch: 7,
    currentActorEpoch: 7,
    deviceKeyEpoch: 2,
    currentDeviceKeyEpoch: 2,
    devicePublicKeyJwk: null,
    ...overrides,
  };
}

function makeVerifier({
  trustedSession,
  approvedSettings = SETTINGS,
  resolver = async sessionId => sessionId === SESSION_ID
    ? makeTrustedSession(trustedSession)
    : null,
  now = () => NOW_MS,
} = {}) {
  return createK1RequestVerifier({
    expectedDestinationOrigin: DESTINATION,
    expectedMethod: METHOD,
    expectedPath: PATH,
    approvedSettings,
    resolveTrustedSession: resolver,
    now,
    cryptoProvider: webcrypto,
  });
}

async function makeSignedRequest({
  bodyText = ' {\n "actorId":"attacker_supplied","move":"синтетический" }\n',
  method = METHOD,
  path = PATH,
  origin = DESTINATION,
  timestamp = NOW_MS - 10,
  nonce = NONCE,
  sessionId = SESSION_ID,
} = {}) {
  const keyPair = await webcrypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const publicJwk = await webcrypto.subtle.exportKey("jwk", keyPair.publicKey);
  const bodyBytes = new TextEncoder().encode(bodyText);
  const digest = new Uint8Array(
    await webcrypto.subtle.digest("SHA-256", bodyBytes),
  );
  const bodySha256 = Array.from(
    digest,
    byte => byte.toString(16).padStart(2, "0"),
  ).join("");
  const canonical = [
    "K1-SIG-V1",
    method,
    path,
    bodySha256,
    nonce,
    String(timestamp),
    sessionId,
  ].join("\n");
  const signature = new Uint8Array(await webcrypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    keyPair.privateKey,
    new TextEncoder().encode(canonical),
  ));
  const signatureBase64Url = btoa(
    Array.from(signature, byte => String.fromCharCode(byte)).join(""),
  ).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");

  const request = new Request(origin + path, {
    method,
    headers: {
      "Session-Id": sessionId,
      "Signature-Nonce": nonce,
      "Signature-Timestamp": String(timestamp),
      "Signature": signatureBase64Url,
    },
    body: bodyText,
  });
  return { request, publicJwk, bodyText, bodySha256 };
}

function verifierForKey(publicJwk, options = {}) {
  return makeVerifier({
    ...options,
    trustedSession: { devicePublicKeyJwk: publicJwk, ...options.trustedSession },
  });
}

test("accepts exact K1 proof and returns trusted facts without trusting body identity", async () => {
  let resolverCalls = 0;
  let resolvedArgument;
  const signed = await makeSignedRequest();
  const verifier = verifierForKey(signed.publicJwk, {
    resolver: async sessionId => {
      resolverCalls++;
      resolvedArgument = sessionId;
      return makeTrustedSession({ devicePublicKeyJwk: signed.publicJwk });
    },
  });

  const result = await verifier(signed.request);
  assert.equal(result.ok, true);
  assert.equal(result.verifiedRequest.actorId, ACTOR_ID);
  assert.equal(result.verifiedRequest.sessionId, SESSION_ID);
  assert.equal(result.verifiedRequest.bodySha256, signed.bodySha256);
  assert.equal(result.verifiedRequest.method, METHOD);
  assert.equal(resolvedArgument, SESSION_ID);
  assert.equal(resolverCalls, 1);
});

test("verifier reports proof facts but does not consume a nonce or create an effect", async () => {
  const signed = await makeSignedRequest();
  const verifier = verifierForKey(signed.publicJwk);
  const first = await verifier(signed.request);
  const second = await verifier(signed.request);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(first.verifiedRequest.nonce, NONCE);
});

test("rejects method, path, origin, or unchanged-body mismatches", async () => {
  const signed = await makeSignedRequest();
  const verifier = verifierForKey(signed.publicJwk);
  const headers = Object.fromEntries(signed.request.headers.entries());

  const wrongMethod = new Request(DESTINATION + PATH, {
    method: "PUT",
    headers,
    body: signed.bodyText,
  });
  const wrongPath = new Request(DESTINATION + "/v1/other-operation", {
    method: METHOD,
    headers,
    body: signed.bodyText,
  });
  const wrongOrigin = new Request("https://other.invalid" + PATH, {
    method: METHOD,
    headers,
    body: signed.bodyText,
  });
  const changedBody = new Request(DESTINATION + PATH, {
    method: METHOD,
    headers,
    body: '{"actorId":"attacker_supplied","move":"different"}',
  });

  for (const request of [wrongMethod, wrongPath, wrongOrigin, changedBody]) {
    assert.deepEqual(await verifier(request), { ok: false, reason: "unauthorized" });
  }
});

test("rejects expired signatures, revoked sessions, and epoch mismatches", async () => {
  const timestampExpired = await makeSignedRequest({ timestamp: NOW_MS - SETTINGS.maxClockSkewMs - 1 });
  assert.equal((await verifierForKey(timestampExpired.publicJwk)(timestampExpired.request)).ok, false);

  const revoked = await makeSignedRequest();
  assert.equal((await verifierForKey(revoked.publicJwk, {
    trustedSession: { revokedAt: NOW_MS - 1 },
  })(revoked.request)).ok, false);

  const sessionEpochMismatch = await makeSignedRequest();
  assert.equal((await verifierForKey(sessionEpochMismatch.publicJwk, {
    trustedSession: { sessionEpoch: 3, currentSessionEpoch: 4 },
  })(sessionEpochMismatch.request)).ok, false);

  const actorEpochMismatch = await makeSignedRequest();
  assert.equal((await verifierForKey(actorEpochMismatch.publicJwk, {
    trustedSession: { actorEpoch: 6, currentActorEpoch: 7 },
  })(actorEpochMismatch.request)).ok, false);

  const deviceEpochMismatch = await makeSignedRequest();
  assert.equal((await verifierForKey(deviceEpochMismatch.publicJwk, {
    trustedSession: { deviceKeyEpoch: 1, currentDeviceKeyEpoch: 2 },
  })(deviceEpochMismatch.request)).ok, false);
});

test("fails closed for expired trusted session, wrong destination, and unapproved settings", async () => {
  const expired = await makeSignedRequest();
  assert.equal((await verifierForKey(expired.publicJwk, {
    trustedSession: { expiresAtMs: NOW_MS },
  })(expired.request)).ok, false);

  const wrongDestination = await makeSignedRequest();
  assert.equal((await verifierForKey(wrongDestination.publicJwk, {
    trustedSession: { apiOrigin: "https://other.invalid" },
  })(wrongDestination.request)).ok, false);

  const missingBounds = await makeSignedRequest();
  const verifier = makeVerifier({
    trustedSession: { devicePublicKeyJwk: missingBounds.publicJwk },
    approvedSettings: { maxClockSkewMs: 0, maxBodyBytes: undefined },
  });
  assert.deepEqual(await verifier(missingBounds.request), {
    ok: false,
    reason: "unavailable",
  });
});

test("rejects missing or malformed signature headers and oversized bodies", async () => {
  const signed = await makeSignedRequest();
  const verifier = verifierForKey(signed.publicJwk);
  const missing = new Request(DESTINATION + PATH, {
    method: METHOD,
    body: signed.bodyText,
  });
  assert.equal((await verifier(missing)).ok, false);

  const malformedHeaders = Object.fromEntries(signed.request.headers.entries());
  malformedHeaders.Signature = "not-a-base64url-signature!";
  const malformed = new Request(DESTINATION + PATH, {
    method: METHOD,
    headers: malformedHeaders,
    body: signed.bodyText,
  });
  assert.equal((await verifier(malformed)).ok, false);

  const oversized = await makeSignedRequest({
    bodyText: "x".repeat(40),
  });
  const smallBoundVerifier = makeVerifier({
    trustedSession: { devicePublicKeyJwk: oversized.publicJwk },
    approvedSettings: { maxClockSkewMs: SETTINGS.maxClockSkewMs, maxBodyBytes: 16 },
  });
  assert.equal((await smallBoundVerifier(oversized.request)).ok, false);
});
