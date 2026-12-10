import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createHash, createPublicKey, generateKeyPairSync } from "node:crypto";
import { createInvitedRegistrationAuthority } from "./invited-registration-authority.mjs";
import { createInvitedCredentialCanonicalStore } from "./invited-credential-canonical-store.mjs";
import { createTrustedInvitedEntryComposition } from "./invited-trusted-entry-composition.mjs";

const NOW = 1_900_000_000_000;
const INVITE = "a".repeat(64);
const ISSUER = "trusted-issuer-v1";
const ACTOR = "actor_000000000001";
const PERSON = "person_000000000001";
const DEVICE = "device_000000000001";
const REGISTRATION_CEREMONY = "registration_ceremony_0001";
const CREDENTIAL = "credential_000000000001";
const WEB_CHALLENGE = Buffer.from("synthetic-registration-webauthn-challenge");
const DEVICE_CHALLENGE = Buffer.from("synthetic-device-possession-challenge");
const SCHEMAS = [
  "identity-session-schema.sql",
  "invited-identity-enrollment-schema.sql",
  "invited-credential-canonical-schema.sql",
  "invited-login-canonical-state-schema.sql",
  "invited-login-proof-receipt-schema.sql",
];

function keyHash(jwk) {
  const der = createPublicKey({ key: jwk, format: "jwk" }).export({ type: "spki", format: "der" });
  return createHash("sha256").update(der).digest("hex");
}

function publicCose(jwk) {
  return Buffer.concat([
    Buffer.from("a5010203262001215820", "hex"),
    Buffer.from(jwk.x, "base64url"),
    Buffer.from("225820", "hex"),
    Buffer.from(jwk.y, "base64url"),
  ]);
}

