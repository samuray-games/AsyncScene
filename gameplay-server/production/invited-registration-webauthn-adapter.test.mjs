import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import test from "node:test";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createInvitedEntrySessionServerComposition } from "./invited-entry-session-server-composition.mjs";
import cbor from "cbor";
import {
  createInvitedRegistrationLinkAuthorityWithSimpleWebAuthn,
  createInvitedRegistrationWebAuthnVerifier,
} from "./invited-registration-webauthn-adapter.mjs";

const ISSUER = "invited-registration-v1";
const ACTOR_ID = `invite_${"a".repeat(64)}`;
const ORIGIN = "https://play.example.test";
const RP_ID = new URL(ORIGIN).hostname;
const b64url = value => Buffer.from(value).toString("base64url");

function registrationFixture({ challengeBytes, origin = ORIGIN, rpId = RP_ID } = {}) {
  const challenge = challengeBytes ?? randomBytes(32);
  const credentialId = randomBytes(20);
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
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
    privateKey,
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
  assert.deepEqual(result.challengeBytes, new Uint8Array(fixture.challenge));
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

const TABLE_SQL = `
CREATE TABLE gameplay_persons (person_id TEXT NOT NULL PRIMARY KEY, created_at_ms INTEGER NOT NULL);
CREATE TABLE gameplay_person_registration_requests (
  idempotency_key_sha256 TEXT NOT NULL PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES gameplay_persons(person_id) ON DELETE RESTRICT,
  created_at_ms INTEGER NOT NULL
);
`;

function sqliteD1() {
  const raw = new DatabaseSync(":memory:");
  raw.exec(TABLE_SQL);
  for (const name of ["identity-session-schema.sql", "invited-identity-enrollment-schema.sql",
    "invited-credential-canonical-schema.sql", "invited-login-canonical-state-schema.sql",
    "invited-login-proof-receipt-schema.sql"]) {
    raw.exec(readFileSync(new URL(`./${name}`, import.meta.url), "utf8"));
  }
  const db = {
    prepare(sql) {
      assert.equal(typeof sql, "string");
      // D1 prepared statements do not expose .sql or .values.
      return { bind(...values) { return { statement: sql, params: values,
        async first() { return raw.prepare(sql).get(...values) ?? null; },
        async all() { return { success: true, results: raw.prepare(sql).all(...values) }; },
        async run() { const result = raw.prepare(sql).run(...values);
          return { success: true, meta: { changes: Number(result.changes) } }; },
      }; } };
    },
    async batch(statements) {
      raw.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map(statement => {
          if (/^\s*SELECT\b/iu.test(statement.statement)) {
            return { success: true, results: raw.prepare(statement.statement).all(...statement.params), meta: { changes: 0 } };
          }
          const result = raw.prepare(statement.statement).run(...statement.params);
          return { success: true, results: [], meta: { changes: Number(result.changes) } };
        });
        raw.exec("COMMIT");
        return results;
      } catch (error) { try { raw.exec("ROLLBACK"); } catch {} throw error; }
    },
  };
  return { raw, db };
}

function signedAssertion(fixture, challenge, counter = 1) {
  const authData = Buffer.alloc(37);
  createHash("sha256").update(RP_ID).digest().copy(authData);
  authData[32] = 0x05; // user present and verified
  authData.writeUInt32BE(counter, 33);
  const clientDataJSON = Buffer.from(JSON.stringify({
    type: "webauthn.get", challenge, origin: ORIGIN,
  }));
  const signature = sign("sha256", Buffer.concat([
    authData, createHash("sha256").update(clientDataJSON).digest(),
  ]), fixture.privateKey);
  const { id } = fixture.response;
  return b64url(Buffer.from(JSON.stringify({
    id, rawId: id, type: "public-key", clientExtensionResults: {},
    response: { authenticatorData: b64url(authData), clientDataJSON: b64url(clientDataJSON),
      signature: b64url(signature) },
  })));
}

