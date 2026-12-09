import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import cbor from "cbor";
import { createInviteAuthBinding } from "./invite-auth-binding.mjs";
import { createInvitedLoginProofVerifier } from "./invited-login-proof-verifier.mjs";

const NOW = 1_800_000_000_000;
const ISSUER = "trusted-login-v1";
const AUDIENCE = "gameplay-server";
const ORIGIN = "https://game.example";
const RP_ID = "game.example";
const CEREMONY_ID = "ceremony_000000000001";
const CREDENTIAL_ID = "credential_0000000001";
const CHALLENGE = Buffer.alloc(32, 0x61).toString("base64url");
const CEREMONY_DIGEST = "a".repeat(64);
const sql = readFileSync(new URL("./invited-login-proof-verifier.test-schema.sql", import.meta.url), "utf8");

function createCredential() {
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = pair.publicKey.export({ format: "jwk" });
  const publicKey = cbor.encode(new Map([
    [1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, "base64url")], [-3, Buffer.from(jwk.y, "base64url")],
  ]));
  const spki = pair.publicKey.export({ type: "spki", format: "der" });
  const credentialPublicKeySha256 = createHash("sha256").update(spki).digest("hex");
  return { privateKey: pair.privateKey, publicKey, credentialPublicKeySha256 };
}

function createDeviceBinding() {
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = pair.publicKey.export({ format: "jwk" });
  const spki = pair.publicKey.export({ type: "spki", format: "der" });
  return {
    devicePublicKeySha256: createHash("sha256").update(spki).digest("hex"),
    devicePublicKeyJwkJson: JSON.stringify(jwk),
  };
}

function makeAssertion({
  privateKey, challenge = CHALLENGE, origin = ORIGIN, counter = 1, credentialId = CREDENTIAL_ID,
} = {}) {
  const clientDataJSON = Buffer.from(JSON.stringify({
    type: "webauthn.get", challenge, origin, crossOrigin: false,
  }));
  const authData = Buffer.concat([
    createHash("sha256").update(RP_ID).digest(),
    Buffer.from([0x05]), // User present and user verified.
    Buffer.from([counter >>> 24, counter >>> 16, counter >>> 8, counter]),
  ]);
  const clientDataHash = createHash("sha256").update(clientDataJSON).digest();
  const signature = sign("sha256", Buffer.concat([authData, clientDataHash]), privateKey);
  return Buffer.from(JSON.stringify({
    id: credentialId,
    rawId: credentialId,
    response: {
      authenticatorData: authData.toString("base64url"),
      clientDataJSON: clientDataJSON.toString("base64url"),
      signature: signature.toString("base64url"),
      userHandle: null,
    },
    type: "public-key",
    clientExtensionResults: {},
    authenticatorAttachment: "platform",
    transports: ["internal"],
  }));
}

class SqliteLoginStore {
  constructor({ credential, deviceBinding, credentialId = CREDENTIAL_ID, failAfterConsume = false } = {}) {
    this.db = new DatabaseSync(":memory:");
    this.credentialId = credentialId;
    this.deviceBinding = deviceBinding;
    this.readCount = 0;
    this.db.exec(sql);
    this.db.prepare(`INSERT INTO invited_login_test_ceremonies
      (ceremony_id, challenge, ceremony_digest, expires_at_ms, consumed_at_ms)
      VALUES (?, ?, ?, ?, NULL)`).run(CEREMONY_ID, CHALLENGE, CEREMONY_DIGEST, NOW + 60_000);
    this.db.prepare(`INSERT INTO invited_login_test_credentials
      (credential_id, actor_id, public_key, counter, active) VALUES (?, ?, ?, ?, 1)`)
      .run(credentialId, "actor_0000000000000001", credential.publicKey, 0);
    this.failAfterConsume = failAfterConsume;
    this.failed = false;
  }

