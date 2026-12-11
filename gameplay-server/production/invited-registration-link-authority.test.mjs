import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { generateKeyPairSync, sign } from "node:crypto";
import { createInvitedRegistrationLinkAuthority, invitedViewerHref } from "./invited-registration-link-authority.mjs";
import { createInvitedEntryHttpAdapter } from "./invited-entry-http-adapter.mjs";
import { createVerifiedRegistrationGameKeyMatcher } from "./invited-game-device-key-binding.mjs";

const NOW = 1_900_000_000_000;
const ISSUER = "invited-registration-v1";
const CONTEXT = "owner-link-passkey-v1";
const ORIGIN = "https://play.example.test";
const RP_ID = "example.test";
const base64url = value => Buffer.from(value).toString("base64url");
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
      return { sql, values: [], bind(...values) { return { sql, values,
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
          if (/^\s*SELECT\b/iu.test(statement.sql)) {
            return { success: true, results: raw.prepare(statement.sql).all(...statement.values), meta: { changes: 0 } };
          }
          const result = raw.prepare(statement.sql).run(...statement.values);
          return { success: true, results: [], meta: { changes: Number(result.changes) } };
        });
        raw.exec("COMMIT");
        return results;
      } catch (error) { try { raw.exec("ROLLBACK"); } catch {} throw error; }
    },
  };
  return { raw, db };
}

class InviteCeremonyD1 {
  constructor() { this.invites = new Map(); this.ceremonies = new Map(); }

  prepare(sql) {
    const db = this;
    return {
      bind(...values) {
        return {
          sql,
          values,
          async all() {
            if (sql.includes("FROM gameplay_identity_registration_invites")) {
              const row = db.invites.get(values[0]);
              return { success: true, results: row ? [{ ...row }] : [] };
            }
            if (sql.includes("FROM gameplay_identity_registration_ceremonies")) {
              const row = db.ceremonies.get(values[0]);
              return { success: true, results: row ? [{ ...row }] : [] };
            }
            throw new Error("Unexpected read in test fixture");
          },
        };
      },
    };
  }

  async batch(statements) {
    assert.equal(statements.length, 1);
    const statement = statements[0];
    if (statement.sql.includes("INSERT INTO gameplay_identity_registration_invites")) {
      const [inviteDigestSha256, issued_at_ms, expires_at_ms] = statement.values;
      if (this.invites.has(inviteDigestSha256)) return [{ success: false, meta: { changes: 0 } }];
      this.invites.set(inviteDigestSha256, { invite_digest_sha256: inviteDigestSha256,
        issued_at_ms, expires_at_ms, revoked_at_ms: null, consumed_at_ms: null });
      return [{ success: true, meta: { changes: 1 } }];
    }
    if (statement.sql.includes("INSERT INTO gameplay_identity_registration_ceremonies")) {
      const [ceremony_id, invite_digest_sha256, issuer, actor_id, device_public_key_sha256,
        webauthn_challenge, webauthn_challenge_sha256, device_key_challenge,
        device_key_challenge_sha256, issued_at_ms, expires_at_ms] = statement.values;
      const invite = this.invites.get(invite_digest_sha256);
      if (!invite || invite.revoked_at_ms !== null || invite.consumed_at_ms !== null
          || invite.issued_at_ms > issued_at_ms || invite.expires_at_ms <= issued_at_ms
          || [...this.ceremonies.values()].some(row => row.invite_digest_sha256 === invite_digest_sha256)) {
        return [{ success: false, meta: { changes: 0 } }];
      }
      this.ceremonies.set(ceremony_id, { ceremony_id, invite_digest_sha256, issuer, actor_id,
        device_public_key_sha256, webauthn_challenge: Buffer.from(webauthn_challenge),
        webauthn_challenge_sha256, device_key_challenge: Buffer.from(device_key_challenge),
        device_key_challenge_sha256, issued_at_ms, expires_at_ms, consumed_at_ms: null });
      return [{ success: true, meta: { changes: 1 } }];
    }
    throw new Error("Unexpected write in test fixture");
  }
}

function configuredAuthority({ db, now = () => NOW, verifyWebAuthnRegistration = async () => null,
  authorizeOwnerIssuance = async () => true, matchGameKey = async () => ({ matched: false }),
  allocateId } = {}) {
  let nextId = 0;
  return createInvitedRegistrationLinkAuthority({
    db, expectedIssuer: ISSUER, expectedContext: CONTEXT, expectedOrigin: ORIGIN,
    expectedRpId: RP_ID, rpName: "Test Game", maxInviteLifetimeMs: 86_400_000,
    registrationLifetimeMs: 300_000, webauthnTimeoutMs: 120_000,
    verifyWebAuthnRegistration, authorizeOwnerIssuance,
    matchGameKey,
    allocateId: allocateId ?? (async kind => `${kind.replaceAll("-", "_")}_${String(++nextId).padStart(16, "0")}`),
    now,
  });
}

