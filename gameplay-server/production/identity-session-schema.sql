-- R724 unnumbered production schema source.
-- Apply only after the sole server writer allocates the post-#461 migration number.
-- This file defines no session issuer and must not be applied by this task.
PRAGMA foreign_keys = ON;

CREATE TABLE gameplay_identity_actor_security (
  person_id TEXT NOT NULL PRIMARY KEY
    REFERENCES gameplay_persons(person_id) ON DELETE RESTRICT,
  session_epoch INTEGER NOT NULL CHECK (
    typeof(session_epoch) = 'integer'
    AND session_epoch BETWEEN 0 AND 9007199254740991
  ),
  actor_epoch INTEGER NOT NULL CHECK (
    typeof(actor_epoch) = 'integer'
    AND actor_epoch BETWEEN 0 AND 9007199254740991
  ),
  revoked_at_ms INTEGER CHECK (
    revoked_at_ms IS NULL OR (
      typeof(revoked_at_ms) = 'integer'
      AND revoked_at_ms BETWEEN 0 AND 9007199254740991
    )
  ),
  updated_at_ms INTEGER NOT NULL CHECK (
    typeof(updated_at_ms) = 'integer'
    AND updated_at_ms BETWEEN 0 AND 9007199254740991
  )
);

CREATE TRIGGER gameplay_identity_actor_security_guard_update
BEFORE UPDATE ON gameplay_identity_actor_security
WHEN NEW.person_id <> OLD.person_id
  OR NEW.session_epoch < OLD.session_epoch
  OR NEW.actor_epoch < OLD.actor_epoch
  OR (
    OLD.revoked_at_ms IS NOT NULL
    AND NEW.revoked_at_ms IS NOT OLD.revoked_at_ms
  )
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_ACTOR_SECURITY_MONOTONIC');
END;

CREATE TRIGGER gameplay_identity_actor_security_no_delete
BEFORE DELETE ON gameplay_identity_actor_security
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_ACTOR_SECURITY_IMMUTABLE');
END;

CREATE TABLE gameplay_identity_devices (
  device_id TEXT NOT NULL PRIMARY KEY
    CHECK (
      length(device_id) BETWEEN 16 AND 128
      AND device_id NOT GLOB '*[^A-Za-z0-9_-]*'
    ),
  person_id TEXT NOT NULL
    REFERENCES gameplay_persons(person_id) ON DELETE RESTRICT,
  device_key_epoch INTEGER NOT NULL CHECK (
    typeof(device_key_epoch) = 'integer'
    AND device_key_epoch BETWEEN 0 AND 9007199254740991
  ),
  public_key_jwk_json TEXT NOT NULL CHECK (
    CASE WHEN json_valid(public_key_jwk_json) = 1 THEN
      json_extract(public_key_jwk_json, '$.kty') = 'EC'
      AND json_extract(public_key_jwk_json, '$.crv') = 'P-256'
      AND json_type(public_key_jwk_json, '$.x') = 'text'
      AND json_type(public_key_jwk_json, '$.y') = 'text'
      AND length(json_extract(public_key_jwk_json, '$.x')) = 43
      AND length(json_extract(public_key_jwk_json, '$.y')) = 43
      AND json_extract(public_key_jwk_json, '$.x') NOT GLOB '*[^A-Za-z0-9_-]*'
      AND json_extract(public_key_jwk_json, '$.y') NOT GLOB '*[^A-Za-z0-9_-]*'
      AND json_type(public_key_jwk_json, '$.d') IS NULL
    ELSE 0 END = 1
  ),
  revoked_at_ms INTEGER CHECK (
    revoked_at_ms IS NULL OR (
      typeof(revoked_at_ms) = 'integer'
      AND revoked_at_ms BETWEEN 0 AND 9007199254740991
    )
  ),
  created_at_ms INTEGER NOT NULL CHECK (
    typeof(created_at_ms) = 'integer'
    AND created_at_ms BETWEEN 0 AND 9007199254740991
  ),
  UNIQUE (device_id, person_id)
);

CREATE TRIGGER gameplay_identity_device_guard_update
BEFORE UPDATE ON gameplay_identity_devices
WHEN NEW.device_id <> OLD.device_id
  OR NEW.person_id <> OLD.person_id
  OR NEW.device_key_epoch < OLD.device_key_epoch
  OR (
    NEW.public_key_jwk_json <> OLD.public_key_jwk_json
    AND NEW.device_key_epoch <= OLD.device_key_epoch
  )
  OR (
    OLD.revoked_at_ms IS NOT NULL
    AND NEW.revoked_at_ms IS NOT OLD.revoked_at_ms
  )
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_DEVICE_SECURITY_MONOTONIC');
END;

