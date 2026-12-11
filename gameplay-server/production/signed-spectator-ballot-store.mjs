import { createK1RequestVerifier } from "./k1-request-auth.mjs";
import { createSessionEffectStore } from "./session-effect-store.mjs";
import { createCastVoteRoute } from "./cast-vote-route.mjs";

const BATTLE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const MAX_SAFE_MS = Number.MAX_SAFE_INTEGER;

const ELIGIBLE_VOTE_FROM = `FROM gameplay_social_votes AS v
JOIN gameplay_battles AS b
  ON b.battle_id = v.battle_id
JOIN gameplay_battle_spectator_capabilities AS c
  ON c.battle_id = v.battle_id
WHERE v.battle_id = ?
  AND v.status = 'open'
  AND b.phase = 'revealed'
  AND json_type(b.state_json, '$.deadlineAt') = 'integer'
  AND CAST(json_extract(b.state_json, '$.deadlineAt') AS INTEGER) > ?
  AND c.person_id = ?
  AND c.status = 'active'
  AND NOT EXISTS (
    SELECT 1
    FROM gameplay_battle_persons AS participant
    WHERE participant.battle_id = v.battle_id
      AND participant.person_id = c.person_id
  )
  AND NOT EXISTS (
    SELECT 1
    FROM gameplay_social_ballots AS existing
    WHERE existing.vote_id = v.vote_id
      AND existing.person_id = c.person_id
  )
`;

const INSERT_CANONICAL_BALLOT_SQL = `
INSERT INTO gameplay_social_ballots
  (vote_id, person_id, choice, capability_token_sha256, capability_generation, cast_at_ms)
SELECT
  v.vote_id,
  c.person_id,
  ?,
  c.token_sha256,
  c.generation,
  ?
${ELIGIBLE_VOTE_FROM}`;

