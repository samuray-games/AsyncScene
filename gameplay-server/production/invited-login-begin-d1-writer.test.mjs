import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { createInvitedLoginBeginD1Writer } from './invited-login-begin-d1-writer.mjs';
import { createInvitedLoginBeginAuthority } from './invited-login-begin-authority.mjs';

const nowMs = 1_800_000_000_000;
const issuer = 'trusted-provider';
const actorId = 'actor_000000000000001';
const deviceId = 'device_00000000000001';
const personId = 'person_0000000000001';
const credentialId = 'credential_000000000001';
const inviteDigestSha256 = 'a'.repeat(64);
const devicePublicKeySha256 = 'b'.repeat(64);
const ids = { issuer, actorId, deviceId, personId, credentialId, inviteDigestSha256, devicePublicKeySha256 };

function makeDb({ invite = {}, credential = {}, actor = {}, device = {}, failRun = false, badReadback = false } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(`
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
  `);
  db.prepare(`INSERT INTO gameplay_identity_registration_invites VALUES (?,?,?,?,?)`).run(
    inviteDigestSha256, nowMs - 1000, nowMs + 600_000, null, null,
  );
  db.prepare(`INSERT INTO gameplay_identity_auth_actor_bindings VALUES (?,?,?)`).run(issuer, actorId, personId);
  db.prepare(`INSERT INTO gameplay_identity_actor_security VALUES (?,?,?,?)`).run(personId, 2, 3, null);
  db.prepare(`INSERT INTO gameplay_identity_devices VALUES (?,?,?,?)`).run(deviceId, personId, 4, null);
  db.prepare(`INSERT INTO gameplay_identity_login_credentials VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
    credentialId, issuer, actorId, personId, deviceId, 1, 2, 3, 4, devicePublicKeySha256,
  );
  const updates = [
    ['gameplay_identity_registration_invites', invite],
    ['gameplay_identity_login_credentials', credential],
    ['gameplay_identity_actor_security', actor],
    ['gameplay_identity_devices', device],
  ];
  for (const [table, values] of updates) for (const [field, value] of Object.entries(values)) {
    if (!/^[a-z_]+$/u.test(field)) throw new Error('fixture field is not a SQL identifier');
    db.prepare(`UPDATE ${table} SET ${field}=?`).run(value);
  }
  const schema = readFile(new URL('./invited-login-begin-ceremony-schema.sql', import.meta.url), 'utf8');
  return schema.then(sql => {
    db.exec(sql);
    const database = {
      prepare(sql) {
        return { bind(...values) {
          return {
            async run() {
              if (failRun) return { success: false, meta: { changes: 0 } };
              try { const result = db.prepare(sql).run(...values); return { success: true, meta: { changes: Number(result.changes) } }; }
              catch { return { success: false, meta: { changes: 0 } }; }
            },
            async first() {
              const row = db.prepare(sql).get(...values);
              if (badReadback && row) row.actor_id = 'different_actor_000000';
              return row;
            },
          };
        } };
      },
    };
    return { db, database };
  });
}

function input(overrides = {}) {
  const context = Object.freeze({ outcome: 'eligible', inviteDigestSha256, issuer, actorId, deviceId,
    credentialId, devicePublicKeySha256, sessionEpoch: 2, actorEpoch: 3, deviceKeyEpoch: 4, ...overrides.context });
  const ceremonyId = 'ceremony_000000000001';
  const challenge = 'challenge_0123456789abcdef';
  const expiresAtMs = nowMs + 120_000;
  const ceremonyDigest = createHash('sha256').update(ceremonyId).update('\n').update(challenge)
    .update('\n').update(String(expiresAtMs)).digest('hex');
  const ceremony = Object.freeze({ ceremonyId, issuer, actorId, deviceId, credentialId,
    challenge, ceremonyDigest, expiresAtMs, consumedAtMs: null,
    sessionEpoch: 2, actorEpoch: 3, deviceKeyEpoch: 4, ...overrides.ceremony });
  return Object.freeze({ eligibleContext: context, ceremony });
}

async function writerFor(opts = {}) {
  const { database, db } = await makeDb(opts);
  const writer = createInvitedLoginBeginD1Writer({ database, expectedIssuer: issuer, now: () => nowMs });
  return { writer, db };
}

test('begin authority returns a ceremony only after the synthetic D1 writer persists it', async () => {
  const { database, db } = await makeDb();
  const resolver = Object.freeze({ async resolveEligibleInvitedLogin() {
    return Object.freeze({ outcome: 'eligible', inviteDigestSha256, issuer, actorId, deviceId,
      credentialId, devicePublicKeySha256, sessionEpoch: 2, actorEpoch: 3, deviceKeyEpoch: 4 });
  } });
  const writer = createInvitedLoginBeginD1Writer({ database, expectedIssuer: issuer, now: () => nowMs });
  const authority = createInvitedLoginBeginAuthority({ invitationResolver: resolver,
    ceremonyWriter: writer, expectedIssuer: issuer, now: () => nowMs });
  const result = await authority.beginInvitedLoginV1({ proofEnvelope: Object.freeze({ synthetic: true }) });
  assert.equal(result.outcome, 'begun');
  assert.equal('credentialId' in result.ceremony, false);
  assert.equal(db.prepare('SELECT count(*) AS n FROM gameplay_identity_login_ceremonies').get().n, 1);

  const expired = await makeDb({ invite: { expires_at_ms: nowMs } });
  const failingWriter = createInvitedLoginBeginD1Writer({ database: expired.database, expectedIssuer: issuer, now: () => nowMs });
  const failingAuthority = createInvitedLoginBeginAuthority({ invitationResolver: resolver,
    ceremonyWriter: failingWriter, expectedIssuer: issuer, now: () => nowMs });
  assert.deepEqual(await failingAuthority.beginInvitedLoginV1({ proofEnvelope: Object.freeze({ synthetic: true }) }),
    { outcome: 'unavailable' });
  assert.equal(expired.db.prepare('SELECT count(*) AS n FROM gameplay_identity_login_ceremonies').get().n, 0);
});

test('valid context atomically persists exact ceremony and returns its exact receipt', async () => {
  const { writer, db } = await writerFor();
  const value = input();
  const ack = await writer.createLoginCeremony(value);
  assert.deepEqual(ack, { outcome: 'persisted', ceremonyId: value.ceremony.ceremonyId,
    ceremonyDigest: value.ceremony.ceremonyDigest, credentialId });
  const row = db.prepare('SELECT * FROM gameplay_identity_login_ceremonies WHERE ceremony_id=?').get(value.ceremony.ceremonyId);
  assert.equal(row.credential_id, credentialId);
  assert.equal(row.actor_id, actorId);
  assert.equal(row.consumed_at_ms, null);
  assert.equal(row.expires_at_ms, value.ceremony.expiresAtMs);
});

test('consumed, revoked, expired, and not-yet-issued invite states fail closed', async t => {
  for (const [name, invite] of Object.entries({
    consumed: { consumed_at_ms: nowMs - 1 }, revoked: { revoked_at_ms: nowMs - 1 },
    expired: { expires_at_ms: nowMs }, future: { issued_at_ms: nowMs + 1 },
  })) await t.test(name, async () => {
    const f = await writerFor({ invite });
    assert.deepEqual(await f.writer.createLoginCeremony(input()), { outcome: 'unavailable' });
  });
});

test('epoch, active, actor, and device mismatches cannot write', async t => {
  const cases = [
    ['credential inactive', { credential: { active: 0 } }, 'gameplay_identity_login_credentials', 'active', 0],
    ['credential epoch stale', { credential: { session_epoch: 99 } }, 'gameplay_identity_login_credentials', 'session_epoch', 99],
    ['actor revoked', { actor: { revoked_at_ms: nowMs - 1 } }, 'gameplay_identity_actor_security', 'revoked_at_ms', nowMs - 1],
    ['actor epoch stale', { actor: { actor_epoch: 99 } }, 'gameplay_identity_actor_security', 'actor_epoch', 99],
    ['device revoked', { device: { revoked_at_ms: nowMs - 1 } }, 'gameplay_identity_devices', 'revoked_at_ms', nowMs - 1],
    ['device epoch stale', { device: { device_key_epoch: 99 } }, 'gameplay_identity_devices', 'device_key_epoch', 99],
  ];
  for (const [name, fixture] of cases) await t.test(name, async () => {
    const { writer, db } = await writerFor(fixture);
    assert.deepEqual(await writer.createLoginCeremony(input()), { outcome: 'unavailable' });
    assert.equal(db.prepare('SELECT count(*) AS n FROM gameplay_identity_login_ceremonies').get().n, 0);
  });
});

test('input credential binding and computed digest are validated before insert', async t => {
  for (const name of ['context credential mismatch', 'ceremony credential mismatch', 'bad digest', 'expired ceremony', 'too long ceremony'])
    await t.test(name, async () => {
      const { writer, db } = await writerFor();
      const overrides = name.includes('context') ? { context: { credentialId: 'credential_000000000002' } }
        : name.includes('ceremony credential') ? { ceremony: { credentialId: 'credential_000000000002' } }
          : name === 'bad digest' ? { ceremony: { ceremonyDigest: 'c'.repeat(64) } }
            : name === 'expired ceremony' ? { ceremony: { expiresAtMs: nowMs } }
              : { ceremony: { expiresAtMs: nowMs + 300_001 } };
      assert.deepEqual(await writer.createLoginCeremony(input(overrides)), { outcome: 'unavailable' });
      assert.equal(db.prepare('SELECT count(*) AS n FROM gameplay_identity_login_ceremonies').get().n, 0);
    });
});

test('duplicate ceremony, failed D1 write, and non-exact readback return unavailable', async t => {
  const duplicate = await writerFor();
  const value = input();
  assert.equal((await duplicate.writer.createLoginCeremony(value)).outcome, 'persisted');
  assert.deepEqual(await duplicate.writer.createLoginCeremony(value), { outcome: 'unavailable' });
  assert.deepEqual(await (await writerFor({ failRun: true })).writer.createLoginCeremony(input()), { outcome: 'unavailable' });
  const mismatch = await writerFor({ badReadback: true });
  assert.deepEqual(await mismatch.writer.createLoginCeremony(input()), { outcome: 'unavailable' });
});
