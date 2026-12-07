-- Unnumbered, source-only reference schema for future invited registration challenges.
-- Allocate a migration number only in a separately authorized migration plan.
-- Applying this file is not part of this task.
--
-- Each row is private server-owned ceremony state. The canonical identity tuple
-- is the trusted issuer and verified actor_id used by #540; the server binds it
-- to one invite digest and the configured verifier context. No profile fields,
-- raw invite, proof envelope, game key, device key, or player record is stored.
-- expected_challenge_bytes is the exact #539 registration frame issued and
-- retained by trusted server code. Browser-supplied bytes are never authoritative.
--
-- Future server code must conditionally consume this row only after validating
-- the stored frame and matching challenge id, invite digest, configured context,
-- issuer and verified actor. The challenge frame and identity/context are read
-- from this server-owned row; browser-supplied bytes are never authoritative.
--
-- Required integration contract with #540: invite consumption MUST precede
-- challenge consumption in the SAME D1 atomic batch, because this challenge's
-- consume guard reads the already-consumed invite. Compute one trusted
-- consumed_at_ms value once and pass that exact value to both conditional
-- consumes. Any conditional/zero-row failure must abort the transaction before
-- commit. Checking returned row counts is post-commit verification only and
-- cannot roll back a committed D1 batch. Invite and challenge consumption
-- remain independent state transitions; neither may be burned in a separate
-- transaction.
--
-- This schema implements no issuer, verifier, matcher, writer, route or
-- transaction and does not execute or apply database changes.
--
-- Unconsumed rows are deletable only after expiry. The short lifetime bounds
-- ceremony state; successful consumption clears the stored frame and verified
-- identity/context fields, leaving only an opaque replay marker and invite digest.

PRAGMA foreign_keys = ON;

