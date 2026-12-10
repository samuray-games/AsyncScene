import assert from "node:assert/strict";
import test from "node:test";
import { createInvitedLoginBeginAuthority } from "./invited-login-begin-authority.mjs";

const issuer = "trusted-provider";
const proofEnvelope = Object.freeze({ signed: "synthetic" });
const eligible = Object.freeze({
  outcome: "eligible", inviteDigestSha256: "a".repeat(64), issuer,
  actorId: "actor_000000000000001", deviceId: "device_00000000000001",
  credentialId: "credential_000000000001", devicePublicKeySha256: "b".repeat(64),
  sessionEpoch: 2, actorEpoch: 3, deviceKeyEpoch: 4,
});
function make({ resolve = async () => eligible, persist = true, receiptCredentialId } = {}) {
  const writes = [];
  const invitationResolver = Object.freeze({ resolveEligibleInvitedLogin: resolve });
  const ceremonyWriter = Object.freeze({ async createLoginCeremony(input) {
    writes.push(input);
    return persist ? { outcome: "persisted", ceremonyId: input.ceremony.ceremonyId,
      ceremonyDigest: input.ceremony.ceremonyDigest,
      credentialId: receiptCredentialId ?? input.ceremony.credentialId } : { outcome: "unavailable" };
  } });
  return { writes, begin: createInvitedLoginBeginAuthority({
    invitationResolver, ceremonyWriter, expectedIssuer: issuer, now: () => 1_800_000_000_000,
  }) };
}

test("eligible invitation gets one write acknowledgement before bounded ceremony response", async () => {
  const f = make();
  const result = await f.begin.beginInvitedLoginV1({ proofEnvelope });
  assert.equal(result.outcome, "begun");
  assert.equal(f.writes.length, 1);
  assert.equal(f.writes[0].eligibleContext.credentialId, eligible.credentialId);
  assert.equal(f.writes[0].ceremony.credentialId, eligible.credentialId);
  assert.equal("credentialId" in result.ceremony, false);
  assert.deepEqual([f.writes[0].ceremony.actorId, f.writes[0].ceremony.deviceId,
    f.writes[0].ceremony.sessionEpoch, f.writes[0].ceremony.actorEpoch,
    f.writes[0].ceremony.deviceKeyEpoch], [eligible.actorId, eligible.deviceId, 2, 3, 4]);
  assert.equal(f.writes[0].ceremony.consumedAtMs, null);
  assert.deepEqual(Object.keys(result.ceremony).sort(),
    ["ceremonyDigest", "ceremonyId", "challenge", "expiresAtMs"]);
  assert.equal("sessionId" in result, false);
});

test("writer receipt must confirm the same persisted canonical credential", async () => {
  const f = make({ receiptCredentialId: "credential_000000000002" });
  assert.deepEqual(await f.begin.beginInvitedLoginV1({ proofEnvelope }), { outcome: "unavailable" });
  assert.equal(f.writes.length, 1);
  assert.equal(f.writes[0].ceremony.credentialId, eligible.credentialId);
});

test("unconfirmed invitation performs no write and returns no ceremony", async () => {
  const f = make({ resolve: async () => Object.freeze({ outcome: "rejected" }) });
  assert.deepEqual(await f.begin.beginInvitedLoginV1({ proofEnvelope }), { outcome: "rejected" });
  assert.equal(f.writes.length, 0);
});

test("failed writer and mismatched readback return no ceremony", async () => {
  const f = make({ persist: false });
  assert.deepEqual(await f.begin.beginInvitedLoginV1({ proofEnvelope }), { outcome: "unavailable" });
  const resolver = Object.freeze({ async resolveEligibleInvitedLogin() { return eligible; } });
  const writer = Object.freeze({ async createLoginCeremony(input) {
    return { outcome: "persisted", ceremonyId: input.ceremony.ceremonyId, ceremonyDigest: "c".repeat(64) };
  } });
  const begin = createInvitedLoginBeginAuthority({ invitationResolver: resolver, ceremonyWriter: writer,
    expectedIssuer: issuer, now: () => 1_800_000_000_000 });
  assert.deepEqual(await begin.beginInvitedLoginV1({ proofEnvelope }), { outcome: "unavailable" });
});

test("caller claims and malformed canonical state fail closed", async () => {
  const f = make();
  assert.deepEqual(await f.begin.beginInvitedLoginV1({ proofEnvelope, actorId: "caller" }), { outcome: "rejected" });
  const bad = make({ resolve: async () => Object.freeze({ ...eligible, actorId: "caller" }) });
  assert.deepEqual(await bad.begin.beginInvitedLoginV1({ proofEnvelope }), { outcome: "unavailable" });
  assert.equal(bad.writes.length, 0);
});

test("trusted ports must be frozen single-method capabilities", () => {
  assert.throws(() => createInvitedLoginBeginAuthority(), /Trusted invitation resolver/);
  assert.throws(() => createInvitedLoginBeginAuthority({
    invitationResolver: Object.freeze({ resolveEligibleInvitedLogin() {}, other() {} }),
    ceremonyWriter: Object.freeze({ createLoginCeremony() {} }), expectedIssuer: issuer, now: () => 1,
  }), /Trusted invitation resolver/);
});
