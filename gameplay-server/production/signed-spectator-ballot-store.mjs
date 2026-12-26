import { createK1RequestVerifier } from "./k1-request-auth.mjs";
import { createSessionEffectStore } from "./session-effect-store.mjs";
import { createCastVoteRoute } from "./cast-vote-route.mjs";

const BATTLE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const MAX_SAFE_MS = Number.MAX_SAFE_INTEGER;

// Same saved pilot result for each fighter and the admitted viewer who voted.
async function readChatResult(db, actorId) {
  // This read-only projection belongs to the bound-pair pilot. Other deployments
  // may not have the pair table and keep the existing directory response.
  const pilot = await db.prepare(
    "SELECT COUNT(*) AS present FROM sqlite_schema WHERE type='table' AND name IN ('gameplay_owner_battle_pair','gameplay_chat_battle_creates')"
  ).bind().first();
  if (pilot?.present !== 2) return null;
  return await db.prepare(`
    SELECT b.battle_id AS battleId,
      CASE winner.person_id WHEN owner.a_person THEN owner.a_display_name ELSE owner.b_display_name END AS winnerName,
      CASE d.final_choice WHEN 'A' THEN d.count_a ELSE d.count_b END AS winnerVotes,
      CASE d.final_choice WHEN 'A' THEN d.count_b ELSE d.count_a END AS otherVotes
    FROM gameplay_closed_draw_recognition r
    JOIN gameplay_battles b ON b.battle_id=r.battle_id AND b.version=r.battle_version
    JOIN gameplay_chat_battle_creates chat ON chat.battle_id=b.battle_id
    JOIN gameplay_social_vote_deadlines d ON d.vote_id=r.vote_id AND d.status='closed'
    JOIN gameplay_battle_persons a ON a.battle_id=b.battle_id AND a.side='A'
    JOIN gameplay_battle_persons z ON z.battle_id=b.battle_id AND z.side='B'
    JOIN gameplay_battle_persons winner ON winner.battle_id=b.battle_id AND winner.side=d.final_choice
    JOIN gameplay_owner_battle_pair owner ON owner.singleton=1 AND
      ((owner.a_person=a.person_id AND owner.b_person=z.person_id) OR
       (owner.a_person=z.person_id AND owner.b_person=a.person_id))
    WHERE (?1 IN (a.person_id,z.person_id) OR EXISTS (
      SELECT 1 FROM gameplay_battle_spectator_capabilities c
      JOIN gameplay_social_ballots ballot ON ballot.vote_id=r.vote_id AND ballot.person_id=c.person_id
      WHERE c.battle_id=b.battle_id AND c.person_id=?1 AND c.status='active'
    ))
    ORDER BY d.closed_at_ms DESC,b.battle_id DESC LIMIT 1
  `).bind(actorId).first();
}

// This optional scope is configured only by the isolated ordinary owner.
const ordinaryBattleClause = (ordinaryOnly,npcOnlyTypedVotes=false) => ordinaryOnly
  ? " AND EXISTS (SELECT 1 FROM ordinary_draft_battle_scope ordinary_scope WHERE ordinary_scope.battle_id=v.battle_id)" +
    (npcOnlyTypedVotes ? " AND (SELECT COUNT(*) FROM gameplay_battle_persons pair WHERE pair.battle_id=v.battle_id)=2" : "") : "";
const ordinaryViewerClause = ordinaryOnly => ordinaryOnly
  ? " AND EXISTS (SELECT 1 FROM ordinary_draft_profile_admission ordinary_viewer WHERE ordinary_viewer.person_id=c.person_id)" : "";
const openSpectatorVoteFrom = (requireVoteWindow,ordinaryOnly=false,npcOnlyTypedVotes=false) => `FROM gameplay_social_votes AS v
${requireVoteWindow ? "JOIN gameplay_social_vote_deadlines AS d ON d.vote_id = v.vote_id" : ""}
JOIN gameplay_battles AS b
  ON b.battle_id = v.battle_id
JOIN gameplay_battle_spectator_capabilities AS c
  ON c.battle_id = v.battle_id
WHERE v.status = 'open'
  AND b.phase = 'revealed'
  AND ${requireVoteWindow ? "d.status = 'open' AND d.deadline_at_ms > ?" :
    "json_type(b.state_json, '$.deadlineAt') = 'integer' AND CAST(json_extract(b.state_json, '$.deadlineAt') AS INTEGER) > ?"}
  AND c.person_id = ?
  AND c.status = 'active'
  ${ordinaryBattleClause(ordinaryOnly,npcOnlyTypedVotes)}
  ${ordinaryViewerClause(ordinaryOnly)}
  AND NOT EXISTS (
    SELECT 1
    FROM gameplay_battle_persons AS participant
    WHERE participant.battle_id = v.battle_id
      AND participant.person_id = c.person_id
  )
`;

