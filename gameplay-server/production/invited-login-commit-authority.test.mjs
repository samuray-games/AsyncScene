import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, webcrypto } from "node:crypto";
import { createInviteLoginCommitAuthority } from "./invited-login-commit-authority.mjs";

const NOW = 1_800_000_000_000;
const ISSUER = "trusted-login-v1";
const AUDIENCE = "gameplay-server";
const API_ORIGIN = "https://game.example";
const PERSON_ID = "person_01";
const ACTOR_ID = "actor_0000000000000001";
const DEVICE_ID = "device_0000000000000001";
const PROOF_ID = "proof_0000000000000001";
const SESSION_ID = "session_000000000000001";
const CEREMONY_ID = "ceremony_000000000000001";
const DIGEST = "a".repeat(64);

function deepCloneMap(map) {
  return new Map([...map].map(([key, value]) => [key, structuredClone(value)]));
}

class MemoryD1 {
  constructor({ beforeCommit, throwAfterCommitOnce = false } = {}) {
    this.actor = {
      person_id: PERSON_ID,
      session_epoch: 4,
      actor_epoch: 9,
      revoked_at_ms: null,
    };
    const { publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    this.jwk = publicKey.export({ format: "jwk" });
    this.jwkJson = JSON.stringify(this.jwk);
    this.binding = { issuer: ISSUER, actor_id: ACTOR_ID, person_id: PERSON_ID };
    this.device = {
      device_id: DEVICE_ID,
      person_id: PERSON_ID,
      device_key_epoch: 3,
      revoked_at_ms: null,
      public_key_jwk_json: this.jwkJson,
    };
    this.sessions = new Map();
    this.receipts = new Map();
    this.beforeCommit = beforeCommit;
    this.throwAfterCommitOnce = throwAfterCommitOnce;
    this.didThrowAfterCommit = false;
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
            if (!sql.includes("FROM gameplay_identity_login_proof_receipts")) {
              throw new Error("unexpected first query");
            }
            const row = db.receipts.get(values[0]);
            return row ? structuredClone(row) : null;
          },
        };
      },
    };
  }

  async batch(queries) {
    const isWrite = queries.some(query => query.sql.includes("INSERT INTO gameplay_identity_sessions"));
    if (isWrite && this.beforeCommit) await this.beforeCommit(this);
    const originalSessions = deepCloneMap(this.sessions);
    const originalReceipts = deepCloneMap(this.receipts);
    let priorChanges = 0;
    const results = [];
    try {
      for (const query of queries) {
        const { sql, values } = query;
        let rows = [];
        let changes = 0;
        if (sql.includes("FROM gameplay_identity_auth_actor_bindings b")
            && sql.includes("JOIN gameplay_identity_devices d")
            && sql.includes("SELECT b.issuer,b.actor_id,b.person_id")) {
          const [issuer, actorId] = values;
          if (issuer === this.binding.issuer && actorId === this.binding.actor_id) {
            rows = [{
              issuer: this.binding.issuer,
              actor_id: this.binding.actor_id,
              person_id: this.binding.person_id,
              session_epoch: this.actor.session_epoch,
              actor_epoch: this.actor.actor_epoch,
              actor_revoked_at_ms: this.actor.revoked_at_ms,
              device_id: this.device.device_id,
              device_person_id: this.device.person_id,
              device_key_epoch: this.device.device_key_epoch,
              device_revoked_at_ms: this.device.revoked_at_ms,
              public_key_jwk_json: this.device.public_key_jwk_json,
            }];
          }
        } else if (sql.startsWith("INSERT INTO gameplay_identity_sessions")) {
          const [
            sessionId, personId, deviceId, apiOrigin, sessionEpoch, actorEpoch,
            deviceKeyEpoch, issuedAtMs, expiresAtMs, issuer, actorId,
            bindingPersonId, expectedSessionEpoch, expectedActorEpoch,
            expectedDeviceId, expectedDevicePersonId, expectedDeviceEpoch,
            expectedJwkJson, proofId,
          ] = values;
          const valid = issuer === this.binding.issuer
            && actorId === this.binding.actor_id
            && bindingPersonId === this.binding.person_id
            && expectedSessionEpoch === this.actor.session_epoch
            && expectedActorEpoch === this.actor.actor_epoch
            && this.actor.revoked_at_ms === null
            && expectedDeviceId === this.device.device_id
            && expectedDevicePersonId === this.device.person_id
            && expectedDeviceEpoch === this.device.device_key_epoch
            && this.device.revoked_at_ms === null
            && expectedJwkJson === this.device.public_key_jwk_json
            && personId === this.actor.person_id
            && deviceId === this.device.device_id
            && sessionEpoch === this.actor.session_epoch
            && actorEpoch === this.actor.actor_epoch
            && deviceKeyEpoch === this.device.device_key_epoch
            && apiOrigin === API_ORIGIN
            && expiresAtMs > issuedAtMs
            && !this.receipts.has(proofId)
            && !this.sessions.has(sessionId);
          if (valid) {
            this.sessions.set(sessionId, {
              session_id: sessionId,
              person_id: personId,
              device_id: deviceId,
              api_origin: apiOrigin,
              session_epoch: sessionEpoch,
              actor_epoch: actorEpoch,
              device_key_epoch: deviceKeyEpoch,
              issued_at_ms: issuedAtMs,
              expires_at_ms: expiresAtMs,
              revoked_at_ms: null,
            });
            changes = 1;
          }
        } else if (sql.startsWith("INSERT INTO gameplay_identity_login_proof_receipts")) {
          const [
            proofId, proofVersion, issuer, audience, actorId, personId, deviceId,
            deviceDigest, issuedAtMs, expiresAtMs, ceremonyId, ceremonyDigest,
            sessionId, createdAtMs,
          ] = values;
          const session = this.sessions.get(sessionId);
          const valid = priorChanges === 1
            && session
            && !this.receipts.has(proofId)
            && ![...this.receipts.values()].some(receipt => receipt.session_id === sessionId)
            && session.person_id === personId
            && session.device_id === deviceId
            && session.revoked_at_ms === null
            && session.expires_at_ms > createdAtMs
            && this.actor.revoked_at_ms === null
            && this.device.revoked_at_ms === null
            && session.session_epoch === this.actor.session_epoch
            && session.actor_epoch === this.actor.actor_epoch
            && session.device_key_epoch === this.device.device_key_epoch
            && issuer === this.binding.issuer
            && actorId === this.binding.actor_id
            && personId === this.binding.person_id
            && proofVersion === "LOGIN-PROOF-V1"
            && audience === AUDIENCE
            && /^[0-9a-f]{64}$/u.test(deviceDigest)
            && issuedAtMs <= createdAtMs
            && expiresAtMs > issuedAtMs
            && /^[0-9a-f]{64}$/u.test(ceremonyDigest)
            && ceremonyId.length >= 16;
          if (!valid) throw new Error("LOGIN_PROOF_RECEIPT_WITHOUT_CURRENT_SESSION");
          this.receipts.set(proofId, {
            proof_id: proofId,
            proof_version: proofVersion,
            issuer,
            audience,
            actor_id: actorId,
            person_id: personId,
            device_id: deviceId,
            device_public_key_sha256: deviceDigest,
            issued_at_ms: issuedAtMs,
            expires_at_ms: expiresAtMs,
            ceremony_id: ceremonyId,
            ceremony_digest: ceremonyDigest,
            session_id: sessionId,
            created_at_ms: createdAtMs,
          });
          changes = 1;
        } else if (sql.includes("FROM gameplay_identity_login_proof_receipts")) {
          rows = [...this.receipts.values()]
            .filter(receipt => receipt.proof_id === values[0])
            .map(value => structuredClone(value));
        } else if (sql.includes("FROM gameplay_identity_sessions s")) {
          const [sessionId, personId, deviceId, issuer, actorId] = values;
          const session = this.sessions.get(sessionId);
          if (session && session.person_id === personId && session.device_id === deviceId
              && issuer === this.binding.issuer && actorId === this.binding.actor_id) {
            rows = [{
              ...structuredClone(session),
              current_session_epoch: this.actor.session_epoch,
              current_actor_epoch: this.actor.actor_epoch,
              actor_revoked_at_ms: this.actor.revoked_at_ms,
              current_device_key_epoch: this.device.device_key_epoch,
              device_revoked_at_ms: this.device.revoked_at_ms,
              bound_issuer: this.binding.issuer,
              bound_actor_id: this.binding.actor_id,
            }];
          }
        } else {
          throw new Error("unexpected SQL");
        }
        priorChanges = changes;
        results.push({ success: true, meta: { changes }, results: rows });
      }
    } catch (error) {
      this.sessions = originalSessions;
      this.receipts = originalReceipts;
      throw error;
    }
    if (isWrite && this.throwAfterCommitOnce && !this.didThrowAfterCommit) {
      this.didThrowAfterCommit = true;
      throw new Error("simulated ambiguous transport after commit");
    }
    return results;
  }
}

