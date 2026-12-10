import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createHash, createPublicKey, generateKeyPairSync, sign, webcrypto } from "node:crypto";
import { createInvitedRegistrationAuthority } from "./invited-registration-authority.mjs";
import { createInvitedCredentialCanonicalStore } from "./invited-credential-canonical-store.mjs";
import { createInvitedLoginD1Store } from "./invited-login-d1-store.mjs";
import { createInvitedLoginPrivateComposition } from "./invited-login-private-composition.mjs";
import { createK1RequestVerifier } from "./k1-request-auth.mjs";

const NOW = 1_900_000_000_000;
const INVITE = "a".repeat(64);
const ISSUER = "canonical-test-issuer";
const AUDIENCE = "game-api";
const ACTOR = "actor_000000000001";
const PERSON = "person_000000000001";
const DEVICE = "device_000000000001";
const REGISTRATION_CEREMONY = "registration_ceremony_0001";
const EXPIRED_CEREMONY = "login_ceremony_expired01";
const CREDENTIAL = "credential_000000000001";
const ORIGIN = "https://login.example.test";
const RP_ID = "login.example.test";
const API_ORIGIN = "https://api.example.test";
const SESSION_ID = "synthetic_session_0001";
const WEB_CHALLENGE = Buffer.from("registration-webauthn-challenge-001");
const DEVICE_CHALLENGE = Buffer.from("registration-device-proof-challenge");
const SCHEMA_FILES = [
  "identity-session-schema.sql",
  "invited-identity-enrollment-schema.sql",
  "invited-credential-canonical-schema.sql",
  "invited-login-canonical-state-schema.sql",
  "invited-login-proof-receipt-schema.sql",
];

