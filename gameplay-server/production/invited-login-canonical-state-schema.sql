-- PROPOSED SOURCE ONLY. Unnumbered and non-auto-run; this file is not applied.
-- It adds only the two persistence relations read/written by invited-login-d1-store.mjs.
-- Apply-order and migration allocation require a separately authorized server plan.
-- Prerequisites at the pinned source baseline: gameplay_persons, R724
-- identity-session-schema.sql, R785 invited-identity-enrollment-schema.sql,
-- and invited-credential-canonical-schema.sql. Reuse the existing
-- invited-login-proof-receipt-schema.sql for the session receipt; it is not
-- duplicated here. This extension stores no assertions, cookies, bearer proofs,
-- private keys, sessions, or copied identity/device/credential data.
PRAGMA foreign_keys = ON;

CREATE TABLE gameplay_identity_login_ceremonies (
  ceremony_id TEXT NOT NULL PRIMARY KEY CHECK (
    length(ceremony_id) BETWEEN 16 AND 128
    AND ceremony_id NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  issuer TEXT NOT NULL CHECK (
    length(issuer) BETWEEN 1 AND 128 AND issuer = trim(issuer)
    AND substr(issuer, 1, 1) GLOB '[A-Za-z0-9]'
    AND issuer NOT GLOB '*[^A-Za-z0-9._:-]*'
  ),
  actor_id TEXT NOT NULL CHECK (
    length(actor_id) BETWEEN 16 AND 128
    AND actor_id NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  device_id TEXT NOT NULL CHECK (
    length(device_id) BETWEEN 16 AND 128
    AND device_id NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  credential_id TEXT NOT NULL CHECK (
    length(credential_id) BETWEEN 16 AND 1024
    AND credential_id NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  challenge TEXT NOT NULL CHECK (
    length(challenge) BETWEEN 16 AND 1024
    AND challenge NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  ceremony_digest TEXT NOT NULL CHECK (
    length(ceremony_digest) = 64 AND ceremony_digest NOT GLOB '*[^0-9a-f]*'
  ),
  expires_at_ms INTEGER NOT NULL CHECK (
    typeof(expires_at_ms) = 'integer'
    AND expires_at_ms BETWEEN 1 AND 9007199254740991
  ),
  consumed_at_ms INTEGER CHECK (
    consumed_at_ms IS NULL OR (
      typeof(consumed_at_ms) = 'integer'
      AND consumed_at_ms BETWEEN 1 AND 9007199254740991
      AND consumed_at_ms < expires_at_ms
    )
  ),
  session_epoch INTEGER NOT NULL CHECK (
    typeof(session_epoch) = 'integer' AND session_epoch BETWEEN 0 AND 9007199254740991
  ),
  actor_epoch INTEGER NOT NULL CHECK (
    typeof(actor_epoch) = 'integer' AND actor_epoch BETWEEN 0 AND 9007199254740991
  ),
  device_key_epoch INTEGER NOT NULL CHECK (
    typeof(device_key_epoch) = 'integer' AND device_key_epoch BETWEEN 0 AND 9007199254740991
  ),
  UNIQUE (ceremony_id, issuer, actor_id, ceremony_digest),
  UNIQUE (ceremony_id, issuer, actor_id, device_id, ceremony_digest),
  UNIQUE (ceremony_id, issuer, actor_id, device_id, credential_id, ceremony_digest),
  FOREIGN KEY (credential_id, issuer, actor_id, device_id)
    REFERENCES gameplay_identity_login_credentials(credential_id, issuer, actor_id, device_id) ON DELETE RESTRICT,
  FOREIGN KEY (issuer, actor_id)
    REFERENCES gameplay_identity_auth_actor_bindings(issuer, actor_id) ON DELETE RESTRICT,
  FOREIGN KEY (device_id)
    REFERENCES gameplay_identity_devices(device_id) ON DELETE RESTRICT
);

-- Issuance challenge rows are write-once except for one atomic consume transition.
-- A trusted writer must create them from current server-owned credential/epoch state.
CREATE TRIGGER gameplay_identity_login_ceremony_insert_guard
BEFORE INSERT ON gameplay_identity_login_ceremonies
WHEN NOT EXISTS (
  SELECT 1
  FROM gameplay_identity_login_credentials w
  JOIN gameplay_identity_auth_actor_bindings b
    ON b.issuer = w.issuer AND b.actor_id = w.actor_id AND b.person_id = w.person_id
  JOIN gameplay_identity_actor_security a ON a.person_id = b.person_id
  JOIN gameplay_identity_devices d ON d.device_id = w.device_id AND d.person_id = b.person_id
  WHERE w.issuer = NEW.issuer AND w.actor_id = NEW.actor_id
    AND w.device_id = NEW.device_id AND w.credential_id = NEW.credential_id AND w.active = 1
    AND w.session_epoch = NEW.session_epoch AND w.actor_epoch = NEW.actor_epoch
    AND w.device_key_epoch = NEW.device_key_epoch
    AND a.session_epoch = NEW.session_epoch AND a.actor_epoch = NEW.actor_epoch
    AND d.device_key_epoch = NEW.device_key_epoch
    AND a.revoked_at_ms IS NULL AND d.revoked_at_ms IS NULL
)
BEGIN SELECT RAISE(ABORT, 'LOGIN_CEREMONY_NOT_CURRENT'); END;

CREATE TRIGGER gameplay_identity_login_ceremony_guard_update
BEFORE UPDATE ON gameplay_identity_login_ceremonies
WHEN NEW.ceremony_id <> OLD.ceremony_id
  OR NEW.issuer <> OLD.issuer OR NEW.actor_id <> OLD.actor_id OR NEW.device_id <> OLD.device_id
  OR NEW.credential_id <> OLD.credential_id OR NEW.challenge <> OLD.challenge OR NEW.ceremony_digest <> OLD.ceremony_digest
  OR NEW.expires_at_ms <> OLD.expires_at_ms
  OR NEW.session_epoch <> OLD.session_epoch OR NEW.actor_epoch <> OLD.actor_epoch
  OR NEW.device_key_epoch <> OLD.device_key_epoch
  OR OLD.consumed_at_ms IS NOT NULL OR NEW.consumed_at_ms IS NULL
  OR NEW.consumed_at_ms >= OLD.expires_at_ms
BEGIN SELECT RAISE(ABORT, 'LOGIN_CEREMONY_IMMUTABLE'); END;

CREATE TRIGGER gameplay_identity_login_ceremony_no_delete
BEFORE DELETE ON gameplay_identity_login_ceremonies
BEGIN SELECT RAISE(ABORT, 'LOGIN_CEREMONY_IMMUTABLE'); END;

CREATE TABLE gameplay_identity_login_proof_issuances (
  proof_id TEXT NOT NULL PRIMARY KEY CHECK (
    length(proof_id) BETWEEN 16 AND 128
    AND proof_id NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  proof_version TEXT NOT NULL CHECK (proof_version = 'LOGIN-PROOF-V1'),
  issuer TEXT NOT NULL CHECK (
    length(issuer) BETWEEN 1 AND 128 AND issuer = trim(issuer)
    AND substr(issuer, 1, 1) GLOB '[A-Za-z0-9]'
    AND issuer NOT GLOB '*[^A-Za-z0-9._:-]*'
  ),
  audience TEXT NOT NULL CHECK (
    length(audience) BETWEEN 1 AND 128 AND audience = trim(audience)
    AND substr(audience, 1, 1) GLOB '[A-Za-z0-9]'
    AND audience NOT GLOB '*[^A-Za-z0-9._:-]*'
  ),
  actor_id TEXT NOT NULL CHECK (
    length(actor_id) BETWEEN 16 AND 128 AND actor_id NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  device_public_key_sha256 TEXT NOT NULL CHECK (
    length(device_public_key_sha256) = 64
    AND device_public_key_sha256 NOT GLOB '*[^0-9a-f]*'
  ),
  issued_at_ms INTEGER NOT NULL CHECK (
    typeof(issued_at_ms) = 'integer' AND issued_at_ms BETWEEN 1 AND 9007199254740991
  ),
  expires_at_ms INTEGER NOT NULL CHECK (
    typeof(expires_at_ms) = 'integer' AND expires_at_ms BETWEEN 1 AND 9007199254740991
    AND expires_at_ms > issued_at_ms
  ),
  ceremony_id TEXT NOT NULL UNIQUE CHECK (
    length(ceremony_id) BETWEEN 16 AND 128
    AND ceremony_id NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  ceremony_digest TEXT NOT NULL CHECK (
    length(ceremony_digest) = 64 AND ceremony_digest NOT GLOB '*[^0-9a-f]*'
  ),
  assertion_sha256 TEXT NOT NULL CHECK (
    length(assertion_sha256) = 64 AND assertion_sha256 NOT GLOB '*[^0-9a-f]*'
  ),
  FOREIGN KEY (ceremony_id, issuer, actor_id, ceremony_digest)
    REFERENCES gameplay_identity_login_ceremonies(ceremony_id, issuer, actor_id, ceremony_digest)
    ON DELETE RESTRICT
);

-- The trusted login writer inserts this row in the same batch as consume/counter
-- advancement. It is an issuance record, not the session receipt or session itself.
CREATE TRIGGER gameplay_identity_login_proof_issuance_insert_guard
BEFORE INSERT ON gameplay_identity_login_proof_issuances
WHEN NOT EXISTS (
  SELECT 1
  FROM gameplay_identity_login_ceremonies c
  JOIN gameplay_identity_login_credentials w
    ON w.issuer = c.issuer AND w.actor_id = c.actor_id AND w.device_id = c.device_id
  JOIN gameplay_identity_auth_actor_bindings b
    ON b.issuer = c.issuer AND b.actor_id = c.actor_id
  JOIN gameplay_identity_actor_security a ON a.person_id = b.person_id
  JOIN gameplay_identity_devices d ON d.device_id = c.device_id AND d.person_id = b.person_id
  WHERE c.ceremony_id = NEW.ceremony_id AND c.issuer = NEW.issuer
    AND c.actor_id = NEW.actor_id AND c.ceremony_digest = NEW.ceremony_digest
    AND c.consumed_at_ms IS NOT NULL AND c.consumed_at_ms <= NEW.issued_at_ms
    AND c.expires_at_ms > NEW.issued_at_ms
    AND w.active = 1 AND w.device_public_key_sha256 = NEW.device_public_key_sha256
    AND w.session_epoch = a.session_epoch AND w.actor_epoch = a.actor_epoch
    AND w.device_key_epoch = d.device_key_epoch
    AND c.session_epoch = a.session_epoch AND c.actor_epoch = a.actor_epoch
    AND c.device_key_epoch = d.device_key_epoch
    AND a.revoked_at_ms IS NULL AND d.revoked_at_ms IS NULL
)
BEGIN SELECT RAISE(ABORT, 'LOGIN_PROOF_ISSUANCE_NOT_CURRENT'); END;

CREATE TRIGGER gameplay_identity_login_proof_issuance_no_update
BEFORE UPDATE ON gameplay_identity_login_proof_issuances
BEGIN SELECT RAISE(ABORT, 'LOGIN_PROOF_ISSUANCE_IMMUTABLE'); END;

CREATE TRIGGER gameplay_identity_login_proof_issuance_no_delete
BEFORE DELETE ON gameplay_identity_login_proof_issuances
BEGIN SELECT RAISE(ABORT, 'LOGIN_PROOF_ISSUANCE_IMMUTABLE'); END;
