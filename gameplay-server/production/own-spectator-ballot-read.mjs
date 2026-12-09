import { createK1RequestVerifier } from "./k1-request-auth.mjs";
import { createSessionEffectStore } from "./session-effect-store.mjs";

const BATTLE_PATH = /^\/v1\/battles\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/u;
const SIGNATURE_SCHEME = "K1-SIG-V1";
const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{16,128}$/u;
const UNCONFIRMED = Object.freeze({ status: "unconfirmed" });

const READ_OWN_BALLOT_SQL = [
  "SELECT ballot.choice",
  "FROM gameplay_battles AS battle",
  "JOIN gameplay_social_votes AS vote",
  "  ON vote.battle_id = battle.battle_id",
  "JOIN gameplay_battle_spectator_capabilities AS access",
  "  ON access.battle_id = vote.battle_id",
  "JOIN gameplay_social_ballots AS ballot",
  "  ON ballot.vote_id = vote.vote_id",
  " AND ballot.person_id = access.person_id",
  "WHERE battle.battle_id = ?",
  "  AND battle.phase = 'revealed'",
  "  AND vote.status = 'open'",
  "  AND access.person_id = ?",
  "  AND access.status = 'active'",
  "  AND NOT EXISTS (",
  "    SELECT 1 FROM gameplay_battle_persons AS participant",
  "    WHERE participant.battle_id = battle.battle_id",
  "      AND participant.person_id = access.person_id",
  "  )",
  "LIMIT 1",
].join("\n");

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isSafeIdentity(value) {
  return typeof value === "string"
    && value.length > 0
    && value.length <= 64
    && value.trim() === value
    && !/[\u0000-\u001f\u007f]/u.test(value);
}

function isCanonicalHttpsOrigin(value) {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:"
      && url.origin === value
      && url.username === ""
      && url.password === "";
  } catch {
    return false;
  }
}

function isBoundedSettings(value) {
  return isRecord(value)
    && Number.isSafeInteger(value.maxClockSkewMs)
    && value.maxClockSkewMs > 0
    && Number.isSafeInteger(value.maxBodyBytes)
    && value.maxBodyBytes > 0;
}

function verifiedForBattle(result, path, origin) {
  if (!isRecord(result) || result.ok !== true || !isRecord(result.verifiedRequest)) return false;
  const proof = result.verifiedRequest;
  return proof.scheme === SIGNATURE_SCHEME
    && proof.method === "GET"
    && proof.path === path
    && proof.destinationOrigin === origin
    && typeof proof.sessionId === "string"
    && SESSION_ID_PATTERN.test(proof.sessionId)
    && isSafeIdentity(proof.actorId);
}

/**
 * Create a read-only projection helper for GET /v1/battles/{battleId}.
 *
 * Identity comes only from the existing signed K1 verifier and its current
 * trusted-session resolver. The database read then rechecks that the same
 * server person has active spectator access to this exact battle and has a
 * canonical ballot in its still-open social vote. No request field can select
 * a person, ballot, vote, or choice.
 */
export function createOwnSpectatorBallotRead({
  db,
  expectedDestinationOrigin,
  approvedSettings,
  now = () => Date.now(),
  cryptoProvider = globalThis.crypto,
} = {}) {
  if (!isRecord(db) || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new TypeError("The existing gameplay D1 binding is required");
  }
  if (!isCanonicalHttpsOrigin(expectedDestinationOrigin)) {
    throw new TypeError("A canonical HTTPS destination origin is required");
  }
  if (!isBoundedSettings(approvedSettings)) {
    throw new TypeError("Approved bounded K1 settings are required");
  }
  if (typeof now !== "function") throw new TypeError("A trusted server clock is required");
  if (!cryptoProvider?.subtle
      || typeof cryptoProvider.subtle.digest !== "function"
      || typeof cryptoProvider.subtle.importKey !== "function"
      || typeof cryptoProvider.subtle.verify !== "function") {
    throw new TypeError("Web Crypto signature verification is required");
  }

  return async function readOwnSpectatorBallot(request) {
    if (!request || typeof request.url !== "string" || !request.headers
        || typeof request.headers.has !== "function"
        || request.method !== "GET"
        || request.headers.has("cookie")) {
      return UNCONFIRMED;
    }

    let url;
    try {
      url = new URL(request.url);
    } catch {
      return UNCONFIRMED;
    }
    const match = BATTLE_PATH.exec(url.pathname);
    if (!match || url.search !== "" || url.origin !== expectedDestinationOrigin) {
      return UNCONFIRMED;
    }

    const battleId = match[1];
    const path = url.pathname;
    const sessionStore = createSessionEffectStore({
      db,
      createK1Verifier: config => createK1RequestVerifier({
        ...config,
        cryptoProvider,
      }),
      expectedDestinationOrigin,
      expectedMethod: "GET",
      expectedPath: path,
      approvedSettings,
      now,
    });
    const verifyRequest = createK1RequestVerifier({
      expectedDestinationOrigin,
      expectedMethod: "GET",
      expectedPath: path,
      approvedSettings,
      resolveTrustedSession: sessionStore.resolveTrustedSession,
      now,
      cryptoProvider,
    });

    try {
      const verification = await verifyRequest(request);
      if (!verifiedForBattle(verification, path, expectedDestinationOrigin)) {
        return UNCONFIRMED;
      }

      const row = await db.prepare(READ_OWN_BALLOT_SQL)
        .bind(battleId, verification.verifiedRequest.actorId)
        .first();
      if (!row || (row.choice !== "A" && row.choice !== "B")) return UNCONFIRMED;
      return Object.freeze({ status: "confirmed", choice: row.choice });
    } catch {
      return UNCONFIRMED;
    }
  };
}
