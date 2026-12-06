-- Unnumbered, source-only schema fragment for future invited identity enrollment.
-- Allocate a migration number only during a separately authorized migration plan.
-- Apply only after gameplay_persons exists and after shared ordering with the
-- read-only R724 identity schema is agreed. This source does not apply either schema.
--
-- The actor binding is the single persisted relation from the one explicitly
-- configured trusted issuer's validated stable actor subject to canonical
-- gameplay_persons.person_id. Issuer syntax checks below are not an issuer trust
-- policy. Future server code must require the exact injected fixed issuer and
-- verify the provider proof; a proof actor by itself is never authorization.
--
-- Registration must be one trusted D1 transaction: validate the admin-issued
-- invite against its SHA-256 digest, expiry, revocation and unused state; verify
-- the fixed issuer and actor; create a canonical person, its device/key, actor
-- binding and actor-security state; then read the initial applicable
-- session_epoch, actor_epoch and device_key_epoch from those canonical rows.
-- Persist those exact values and the independently verified public-key digest
-- with invite consumption in the same transaction. Replay compares against
-- that baseline. This source implements no writer, route, admin issuance,
-- identity decision, session, device assignment, restore or migration. No raw
-- invite token, names, email addresses or real enrollment rows belong here.

PRAGMA foreign_keys = ON;

CREATE TABLE gameplay_identity_auth_actor_bindings (
  issuer TEXT NOT NULL CHECK (
    length(issuer) BETWEEN 1 AND 128
    AND issuer = trim(issuer)
    AND substr(issuer, 1, 1) GLOB '[A-Za-z0-9]'
    AND issuer NOT GLOB '*[^A-Za-z0-9._:-]*'
  ),
  actor_id TEXT NOT NULL CHECK (
    length(actor_id) BETWEEN 16 AND 128
    AND actor_id NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  person_id TEXT NOT NULL
    REFERENCES gameplay_persons(person_id) ON DELETE RESTRICT,
  linked_at_ms INTEGER NOT NULL CHECK (
    typeof(linked_at_ms) = 'integer'
    AND linked_at_ms BETWEEN 0 AND 9007199254740991
  ),
  PRIMARY KEY (issuer, actor_id),
  UNIQUE (issuer, actor_id, person_id)
);

-- Reject replacement writes so a stable issuer/actor can never be reassigned.
CREATE TRIGGER gameplay_identity_auth_actor_no_replace
BEFORE INSERT ON gameplay_identity_auth_actor_bindings
WHEN EXISTS (
  SELECT 1
  FROM gameplay_identity_auth_actor_bindings
  WHERE issuer = NEW.issuer
    AND actor_id = NEW.actor_id
)
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_AUTH_ACTOR_ALREADY_BOUND');
END;

CREATE TRIGGER gameplay_identity_auth_actor_fixed_issuer
BEFORE INSERT ON gameplay_identity_auth_actor_bindings
WHEN EXISTS (
  SELECT 1
  FROM gameplay_identity_auth_actor_bindings
  WHERE issuer <> NEW.issuer
)
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_AUTH_ISSUER_MISMATCH');
END;

CREATE TRIGGER gameplay_identity_auth_actor_no_update
BEFORE UPDATE ON gameplay_identity_auth_actor_bindings
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_AUTH_ACTOR_IMMUTABLE');
END;

CREATE TRIGGER gameplay_identity_auth_actor_no_delete
BEFORE DELETE ON gameplay_identity_auth_actor_bindings
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_AUTH_ACTOR_IMMUTABLE');
END;

CREATE TABLE gameplay_identity_registration_invites (
  invite_digest_sha256 TEXT NOT NULL PRIMARY KEY CHECK (
    length(invite_digest_sha256) = 64
    AND invite_digest_sha256 NOT GLOB '*[^0-9a-f]*'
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
      AND revoked_at_ms BETWEEN issued_at_ms AND 9007199254740991
    )
  ),
  consumed_at_ms INTEGER CHECK (
    consumed_at_ms IS NULL OR (
      typeof(consumed_at_ms) = 'integer'
      AND consumed_at_ms BETWEEN issued_at_ms AND 9007199254740991
      AND consumed_at_ms < expires_at_ms
    )
  ),
  consumed_issuer TEXT,
  consumed_actor_id TEXT,
  consumed_person_id TEXT
    REFERENCES gameplay_persons(person_id) ON DELETE RESTRICT,
  consumed_device_id TEXT CHECK (
    consumed_device_id IS NULL OR (
      length(consumed_device_id) BETWEEN 16 AND 128
      AND consumed_device_id NOT GLOB '*[^A-Za-z0-9_-]*'
    )
  ),
  consumed_public_key_sha256 TEXT CHECK (
    consumed_public_key_sha256 IS NULL OR (
      length(consumed_public_key_sha256) = 64
      AND consumed_public_key_sha256 NOT GLOB '*[^0-9a-f]*'
    )
  ),
  consumed_session_epoch INTEGER CHECK (
    consumed_session_epoch IS NULL OR (
      typeof(consumed_session_epoch) = 'integer'
      AND consumed_session_epoch BETWEEN 0 AND 9007199254740991
    )
  ),
  consumed_actor_epoch INTEGER CHECK (
    consumed_actor_epoch IS NULL OR (
      typeof(consumed_actor_epoch) = 'integer'
      AND consumed_actor_epoch BETWEEN 0 AND 9007199254740991
    )
  ),
  consumed_device_key_epoch INTEGER CHECK (
    consumed_device_key_epoch IS NULL OR (
      typeof(consumed_device_key_epoch) = 'integer'
      AND consumed_device_key_epoch BETWEEN 0 AND 9007199254740991
    )
  ),
  CHECK (
    (consumed_at_ms IS NULL
      AND consumed_issuer IS NULL
      AND consumed_actor_id IS NULL
      AND consumed_person_id IS NULL
      AND consumed_device_id IS NULL
      AND consumed_public_key_sha256 IS NULL
      AND consumed_session_epoch IS NULL
      AND consumed_actor_epoch IS NULL
      AND consumed_device_key_epoch IS NULL)
    OR
    (consumed_at_ms IS NOT NULL
      AND consumed_issuer IS NOT NULL
      AND consumed_actor_id IS NOT NULL
      AND consumed_person_id IS NOT NULL
      AND consumed_device_id IS NOT NULL
      AND consumed_public_key_sha256 IS NOT NULL
      AND consumed_session_epoch IS NOT NULL
      AND consumed_actor_epoch IS NOT NULL
      AND consumed_device_key_epoch IS NOT NULL)
  ),
  CHECK (revoked_at_ms IS NULL OR consumed_at_ms IS NULL),
  FOREIGN KEY (consumed_issuer, consumed_actor_id, consumed_person_id)
    REFERENCES gameplay_identity_auth_actor_bindings(issuer, actor_id, person_id)
    ON DELETE RESTRICT,
  FOREIGN KEY (consumed_device_id, consumed_person_id)
    REFERENCES gameplay_identity_devices(device_id, person_id)
    ON DELETE RESTRICT
);

