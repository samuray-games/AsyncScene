import assert from "node:assert/strict";
import test from "node:test";
import { createInvitedRegistrationAuthority } from "./invited-registration-authority.mjs";

const DIGEST = "a".repeat(64);
const KEY_DIGEST = "b".repeat(64);
const ISSUER = "trusted-issuer-v1";
const ACTOR = "actor_000000000001";
const DEVICE = "device_000000000001";
const PERSON = "person_000000000001";
const SNAPSHOT = "snapshot_000000000001";
const NOW = 1_900_000_000_000;
const JWK = Object.freeze({
  kty: "EC",
  crv: "P-256",
  x: "A".repeat(43),
  y: "B".repeat(43),
});
const JWK_JSON = JSON.stringify(JWK);

function invite(overrides = {}) {
  return {
    invite_digest_sha256: DIGEST,
    issued_at_ms: NOW - 1_000,
    expires_at_ms: NOW + 10_000,
    revoked_at_ms: null,
    consumed_at_ms: null,
    consumed_issuer: null,
    consumed_actor_id: null,
    consumed_person_id: null,
    consumed_device_id: null,
    consumed_public_key_sha256: null,
    consumed_session_epoch: null,
    consumed_actor_epoch: null,
    consumed_device_key_epoch: null,
    ...overrides,
  };
}

function actorRow(overrides = {}) {
  return {
    issuer: ISSUER,
    actor_id: ACTOR,
    person_id: PERSON,
    session_epoch: 0,
    actor_epoch: 0,
    revoked_at_ms: null,
    ...overrides,
  };
}

function deviceRow(overrides = {}) {
  return {
    device_id: DEVICE,
    person_id: PERSON,
    device_key_epoch: 0,
    revoked_at_ms: null,
    public_key_jwk_json: JWK_JSON,
    ...overrides,
  };
}

function d1Result(rows = [], changes = 0) {
  return { success: true, results: rows, meta: { changes } };
}

function readBatch({ currentInvite = invite(), actor = [], device = [], receipt = [] } = {}) {
  return [
    d1Result([currentInvite]),
    d1Result(actor),
    d1Result(device),
    d1Result(receipt),
  ];
}

function committedBatch() {
  return [
    d1Result([], 1), d1Result([], 1), d1Result([], 1),
    d1Result([], 1), d1Result([], 1), d1Result([], 1),
  ];
}

class FakeD1 {
  constructor({ hint = invite(), batches = [] } = {}) {
    this.hint = hint;
    this.batches = [...batches];
    this.calls = [];
  }

  prepare(sql) {
    const db = this;
    return {
      sql,
      values: [],
      bind(...values) {
        return {
          sql,
          values,
          async first() {
            db.calls.push({ kind: "first", sql, values });
            return db.hint;
          },
        };
      },
    };
  }

  async batch(statements) {
    this.calls.push({ kind: statements.length === 6 ? "write" : "read", statements });
    const next = this.batches.shift();
    if (next instanceof Error) throw next;
    return typeof next === "function" ? next(statements) : next;
  }
}

function makeProof() {
  return {
    verified: true,
    context: "game-registration-v1",
    inviteDigestSha256: DIGEST,
    issuer: ISSUER,
    actorId: ACTOR,
    publicKeySha256: KEY_DIGEST,
    verifiedAtMs: NOW - 500,
  };
}

function makeAuthority(db, { matched = true } = {}) {
  const ids = {
    snapshot: SNAPSHOT,
    device: DEVICE,
    person: PERSON,
  };
  return createInvitedRegistrationAuthority({
    db,
    verifyRegistrationProof: async (_envelope, expected) => {
      assert.equal(expected.expectedIssuer, ISSUER);
      assert.equal(expected.expectedContext, "game-registration-v1");
      assert.equal(expected.nowMs, NOW);
      return makeProof();
    },
    matchGameKey: async ({ gameKey, verifiedProof, storedPublicKeyJwk }) => {
      assert.equal(gameKey, "trusted-game-key");
      assert.equal(verifiedProof.publicKeySha256, KEY_DIGEST);
      if (storedPublicKeyJwk) assert.deepEqual(storedPublicKeyJwk, JWK);
      return { matched, publicKeySha256: KEY_DIGEST, publicKeyJwk: JWK };
    },
    allocateId: async kind => ids[kind],
    expectedIssuer: ISSUER,
    expectedContext: "game-registration-v1",
    now: () => NOW,
  });
}

