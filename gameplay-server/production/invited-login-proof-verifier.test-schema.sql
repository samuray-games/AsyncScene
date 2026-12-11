-- Test-only model. This is not a production migration and must never be applied.
PRAGMA foreign_keys = ON;

CREATE TABLE invited_login_test_ceremonies (
  ceremony_id TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  ceremony_digest TEXT NOT NULL CHECK (length(ceremony_digest) = 64),
  expires_at_ms INTEGER NOT NULL,
  consumed_at_ms INTEGER
);

CREATE TABLE invited_login_test_credentials (
  credential_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  public_key BLOB NOT NULL,
  counter INTEGER NOT NULL CHECK (counter >= 0),
  active INTEGER NOT NULL CHECK (active IN (0, 1))
);

CREATE TABLE invited_login_test_proofs (
  proof_id TEXT PRIMARY KEY,
  ceremony_id TEXT NOT NULL UNIQUE REFERENCES invited_login_test_ceremonies(ceremony_id),
  assertion_sha256 TEXT NOT NULL CHECK (length(assertion_sha256) = 64),
  actor_id TEXT NOT NULL,
  device_public_key_sha256 TEXT NOT NULL CHECK (length(device_public_key_sha256) = 64),
  issuer TEXT NOT NULL,
  audience TEXT NOT NULL,
  issued_at_ms INTEGER NOT NULL,
  expires_at_ms INTEGER NOT NULL CHECK (expires_at_ms > issued_at_ms),
  ceremony_digest TEXT NOT NULL CHECK (length(ceremony_digest) = 64)
);