CREATE TRIGGER gameplay_identity_device_no_delete
BEFORE DELETE ON gameplay_identity_devices
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_DEVICE_IMMUTABLE');
END;

CREATE TABLE gameplay_identity_sessions (
  session_id TEXT NOT NULL PRIMARY KEY
    CHECK (
      length(session_id) BETWEEN 16 AND 128
      AND session_id NOT GLOB '*[^A-Za-z0-9_-]*'
    ),
  person_id TEXT NOT NULL
    REFERENCES gameplay_persons(person_id) ON DELETE RESTRICT,
  device_id TEXT NOT NULL,
  api_origin TEXT NOT NULL CHECK (
    length(api_origin) BETWEEN 9 AND 512
    AND substr(api_origin, 1, 8) = 'https://'
  ),
  session_epoch INTEGER NOT NULL CHECK (
    typeof(session_epoch) = 'integer'
    AND session_epoch BETWEEN 0 AND 9007199254740991
  ),
  actor_epoch INTEGER NOT NULL CHECK (
    typeof(actor_epoch) = 'integer'
    AND actor_epoch BETWEEN 0 AND 9007199254740991
  ),
  device_key_epoch INTEGER NOT NULL CHECK (
    typeof(device_key_epoch) = 'integer'
    AND device_key_epoch BETWEEN 0 AND 9007199254740991
  ),
  issued_at_ms INTEGER NOT NULL CHECK (
    typeof(issued_at_ms) = 'integer'
    AND issued_at_ms BETWEEN 0 AND 9007199254740991
  ),
  expires_at_ms INTEGER NOT NULL CHECK (
    typeof(expires_at_ms) = 'integer'
    AND expires_at_ms BETWEEN 0 AND 9007199254740991
    AND expires_at_ms > issued_at_ms
  ),
  revoked_at_ms INTEGER CHECK (
    revoked_at_ms IS NULL OR (
      typeof(revoked_at_ms) = 'integer'
      AND revoked_at_ms BETWEEN 0 AND 9007199254740991
    )
  ),
  FOREIGN KEY (device_id, person_id)
    REFERENCES gameplay_identity_devices(device_id, person_id) ON DELETE RESTRICT
);

CREATE TRIGGER gameplay_identity_session_insert_guard
BEFORE INSERT ON gameplay_identity_sessions
WHEN NOT EXISTS (
  SELECT 1
  FROM gameplay_persons p
  JOIN gameplay_identity_actor_security a ON a.person_id = p.person_id
  JOIN gameplay_identity_devices d
    ON d.person_id = p.person_id
   AND d.device_id = NEW.device_id
  WHERE p.person_id = NEW.person_id
    AND a.revoked_at_ms IS NULL
    AND d.revoked_at_ms IS NULL
    AND NEW.session_epoch = a.session_epoch
    AND NEW.actor_epoch = a.actor_epoch
    AND NEW.device_key_epoch = d.device_key_epoch
)
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_SESSION_NOT_CURRENT');
END;

CREATE TRIGGER gameplay_identity_session_guard_update
BEFORE UPDATE ON gameplay_identity_sessions
WHEN NEW.session_id <> OLD.session_id
  OR NEW.person_id <> OLD.person_id
  OR NEW.device_id <> OLD.device_id
  OR NEW.api_origin <> OLD.api_origin
  OR NEW.session_epoch <> OLD.session_epoch
  OR NEW.actor_epoch <> OLD.actor_epoch
  OR NEW.device_key_epoch <> OLD.device_key_epoch
  OR NEW.issued_at_ms <> OLD.issued_at_ms
  OR NEW.expires_at_ms <> OLD.expires_at_ms
  OR (
    OLD.revoked_at_ms IS NOT NULL
    AND NEW.revoked_at_ms IS NOT OLD.revoked_at_ms
  )
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_SESSION_IMMUTABLE');
END;

CREATE TRIGGER gameplay_identity_session_no_delete
BEFORE DELETE ON gameplay_identity_sessions
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_SESSION_IMMUTABLE');
END;