const eligibleVoteFrom = (requireVoteWindow,ordinaryOnly=false,npcOnlyTypedVotes=false) => `${openSpectatorVoteFrom(requireVoteWindow,ordinaryOnly,npcOnlyTypedVotes)}
  AND v.battle_id = ?
  AND NOT EXISTS (
    SELECT 1
    FROM gameplay_social_ballots AS existing
    WHERE existing.vote_id = v.vote_id
      AND existing.person_id = c.person_id
  )
`;

const drawViewerGrantFrom = `FROM gameplay_social_votes AS v
JOIN gameplay_social_vote_deadlines AS d ON d.vote_id = v.vote_id
JOIN gameplay_battles AS b ON b.battle_id = v.battle_id
WHERE v.status = 'open'
  AND v.trigger_reason = 'DRAW'
  AND b.phase = 'revealed'
  AND d.status = 'open'
  AND d.deadline_at_ms > ?
  AND NOT EXISTS (
    SELECT 1 FROM gameplay_battle_persons AS participant
    WHERE participant.battle_id = v.battle_id
      AND participant.person_id = ?
  )
  AND NOT EXISTS (
    SELECT 1 FROM gameplay_battle_spectator_capabilities AS existing
    WHERE existing.battle_id = v.battle_id
      AND existing.person_id = ?
  )
`;

function toHex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Grant the verified viewer a private, battle-scoped spectator capability for an open draw. */
async function admitSignedDrawViewer(db, { actorId, nowMs, battleId = null, cryptoProvider, ordinaryOnly=false,npcOnlyTypedVotes=false }) {
  if (typeof actorId !== "string" || !Number.isSafeInteger(nowMs) || nowMs < 0
      || !cryptoProvider?.subtle || typeof cryptoProvider.getRandomValues !== "function") return;

  if(ordinaryOnly && !(await db.prepare("SELECT 1 AS present FROM ordinary_draft_profile_admission WHERE person_id=?").bind(actorId).first())?.present)return;
  const onlyBattle = battleId === null ? "" : " AND v.battle_id = ?";
  const limit = battleId === null ? " LIMIT 2" : " LIMIT 1";
  const bindings = battleId === null ? [nowMs, actorId, actorId] : [nowMs, actorId, actorId, battleId];
  const candidates = await db.prepare(`SELECT v.battle_id AS battleId ${drawViewerGrantFrom}${ordinaryBattleClause(ordinaryOnly,npcOnlyTypedVotes)}${onlyBattle}
    ORDER BY v.battle_id${limit}`).bind(...bindings).all();

  for (const candidate of candidates.results || []) {
    const secret = cryptoProvider.getRandomValues(new Uint8Array(32));
    const digest = new Uint8Array(await cryptoProvider.subtle.digest("SHA-256", secret));
    const tokenHash = toHex(digest);
    await db.prepare(`
      INSERT OR IGNORE INTO gameplay_battle_spectator_capabilities
        (battle_id,person_id,token_sha256,created_at_ms,status,generation)
      SELECT ?,?,?,?,'active',1
      WHERE EXISTS (
        SELECT 1 FROM gameplay_social_votes AS v
        JOIN gameplay_social_vote_deadlines AS d ON d.vote_id = v.vote_id
        JOIN gameplay_battles AS b ON b.battle_id = v.battle_id
        WHERE v.battle_id = ? AND v.status = 'open' AND v.trigger_reason = 'DRAW'
          AND b.phase = 'revealed' AND d.status = 'open' AND d.deadline_at_ms > ?
          ${ordinaryBattleClause(ordinaryOnly,npcOnlyTypedVotes)}
      )
        ${ordinaryOnly?"AND EXISTS (SELECT 1 FROM ordinary_draft_profile_admission WHERE person_id=?)":""}
        AND NOT EXISTS (
          SELECT 1 FROM gameplay_battle_persons AS participant
          WHERE participant.battle_id = ? AND participant.person_id = ?
        )
        AND NOT EXISTS (
          SELECT 1 FROM gameplay_battle_spectator_capabilities AS existing
          WHERE existing.battle_id = ? AND existing.person_id = ?
        )
    `).bind(candidate.battleId, actorId, tokenHash, nowMs,
      candidate.battleId, nowMs, ...(ordinaryOnly?[actorId]:[]), candidate.battleId, actorId, candidate.battleId, actorId).run();
  }
}