test("owner link registers a passkey and hands the persisted first-login ceremony to the existing session finish", async t => {
  const { raw, db } = sqliteD1();
  t.after(() => raw.close());
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  let webauthnContext;
  let loginInput;
  const authority = configuredAuthority({ db, verifyWebAuthnRegistration: async (_credential, context) => {
    webauthnContext = context;
    return { verified: true, issuer: ISSUER, actorId: context.expectedActorId,
      origin: context.expectedOrigin, rpId: context.expectedRpId, userVerified: true,
      credentialId: "credential_000000000001", publicKeyCose: Uint8Array.of(1, 2, 3),
      counter: 0, challengeBytes: new Uint8Array(context.expectedChallengeBytes) };
  }, matchGameKey: createVerifiedRegistrationGameKeyMatcher({ serverGameKey: "trusted-game-key", context: CONTEXT }) });
  const adapter = createInvitedEntryHttpAdapter({
    registrationAuthority: authority.registrationAuthority, beginRegistration: authority.beginRegistration,
    loginComposition: Object.freeze({ async finishInvitedLoginV1(input) {
      loginInput = input;
      return { outcome: "committed", sessionId: "session_000000000001" };
    } }),
    gameKey: "trusted-game-key", expectedDestinationOrigin: ORIGIN, allowedPageOrigins: [ORIGIN],
  });

  const issued = await authority.issueOwnerInvite({ expiresInMs: 60_000 });
  assert.equal(issued.outcome, "issued");
  assert.match(issued.href, /^https:\/\/play\.example\.test\/#invite=[A-Za-z0-9_-]{43}$/u);
  const token = issued.href.slice(issued.href.indexOf("#invite=") + "#invite=".length);
  const startResponse = await adapter(new Request(`${ORIGIN}/v1/invited/registration/start`, {
    method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ version: "INVITED-REGISTRATION-BEGIN-V1", inviteToken: token, devicePublicJwk: jwk }),
  }));
  assert.equal(startResponse.status, 200);
  const begun = await startResponse.json();
  assert.equal(begun.outcome, "pending");
  const storedInvite = raw.prepare("SELECT * FROM gameplay_identity_registration_invites").get();
  assert.equal(Object.hasOwn(storedInvite, "token"), false);
  assert.equal(storedInvite.invite_digest_sha256.length, 64);

  const ceremony = raw.prepare("SELECT * FROM gameplay_identity_registration_ceremonies WHERE ceremony_id=?")
    .get(begun.ceremonyId);
  const signature = sign("sha256", ceremony.device_key_challenge,
    { key: privateKey, dsaEncoding: "ieee-p1363" });
  const registrationResponse = await adapter(new Request(`${ORIGIN}/v1/invited/registration`, {
    method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ version: "INVITED-PASSKEY-ENROLLMENT-V1", inviteToken: token,
      ceremonyId: begun.ceremonyId, devicePublicJwk: jwk,
      deviceProofSignatureBase64url: base64url(signature), credentialEnvelope: { id: "synthetic-response" } }),
  }));
  assert.equal(registrationResponse.status, 200);
  const registered = await registrationResponse.json();
  assert.equal(registered.outcome, "registered");
  assert.ok(registered.loginCeremony.ceremonyId);
  assert.equal(registered.loginCeremony.ceremonyDigest.length, 64);
  assert.equal(raw.prepare("SELECT consumed_at_ms FROM gameplay_identity_registration_invites").get().consumed_at_ms, NOW);
  assert.equal(raw.prepare("SELECT COUNT(*) AS count FROM gameplay_identity_login_credentials").get().count, 1);
  assert.equal(webauthnContext.expectedOrigin, ORIGIN);
  assert.equal(webauthnContext.expectedRpId, RP_ID);
  assert.equal(webauthnContext.requireUserVerification, true);
  assert.deepEqual(Buffer.from(webauthnContext.expectedChallengeBytes), Buffer.from(ceremony.webauthn_challenge));

  const loginResponse = await adapter(new Request(`${ORIGIN}/v1/invited/login`, {
    method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" },
    body: JSON.stringify({ ceremonyId: registered.loginCeremony.ceremonyId,
      ceremonyDigest: registered.loginCeremony.ceremonyDigest,
      devicePublicKeySha256: begun.devicePublicKeySha256,
      assertionBytesBase64url: base64url(Buffer.from("synthetic assertion")) }),
  }));
  assert.equal(loginResponse.status, 200);
  assert.deepEqual(await loginResponse.json(), { outcome: "committed", sessionId: "session_000000000001" });
  assert.equal(loginInput.ceremonyId, registered.loginCeremony.ceremonyId);
  assert.equal(loginInput.ceremonyDigest, registered.loginCeremony.ceremonyDigest);
  assert.deepEqual(Buffer.from(loginInput.assertionBytes), Buffer.from("synthetic assertion"));
});

