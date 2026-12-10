import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { createInvitedLoginBeginAuthority } from "./invited-login-begin-authority.mjs";
import { createInvitedLoginBeginD1Writer } from "./invited-login-begin-d1-writer.mjs";
import { createInvitedEntryHttpAdapter } from "./invited-entry-http-adapter.mjs";

const API_ORIGIN = "https://api.example.test";
const PAGE_ORIGIN = "https://game.example.test";
const ISSUER = "trusted-provider";
const NOW_MS = 1_800_000_000_000;
const IDs = Object.freeze({
  actorId: "actor_000000000000001",
  deviceId: "device_00000000000001",
  personId: "person_0000000000001",
  credentialId: "credential_000000000001",
  inviteDigestSha256: "a".repeat(64),
  devicePublicKeySha256: "b".repeat(64),
});

function makeMemoryD1() {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE gameplay_identity_registration_invites (
      invite_digest_sha256 TEXT PRIMARY KEY, issued_at_ms INTEGER NOT NULL,
      expires_at_ms INTEGER NOT NULL, revoked_at_ms INTEGER, consumed_at_ms INTEGER
    );
    CREATE TABLE gameplay_identity_login_credentials (
      credential_id TEXT PRIMARY KEY, issuer TEXT NOT NULL, actor_id TEXT NOT NULL,
      person_id TEXT NOT NULL, device_id TEXT NOT NULL, active INTEGER NOT NULL,
      session_epoch INTEGER NOT NULL, actor_epoch INTEGER NOT NULL,
      device_key_epoch INTEGER NOT NULL, device_public_key_sha256 TEXT NOT NULL
    );
    CREATE TABLE gameplay_identity_auth_actor_bindings (
      issuer TEXT NOT NULL, actor_id TEXT NOT NULL, person_id TEXT NOT NULL,
      PRIMARY KEY (issuer, actor_id), UNIQUE (issuer, actor_id, person_id)
    );
    CREATE TABLE gameplay_identity_actor_security (
      person_id TEXT PRIMARY KEY, session_epoch INTEGER NOT NULL,
      actor_epoch INTEGER NOT NULL, revoked_at_ms INTEGER
    );
    CREATE TABLE gameplay_identity_devices (
      device_id TEXT PRIMARY KEY, person_id TEXT NOT NULL,
      device_key_epoch INTEGER NOT NULL, revoked_at_ms INTEGER
    );
    CREATE TABLE gameplay_identity_login_ceremonies (
      ceremony_id TEXT PRIMARY KEY, issuer TEXT NOT NULL, actor_id TEXT NOT NULL,
      device_id TEXT NOT NULL, credential_id TEXT NOT NULL, challenge TEXT NOT NULL,
      ceremony_digest TEXT NOT NULL, expires_at_ms INTEGER NOT NULL, consumed_at_ms INTEGER,
      session_epoch INTEGER NOT NULL, actor_epoch INTEGER NOT NULL, device_key_epoch INTEGER NOT NULL
    );
  `);
  raw.prepare("INSERT INTO gameplay_identity_registration_invites VALUES (?,?,?,?,?)")
    .run(IDs.inviteDigestSha256, NOW_MS - 1000, NOW_MS + 600_000, null, null);
  raw.prepare("INSERT INTO gameplay_identity_auth_actor_bindings VALUES (?,?,?)")
    .run(ISSUER, IDs.actorId, IDs.personId);
  raw.prepare("INSERT INTO gameplay_identity_actor_security VALUES (?,?,?,?)")
    .run(IDs.personId, 2, 3, null);
  raw.prepare("INSERT INTO gameplay_identity_devices VALUES (?,?,?,?)")
    .run(IDs.deviceId, IDs.personId, 4, null);
  raw.prepare("INSERT INTO gameplay_identity_login_credentials VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(IDs.credentialId, ISSUER, IDs.actorId, IDs.personId, IDs.deviceId, 1, 2, 3, 4,
      IDs.devicePublicKeySha256);

  let insertRuns = 0;
  let readbacks = 0;
  const database = {
    prepare(sql) {
      if (sql.startsWith("INSERT INTO gameplay_identity_login_ceremonies")) insertRuns++;
      if (sql.startsWith("SELECT ceremony_id,issuer,actor_id")) readbacks++;
      return {
        bind(...values) {
          const statement = raw.prepare(sql);
          return {
            async run() {
              try {
                const result = statement.run(...values);
                return { success: true, meta: { changes: Number(result.changes) } };
              } catch {
                return { success: false, meta: { changes: 0 } };
              }
            },
            async first() { return statement.get(...values) ?? null; },
          };
        },
      };
    },
  };
  return {
    database,
    raw,
    counts: () => ({ insertRuns, readbacks }),
  };
}

function adapter({ beginEnabled = false, beginAuthority } = {}) {
  return createInvitedEntryHttpAdapter({
    registrationAuthority: Object.freeze({
      async register() { return Object.freeze({ outcome: "registered" }); },
    }),
    loginComposition: Object.freeze({
      async finishInvitedLoginV1() {
        return Object.freeze({ outcome: "committed", sessionId: "opaque_session_id_0001" });
      },
    }),
    loginBeginAuthority: beginAuthority,
    enableLoginBegin: beginEnabled,
    gameKey: "synthetic-server-only-key",
    expectedDestinationOrigin: API_ORIGIN,
    allowedPageOrigins: [PAGE_ORIGIN],
  });
}

function post(path, body) {
  return new Request(API_ORIGIN + path, {
    method: "POST",
    headers: { Origin: PAGE_ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("pinned begin authority and D1 writer compose with the default-off entry adapter", async () => {
  const fixture = makeMemoryD1();
  let resolverCalls = 0;
  const invitationResolver = Object.freeze({
    async resolveEligibleInvitedLogin(input) {
      resolverCalls++;
      assert.equal(input.expectedIssuer, ISSUER);
      assert.equal(input.nowMs, NOW_MS);
      assert.deepEqual(input.proofEnvelope, { synthetic: "trusted-fixture" });
      return Object.freeze({
        outcome: "eligible",
        actorId: IDs.actorId,
        deviceId: IDs.deviceId,
        credentialId: IDs.credentialId,
        inviteDigestSha256: IDs.inviteDigestSha256,
        devicePublicKeySha256: IDs.devicePublicKeySha256,
        issuer: ISSUER,
        sessionEpoch: 2,
        actorEpoch: 3,
        deviceKeyEpoch: 4,
      });
    },
  });
  const writer = createInvitedLoginBeginD1Writer({
    database: fixture.database, expectedIssuer: ISSUER, now: () => NOW_MS,
  });
  const beginAuthority = createInvitedLoginBeginAuthority({
    invitationResolver, ceremonyWriter: writer, expectedIssuer: ISSUER, now: () => NOW_MS,
  });

  try {
    const disabled = adapter();
    assert.equal(await disabled(post("/v1/invited/login/begin", {
      proofEnvelope: { synthetic: "trusted-fixture" },
    })), null);
    assert.equal(resolverCalls, 0);
    assert.deepEqual(fixture.counts(), { insertRuns: 0, readbacks: 0 });

    const registration = await disabled(post("/v1/invited/registration", {
      proofEnvelope: { synthetic: true },
    }));
    assert.equal(registration.status, 200);
    assert.deepEqual(await registration.json(), { outcome: "registered" });

    const login = await disabled(post("/v1/invited/login", {
      ceremonyId: "ceremony_000000000001",
      ceremonyDigest: "c".repeat(64),
      devicePublicKeySha256: "d".repeat(64),
      assertionBytesBase64url: "AQID",
    }));
    assert.equal(login.status, 200);
    assert.deepEqual(await login.json(), {
      outcome: "committed", sessionId: "opaque_session_id_0001",
    });

    const enabled = adapter({ beginEnabled: true, beginAuthority });
    const response = await enabled(post("/v1/invited/login/begin", {
      proofEnvelope: { synthetic: "trusted-fixture" },
    }));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("access-control-allow-origin"), PAGE_ORIGIN);
    const payload = await response.json();
    assert.equal(payload.outcome, "begun");
    assert.deepEqual(Object.keys(payload).sort(), ["ceremony", "outcome"]);
    assert.deepEqual(Object.keys(payload.ceremony).sort(),
      ["ceremonyDigest", "ceremonyId", "challenge", "expiresAtMs"]);
    assert.equal("credentialId" in payload.ceremony, false);
    assert.equal("actorId" in payload.ceremony, false);
    assert.equal(resolverCalls, 1);
    assert.deepEqual(fixture.counts(), { insertRuns: 1, readbacks: 1 });
    const persisted = fixture.raw.prepare(
      "SELECT * FROM gameplay_identity_login_ceremonies",
    ).get();
    assert.equal(persisted.credential_id, IDs.credentialId);
    assert.equal(persisted.actor_id, IDs.actorId);
    assert.equal(persisted.consumed_at_ms, null);
  } finally {
    fixture.raw.close();
  }
});