  async readLoginState({ ceremonyId, credentialId, assertionSha256 }) {
    this.readCount++;
    const ceremonyRow = this.db.prepare(`SELECT * FROM invited_login_test_ceremonies WHERE ceremony_id = ?`)
      .get(ceremonyId);
    const credentialRow = this.db.prepare(`SELECT * FROM invited_login_test_credentials WHERE credential_id = ?`)
      .get(credentialId);
    if (!ceremonyRow) return null;
    const proofRow = this.db.prepare(`SELECT * FROM invited_login_test_proofs
      WHERE ceremony_id = ? AND assertion_sha256 = ?`).get(ceremonyId, assertionSha256);
    return {
      ceremony: {
        ceremonyId: ceremonyRow.ceremony_id,
        challenge: ceremonyRow.challenge,
        ceremonyDigest: ceremonyRow.ceremony_digest,
        expiresAtMs: ceremonyRow.expires_at_ms,
        consumedAtMs: ceremonyRow.consumed_at_ms,
      },
      credential: credentialRow && {
        credentialId: credentialRow.credential_id,
        actorId: credentialRow.actor_id,
        devicePublicKeySha256: this.deviceBinding.devicePublicKeySha256,
        devicePublicKeyJwkJson: this.deviceBinding.devicePublicKeyJwkJson,
        publicKey: new Uint8Array(credentialRow.public_key),
        counter: credentialRow.counter,
        transports: ["internal"],
        active: credentialRow.active === 1,
      },
      existingProof: proofRow ? this.#proof(proofRow) : null,
    };
  }

  async commitVerifiedLoginV1({ proof, assertionSha256, expectedCeremony, expectedCredential, nowMs }) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const prior = this.db.prepare(`SELECT * FROM invited_login_test_proofs WHERE ceremony_id = ?`)
        .get(expectedCeremony.ceremonyId);
      if (prior) {
        const sameAssertion = prior.assertion_sha256 === assertionSha256
          && prior.actor_id === expectedCredential.actorId
          && prior.device_public_key_sha256 === expectedCredential.devicePublicKeySha256
          && expectedCredential.devicePublicKeySha256 === this.deviceBinding.devicePublicKeySha256
          && expectedCredential.devicePublicKeyJwkJson === this.deviceBinding.devicePublicKeyJwkJson
          && prior.issued_at_ms <= nowMs && prior.expires_at_ms > nowMs;
        if (!sameAssertion) {
          this.db.exec("ROLLBACK");
          return { outcome: "rejected", proof: null };
        }
        const replay = this.#proof(prior);
        this.db.exec("COMMIT");
        return { outcome: "replayed", proof: replay };
      }

      const ceremony = this.db.prepare(`SELECT * FROM invited_login_test_ceremonies WHERE ceremony_id = ?`)
        .get(expectedCeremony.ceremonyId);
      const credential = this.db.prepare(`SELECT * FROM invited_login_test_credentials WHERE credential_id = ?`)
        .get(expectedCredential.credentialId);
      const currentMatches = ceremony
        && ceremony.challenge === expectedCeremony.challenge
        && ceremony.ceremony_digest === expectedCeremony.ceremonyDigest
        && ceremony.expires_at_ms === expectedCeremony.expiresAtMs
        && ceremony.expires_at_ms > nowMs
        && ceremony.consumed_at_ms === null
        && credential
        && credential.active === 1
        && credential.actor_id === expectedCredential.actorId
        && Buffer.compare(Buffer.from(credential.public_key), Buffer.from(expectedCredential.publicKey)) === 0
        && credential.counter === expectedCredential.counter
        && expectedCredential.devicePublicKeySha256 === this.deviceBinding.devicePublicKeySha256
        && expectedCredential.devicePublicKeyJwkJson === this.deviceBinding.devicePublicKeyJwkJson;
      if (!currentMatches) {
        this.db.exec("ROLLBACK");
        return { outcome: "rejected", proof: null };
      }