CREATE TRIGGER gameplay_identity_registration_invite_no_replace
BEFORE INSERT ON gameplay_identity_registration_invites
WHEN EXISTS (
  SELECT 1
  FROM gameplay_identity_registration_invites
  WHERE invite_digest_sha256 = NEW.invite_digest_sha256
)
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_INVITE_ALREADY_ISSUED');
END;

-- Issued records start unused and unrevoked; only the digest is persisted.
CREATE TRIGGER gameplay_identity_registration_invite_initial_state
BEFORE INSERT ON gameplay_identity_registration_invites
WHEN NEW.revoked_at_ms IS NOT NULL
  OR NEW.consumed_at_ms IS NOT NULL
  OR NEW.consumed_issuer IS NOT NULL
  OR NEW.consumed_actor_id IS NOT NULL
  OR NEW.consumed_person_id IS NOT NULL
  OR NEW.consumed_device_id IS NOT NULL
  OR NEW.consumed_public_key_sha256 IS NOT NULL
  OR NEW.consumed_session_epoch IS NOT NULL
  OR NEW.consumed_actor_epoch IS NOT NULL
  OR NEW.consumed_device_key_epoch IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_INVITE_MUST_START_UNUSED');
END;

-- Preserve the issued digest/window; revocation and consumption are one-way.
-- Pin the immutable enrollment baseline to canonical R724 state at the
-- consumption transition. This is source only; no D1 transaction is run here.
CREATE TRIGGER gameplay_identity_registration_invite_consumption_epoch_guard
BEFORE UPDATE ON gameplay_identity_registration_invites
WHEN OLD.consumed_at_ms IS NULL
  AND NEW.consumed_at_ms IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM gameplay_identity_auth_actor_bindings b
    JOIN gameplay_identity_actor_security a ON a.person_id = b.person_id
    JOIN gameplay_identity_devices d
      ON d.person_id = b.person_id
     AND d.device_id = NEW.consumed_device_id
    WHERE b.issuer = NEW.consumed_issuer
      AND b.actor_id = NEW.consumed_actor_id
      AND b.person_id = NEW.consumed_person_id
      AND a.revoked_at_ms IS NULL
      AND d.revoked_at_ms IS NULL
      AND NEW.consumed_session_epoch = a.session_epoch
      AND NEW.consumed_actor_epoch = a.actor_epoch
      AND NEW.consumed_device_key_epoch = d.device_key_epoch
  )
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_INVITE_EPOCH_SNAPSHOT_NOT_CURRENT');
END;

CREATE TRIGGER gameplay_identity_registration_invite_guard_update
BEFORE UPDATE ON gameplay_identity_registration_invites
WHEN NEW.invite_digest_sha256 IS NOT OLD.invite_digest_sha256
  OR NEW.issued_at_ms IS NOT OLD.issued_at_ms
  OR NEW.expires_at_ms IS NOT OLD.expires_at_ms
  OR (
    OLD.revoked_at_ms IS NOT NULL
    AND NEW.revoked_at_ms IS NOT OLD.revoked_at_ms
  )
  OR (
    OLD.consumed_at_ms IS NOT NULL
    AND (
      NEW.consumed_at_ms IS NOT OLD.consumed_at_ms
      OR NEW.consumed_issuer IS NOT OLD.consumed_issuer
      OR NEW.consumed_actor_id IS NOT OLD.consumed_actor_id
      OR NEW.consumed_person_id IS NOT OLD.consumed_person_id
      OR NEW.consumed_device_id IS NOT OLD.consumed_device_id
      OR NEW.consumed_public_key_sha256 IS NOT OLD.consumed_public_key_sha256
      OR NEW.consumed_session_epoch IS NOT OLD.consumed_session_epoch
      OR NEW.consumed_actor_epoch IS NOT OLD.consumed_actor_epoch
      OR NEW.consumed_device_key_epoch IS NOT OLD.consumed_device_key_epoch
    )
  )
  OR (
    OLD.revoked_at_ms IS NOT NULL
    AND NEW.consumed_at_ms IS NOT NULL
  )
  OR (
    OLD.consumed_at_ms IS NOT NULL
    AND NEW.revoked_at_ms IS NOT NULL
  )
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_INVITE_STATE_IMMUTABLE');
END;

CREATE TRIGGER gameplay_identity_registration_invite_no_delete
BEFORE DELETE ON gameplay_identity_registration_invites
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_INVITE_IMMUTABLE');
END;
