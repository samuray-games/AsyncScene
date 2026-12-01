// TEST-ONLY self-contained mock for K2 cross-route vote privacy verification.
// No dependency on gameplay-server/, AsyncScene/, or any external service.
// Never deployed; runs only on 127.0.0.1 in isolated test.
//
// Routes:
//   GET  /v1/battles/:id          — spectator projection (K2 §3) or participant projection (K1 §5)
//   GET  /v1/battles/:id/votes    — actual PR #461 legacy tally read (active cap)
//   POST /v1/battles/:id/votes    — ballot submission (Chat05A, capability-gated)
//   POST /__seed__/:action        — test setup (never accessible in production)
//
// Policy references: K2 §1.1 eight states, §3 spectator projection, §4 eligibility;
// PR #461 gameplay-server/src/worker.js legacy GET/POST /votes behavior.
// POLICY_BOUNDARY_UNRESOLVED: product remedy remains undecided; see README.md

import http from "node:http";
import { randomUUID } from "node:crypto";

// K2 §3 — coarse spectator phase derived from §1.1 state
function spectatorPhase(b) {
  if (b.phase === "expired") return "expired";
  if (b.phase === "final") return "final";
  if (["created", "waiting", "committed"].includes(b.phase)) return "waiting";
  return "revealed"; // K1 "revealed" → spectator "revealed"
}

// K2 §1.1 — vote.status from battle state
function voteStatus(b) {
  if (!["DRAW", "AUTHORED_TEXT", "BOTH"].includes(b.socialVoteTrigger)) return "none";
  if (!b.voteLifecycle || b.voteLifecycle === "none") return "none"; // sidecar not created
  if (b.voteLifecycle === "open") return "open";
  return "closed"; // closed_pending or final (05C consumed)
}

// K2 §3 — per-viewer ETag; must differ across voters and eligible states
function etagFor(projVersion, eligible, myBallot) {
  return `"${projVersion}:${eligible ? "1" : "0"}:${myBallot ?? ""}"`;
}

function sendJson(res, status, headers, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(data);
}

async function readBody(req) {
  let s = "";
  for await (const chunk of req) s += chunk;
  return s ? JSON.parse(s) : {};
}

function bearerToken(req) {
  const h = req.headers["authorization"] ?? "";
  return h.startsWith("Bearer ") ? h.slice(7) : null;
}

