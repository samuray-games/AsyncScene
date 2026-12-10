-- PROPOSED SOURCE ONLY. Unnumbered and non-auto-run; never applied here.
-- Compatibility source: candidate verifier/ceremony contract at immutable
-- 4b6c81b2fb781cc0426a49810933f9b9d7ad33d0. This adds ceremony-attempt state
-- only, never credentials, sessions, assertions, bearer proofs, private keys,
-- or raw invitations.
-- Requires R724 identity-session schema, R788 enrollment schema, and a verified
-- canonical gameplay_identity_login_credentials relation. That relation is
-- referenced by the candidate contract but absent on assigned main. Do not
-- apply until that exact prerequisite exists and is independently checked.
-- The finish store must map this row to the candidate verifier's exact
-- five-field ceremony DTO: ceremonyId, challenge, ceremonyDigest, expiresAtMs,
-- consumedAtMs; credential_id and other added columns stay server-private.
-- The pinned candidate reader must additionally require the assertion-resolved
-- credential_id to equal this stored ceremony binding before verification/consume.
-- The pinned reader does not currently enforce this comparison; finish compatibility
-- therefore remains blocked until that separately scoped reader change is reviewed.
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
    length(actor_id) BETWEEN 16 AND 128 AND actor_id NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  device_id TEXT NOT NULL CHECK (
    length(device_id) BETWEEN 16 AND 128 AND device_id NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  credential_id TEXT NOT NULL CHECK (length(credential_id) BETWEEN 1 AND 2048),
  challenge TEXT NOT NULL CHECK (
    length(challenge) BETWEEN 16 AND 1024 AND challenge NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  ceremony_digest TEXT NOT NULL CHECK (
    length(ceremony_digest) = 64 AND ceremony_digest NOT GLOB '*[^0-9a-f]*'
  ),
  expires_at_ms INTEGER NOT NULL CHECK (
    typeof(expires_at_ms) = 'integer' AND expires_at_ms BETWEEN 1 AND 9007199254740991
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
  FOREIGN KEY (issuer, actor_id)
    REFERENCES gameplay_identity_auth_actor_bindings(issuer, actor_id) ON DELETE RESTRICT,
  FOREIGN KEY (device_id)
    REFERENCES gameplay_identity_devices(device_id) ON DELETE RESTRICT,
  FOREIGN KEY (credential_id)
    REFERENCES gameplay_identity_login_credentials(credential_id) ON DELETE RESTRICT
);

-- The trusted writer also rechecks an unused, unrevoked, unexpired invite in
-- the same transaction. This trigger checks canonical credential and epochs.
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
  OR NEW.credential_id <> OLD.credential_id
  OR NEW.challenge <> OLD.challenge OR NEW.ceremony_digest <> OLD.ceremony_digest
  OR NEW.expires_at_ms <> OLD.expires_at_ms
  OR NEW.session_epoch <> OLD.session_epoch OR NEW.actor_epoch <> OLD.actor_epoch
  OR NEW.device_key_epoch <> OLD.device_key_epoch
  OR OLD.consumed_at_ms IS NOT NULL OR NEW.consumed_at_ms IS NULL
  OR NEW.consumed_at_ms >= OLD.expires_at_ms
BEGIN SELECT RAISE(ABORT, 'LOGIN_CEREMONY_IMMUTABLE'); END;

CREATE TRIGGER gameplay_identity_login_ceremony_no_delete
BEFORE DELETE ON gameplay_identity_login_ceremonies
BEGIN SELECT RAISE(ABORT, 'LOGIN_CEREMONY_IMMUTABLE'); END;
