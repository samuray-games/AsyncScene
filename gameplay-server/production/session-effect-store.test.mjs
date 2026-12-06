import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { createSessionEffectStore } from "./session-effect-store.mjs";

const DESTINATION = "https://game.invalid";
const METHOD = "POST";
const PATH = "/v1/synthetic/authoritative-effect";
const PERSON_ID = "fixture-person-0001";
const DEVICE_ID = "fixture_device_0000001";
const SESSION_ID = "synthetic_session_id_001";
const NOW_MS = 1_800_000_000_000;
const TEST_BOUNDS = Object.freeze({
  maxClockSkewMs: 120_000,
  maxBodyBytes: 16_384,
});
const SCHEMA = readFileSync(new URL("./identity-session-schema.sql", import.meta.url), "utf8");

class SqlitePreparedStatement {
  constructor(database, sql, values = []) {
    this.database = database;
    this.sql = sql;
    this.values = values;
  }

  bind(...values) {
    return new SqlitePreparedStatement(this.database, this.sql, values);
  }

  async first() {
    return this.database.prepare(this.sql).get(...this.values) ?? null;
  }

  async all() {
    return { results: this.database.prepare(this.sql).all(...this.values) };
  }

  async run() {
    const result = this.database.prepare(this.sql).run(...this.values);
    return { success: true, meta: { changes: Number(result.changes) } };
  }
}

// Uses real built-in SQLite and the same transaction-level ordering promised by D1.batch.
// It is an offline SQL adapter, not a native D1 or Cloudflare integration test.
class SqliteD1BatchAdapter {
  constructor(database) {
    this.database = database;
  }

  prepare(sql) {
    return new SqlitePreparedStatement(this.database, sql);
  }

  async batch(statements) {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const results = statements.map(statement => {
        const result = this.database.prepare(statement.sql).run(...statement.values);
        return { success: true, meta: { changes: Number(result.changes) } };
      });
      this.database.exec("COMMIT");
      return results;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }
}