const PROOF_FIELDS = Object.freeze([
  "scheme",
  "sessionId",
  "actorId",
  "sessionEpoch",
  "actorEpoch",
  "deviceKeyEpoch",
  "method",
  "path",
  "destinationOrigin",
  "nonce",
  "timestampMs",
  "bodySha256",
]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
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

function matchesVerifiedRequest(routeProof, transactionProof, path, origin) {
  if (!isRecord(routeProof) || !isRecord(transactionProof)) return false;
  return PROOF_FIELDS.every(field =>
    Object.hasOwn(routeProof, field)
      && Object.hasOwn(transactionProof, field)
      && routeProof[field] === transactionProof[field])
    && transactionProof.scheme === "K1-SIG-V1"
    && transactionProof.method === "POST"
    && transactionProof.path === path
    && transactionProof.destinationOrigin === origin
    && typeof transactionProof.actorId === "string"
    && transactionProof.actorId.length > 0
    && transactionProof.actorId.length <= 64;
}

function rejected() {
  return Object.freeze({ outcome: "rejected", code: "COMMIT_REJECTED" });
}

/** Read-only hint for an already verified server-side identity. The write rechecks it atomically. */
export async function readSpectatorVoteEligibility(db, { battleId, actorId, nowMs } = {}) {
  if (typeof battleId !== "string" || !BATTLE_ID_RE.test(battleId)
      || typeof actorId !== "string" || actorId.length < 1 || actorId.length > 64
      || !Number.isSafeInteger(nowMs) || nowMs < 0) return false;
  const row = await db.prepare(`SELECT 1 AS eligible ${ELIGIBLE_VOTE_FROM} LIMIT 1`)
    .bind(battleId, nowMs, actorId).first();
  return row?.eligible === 1;
}

/**
 * Build the source-only transaction used by the existing signed vote route.
 * The K1 session store consumes the nonce, rechecks the current identity
 * state, applies this one prepared INSERT and verifies its one-row effect in
 * the same D1 batch. The INSERT targets the canonical ballot table directly:
 * inserting into gameplay_cast_social_vote would execute its INSTEAD OF
 * trigger but report zero changes to the outer statement and fail that guard.
 *
 * Replays are intentionally not synthesized. K1 retries require a fresh
 * nonce, and this route has no clientOperationId/commandId contract. The
 * canonical ballot is immutable, so an existing ballot is rejected without
 * overwrite.
 */
export function createSignedSpectatorBallotStore({
  db,
  expectedDestinationOrigin,
  approvedSettings,
  now = () => Date.now(),
  cryptoProvider = globalThis.crypto,
} = {}) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new TypeError("The authoritative D1 database is required");
  }
  if (!isCanonicalHttpsOrigin(expectedDestinationOrigin)) {
    throw new TypeError("A canonical HTTPS destination origin is required");
  }
  if (!isRecord(approvedSettings)
      || !Number.isSafeInteger(approvedSettings.maxClockSkewMs)
      || approvedSettings.maxClockSkewMs <= 0
      || !Number.isSafeInteger(approvedSettings.maxBodyBytes)
      || approvedSettings.maxBodyBytes <= 0) {
    throw new TypeError("Approved bounded K1 settings are required");
  }
  if (typeof now !== "function") throw new TypeError("A trusted server clock is required");
  if (!cryptoProvider?.subtle) throw new TypeError("Web Crypto is required");

  const settings = Object.freeze({
    maxClockSkewMs: approvedSettings.maxClockSkewMs,
    maxBodyBytes: approvedSettings.maxBodyBytes,
  });

  async function castVote({ request, battleId, choice, verifiedRequest } = {}) {
    if (!request || typeof request.clone !== "function"
        || typeof battleId !== "string" || !BATTLE_ID_RE.test(battleId)
        || (choice !== "A" && choice !== "B")
        || !isRecord(verifiedRequest)) {
      return rejected();
    }

    const path = "/v1/battles/" + battleId + "/votes";
    const sessionEffects = createSessionEffectStore({
      db,
      createK1Verifier: config => createK1RequestVerifier({
        ...config,
        cryptoProvider,
      }),
      expectedDestinationOrigin,
      expectedMethod: "POST",
      expectedPath: path,
      approvedSettings: settings,
      now,
    });

    let applied;
    try {
      applied = await sessionEffects.applySignedRequest({
        request,
        composeTrustedEffect: ({ personId, verifiedRequest: transactionProof } = {}) => {
          if (typeof personId !== "string"
              || personId !== transactionProof?.actorId
              || !matchesVerifiedRequest(verifiedRequest, transactionProof, path, expectedDestinationOrigin)) {
            return null;
          }

          const trustedNowMs = now();
          if (!Number.isSafeInteger(trustedNowMs)
              || trustedNowMs < 0
              || trustedNowMs > MAX_SAFE_MS) {
            return null;
          }

          return db.prepare(INSERT_CANONICAL_BALLOT_SQL).bind(
            choice,
            trustedNowMs,
            battleId,
            trustedNowMs,
            personId,
          );
        },
      });
    } catch {
      return rejected();
    }

    if (applied?.ok !== true
        || applied.effectApplied !== true
        || applied.nonceConsumed !== true) {
      return rejected();
    }

    return Object.freeze({ outcome: "committed", choice });
  }

  return Object.freeze({ castVote });
}

/** Compose the existing route and transaction using the same trusted database. */
export function createSignedSpectatorVoteHandler(options) {
  const { db, expectedDestinationOrigin, approvedSettings,
    now = () => Date.now(), cryptoProvider = globalThis.crypto } = options;
  const voteTransaction = createSignedSpectatorBallotStore(options);
  return createCastVoteRoute({
    expectedDestinationOrigin, voteTransaction, cryptoProvider,
    verifyProof(request, { expectedMethod, expectedPath }) {
      const seam = {
        expectedDestinationOrigin, expectedMethod, expectedPath, approvedSettings, now,
      };
      const { resolveTrustedSession } = createSessionEffectStore({
        ...seam, db, createK1Verifier: input => createK1RequestVerifier({ ...input, cryptoProvider }),
      });
      return createK1RequestVerifier({ ...seam, resolveTrustedSession, cryptoProvider })(request);
    },
  });
}