export async function startMockVoteServer({ port = 0 } = {}) {
  // --- In-memory state ---
  // battles: battleId → BattleState
  // capabilities: token → { actorId, battleId, eligible, revoked }
  // sessions: token → actorId   (K1-style participant session)
  // ballots: `${battleId}:${actorId}` → { voteId, choice }
  const battles      = new Map();
  const capabilities = new Map();
  const sessions     = new Map();
  const ballots      = new Map();

  // BattleState shape:
  // { battleId, projectionVersion: int, phase, deadlineAt,
  //   socialVoteTrigger: "NONE"|"DRAW"|"AUTHORED_TEXT"|"BOTH",
  //   voteLifecycle: "none"|"open"|"closed"|"final",
  //   participants: { A: actorId, B: actorId },
  //   participantNames: { A: string, B: string },
  //   mechanicalOutcome?: "A_WIN"|"B_WIN"|"DRAW",
  //   dialogue?: { A: {...}, B: {...} },
  //   socialOutcome?: "A_SUPPORT"|"B_SUPPORT"|"NONE",
  //   recognizedOutcome?: "A_WIN"|"B_WIN"|"DRAW",
  //   finalScore?: { A: int, B: int, total: int }   // only on vote-final (05C)
  // }

  // Mirrors PR #461 authorizeSpectator: active battle-scoped capability plus
  // legacy gameplay_social_votes.status='open'. Eligibility and participant
  // role are not checked by this read authorization.
  function authorizeSpectator(battleId, token) {
    const battle = battles.get(battleId);
    const cap = capabilities.get(token);
    if (!battle || !cap || cap.battleId !== battleId || cap.revoked ||
        battle.legacyVoteStatus !== "open") return null;
    return { battle, cap, voteId: battle.legacyVoteId };
  }

  // Mirrors PR #461 ensureSocialVoteDeadline, closeSocialVoteIfDue and
  // closedVoteResult at the boundary relevant to GET: deadline state can close
  // while the legacy vote row remains open until a later lifecycle owner acts.
  function ensureSocialVoteDeadline(battle) {
    if (battle.deadlineStatus === "unconfigured") battle.deadlineStatus = "open";
    return battle.deadlineStatus === "closed" ? closedVoteResult(battle) : { voteStatus: "open" };
  }

  function closedVoteResult(battle) {
    const humanBallots = [...ballots.entries()]
      .filter(([key]) => key.startsWith(`${battle.battleId}:`))
      .map(([, ballot]) => ballot.choice);
    const npcBallots = battle.npcBallots ?? [];
    const countA = humanBallots.filter(x => x === "A").length + npcBallots.filter(x => x === "A").length;
    const countB = humanBallots.filter(x => x === "B").length + npcBallots.filter(x => x === "B").length;
    return {
      voteId: battle.legacyVoteId,
      voteStatus: battle.deadlineStatus,
      openedAtMs: battle.openedAtMs,
      deadlineAtMs: battle.deadlineAtMs,
      quorum: battle.quorum,
      humanVotes: humanBallots.length,
      npcVotes: npcBallots.length,
      countA,
      countB,
      finalChoice: battle.finalChoice,
      closedAtMs: battle.closedAtMs,
    };
  }

  function closeSocialVoteIfDue(battle, now) {
    const current = ensureSocialVoteDeadline(battle);
    if (battle.deadlineStatus === "closed") return current;
    if (now < battle.deadlineAtMs) return { error: "VOTE_NOT_DUE", status: 409 };
    battle.deadlineStatus = "closed";
    battle.voteLifecycle = "closed";
    battle.closedAtMs = now;
    return closedVoteResult(battle);
  }

  function buildSpectatorProjection(battle, viewerActorId, cap) {
    const vs = voteStatus(battle);
    const eligible = cap && !cap.revoked && cap.eligible === true && vs === "open";
    const myBallotEntry = viewerActorId ? ballots.get(`${battle.battleId}:${viewerActorId}`) : null;

    const proj = {
      schemaVersion: 2,
      battleId: battle.battleId,
      projectionVersion: battle.projectionVersion,
      rulesVersion: "tactical_v1",
      phase: spectatorPhase(battle),
      participantNames: { ...battle.participantNames },
      vote: {
        status: vs,
        ...(vs !== "none" ? { deadlineAt: battle.deadlineAt } : {}),
        eligible,
        ...(myBallotEntry ? { myBallot: myBallotEntry.choice } : {}),
      },
    };

    // After reveal: include dialogue + mechanicalOutcome (K2 §3)
    if (battle.phase === "revealed" || battle.phase === "final") {
      if (battle.dialogue) proj.dialogue = battle.dialogue;
      if (battle.mechanicalOutcome) proj.mechanicalOutcome = battle.mechanicalOutcome;
    }

    // Terminal outcomes (K2 §1.1):
    // — vote-final (05C): socialOutcome, recognizedOutcome, finalScore
    if (battle.voteLifecycle === "final" && battle.socialOutcome && battle.socialOutcome !== "NONE") {
      proj.socialOutcome = battle.socialOutcome;
      proj.recognizedOutcome = battle.recognizedOutcome;
      proj.finalScore = battle.finalScore; // present only here, never on no-vote path
    }
    // — no-vote final (K1 §6): socialOutcome=NONE, recognizedOutcome=mechanicalOutcome
    if (battle.phase === "final" && (battle.voteLifecycle === "none" || battle.socialVoteTrigger === "NONE")) {
      if (!proj.socialOutcome) {
        proj.socialOutcome = "NONE";
        proj.recognizedOutcome = battle.mechanicalOutcome;
        // no finalScore here — K2: finalScore is 05C only
      }
    }

    return proj;
  }

  function buildParticipantProjection(battle, actorId) {
    const side = battle.participants.A === actorId ? "A" : "B";
    const vs = voteStatus(battle);
    const proj = {
      schemaVersion: 1,
      battleId: battle.battleId,
      version: battle.projectionVersion,
      rulesVersion: "tactical_v1",
      phase: battle.phase,
      deadlineAt: battle.deadlineAt,
      participants: { self: actorId, opponent: battle.participants[side === "A" ? "B" : "A"] },
      participantNames: { self: battle.participantNames[side], opponent: battle.participantNames[side === "A" ? "B" : "A"] },
      selfSide: side,
      selfCommitted: false,
      opponentCommitted: false,
      revealed: battle.phase === "revealed" || battle.phase === "final",
      // K2 addendum to K1 §5: vote block with eligible=false for participants
      vote: {
        status: vs,
        ...(vs !== "none" ? { deadlineAt: battle.deadlineAt } : {}),
        eligible: false, // participants never eligible (K2 §4)
      },
    };

    // Terminal outcomes for participant (same K2 §1.1 rules, no finalScore for no-vote)
    if (battle.voteLifecycle === "final" && battle.socialOutcome && battle.socialOutcome !== "NONE") {
      proj.socialOutcome = battle.socialOutcome;
      proj.recognizedOutcome = battle.recognizedOutcome;
      proj.finalScore = battle.finalScore;
    }
    if (battle.phase === "final" && (battle.voteLifecycle === "none" || battle.socialVoteTrigger === "NONE")) {
      if (!proj.socialOutcome) {
        proj.socialOutcome = "NONE";
        proj.recognizedOutcome = battle.mechanicalOutcome;
      }
    }

    return proj;
  }

  async function router(req, res) {
    const url   = new URL(req.url, "http://localhost");
    const path  = url.pathname;
    const token = bearerToken(req);

    // --- Seed routes (test-only, never in production) ---
    if (path.startsWith("/__seed__/")) {
      const body = await readBody(req);
      switch (path) {
        case "/__seed__/battle": {
          const id = body.battleId ?? randomUUID();
          battles.set(id, {
            battleId: id,
            projectionVersion: body.projectionVersion ?? 1,
            phase: body.phase ?? "revealed",
            deadlineAt: body.deadlineAt ?? Date.now() + 3_600_000,
            openedAtMs: body.openedAtMs ?? Date.now(),
            deadlineAtMs: body.deadlineAtMs ?? body.deadlineAt ?? Date.now() + 3_600_000,
            legacyVoteStatus: body.legacyVoteStatus ?? "open",
            legacyVoteId: body.legacyVoteId ?? randomUUID(),
            deadlineStatus: body.deadlineStatus ?? (body.voteLifecycle === "closed" ? "closed" : "open"),
            quorum: body.quorum ?? 3,
            npcBallots: body.npcBallots ?? [],
            finalChoice: body.finalChoice ?? null,
            closedAtMs: body.closedAtMs ?? (body.voteLifecycle === "closed" ? Date.now() : null),
            socialVoteTrigger: body.socialVoteTrigger ?? "DRAW",
            voteLifecycle: body.voteLifecycle ?? "open",
            participants: body.participants,
            participantNames: body.participantNames,
            mechanicalOutcome: body.mechanicalOutcome ?? "DRAW",
            dialogue: body.dialogue ?? null,
            socialOutcome: null,
            recognizedOutcome: null,
            finalScore: null,
          });
          return sendJson(res, 200, {}, { battleId: id });
        }
        case "/__seed__/session":
          sessions.set(body.token, body.actorId);
          return sendJson(res, 200, {}, { ok: true });

        case "/__seed__/capability":
          capabilities.set(body.token, { actorId: body.actorId, battleId: body.battleId, eligible: body.eligible ?? true, revoked: false });
          return sendJson(res, 200, {}, { ok: true });

        case "/__seed__/revoke": {
          const cap = capabilities.get(body.token);
          if (cap) cap.revoked = true;
          return sendJson(res, 200, {}, { ok: true });
        }

        case "/__seed__/close_vote": {
          // Simulate 05B closure (voteLifecycle: "closed") or 05C finalization ("final")
          const b = battles.get(body.battleId);
          if (!b) return sendJson(res, 404, {}, { error: "NOT_FOUND" });
          b.voteLifecycle = body.withFinal ? "final" : "closed";
          b.deadlineStatus = "closed"; // 05B sidecar closes; legacy vote row can remain open
          b.closedAtMs = Date.now();
          if (body.npcBallots) b.npcBallots = body.npcBallots;
          if (body.finalChoice) b.finalChoice = body.finalChoice;
          b.projectionVersion++; // closure IS a visible state change
          if (body.withFinal) {
            b.phase = "final";
            b.socialOutcome   = body.socialOutcome   ?? "A_SUPPORT";
            b.recognizedOutcome = body.recognizedOutcome ?? "A_WIN";
            b.finalScore      = body.finalScore ?? { A: 4, B: 3, total: 7 };
          }
          return sendJson(res, 200, {}, { ok: true });
        }

        case "/__seed__/no_vote_final": {
          const b = battles.get(body.battleId);
          if (!b) return sendJson(res, 404, {}, { error: "NOT_FOUND" });
          b.phase             = "final";
          b.voteLifecycle     = "none";
          b.socialVoteTrigger = "NONE";
          b.mechanicalOutcome = body.mechanicalOutcome ?? "A_WIN";
          b.projectionVersion++;
          return sendJson(res, 200, {}, { ok: true });
        }

        default:
          return sendJson(res, 404, {}, { error: "UNKNOWN_SEED" });
      }
    }

    // --- GET /v1/battles/:id ---
    const battleGet = path.match(/^\/v1\/battles\/([^/]+)$/);
    if (battleGet && req.method === "GET") {
      const battleId = battleGet[1];
      const battle   = battles.get(battleId);
      if (!battle) return sendJson(res, 404, {}, { error: "NOT_FOUND" });

      if (!token) return sendJson(res, 401, {}, { error: "UNAUTHORIZED" });

      const cap              = capabilities.get(token);
      const participantActor = sessions.get(token);

      // Capability token takes priority; check revocation first
      if (cap && cap.battleId === battleId) {
        if (cap.revoked) return sendJson(res, 401, {}, { error: "UNAUTHORIZED" });
        // Spectator projection
        const proj      = buildSpectatorProjection(battle, cap.actorId, cap);
        const hasMyBallot = !!proj.vote?.myBallot;
        return sendJson(res, 200, {
          "Cache-Control": hasMyBallot ? "no-store" : "private",
          "ETag": etagFor(proj.projectionVersion, proj.vote.eligible, proj.vote.myBallot),
          "Last-Modified": new Date(battle.deadlineAt - 3_600_000).toUTCString(),
          "Vary": "Authorization",
        }, proj);
      }

      // K1 session token — participant or unknown actor
      if (participantActor) {
        const isParticipant = battle.participants?.A === participantActor || battle.participants?.B === participantActor;
        if (isParticipant) {
          const proj = buildParticipantProjection(battle, participantActor);
          return sendJson(res, 200, {
            "Cache-Control": "private",
            "ETag": `"${proj.version}:participant:${participantActor.slice(-4)}"`,
            "Vary": "Authorization",
          }, proj);
        }
        // Non-participant K1 session without spectator capability → 401
        // (spectator projection requires capability; session alone insufficient)
        return sendJson(res, 401, {}, { error: "UNAUTHORIZED" });
      }

      return sendJson(res, 401, {}, { error: "UNAUTHORIZED" });
    }

    // --- Legacy GET and Chat05A POST /v1/battles/:id/votes ---
    const votePost = path.match(/^\/v1\/battles\/([^/]+)\/votes$/);
    if (votePost && req.method === "GET") {
      const battleId = votePost[1];
      const auth = authorizeSpectator(battleId, token);
      if (!auth) return sendJson(res, 401, {}, { error: "UNAUTHORIZED" });

      // The legacy read calls the deadline close path, then returns the full
      // closedVoteResult even while 05C has not projected a public outcome.
      const deadline = ensureSocialVoteDeadline(auth.battle);
      if (deadline.error) return sendJson(res, deadline.status || 503, {}, { error: deadline.error });
      const closed = closeSocialVoteIfDue(auth.battle, Date.now());
      if (closed.error && closed.error !== "VOTE_NOT_DUE") {
        return sendJson(res, closed.status || 503, {}, { error: closed.error });
      }
      return sendJson(res, 200, {}, closedVoteResult(auth.battle));
    }
    if (votePost && req.method === "POST") {
      const battleId = votePost[1];
      const battle   = battles.get(battleId);
      if (!battle) return sendJson(res, 404, {}, { error: "NOT_FOUND" });

      if (!token) return sendJson(res, 401, {}, { error: "UNAUTHORIZED" });

      const auth = authorizeSpectator(battleId, token);
      if (!auth) return sendJson(res, 401, {}, { error: "UNAUTHORIZED" });
      const { cap } = auth;
      const deadline = ensureSocialVoteDeadline(auth.battle);
      if (deadline.error) return sendJson(res, deadline.status || 503, {}, { error: deadline.error });
      const closed = closeSocialVoteIfDue(auth.battle, Date.now());
      if (closed.error && closed.error !== "VOTE_NOT_DUE") {
        return sendJson(res, closed.status || 503, {}, { error: closed.error });
      }

      // Participants cannot submit a ballot (K2 §0, K1 contract); this POST
      // check is distinct from the legacy GET authorization above.
      if (battle.participants?.A === cap.actorId || battle.participants?.B === cap.actorId) {
        return sendJson(res, 403, {}, { error: "PARTICIPANT_CANNOT_VOTE" });
      }

      if (battle.voteLifecycle !== "open") {
        return sendJson(res, 409, {}, { error: "VOTE_CLOSED" });
      }

      if (!cap.eligible) return sendJson(res, 403, {}, { error: "NOT_ELIGIBLE" });

      const body = await readBody(req);
      if (!["A", "B"].includes(body.choice)) return sendJson(res, 400, {}, { error: "INVALID_INPUT" });

      const ballotKey = `${battleId}:${cap.actorId}`;
      const existing  = ballots.get(ballotKey);

      if (existing) {
        if (existing.choice === body.choice) {
          return sendJson(res, 200, {}, { voteId: existing.voteId, choice: existing.choice, replayed: true });
        }
        return sendJson(res, 409, {}, { error: "BALLOT_IMMUTABLE" });
      }

      // Insert ballot — does NOT touch projectionVersion (K2 §3)
      const voteId = randomUUID();
      ballots.set(ballotKey, { voteId, choice: body.choice });
      return sendJson(res, 200, {}, { voteId, choice: body.choice, replayed: false });
    }

    return sendJson(res, 404, {}, { error: "NOT_FOUND" });
  }

  const server = http.createServer((req, res) => {
    router(req, res).catch((err) => {
      console.error("mock error:", err);
      if (!res.headersSent) res.writeHead(500).end(JSON.stringify({ error: "INTERNAL" }));
    });
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  const { port: p } = server.address();
  const base = `http://127.0.0.1:${p}`;

  const go = (path, opts = {}) => fetch(`${base}${path}`, opts);

  const seed = async (action, body) => {
    const r = await go(`/__seed__/${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`seed /${action} failed: ${r.status} ${await r.text()}`);
    return r.json();
  };

  return {
    base,
    go,
    seed,
    close: () => new Promise((r) => server.close(r)),
  };
}
