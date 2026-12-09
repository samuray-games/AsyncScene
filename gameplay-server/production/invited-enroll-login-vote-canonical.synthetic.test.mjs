import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createHash, createPublicKey, generateKeyPairSync } from "node:crypto";
import { createInvitedRegistrationAuthority } from "./invited-registration-authority.mjs";
import { createInvitedCredentialCanonicalStore } from "./invited-credential-canonical-store.mjs";
import { createInvitedLoginD1Store } from "./invited-login-d1-store.mjs";

const NOW = 1_900_000_000_000;
const INVITE = "a".repeat(64);
const ISSUER = "canonical-test-issuer";
const ACTOR = "actor_000000000001";
const PERSON = "person_000000000001";
const DEVICE = "device_000000000001";
const REGISTRATION_CEREMONY = "registration_ceremony_0001";
const LOGIN_CEREMONY = "login_ceremony_000001";
const CREDENTIAL = "credential_000000000001";
const WEB_CHALLENGE = Buffer.from("registration-webauthn-challenge-001");
const DEVICE_CHALLENGE = Buffer.from("registration-device-proof-challenge");
const SCHEMA_FILES = [
  "identity-session-schema.sql",
  "invited-identity-enrollment-schema.sql",
  "invited-credential-canonical-schema.sql",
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
        bind(...values) {
          return { sql, values,
            async first() { return raw.prepare(sql).get(...values) ?? null; },
            async all() { return { success: true, results: raw.prepare(sql).all(...values) }; },
            async run() {
              const result = raw.prepare(sql).run(...values);
              return { success: true, meta: { changes: Number(result.changes) } };
            },
          };
        },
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
  return `
    CREATE TABLE gameplay_persons (
      person_id TEXT NOT NULL PRIMARY KEY, created_at_ms INTEGER NOT NULL
    );
    CREATE TABLE gameplay_person_registration_requests (
      idempotency_key_sha256 TEXT NOT NULL PRIMARY KEY,
      person_id TEXT NOT NULL REFERENCES gameplay_persons(person_id) ON DELETE RESTRICT,
      created_at_ms INTEGER NOT NULL
    );
  `;
}

test("canonical registration persists distinct credential and vote keys, then stops at absent login ceremony schema", async () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec(tableSql());
  for (const name of SCHEMA_FILES) {
    raw.exec(readFileSync(new URL(`./${name}`, import.meta.url), "utf8"));
  }
  const db = d1(raw);
  raw.prepare(`INSERT INTO gameplay_identity_registration_invites
    (invite_digest_sha256, issued_at_ms, expires_at_ms, revoked_at_ms, consumed_at_ms,
     consumed_issuer, consumed_actor_id, consumed_person_id, consumed_device_id,
     consumed_public_key_sha256, consumed_session_epoch, consumed_actor_epoch, consumed_device_key_epoch)
    VALUES (?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)`)
    .run(INVITE, NOW - 1_000, NOW + 20_000);

  const credentialPair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const credentialJwk = credentialPair.publicKey.export({ format: "jwk" });
  const votePair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const voteExport = votePair.publicKey.export({ format: "jwk" });
  const voteJwk = Object.freeze({ kty: "EC", crv: "P-256", x: voteExport.x, y: voteExport.y });
  const credentialHash = keyDigest(credentialJwk);
  const voteHash = keyDigest(voteJwk);
  assert.notEqual(credentialHash, voteHash, "fresh credential and vote keys must be distinct");

  const enrollment = expected => ({
    contractVersion: "INVITED-CREDENTIAL-ENROLLMENT-CANDIDATE-V1",
    consistency: "single-transaction",
    invitation: {
      inviteDigestSha256: INVITE, issuer: ISSUER, actorId: ACTOR, verifiedAtMs: NOW - 500,
    },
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

  const store = createInvitedCredentialCanonicalStore({ db, expectedIssuer: ISSUER });
  assert.deepEqual(await store.issuePendingRegistration({
    ceremonyId: REGISTRATION_CEREMONY, inviteDigestSha256: INVITE, issuer: ISSUER, actorId: ACTOR,
    devicePublicKeySha256: voteHash, webauthnChallengeBytes: new Uint8Array(WEB_CHALLENGE),
    deviceKeyChallengeBytes: new Uint8Array(DEVICE_CHALLENGE), issuedAtMs: NOW - 500,
    expiresAtMs: NOW + 10_000,
  }), { outcome: "pending" });

  const authority = createInvitedRegistrationAuthority({
    db, credentialEnrollmentStore: store,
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

  assert.deepEqual(await authority.register({
    proofEnvelope: Object.freeze({ synthetic: true }),
    gameKey: "synthetic-trusted-game-key",
    credentialEnrollmentEnvelope: Object.freeze({ synthetic: true }),
  }), { outcome: "registered" });

  // Read the committed canonical rows themselves; no login key, digest, proof, or result is preseeded.
  const persisted = raw.prepare(`SELECT c.credential_id, c.public_key_cose, c.device_public_key_sha256,
      c.person_id, c.device_id, c.session_epoch, c.actor_epoch, c.device_key_epoch,
      d.public_key_jwk_json, d.device_key_epoch AS current_device_key_epoch
    FROM gameplay_identity_login_credentials c
    JOIN gameplay_identity_devices d ON d.device_id=c.device_id AND d.person_id=c.person_id
    WHERE c.credential_id=?`).get(CREDENTIAL);
  assert.ok(persisted);
  assert.equal(persisted.person_id, PERSON);
  assert.equal(persisted.device_id, DEVICE);
  assert.equal(persisted.device_public_key_sha256, voteHash);
  assert.equal(persisted.current_device_key_epoch, persisted.device_key_epoch);
  assert.deepEqual(JSON.parse(persisted.public_key_jwk_json), voteJwk);
  assert.deepEqual(Buffer.from(persisted.public_key_cose), coseEc2(credentialJwk));
  assert.notDeepEqual(JSON.parse(persisted.public_key_jwk_json), credentialJwk);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM gameplay_identity_sessions").get().n, 0);

  const tableNames = raw.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name);
  assert.equal(tableNames.includes("gameplay_identity_login_ceremonies"), false);
  assert.equal(tableNames.includes("gameplay_identity_login_proof_issuances"), false);
  assert.equal(tableNames.includes("gameplay_identity_login_proof_receipts"), false);

  // Stop at the real reader's first missing canonical relation; do not add invented login/proof schema.
  const reader = createInvitedLoginD1Store({ db, issuer: ISSUER });
  await assert.rejects(reader.readLoginState({
    ceremonyId: LOGIN_CEREMONY, credentialId: persisted.credential_id,
    assertionSha256: "d".repeat(64),
  }), /no such table:\s*gameplay_identity_login_ceremonies/u);
  raw.close();
});
