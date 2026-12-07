// Pure cross-route decision model shared by in-process tests and the HTTP harness.
// Deterministic by injection; this module never opens sockets.
import { createHash, randomUUID } from "node:crypto";

function spectatorPhase(b) {
  if (b.phase === "expired") return "expired";
  if (b.phase === "final") return "final";
  if (["created", "waiting", "committed"].includes(b.phase)) return "waiting";
  return "revealed";
}

function voteStatus(b) {
  if (!["DRAW", "AUTHORED_TEXT", "BOTH"].includes(b.socialVoteTrigger)) return "none";
  if (!b.voteLifecycle || b.voteLifecycle === "none") return "none";
  if (b.voteLifecycle === "open") return "open";
  return "closed";
}

function etagFor(version, eligible, ballot) {
  return `"${version}:${eligible ? "1" : "0"}:${ballot ?? ""}"`;
}

const response = (status, body, headers = {}) => ({ status, headers, body });

export function createCrossRouteVoteModel({
  now = () => Date.now(),
  createId = () => randomUUID(),
} = {}) {
  const battles = new Map();
  const capabilities = new Map();
  const sessions = new Map();
  const ballots = new Map();

  // Mirrors #461 authorizeSpectator. It checks active capability and an open
  // legacy vote row; eligibility and participant role are not rechecked here.
  function authorizeSpectator(battleId, token) {
    const battle = battles.get(battleId);
    const cap = capabilities.get(token);
    if (!battle || !cap || cap.battleId !== battleId || cap.revoked ||
        battle.legacyVoteStatus !== "open") return null;
    return { battle, cap, voteId: battle.legacyVoteId };
  }

  // Boundary-level model of #461 ensureSocialVoteDeadline.
  function ensureSocialVoteDeadline(battle) {
    if (battle.deadlineStatus === "unconfigured") battle.deadlineStatus = "open";
    return battle.deadlineStatus === "closed"
      ? closedVoteResult(battle)
      : { voteStatus: "open" };
  }

  // Mirrors the field shape returned by #461 closedVoteResult.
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

  // Models #461 closeSocialVoteIfDue at this route boundary. 05B closes the
  // deadline sidecar; the legacy vote row can remain open until another owner
  // changes it, so legacy GET authorization can still succeed.
  function deterministicFixtureChoice(voteId, slot) {
    const digest = createHash("sha256")
      .update(`chat05b-deterministic-fixture-v1:${voteId}:${slot}`)
      .digest();
    return (digest[0] & 1) === 0 ? "A" : "B";
  }

  function closeSocialVoteIfDue(battle, time) {
    const current = ensureSocialVoteDeadline(battle);
    if (battle.deadlineStatus === "closed") return current;
    if (time < battle.deadlineAtMs) return { error: "VOTE_NOT_DUE", status: 409 };

    const humanBallots = [...ballots.entries()]
      .filter(([key]) => key.startsWith(`${battle.battleId}:`))
      .map(([, ballot]) => ballot.choice);
    const npcBallots = [...(battle.npcBallots ?? [])];
    if (humanBallots.length + npcBallots.length > battle.quorum) {
      return { error: "SOCIAL_VOTE_QUORUM_INVARIANT_BROKEN", status: 503 };
    }

    const used = new Set(battle.fixtureSlots ?? npcBallots.map((_, index) => index + 1));
    const missing = battle.quorum - humanBallots.length - npcBallots.length;
    const fixtures = [];
    for (let slot = 1; fixtures.length < missing && slot <= battle.quorum; slot++) {
      if (!used.has(slot)) fixtures.push({ slot, choice: deterministicFixtureChoice(battle.legacyVoteId, slot) });
    }
    const allNpc = npcBallots.concat(fixtures.map(row => row.choice));
    const countA = humanBallots.filter(x => x === "A").length + allNpc.filter(x => x === "A").length;
    const countB = humanBallots.filter(x => x === "B").length + allNpc.filter(x => x === "B").length;
    const winner = countA > countB ? "A" : countB > countA ? "B" : null;
    if (!winner || humanBallots.length + allNpc.length !== battle.quorum) {
      return { error: "SOCIAL_VOTE_CLOSE_RETRY_REQUIRED", status: 503 };
    }

    battle.npcBallots = allNpc;
    battle.fixtureSlots = [...used, ...fixtures.map(row => row.slot)];
    battle.finalChoice = winner;
    battle.deadlineStatus = "closed";
    battle.voteLifecycle = "closed";
    battle.closedAtMs = time;
    return closedVoteResult(battle);
  }

  function buildSpectatorProjection(battle, viewerActorId, cap) {
    const vs = voteStatus(battle);
    const eligible = cap && !cap.revoked && cap.eligible === true && vs === "open";
    const ballot = viewerActorId ? ballots.get(`${battle.battleId}:${viewerActorId}`) : null;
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
        ...(ballot ? { myBallot: ballot.choice } : {}),
      },
    };
    if (battle.phase === "revealed" || battle.phase === "final") {
      if (battle.dialogue) proj.dialogue = battle.dialogue;
      if (battle.mechanicalOutcome) proj.mechanicalOutcome = battle.mechanicalOutcome;
    }
    if (battle.voteLifecycle === "final" && battle.socialOutcome && battle.socialOutcome !== "NONE") {
      proj.socialOutcome = battle.socialOutcome;
      proj.recognizedOutcome = battle.recognizedOutcome;
      proj.finalScore = battle.finalScore;
    }
    if (battle.phase === "final" &&
        (battle.voteLifecycle === "none" || battle.socialVoteTrigger === "NONE")) {
      if (!proj.socialOutcome) {
        proj.socialOutcome = "NONE";
        proj.recognizedOutcome = battle.mechanicalOutcome;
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
      vote: {
        status: vs,
        ...(vs !== "none" ? { deadlineAt: battle.deadlineAt } : {}),
        eligible: false,
      },
    };
    if (battle.voteLifecycle === "final" && battle.socialOutcome && battle.socialOutcome !== "NONE") {
      proj.socialOutcome = battle.socialOutcome;
      proj.recognizedOutcome = battle.recognizedOutcome;
      proj.finalScore = battle.finalScore;
    }
    if (battle.phase === "final" &&
        (battle.voteLifecycle === "none" || battle.socialVoteTrigger === "NONE")) {
      if (!proj.socialOutcome) {
        proj.socialOutcome = "NONE";
        proj.recognizedOutcome = battle.mechanicalOutcome;
      }
    }
    return proj;
  }

  function seed(action, body = {}) {
    switch (action) {
      case "battle": {
        const id = body.battleId ?? createId();
        const time = now();
        battles.set(id, {
          battleId: id,
          projectionVersion: body.projectionVersion ?? 1,
          phase: body.phase ?? "revealed",
          deadlineAt: body.deadlineAt ?? time + 3_600_000,
          openedAtMs: body.openedAtMs ?? time,
          deadlineAtMs: body.deadlineAtMs ?? body.deadlineAt ?? time + 3_600_000,
          legacyVoteStatus: body.legacyVoteStatus ?? "open",
          legacyVoteId: body.legacyVoteId ?? createId(),
          deadlineStatus: body.deadlineStatus ?? (body.voteLifecycle === "closed" ? "closed" : "open"),
          quorum: body.quorum ?? 3,
          npcBallots: body.npcBallots ?? [],
          fixtureSlots: body.fixtureSlots ?? null,
          finalChoice: body.finalChoice ?? null,
          closedAtMs: body.closedAtMs ?? (body.voteLifecycle === "closed" ? time : null),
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
        return response(200, { battleId: id });
      }
      case "session":
        sessions.set(body.token, body.actorId);
        return response(200, { ok: true });
      case "capability":
        capabilities.set(body.token, {
          actorId: body.actorId,
          battleId: body.battleId,
          eligible: body.eligible ?? true,
          revoked: false,
        });
        return response(200, { ok: true });
      case "revoke": {
        const cap = capabilities.get(body.token);
        if (cap) cap.revoked = true;
        return response(200, { ok: true });
      }
      case "close_vote": {
        const b = battles.get(body.battleId);
        if (!b) return response(404, { error: "NOT_FOUND" });
        b.voteLifecycle = body.withFinal ? "final" : "closed";
        b.deadlineStatus = "closed";
        b.closedAtMs = now();
        if (body.npcBallots) b.npcBallots = body.npcBallots;
        if (body.fixtureSlots) b.fixtureSlots = body.fixtureSlots;
        if (body.finalChoice) b.finalChoice = body.finalChoice;
        b.projectionVersion++;
        if (body.withFinal) {
          b.phase = "final";
          b.socialOutcome = body.socialOutcome ?? "A_SUPPORT";
          b.recognizedOutcome = body.recognizedOutcome ?? "A_WIN";
          b.finalScore = body.finalScore ?? { A: 4, B: 3, total: 7 };
        }
        return response(200, { ok: true });
      }
      case "no_vote_final": {
        const b = battles.get(body.battleId);
        if (!b) return response(404, { error: "NOT_FOUND" });
        b.phase = "final";
        b.voteLifecycle = "none";
        b.socialVoteTrigger = "NONE";
        b.mechanicalOutcome = body.mechanicalOutcome ?? "A_WIN";
        b.projectionVersion++;
        return response(200, { ok: true });
      }
      default:
        return response(404, { error: "UNKNOWN_SEED" });
    }
  }

  function route({ method, path, token = null, body = {} }) {
    if (path.startsWith("/__seed__/")) {
      return method === "POST" ? seed(path.slice("/__seed__/".length), body)
        : response(404, { error: "NOT_FOUND" });
    }

    const battleGet = path.match(/^\/v1\/battles\/([^/]+)$/);
    if (battleGet && method === "GET") {
      const battleId = battleGet[1];
      const battle = battles.get(battleId);
      if (!battle) return response(404, { error: "NOT_FOUND" });
      if (!token) return response(401, { error: "UNAUTHORIZED" });

      const cap = capabilities.get(token);
      const participantActor = sessions.get(token);
      if (cap && cap.battleId === battleId) {
        if (cap.revoked) return response(401, { error: "UNAUTHORIZED" });
        const proj = buildSpectatorProjection(battle, cap.actorId, cap);
        const hasMyBallot = !!proj.vote?.myBallot;
        return response(200, proj, {
          "Cache-Control": hasMyBallot ? "no-store" : "private",
          ETag: etagFor(proj.projectionVersion, proj.vote.eligible, proj.vote.myBallot),
          "Last-Modified": new Date(battle.deadlineAt - 3_600_000).toUTCString(),
          Vary: "Authorization",
        });
      }
      if (participantActor) {
        const isParticipant = battle.participants?.A === participantActor ||
          battle.participants?.B === participantActor;
        if (isParticipant) {
          const proj = buildParticipantProjection(battle, participantActor);
          return response(200, proj, {
            "Cache-Control": "private",
            ETag: `"${proj.version}:participant:${participantActor.slice(-4)}"`,
            Vary: "Authorization",
          });
        }
        return response(401, { error: "UNAUTHORIZED" });
      }
      return response(401, { error: "UNAUTHORIZED" });
    }

    const voteRoute = path.match(/^\/v1\/battles\/([^/]+)\/votes$/);
    if (voteRoute && method === "GET") {
      const auth = authorizeSpectator(voteRoute[1], token);
      if (!auth) return response(401, { error: "UNAUTHORIZED" });
      const deadline = ensureSocialVoteDeadline(auth.battle);
      if (deadline.error) return response(deadline.status || 503, { error: deadline.error });
      const closed = closeSocialVoteIfDue(auth.battle, now());
      if (closed.error && closed.error !== "VOTE_NOT_DUE") {
        return response(closed.status || 503, { error: closed.error });
      }
      return response(200, closedVoteResult(auth.battle));
    }

    if (voteRoute && method === "POST") {
      const battleId = voteRoute[1];
      const battle = battles.get(battleId);
      if (!battle) return response(404, { error: "NOT_FOUND" });
      if (!token) return response(401, { error: "UNAUTHORIZED" });
      const auth = authorizeSpectator(battleId, token);
      if (!auth) return response(401, { error: "UNAUTHORIZED" });
      const { cap } = auth;
      const deadline = ensureSocialVoteDeadline(auth.battle);
      if (deadline.error) return response(deadline.status || 503, { error: deadline.error });
      const closed = closeSocialVoteIfDue(auth.battle, now());
      if (closed.error && closed.error !== "VOTE_NOT_DUE") {
        return response(closed.status || 503, { error: closed.error });
      }
      if (battle.participants?.A === cap.actorId || battle.participants?.B === cap.actorId) {
        return response(403, { error: "PARTICIPANT_CANNOT_VOTE" });
      }
      if (battle.voteLifecycle !== "open") return response(409, { error: "VOTE_CLOSED" });
      if (!cap.eligible) return response(403, { error: "NOT_ELIGIBLE" });
      if (Object.keys(body).length !== 1 || !["A", "B"].includes(body.choice)) {
        return response(400, { error: "INVALID_INPUT" });
      }
      const ballotKey = `${battleId}:${cap.actorId}`;
      const existing = ballots.get(ballotKey);
      if (existing) {
        return existing.choice === body.choice
          ? response(200, { voteId: existing.voteId, choice: existing.choice, replayed: true })
          : response(409, { error: "BALLOT_IMMUTABLE" });
      }
      const voteId = createId();
      ballots.set(ballotKey, { voteId, choice: body.choice });
      return response(200, { voteId, choice: body.choice, replayed: false });
    }
    return response(404, { error: "NOT_FOUND" });
  }

  return { route, seed: (action, body = {}) => seed(action, body) };
}
