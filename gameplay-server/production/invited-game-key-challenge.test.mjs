import assert from "node:assert/strict";
import test from "node:test";
import { webcrypto } from "node:crypto";
import {
  issueInvitedGameKeyChallenge,
  verifyInvitedGameKeyChallenge,
} from "./invited-game-key-challenge.mjs";

const VERSION = "INVITED-GAME-KEY-CHALLENGE-V1";

async function makeGameKey() {
  const pair = await webcrypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign", "verify"],
  );
  return webcrypto.subtle.exportKey("jwk", pair.publicKey);
}

async function expectedFingerprint(publicJwk) {
  const key = await webcrypto.subtle.importKey(
    "jwk",
    publicJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["verify"],
  );
  const der = await webcrypto.subtle.exportKey("spki", key);
  return Buffer.from(await webcrypto.subtle.digest("SHA-256", der)).toString("hex");
}

function issueRequest(publicJwk, purpose = "registration") {
  return { version: VERSION, purpose, publicJwk };
}

function verifyRequest(publicJwk, purpose, verifiedCeremonyChallengeBytes, expectedChallengeBytes) {
  return {
    version: VERSION,
    purpose,
    publicJwk,
    verifiedCeremonyChallengeBytes,
    expectedChallengeBytes,
  };
}

function rejected(result) {
  assert.deepEqual(result, { outcome: "rejected" });
  assert.deepEqual(Reflect.ownKeys(result), ["outcome"]);
}

test("issues fresh server-random bytes bound to the canonical SPKI game-key fingerprint", async () => {
  const publicJwk = await makeGameKey();
  const first = await issueInvitedGameKeyChallenge(issueRequest(publicJwk));
  const second = await issueInvitedGameKeyChallenge(issueRequest(publicJwk));
  assert.equal(first.outcome, "issued");
  assert.equal(second.outcome, "issued");
  assert.ok(first.challengeBytes instanceof Uint8Array);
  assert.ok(second.challengeBytes instanceof Uint8Array);
  assert.equal(first.challengeBytes.byteLength, second.challengeBytes.byteLength);
  assert.notDeepEqual(first.challengeBytes, second.challengeBytes);

  const result = await verifyInvitedGameKeyChallenge(
    verifyRequest(publicJwk, "registration", first.challengeBytes, first.challengeBytes),
  );
  assert.deepEqual(result, {
    outcome: "matched",
    devicePublicKeySha256: await expectedFingerprint(publicJwk),
  });
  assert.deepEqual(Reflect.ownKeys(result), ["outcome", "devicePublicKeySha256"]);
});

test("uses distinct registration and login purpose tags", async () => {
  const publicJwk = await makeGameKey();
  const registration = await issueInvitedGameKeyChallenge(issueRequest(publicJwk, "registration"));
  const login = await issueInvitedGameKeyChallenge(issueRequest(publicJwk, "login"));
  assert.equal(registration.outcome, "issued");
  assert.equal(login.outcome, "issued");

  rejected(await verifyInvitedGameKeyChallenge(
    verifyRequest(publicJwk, "login", registration.challengeBytes, registration.challengeBytes),
  ));
  rejected(await verifyInvitedGameKeyChallenge(
    verifyRequest(publicJwk, "registration", login.challengeBytes, login.challengeBytes),
  ));
});

test("requires the opaque verified bytes to equal this server-expected challenge exactly", async () => {
  const publicJwk = await makeGameKey();
  const issued = await issueInvitedGameKeyChallenge(issueRequest(publicJwk));
  const other = await issueInvitedGameKeyChallenge(issueRequest(publicJwk));
  const altered = new Uint8Array(issued.challengeBytes);
  altered[altered.length - 1] ^= 1;

  rejected(await verifyInvitedGameKeyChallenge(
    verifyRequest(publicJwk, "registration", altered, issued.challengeBytes),
  ));
  rejected(await verifyInvitedGameKeyChallenge(
    verifyRequest(publicJwk, "registration", issued.challengeBytes, other.challengeBytes),
  ));
});

test("accepts only the one bounded byte representation and exact challenge length", async () => {
  const publicJwk = await makeGameKey();
  const issued = await issueInvitedGameKeyChallenge(issueRequest(publicJwk));
  const byteBuffer = issued.challengeBytes.buffer.slice(
    issued.challengeBytes.byteOffset,
    issued.challengeBytes.byteOffset + issued.challengeBytes.byteLength,
  );

  for (const bytes of [
    byteBuffer,
    Buffer.from(issued.challengeBytes),
    Array.from(issued.challengeBytes),
    Buffer.from(issued.challengeBytes).toString("base64url"),
    new Uint8Array(issued.challengeBytes.length - 1),
  ]) {
    rejected(await verifyInvitedGameKeyChallenge(
      verifyRequest(publicJwk, "registration", bytes, issued.challengeBytes),
    ));
  }
});

test("rejects malformed, private, unsupported, accessor and oversized JWK inputs", async () => {
  const publicJwk = await makeGameKey();
  rejected(await issueInvitedGameKeyChallenge(issueRequest({ ...publicJwk, d: "private" })));
  rejected(await issueInvitedGameKeyChallenge(issueRequest({ ...publicJwk, kid: "unknown" })));
  rejected(await issueInvitedGameKeyChallenge(issueRequest({ ...publicJwk, crv: "P-384" })));
  rejected(await issueInvitedGameKeyChallenge(issueRequest({ ...publicJwk, x: "A".repeat(5000) })));

  let getterCalled = false;
  const accessor = {};
  Object.defineProperty(accessor, "kty", {
    enumerable: true,
    get() { getterCalled = true; return "EC"; },
  });
  accessor.crv = publicJwk.crv;
  accessor.x = publicJwk.x;
  accessor.y = publicJwk.y;
  rejected(await issueInvitedGameKeyChallenge(issueRequest(accessor)));
  assert.equal(getterCalled, false);
});

test("rejects malformed versions, extra fields and non-string purposes without coercion", async () => {
  const publicJwk = await makeGameKey();
  rejected(await issueInvitedGameKeyChallenge({
    ...issueRequest(publicJwk),
    extra: true,
  }));
  rejected(await issueInvitedGameKeyChallenge({
    ...issueRequest(publicJwk),
    version: "INVITED-GAME-KEY-CHALLENGE-V0",
  }));

  let coerced = false;
  const purpose = { toString() { coerced = true; return "registration"; } };
  rejected(await issueInvitedGameKeyChallenge(issueRequest(publicJwk, purpose)));
  assert.equal(coerced, false);

  const registration = await issueInvitedGameKeyChallenge(issueRequest(publicJwk, "registration"));
  const login = await issueInvitedGameKeyChallenge(issueRequest(publicJwk, "login"));
  const expectedDigest = await expectedFingerprint(publicJwk);
  assert.deepEqual(
    await verifyInvitedGameKeyChallenge(
      verifyRequest(publicJwk, "registration", registration.challengeBytes, registration.challengeBytes),
    ),
    { outcome: "matched", devicePublicKeySha256: expectedDigest },
  );
  assert.deepEqual(
    await verifyInvitedGameKeyChallenge(
      verifyRequest(publicJwk, "login", login.challengeBytes, login.challengeBytes),
    ),
    { outcome: "matched", devicePublicKeySha256: expectedDigest },
  );

  coerced = false;
  rejected(await verifyInvitedGameKeyChallenge(
    verifyRequest(publicJwk, purpose, registration.challengeBytes, registration.challengeBytes),
  ));
  assert.equal(coerced, false);
});
