-- R862 non-auto-run extension only. No migration number is allocated here.
-- Order after the exact R724 identity session schema and the read-only R788
-- enrollment schema that defines gameplay_identity_auth_actor_bindings.
-- Neither prerequisite nor this extension is applied by this source file.
-- This table stores bounded proof claims and digests only; never assertion bytes,
-- cookies, passkey material, bearer proof bytes, or private keys.
PRAGMA foreign_keys = ON;

CREATE TABLE gameplay_identity_login_proof_receipts (
  proof_id TEXT NOT NULL PRIMARY KEY CHECK (
    length(proof_id) BETWEEN 16 AND 128
    AND proof_id NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  proof_version TEXT NOT NULL CHECK (proof_version = 'LOGIN-PROOF-V1'),
  issuer TEXT NOT NULL CHECK (
    length(issuer) BETWEEN 1 AND 128
    AND issuer = trim(issuer)
    AND substr(issuer, 1, 1) GLOB '[A-Za-z0-9]'
    AND issuer NOT GLOB '*[^A-Za-z0-9._:-]*'
  ),
  audience TEXT NOT NULL CHECK (
    length(audience) BETWEEN 1 AND 128
    AND audience = trim(audience)
    AND substr(audience, 1, 1) GLOB '[A-Za-z0-9]'
    AND audience NOT GLOB '*[^A-Za-z0-9._:-]*'
  ),
  actor_id TEXT NOT NULL CHECK (
    length(actor_id) BETWEEN 16 AND 128
    AND actor_id NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  person_id TEXT NOT NULL REFERENCES gameplay_persons(person_id) ON DELETE RESTRICT,
  device_id TEXT NOT NULL,
  device_public_key_sha256 TEXT NOT NULL CHECK (
    length(device_public_key_sha256) = 64
    AND device_public_key_sha256 NOT GLOB '*[^0-9a-f]*'
  ),
  issued_at_ms INTEGER NOT NULL CHECK (
    typeof(issued_at_ms) = 'integer'
    AND issued_at_ms BETWEEN 1 AND 9007199254740991
  ),
  expires_at_ms INTEGER NOT NULL CHECK (
    typeof(expires_at_ms) = 'integer'
    AND expires_at_ms BETWEEN 1 AND 9007199254740991
    AND expires_at_ms > issued_at_ms
  ),
  ceremony_id TEXT NOT NULL CHECK (
    length(ceremony_id) BETWEEN 16 AND 128
    AND ceremony_id NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  ceremony_digest TEXT NOT NULL CHECK (
    length(ceremony_digest) = 64
    AND ceremony_digest NOT GLOB '*[^0-9a-f]*'
  ),
  session_id TEXT NOT NULL UNIQUE
    REFERENCES gameplay_identity_sessions(session_id) ON DELETE RESTRICT,
  created_at_ms INTEGER NOT NULL CHECK (
    typeof(created_at_ms) = 'integer'
    AND created_at_ms BETWEEN 0 AND 9007199254740991
  ),
  FOREIGN KEY (issuer, actor_id, person_id)
    REFERENCES gameplay_identity_auth_actor_bindings(issuer, actor_id, person_id)
    ON DELETE RESTRICT,
  FOREIGN KEY (device_id, person_id)
    REFERENCES gameplay_identity_devices(device_id, person_id)
    ON DELETE RESTRICT
);

-- The first statement in the same D1 batch must have inserted exactly one
-- existing-schema session. This guard also rechecks the current actor/device
-- binding and security epochs before allowing the durable proof receipt.
CREATE TRIGGER gameplay_identity_login_proof_receipt_insert_guard
BEFORE INSERT ON gameplay_identity_login_proof_receipts
WHEN changes() <> 1
  OR NOT EXISTS (
    SELECT 1
    FROM gameplay_identity_sessions s
    JOIN gameplay_identity_actor_security a ON a.person_id = s.person_id
    JOIN gameplay_identity_devices d
      ON d.person_id = s.person_id AND d.device_id = s.device_id
    JOIN gameplay_identity_auth_actor_bindings b
      ON b.issuer = NEW.issuer
     AND b.actor_id = NEW.actor_id
     AND b.person_id = s.person_id
    WHERE s.session_id = NEW.session_id
      AND s.person_id = NEW.person_id
      AND s.device_id = NEW.device_id
      AND s.revoked_at_ms IS NULL
      AND s.expires_at_ms > NEW.created_at_ms
      AND a.revoked_at_ms IS NULL
      AND d.revoked_at_ms IS NULL
      AND s.session_epoch = a.session_epoch
      AND s.actor_epoch = a.actor_epoch
      AND s.device_key_epoch = d.device_key_epoch
  )
BEGIN
  SELECT RAISE(ABORT, 'LOGIN_PROOF_RECEIPT_WITHOUT_CURRENT_SESSION');
END;

CREATE TRIGGER gameplay_identity_login_proof_receipt_guard_update
BEFORE UPDATE ON gameplay_identity_login_proof_receipts
BEGIN
  SELECT RAISE(ABORT, 'LOGIN_PROOF_RECEIPT_IMMUTABLE');
END;

CREATE TRIGGER gameplay_identity_login_proof_receipt_no_delete
BEFORE DELETE ON gameplay_identity_login_proof_receipts
BEGIN
  SELECT RAISE(ABORT, 'LOGIN_PROOF_RECEIPT_IMMUTABLE');
END;
