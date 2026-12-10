import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import test from "node:test";
import cbor from "cbor";
import {
  createInvitedRegistrationLinkAuthorityWithSimpleWebAuthn,
  createInvitedRegistrationWebAuthnVerifier,
} from "./invited-registration-webauthn-adapter.mjs";

const ISSUER = "invited-registration-v1";
const ACTOR_ID = `invite_${"a".repeat(64)}`;
const ORIGIN = "https://play.example.test";
const RP_ID = "example.test";
const b64url = value => Buffer.from(value).toString("base64url");

function registrationFixture({ challengeBytes, origin = ORIGIN, rpId = RP_ID } = {}) {
  const challenge = challengeBytes ?? randomBytes(32);
  const credentialId = randomBytes(20);
  const { publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  const cosePublicKey = cbor.encode(new Map([
    [1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, "base64url")],
    [-3, Buffer.from(jwk.y, "base64url")],
  ]));
  const authData = Buffer.alloc(37 + 16 + 2 + credentialId.byteLength + cosePublicKey.byteLength);
  createHash("sha256").update(rpId).digest().copy(authData, 0);
  authData[32] = 0x45; // user present, user verified, and attested credential data
  authData.writeUInt32BE(0, 33);
  let offset = 37 + 16;
  authData.writeUInt16BE(credentialId.byteLength, offset);
  offset += 2;
  credentialId.copy(authData, offset);
  offset += credentialId.byteLength;
  cosePublicKey.copy(authData, offset);
  const clientDataJSON = Buffer.from(JSON.stringify({
    type: "webauthn.create", challenge: b64url(challenge), origin,
  }));
  const attestationObject = cbor.encode(new Map([
    ["fmt", "none"], ["attStmt", new Map()], ["authData", authData],
  ]));
  const credentialIdBase64url = b64url(credentialId);
  return {
    challenge,
    response: {
      id: credentialIdBase64url,
      rawId: credentialIdBase64url,
      type: "public-key",
      response: { clientDataJSON: b64url(clientDataJSON), attestationObject: b64url(attestationObject), transports: [] },
      clientExtensionResults: {},
    },
  };
}

function context(challengeBytes) {
  return Object.freeze({ expectedIssuer: ISSUER, expectedActorId: ACTOR_ID,
    expectedOrigin: ORIGIN, expectedRpId: RP_ID,
    expectedChallengeBytes: challengeBytes, requireUserVerification: true });
}

test("SimpleWebAuthn verifies the stored challenge and maps only the verified credential", async () => {
  const fixture = registrationFixture();
  const verify = createInvitedRegistrationWebAuthnVerifier();
  const result = await verify(fixture.response, context(fixture.challenge));
  assert.deepEqual(Object.keys(result).sort(), ["actorId", "challengeBytes", "counter", "credentialId",
    "issuer", "origin", "publicKeyCose", "rpId", "userVerified", "verified"].sort());
  assert.equal(result.verified, true);
  assert.equal(result.issuer, ISSUER);
  assert.equal(result.actorId, ACTOR_ID);
  assert.equal(result.origin, ORIGIN);
  assert.equal(result.rpId, RP_ID);
  assert.equal(result.userVerified, true);
  assert.equal(result.credentialId, fixture.response.id);
  assert.ok(result.publicKeyCose instanceof Uint8Array);
  assert.ok(result.publicKeyCose.byteLength > 0);
  assert.equal(result.counter, 0);
  assert.deepEqual(result.challengeBytes, fixture.challenge);
});

test("wrong challenge, wrong origin, and non-HTTPS server context fail closed", async () => {
  const fixture = registrationFixture();
  const verify = createInvitedRegistrationWebAuthnVerifier();
  assert.equal(await verify(fixture.response, context(randomBytes(32))), null);
  assert.equal(await verify(fixture.response, Object.freeze({ ...context(fixture.challenge),
    expectedOrigin: "https://evil.example.test" })), null);
  assert.equal(await verify(fixture.response, Object.freeze({ ...context(fixture.challenge),
    expectedOrigin: "http://play.example.test" })), null);
});

test("the explicit server factory wires the verifier without adding defaults", () => {
  const authority = createInvitedRegistrationLinkAuthorityWithSimpleWebAuthn({
    db: { prepare() {}, batch() {} }, expectedIssuer: ISSUER, expectedContext: "owner-link-passkey-v1",
    expectedOrigin: ORIGIN, expectedRpId: RP_ID, rpName: "Fixture game",
    maxInviteLifetimeMs: 60_000, registrationLifetimeMs: 30_000, webauthnTimeoutMs: 20_000,
    authorizeOwnerIssuance: async () => true, matchGameKey: async () => ({ matched: false }),
    allocateId: async () => "registration_000000000001", now: () => 1_900_000_000_000,
  });
  assert.equal(typeof authority.registrationAuthority.register, "function");
  assert.throws(() => createInvitedRegistrationLinkAuthorityWithSimpleWebAuthn({
    verifyWebAuthnRegistration: async () => ({ verified: true }),
  }), /server-owned SimpleWebAuthn verifier factory/u);
});