CREATE TABLE gameplay_identity_registration_challenges (
  challenge_id TEXT NOT NULL PRIMARY KEY CHECK (
    length(challenge_id) = 43
    AND challenge_id NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  purpose TEXT NOT NULL CHECK (purpose = 'registration'),
  invite_digest_sha256 TEXT NOT NULL
    REFERENCES gameplay_identity_registration_invites(invite_digest_sha256)
    ON DELETE RESTRICT
    CHECK (
      length(invite_digest_sha256) = 64
      AND invite_digest_sha256 NOT GLOB '*[^0-9a-f]*'
    ),
  expected_issuer TEXT CHECK (
    length(expected_issuer) BETWEEN 1 AND 128
    AND expected_issuer NOT GLOB '*[^A-Za-z0-9._:-]*'
    AND substr(expected_issuer, 1, 1) GLOB '[A-Za-z0-9]'
  ),
  expected_context TEXT CHECK (
    length(expected_context) BETWEEN 1 AND 128
    AND expected_context NOT GLOB '*[^A-Za-z0-9._:-]*'
    AND substr(expected_context, 1, 1) GLOB '[A-Za-z0-9]'
  ),
  expected_actor_id TEXT CHECK (
    length(expected_actor_id) BETWEEN 16 AND 128
    AND expected_actor_id NOT GLOB '*[^A-Za-z0-9_-]*'
  ),
  expected_challenge_bytes BLOB,
  issued_at_ms INTEGER NOT NULL CHECK (
    typeof(issued_at_ms) = 'integer'
    AND issued_at_ms BETWEEN 0 AND 9007199254740991
  ),
  expires_at_ms INTEGER NOT NULL CHECK (
    typeof(expires_at_ms) = 'integer'
    AND expires_at_ms BETWEEN 0 AND 9007199254740991
    AND expires_at_ms > issued_at_ms
    AND expires_at_ms - issued_at_ms <= 300000
  ),
  revoked_at_ms INTEGER CHECK (
    revoked_at_ms IS NULL OR (
      typeof(revoked_at_ms) = 'integer'
      AND revoked_at_ms BETWEEN issued_at_ms AND expires_at_ms
    )
  ),
  consumed_at_ms INTEGER CHECK (
    consumed_at_ms IS NULL OR (
      typeof(consumed_at_ms) = 'integer'
      AND consumed_at_ms >= issued_at_ms
      AND consumed_at_ms < expires_at_ms
    )
  ),
  consumed_receipt_digest TEXT
    REFERENCES gameplay_person_registration_requests(idempotency_key_sha256)
    ON DELETE RESTRICT,
  CHECK (
    (consumed_at_ms IS NULL
      AND consumed_receipt_digest IS NULL
      AND expected_challenge_bytes IS NOT NULL
      AND revoked_at_ms IS NULL)
    OR
    (consumed_at_ms IS NOT NULL
      AND consumed_receipt_digest = invite_digest_sha256
      AND expected_issuer IS NULL
      AND expected_context IS NULL
      AND expected_actor_id IS NULL
      AND expected_challenge_bytes IS NULL
      AND revoked_at_ms IS NULL)
    OR
    (consumed_at_ms IS NULL
      AND consumed_receipt_digest IS NULL
      AND expected_challenge_bytes IS NOT NULL
      AND revoked_at_ms IS NOT NULL)
  ),
  CHECK (
    (expected_issuer IS NOT NULL
      AND expected_context IS NOT NULL
      AND expected_actor_id IS NOT NULL)
    OR (consumed_at_ms IS NOT NULL
      AND expected_issuer IS NULL
      AND expected_context IS NULL
      AND expected_actor_id IS NULL)
  ),
  CHECK (
    expected_challenge_bytes IS NULL
    OR (
      typeof(expected_challenge_bytes) = 'blob'
      AND length(expected_challenge_bytes) = 101
      AND substr(expected_challenge_bytes, 1, 37) =
        X'504f4c454d494100494e56495445442d47414d452d4b45592d4348414c4c454e4745000101'
      AND substr(expected_challenge_bytes, 70, 32) <> zeroblob(32)
    )
  )
);

CREATE INDEX gameplay_identity_registration_challenge_expiry
  ON gameplay_identity_registration_challenges(expires_at_ms);

-- Reject replacement writes; a challenge id can be issued only once.
CREATE TRIGGER gameplay_identity_registration_challenge_no_replace
BEFORE INSERT ON gameplay_identity_registration_challenges
WHEN EXISTS (
  SELECT 1
  FROM gameplay_identity_registration_challenges
  WHERE challenge_id = NEW.challenge_id
)
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_REGISTRATION_CHALLENGE_ALREADY_ISSUED');
END;

-- New challenges start live, unused, unrevoked and with exact server bytes.
CREATE TRIGGER gameplay_identity_registration_challenge_initial_state
BEFORE INSERT ON gameplay_identity_registration_challenges
WHEN NEW.expected_challenge_bytes IS NULL
  OR NEW.revoked_at_ms IS NOT NULL
  OR NEW.consumed_at_ms IS NOT NULL
  OR NEW.consumed_receipt_digest IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_REGISTRATION_CHALLENGE_MUST_START_LIVE');
END;

-- Issuance identity/context and expiry are immutable. The frame and identity
-- context can only be cleared by the one-way successful consume transition.
CREATE TRIGGER gameplay_identity_registration_challenge_immutable_fields
BEFORE UPDATE ON gameplay_identity_registration_challenges
WHEN NEW.challenge_id IS NOT OLD.challenge_id
  OR NEW.purpose IS NOT OLD.purpose
  OR NEW.invite_digest_sha256 IS NOT OLD.invite_digest_sha256
  OR (
    NEW.expected_actor_id IS NOT OLD.expected_actor_id
    AND NOT (OLD.expected_actor_id IS NOT NULL AND NEW.expected_actor_id IS NULL
      AND NEW.consumed_at_ms IS NOT NULL)
  )
  OR (
    NEW.expected_issuer IS NOT OLD.expected_issuer
    AND NOT (OLD.expected_issuer IS NOT NULL AND NEW.expected_issuer IS NULL
      AND NEW.consumed_at_ms IS NOT NULL)
  )
  OR (
    NEW.expected_context IS NOT OLD.expected_context
    AND NOT (OLD.expected_context IS NOT NULL AND NEW.expected_context IS NULL
      AND NEW.consumed_at_ms IS NOT NULL)
  )
  OR NEW.issued_at_ms IS NOT OLD.issued_at_ms
  OR NEW.expires_at_ms IS NOT OLD.expires_at_ms
  OR (
    NEW.expected_challenge_bytes IS NOT OLD.expected_challenge_bytes
    AND NOT (
      OLD.expected_challenge_bytes IS NOT NULL
      AND NEW.expected_challenge_bytes IS NULL
      AND NEW.consumed_at_ms IS NOT NULL
    )
  )
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_REGISTRATION_CHALLENGE_CONTEXT_IMMUTABLE');
END;

-- A consumed or revoked challenge cannot be changed or reactivated.
CREATE TRIGGER gameplay_identity_registration_challenge_terminal_state
BEFORE UPDATE ON gameplay_identity_registration_challenges
WHEN OLD.consumed_at_ms IS NOT NULL
  OR OLD.revoked_at_ms IS NOT NULL
  OR (NEW.consumed_at_ms IS NOT NULL AND NEW.revoked_at_ms IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_REGISTRATION_CHALLENGE_STATE_IMMUTABLE');
END;

-- Consumption is valid only for the same eligible invite and the canonical
-- identity already committed by #540, with the matching registration receipt.
-- Future code must execute this conditional update in the shared D1 batch.
CREATE TRIGGER gameplay_identity_registration_challenge_consume_guard
BEFORE UPDATE ON gameplay_identity_registration_challenges
WHEN OLD.consumed_at_ms IS NULL
  AND NEW.consumed_at_ms IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM gameplay_identity_registration_invites i
    JOIN gameplay_person_registration_requests r
      ON r.idempotency_key_sha256 = NEW.consumed_receipt_digest
    JOIN gameplay_identity_auth_actor_bindings b
      ON b.issuer = OLD.expected_issuer
     AND b.actor_id = OLD.expected_actor_id
    WHERE i.invite_digest_sha256 = OLD.invite_digest_sha256
      AND i.revoked_at_ms IS NULL
      AND i.consumed_at_ms IS NOT NULL
      AND i.consumed_issuer = OLD.expected_issuer
      AND i.consumed_actor_id = OLD.expected_actor_id
      AND i.consumed_person_id = b.person_id
      AND r.person_id = b.person_id
      AND i.consumed_at_ms = NEW.consumed_at_ms
      AND NEW.consumed_receipt_digest = OLD.invite_digest_sha256
  )
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_REGISTRATION_CHALLENGE_CONTEXT_MISMATCH');
END;

-- Expired, unconsumed ceremony state may be purged. Live and consumed rows are
-- retained so an active challenge cannot be discarded and a used id cannot replay.
CREATE TRIGGER gameplay_identity_registration_challenge_no_live_delete
BEFORE DELETE ON gameplay_identity_registration_challenges
WHEN OLD.expires_at_ms > (unixepoch('now') * 1000)
  OR OLD.consumed_at_ms IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'IDENTITY_REGISTRATION_CHALLENGE_NOT_PURGEABLE');
END;