async function fixture(options = {}) {
  const db = new MemoryD1(options);
  const spki = await webcrypto.subtle.exportKey(
    "spki",
    await webcrypto.subtle.importKey(
      "jwk", db.jwk, { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"],
    ),
  );
  const digest = new Uint8Array(await webcrypto.subtle.digest("SHA-256", spki));
  const devicePublicKeySha256 = [...digest].map(byte => byte.toString(16).padStart(2, "0")).join("");
  const proof = Object.freeze({
    version: "LOGIN-PROOF-V1",
    issuer: ISSUER,
    audience: AUDIENCE,
    proofId: PROOF_ID,
    actorId: ACTOR_ID,
    devicePublicKeySha256,
    issuedAtMs: NOW - 100,
    expiresAtMs: NOW + 10_000,
    ceremonyId: CEREMONY_ID,
    ceremonyDigest: DIGEST,
  });
  const authority = createInviteLoginCommitAuthority({
    db,
    verifyPrivateProof: async proofId => proofId === proof.proofId ? proof : null,
    issuer: ISSUER,
    audience: AUDIENCE,
    maxProofLifetimeMs: 60_000,
    maxClockSkewMs: 1_000,
    apiOrigin: API_ORIGIN,
    sessionLifetimeMs: 30_000,
    now: () => NOW,
    allocateSessionId: async () => SESSION_ID,
    cryptoProvider: webcrypto,
  });
  return { db, proof, commit: authority.commitVerifiedInviteLoginV1 };
}

test("commits one session and immutable proof receipt, then replays without session id", async () => {
  const { db, proof, commit } = await fixture();
  const first = await commit(proof);
  assert.deepEqual(first, {
    outcome: "committed",
    proofId: PROOF_ID,
    actorId: ACTOR_ID,
    ceremonyId: CEREMONY_ID,
    ceremonyDigest: DIGEST,
    devicePublicKeySha256: proof.devicePublicKeySha256,
    sessionId: SESSION_ID,
  });
  assert.equal(db.sessions.size, 1);
  assert.equal(db.receipts.size, 1);
  const replay = await commit(proof);
  assert.deepEqual(replay, {
    outcome: "replayed",
    proofId: PROOF_ID,
    actorId: ACTOR_ID,
    ceremonyId: CEREMONY_ID,
    ceremonyDigest: DIGEST,
    devicePublicKeySha256: proof.devicePublicKeySha256,
  });
  assert.equal(Object.hasOwn(replay, "sessionId"), false);
  assert.equal(db.sessions.size, 1);
  assert.equal(db.receipts.size, 1);
});

test("rejects a changed context on an already consumed proof id", async () => {
  const { db, proof, commit } = await fixture();
  assert.equal((await commit(proof)).outcome, "committed");
  const changed = Object.freeze({ ...proof, ceremonyDigest: "b".repeat(64) });
  assert.equal((await commit(changed)).outcome, "rejected");
  assert.equal(db.sessions.size, 1);
  assert.equal(db.receipts.size, 1);
});

test("does not call the verifier for malformed or extended proof records", async () => {
  const { db, proof } = await fixture();
  let verifierCalls = 0;
  const authority = createInviteLoginCommitAuthority({
    db,
    verifyPrivateProof: async () => { verifierCalls += 1; return proof; },
    issuer: ISSUER,
    audience: AUDIENCE,
    maxProofLifetimeMs: 60_000,
    maxClockSkewMs: 1_000,
    apiOrigin: API_ORIGIN,
    sessionLifetimeMs: 30_000,
    now: () => NOW,
    allocateSessionId: async () => SESSION_ID,
    cryptoProvider: webcrypto,
  });
  assert.equal((await authority.commitVerifiedInviteLoginV1({ ...proof, extra: true })).outcome, "rejected");
  assert.equal(verifierCalls, 0);
});

test("rejects when the private verifier's exact stored claims differ from the request", async () => {
  const { db, proof } = await fixture();
  const authority = createInviteLoginCommitAuthority({
    db,
    verifyPrivateProof: async () => ({ ...proof, ceremonyDigest: "c".repeat(64) }),
    issuer: ISSUER,
    audience: AUDIENCE,
    maxProofLifetimeMs: 60_000,
    maxClockSkewMs: 1_000,
    apiOrigin: API_ORIGIN,
    sessionLifetimeMs: 30_000,
    now: () => NOW,
    allocateSessionId: async () => SESSION_ID,
    cryptoProvider: webcrypto,
  });
  assert.equal((await authority.commitVerifiedInviteLoginV1(proof)).outcome, "rejected");
  assert.equal(db.sessions.size, 0);
  assert.equal(db.receipts.size, 0);
});

test("fails closed when the private proof verifier is unavailable or denies the proof", async () => {
  const { db, proof } = await fixture();
  const unavailable = createInviteLoginCommitAuthority({
    db, issuer: ISSUER, audience: AUDIENCE,
    maxProofLifetimeMs: 60_000, maxClockSkewMs: 1_000,
    apiOrigin: API_ORIGIN, sessionLifetimeMs: 30_000,
    now: () => NOW, cryptoProvider: webcrypto,
  });
  assert.equal((await unavailable.commitVerifiedInviteLoginV1(proof)).outcome, "unavailable");
  const denied = createInviteLoginCommitAuthority({
    db, verifyPrivateProof: async () => null, issuer: ISSUER, audience: AUDIENCE,
    maxProofLifetimeMs: 60_000, maxClockSkewMs: 1_000,
    apiOrigin: API_ORIGIN, sessionLifetimeMs: 30_000,
    now: () => NOW, cryptoProvider: webcrypto,
  });
  assert.equal((await denied.commitVerifiedInviteLoginV1(proof)).outcome, "rejected");
  assert.equal(db.sessions.size, 0);
  assert.equal(db.receipts.size, 0);
});

test("atomically rejects an actor-epoch race without an orphan session or receipt", async () => {
  let raced = false;
  const { db, proof, commit } = await fixture({
    beforeCommit: current => {
      if (!raced) {
        raced = true;
        current.actor.actor_epoch += 1;
      }
    },
  });
  assert.equal((await commit(proof)).outcome, "unavailable");
  assert.equal(db.sessions.size, 0);
  assert.equal(db.receipts.size, 0);
});

test("ambiguous transport after a real commit returns only a verified replay receipt", async () => {
  const { db, proof, commit } = await fixture({ throwAfterCommitOnce: true });
  const result = await commit(proof);
  assert.deepEqual(result, {
    outcome: "replayed",
    proofId: PROOF_ID,
    actorId: ACTOR_ID,
    ceremonyId: CEREMONY_ID,
    ceremonyDigest: DIGEST,
    devicePublicKeySha256: proof.devicePublicKeySha256,
  });
  assert.equal(Object.hasOwn(result, "sessionId"), false);
  assert.equal(db.sessions.size, 1);
  assert.equal(db.receipts.size, 1);
});

test("rejects the same session id for a different proof without storing a second receipt", async () => {
  const { db, proof, commit } = await fixture();
  assert.equal((await commit(proof)).outcome, "committed");
  const second = Object.freeze({
    ...proof,
    proofId: "proof_000000000000002",
    ceremonyId: "ceremony_000000000000002",
    ceremonyDigest: "d".repeat(64),
  });
  const secondAuthority = createInviteLoginCommitAuthority({
    db,
    verifyPrivateProof: async proofId => proofId === second.proofId ? second : null,
    issuer: ISSUER,
    audience: AUDIENCE,
    maxProofLifetimeMs: 60_000,
    maxClockSkewMs: 1_000,
    apiOrigin: API_ORIGIN,
    sessionLifetimeMs: 30_000,
    now: () => NOW,
    allocateSessionId: async () => SESSION_ID,
    cryptoProvider: webcrypto,
  });
  assert.equal((await secondAuthority.commitVerifiedInviteLoginV1(second)).outcome, "unavailable");
  assert.equal(db.sessions.size, 1);
  assert.equal(db.receipts.size, 1);
});
