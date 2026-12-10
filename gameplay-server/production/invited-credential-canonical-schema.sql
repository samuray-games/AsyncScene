-- PROPOSED SOURCE-ONLY SCHEMA. Deliberately unnumbered and not auto-run.
-- No migration is allocated and nothing in this file is applied to D1.
-- Draft prerequisites/order at immutable source baseline fbf4489ba361834e0bceb08efb493784791f6665:
--   1. gameplay-server/production/identity-session-schema.sql (R724 identity security/devices/sessions)
--   2. gameplay-server/production/invited-identity-enrollment-schema.sql (R785 actor binding/invite consumption)
--   3. existing gameplay_persons and gameplay_person_registration_requests from
--      migrations/0008_chat05a_people_and_votes.sql.
-- These files are source contracts, not proof of an installed database layout.
-- The existing invited-registration authority remains the only writer of person,
-- actor-security, canonical device, actor-binding, request, and invite-consumption rows.
--
-- New enrollment rows are subordinate to that authority's existing D1 batch.
-- The trusted WebAuthn/device-key verifier supplies only already-verified public data;
-- this schema stores COSE public key/counter and one-time random challenge bytes, never
-- private keys, invite tokens, assertions, cookies, or bearer proofs. Challenge bytes
-- are public nonces required to re-check the server-owned ceremony; only their hashes
-- are copied into the immutable receipt/credential row.
PRAGMA foreign_keys = ON;

