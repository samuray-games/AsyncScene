import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync, sign } from "node:crypto";
import { createInvitedRegistrationLinkAuthority } from "./invited-registration-link-authority.mjs";

const NOW = 1_900_000_000_000;
const ISSUER = "invited-registration-v1";
const CONTEXT = "owner-link-passkey-v1";
const ORIGIN = "https://play.example.test";
const RP_ID = "example.test";
const base64url = value => Buffer.from(value).toString("base64url");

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
  authorizeOwnerIssuance = async () => true } = {}) {
  let nextId = 0;
  return createInvitedRegistrationLinkAuthority({
    db, expectedIssuer: ISSUER, expectedContext: CONTEXT, expectedOrigin: ORIGIN,
    expectedRpId: RP_ID, rpName: "Test Game", maxInviteLifetimeMs: 86_400_000,
    registrationLifetimeMs: 300_000, webauthnTimeoutMs: 120_000,
    verifyWebAuthnRegistration, authorizeOwnerIssuance,
    matchGameKey: async () => ({ matched: false }),
    allocateId: async kind => `${kind.replaceAll("-", "_")}_${String(++nextId).padStart(16, "0")}`,
    now,
  });
}

test("owner link redeems one issued record and verifies bound device and passkey ceremony", async () => {
  const db = new InviteCeremonyD1();
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  let webauthnContext;
  const authority = configuredAuthority({ db, verifyWebAuthnRegistration: async (_credential, context) => {
    webauthnContext = context;
    return { verified: true, issuer: ISSUER, actorId: context.expectedActorId,
      origin: context.expectedOrigin, rpId: context.expectedRpId, userVerified: true,
      credentialId: "credential_000000000001", publicKeyCose: Uint8Array.of(1, 2, 3),
      counter: 0, challengeBytes: new Uint8Array(context.expectedChallengeBytes) };
  } });

  const issued = await authority.issueOwnerInvite({ expiresInMs: 60_000 });
  assert.equal(issued.outcome, "issued");
  assert.match(issued.href, /^https:\/\/play\.example\.test\/#invite=[A-Za-z0-9_-]{43}$/u);
  const token = issued.href.slice(issued.href.indexOf("#invite=") + "#invite=".length);
  const begun = await authority.beginRegistration({
    version: "INVITED-REGISTRATION-BEGIN-V1", inviteToken: token, devicePublicJwk: jwk,
  });
  assert.equal(begun.outcome, "pending");
  assert.equal(db.invites.size, 1);
  const storedInvite = [...db.invites.values()][0];
  assert.equal(Object.hasOwn(storedInvite, "token"), false);
  assert.equal(storedInvite.invite_digest_sha256.length, 64);

  const ceremony = db.ceremonies.get(begun.ceremonyId);
  const signature = sign("sha256", ceremony.device_key_challenge,
    { key: privateKey, dsaEncoding: "ieee-p1363" });
  const proofEnvelope = { version: "INVITED-REGISTRATION-PROOF-V1", inviteToken: token,
    ceremonyId: begun.ceremonyId, devicePublicJwk: jwk,
    deviceProofSignatureBase64url: base64url(signature) };
  const verified = await authority.verificationPorts.verifyRegistrationProof(proofEnvelope, {
    expectedIssuer: ISSUER, expectedContext: CONTEXT, nowMs: NOW,
  });
  assert.equal(verified?.verified, true);
  assert.equal(verified?.context, CONTEXT);
  assert.equal(verified?.inviteDigestSha256, storedInvite.invite_digest_sha256);

  const enrollment = await authority.verificationPorts.verifyCredentialEnrollment({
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
  assert.equal(enrollment?.contractVersion, "INVITED-CREDENTIAL-ENROLLMENT-CANDIDATE-V1");
  assert.equal(enrollment?.consistency, "single-transaction");
  assert.equal(enrollment?.credential.credentialId, "credential_000000000001");
  assert.equal(webauthnContext.expectedOrigin, ORIGIN);
  assert.equal(webauthnContext.expectedRpId, RP_ID);
  assert.equal(webauthnContext.requireUserVerification, true);
  assert.deepEqual(Buffer.from(webauthnContext.expectedChallengeBytes), ceremony.webauthn_challenge);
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