function exactCommittedRead() {
  return readBatch({
    currentInvite: invite({
      consumed_at_ms: NOW,
      consumed_issuer: ISSUER,
      consumed_actor_id: ACTOR,
      consumed_person_id: PERSON,
      consumed_device_id: DEVICE,
      consumed_public_key_sha256: KEY_DIGEST,
      consumed_session_epoch: 0,
      consumed_actor_epoch: 0,
      consumed_device_key_epoch: 0,
    }),
    actor: [actorRow()],
    device: [deviceRow()],
    receipt: [{ person_id: PERSON }],
  });
}

test("first use requires verified proof and independently matched game key", async () => {
  const db = new FakeD1({
    batches: [readBatch(), committedBatch(), exactCommittedRead()],
  });
  const authority = makeAuthority(db);
  const result = await authority.register({
    proofEnvelope: Object.freeze({ opaque: "verified-internal-proof" }),
    gameKey: "trusted-game-key",
  });

  assert.deepEqual(result, { outcome: "registered" });
  assert.deepEqual(Object.keys(result), ["outcome"]);
  const write = db.calls.find(call => call.kind === "write");
  assert.ok(write);
  assert.equal(write.statements.length, 6);
  assert.match(write.statements[0].sql, /NOT EXISTS[\s\S]*gameplay_identity_auth_actor_bindings/u);
  for (const statement of write.statements.slice(1, 5)) {
    assert.match(statement.sql, /EXISTS \(SELECT 1 FROM gameplay_persons/u);
  }
  assert.doesNotMatch(JSON.stringify(result), /person|device|invite|session|actor/u);
});

test("a failed independent game-key match stops before any write", async () => {
  const db = new FakeD1({ batches: [readBatch()] });
  const result = await makeAuthority(db, { matched: false }).register({
    proofEnvelope: {},
    gameKey: "trusted-game-key",
  });

  assert.deepEqual(result, { outcome: "rejected" });
  assert.equal(db.calls.some(call => call.kind === "write"), false);
});

test("expired invite is rejected before writes", async () => {
  const db = new FakeD1({
    batches: [readBatch({ currentInvite: invite({ expires_at_ms: NOW }) })],
  });
  const result = await makeAuthority(db).register({
    proofEnvelope: {},
    gameKey: "trusted-game-key",
  });

  assert.deepEqual(result, { outcome: "rejected" });
  assert.equal(db.calls.some(call => call.kind === "write"), false);
});

test("exact durable replay requires current R785 evidence and the matching receipt", async () => {
  const consumed = invite({
    consumed_at_ms: NOW - 100,
    consumed_issuer: ISSUER,
    consumed_actor_id: ACTOR,
    consumed_person_id: PERSON,
    consumed_device_id: DEVICE,
    consumed_public_key_sha256: KEY_DIGEST,
    consumed_session_epoch: 0,
    consumed_actor_epoch: 0,
    consumed_device_key_epoch: 0,
  });
  const db = new FakeD1({
    hint: consumed,
    batches: [readBatch({
      currentInvite: consumed,
      actor: [actorRow()],
      device: [deviceRow()],
      receipt: [{ person_id: PERSON }],
    })],
  });
  const result = await makeAuthority(db).register({
    proofEnvelope: {},
    gameKey: "trusted-game-key",
  });

  assert.deepEqual(result, { outcome: "already_registered" });
  assert.equal(db.calls.some(call => call.kind === "write"), false);
});

test("consumed invite without a matching receipt is not treated as registered", async () => {
  const consumed = invite({
    consumed_at_ms: NOW - 100,
    consumed_issuer: ISSUER,
    consumed_actor_id: ACTOR,
    consumed_person_id: PERSON,
    consumed_device_id: DEVICE,
    consumed_public_key_sha256: KEY_DIGEST,
    consumed_session_epoch: 0,
    consumed_actor_epoch: 0,
    consumed_device_key_epoch: 0,
  });
  const db = new FakeD1({
    hint: consumed,
    batches: [readBatch({
      currentInvite: consumed,
      actor: [actorRow()],
      device: [deviceRow()],
      receipt: [],
    })],
  });
  const result = await makeAuthority(db).register({
    proofEnvelope: {},
    gameKey: "trusted-game-key",
  });

  assert.deepEqual(result, { outcome: "rejected" });
  assert.equal(db.calls.some(call => call.kind === "write"), false);
});

test("epoch mismatch is rejected without writing", async () => {
  const consumed = invite({
    consumed_at_ms: NOW - 100,
    consumed_issuer: ISSUER,
    consumed_actor_id: ACTOR,
    consumed_person_id: PERSON,
    consumed_device_id: DEVICE,
    consumed_public_key_sha256: KEY_DIGEST,
    consumed_session_epoch: 0,
    consumed_actor_epoch: 0,
    consumed_device_key_epoch: 0,
  });
  const db = new FakeD1({
    hint: consumed,
    batches: [readBatch({
      currentInvite: consumed,
      actor: [actorRow({ actor_epoch: 1 })],
      device: [deviceRow()],
      receipt: [{ person_id: PERSON }],
    })],
  });
  const result = await makeAuthority(db).register({
    proofEnvelope: {},
    gameKey: "trusted-game-key",
  });

  assert.deepEqual(result, { outcome: "rejected" });
  assert.equal(db.calls.some(call => call.kind === "write"), false);
});

test("ineligible invite plus person-id collision gates every dependent insert", async () => {
  const invalidInvite = invite({ expires_at_ms: NOW });
  const db = new FakeD1({
    batches: [
      readBatch(),
      statements => {
        assert.equal(statements.length, 6);
        for (const statement of statements.slice(1, 5)) {
          assert.match(statement.sql, /gameplay_persons p WHERE p\.person_id = \?/);
          assert.match(statement.sql, /gameplay_identity_registration_invites i/);
          assert.match(statement.sql, /i\.revoked_at_ms IS NULL/);
          assert.match(statement.sql, /i\.consumed_at_ms IS NULL/);
          assert.ok(statement.values.includes(DIGEST));
        }
        // Fake D1 models first INSERT's zero rows and all dependent statements as no-ops.
        return Array.from({ length: 6 }, () => d1Result([], 0));
      },
      readBatch({ currentInvite: invalidInvite }),
    ],
  });

  const result = await makeAuthority(db).register({
    proofEnvelope: {},
    gameKey: "trusted-game-key",
  });

  assert.deepEqual(result, { outcome: "unavailable" });
});

test("zero-row batch results never report success when no commit receipt exists", async () => {
  const db = new FakeD1({
    batches: [readBatch(), d1Result([], 0), readBatch()],
  });
  const result = await makeAuthority(db).register({
    proofEnvelope: {},
    gameKey: "trusted-game-key",
  });

  assert.deepEqual(result, { outcome: "unavailable" });
});

test("ambiguous batch failure returns no success; a later same-invite read confirms replay", async () => {
  const consumed = invite({
    consumed_at_ms: NOW,
    consumed_issuer: ISSUER,
    consumed_actor_id: ACTOR,
    consumed_person_id: PERSON,
    consumed_device_id: DEVICE,
    consumed_public_key_sha256: KEY_DIGEST,
    consumed_session_epoch: 0,
    consumed_actor_epoch: 0,
    consumed_device_key_epoch: 0,
  });
  const db = new FakeD1({
    batches: [readBatch(), new Error("hidden transport error"), readBatch({
      currentInvite: consumed,
      actor: [actorRow()],
      device: [deviceRow()],
      receipt: [{ person_id: PERSON }],
    })],
  });
  const authority = makeAuthority(db);
  const first = await authority.register({
    proofEnvelope: {},
    gameKey: "trusted-game-key",
  });
  assert.deepEqual(first, { outcome: "unavailable" });

  db.hint = consumed;
  const retry = await authority.register({
    proofEnvelope: {},
    gameKey: "trusted-game-key",
  });
  assert.deepEqual(retry, { outcome: "already_registered" });
  assert.deepEqual(Object.keys(retry), ["outcome"]);
});

test("malformed proof and mismatched context fail closed without database writes", async () => {
  const db = new FakeD1();
  const authority = createInvitedRegistrationAuthority({
    db,
    verifyRegistrationProof: async () => ({ ...makeProof(), context: "wrong-context" }),
    matchGameKey: async () => ({ matched: true, publicKeySha256: KEY_DIGEST, publicKeyJwk: JWK }),
    allocateId: async kind => ({ snapshot: SNAPSHOT, device: DEVICE, person: PERSON }[kind]),
    expectedIssuer: ISSUER,
    expectedContext: "game-registration-v1",
    now: () => NOW,
  });

  const result = await authority.register({ proofEnvelope: {}, gameKey: "trusted-game-key" });
  assert.deepEqual(result, { outcome: "rejected" });
  assert.equal(db.calls.length, 0);
});