const insertCanonicalBallotSql = (requireVoteWindow,ordinaryOnly=false,npcOnlyTypedVotes=false) => `
INSERT INTO gameplay_social_ballots
  (vote_id, person_id, choice, capability_token_sha256, capability_generation, cast_at_ms)
SELECT
  v.vote_id,
  c.person_id,
  ?,
  c.token_sha256,
  c.generation,
  ?
${eligibleVoteFrom(requireVoteWindow,ordinaryOnly,npcOnlyTypedVotes)}`;
// Reuse the exact native eligibility/insert in an explicitly composed ordinary fixture.
export const ordinaryFixtureNativeBallotSql=()=>insertCanonicalBallotSql(true,true);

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
export async function readSpectatorVoteEligibility(db, { battleId, actorId, nowMs, requireVoteWindow = false, ordinaryOnly=false,npcOnlyTypedVotes=false } = {}) {
  if (typeof battleId !== "string" || !BATTLE_ID_RE.test(battleId)
      || typeof actorId !== "string" || actorId.length < 1 || actorId.length > 64
      || !Number.isSafeInteger(nowMs) || nowMs < 0) return false;
  const row = await db.prepare(`SELECT 1 AS eligible ${eligibleVoteFrom(requireVoteWindow,ordinaryOnly,npcOnlyTypedVotes)} LIMIT 1`)
    .bind(nowMs, actorId, battleId).first();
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
  requireVoteWindow = false, ordinaryOnly=false,npcOnlyTypedVotes=false,prepareOrdinaryViewerEffect=null,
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
      const prepared=ordinaryOnly&&requireVoteWindow&&typeof prepareOrdinaryViewerEffect==="function"
        ? await prepareOrdinaryViewerEffect({personId:verifiedRequest.actorId,battleId,choice}):null;
      if(ordinaryOnly&&requireVoteWindow&&typeof prepareOrdinaryViewerEffect==="function"&&typeof prepared!=="function")return rejected();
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

          if(prepared)return prepared(trustedNowMs);
          return db.prepare(insertCanonicalBallotSql(requireVoteWindow,ordinaryOnly,npcOnlyTypedVotes)).bind(
            choice,
            trustedNowMs,
            trustedNowMs,
            personId,
            battleId,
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
    now = () => Date.now(), cryptoProvider = globalThis.crypto, requireVoteWindow = false,
    readOrdinaryViewerResult = null, readOrdinaryViewerNames = null, readOrdinaryViewerDialogue = null, readOrdinaryEventHistory=null, ordinaryOnly=false,npcOnlyTypedVotes=false } = options;
  const voteTransaction = createSignedSpectatorBallotStore(options);
  function verifyProof(request, { expectedMethod, expectedPath }) {
    const seam = {
      expectedDestinationOrigin, expectedMethod, expectedPath, approvedSettings, now,
    };
    const { resolveTrustedSession } = createSessionEffectStore({
      ...seam, db, createK1Verifier: input => createK1RequestVerifier({ ...input, cryptoProvider }),
    });
    return createK1RequestVerifier({ ...seam, resolveTrustedSession, cryptoProvider })(request);
  }

  const cast = createCastVoteRoute({ expectedDestinationOrigin, voteTransaction, cryptoProvider, verifyProof });
  return async function handleSignedVote(request) {
    if (request.method !== "GET") return cast(request);
    const headers = { "Cache-Control": "no-store" };
    const url = new URL(request.url);
    const directory = url.pathname === "/v1/battles" && url.search === "?scope=public";
    const battlePath = /^\/v1\/battles\/([a-f0-9-]{36})(\/votes)?$/u.exec(url.pathname);
    const battleId = battlePath?.[1];
    if (url.origin !== expectedDestinationOrigin ||
        (!directory && (!battleId || url.search || !BATTLE_ID_RE.test(battleId))) ||
        request.headers.has("cookie") || request.headers.has("authorization")) {
      return new Response(null, { status: 401, headers });
    }
    const verification = await verifyProof(request, { expectedMethod: "GET", expectedPath: url.pathname + url.search });
    if (verification?.ok !== true || verification.verifiedRequest?.method !== "GET") {
      return new Response(null, { status: 401, headers });
    }
    const actorId = verification.verifiedRequest.actorId;
    const nowMs = now();
    if (!Number.isSafeInteger(nowMs) || nowMs < 0) return new Response(null, { status: 503, headers });
    if (requireVoteWindow) {
      await admitSignedDrawViewer(db, { actorId, nowMs, battleId: directory ? null : battleId, cryptoProvider,ordinaryOnly,npcOnlyTypedVotes });
    }
    if (directory) {
      // Only open draw ballots for this verified viewer and existing authorized spectators.
      // Never enumerate the general battle table.
      const found = await db.prepare(`SELECT v.battle_id AS battleId,v.vote_id AS voteId ${openSpectatorVoteFrom(requireVoteWindow,ordinaryOnly,npcOnlyTypedVotes)}
        ORDER BY v.battle_id LIMIT 2`).bind(nowMs, actorId).all();
      const battles = await Promise.all(found.results.map(async row => {
        const projected={battleId:row.battleId,phase:"revealed"};
        if(ordinaryOnly&&typeof readOrdinaryViewerDialogue==="function"&&typeof readOrdinaryViewerNames==="function"){
          const names=await readOrdinaryViewerNames(actorId,row.battleId);
          return {...projected,participantNames:names||{A:"Сторона А",B:"Сторона Б"},voteStatus:"open",voteId:row.voteId};
        }
        return projected;
      }));
      // Explicit ordinary draft adapter only. It owns this projection when
      // supplied; never fall back to an old pilot result for ordinary mode.
      // The same verified person is passed, never a client-supplied identity.
      const chatResult = requireVoteWindow && !battles.length
        ? (typeof readOrdinaryViewerResult === "function" ? await readOrdinaryViewerResult(actorId) : ordinaryOnly?null:await readChatResult(db, actorId)) : null;
      const ordinaryHistory=ordinaryOnly&&typeof readOrdinaryEventHistory==="function"
        ? await readOrdinaryEventHistory(actorId):null;
      return Response.json({battles,...(chatResult?{chatResult}:{}),...(Array.isArray(ordinaryHistory)?{ordinaryHistory}:{})},{headers});
    }
    const eligible = await readSpectatorVoteEligibility(db, { battleId, actorId, nowMs, requireVoteWindow,ordinaryOnly,npcOnlyTypedVotes });
    if (battlePath[2]) return Response.json({ eligible }, { headers });
    const row = await db.prepare(`SELECT v.vote_id AS voteId,
      (SELECT choice FROM gameplay_social_ballots
       WHERE vote_id = v.vote_id AND person_id = c.person_id) AS myBallot
      ${openSpectatorVoteFrom(requireVoteWindow,ordinaryOnly,npcOnlyTypedVotes)} AND v.battle_id = ? LIMIT 1`).bind(nowMs, actorId, battleId).first();
    if (!row) return Response.json({ error: "NOT_FOUND" }, { status: 404, headers });
    const vote = { status: "open", eligible };
    if (row.myBallot === "A" || row.myBallot === "B") {
      vote.myBallot = row.myBallot;
      vote.eligible = false;
    }
    const participantNames = typeof readOrdinaryViewerNames === "function"
      ? await readOrdinaryViewerNames(actorId,battleId) : null;
    const dialogue=ordinaryOnly&&typeof readOrdinaryViewerDialogue==="function"
      ? await readOrdinaryViewerDialogue(actorId,battleId):null;
    return Response.json({ battleId, phase: "revealed",
      participantNames: participantNames || { A: "Сторона А", B: "Сторона Б" }, vote,
      ...(ordinaryOnly&&typeof readOrdinaryViewerDialogue==="function"?{voteId:row.voteId}:{}),
      ...(dialogue?{dialogue}:{}) }, { headers });
  };
}