function keyDigest(jwk) {
  const spki = createPublicKey({ key: jwk, format: "jwk" }).export({ type: "spki", format: "der" });
  return createHash("sha256").update(spki).digest("hex");
}
function coseEc2(jwk) {
  return Buffer.concat([
    Buffer.from("a5010203262001215820", "hex"),
    Buffer.from(jwk.x, "base64url"),
    Buffer.from("225820", "hex"),
    Buffer.from(jwk.y, "base64url"),
  ]);
}
function d1(raw) {
  return {
    prepare(sql) {
      return {
        sql, values: [],
        bind(...values) { return { sql, values,
          async first() { return raw.prepare(sql).get(...values) ?? null; },
          async all() { return { success: true, results: raw.prepare(sql).all(...values) }; },
          async run() {
            const result = raw.prepare(sql).run(...values);
            return { success: true, meta: { changes: Number(result.changes) } };
          },
        }; },
      };
    },
    async batch(statements) {
      raw.exec("BEGIN IMMEDIATE");
      try {
        const result = statements.map(statement => {
          if (/^\s*SELECT\b/iu.test(statement.sql)) {
            return { success: true, results: raw.prepare(statement.sql).all(...statement.values), meta: { changes: 0 } };
          }
          const written = raw.prepare(statement.sql).run(...statement.values);
          return { success: true, results: [], meta: { changes: Number(written.changes) } };
        });
        raw.exec("COMMIT");
        return result;
      } catch (error) {
        try { raw.exec("ROLLBACK"); } catch {}
        throw error;
      }
    },
  };
}
function tableSql() {
  return "CREATE TABLE gameplay_persons (person_id TEXT NOT NULL PRIMARY KEY, created_at_ms INTEGER NOT NULL);" +
    "CREATE TABLE gameplay_person_registration_requests (idempotency_key_sha256 TEXT NOT NULL PRIMARY KEY," +
    "person_id TEXT NOT NULL REFERENCES gameplay_persons(person_id) ON DELETE RESTRICT, created_at_ms INTEGER NOT NULL);";
}
function challengeDigest(challenge, ceremonyId) {
  return createHash("sha256").update("LOGIN-CEREMONY-V1\n").update(ceremonyId)
    .update("\n").update(challenge).digest("hex");
}
function assertionBytes(challenge, credentialPair, counter = 1, credentialId = CREDENTIAL) {
  const clientDataJSON = Buffer.from(JSON.stringify({
    type: "webauthn.get", challenge, origin: ORIGIN, crossOrigin: false,
  }));
  const authenticatorData = Buffer.concat([
    createHash("sha256").update(RP_ID).digest(),
    Buffer.from([0x05]),
    Buffer.from([counter >>> 24, counter >>> 16 & 255, counter >>> 8 & 255, counter & 255]),
  ]);
  const signature = sign("sha256", Buffer.concat([
    authenticatorData, createHash("sha256").update(clientDataJSON).digest(),
  ]), credentialPair.privateKey);
  return Buffer.from(JSON.stringify({
    id: credentialId, rawId: credentialId, type: "public-key", clientExtensionResults: {},
    response: {
      authenticatorData: authenticatorData.toString("base64url"),
      clientDataJSON: clientDataJSON.toString("base64url"),
      signature: signature.toString("base64url"),
    },
  }));
}
function insertLoginCeremony(raw, { ceremonyId, credential, challenge, expiresAtMs }) {
  const digest = challengeDigest(challenge, ceremonyId);
  raw.prepare("INSERT INTO gameplay_identity_login_ceremonies " +
    "(ceremony_id, issuer, actor_id, device_id, credential_id, challenge, ceremony_digest, expires_at_ms, " +
    "consumed_at_ms, session_epoch, actor_epoch, device_key_epoch) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)")
    .run(ceremonyId, ISSUER, ACTOR, DEVICE, credential.credential_id, challenge, digest, expiresAtMs,
      credential.session_epoch, credential.actor_epoch, credential.device_key_epoch);
  return digest;
}
function signedK1Request({ privateKey, sessionId, nonce, timestamp }) {
  const method = "POST";
  const path = "/v1/votes";
  const body = JSON.stringify({ synthetic: true, vote: "yes" });
  const bodySha256 = createHash("sha256").update(body).digest("hex");
  const canonical = ["K1-SIG-V1", method, path, bodySha256, nonce, String(timestamp), sessionId].join("\n");
  const privateJwk = privateKey.export({ format: "jwk" });
  return webcrypto.subtle.importKey("jwk", privateJwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"])
    .then(key => webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(canonical)))
    .then(signature => new Request("https://api.example.test" + path, {
      method, body, headers: {
        "Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(body)),
        "Session-Id": sessionId, "Signature-Nonce": nonce,
        "Signature-Timestamp": String(timestamp), "Signature": Buffer.from(signature).toString("base64url"),
      },
    }));
}

