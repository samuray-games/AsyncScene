-- Synthetic fixture / schema proposal only. Never apply this file to a real D1.
-- These rows model the authority the isolated candidate adapter requires; no
-- production migration number or runtime binding is created by this file.
PRAGMA foreign_keys = ON;

CREATE TABLE gameplay_persons (
  person_id TEXT NOT NULL PRIMARY KEY
);

CREATE TABLE gameplay_identity_auth_actor_bindings (
  issuer TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  person_id TEXT NOT NULL REFERENCES gameplay_persons(person_id),
  PRIMARY KEY (issuer, actor_id),
  UNIQUE (issuer, actor_id, person_id)
);

CREATE TABLE gameplay_identity_actor_security (
  person_id TEXT NOT NULL PRIMARY KEY REFERENCES gameplay_persons(person_id),
  session_epoch INTEGER NOT NULL CHECK (session_epoch >= 0),
  actor_epoch INTEGER NOT NULL CHECK (actor_epoch >= 0),
  revoked_at_ms INTEGER
);

CREATE TABLE gameplay_identity_devices (
  device_id TEXT NOT NULL PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES gameplay_persons(person_id),
  device_key_epoch INTEGER NOT NULL CHECK (device_key_epoch >= 0),
  public_key_jwk_json TEXT NOT NULL,
  revoked_at_ms INTEGER,
  UNIQUE (device_id, person_id)
);

CREATE TABLE gameplay_identity_login_credentials (
  credential_id TEXT NOT NULL PRIMARY KEY CHECK (length(credential_id) BETWEEN 1 AND 2048),
  issuer TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  public_key_cose BLOB NOT NULL,
  device_public_key_sha256 TEXT NOT NULL CHECK (length(device_public_key_sha256) = 64),
  counter INTEGER NOT NULL CHECK (counter >= 0),
  transports_json TEXT NOT NULL CHECK (json_valid(transports_json)),
  active INTEGER NOT NULL CHECK (active IN (0, 1)),
  session_epoch INTEGER NOT NULL CHECK (session_epoch >= 0),
  actor_epoch INTEGER NOT NULL CHECK (actor_epoch >= 0),
  device_key_epoch INTEGER NOT NULL CHECK (device_key_epoch >= 0),
  UNIQUE (credential_id, issuer, actor_id, device_id),
  FOREIGN KEY (issuer, actor_id) REFERENCES gameplay_identity_auth_actor_bindings(issuer, actor_id),
  FOREIGN KEY (device_id) REFERENCES gameplay_identity_devices(device_id)
);

CREATE TABLE gameplay_identity_login_ceremonies (
  ceremony_id TEXT NOT NULL PRIMARY KEY,
  issuer TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  challenge TEXT NOT NULL,
  ceremony_digest TEXT NOT NULL CHECK (length(ceremony_digest) = 64),
  expires_at_ms INTEGER NOT NULL,
  consumed_at_ms INTEGER,
  session_epoch INTEGER NOT NULL CHECK (session_epoch >= 0),
  actor_epoch INTEGER NOT NULL CHECK (actor_epoch >= 0),
  device_key_epoch INTEGER NOT NULL CHECK (device_key_epoch >= 0),
  CHECK (consumed_at_ms IS NULL OR consumed_at_ms < expires_at_ms),
  FOREIGN KEY (issuer, actor_id) REFERENCES gameplay_identity_auth_actor_bindings(issuer, actor_id),
  FOREIGN KEY (device_id) REFERENCES gameplay_identity_devices(device_id)
);

CREATE TABLE gameplay_identity_login_proof_issuances (
  proof_id TEXT NOT NULL PRIMARY KEY CHECK (length(proof_id) BETWEEN 16 AND 128),
  proof_version TEXT NOT NULL CHECK (proof_version = 'LOGIN-PROOF-V1'),
  issuer TEXT NOT NULL,
  audience TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  device_public_key_sha256 TEXT NOT NULL CHECK (length(device_public_key_sha256) = 64),
  issued_at_ms INTEGER NOT NULL,
  expires_at_ms INTEGER NOT NULL CHECK (expires_at_ms > issued_at_ms),
  ceremony_id TEXT NOT NULL UNIQUE REFERENCES gameplay_identity_login_ceremonies(ceremony_id),
  ceremony_digest TEXT NOT NULL CHECK (length(ceremony_digest) = 64),
  assertion_sha256 TEXT NOT NULL CHECK (length(assertion_sha256) = 64)
);

CREATE TRIGGER gameplay_identity_login_proof_issuance_no_update
BEFORE UPDATE ON gameplay_identity_login_proof_issuances
BEGIN
  SELECT RAISE(ABORT, 'INVITED_LOGIN_PROOF_IMMUTABLE');
END;

CREATE TRIGGER gameplay_identity_login_proof_issuance_no_delete
BEFORE DELETE ON gameplay_identity_login_proof_issuances
BEGIN
  SELECT RAISE(ABORT, 'INVITED_LOGIN_PROOF_IMMUTABLE');
END;