CREATE TABLE gameplay_identity_consumed_nonces (
  session_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  nonce TEXT NOT NULL CHECK (
    length(nonce) BETWEEN 16 AND 64
    AND nonce NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  request_method TEXT NOT NULL CHECK (
    length(request_method) BETWEEN 3 AND 16
    AND request_method NOT GLOB '*[^A-Z]*'
  ),
  request_path TEXT NOT NULL CHECK (
    length(request_path) BETWEEN 1 AND 2048
    AND substr(request_path, 1, 1) = '/'
    AND instr(request_path, '#') = 0
  ),
  destination_origin TEXT NOT NULL CHECK (
    length(destination_origin) BETWEEN 9 AND 512
    AND substr(destination_origin, 1, 8) = 'https://'
  ),
  body_sha256 TEXT NOT NULL CHECK (
    length(body_sha256) = 64
    AND body_sha256 NOT GLOB '*[^0-9a-f]*'
  ),
  signature_timestamp_ms INTEGER NOT NULL CHECK (
    typeof(signature_timestamp_ms) = 'integer'
    AND signature_timestamp_ms BETWEEN 1 AND 9007199254740991
  ),
  verified_at_ms INTEGER NOT NULL CHECK (
    typeof(verified_at_ms) = 'integer'
    AND verified_at_ms BETWEEN 0 AND 9007199254740991
  ),
  max_clock_skew_ms INTEGER NOT NULL CHECK (
    typeof(max_clock_skew_ms) = 'integer'
    AND max_clock_skew_ms BETWEEN 1 AND 9007199254740991
  ),
  expires_at_ms INTEGER NOT NULL CHECK (
    typeof(expires_at_ms) = 'integer'
    AND expires_at_ms BETWEEN 1 AND 9007199254740991
    AND expires_at_ms = signature_timestamp_ms + max_clock_skew_ms
  ),
  session_epoch INTEGER NOT NULL CHECK (
    typeof(session_epoch) = 'integer'
    AND session_epoch BETWEEN 0 AND 9007199254740991
  ),
  actor_epoch INTEGER NOT NULL CHECK (
    typeof(actor_epoch) = 'integer'
    AND actor_epoch BETWEEN 0 AND 9007199254740991
  ),
  device_key_epoch INTEGER NOT NULL CHECK (
    typeof(device_key_epoch) = 'integer'
    AND device_key_epoch BETWEEN 0 AND 9007199254740991
  ),
  PRIMARY KEY (session_id, nonce),
  FOREIGN KEY (session_id)
    REFERENCES gameplay_identity_sessions(session_id) ON DELETE RESTRICT,
  FOREIGN KEY (person_id)
    REFERENCES gameplay_persons(person_id) ON DELETE RESTRICT
);

CREATE TRIGGER gameplay_identity_nonce_authority_guard
BEFORE INSERT ON gameplay_identity_consumed_nonces
WHEN NOT EXISTS (
  SELECT 1
  FROM gameplay_identity_sessions s
  JOIN gameplay_persons p ON p.person_id = s.person_id
  JOIN gameplay_identity_actor_security a ON a.person_id = s.person_id
  JOIN gameplay_identity_devices d
    ON d.person_id = s.person_id
   AND d.device_id = s.device_id
  WHERE s.session_id = NEW.session_id
    AND s.person_id = NEW.person_id
    AND s.revoked_at_ms IS NULL
    AND a.revoked_at_ms IS NULL
    AND d.revoked_at_ms IS NULL
    AND s.api_origin = NEW.destination_origin
    AND s.expires_at_ms > NEW.verified_at_ms
    AND s.session_epoch = NEW.session_epoch
    AND a.session_epoch = NEW.session_epoch
    AND s.actor_epoch = NEW.actor_epoch
    AND a.actor_epoch = NEW.actor_epoch
    AND s.device_key_epoch = NEW.device_key_epoch
    AND d.device_key_epoch = NEW.device_key_epoch
    AND NEW.signature_timestamp_ms BETWEEN
      NEW.verified_at_ms - NEW.max_clock_skew_ms
      AND NEW.verified_at_ms + NEW.max_clock_skew_ms
)
BEGIN
  SELECT RAISE(ABORT, 'K1_SESSION_AUTHORITY_CHANGED');
END;

CREATE TABLE gameplay_identity_effect_batch_guards (
  session_id TEXT NOT NULL,
  nonce TEXT NOT NULL,
  PRIMARY KEY (session_id, nonce),
  FOREIGN KEY (session_id, nonce)
    REFERENCES gameplay_identity_consumed_nonces(session_id, nonce) ON DELETE RESTRICT
);

CREATE TRIGGER gameplay_identity_effect_guard_require_one_change
BEFORE INSERT ON gameplay_identity_effect_batch_guards
WHEN changes() <> 1
BEGIN
  SELECT RAISE(ABORT, 'K1_EFFECT_NOT_APPLIED');
END;