function sqliteD1(raw) {
  return {
    prepare(sql) {
      return {
        sql,
        bind(...values) {
          return {
            sql,
            values,
            async first() {
              return raw.prepare(sql).get(...values) ?? null;
            },
            async all() {
              return { success: true, results: raw.prepare(sql).all(...values) };
            },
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
        const results = statements.map(statement => {
          if (/^\s*SELECT\b/iu.test(statement.sql)) {
            return {
              success: true,
              results: raw.prepare(statement.sql).all(...statement.values),
              meta: { changes: 0 },
            };
          }
          const result = raw.prepare(statement.sql).run(...statement.values);
          return { success: true, results: [], meta: { changes: Number(result.changes) } };
        });
        raw.exec("COMMIT");
        return results;
      } catch (error) {
        try { raw.exec("ROLLBACK"); } catch {}
        throw error;
      }
    },
  };
}

function newDatabase() {
  const raw = new DatabaseSync(":memory:");
  raw.exec("CREATE TABLE gameplay_persons (person_id TEXT NOT NULL PRIMARY KEY, created_at_ms INTEGER NOT NULL);"
    + "CREATE TABLE gameplay_person_registration_requests (idempotency_key_sha256 TEXT NOT NULL PRIMARY KEY,"
    + "person_id TEXT NOT NULL REFERENCES gameplay_persons(person_id) ON DELETE RESTRICT, created_at_ms INTEGER NOT NULL);");
  for (const name of SCHEMAS) {
    raw.exec(readFileSync(new URL("./" + name, import.meta.url), "utf8"));
  }
  raw.prepare("INSERT INTO gameplay_identity_registration_invites "
    + "(invite_digest_sha256, issued_at_ms, expires_at_ms, revoked_at_ms, consumed_at_ms, "
    + "consumed_issuer, consumed_actor_id, consumed_person_id, consumed_device_id, "
    + "consumed_public_key_sha256, consumed_session_epoch, consumed_actor_epoch, consumed_device_key_epoch) "
    + "VALUES (?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)")
    .run(INVITE, NOW - 1_000, NOW + 20_000);
  return { raw, db: sqliteD1(raw) };
}

function keys() {
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const exported = pair.publicKey.export({ format: "jwk" });
  const jwk = Object.freeze({ kty: "EC", crv: "P-256", x: exported.x, y: exported.y });
  return { jwk, sha256: keyHash(jwk) };
}

function makeStore(db) {
  return createInvitedCredentialCanonicalStore({ db, expectedIssuer: ISSUER });
}

async function issueRegistrationAttempt(store, deviceKeyHash) {
  const result = await store.issuePendingRegistration({
    ceremonyId: REGISTRATION_CEREMONY,
    inviteDigestSha256: INVITE,
    issuer: ISSUER,
    actorId: ACTOR,
    devicePublicKeySha256: deviceKeyHash,
    webauthnChallengeBytes: new Uint8Array(WEB_CHALLENGE),
    deviceKeyChallengeBytes: new Uint8Array(DEVICE_CHALLENGE),
    issuedAtMs: NOW - 500,
    expiresAtMs: NOW + 10_000,
  });
  assert.deepEqual(result, { outcome: "pending" });
}

function makeEnrollment(expected, deviceKey) {
  return {
    contractVersion: "INVITED-CREDENTIAL-ENROLLMENT-CANDIDATE-V1",
    consistency: "single-transaction",
    invitation: {
      inviteDigestSha256: INVITE,
      issuer: ISSUER,
      actorId: ACTOR,
      verifiedAtMs: NOW - 500,
    },
    registration: {
      personId: expected.personId,
      deviceId: expected.deviceId,
      devicePublicKeyJwk: expected.devicePublicKeyJwk,
      devicePublicKeySha256: expected.devicePublicKeySha256,
      sessionEpoch: expected.sessionEpoch,
      actorEpoch: expected.actorEpoch,
      deviceKeyEpoch: expected.deviceKeyEpoch,
    },
    credential: {
      credentialId: CREDENTIAL,
      publicKeyCose: publicCose(deviceKey.jwk),
      counter: 0,
      devicePublicKeySha256: expected.devicePublicKeySha256,
      sessionEpoch: expected.sessionEpoch,
      actorEpoch: expected.actorEpoch,
      deviceKeyEpoch: expected.deviceKeyEpoch,
    },
    ceremony: {
      ceremonyId: REGISTRATION_CEREMONY,
      webauthnChallengeBytes: new Uint8Array(WEB_CHALLENGE),
      deviceKeyChallengeBytes: new Uint8Array(DEVICE_CHALLENGE),
    },
    nowMs: NOW,
  };
}

function makeRegistrationAuthority(db, store, deviceKey) {
  const ids = {
    snapshot: "snapshot_000000000001",
    device: DEVICE,
    person: PERSON,
  };
  const options = {
    db,
    verifyRegistrationProof: async (_envelope, expected) => {
      assert.equal(expected.expectedIssuer, ISSUER);
      return {
        verified: true,
        context: "game-registration-v1",
        inviteDigestSha256: INVITE,
        issuer: ISSUER,
        actorId: ACTOR,
        publicKeySha256: deviceKey.sha256,
        verifiedAtMs: NOW - 500,
      };
    },
    matchGameKey: async ({ verifiedProof }) => ({
      matched: true,
      publicKeySha256: verifiedProof.publicKeySha256,
      publicKeyJwk: deviceKey.jwk,
    }),
    allocateId: async kind => ids[kind],
    expectedIssuer: ISSUER,
    expectedContext: "game-registration-v1",
    now: () => NOW,
  };
  if (store) {
    options.credentialEnrollmentStore = store;
    options.verifyCredentialEnrollment = async (_envelope, expected) => makeEnrollment(expected, deviceKey);
  }
  return createInvitedRegistrationAuthority(options);
}

function makeEntry(authority) {
  return createTrustedInvitedEntryComposition({
    registrationAuthority: Object.freeze({ register: authority.register }),
    loginComposition: Object.freeze({
      finishInvitedLoginV1: async () => {
        throw new Error("The assigned test ends at first-login ceremony creation.");
      },
    }),
  });
}

function count(raw, table) {
  return raw.prepare("SELECT COUNT(*) AS n FROM " + table).get().n;
}

test("registration creates and composes exactly one persisted first-login ceremony", async () => {
  const { raw, db } = newDatabase();
  try {
    const deviceKey = keys();
    const store = makeStore(db);
    await issueRegistrationAttempt(store, deviceKey.sha256);

    assert.equal(count(raw, "gameplay_identity_login_ceremonies"), 0);
    const authority = makeRegistrationAuthority(db, store, deviceKey);
    const entry = makeEntry(authority);
    const input = Object.freeze({
      proofEnvelope: Object.freeze({ synthetic: true }),
      gameKey: "synthetic-trusted-game-key",
      credentialEnrollmentEnvelope: Object.freeze({
        proofEnvelope: Object.freeze({ synthetic: true }),
        ceremonyId: REGISTRATION_CEREMONY,
        credentialEnvelope: Object.freeze({ synthetic: true }),
        votingKeyProofEnvelope: Object.freeze({ synthetic: true }),
      }),
    });

    const result = await entry.registerInvitedViewer(input);
    assert.equal(result.outcome, "registered");
    assert.deepEqual(Object.keys(result).sort(), ["loginCeremony", "outcome"]);
    assert.deepEqual(Object.keys(result.loginCeremony).sort(),
      ["ceremonyDigest", "ceremonyId", "challenge", "expiresAtMs"]);
    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.loginCeremony));

    const login = raw.prepare("SELECT ceremony_id, issuer, actor_id, device_id, credential_id, "
      + "challenge, ceremony_digest, expires_at_ms, consumed_at_ms "
      + "FROM gameplay_identity_login_ceremonies").get();
    assert.ok(login);
    assert.equal(count(raw, "gameplay_identity_login_ceremonies"), 1);
    assert.equal(login.ceremony_id, result.loginCeremony.ceremonyId);
    assert.equal(login.issuer, ISSUER);
    assert.equal(login.actor_id, ACTOR);
    assert.equal(login.device_id, DEVICE);
    assert.equal(login.credential_id, CREDENTIAL);
    assert.equal(login.challenge, result.loginCeremony.challenge);
    assert.equal(login.ceremony_digest, result.loginCeremony.ceremonyDigest);
    assert.equal(login.expires_at_ms, result.loginCeremony.expiresAtMs);
    assert.equal(login.expires_at_ms, NOW + 300_000);
    assert.equal(login.consumed_at_ms, null);

    const credential = raw.prepare("SELECT credential_id, issuer, actor_id, person_id, device_id "
      + "FROM gameplay_identity_login_credentials").get();
    assert.deepEqual({ ...credential }, {
      credential_id: CREDENTIAL,
      issuer: ISSUER,
      actor_id: ACTOR,
      person_id: PERSON,
      device_id: DEVICE,
    });
    assert.equal(raw.prepare("SELECT consumed_at_ms FROM gameplay_identity_registration_ceremonies "
      + "WHERE ceremony_id = ?").get(REGISTRATION_CEREMONY).consumed_at_ms, NOW);
    assert.equal(raw.prepare("SELECT consumed_person_id FROM gameplay_identity_registration_invites "
      + "WHERE invite_digest_sha256 = ?").get(INVITE).consumed_person_id, PERSON);
    assert.equal(count(raw, "gameplay_identity_login_proof_issuances"), 0);
    assert.equal(count(raw, "gameplay_identity_sessions"), 0);

    const retry = await entry.registerInvitedViewer(input);
    assert.deepEqual(retry, { outcome: "already_registered" });
    assert.equal(count(raw, "gameplay_identity_login_ceremonies"), 1);
    assert.equal(count(raw, "gameplay_identity_login_credentials"), 1);
  } finally {
    raw.close();
  }
});

test("default registration keeps the no-enrollment result and creates no first-login ceremony", async () => {
  const { raw, db } = newDatabase();
  try {
    const deviceKey = keys();
    const pendingStore = makeStore(db);
    await issueRegistrationAttempt(pendingStore, deviceKey.sha256);

    const authority = makeRegistrationAuthority(db, null, deviceKey);
    const entry = makeEntry(authority);
    const result = await entry.registerInvitedViewer({
      proofEnvelope: Object.freeze({ synthetic: true }),
      gameKey: "synthetic-trusted-game-key",
    });

    assert.deepEqual(result, { outcome: "registered" });
    assert.equal(Object.hasOwn(result, "loginCeremony"), false);
    assert.equal(count(raw, "gameplay_identity_login_ceremonies"), 0);
    assert.equal(count(raw, "gameplay_identity_login_credentials"), 0);
    assert.equal(count(raw, "gameplay_identity_registration_ceremonies"), 1);
    assert.equal(raw.prepare("SELECT consumed_person_id FROM gameplay_identity_registration_invites "
      + "WHERE invite_digest_sha256 = ?").get(INVITE).consumed_person_id, PERSON);
  } finally {
    raw.close();
  }
});