test("canonical registration feeds persisted login reader, private session authority, proof receipt, and K1 boundary", async () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec(tableSql());
  for (const name of SCHEMA_FILES) raw.exec(readFileSync(new URL("./" + name, import.meta.url), "utf8"));
  const db = d1(raw);
  raw.prepare("INSERT INTO gameplay_identity_registration_invites " +
    "(invite_digest_sha256, issued_at_ms, expires_at_ms, revoked_at_ms, consumed_at_ms, " +
    "consumed_issuer, consumed_actor_id, consumed_person_id, consumed_device_id, " +
    "consumed_public_key_sha256, consumed_session_epoch, consumed_actor_epoch, consumed_device_key_epoch) " +
    "VALUES (?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)")
    .run(INVITE, NOW - 1_000, NOW + 20_000);

  const credentialPair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const credentialJwk = credentialPair.publicKey.export({ format: "jwk" });
  const votePair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const voteExport = votePair.publicKey.export({ format: "jwk" });
  const voteJwk = Object.freeze({ kty: "EC", crv: "P-256", x: voteExport.x, y: voteExport.y });
  const credentialHash = keyDigest(credentialJwk);
  const voteHash = keyDigest(voteJwk);
  assert.notEqual(credentialHash, voteHash);

  const enrollment = expected => ({
    contractVersion: "INVITED-CREDENTIAL-ENROLLMENT-CANDIDATE-V1",
    consistency: "single-transaction",
    invitation: { inviteDigestSha256: INVITE, issuer: ISSUER, actorId: ACTOR, verifiedAtMs: NOW - 500 },
    registration: {
      personId: expected.personId, deviceId: expected.deviceId,
      devicePublicKeyJwk: expected.devicePublicKeyJwk,
      devicePublicKeySha256: expected.devicePublicKeySha256,
      sessionEpoch: expected.sessionEpoch, actorEpoch: expected.actorEpoch,
      deviceKeyEpoch: expected.deviceKeyEpoch,
    },
    credential: {
      credentialId: CREDENTIAL, publicKeyCose: coseEc2(credentialJwk), counter: 0,
      devicePublicKeySha256: expected.devicePublicKeySha256,
      sessionEpoch: expected.sessionEpoch, actorEpoch: expected.actorEpoch,
      deviceKeyEpoch: expected.deviceKeyEpoch,
    },
    ceremony: {
      ceremonyId: REGISTRATION_CEREMONY,
      webauthnChallengeBytes: new Uint8Array(WEB_CHALLENGE),
      deviceKeyChallengeBytes: new Uint8Array(DEVICE_CHALLENGE),
    },
    nowMs: NOW,
  });

  const registrationStore = createInvitedCredentialCanonicalStore({ db, expectedIssuer: ISSUER });
  assert.deepEqual(await registrationStore.issuePendingRegistration({
    ceremonyId: REGISTRATION_CEREMONY, inviteDigestSha256: INVITE, issuer: ISSUER, actorId: ACTOR,
    devicePublicKeySha256: voteHash, webauthnChallengeBytes: new Uint8Array(WEB_CHALLENGE),
    deviceKeyChallengeBytes: new Uint8Array(DEVICE_CHALLENGE), issuedAtMs: NOW - 500,
    expiresAtMs: NOW + 10_000,
  }), { outcome: "pending" });

  const registrationAuthority = createInvitedRegistrationAuthority({
    db, credentialEnrollmentStore: registrationStore,
    verifyRegistrationProof: async (_envelope, expected) => {
      assert.equal(expected.expectedIssuer, ISSUER);
      return { verified: true, context: "game-registration-v1", inviteDigestSha256: INVITE,
        issuer: ISSUER, actorId: ACTOR, publicKeySha256: voteHash, verifiedAtMs: NOW - 500 };
    },
    matchGameKey: async ({ verifiedProof }) => ({
      matched: true, publicKeySha256: verifiedProof.publicKeySha256, publicKeyJwk: voteJwk,
    }),
    verifyCredentialEnrollment: async (_envelope, expected) => enrollment(expected),
    allocateId: async kind => ({
      snapshot: "snapshot_000000000001", device: DEVICE, person: PERSON,
    })[kind],
    expectedIssuer: ISSUER, expectedContext: "game-registration-v1", now: () => NOW,
  });

  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM gameplay_identity_login_ceremonies").get().n, 0);
  const registrationResult = await registrationAuthority.register({
    proofEnvelope: Object.freeze({ synthetic: true }),
    gameKey: "synthetic-trusted-game-key",
    credentialEnrollmentEnvelope: Object.freeze({ synthetic: true }),
  });
  assert.equal(registrationResult.outcome, "registered");
  const loginCeremony = registrationResult.loginCeremony;
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM gameplay_identity_login_ceremonies").get().n, 1);
  const createdLoginCeremony = raw.prepare(
    "SELECT credential_id, challenge, ceremony_digest, expires_at_ms, consumed_at_ms " +
    "FROM gameplay_identity_login_ceremonies WHERE ceremony_id=?").get(loginCeremony.ceremonyId);
  assert.deepEqual(createdLoginCeremony, {
    credential_id: CREDENTIAL, challenge: loginCeremony.challenge,
    ceremony_digest: loginCeremony.ceremonyDigest, expires_at_ms: loginCeremony.expiresAtMs,
    consumed_at_ms: null,
  });

  const persisted = raw.prepare("SELECT c.credential_id, c.issuer, c.actor_id, c.public_key_cose, " +
      "c.device_public_key_sha256, c.person_id, c.device_id, c.session_epoch, c.actor_epoch, " +
      "c.device_key_epoch, c.counter, d.public_key_jwk_json, d.device_key_epoch AS current_device_key_epoch " +
      "FROM gameplay_identity_login_credentials c JOIN gameplay_identity_devices d " +
      "ON d.device_id=c.device_id AND d.person_id=c.person_id WHERE c.credential_id=?").get(CREDENTIAL);
  assert.ok(persisted);
  assert.equal(persisted.person_id, PERSON);
  assert.equal(persisted.device_id, DEVICE);
  assert.equal(persisted.device_public_key_sha256, voteHash);
  assert.equal(persisted.current_device_key_epoch, persisted.device_key_epoch);
  assert.deepEqual(JSON.parse(persisted.public_key_jwk_json), voteJwk);
  assert.deepEqual(Buffer.from(persisted.public_key_cose), coseEc2(credentialJwk));
  assert.notDeepEqual(JSON.parse(persisted.public_key_jwk_json), credentialJwk);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM gameplay_identity_sessions").get().n, 0);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM gameplay_identity_login_proof_receipts").get().n, 0);

  // Continue through the private finish reader with the bounded ceremony returned
  // only after registration and the exact enrollment/login readbacks succeeded.
  const challenge = loginCeremony.challenge;
  const digest = loginCeremony.ceremonyDigest;
  const assertion = assertionBytes(challenge, credentialPair);
  const composition = createInvitedLoginPrivateComposition({
    proofDb: db, gameplayDb: db, issuer: ISSUER, audience: AUDIENCE,
    expectedOrigin: ORIGIN, expectedRPID: RP_ID, apiOrigin: API_ORIGIN,
    proofLifetimeMs: 8_000, maxProofLifetimeMs: 10_000, maxAssertionBytes: 16_384,
    maxClockSkewMs: 2_000, sessionLifetimeMs: 60_000, now: () => NOW + 1_000,
    allocateSessionId: () => SESSION_ID, cryptoProvider: webcrypto,
  });
  const pending = {
    ceremonyId: loginCeremony.ceremonyId, ceremonyDigest: digest,
    devicePublicKeySha256: voteHash, assertionBytes: new Uint8Array(assertion),
  };
  assert.deepEqual(await composition.finishInvitedLoginV1(pending), {
    outcome: "committed", sessionId: SESSION_ID,
  });
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM gameplay_identity_login_proof_issuances").get().n, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM gameplay_identity_login_proof_receipts").get().n, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM gameplay_identity_sessions").get().n, 1);
  assert.equal(raw.prepare("SELECT counter FROM gameplay_identity_login_credentials WHERE credential_id=?").get(CREDENTIAL).counter, 1);

  const resolveTrustedSession = async sessionId => {
    const row = raw.prepare("SELECT s.*, b.actor_id, a.session_epoch AS current_session_epoch, " +
        "a.actor_epoch AS current_actor_epoch, d.device_key_epoch AS current_device_key_epoch, " +
        "d.public_key_jwk_json FROM gameplay_identity_sessions s " +
        "JOIN gameplay_identity_auth_actor_bindings b ON b.person_id=s.person_id " +
        "JOIN gameplay_identity_actor_security a ON a.person_id=s.person_id " +
        "JOIN gameplay_identity_devices d ON d.device_id=s.device_id AND d.person_id=s.person_id " +
        "WHERE s.session_id=?").get(sessionId);
    if (!row) return null;
    return {
      sessionId: row.session_id, active: row.revoked_at_ms === null, revokedAt: row.revoked_at_ms,
      apiOrigin: row.api_origin, actorId: row.actor_id, expiresAtMs: row.expires_at_ms,
      sessionEpoch: row.session_epoch, currentSessionEpoch: row.current_session_epoch,
      actorEpoch: row.actor_epoch, currentActorEpoch: row.current_actor_epoch,
      deviceKeyEpoch: row.device_key_epoch, currentDeviceKeyEpoch: row.current_device_key_epoch,
      devicePublicKeyJwk: JSON.parse(row.public_key_jwk_json),
    };
  };
  const verifyK1 = createK1RequestVerifier({
    expectedDestinationOrigin: API_ORIGIN, expectedMethod: "POST", expectedPath: "/v1/votes",
    approvedSettings: { maxClockSkewMs: 2_000, maxBodyBytes: 2_000 },
    resolveTrustedSession, now: () => NOW + 3_000, cryptoProvider: webcrypto,
  });
  const request = await signedK1Request({
    privateKey: votePair.privateKey, sessionId: SESSION_ID,
    nonce: "synthetic_vote_nonce_0001", timestamp: NOW + 3_000,
  });
  assert.equal((await verifyK1(request)).ok, true);
  const credentialSignedRequest = await signedK1Request({
    privateKey: credentialPair.privateKey, sessionId: SESSION_ID,
    nonce: "synthetic_credential_nonce", timestamp: NOW + 3_000,
  });
  assert.deepEqual(await verifyK1(credentialSignedRequest), { ok: false, reason: "unauthorized" });

  // Same authenticated assertion returns the existing receipt/session, never a second session.
  assert.deepEqual(await composition.finishInvitedLoginV1(pending), { outcome: "already_committed" });
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM gameplay_identity_sessions").get().n, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM gameplay_identity_login_proof_receipts").get().n, 1);
  const reader = createInvitedLoginD1Store({ db, issuer: ISSUER });
  const replayState = await reader.readLoginState({
    ceremonyId: loginCeremony.ceremonyId, credentialId: CREDENTIAL,
    assertionSha256: createHash("sha256").update(assertion).digest("hex"),
  });
  assert.ok(replayState.existingProof);

  // Missing credential mapping fails closed at the actual login reader.
  const missingState = await reader.readLoginState({
    ceremonyId: loginCeremony.ceremonyId, credentialId: "missing_credential_000001",
    assertionSha256: "d".repeat(64),
  });
  assert.equal(missingState.credential, null);
  const missingAssertion = assertionBytes(challenge, credentialPair, 1, "missing_credential_000001");
  assert.deepEqual(await composition.finishInvitedLoginV1({
    ceremonyId: loginCeremony.ceremonyId, ceremonyDigest: digest, devicePublicKeySha256: voteHash,
    assertionBytes: new Uint8Array(missingAssertion),
  }), { outcome: "rejected" });
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM gameplay_identity_login_proof_issuances").get().n, 1);

  // An expired fresh challenge is rejected before proof issuance or session creation.
  const expiredChallenge = Buffer.from("expired synthetic login challenge").toString("base64url");
  const expiredDigest = insertLoginCeremony(raw, {
    ceremonyId: EXPIRED_CEREMONY, credential: persisted,
    challenge: expiredChallenge, expiresAtMs: NOW + 500,
  });
  const expiredAssertion = assertionBytes(expiredChallenge, credentialPair);
  assert.deepEqual(await composition.finishInvitedLoginV1({
    ceremonyId: EXPIRED_CEREMONY, ceremonyDigest: expiredDigest,
    devicePublicKeySha256: voteHash, assertionBytes: new Uint8Array(expiredAssertion),
  }), { outcome: "rejected" });
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM gameplay_identity_login_proof_issuances").get().n, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM gameplay_identity_sessions").get().n, 1);

  raw.close();
});