test("one invite registers once; the same keys can regain an expired session", async t => {
  const { raw, db } = sqliteD1();
  t.after(() => raw.close());
  let now = 1_900_000_000_000;
  const gameKey = "fixture-game-key";
  const sessionId = "session_000000000000001";
  const returnedId = "session_000000000000002";
  let sessionCount=0;
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const devicePublicJwk = publicKey.export({ format: "jwk" });
  let nextId = 0;
  const server = createInvitedEntrySessionServerComposition({
    identityDb: db, issuer: ISSUER, context: "owner-link-passkey-v1", audience: "gameplay-server",
    expectedOrigin: ORIGIN, expectedRPID: RP_ID, apiOrigin: ORIGIN, expectedDestinationOrigin: ORIGIN,
    allowedPageOrigins: [ORIGIN], rpName: "Fixture game",
    maxInviteLifetimeMs: 60_000, registrationLifetimeMs: 30_000, webauthnTimeoutMs: 20_000,
    proofLifetimeMs: 10_000, maxProofLifetimeMs: 30_000, maxAssertionBytes: 16_384,
    maxClockSkewMs: 1_000, sessionLifetimeMs: 60_000, gameKey,
    authorizeOwnerIssuance: async () => true,
    matchGameKey: async ({ gameKey: supplied, verifiedProof }) => ({
      matched: supplied === gameKey, publicKeySha256: verifiedProof.publicKeySha256,
      publicKeyJwk: devicePublicJwk,
    }),
    allocateId: async kind => kind.replaceAll("-", "_") + "_" + String(++nextId).padStart(16, "0"),
    allocateSessionId: async () => (++sessionCount===1 ? sessionId : returnedId),
    now: () => now,
  });
  async function post(path, body) {
    const response = await server.handleRequest(new Request(ORIGIN + path, {
      method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }));
    return { status: response.status, body: await response.json() };
  }

  const issued = await server.issueOwnerInvite({ expiresInMs: 60_000 });
  assert.equal(issued.outcome, "issued");
  const inviteToken = new URLSearchParams(new URL(issued.href).hash.slice(1)).get("invite");
  const begun = await post("/v1/invited/registration/start", {
    version: "INVITED-REGISTRATION-BEGIN-V1", inviteToken, devicePublicJwk,
  });
  assert.equal(begun.status, 200);
  assert.equal(begun.body.outcome, "pending");
  const fixture = registrationFixture({
    challengeBytes: Buffer.from(begun.body.publicKey.challenge, "base64url"),
  });
  const deviceProofSignatureBase64url = b64url(sign(
    "sha256", Buffer.from(begun.body.deviceKeyChallenge, "base64url"),
    { key: privateKey, dsaEncoding: "ieee-p1363" },
  ));
  const registered = await post("/v1/invited/registration", {
    version: "INVITED-PASSKEY-ENROLLMENT-V1", inviteToken, ceremonyId: begun.body.ceremonyId,
    devicePublicJwk, deviceProofSignatureBase64url, credentialEnvelope: fixture.response,
  });
  assert.equal(registered.status, 200);
  assert.equal(registered.body.outcome, "registered");
  const { ceremonyId, ceremonyDigest, challenge } = registered.body.loginCeremony;
  const login = {
    ceremonyId, ceremonyDigest, devicePublicKeySha256: begun.body.devicePublicKeySha256,
    assertionBytesBase64url: signedAssertion(fixture, challenge),
  };
  assert.deepEqual(await post("/v1/invited/login", login), {
    status: 200, body: { outcome: "committed", sessionId },
  });
  const replay = await post("/v1/invited/login", login);
  assert.deepEqual(replay, { status: 409, body: { outcome: "already_committed" } });
  const reused = await post("/v1/invited/registration/start", {
    version: "INVITED-REGISTRATION-BEGIN-V1", inviteToken, devicePublicJwk,
  });
  assert.deepEqual(reused, { status: 400, body: { outcome: "rejected" } });
  assert.deepEqual(raw.prepare("SELECT session_id FROM gameplay_identity_sessions").all().map(r => r.session_id),
    [sessionId]);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM gameplay_identity_login_proof_receipts").get().n, 1);
  const start = "/v1/invited/login/start";
  function deviceProof(issuedAtMs, signer=privateKey, previousSessionId=sessionId) {
    const input=["INVITED-RETURNING-START-V1",ORIGIN,previousSessionId,String(issuedAtMs)].join("\n");
    return {previousSessionId, issuedAtMs,
      deviceSignature:b64url(sign("sha256",Buffer.from(input),{key:signer,dsaEncoding:"ieee-p1363"}))};
  }
  const loginRowsBefore=raw.prepare("SELECT COUNT(*) AS n FROM gameplay_identity_login_ceremonies").get().n;
  assert.equal((await post(start,deviceProof(now))).status,400);
  now+=60001;
  assert.equal((await post(start,deviceProof(now-2000))).status,400);
  assert.equal((await post(start,deviceProof(now,fixture.privateKey))).status,400);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM gameplay_identity_login_ceremonies").get().n,loginRowsBefore);
  const proof=deviceProof(now);
  const regained=await post(start,proof);
  assert.equal(regained.status,200,JSON.stringify(regained));
  assert.equal(regained.body.rpId,RP_ID);
  assert.deepEqual(await post(start,proof),regained);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM gameplay_identity_sessions").get().n,1);
  const restored={
    ceremonyId:regained.body.ceremonyId, ceremonyDigest:regained.body.ceremonyDigest,
    devicePublicKeySha256:regained.body.devicePublicKeySha256,
    assertionBytesBase64url:signedAssertion(fixture,regained.body.challenge,2),
  };
  assert.deepEqual(await post("/v1/invited/login",restored),{
    status:200,body:{outcome:"committed",sessionId:returnedId},
  });
  assert.equal((await post(start,proof)).status,400);
  const sessions=raw.prepare("SELECT session_id,person_id,device_id,expires_at_ms FROM gameplay_identity_sessions ORDER BY expires_at_ms").all();
  assert.deepEqual(sessions.map(x=>x.session_id),[sessionId,returnedId]);
  assert.equal(sessions[0].person_id,sessions[1].person_id);
  assert.equal(sessions[0].device_id,sessions[1].device_id);
  assert.ok(sessions[0].expires_at_ms<now && sessions[1].expires_at_ms>now);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM gameplay_persons").get().n,1);
});
