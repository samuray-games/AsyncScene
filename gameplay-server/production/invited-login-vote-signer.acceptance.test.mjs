// Synthetic acceptance fixture only: this exercises the production device-key
// binding codec and K1 request verifier at their trusted-session boundary.
// It does not execute the invited-login proof/commit flow or claim that a
// production caller currently connects that flow to the browser session.

import assert from "node:assert/strict";
import test from "node:test";
import { webcrypto } from "node:crypto";
import { bindInvitedGameDeviceKeyBinding } from "./invited-game-device-key-binding.mjs";
import { createK1RequestVerifier } from "./k1-request-auth.mjs";

const DESTINATION = "https://game.invalid";
const METHOD = "POST";
const PATH = "/v1/test-signed-operation";
const SESSION_ID = "synthetic_session_id_0001";
const ACTOR_ID = "synthetic_actor_id_0001";
const NONCE = "synthetic_nonce_0000001";
const NOW_MS = 1_800_000_000_000;
const BINDING_VERSION = "INVITED-GAME-DEVICE-KEY-BINDING-V1";
const SETTINGS = Object.freeze({ maxClockSkewMs: 60_000, maxBodyBytes: 1_024 });

async function makeKeyPair() {
  const pair = await webcrypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  return {
    privateKey: pair.privateKey,
    publicJwk: await webcrypto.subtle.exportKey("jwk", pair.publicKey),
  };
}

async function spkiSha256(publicJwk) {
  const publicKey = await webcrypto.subtle.importKey(
    "jwk",
    publicJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["verify"],
  );
  const spki = await webcrypto.subtle.exportKey("spki", publicKey);
  const digest = new Uint8Array(await webcrypto.subtle.digest("SHA-256", spki));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function makeSignedRequest(privateKey) {
  const bodyText = '{"choice":"A"}';
  const bodyBytes = new TextEncoder().encode(bodyText);
  const digest = new Uint8Array(await webcrypto.subtle.digest("SHA-256", bodyBytes));
  const bodySha256 = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  const timestamp = NOW_MS - 10;
  const canonical = [
    "K1-SIG-V1",
    METHOD,
    PATH,
    bodySha256,
    NONCE,
    String(timestamp),
    SESSION_ID,
  ].join("\n");
  const signature = new Uint8Array(await webcrypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    privateKey,
    new TextEncoder().encode(canonical),
  ));
  return new Request(DESTINATION + PATH, {
    method: METHOD,
    headers: {
      "Session-Id": SESSION_ID,
      "Signature-Nonce": NONCE,
      "Signature-Timestamp": String(timestamp),
      "Signature": Buffer.from(signature).toString("base64url"),
    },
    body: bodyText,
  });
}

function trustedSession(devicePublicKeyJwk) {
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
    devicePublicKeyJwk,
  };
}

function makeVerifier(resolveTrustedSession) {
  return createK1RequestVerifier({
    expectedDestinationOrigin: DESTINATION,
    expectedMethod: METHOD,
    expectedPath: PATH,
    approvedSettings: SETTINGS,
    resolveTrustedSession,
    now: () => NOW_MS,
    cryptoProvider: webcrypto,
  });
}

test("accepts the browser vote signer bound to a synthetic trusted session, distinct from the credential key", async () => {
  const credentialKey = await makeKeyPair();
  const voteKey = await makeKeyPair();
  assert.notDeepEqual(credentialKey.publicJwk, voteKey.publicJwk);

  // The digest is synthetic trusted-proof output. This tests the existing
  // binding codec, not credential verification or the missing login composition.
  const binding = await bindInvitedGameDeviceKeyBinding({
    version: BINDING_VERSION,
    publicJwk: voteKey.publicJwk,
    devicePublicKeySha256: await spkiSha256(voteKey.publicJwk),
  });
  assert.deepEqual(binding, { outcome: "bound" });

  const session = trustedSession(voteKey.publicJwk);
  const verify = makeVerifier(async sessionId => sessionId === SESSION_ID ? session : null);
  const result = await verify(await makeSignedRequest(voteKey.privateKey));

  assert.equal(result.ok, true);
  assert.equal(result.verifiedRequest.sessionId, SESSION_ID);
  assert.equal(result.verifiedRequest.actorId, ACTOR_ID);
});

test("fails closed when the trusted resolver has no session or the session has no key binding", async () => {
  const signer = await makeKeyPair();
  const request = await makeSignedRequest(signer.privateKey);

  const missingSession = await makeVerifier(async () => null)(request);
  assert.deepEqual(missingSession, { ok: false, reason: "unauthorized" });

  const unboundSession = trustedSession(null);
  const missingKeyBinding = await makeVerifier(async () => unboundSession)(request);
  assert.deepEqual(missingKeyBinding, { ok: false, reason: "unauthorized" });
});

test("fails closed when a different browser key signs for the session-bound vote key", async () => {
  const boundVoteKey = await makeKeyPair();
  const otherBrowserKey = await makeKeyPair();
  const session = trustedSession(boundVoteKey.publicJwk);
  const verify = makeVerifier(async () => session);
  const result = await verify(await makeSignedRequest(otherBrowserKey.privateKey));

  assert.deepEqual(result, { ok: false, reason: "unauthorized" });
});