async function makeFixture({ afterResolve, sessionExpiresAtMs = NOW_MS + 300_000 } = {}) {
  let clockMs = NOW_MS;
  const database = new DatabaseSync(":memory:");
  database.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE gameplay_persons (
      person_id TEXT NOT NULL PRIMARY KEY
        CHECK (length(person_id) BETWEEN 1 AND 64 AND person_id = trim(person_id)),
      created_at_ms INTEGER NOT NULL
        CHECK (typeof(created_at_ms) = 'integer' AND created_at_ms BETWEEN 0 AND 9007199254740991)
    );
  `);
  database.exec(SCHEMA);

  const keyPair = await webcrypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const publicJwk = await webcrypto.subtle.exportKey("jwk", keyPair.publicKey);
  const fixturePublicJwk = {
    kty: publicJwk.kty,
    crv: publicJwk.crv,
    x: publicJwk.x,
    y: publicJwk.y,
    ext: true,
    key_ops: ["verify"],
  };

  database.prepare("INSERT INTO gameplay_persons(person_id,created_at_ms) VALUES (?,?)")
    .run(PERSON_ID, NOW_MS);
  database.prepare(`
    INSERT INTO gameplay_identity_actor_security
      (person_id,session_epoch,actor_epoch,revoked_at_ms,updated_at_ms)
    VALUES (?,?,?,?,?)
  `).run(PERSON_ID, 2, 3, null, NOW_MS);
  database.prepare(`
    INSERT INTO gameplay_identity_devices
      (device_id,person_id,device_key_epoch,public_key_jwk_json,revoked_at_ms,created_at_ms)
    VALUES (?,?,?,?,?,?)
  `).run(DEVICE_ID, PERSON_ID, 4, JSON.stringify(fixturePublicJwk), null, NOW_MS);
  database.prepare(`
    INSERT INTO gameplay_identity_sessions
      (session_id,person_id,device_id,api_origin,session_epoch,actor_epoch,
       device_key_epoch,issued_at_ms,expires_at_ms,revoked_at_ms)
    VALUES (?,?,?,?,?,?,?,?,?,?)
  `).run(SESSION_ID, PERSON_ID, DEVICE_ID, DESTINATION, 2, 3, 4, NOW_MS - 1000, sessionExpiresAtMs, null);

  const db = new SqliteD1BatchAdapter(database);
  const createK1Verifier = ({ resolveTrustedSession, expectedDestinationOrigin, expectedMethod, expectedPath, approvedSettings, now }) => {
    assert.equal(expectedDestinationOrigin, DESTINATION);
    assert.equal(expectedMethod, METHOD);
    assert.equal(expectedPath, PATH);
    assert.equal(approvedSettings.maxClockSkewMs, TEST_BOUNDS.maxClockSkewMs);
    assert.equal(approvedSettings.maxBodyBytes, TEST_BOUNDS.maxBodyBytes);

    return async request => {
      if (request.headers.get("X-Test-Proof") !== "valid") {
        return { ok: false, reason: "unauthorized" };
      }
      const sessionId = request.headers.get("Session-Id");
      const session = await resolveTrustedSession(sessionId);
      if (!session || session.active !== true || session.revokedAt !== null
          || session.apiOrigin !== DESTINATION
          || clockMs >= session.expiresAtMs
          || session.sessionEpoch !== session.currentSessionEpoch
          || session.actorEpoch !== session.currentActorEpoch
          || session.deviceKeyEpoch !== session.currentDeviceKeyEpoch) {
        return { ok: false, reason: "unauthorized" };
      }
      if (afterResolve) await afterResolve(database, () => clockMs, value => { clockMs = value; });
      return {
        ok: true,
        verifiedRequest: Object.freeze({
          scheme: "K1-SIG-V1",
          sessionId: session.sessionId,
          actorId: session.actorId,
          sessionEpoch: session.sessionEpoch,
          actorEpoch: session.actorEpoch,
          deviceKeyEpoch: session.deviceKeyEpoch,
          method: request.method,
          path: new URL(request.url).pathname + new URL(request.url).search,
          destinationOrigin: new URL(request.url).origin,
          nonce: request.headers.get("Signature-Nonce"),
          timestampMs: Number(request.headers.get("Signature-Timestamp")),
          bodySha256: "a".repeat(64),
        }),
      };
    };
  };

  const store = createSessionEffectStore({
    db,
    createK1Verifier,
    expectedDestinationOrigin: DESTINATION,
    expectedMethod: METHOD,
    expectedPath: PATH,
    approvedSettings: TEST_BOUNDS,
    now: () => clockMs,
  });

  return { database, db, store, keyPair, fixturePublicJwk, setClockMs: value => { clockMs = value; } };
}

function requestFor({ nonce = "synthetic_nonce_0001", timestamp = NOW_MS - 10, proofHeader = "valid" } = {}) {
  return new Request(DESTINATION + PATH, {
    method: METHOD,
    headers: {
      "Session-Id": SESSION_ID,
      "Signature-Nonce": nonce,
      "Signature-Timestamp": String(timestamp),
      "X-Test-Proof": proofHeader,
    },
    body: '{"personId":"client_forged_person"}',
  });
}

function fixtureEffectStatement(db, personId) {
  return db.prepare(`
    UPDATE gameplay_identity_actor_security
    SET updated_at_ms = updated_at_ms + 1
    WHERE person_id = ?
  `).bind(personId);
}

function scalar(database, sql, ...values) {
  return database.prepare(sql).get(...values).value;
}

test("resolver supplies the R719 trusted-session shape from existing person identity", async () => {
  const { database, store } = await makeFixture();
  try {
    const session = await store.resolveTrustedSession(SESSION_ID);
    assert.equal(session.sessionId, SESSION_ID);
    assert.equal(session.actorId, PERSON_ID);
    assert.equal(session.personId, PERSON_ID);
    assert.equal(session.apiOrigin, DESTINATION);
    assert.equal(session.sessionEpoch, 2);
    assert.equal(session.currentSessionEpoch, 2);
    assert.equal(session.actorEpoch, 3);
    assert.equal(session.currentActorEpoch, 3);
    assert.equal(session.deviceKeyEpoch, 4);
    assert.equal(session.currentDeviceKeyEpoch, 4);
    assert.equal(session.revokedAt, null);
    assert.equal(session.devicePublicKeyJwk.kty, "EC");
    assert.equal(Object.hasOwn(session.devicePublicKeyJwk, "d"), false);
    assert.equal(await store.resolveTrustedSession("unknown_session_id_000"), null);
  } finally {
    database.close();
  }
});

test("one signed request consumes a unique nonce and applies one trusted prepared effect atomically", async () => {
  const { database, db, store } = await makeFixture();
  try {
    let composedPersonId;
    const result = await store.applySignedRequest({
      request: requestFor(),
      composeTrustedEffect: ({ personId, actorId }) => {
        composedPersonId = personId;
        assert.equal(actorId, PERSON_ID);
        return fixtureEffectStatement(db, personId);
      },
    });

    assert.deepEqual(result, { ok: true, effectApplied: true, nonceConsumed: true });
    assert.equal(composedPersonId, PERSON_ID);
    assert.equal(scalar(database, "SELECT count(*) AS value FROM gameplay_identity_consumed_nonces"), 1);
    assert.equal(scalar(database, "SELECT count(*) AS value FROM gameplay_identity_effect_batch_guards"), 0);
    assert.equal(scalar(database, "SELECT updated_at_ms AS value FROM gameplay_identity_actor_security WHERE person_id=?", PERSON_ID), NOW_MS + 1);
  } finally {
    database.close();
  }
});

test("body-supplied identity is ignored in favor of the trusted person mapping", async () => {
  const { database, db, store } = await makeFixture();
  try {
    const request = requestFor();
    const forgedBodyIdentity = (await request.clone().json()).personId;
    let trustedPersonId;
    const result = await store.applySignedRequest({
      request,
      composeTrustedEffect: ({ personId, actorId }) => {
        trustedPersonId = personId;
        assert.equal(actorId, PERSON_ID);
        return fixtureEffectStatement(db, personId);
      },
    });

    assert.equal(forgedBodyIdentity, "client_forged_person");
    assert.equal(trustedPersonId, PERSON_ID);
    assert.deepEqual(result, { ok: true, effectApplied: true, nonceConsumed: true });
  } finally {
    database.close();
  }
});

test("stale actor epoch after proof lookup aborts before nonce or effect", async () => {
  const { database, db, store } = await makeFixture({
    afterResolve(db) {
      db.prepare(`
        UPDATE gameplay_identity_actor_security
        SET actor_epoch = actor_epoch + 1, updated_at_ms = updated_at_ms + 1
        WHERE person_id = ?
      `).run(PERSON_ID);
    },
  });
  try {
    const result = await store.applySignedRequest({
      request: requestFor(),
      composeTrustedEffect: ({ personId }) => fixtureEffectStatement(db, personId),
    });
    assert.equal(result.ok, false);
    assert.equal(scalar(database, "SELECT count(*) AS value FROM gameplay_identity_consumed_nonces"), 0);
    assert.equal(scalar(database, "SELECT updated_at_ms AS value FROM gameplay_identity_actor_security WHERE person_id=?", PERSON_ID), NOW_MS + 1);
  } finally {
    database.close();
  }
});

test("revoked session, device, and actor fail the final batch predicate", async t => {
  for (const target of ["session", "device", "actor"]) {
    await t.test(target, async () => {
      const { database, db, store } = await makeFixture({
        afterResolve(db) {
          if (target === "session") {
            db.prepare("UPDATE gameplay_identity_sessions SET revoked_at_ms=? WHERE session_id=?")
              .run(NOW_MS, SESSION_ID);
          } else if (target === "device") {
            db.prepare("UPDATE gameplay_identity_devices SET revoked_at_ms=? WHERE device_id=?")
              .run(NOW_MS, DEVICE_ID);
          } else {
            db.prepare("UPDATE gameplay_identity_actor_security SET revoked_at_ms=? WHERE person_id=?")
              .run(NOW_MS, PERSON_ID);
          }
        },
      });
      try {
        const result = await store.applySignedRequest({
          request: requestFor(),
          composeTrustedEffect: ({ personId }) => fixtureEffectStatement(db, personId),
        });
        assert.equal(result.ok, false);
        assert.equal(scalar(database, "SELECT count(*) AS value FROM gameplay_identity_consumed_nonces"), 0);
        assert.equal(scalar(database, "SELECT updated_at_ms AS value FROM gameplay_identity_actor_security WHERE person_id=?", PERSON_ID), NOW_MS);
      } finally {
        database.close();
      }
    });
  }
});

test("expiry crossed after proof lookup fails in the atomic batch", async () => {
  const { database, db, store } = await makeFixture({
    sessionExpiresAtMs: NOW_MS + 50,
    afterResolve(_db, _getClock, setClockMs) {
      setClockMs(NOW_MS + 100);
    },
  });
  try {
    const result = await store.applySignedRequest({
      request: requestFor(),
      composeTrustedEffect: ({ personId }) => fixtureEffectStatement(db, personId),
    });
    assert.equal(result.ok, false);
    assert.equal(scalar(database, "SELECT count(*) AS value FROM gameplay_identity_consumed_nonces"), 0);
  } finally {
    database.close();
  }
});

test("a zero-row or SQL-failing trusted effect rolls back nonce insertion", async t => {
  await t.test("zero-row effect", async () => {
    const { database, db, store } = await makeFixture();
    try {
      const result = await store.applySignedRequest({
        request: requestFor(),
        composeTrustedEffect: () => db.prepare("UPDATE gameplay_identity_actor_security SET updated_at_ms=updated_at_ms WHERE person_id=?").bind("missing-person"),
      });
      assert.equal(result.ok, false);
      assert.equal(scalar(database, "SELECT count(*) AS value FROM gameplay_identity_consumed_nonces"), 0);
      assert.equal(scalar(database, "SELECT count(*) AS value FROM gameplay_identity_effect_batch_guards"), 0);
    } finally {
      database.close();
    }
  });

  await t.test("constraint-failing effect", async () => {
    const { database, db, store } = await makeFixture();
    try {
      const result = await store.applySignedRequest({
        request: requestFor(),
        composeTrustedEffect: ({ personId }) => db.prepare("UPDATE gameplay_identity_actor_security SET actor_epoch=-1 WHERE person_id=?").bind(personId),
      });
      assert.equal(result.ok, false);
      assert.equal(scalar(database, "SELECT count(*) AS value FROM gameplay_identity_consumed_nonces"), 0);
      assert.equal(scalar(database, "SELECT actor_epoch AS value FROM gameplay_identity_actor_security WHERE person_id=?", PERSON_ID), 3);
    } finally {
      database.close();
    }
  });
});



test("session, actor, and device epoch changes after proof lookup abort the final batch", async t => {
  for (const target of ["session", "actor", "device"]) {
    await t.test(target, async () => {
      const { database, db, store } = await makeFixture({
        afterResolve(db) {
          if (target === "session") {
            db.prepare("UPDATE gameplay_identity_actor_security SET session_epoch=session_epoch+1 WHERE person_id=?")
              .run(PERSON_ID);
          } else if (target === "actor") {
            db.prepare("UPDATE gameplay_identity_actor_security SET actor_epoch=actor_epoch+1 WHERE person_id=?")
              .run(PERSON_ID);
          } else {
            db.prepare("UPDATE gameplay_identity_devices SET device_key_epoch=device_key_epoch+1 WHERE device_id=?")
              .run(DEVICE_ID);
          }
        },
      });
      try {
        const result = await store.applySignedRequest({
          request: requestFor(),
          composeTrustedEffect: ({ personId }) => fixtureEffectStatement(db, personId),
        });
        assert.equal(result.ok, false);
        assert.equal(scalar(database, "SELECT count(*) AS value FROM gameplay_identity_consumed_nonces"), 0);
        assert.equal(scalar(database, "SELECT updated_at_ms AS value FROM gameplay_identity_actor_security WHERE person_id=?", PERSON_ID), NOW_MS);
      } finally {
        database.close();
      }
    });
  }
});

test("duplicate session nonce rejects the second request without a second effect", async () => {
  const { database, db, store } = await makeFixture();
  try {
    const composeTrustedEffect = ({ personId }) => fixtureEffectStatement(db, personId);
    assert.equal((await store.applySignedRequest({ request: requestFor(), composeTrustedEffect })).ok, true);
    assert.equal((await store.applySignedRequest({ request: requestFor(), composeTrustedEffect })).ok, false);
    assert.equal(scalar(database, "SELECT count(*) AS value FROM gameplay_identity_consumed_nonces"), 1);
    assert.equal(scalar(database, "SELECT updated_at_ms AS value FROM gameplay_identity_actor_security WHERE person_id=?", PERSON_ID), NOW_MS + 1);
  } finally {
    database.close();
  }
});

test("missing approved bounds, malformed proof, and unknown person fail closed", async () => {
  const { database, db, store } = await makeFixture();
  try {
    const noBounds = createSessionEffectStore({
      db,
      createK1Verifier: () => async () => ({ ok: true, verifiedRequest: {} }),
      expectedDestinationOrigin: DESTINATION,
      expectedMethod: METHOD,
      expectedPath: PATH,
      approvedSettings: { maxClockSkewMs: 0, maxBodyBytes: undefined },
      now: () => NOW_MS,
    });
    assert.deepEqual(await noBounds.applySignedRequest({
      request: requestFor(),
      composeTrustedEffect: ({ personId }) => fixtureEffectStatement(db, personId),
    }), { ok: false, reason: "unavailable" });

    assert.equal((await store.applySignedRequest({
      request: requestFor({ proofHeader: "missing" }),
      composeTrustedEffect: ({ personId }) => fixtureEffectStatement(db, personId),
    })).ok, false);

    assert.throws(() => {
      database.prepare("INSERT INTO gameplay_identity_actor_security(person_id,session_epoch,actor_epoch,revoked_at_ms,updated_at_ms) VALUES (?,?,?,?,?)")
        .run("unregistered_person", 1, 1, null, NOW_MS);
    }, /FOREIGN KEY/);
    assert.equal(scalar(database, "SELECT count(*) AS value FROM gameplay_identity_consumed_nonces"), 0);
  } finally {
    database.close();
  }
});