CREATE TABLE gameplay_identity_registration_ceremonies (
  ceremony_id TEXT NOT NULL PRIMARY KEY CHECK (
    length(ceremony_id) BETWEEN 16 AND 128
    AND ceremony_id NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  invite_digest_sha256 TEXT NOT NULL UNIQUE
    REFERENCES gameplay_identity_registration_invites(invite_digest_sha256) ON DELETE RESTRICT,
  issuer TEXT NOT NULL CHECK (
    length(issuer) BETWEEN 1 AND 128 AND issuer = trim(issuer)
    AND substr(issuer, 1, 1) GLOB '[A-Za-z0-9]'
    AND issuer NOT GLOB '*[^A-Za-z0-9._:-]*'
  ),
  actor_id TEXT NOT NULL CHECK (
    length(actor_id) BETWEEN 16 AND 128 AND actor_id NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  device_public_key_sha256 TEXT NOT NULL CHECK (
    length(device_public_key_sha256) = 64 AND device_public_key_sha256 NOT GLOB '*[^0-9a-f]*'
  ),
  webauthn_challenge BLOB NOT NULL CHECK (length(webauthn_challenge) BETWEEN 16 AND 512),
  webauthn_challenge_sha256 TEXT NOT NULL CHECK (
    length(webauthn_challenge_sha256) = 64 AND webauthn_challenge_sha256 NOT GLOB '*[^0-9a-f]*'
  ),
  device_key_challenge BLOB NOT NULL CHECK (length(device_key_challenge) BETWEEN 16 AND 512),
  device_key_challenge_sha256 TEXT NOT NULL CHECK (
    length(device_key_challenge_sha256) = 64 AND device_key_challenge_sha256 NOT GLOB '*[^0-9a-f]*'
  ),
  issued_at_ms INTEGER NOT NULL CHECK (typeof(issued_at_ms) = 'integer' AND issued_at_ms BETWEEN 0 AND 9007199254740991),
  expires_at_ms INTEGER NOT NULL CHECK (
    typeof(expires_at_ms) = 'integer' AND expires_at_ms BETWEEN 0 AND 9007199254740991
    AND expires_at_ms > issued_at_ms
  ),
  consumed_at_ms INTEGER CHECK (
    consumed_at_ms IS NULL OR (typeof(consumed_at_ms) = 'integer'
      AND consumed_at_ms BETWEEN issued_at_ms AND 9007199254740991
      AND consumed_at_ms < expires_at_ms)
  ),
  consumed_person_id TEXT REFERENCES gameplay_persons(person_id) ON DELETE RESTRICT,
  consumed_device_id TEXT,
  credential_id TEXT,
  CHECK ((consumed_at_ms IS NULL AND consumed_person_id IS NULL AND consumed_device_id IS NULL AND credential_id IS NULL)
      OR (consumed_at_ms IS NOT NULL AND consumed_person_id IS NOT NULL AND consumed_device_id IS NOT NULL AND credential_id IS NOT NULL)),
  UNIQUE (ceremony_id, invite_digest_sha256, issuer, actor_id, device_public_key_sha256)
);

CREATE TRIGGER gameplay_identity_registration_ceremony_insert_guard
BEFORE INSERT ON gameplay_identity_registration_ceremonies
WHEN NOT EXISTS (
  SELECT 1 FROM gameplay_identity_registration_invites i
  WHERE i.invite_digest_sha256 = NEW.invite_digest_sha256
    AND i.revoked_at_ms IS NULL AND i.consumed_at_ms IS NULL
    AND i.issued_at_ms <= NEW.issued_at_ms AND i.expires_at_ms > NEW.issued_at_ms
)
BEGIN SELECT RAISE(ABORT, 'REGISTRATION_CEREMONY_INVITE_NOT_CURRENT'); END;

CREATE TRIGGER gameplay_identity_registration_ceremony_guard_update
BEFORE UPDATE ON gameplay_identity_registration_ceremonies
WHEN OLD.consumed_at_ms IS NOT NULL
  OR NEW.ceremony_id <> OLD.ceremony_id
  OR NEW.invite_digest_sha256 <> OLD.invite_digest_sha256
  OR NEW.issuer <> OLD.issuer OR NEW.actor_id <> OLD.actor_id
  OR NEW.device_public_key_sha256 <> OLD.device_public_key_sha256
  OR NEW.webauthn_challenge <> OLD.webauthn_challenge
  OR NEW.webauthn_challenge_sha256 <> OLD.webauthn_challenge_sha256
  OR NEW.device_key_challenge <> OLD.device_key_challenge
  OR NEW.device_key_challenge_sha256 <> OLD.device_key_challenge_sha256
  OR NEW.issued_at_ms <> OLD.issued_at_ms OR NEW.expires_at_ms <> OLD.expires_at_ms
  OR NEW.consumed_at_ms IS NULL
  OR NOT EXISTS (
    SELECT 1 FROM gameplay_identity_login_credentials c
    WHERE c.registration_ceremony_id = OLD.ceremony_id
      AND c.invite_digest_sha256 = OLD.invite_digest_sha256
      AND c.issuer = OLD.issuer AND c.actor_id = OLD.actor_id
      AND c.device_public_key_sha256 = OLD.device_public_key_sha256
      AND c.registration_webauthn_challenge_sha256 = OLD.webauthn_challenge_sha256
      AND c.registration_device_challenge_sha256 = OLD.device_key_challenge_sha256
      AND c.credential_id = NEW.credential_id
      AND c.person_id = NEW.consumed_person_id AND c.device_id = NEW.consumed_device_id
      AND c.created_at_ms = NEW.consumed_at_ms
  )
BEGIN SELECT RAISE(ABORT, 'REGISTRATION_CEREMONY_CONSUMPTION_MISMATCH'); END;

CREATE TRIGGER gameplay_identity_registration_ceremony_no_delete
BEFORE DELETE ON gameplay_identity_registration_ceremonies
BEGIN SELECT RAISE(ABORT, 'REGISTRATION_CEREMONY_IMMUTABLE'); END;

-- Shape matches the read-only invited-login candidate's credential contract, with
-- explicit canonical person/invite/registration-ceremony references added.
CREATE TABLE gameplay_identity_login_credentials (
  credential_id TEXT NOT NULL PRIMARY KEY CHECK (length(credential_id) BETWEEN 1 AND 2048),
  issuer TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  person_id TEXT NOT NULL REFERENCES gameplay_persons(person_id) ON DELETE RESTRICT,
  device_id TEXT NOT NULL,
  public_key_cose BLOB NOT NULL CHECK (length(public_key_cose) BETWEEN 1 AND 8192),
  device_public_key_sha256 TEXT NOT NULL CHECK (
    length(device_public_key_sha256) = 64 AND device_public_key_sha256 NOT GLOB '*[^0-9a-f]*'
  ),
  counter INTEGER NOT NULL CHECK (typeof(counter) = 'integer' AND counter BETWEEN 0 AND 9007199254740991),
  transports_json TEXT NOT NULL CHECK (json_valid(transports_json) AND json_type(transports_json) = 'array'),
  active INTEGER NOT NULL CHECK (active IN (0, 1)),
  session_epoch INTEGER NOT NULL CHECK (typeof(session_epoch) = 'integer' AND session_epoch BETWEEN 0 AND 9007199254740991),
  actor_epoch INTEGER NOT NULL CHECK (typeof(actor_epoch) = 'integer' AND actor_epoch BETWEEN 0 AND 9007199254740991),
  device_key_epoch INTEGER NOT NULL CHECK (typeof(device_key_epoch) = 'integer' AND device_key_epoch BETWEEN 0 AND 9007199254740991),
  invite_digest_sha256 TEXT NOT NULL UNIQUE REFERENCES gameplay_identity_registration_invites(invite_digest_sha256) ON DELETE RESTRICT,
  registration_ceremony_id TEXT NOT NULL UNIQUE,
  registration_webauthn_challenge_sha256 TEXT NOT NULL CHECK (length(registration_webauthn_challenge_sha256) = 64),
  registration_device_challenge_sha256 TEXT NOT NULL CHECK (length(registration_device_challenge_sha256) = 64),
  created_at_ms INTEGER NOT NULL CHECK (typeof(created_at_ms) = 'integer' AND created_at_ms BETWEEN 0 AND 9007199254740991),
  UNIQUE (credential_id, issuer, actor_id, device_id),
  UNIQUE (device_id, person_id, credential_id),
  FOREIGN KEY (issuer, actor_id, person_id)
    REFERENCES gameplay_identity_auth_actor_bindings(issuer, actor_id, person_id) ON DELETE RESTRICT,
  FOREIGN KEY (device_id, person_id)
    REFERENCES gameplay_identity_devices(device_id, person_id) ON DELETE RESTRICT,
  FOREIGN KEY (registration_ceremony_id, invite_digest_sha256, issuer, actor_id, device_public_key_sha256)
    REFERENCES gameplay_identity_registration_ceremonies(ceremony_id, invite_digest_sha256, issuer, actor_id, device_public_key_sha256)
    ON DELETE RESTRICT
);

CREATE TRIGGER gameplay_identity_login_credential_insert_guard
BEFORE INSERT ON gameplay_identity_login_credentials
WHEN NOT EXISTS (
  SELECT 1
  FROM gameplay_identity_registration_ceremonies r
  JOIN gameplay_identity_registration_invites i ON i.invite_digest_sha256 = r.invite_digest_sha256
  JOIN gameplay_identity_auth_actor_bindings b ON b.issuer = r.issuer AND b.actor_id = r.actor_id
  JOIN gameplay_identity_actor_security a ON a.person_id = b.person_id
  JOIN gameplay_identity_devices d ON d.person_id = b.person_id AND d.device_id = NEW.device_id
  WHERE r.ceremony_id = NEW.registration_ceremony_id
    AND r.invite_digest_sha256 = NEW.invite_digest_sha256
    AND r.issuer = NEW.issuer AND r.actor_id = NEW.actor_id
    AND r.device_public_key_sha256 = NEW.device_public_key_sha256
    AND r.webauthn_challenge_sha256 = NEW.registration_webauthn_challenge_sha256
    AND r.device_key_challenge_sha256 = NEW.registration_device_challenge_sha256
    AND r.consumed_at_ms IS NULL AND r.expires_at_ms > NEW.created_at_ms
    AND i.revoked_at_ms IS NULL AND i.consumed_at_ms = NEW.created_at_ms
    AND i.consumed_issuer = NEW.issuer AND i.consumed_actor_id = NEW.actor_id
    AND i.consumed_person_id = NEW.person_id AND i.consumed_device_id = NEW.device_id
    AND i.consumed_public_key_sha256 = NEW.device_public_key_sha256
    AND i.consumed_session_epoch = NEW.session_epoch AND i.consumed_actor_epoch = NEW.actor_epoch
    AND i.consumed_device_key_epoch = NEW.device_key_epoch
    AND b.person_id = NEW.person_id
    AND a.session_epoch = NEW.session_epoch AND a.actor_epoch = NEW.actor_epoch AND a.revoked_at_ms IS NULL
    AND d.device_key_epoch = NEW.device_key_epoch AND d.revoked_at_ms IS NULL
)
BEGIN SELECT RAISE(ABORT, 'LOGIN_CREDENTIAL_NOT_BOUND_TO_CURRENT_INVITED_DEVICE'); END;

CREATE TRIGGER gameplay_identity_login_credential_guard_update
BEFORE UPDATE ON gameplay_identity_login_credentials
WHEN NEW.credential_id <> OLD.credential_id OR NEW.issuer <> OLD.issuer OR NEW.actor_id <> OLD.actor_id
  OR NEW.person_id <> OLD.person_id OR NEW.device_id <> OLD.device_id
  OR NEW.public_key_cose <> OLD.public_key_cose OR NEW.device_public_key_sha256 <> OLD.device_public_key_sha256
  OR NEW.transports_json <> OLD.transports_json OR NEW.session_epoch <> OLD.session_epoch
  OR NEW.actor_epoch <> OLD.actor_epoch OR NEW.device_key_epoch <> OLD.device_key_epoch
  OR NEW.invite_digest_sha256 <> OLD.invite_digest_sha256 OR NEW.registration_ceremony_id <> OLD.registration_ceremony_id
  OR NEW.registration_webauthn_challenge_sha256 <> OLD.registration_webauthn_challenge_sha256
  OR NEW.registration_device_challenge_sha256 <> OLD.registration_device_challenge_sha256
  OR NEW.created_at_ms <> OLD.created_at_ms OR NEW.counter < OLD.counter OR NEW.active > OLD.active
BEGIN SELECT RAISE(ABORT, 'LOGIN_CREDENTIAL_IMMUTABLE_FIELDS'); END;

-- One exact receipt is the enrollment outcome. It is not a login proof issuance.
CREATE TABLE gameplay_identity_credential_enrollment_receipts (
  invite_digest_sha256 TEXT NOT NULL PRIMARY KEY REFERENCES gameplay_identity_registration_invites(invite_digest_sha256) ON DELETE RESTRICT,
  ceremony_id TEXT NOT NULL UNIQUE,
  receipt_version TEXT NOT NULL CHECK (receipt_version = 'INVITED-CREDENTIAL-ENROLLMENT-RECEIPT-V1'),
  issuer TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  person_id TEXT NOT NULL REFERENCES gameplay_persons(person_id) ON DELETE RESTRICT,
  device_id TEXT NOT NULL,
  credential_id TEXT NOT NULL UNIQUE,
  device_public_key_sha256 TEXT NOT NULL CHECK (length(device_public_key_sha256) = 64),
  session_epoch INTEGER NOT NULL CHECK (session_epoch >= 0),
  actor_epoch INTEGER NOT NULL CHECK (actor_epoch >= 0),
  device_key_epoch INTEGER NOT NULL CHECK (device_key_epoch >= 0),
  webauthn_challenge_sha256 TEXT NOT NULL CHECK (length(webauthn_challenge_sha256) = 64),
  device_key_challenge_sha256 TEXT NOT NULL CHECK (length(device_key_challenge_sha256) = 64),
  committed_at_ms INTEGER NOT NULL CHECK (typeof(committed_at_ms) = 'integer' AND committed_at_ms BETWEEN 0 AND 9007199254740991),
  first_login_ceremony_id TEXT NOT NULL UNIQUE,
  first_login_ceremony_digest TEXT NOT NULL CHECK (
    length(first_login_ceremony_digest) = 64 AND first_login_ceremony_digest NOT GLOB '*[^0-9a-f]*'
  ),
  first_login_expires_at_ms INTEGER NOT NULL CHECK (
    typeof(first_login_expires_at_ms) = 'integer'
    AND first_login_expires_at_ms BETWEEN 1 AND 9007199254740991
    AND first_login_expires_at_ms > committed_at_ms
    AND first_login_expires_at_ms <= committed_at_ms + 300000
  ),
  UNIQUE (ceremony_id, invite_digest_sha256, issuer, actor_id, person_id, device_id, credential_id,
    device_public_key_sha256, session_epoch, actor_epoch, device_key_epoch,
    webauthn_challenge_sha256, device_key_challenge_sha256),
  UNIQUE (first_login_ceremony_id, issuer, actor_id, device_id, credential_id, first_login_ceremony_digest),
  FOREIGN KEY (first_login_ceremony_id, issuer, actor_id, device_id, credential_id, first_login_ceremony_digest)
    REFERENCES gameplay_identity_login_ceremonies(ceremony_id, issuer, actor_id, device_id, credential_id, ceremony_digest)
    ON DELETE RESTRICT,
  FOREIGN KEY (credential_id, issuer, actor_id, device_id)
    REFERENCES gameplay_identity_login_credentials(credential_id, issuer, actor_id, device_id) ON DELETE RESTRICT,
  FOREIGN KEY (ceremony_id, invite_digest_sha256, issuer, actor_id, device_public_key_sha256)
    REFERENCES gameplay_identity_registration_ceremonies(ceremony_id, invite_digest_sha256, issuer, actor_id, device_public_key_sha256)
    ON DELETE RESTRICT,
  FOREIGN KEY (issuer, actor_id, person_id)
    REFERENCES gameplay_identity_auth_actor_bindings(issuer, actor_id, person_id) ON DELETE RESTRICT,
  FOREIGN KEY (device_id, person_id)
    REFERENCES gameplay_identity_devices(device_id, person_id) ON DELETE RESTRICT
);

CREATE TRIGGER gameplay_identity_credential_receipt_insert_guard
BEFORE INSERT ON gameplay_identity_credential_enrollment_receipts
WHEN NOT EXISTS (
  SELECT 1 FROM gameplay_identity_login_credentials c
  JOIN gameplay_identity_registration_ceremonies r ON r.ceremony_id = c.registration_ceremony_id
  JOIN gameplay_identity_registration_invites i ON i.invite_digest_sha256 = c.invite_digest_sha256
  WHERE c.credential_id = NEW.credential_id AND c.issuer = NEW.issuer AND c.actor_id = NEW.actor_id
    AND c.person_id = NEW.person_id AND c.device_id = NEW.device_id
    AND c.device_public_key_sha256 = NEW.device_public_key_sha256
    AND c.session_epoch = NEW.session_epoch AND c.actor_epoch = NEW.actor_epoch
    AND c.device_key_epoch = NEW.device_key_epoch
    AND c.registration_webauthn_challenge_sha256 = NEW.webauthn_challenge_sha256
    AND c.registration_device_challenge_sha256 = NEW.device_key_challenge_sha256
    AND c.invite_digest_sha256 = NEW.invite_digest_sha256 AND c.registration_ceremony_id = NEW.ceremony_id
    AND c.created_at_ms = NEW.committed_at_ms AND c.active = 1
    AND r.consumed_at_ms = NEW.committed_at_ms AND r.consumed_person_id = NEW.person_id
    AND r.consumed_device_id = NEW.device_id AND r.credential_id = NEW.credential_id
    AND i.consumed_at_ms = NEW.committed_at_ms AND i.consumed_issuer = NEW.issuer
    AND i.consumed_actor_id = NEW.actor_id AND i.consumed_person_id = NEW.person_id
    AND i.consumed_device_id = NEW.device_id AND i.consumed_public_key_sha256 = NEW.device_public_key_sha256
    AND i.consumed_session_epoch = NEW.session_epoch AND i.consumed_actor_epoch = NEW.actor_epoch
    AND i.consumed_device_key_epoch = NEW.device_key_epoch
)
BEGIN SELECT RAISE(ABORT, 'ENROLLMENT_RECEIPT_NOT_EXACT'); END;

CREATE TRIGGER gameplay_identity_credential_receipt_no_update
BEFORE UPDATE ON gameplay_identity_credential_enrollment_receipts
BEGIN SELECT RAISE(ABORT, 'ENROLLMENT_RECEIPT_IMMUTABLE'); END;

CREATE TRIGGER gameplay_identity_credential_receipt_no_delete
BEFORE DELETE ON gameplay_identity_credential_enrollment_receipts
BEGIN SELECT RAISE(ABORT, 'ENROLLMENT_RECEIPT_IMMUTABLE'); END;

-- This enrollment receipt is distinct from gameplay_identity_login_proof_receipts
-- (source proof/session result) and gameplay_identity_login_proof_issuances
-- (the separate login ceremony authorization record). The login candidate also
-- expects gameplay_identity_login_ceremonies; none are issued by this enrollment writer.

-- The final statement in the same D1 batch inserts this transient assertion row.
-- Its composite foreign key makes a missing/no-op receipt a SQL error inside the
-- batch, so D1 rolls back the earlier registration and credential writes before
-- application-side meta.changes validation can run.
CREATE TABLE gameplay_identity_credential_enrollment_write_guards (
  ceremony_id TEXT NOT NULL,
  invite_digest_sha256 TEXT NOT NULL,
  issuer TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  credential_id TEXT NOT NULL,
  device_public_key_sha256 TEXT NOT NULL,
  session_epoch INTEGER NOT NULL,
  actor_epoch INTEGER NOT NULL,
  device_key_epoch INTEGER NOT NULL,
  webauthn_challenge_sha256 TEXT NOT NULL,
  device_key_challenge_sha256 TEXT NOT NULL,
  receipt_version TEXT NOT NULL,
  committed_at_ms INTEGER NOT NULL,
  PRIMARY KEY (ceremony_id),
  FOREIGN KEY (ceremony_id, invite_digest_sha256, issuer, actor_id, person_id, device_id,
    credential_id, device_public_key_sha256, session_epoch, actor_epoch, device_key_epoch,
    webauthn_challenge_sha256, device_key_challenge_sha256)
    REFERENCES gameplay_identity_credential_enrollment_receipts(ceremony_id, invite_digest_sha256,
      issuer, actor_id, person_id, device_id, credential_id, device_public_key_sha256,
      session_epoch, actor_epoch, device_key_epoch, webauthn_challenge_sha256,
      device_key_challenge_sha256) ON DELETE RESTRICT
);

CREATE TRIGGER gameplay_identity_credential_enrollment_write_guard_exact
BEFORE INSERT ON gameplay_identity_credential_enrollment_write_guards
WHEN NOT EXISTS (
  SELECT 1 FROM gameplay_identity_credential_enrollment_receipts r
  JOIN gameplay_identity_login_credentials c ON c.credential_id = r.credential_id
    AND c.issuer = r.issuer AND c.actor_id = r.actor_id AND c.person_id = r.person_id
    AND c.device_id = r.device_id
  JOIN gameplay_identity_registration_ceremonies g ON g.ceremony_id = r.ceremony_id
    AND g.invite_digest_sha256 = r.invite_digest_sha256 AND g.issuer = r.issuer
    AND g.actor_id = r.actor_id AND g.device_public_key_sha256 = r.device_public_key_sha256
  JOIN gameplay_identity_registration_invites i ON i.invite_digest_sha256 = r.invite_digest_sha256
  JOIN gameplay_persons p ON p.person_id = r.person_id
  JOIN gameplay_person_registration_requests q ON q.idempotency_key_sha256 = r.invite_digest_sha256
    AND q.person_id = r.person_id AND q.created_at_ms = r.committed_at_ms
  JOIN gameplay_identity_actor_security a ON a.person_id = r.person_id
  JOIN gameplay_identity_devices d ON d.device_id = r.device_id AND d.person_id = r.person_id
  JOIN gameplay_identity_auth_actor_bindings b ON b.issuer = r.issuer AND b.actor_id = r.actor_id
    AND b.person_id = r.person_id
  WHERE r.ceremony_id = NEW.ceremony_id AND r.invite_digest_sha256 = NEW.invite_digest_sha256
    AND r.issuer = NEW.issuer AND r.actor_id = NEW.actor_id AND r.person_id = NEW.person_id
    AND r.device_id = NEW.device_id AND r.credential_id = NEW.credential_id
    AND r.device_public_key_sha256 = NEW.device_public_key_sha256
    AND r.session_epoch = NEW.session_epoch AND r.actor_epoch = NEW.actor_epoch
    AND r.device_key_epoch = NEW.device_key_epoch
    AND r.webauthn_challenge_sha256 = NEW.webauthn_challenge_sha256
    AND r.device_key_challenge_sha256 = NEW.device_key_challenge_sha256
    AND r.receipt_version = NEW.receipt_version AND r.committed_at_ms = NEW.committed_at_ms
    AND c.active = 1 AND c.created_at_ms = NEW.committed_at_ms
    AND g.consumed_at_ms = NEW.committed_at_ms AND g.consumed_person_id = NEW.person_id
    AND g.consumed_device_id = NEW.device_id AND g.credential_id = NEW.credential_id
    AND i.consumed_at_ms = NEW.committed_at_ms AND i.consumed_issuer = NEW.issuer
    AND i.consumed_actor_id = NEW.actor_id AND i.consumed_person_id = NEW.person_id
    AND i.consumed_device_id = NEW.device_id
    AND i.consumed_public_key_sha256 = NEW.device_public_key_sha256
    AND p.created_at_ms = NEW.committed_at_ms
    AND a.session_epoch = NEW.session_epoch AND a.actor_epoch = NEW.actor_epoch
    AND a.revoked_at_ms IS NULL AND d.device_key_epoch = NEW.device_key_epoch
    AND d.revoked_at_ms IS NULL
)
BEGIN SELECT RAISE(ABORT, 'ENROLLMENT_BATCH_INCOMPLETE'); END;

CREATE TRIGGER gameplay_identity_credential_enrollment_write_guard_delete
AFTER INSERT ON gameplay_identity_credential_enrollment_write_guards
BEGIN
  DELETE FROM gameplay_identity_credential_enrollment_write_guards
  WHERE ceremony_id = NEW.ceremony_id;
END;