      const counterWrite = this.db.prepare(`UPDATE invited_login_test_credentials SET counter = ?
        WHERE credential_id = ? AND active = 1 AND counter = ?`)
        .run(expectedCredential.newCounter, expectedCredential.credentialId, expectedCredential.counter);
      const ceremonyWrite = this.db.prepare(`UPDATE invited_login_test_ceremonies SET consumed_at_ms = ?
        WHERE ceremony_id = ? AND consumed_at_ms IS NULL AND expires_at_ms > ?`)
        .run(nowMs, expectedCeremony.ceremonyId, nowMs);
      if (counterWrite.changes !== 1 || ceremonyWrite.changes !== 1) throw new Error("test state changed");
      this.db.prepare(`INSERT INTO invited_login_test_proofs
        (proof_id, ceremony_id, assertion_sha256, actor_id, device_public_key_sha256,
          issuer, audience, issued_at_ms, expires_at_ms, ceremony_digest)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(proof.proofId, proof.ceremonyId, assertionSha256, proof.actorId,
          proof.devicePublicKeySha256, proof.issuer, proof.audience, proof.issuedAtMs,
          proof.expiresAtMs, proof.ceremonyDigest);
      if (this.failAfterConsume && !this.failed) {
        this.failed = true;
        throw new Error("synthetic transaction failure after proof insert");
      }
      this.db.exec("COMMIT");
      return { outcome: "issued", proof };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  #proof(row) {
    return {
      version: "LOGIN-PROOF-V1",
      issuer: row.issuer,
      audience: row.audience,
      proofId: row.proof_id,
      actorId: row.actor_id,
      devicePublicKeySha256: row.device_public_key_sha256,
      issuedAtMs: row.issued_at_ms,
      expiresAtMs: row.expires_at_ms,
      ceremonyId: row.ceremony_id,
      ceremonyDigest: row.ceremony_digest,
    };
  }

  ceremony() {
    return this.db.prepare(`SELECT * FROM invited_login_test_ceremonies WHERE ceremony_id = ?`).get(CEREMONY_ID);
  }

  credential() {
    return this.db.prepare(`SELECT * FROM invited_login_test_credentials WHERE credential_id = ?`).get(this.credentialId);
  }

  proofs() {
    return this.db.prepare(`SELECT * FROM invited_login_test_proofs ORDER BY proof_id`).all();
  }
}

function fixture({
  credential = createCredential(), deviceBinding = createDeviceBinding(), credentialId = CREDENTIAL_ID,
  storeOptions = {}, clock = () => NOW,
} = {}) {
  const store = new SqliteLoginStore({ credential, deviceBinding, credentialId, ...storeOptions });
  const verifier = createInvitedLoginProofVerifier({
    store,
    issuer: ISSUER,
    audience: AUDIENCE,
    expectedOrigin: ORIGIN,
    expectedRPID: RP_ID,
    proofLifetimeMs: 1_000,
    maxProofLifetimeMs: 1_500,
    maxAssertionBytes: 8_192,
    now: clock,
  });
  return { store, verifier, credential, deviceBinding };
}

function input(assertionBytes) {
  return { version: "LOGIN-PROOF-V1", ceremonyId: CEREMONY_ID, assertionBytes };
}

test("verifies an actual synthetic WebAuthn assertion and issues the exact LOGIN-PROOF-V1 record once", async () => {
  const { store, verifier, credential, deviceBinding } = fixture();
  const assertion = makeAssertion(credential);
  const proof = await verifier.finishInvitedLoginV1(input(assertion));

  assert.deepEqual(Object.keys(proof).sort(), [
    "actorId", "audience", "ceremonyDigest", "ceremonyId", "devicePublicKeySha256",
    "expiresAtMs", "issuedAtMs", "issuer", "proofId", "version",
  ].sort());
  assert.equal(proof.version, "LOGIN-PROOF-V1");
  assert.equal(proof.issuer, ISSUER);
  assert.equal(proof.audience, AUDIENCE);
  assert.equal(proof.actorId, "actor_0000000000000001");
  assert.equal(proof.devicePublicKeySha256, deviceBinding.devicePublicKeySha256);
  assert.notEqual(proof.devicePublicKeySha256, credential.credentialPublicKeySha256);
  assert.equal(proof.ceremonyId, CEREMONY_ID);
  assert.equal(proof.ceremonyDigest, CEREMONY_DIGEST);
  assert.equal(proof.issuedAtMs, NOW);
  assert.equal(proof.expiresAtMs, NOW + 1_000);
  assert.equal(store.proofs().length, 1);
  assert.equal(store.ceremony().consumed_at_ms, NOW);
  assert.equal(store.credential().counter, 1);
  assert.deepEqual(Reflect.ownKeys(input(assertion)), ["version", "ceremonyId", "assertionBytes"]);
});

test("returns the same persisted proof for a same-ceremony, same-assertion retry", async () => {
  const { store, verifier, credential } = fixture();
  const assertion = makeAssertion(credential);
  const first = await verifier.finishInvitedLoginV1(input(assertion));
  const replay = await verifier.finishInvitedLoginV1(input(assertion));
  assert.equal(replay.proofId, first.proofId);
  assert.deepEqual(replay, first);
  assert.equal(store.proofs().length, 1);
});

test("serializes simultaneous duplicate assertions into one stable proof", async () => {
  const { store, verifier, credential } = fixture();
  const assertion = makeAssertion(credential);
  const [first, second] = await Promise.all([
    verifier.finishInvitedLoginV1(input(assertion)),
    verifier.finishInvitedLoginV1(input(assertion)),
  ]);
  assert.equal(first.proofId, second.proofId);
  assert.equal(store.proofs().length, 1);
  assert.equal(store.credential().counter, 1);
});

test("fails closed for missing, expired, disabled, wrong-challenge, wrong-origin and wrong-key state", async () => {
  const missing = fixture();
  missing.store.db.prepare(`DELETE FROM invited_login_test_ceremonies WHERE ceremony_id = ?`).run(CEREMONY_ID);
  const response = makeAssertion(missing.credential);
  assert.deepEqual(await missing.verifier.finishInvitedLoginV1(input(response)), { outcome: "rejected" });

  const expired = fixture({ clock: () => NOW + 60_000 });
  assert.deepEqual(await expired.verifier.finishInvitedLoginV1(input(makeAssertion(expired.credential))), { outcome: "rejected" });

  const disabled = fixture();
  disabled.store.db.prepare(`UPDATE invited_login_test_credentials SET active = 0 WHERE credential_id = ?`).run(CREDENTIAL_ID);
  assert.deepEqual(await disabled.verifier.finishInvitedLoginV1(input(makeAssertion(disabled.credential))), { outcome: "rejected" });

  const wrongChallenge = fixture();
  assert.deepEqual(await wrongChallenge.verifier.finishInvitedLoginV1(input(makeAssertion({
    ...wrongChallenge.credential, challenge: "different_server_challenge_value",
  }))), { outcome: "rejected" });

  const wrongOrigin = fixture();
  assert.deepEqual(await wrongOrigin.verifier.finishInvitedLoginV1(input(makeAssertion({
    ...wrongOrigin.credential, origin: "https://attacker.example",
  }))), { outcome: "rejected" });

  const original = createCredential();
  const wrongKey = fixture({ credential: original });
  const attackerKey = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  assert.deepEqual(await wrongKey.verifier.finishInvitedLoginV1(input(makeAssertion({
    privateKey: attackerKey.privateKey,
  }))), { outcome: "rejected" });
});

test("rolls back challenge consumption, proof insertion and counter change when commit fails", async () => {
  const { store, verifier, credential } = fixture({ storeOptions: { failAfterConsume: true } });
  const assertion = makeAssertion(credential);
  assert.deepEqual(await verifier.finishInvitedLoginV1(input(assertion)), { outcome: "unavailable" });
  assert.equal(store.ceremony().consumed_at_ms, null);
  assert.equal(store.credential().counter, 0);
  assert.equal(store.proofs().length, 0);
  const retry = await verifier.finishInvitedLoginV1(input(assertion));
  assert.equal(retry.outcome, undefined);
  assert.equal(retry.version, "LOGIN-PROOF-V1");
  assert.equal(store.proofs().length, 1);
});

test("rejects a different assertion after a ceremony has produced its one proof", async () => {
  const { store, verifier, credential } = fixture();
  const first = await verifier.finishInvitedLoginV1(input(makeAssertion(credential)));
  const other = await verifier.finishInvitedLoginV1(input(makeAssertion({ ...credential, counter: 2 })));
  assert.deepEqual(other, { outcome: "rejected" });
  assert.equal(store.proofs().length, 1);
  assert.equal(store.proofs()[0].proof_id, first.proofId);
});

test("rejects an assertion whose authenticator counter is stale", async () => {
  const { store, verifier, credential } = fixture();
  store.db.prepare(`UPDATE invited_login_test_credentials SET counter = 5 WHERE credential_id = ?`)
    .run(CREDENTIAL_ID);
  assert.deepEqual(await verifier.finishInvitedLoginV1(input(makeAssertion({
    ...credential, counter: 5,
  }))), { outcome: "rejected" });
  assert.equal(store.proofs().length, 0);
  assert.equal(store.ceremony().consumed_at_ms, null);
});

test("accepts credential IDs through #463's 2048-character bound and rejects longer IDs", async () => {
  const credentialId = "c".repeat(2_048);
  const { store, verifier, credential } = fixture({ credentialId });
  const proof = await verifier.finishInvitedLoginV1(input(makeAssertion({ ...credential, credentialId })));
  assert.equal(proof.version, "LOGIN-PROOF-V1");
  assert.equal(store.readCount, 1);

  const tooLong = "c".repeat(2_049);
  assert.deepEqual(await verifier.finishInvitedLoginV1(input(makeAssertion({
    ...credential, credentialId: tooLong,
  }))), { outcome: "rejected" });
  assert.equal(store.readCount, 1);
});

test("rejects malformed requests and refuses missing trusted configuration", async () => {
  const { verifier } = fixture();
  assert.deepEqual(await verifier.finishInvitedLoginV1({ ...input(makeAssertion(createCredential())), extra: true }), { outcome: "rejected" });
  assert.deepEqual(await verifier.finishInvitedLoginV1(input(new Uint8Array())), { outcome: "rejected" });
  assert.throws(() => createInvitedLoginProofVerifier({}), /trusted atomic invited-login store/);
  assert.throws(() => createInvitedLoginProofVerifier({
    store: { readLoginState() {}, commitVerifiedLoginV1() {} }, issuer: ISSUER,
    audience: AUDIENCE, expectedOrigin: "http://game.example", expectedRPID: RP_ID,
    proofLifetimeMs: 1000, maxProofLifetimeMs: 1500, maxAssertionBytes: 8192, now: () => NOW,
  }), /Trusted WebAuthn origin and RP ID/);
});

test("composes with the existing LOGIN-PROOF-V1 receiver and exposes no session id on replay", async () => {
  const { store, verifier, credential, deviceBinding } = fixture();
  const assertionBytes = makeAssertion(credential);
  const pendingCeremony = {
    ceremonyId: CEREMONY_ID,
    ceremonyDigest: CEREMONY_DIGEST,
    devicePublicKeySha256: deviceBinding.devicePublicKeySha256,
    assertionBytes,
  };
  const committedProofIds = new Set();
  let commitCalls = 0;
  const finish = createInviteAuthBinding({
    authBinding: verifier,
    gameplayAuthority: {
      async commitVerifiedInviteLoginV1(proof) {
        commitCalls++;
        const receipt = {
          proofId: proof.proofId,
          actorId: proof.actorId,
          ceremonyId: proof.ceremonyId,
          ceremonyDigest: proof.ceremonyDigest,
          devicePublicKeySha256: proof.devicePublicKeySha256,
        };
        if (committedProofIds.has(proof.proofId)) return { outcome: "replayed", ...receipt };
        committedProofIds.add(proof.proofId);
        return { outcome: "committed", ...receipt, sessionId: "opaque_session_id_0001" };
      },
    },
    issuer: ISSUER,
    audience: AUDIENCE,
    maxAssertionBytes: 8_192,
    maxProofLifetimeMs: 1_500,
    maxClockSkewMs: 200,
    now: () => NOW,
  });

  const first = await finish(pendingCeremony);
  const replay = await finish(pendingCeremony);
  assert.deepEqual(first, { outcome: "committed", sessionId: "opaque_session_id_0001" });
  assert.deepEqual(replay, { outcome: "already_committed" });
  assert.equal(Object.hasOwn(replay, "sessionId"), false);
  assert.equal(commitCalls, 2);
  assert.equal(store.proofs().length, 1);
});
