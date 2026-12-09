-- SYNTHETIC TEST FIXTURE ONLY. Not a migration and must never be applied to D1.
PRAGMA foreign_keys = ON;
CREATE TABLE synthetic_invites (
  invite_digest_sha256 TEXT PRIMARY KEY, issuer TEXT NOT NULL, actor_id TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL, consumed_at_ms INTEGER,
  consumed_actor_id TEXT, consumed_person_id TEXT, consumed_device_id TEXT
);
CREATE TABLE synthetic_actor_security (
  actor_id TEXT PRIMARY KEY, session_epoch INTEGER NOT NULL, actor_epoch INTEGER NOT NULL,
  revoked_at_ms INTEGER
);
CREATE TABLE synthetic_pending_registrations (
  actor_id TEXT NOT NULL, device_id TEXT PRIMARY KEY, person_id TEXT NOT NULL,
  status TEXT NOT NULL, device_public_key_sha256 TEXT NOT NULL,
  session_epoch INTEGER NOT NULL, actor_epoch INTEGER NOT NULL, device_key_epoch INTEGER NOT NULL,
  key_revoked_at_ms INTEGER
);
CREATE TABLE synthetic_registration_ceremonies (
  ceremony_id TEXT PRIMARY KEY, invite_digest_sha256 TEXT NOT NULL, issuer TEXT NOT NULL,
  actor_id TEXT NOT NULL, device_id TEXT NOT NULL, webauthn_challenge BLOB NOT NULL,
  device_key_challenge BLOB NOT NULL, expires_at_ms INTEGER NOT NULL, consumed_at_ms INTEGER
);
CREATE TABLE synthetic_persons (person_id TEXT PRIMARY KEY, created_at_ms INTEGER NOT NULL);
CREATE TABLE synthetic_device_keys (
  device_id TEXT PRIMARY KEY, person_id TEXT NOT NULL, actor_id TEXT NOT NULL,
  public_jwk_json TEXT NOT NULL, public_key_sha256 TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL, device_key_epoch INTEGER NOT NULL,
  UNIQUE(device_id, person_id)
);
CREATE TABLE synthetic_actor_device_bindings (
  actor_id TEXT NOT NULL, device_id TEXT NOT NULL, person_id TEXT NOT NULL, linked_at_ms INTEGER NOT NULL,
  PRIMARY KEY(actor_id, device_id), UNIQUE(device_id, person_id)
);
CREATE TABLE synthetic_registration_requests (
  idempotency_key_sha256 TEXT PRIMARY KEY, person_id TEXT NOT NULL, created_at_ms INTEGER NOT NULL
);
CREATE TABLE synthetic_credentials (
  credential_id TEXT PRIMARY KEY, issuer TEXT NOT NULL, actor_id TEXT NOT NULL, device_id TEXT NOT NULL,
  person_id TEXT NOT NULL, public_key_cose BLOB NOT NULL, counter INTEGER NOT NULL,
  device_public_key_sha256 TEXT NOT NULL, session_epoch INTEGER NOT NULL, actor_epoch INTEGER NOT NULL,
  device_key_epoch INTEGER NOT NULL, created_at_ms INTEGER NOT NULL,
  UNIQUE(device_id, credential_id)
);
CREATE TABLE synthetic_durable_receipts (
  ceremony_id TEXT PRIMARY KEY, payload_hash TEXT NOT NULL, receipt_json TEXT NOT NULL,
  retry_count INTEGER NOT NULL CHECK(retry_count BETWEEN 0 AND 1), committed_at_ms INTEGER NOT NULL
);
