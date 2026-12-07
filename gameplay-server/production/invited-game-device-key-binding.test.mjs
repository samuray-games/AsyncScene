import assert from "node:assert/strict";
import test from "node:test";
import { webcrypto } from "node:crypto";
import { bindInvitedGameDeviceKeyBinding } from "./invited-game-device-key-binding.mjs";

const VERSION = "INVITED-GAME-DEVICE-KEY-BINDING-V1";
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

async function makeKeyAndDigest() {
  const pair = await webcrypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign", "verify"],
  );
  const publicJwk = await webcrypto.subtle.exportKey("jwk", pair.publicKey);
  const imported = await webcrypto.subtle.importKey(
    "jwk",
    publicJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["verify"],
  );
  const spkiDer = await webcrypto.subtle.exportKey("spki", imported);
  const digest = await webcrypto.subtle.digest("SHA-256", spkiDer);
  const devicePublicKeySha256 = Buffer.from(digest).toString("hex");
  return { publicJwk, devicePublicKeySha256 };
}

function request(publicJwk, devicePublicKeySha256) {
  return {
    version: VERSION,
    publicJwk,
    devicePublicKeySha256,
  };
}

function rejected(result) {
  assert.deepEqual(result, { outcome: "rejected" });
  assert.deepEqual(Reflect.ownKeys(result), ["outcome"]);
}

test("binds only the canonical SPKI DER digest of a verified-proof public JWK", async () => {
  const key = await makeKeyAndDigest();
  const result = await bindInvitedGameDeviceKeyBinding(request(key.publicJwk, key.devicePublicKeySha256));
  assert.deepEqual(result, { outcome: "bound" });
  assert.deepEqual(Reflect.ownKeys(result), ["outcome"]);
});

test("rejects a different digest, uppercase hex and a JSON/JWK-body digest", async () => {
  const key = await makeKeyAndDigest();
  const wrong = (key.devicePublicKeySha256[0] === "0" ? "1" : "0")
    + key.devicePublicKeySha256.slice(1);
  rejected(await bindInvitedGameDeviceKeyBinding(request(key.publicJwk, wrong)));
  rejected(await bindInvitedGameDeviceKeyBinding(
    request(key.publicJwk, "A".repeat(64)),
  ));

  const jsonDigest = Buffer.from(
    await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(key.publicJwk))),
  ).toString("hex");
  assert.notEqual(jsonDigest, key.devicePublicKeySha256);
  rejected(await bindInvitedGameDeviceKeyBinding(request(key.publicJwk, jsonDigest)));
});

test("rejects private material, unknown fields, unsupported curves and invalid JWK metadata", async () => {
  const key = await makeKeyAndDigest();
  rejected(await bindInvitedGameDeviceKeyBinding(request({ ...key.publicJwk, d: "private" }, key.devicePublicKeySha256)));
  rejected(await bindInvitedGameDeviceKeyBinding(request({ ...key.publicJwk, kid: "unknown" }, key.devicePublicKeySha256)));
  rejected(await bindInvitedGameDeviceKeyBinding(request({ ...key.publicJwk, crv: "P-384" }, key.devicePublicKeySha256)));
  rejected(await bindInvitedGameDeviceKeyBinding(request({ ...key.publicJwk, kty: "RSA" }, key.devicePublicKeySha256)));
  rejected(await bindInvitedGameDeviceKeyBinding(request({ ...key.publicJwk, key_ops: ["sign", "verify"] }, key.devicePublicKeySha256)));
  rejected(await bindInvitedGameDeviceKeyBinding(request({ ...key.publicJwk, ext: false }, key.devicePublicKeySha256)));
  rejected(await bindInvitedGameDeviceKeyBinding(request({ ...key.publicJwk, use: "enc" }, key.devicePublicKeySha256)));
  rejected(await bindInvitedGameDeviceKeyBinding(request({ ...key.publicJwk, alg: "RS256" }, key.devicePublicKeySha256)));
});

test("rejects wrong binding versions", async () => {
  const key = await makeKeyAndDigest();
  const input = request(key.publicJwk, key.devicePublicKeySha256);
  input.version = "INVITED-GAME-DEVICE-KEY-BINDING-V0";
  rejected(await bindInvitedGameDeviceKeyBinding(input));
});

test("rejects malformed or non-canonical P-256 coordinates and off-curve points", async () => {
  const key = await makeKeyAndDigest();
  rejected(await bindInvitedGameDeviceKeyBinding(
    request({ ...key.publicJwk, x: key.publicJwk.x.slice(1) }, key.devicePublicKeySha256),
  ));

  const last = ALPHABET.indexOf(key.publicJwk.x.at(-1));
  const nonCanonicalLast = ALPHABET[(last & 0b110000) | 0b000001];
  rejected(await bindInvitedGameDeviceKeyBinding(
    request({ ...key.publicJwk, x: key.publicJwk.x.slice(0, -1) + nonCanonicalLast }, key.devicePublicKeySha256),
  ));
  rejected(await bindInvitedGameDeviceKeyBinding(
    request({ ...key.publicJwk, x: "A".repeat(43), y: "A".repeat(43) }, key.devicePublicKeySha256),
  ));
});

test("rejects ambiguous records, accessors and malformed trusted-proof digests", async () => {
  const key = await makeKeyAndDigest();
  rejected(await bindInvitedGameDeviceKeyBinding({
    ...request(key.publicJwk, key.devicePublicKeySha256),
    proof: { devicePublicKeySha256: key.devicePublicKeySha256 },
  }));
  rejected(await bindInvitedGameDeviceKeyBinding(request(key.publicJwk, "a".repeat(63))));

  let getterCalled = false;
  const accessorInput = {};
  Object.defineProperty(accessorInput, "version", {
    enumerable: true,
    get() { getterCalled = true; return VERSION; },
  });
  accessorInput.publicJwk = key.publicJwk;
  accessorInput.devicePublicKeySha256 = key.devicePublicKeySha256;
  rejected(await bindInvitedGameDeviceKeyBinding(accessorInput));
  assert.equal(getterCalled, false);
});