test("unknown invite, invalid device proof, and failed WebAuthn verification fail closed", async () => {
  const db = new InviteCeremonyD1();
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  const deniedAuthority = configuredAuthority({ db, authorizeOwnerIssuance: async () => false });
  assert.equal((await deniedAuthority.issueOwnerInvite({ expiresInMs: 60_000 })).outcome, "rejected");
  assert.equal(db.invites.size, 0);
  const authority = configuredAuthority({ db });
  const unknown = await authority.beginRegistration({
    version: "INVITED-REGISTRATION-BEGIN-V1", inviteToken: "A".repeat(43), devicePublicJwk: jwk,
  });
  assert.equal(unknown.outcome, "rejected");
  assert.equal(db.ceremonies.size, 0);

  const issued = await authority.issueOwnerInvite({ expiresInMs: 60_000 });
  const token = issued.href.slice(issued.href.indexOf("#invite=") + "#invite=".length);
  const begun = await authority.beginRegistration({
    version: "INVITED-REGISTRATION-BEGIN-V1", inviteToken: token, devicePublicJwk: jwk,
  });
  const invalidProof = await authority.verificationPorts.verifyRegistrationProof({
    version: "INVITED-REGISTRATION-PROOF-V1", inviteToken: token, ceremonyId: begun.ceremonyId,
    devicePublicJwk: jwk, deviceProofSignatureBase64url: base64url(Buffer.alloc(64)),
  }, { expectedIssuer: ISSUER, expectedContext: CONTEXT, nowMs: NOW });
  assert.equal(invalidProof, null);

  const ceremony = db.ceremonies.get(begun.ceremonyId);
  const signature = sign("sha256", ceremony.device_key_challenge,
    { key: privateKey, dsaEncoding: "ieee-p1363" });
  const proofEnvelope = { version: "INVITED-REGISTRATION-PROOF-V1", inviteToken: token,
    ceremonyId: begun.ceremonyId, devicePublicJwk: jwk,
    deviceProofSignatureBase64url: base64url(signature) };
  const verified = await authority.verificationPorts.verifyRegistrationProof(proofEnvelope, {
    expectedIssuer: ISSUER, expectedContext: CONTEXT, nowMs: NOW,
  });
  const failedWebauthn = await authority.verificationPorts.verifyCredentialEnrollment({
    proofEnvelope, ceremonyId: begun.ceremonyId, credentialEnvelope: { id: "synthetic-response" },
    votingKeyProofEnvelope: { version: "INVITED-DEVICE-PROOF-V1",
      signatureBase64url: proofEnvelope.deviceProofSignatureBase64url },
  }, {
    expectedIssuer: ISSUER,
    invitation: { inviteDigestSha256: verified.inviteDigestSha256, actorId: verified.actorId },
    personId: "person_000000000001", deviceId: "device_000000000001",
    devicePublicKeyJwk: jwk, devicePublicKeySha256: verified.publicKeySha256,
    sessionEpoch: 0, actorEpoch: 0, deviceKeyEpoch: 0, nowMs: NOW,
  });
  assert.equal(failedWebauthn, null);
});


test("issued links open the ordinary game path and keep the invite in the fragment", () => {
  const token = "A".repeat(43);
  const live = new URL(invitedViewerHref("https://samuray-games.github.io", token));
  assert.equal(live.origin, "https://samuray-games.github.io");
  assert.equal(live.pathname, "/AsyncScene/");
  assert.equal(live.search, "");
  assert.equal(live.hash, "#invite=" + token);
  assert.equal(invitedViewerHref(ORIGIN, token), ORIGIN + "/#invite=" + token);
});


test("the runtime matcher denies missing attestation, a different device and a non-server key", async () => {
  const one = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).publicKey;
  const two = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).publicKey;
  const { createHash } = await import("node:crypto");
  const digest = createHash("sha256").update(one.export({ format: "der", type: "spki" })).digest("hex");
  const verify = createVerifiedRegistrationGameKeyMatcher({ serverGameKey: "fixture-server-only", context: CONTEXT });
  const args = { gameKey: "fixture-server-only", expectedContext: CONTEXT,
    verifiedProof: { verified: true, context: CONTEXT, publicKeySha256: digest } };
  assert.equal(await verify(args, null), null);
  assert.equal(await verify(args, two.export({ format: "jwk" })), null);
  assert.equal(await verify({ ...args, gameKey: "different" }, one.export({ format: "jwk" })), null);
  assert.equal(await verify({ ...args, storedPublicKeyJwk: two.export({ format: "jwk" }) }, one.export({ format: "jwk" })), null);
  assert.equal((await verify(args, one.export({ format: "jwk" }))).matched, true);
});
