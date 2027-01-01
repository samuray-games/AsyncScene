//
//  ui-loops.js
//  AsyncScene
//
//  Created by Ray on 2025/12/17.
//

// ui-loops.js
window.Game = window.Game || {};

(() => {
  function boot() {
    // Wait until UI core exists (prevents "loops never attached" when script order changes).
    if (!window.Game || !Game.UI || !Game.UI.S) {
      setTimeout(boot, 60);
      return;
    }

    const UI = Game.UI;
    const S = UI.S;
    const villainInitiativePaused = () => typeof Game.NPC?.isVillainInitiativePaused === "function"
      ? Game.NPC.isVillainInitiativePaused() : true;
    const autoNpcAllowed = (npc) => !!npc &&
      !(typeof Game.NPC?.isAutomaticNpcPaused === "function"
        ? Game.NPC.isAutomaticNpcPaused(npc)
        : ["toxic", "bandit", "mafia", "mafioso", "gopnik"].includes(String(npc.role || npc.type || "").trim().toLowerCase()));

    // Guard: ensure exactly one NPC reaction per player message
    let lastReactedMsgId = null;

    // Prevent duplicate loop scheduling if boot() runs more than once.
    if (UI._loopsBound) return;

    // Wait until chat append API exists (prevents crashing wrapper & silent chat)
    if (typeof UI.pushChat !== "function") {
      setTimeout(boot, 60);
      return;
    }

    UI._loopsBound = true;


    if (!Game.Events) {
      console.warn("Game.Events is not ready, ui-loops will use fallback event maker.");
    }

    let npcChatTimer = null;
    let npcBattleTimer = null;
    let npcEventTimer = null;
    let npcEventTickTimer = null;
    let npcDmTimer = null;
    let npcRematchTimer = null;
    let npcRematchRequestTimer = null;

    // Rate-limited warn helper (prevents console spam but keeps visibility)
    const _warnAt = Object.create(null);
    function warnOnce(key, msg, err) {
      const now = Date.now();
      if (_warnAt[key] && (now - _warnAt[key]) < 5000) return;
      _warnAt[key] = now;
      try {
        if (err) console.warn(msg, err);
        else console.warn(msg);
      } catch (_) {}
    }

    const genDiag = {
      tick: 0,
      createdN: 0,
      skippedN: 0,
      reasons: Object.create(null),
      lastTickLoggedAt: 0
    };

    function getStateSafe() {
      return (window.Game && Game.__S) ? Game.__S : null;
    }

    function getNpcRuntime() {
      const st = getStateSafe();
      if (!st) return null;
      if (!st.npc) st.npc = {};
      return st.npc;
    }

    function canNpcEventAct() {
      const npc = getNpcRuntime();
      if (!npc) return true;
      const cd = Number.isFinite(npc.eventCooldownMs) ? npc.eventCooldownMs : 24000;
      return Date.now() - (npc.lastEventAt || 0) >= cd;
    }

    function markNpcEventAct() {
      const npc = getNpcRuntime();
      if (!npc) return;
      npc.lastEventAt = Date.now();
    }

    function canNpcBattleAct() {
      const npc = getNpcRuntime();
      if (!npc) return true;
      const cd = Number.isFinite(npc.battleCooldownMs) ? npc.battleCooldownMs : 25000;
      return Date.now() - (npc.lastBattleAt || 0) >= cd;
    }

    function markNpcBattleAct() {
      const npc = getNpcRuntime();
      if (!npc) return;
      npc.lastBattleAt = Date.now();
    }

    function getEconomySnapshot() {
      const st = getStateSafe();
      const me = st && st.me ? st.me : null;
      const mePts = (me && Number.isFinite(me.points)) ? (me.points | 0) : 0;
      const players = st && st.players ? st.players : {};
      const npcPts = [];
      let eligibleActorsWithPts = 0;
      for (const id of Object.keys(players || {})) {
        const p = players[id];
        if (!p) continue;
        const isNpc = (p.npc === true || p.type === "npc" || String(id).startsWith("npc_"));
        const isMe = id === "me";
        if (!isNpc && !isMe) continue;
        const pts = Number.isFinite(p.points) ? (p.points | 0) : 0;
        if (pts >= 1) eligibleActorsWithPts += 1;
        if (isNpc) npcPts.push(pts);
      }
      const npcPtsMin = npcPts.length ? Math.min.apply(null, npcPts) : 0;
      const npcPtsAvg = npcPts.length ? (npcPts.reduce((a, b) => a + b, 0) / npcPts.length) : 0;
      let worldBankPts = 0;
      try {
        const Econ = Game.ConflictEconomy || Game._ConflictEconomy || null;
        const snap = Econ && typeof Econ.sumPointsSnapshot === "function" ? Econ.sumPointsSnapshot() : null;
        if (snap && snap.byId && Number.isFinite(snap.byId.worldBank)) {
          worldBankPts = snap.byId.worldBank | 0;
        }
      } catch (_) {}
      const battles = st && Array.isArray(st.battles) ? st.battles : [];
      const activeBattles = battles.filter(b => b && !b.resolved).length;
      const cdMap = st && st.battleCooldowns ? st.battleCooldowns : null;
      const cooldownsCount = cdMap ? Object.keys(cdMap).filter(k => cdMap[k] != null && cdMap[k] !== 0).length : 0;
      return {
        mePts,
        npcPtsMin,
        npcPtsAvg,
        worldBankPts,
        activeBattles,
        cooldownsCount,
        eligibleActorsWithPts
      };
    }

    function evalLowEconomy(snapshot) {
      const why = [];
      if (!snapshot) return { enabled: false, why };
      if (snapshot.mePts === 0) why.push("me_zero");
      if (snapshot.npcPtsAvg <= 1) why.push("npc_avg_low");
      if (snapshot.eligibleActorsWithPts <= 1) why.push("eligible_low");
      return { enabled: why.length > 0, why };
    }

    function updateLowEconomyState(snapshot) {
      const npc = getNpcRuntime();
      if (!npc) return { enabled: false, why: [] };
      const next = evalLowEconomy(snapshot);
      const forcedByZeroPoints = snapshot && snapshot.mePts === 0;
      if (forcedByZeroPoints && !next.enabled) {
        next.enabled = true;
        next.why = (next.why || []).concat("forced_me_zero");
      }
      const prevEnabled = npc.lowEconomyEnabled;
      const prevWhy = npc.lowEconomyWhy || [];
      npc.lowEconomyEnabled = next.enabled;
      npc.lowEconomyWhy = next.why;
      if (forcedByZeroPoints || prevEnabled !== next.enabled || String(prevWhy) !== String(next.why)) {
        try {
          console.warn("EVENT_LOW_ECON_MODE_V2", { enabled: !!next.enabled, forcedByZeroPoints: !!forcedByZeroPoints, why: next.why || [] });
        } catch (_) {}
      }
      next.forcedByZeroPoints = !!forcedByZeroPoints;
      return next;
    }

    function ensureLowEconomyActions(enabled) {
      const st = getStateSafe();
      if (!st) return 0;
      if (!enabled) {
        if (st.lowEconomyActions) st.lowEconomyActions = [];
        return 0;
      }
      if (!Array.isArray(st.lowEconomyActions)) st.lowEconomyActions = [];
      if (st.lowEconomyActions.length === 0) {
        st.lowEconomyActions.push({
          id: `low_econ_talk_${Date.now()}`,
          type: "talk",
          label: "Поговорить",
          costPoints: 0
        });
      }
      return st.lowEconomyActions.length;
    }

    function logGenSkip(reason, snapshot) {
      genDiag.skippedN += 1;
      genDiag.reasons[reason] = (genDiag.reasons[reason] || 0) + 1;
      const snap = snapshot || getEconomySnapshot();
      try {
        console.warn("EVENT_GEN_SKIP_V1", {
          reason,
          mePts: snap.mePts,
          npcPtsMin: snap.npcPtsMin,
          npcPtsAvg: snap.npcPtsAvg,
          worldBankPts: snap.worldBankPts,
          activeBattles: snap.activeBattles,
          cooldownsCount: snap.cooldownsCount
        });
      } catch (_) {}
    }

    function logGenCreated(payload) {
      genDiag.createdN += 1;
      try {
        console.warn("EVENT_CREATED_V1", payload || {});
      } catch (_) {}
    }

    function logGenTick() {
      genDiag.tick += 1;
      const every = 25;
      if (genDiag.tick % every !== 0) return;
      const reasonsTop = Object.keys(genDiag.reasons)
        .map(r => ({ reason: r, count: genDiag.reasons[r] || 0 }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5);
      try {
        console.warn("EVENT_TICK_V1", {
          tick: genDiag.tick,
          createdN: genDiag.createdN,
          skippedN: genDiag.skippedN,
          reasonsTop
        });
      } catch (_) {}
      genDiag.createdN = 0;
      genDiag.skippedN = 0;
      genDiag.reasons = Object.create(null);
      genDiag.lastTickLoggedAt = Date.now();
    }

    function logStallDiag() {
      const st = getStateSafe();
      if (!st || !Array.isArray(st.battles)) return;
      const b = st.battles.find(x => {
        const s = x && x.status ? String(x.status) : "";
        return s === "pickAttack" || s === "pickDefense";
      });
      if (!b) return;
      const ts = Date.now();
      const at = (b.presentedAt || b.createdAt || b.updatedAt || 0);
      const ageMs = at ? Math.max(0, ts - at) : null;
      try {
        console.warn("EVENT_STALL_DIAG_V1", {
          activeBattleId: b.id || b.battleId || null,
          status: b.status || null,
          ageMs
        });
      } catch (_) {}
    }

    function getEventsArraySafe() {
      const st = getStateSafe();
      if (st && Array.isArray(st.events)) return st.events;
      if (st && st.S && Array.isArray(st.S.events)) return st.S.events;
      if (S && Array.isArray(S.events)) return S.events;
      return null;
    }

    function isActiveTieEvent(ev) {
      if (!ev) return false;

      // Player vote must NEVER stop NPC voting. Only time/end or explicit resolution should.
      // (We intentionally do not look at ev.playerVoted here.)

      const kind = ev.kind ? String(ev.kind) : "";
      const status = ev.status ? String(ev.status) : "";
      const isTieKind = kind === "tie" || kind === "draw" || kind === "crowd" || kind === "npcTie" || kind === "escape";

      const crowd = ev.crowd || ev.vote || ev.votes;
      const endsAt = ev.endsAt || ev.endsAtMs || ev.until || ev.deadlineAt;
      const now = Date.now();
      const endsAtMs = (typeof endsAt === "number") ? endsAt : NaN;

      // If endsAt is missing, we cannot safely auto-vote.
      if (!Number.isFinite(endsAtMs)) return false;

      // After deadline - no more voting.
      if (endsAtMs <= now) return false;

      // If explicitly resolved/decided, stop voting even if endsAt is in the future.
      // IMPORTANT: do not confuse "playerVoted" with resolution.
      const resolvedFlag = !!(ev.resolved || ev.isResolved || ev.done || ev.finalized);
      const crowdDecided = !!(crowd && (crowd.decided || crowd.isDecided || crowd.winnerId));
      if (resolvedFlag || crowdDecided) return false;

      // Some implementations set status to "closed"/"resolved" immediately after the player clicks.
      // We still want NPC votes to continue until endsAt unless the event is truly resolved.
      const statusLower = status ? status.toLowerCase() : "";
      const isActiveStatus = statusLower === "active" || statusLower === "open" || statusLower === "voting" || statusLower === "crowd";

      // If we have a crowd container and we are before endsAt, treat as active voting.
      // Prefer tie kind or explicit isTie marker, but do not hard-fail on status changes.
      return !!crowd && (isTieKind || !!ev.isTie || isActiveStatus);
    }

    function ensureCrowdShape(ev) {
      // Normalise a minimal crowd/vote container without breaking existing schema.
      if (!ev) return null;
      if (!ev.crowd && (ev.vote || ev.votes)) ev.crowd = ev.vote || ev.votes;
      if (!ev.crowd) ev.crowd = {};
      const c = ev.crowd;
      if (c.votesA == null && c.aVotes != null) c.votesA = c.aVotes;
      if (c.votesB == null && c.bVotes != null) c.votesB = c.bVotes;
      if (typeof c.votesA !== "number") c.votesA = 0;
      if (typeof c.votesB !== "number") c.votesB = 0;
      if (!c.voters) c.voters = {};
      return c;
    }

    function getNpcPoolSafe() {
      try {
        if (Game.NPC && typeof Game.NPC.getAll === "function") return Game.NPC.getAll() || [];
      } catch (_) {}
      const st = getStateSafe();
      if (st && st.players) {
        return Object.keys(st.players)
          .map(id => ({ id, ...(st.players[id] || {}) }))
          .filter(p => p && p.id && p.id !== "me" && p.name);
      }
      return [];
    }

    function shouldNpcVoteForEvent(ev) {
      // Rate limit NPC voting per event to avoid bursts and UI spam.
      const now = Date.now();
      const last = ev._npcVoteTickAt || 0;
      // NOTE: playerVoted must NOT be used here as a stop-flag (it only blocks repeat player votes in UI).
      // At most one batch per ~900ms.
      if (now - last < 900) return false;
      ev._npcVoteTickAt = now;
      return true;
    }

    function autoNpcVoteFallback() {
      const eventsArr = getEventsArraySafe();
      if (!eventsArr || eventsArr.length === 0) return;

      const npcPool = getNpcPoolSafe();
      if (!npcPool || npcPool.length === 0) return;

      const now = Date.now();
      for (const ev of eventsArr) {
        if (!isActiveTieEvent(ev)) continue;
        if (!shouldNpcVoteForEvent(ev)) continue;

        const c = ensureCrowdShape(ev);
        if (!c) continue;

        // Determine sides identifiers (best-effort)
        const aId = c.aId || ev.aId || ev.leftId || (ev.a && ev.a.id) || ev.a;
        const bId = c.bId || ev.bId || ev.rightId || (ev.b && ev.b.id) || ev.b;
        if (!aId || !bId) continue;

        // Decide how many NPC votes to add this tick: 1-3, but keep it light.
        const toAdd = 1;

        for (let i = 0; i < toAdd; i++) {
          // Pick a random NPC voter that hasn't voted yet in this event.
          let voter = null;
          for (let tries = 0; tries < 6; tries++) {
            const cand = npcPool[Math.floor(Math.random() * npcPool.length)];
            const vid = cand && (cand.id || cand.npcId || cand.speakerId || cand.name);
            if (!vid) continue;
            if (c.voters && c.voters[vid]) continue;
            voter = cand;
            break;
          }
          if (!voter) break;

          const vid = voter.id || voter.npcId || voter.speakerId || voter.name;
          const inf = (typeof voter.influence === "number") ? voter.influence : (typeof voter.power === "number" ? voter.power : 0);

          // Weighted leaning: higher influence slightly more likely to vote for higher influence side.
          // Compute side influence best-effort from state.
          let aInf = 0;
          let bInf = 0;
          try {
            const st = getStateSafe();
            if (st && st.players) {
              const ap = st.players[aId];
              const bp = st.players[bId];
              aInf = ap && typeof ap.influence === "number" ? ap.influence : 0;
              bInf = bp && typeof bp.influence === "number" ? bp.influence : 0;
            }
          } catch (_) {}

          const bias = (aInf === bInf) ? 0.5 : (aInf > bInf ? 0.55 : 0.45);
          // Add a tiny randomness based on voter influence so crowd feels alive.
          const wobble = Math.max(-0.08, Math.min(0.08, (Math.random() - 0.5) * (0.12 + Math.min(0.18, inf / 200))));
          const pA = Math.max(0.1, Math.min(0.9, bias + wobble));

          const voteForA = Math.random() < pA;
          if (voteForA) c.votesA += 1;
          else c.votesB += 1;

          c.voters[vid] = voteForA ? aId : bId;
        }

        // Mark for UI to re-render counts immediately.
        ev._dirty = true;
      }

      // Keep Events UI updating without full-page rerender (prevents battles flicker).
      try {
        if (Game.UI && typeof Game.UI.renderEvents === "function") Game.UI.renderEvents();
        else if (Game.UI && typeof Game.UI.requestRenderAll === "function") Game.UI.requestRenderAll();
        else if (Game.UI && typeof Game.UI.renderAll === "function") Game.UI.renderAll();
      } catch (_) {}
    }

    // Helper: is the session started (prefer canonical Game.__S).
    // A name alone is not enough: startup overlays can prefill inputs/state while the game must stay paused.
    const isLive = () => {
      const st = (window.Game && Game.__S) ? Game.__S : null;
      if (st && st.me && st.me.name) return st.isStarted === true || !!(st.flags && st.flags.started === true);
      return !!(S && S.me && S.me.name && (S.isStarted === true || (S.flags && S.flags.started === true)));
    };

    // Helper: avoid re-rendering the UI only while the player is actively choosing a button.
    // IMPORTANT: do NOT block during draw/crowd/crowdVote, otherwise timers freeze at "0s".
    const isInBattleDecision = () => {
      const st = (window.Game && Game.__S) ? Game.__S : null;
      const battles = st && Array.isArray(st.battles) ? st.battles : null;
      if (!battles || battles.length === 0) return false;
      return battles.some(b => {
        const s = b && b.status ? String(b.status) : "";
        return s === "pickAttack" || s === "pickDefense";
      });
    };

    // Separate guard: any battle state at all (used only where we truly must pause spam)
    const hasAnyBattleState = () => {
      const st = (window.Game && Game.__S) ? Game.__S : null;
      const battles = st && Array.isArray(st.battles) ? st.battles : null;
      if (!battles || battles.length === 0) return false;
      return battles.some(b => !!(b && b.status));
    };

    UI.stopLoops = () => {
      if (npcChatTimer) clearTimeout(npcChatTimer);
      if (npcBattleTimer) clearTimeout(npcBattleTimer);
      if (npcEventTimer) clearTimeout(npcEventTimer);
      if (npcEventTickTimer) clearTimeout(npcEventTickTimer);
      if (npcDmTimer) clearTimeout(npcDmTimer);
      if (npcRematchTimer) clearTimeout(npcRematchTimer);
      if (npcRematchRequestTimer) clearTimeout(npcRematchRequestTimer);

      npcChatTimer = null;
      npcBattleTimer = null;
      npcEventTimer = null;
      npcEventTickTimer = null;
      npcDmTimer = null;
      npcRematchTimer = null;
      npcRematchRequestTimer = null;
    };

    UI.startLoops = () => {
      UI.stopLoops();

      // If called before login, keep retrying until the player appears.
      if (!isLive()) {
        npcChatTimer = setTimeout(() => UI.startLoops(), 250);
        return;
      }

      // Apply canonical NPC cooldowns (tempo reduced x2 vs v1.0)
      try {
        if (Game.__A && typeof Game.__A.setNpcCooldowns === "function") {
          // Chat roughly 3-20s, actions roughly 25-55s (x2 activity)
          Game.__A.setNpcCooldowns({ chatMs: 3000, actionMs: 25000 });
        }
      } catch (_) {}
      try {
        const npc = getNpcRuntime();
        if (npc) {
          if (!Number.isFinite(npc.eventCooldownMs)) npc.eventCooldownMs = 24000;
          if (!Number.isFinite(npc.battleCooldownMs)) npc.battleCooldownMs = 25000;
        }
      } catch (_) {}

      scheduleNpcEventTick();
      scheduleNpcEvent();
      scheduleNpcChat();
      scheduleNpcDm();
      scheduleNpcBattle();
      scheduleNpcRematchResponse();
      scheduleNpcRematchRequest();
    };

    // Do not auto-start behind the start overlay. ui-boot.js starts loops after the user presses Погнали.

    // One ordinary ambient message per participant about its own verified
    // latest round, using the same event and local settled checkpoint owner.
    function emitOwnOrdinaryRoundReaction(npc){
      const st=getStateSafe(),fact=Game.NPC?.ownOrdinaryRoundFact?.(npc);
      if(!st||!fact||fact.reactionId)return false;
      const owner=st.events?.find(e=>e.id===fact.eventId);
      if(owner&&!Game.NPC?.rememberOwnOrdinaryRound?.(owner))return false;
      let reactions=owner?.ordinaryOwnReactionIds;
      if(reactions!=null&&(typeof reactions!=="object"||Array.isArray(reactions)))return false;
      if(reactions&&Object.hasOwn(reactions,npc.id))return false;
      const matching=()=>st.chat.filter(row=>row?.id===fact.messageId);
      const accepted=row=>row?.speakerId===npc.id&&row?.name===npc.name&&row?.sourceTag==="ambient_npc_chat"&&
        (row.text===fact.statement||row.text?.startsWith(fact.statement+"; "));
      const before=matching();
      if(before.length>0){
        // A previous synchronous append may have succeeded before its marker.
        // Do not duplicate or bless an unrelated/mismatched message.
        if(before.length!==1||!accepted(before[0]))return false;
      }else{
        let mood="";
        try{
          if(typeof Game.NPCSpeech?.generateRuntimeNpcLine==="function"&&typeof Game.NPCSpeech?.makeCtx==="function"){
            mood=String(Game.NPCSpeech.generateRuntimeNpcLine(Game.NPCSpeech.makeCtx(npc,{source:"battle_reply",block:fact.block,channel:"battle"}),"")||"").trim();
          }
        }catch(_){}
        const text=fact.statement+(mood?"; "+mood:"");
        try{UI.pushChat({id:fact.messageId,name:npc.name,text,system:false,speakerId:npc.id,sourceTag:"ambient_npc_chat",preserveText:true});}catch(_){}
        const after=matching();
        if(after.length!==1||!accepted(after[0])||after[0].text!==text)return false;
      }
      if(owner){
        reactions=owner.ordinaryOwnReactionIds||(owner.ordinaryOwnReactionIds={});
        reactions[npc.id]=fact.messageId;
        Game.NPC?.rememberOwnOrdinaryRound?.(owner);
      }
      const memory=npc.ordinaryOwnMemory?.[fact.opponentId];
      if(memory?.eventId===fact.eventId)memory.reactionId=fact.messageId;
      try{Game.OrdinaryWorld?.captureConfirmed?.();}catch(_){}
      return true;
    }

    function emitOrdinaryWitnessReaction(npc){
      const st=getStateSafe(),fact=Game.NPC?.ordinaryWitnessFact?.(npc);
      if(!st||!fact||fact.reactionId)return false;
      const matches=()=>st.chat.filter(row=>row.id===fact.messageId);
      const accepted=row=>row?.speakerId===npc.id&&row.name===npc.name&&row.sourceTag==="ambient_npc_chat"&&row.text===fact.statement;
      const old=matches();
      if(old.length){if(old.length!==1||!accepted(old[0]))return false;}
      else{
        try{UI.pushChat({id:fact.messageId,name:npc.name,text:fact.statement,system:false,speakerId:npc.id,sourceTag:"ambient_npc_chat",preserveText:true});}catch(_){}
        const next=matches();if(next.length!==1||!accepted(next[0]))return false;
      }
      const memory=npc.ordinaryWitnessMemory;
      if(memory?.eventId!==fact.eventId)return false;
      memory.reactionId=fact.messageId;
      try{Game.OrdinaryWorld?.captureConfirmed?.();}catch(_){}
      return true;
    }

    function scheduleNpcChat() {
      // Chat tempo: 3-20s (x2 activity).
      const delay = 3000 + Math.floor(Math.random() * 17001);

      npcChatTimer = setTimeout(() => {
        // If we are not live anymore, do not die: retry.
        if (!isLive()) {
          scheduleNpcChat();
          return;
        }

        // Don't inject NPC chat while the player is clicking battle options.
        if (isInBattleDecision()) {
          npcChatTimer = setTimeout(() => scheduleNpcChat(), 1200);
          return;
        }

        // Global NPC chat cooldown guard (prevents bursts across restarts)
        try {
          if (Game.__A && typeof Game.__A.canNpcChat === "function" && !Game.__A.canNpcChat()) {
            npcChatTimer = setTimeout(() => scheduleNpcChat(), 1200);
            return;
          }
        } catch (_) {}

        if (!S.lastPlayerMessageAt || Date.now() - S.lastPlayerMessageAt > 1200) {
          try {
            if (Game.NPC && typeof Game.NPC.randomAny === "function" && typeof Game.NPC.generateChatLine === "function") {
              let npc = (typeof Game.NPC.randomForChat === "function") ? Game.NPC.randomForChat() : Game.NPC.randomAny();
              if (npc && !autoNpcAllowed(npc)) {
                scheduleNpcChat();
                return;
              }
              // Cop frequency is controlled by NPC.randomForChat weights (cops are ~3x rarer).
              // Bandit speaks rarer than Toxic; Mafioso is extremely rare and event-like
              if (npc && npc.role === "bandit" && Math.random() < 0.5) {
                scheduleNpcChat();
                return;
              }
              if (npc && npc.role === "mafia" && Math.random() < 0.85) {
                scheduleNpcChat();
                return;
              }
              if (npc && npc.name) {
                try {
                  if (Game.__A && typeof Game.__A.isNpcJailed === "function" && Game.__A.isNpcJailed(npc.id)) {
                    scheduleNpcChat();
                    return;
                  }
                } catch (_) {}
                if(emitOwnOrdinaryRoundReaction(npc)||emitOrdinaryWitnessReaction(npc)||Game.OrdinaryStickers?.maybeNpcChatSticker?.(npc)){
                  try { if (Game.__A && typeof Game.__A.markNpcChat === "function") Game.__A.markNpcChat(); } catch (_) {}
                }else{
                  const text = Game.NPC.generateChatLine(npc,{ordinaryAddressedAmbient:true});
                  if (text != null && String(text).trim().length > 0) {
                    UI.pushChat({ name: npc.name, text: String(text), system: false, speakerId: npc.id, sourceTag: "ambient_npc_chat" });
                    try { if (Game.__A && typeof Game.__A.markNpcChat === "function") Game.__A.markNpcChat(); } catch (_) {}
                  }
                }
              }
            }
          } catch (e) {
            // Keep loops alive, but surface errors occasionally.
            warnOnce("npcChat", "[ui-loops] NPC chat loop error", e);
          }
        }

        scheduleNpcChat();
      }, delay);
    }

    function scheduleNpcDm() {
      const delay = 70_000 + Math.floor(Math.random() * 50_000);
      npcDmTimer = setTimeout(() => {
        if (!isLive()) {
          scheduleNpcDm();
          return;
        }
        try {
          const st = getStateSafe();
          if (!st) { scheduleNpcDm(); return; }
          st.npc = st.npc || {};
          const last = st.npc.lastDmAt || 0;
          if (Date.now() - last < 60_000) { scheduleNpcDm(); return; }

          const npc = (Game.NPC && typeof Game.NPC.pickReactingNpc === "function")
            ? Game.NPC.pickReactingNpc()
            : null;
          if (!autoNpcAllowed(npc) || !npc.id || !npc.name) { scheduleNpcDm(); return; }
          if (Game.__A && typeof Game.__A.isNpcJailed === "function" && Game.__A.isNpcJailed(npc.id)) {
            scheduleNpcDm();
            return;
          }

          if(Game.OrdinaryStickers?.maybeNpcDmSticker?.(npc)){
            st.npc.lastDmAt=Date.now();
            if(typeof UI.requestRenderAll==="function")UI.requestRenderAll();
            scheduleNpcDm();return;
          }
          let text = "";
          if (Game.NPC) {
            if (npc.role === "toxic" || npc.role === "bandit") {
              text = (typeof Game.NPC.generateVillainQuestion === "function")
                ? Game.NPC.generateVillainQuestion(npc)
                : "";
              st.dm = st.dm || {};
              st.dm.villainQuestion = st.dm.villainQuestion || {};
              if (text) st.dm.villainQuestion[npc.id] = true;
            } else if (typeof Game.NPC.generateDmLine === "function") {
              text = Game.MiniOnboarding?.sadDmIntroduction?.(npc) || Game.NPC.generateDmLine(npc, { source: "dm", block: "neutral", channel: "dm" });
            }
          }
          if (text && Game.__A && typeof Game.__A.pushDm === "function") {
            Game.__A.pushDm(npc.id, npc.name, String(text), { isSystem: false, playerId: npc.id });
            st.npc.lastDmAt = Date.now();
            // The native pushDm mutates the log but does not render it. Queue
            // the normal UI pass so a visible new incoming row can be learned.
            if (typeof UI.requestRenderAll === "function") UI.requestRenderAll();
          }
        } catch (_) {}
        scheduleNpcDm();
      }, delay);
    }

    function pickBattleOpponentId(excludeIds) {
      const st = (window.Game && Game.__S) ? Game.__S : null;
      const players = st && st.players ? st.players : null;
      if (!players) return null;

      const ids = Object.keys(players).filter(id => {
        if (!id || id === "me") return false;
        if (excludeIds && excludeIds.has(id)) return false;
        // Use the same existing ordinary territory admission in both the
        // normal and fallback candidate pools; the Core still rechecks.
        const allowed=Game.OrdinaryTerritory?.checkPersonal(id,"npc",false);
        if(allowed&&!allowed.ok&&!Game.OrdinaryTerritory?.canOffer?.(id))return false;
        return !villainInitiativePaused() || autoNpcAllowed(players[id]);
      });
      if (ids.length === 0) return null;

      // Exclude only roles that should not auto-start battles.
      const eligible = ids.filter(id => {
        const p = players[id];
        const isNpc = !!(p && (p.npc === true || p.type === "npc"));
        if (!isNpc) return false;
        const role = (p && (p.role || p.type)) ? String(p.role || p.type) : "";
        try {
          if (Game.__A && typeof Game.__A.isNpcJailed === "function" && Game.__A.isNpcJailed(id)) return false;
        } catch (_) {}
        try {
          const cdMap = st.battleCooldowns || {};
          const last = cdMap[id] || 0;
          if (last && (Date.now() - last) < 3 * 60 * 1000) return false;
        } catch (_) {}
        return role !== "cop" && role !== "police" && role !== "mafioso" && role !== "mafia";
      });

      const pool = eligible.length ? eligible : (villainInitiativePaused() ? [] : ids);
      if (!pool.length) return null;

      // Weighted pick: Toxic is more likely to be selected as an initiator, but no spam.
      // Uses Util.pickWeighted if present.
      const meInf = st && st.me && Number.isFinite(st.me.influence) ? (st.me.influence | 0) : 0;
      const revengeUntil = (st && st.revengeUntil) ? (st.revengeUntil | 0) : 0;
      const revengeOn = Date.now() < revengeUntil;

      const w = pool.map(id => {
        const p = players[id];
        const role = (p && (p.role || p.type)) ? String(p.role || p.type) : "";
        const oppInf = (p && Number.isFinite(p.influence)) ? (p.influence | 0) : 0;
        let weight = 1;
        if (role === "toxic") weight = 1.0;
        else if (role === "bandit") weight = 0.8;
        else if (role === "cop" || role === "police") weight = 0;

        // If my influence is much higher, reduce chances from weaker NPCs.
        const diff = meInf - oppInf;
        if (diff >= 10) weight *= 0.1;
        else if (diff >= 6) weight *= 0.3;
        else if (diff >= 3) weight *= 0.6;

        // Revenge spike after jail: toxic/bandit appear more often.
        if (revengeOn && (role === "toxic" || role === "bandit")) weight *= 2.0;
        return { item: id, weight };
      }).filter(x => x.weight > 0);

      if (!w.length) return pool[Math.floor(Math.random() * pool.length)];

      if (Game.Util && typeof Game.Util.pickWeighted === "function") {
        return Game.Util.pickWeighted(w);
      }

      // Fallback weighted pick
      let sum = 0;
      for (const x of w) sum += x.weight;
      let r = Math.random() * sum;
      for (const x of w) {
        r -= x.weight;
        if (r <= 0) return x.item;
      }
      return w[w.length - 1].item;
    }

    function runNpcBattleOnce(opts = {}) {
      logGenTick();
      const snapshot = getEconomySnapshot();
      const lowState = updateLowEconomyState(snapshot);
      ensureLowEconomyActions(lowState.enabled);

      if (!isLive()) {
        logGenSkip("not_live", snapshot);
        return { skipped: true, reason: "not_live", lowEconomy: lowState.enabled };
      }

      // Don't start new incoming battles while the player is choosing in an active battle.
      if (isInBattleDecision()) {
        logStallDiag();
        logGenSkip("in_battle_decision", snapshot);
        return { skipped: true, reason: "in_battle_decision", lowEconomy: lowState.enabled, stall: true };
      }

      // Global NPC action cooldown guard
      if (!canNpcBattleAct()) {
        logGenSkip("npc_battle_cooldown", snapshot);
        return { skipped: true, reason: "npc_battle_cooldown", lowEconomy: lowState.enabled };
      }

      if (lowState.enabled && Math.random() > 0.25) {
        logGenSkip("low_econ_skip_battle", snapshot);
        return { skipped: true, reason: "low_econ_skip_battle", lowEconomy: lowState.enabled };
      }

      if (!Game.Conflict || typeof Game.Conflict.incoming !== "function") {
        warnOnce("noIncoming", "[ui-loops] Game.Conflict.incoming is not available yet (check script order)");
        logGenSkip("no_incoming_fn", snapshot);
        return { skipped: true, reason: "no_incoming_fn", lowEconomy: lowState.enabled };
      }

      const tried = new Set();
      let battle = null;
      let incomingRes = null;
      let oppId = null;
      for (let i = 0; i < 3; i++) {
        oppId = pickBattleOpponentId(tried);
        if (!oppId) break;
        tried.add(oppId);
        if(Game.OrdinaryTerritory?.canOffer?.(oppId)){
          const invitation=Game.OrdinaryTerritory.propose(oppId);
          if(invitation.ok){markNpcBattleAct();try{Game.__A?.markNpcAction?.();}catch(_){}
            return {created:true,type:"ordinary_territory_offer",oppId,offerId:invitation.offer.id,lowEconomy:lowState.enabled};
          }
        }
        // Compatibility: some builds accept (id) only
        try {
          incomingRes = Game.Conflict.incoming(oppId, { pinned: false, lowEconomyFree: lowState.enabled, lowEconomy: lowState.enabled, inlineDraftExchange: true });
        } catch (_) {
          incomingRes = Game.Conflict.incoming(oppId);
        }
        if (incomingRes && incomingRes.ok === true) {
          battle = incomingRes.battle || null;
        } else if (incomingRes && (incomingRes.id || incomingRes.battleId)) {
          battle = incomingRes;
        } else {
          battle = null;
        }
        if (battle) break;
      }

      if (!oppId) {
        logGenSkip("no_opponent", snapshot);
        return { skipped: true, reason: "no_opponent", lowEconomy: lowState.enabled };
      }

      if (!battle) {
        logGenSkip("incoming_null", snapshot);
        return { skipped: true, reason: "incoming_null", lowEconomy: lowState.enabled, oppId };
      }

      markNpcBattleAct();
      try { if (Game.__A && typeof Game.__A.markNpcAction === "function") Game.__A.markNpcAction(); } catch (_) {}
      // If Bandit initiated, add a short local cooldown to avoid clustering
      try {
        const st2 = (window.Game && Game.__S) ? Game.__S : null;
        const p2 = st2 && st2.players ? st2.players[oppId] : null;
        if (p2 && p2.role === "bandit" && Game.__A && typeof Game.__A.markNpcAction === "function") {
          // extra mark to space out bandit appearances
          Game.__A.markNpcAction();
        }
      } catch (_) {}
      // Extra spacing for Mafioso to avoid clustering
      try {
        const st3 = (window.Game && Game.__S) ? Game.__S : null;
        const p3 = st3 && st3.players ? st3.players[oppId] : null;
        if (p3 && p3.role === "mafia" && Game.__A && typeof Game.__A.markNpcAction === "function") {
          // double mark to extend cooldown window
          Game.__A.markNpcAction();
        }
      } catch (_) {}

      // Optional: add a short NPC line when a battle is created.
      const st = (window.Game && Game.__S) ? Game.__S : null;
      const p = st && st.players ? st.players[oppId] : null;
      const inlineDraftShown = !!(p && UI.showIncomingLocalDraftDuelInChat?.(battle, p));
      if (p && p.name && !inlineDraftShown) {
        try {
          if (Game.NPC && typeof Game.NPC.generateChatLine === "function") {
            const line = Game.NPC.generateChatLine(p, { source: "battle_reply", block: "threats", channel: "battle" });
            if (line != null && String(line).trim().length > 0) {
              UI.pushChat({ name: p.name, text: String(line), system: false });
            }
          }
        } catch (_) {}
      }

      logGenCreated({
        type: "incoming_battle",
        costPoints: 0,
        targetId: "me",
        sourceId: oppId,
        lowEconomy: lowState.enabled
      });

      return {
        created: true,
        type: "incoming_battle",
        battleId: battle.id || battle.battleId || null,
        oppId,
        lowEconomy: lowState.enabled
      };
    }

    function scheduleNpcRematchResponse() {
      // Check pending rematch requests every 3-8s and auto-respond from NPC side
      const delay = 3000 + Math.floor(Math.random() * 5001);
      npcRematchTimer = setTimeout(() => {
        if (!isLive()) {
          scheduleNpcRematchResponse();
          return;
        }

        try {
          const st = getStateSafe();
          if (!st || !Array.isArray(st.battles)) {
            scheduleNpcRematchResponse();
            return;
          }

          // Find battles with pending rematch requests where responder is NPC
          for (const b of st.battles) {
            if (!b || !b.rematch) continue;
            const rem = b.rematch;
            if (!rem.requestedAt || rem.decided === true) continue;

            // Check if responder (opponentId) is NPC
            const responderId = rem.opponentId || null;
            if (!responderId || responderId === "me") continue;

            const responder = (st.players && st.players[responderId]) ? st.players[responderId] : null;
            const isNpc = !!(responder && (responder.npc === true || responder.type === "npc"));
            if (!isNpc) continue;

            // Check if enough time passed since request (2-5s delay for realism)
            const elapsed = Date.now() - (rem.requestedAt || 0);
            const minDelay = 2000 + Math.floor(Math.random() * 3001);
            if (elapsed < minDelay) continue;

            // NPC decision: accept with some probability (70% accept, 30% decline)
            const acceptProb = 0.7;
            const accept = Math.random() < acceptProb;

            // Call respondRematch via API (pass responderId for NPC)
            if (Game.Conflict && typeof Game.Conflict.respondRematch === "function") {
              try {
                const result = Game.Conflict.respondRematch(b.id, accept, responderId);
                if (result && result.ok) {
                  // Optional: add NPC chat line about rematch decision
                  try {
                    if (responder && responder.name && UI && typeof UI.pushChat === "function") {
                      const line = accept ? "Иду на реванш." : "На реванш не иду.";
                      UI.pushChat({ name: responder.name, text: line, system: false });
                    }
                  } catch (_) {}
                }
              } catch (e) {
                warnOnce("npcRematch", "[ui-loops] NPC rematch response error", e);
              }
            }
          }
        } catch (e) {
          warnOnce("npcRematchLoop", "[ui-loops] NPC rematch loop error", e);
        }

        scheduleNpcRematchResponse();
      }, delay);
    }

    function scheduleNpcRematchRequest() {
      // NPCs request rematch after losing (with escalating cost) every 10-20s
      const delay = 10000 + Math.floor(Math.random() * 10001);
      npcRematchRequestTimer = setTimeout(() => {
        if (!isLive()) {
          scheduleNpcRematchRequest();
          return;
        }

        try {
          const st = getStateSafe();
          if (!st || !Array.isArray(st.battles)) {
            scheduleNpcRematchRequest();
            return;
          }

          // Find resolved battles where NPC lost (eligible for rematch).
          const eligibleBattles = st.battles.filter(b => {
            if (!b || !b.resolved || b.rematchOf) return false;
            // NPC lost if: result="win" and fromThem=true (player won incoming battle)
            // OR result="lose" and fromThem=false (player won outgoing battle)
            const npcLost = (b.result === "win" && b.fromThem === true) || (b.result === "lose" && b.fromThem === false);
            if (!npcLost) return false;

            // Check if opponent is NPC
            const npcId = b.opponentId;
            if (!npcId || npcId === "me") return false;
            const npc = (st.players && st.players[npcId]) ? st.players[npcId] : null;
            const isNpc = !!(npc && (npc.npc === true || npc.type === "npc"));
            if (!isNpc || !autoNpcAllowed(npc)) return false;

            // Skip if there's already an undecided rematch request
            if (b.rematch && b.rematch.requestedAt && b.rematch.decided !== true) return false;

            return true;
          });

          if (eligibleBattles.length === 0) {
            scheduleNpcRematchRequest();
            return;
          }

          // Pick a random eligible battle
          const b = eligibleBattles[Math.floor(Math.random() * eligibleBattles.length)];
          const npcId = b.opponentId;
          const npc = (st.players && st.players[npcId]) ? st.players[npcId] : null;

          // 40% chance to request rematch
          if (Math.random() < 0.4) {
            try {
              if (Game.Conflict && typeof Game.Conflict.requestRematch === "function") {
                const result = Game.Conflict.requestRematch(b.id, npcId);
                if (result && result.ok) {
                  // Optional: add NPC chat line about requesting rematch
                  try {
                    if (npc && npc.name && UI && typeof UI.pushChat === "function") {
                      const lines = ["Реванш?"];
                      const line = lines[Math.floor(Math.random() * lines.length)];
                      UI.pushChat({ name: npc.name, text: line, system: false });
                    }
                  } catch (_) {}
                }
              }
            } catch (e) {
              warnOnce("npcRematchReq", "[ui-loops] NPC rematch request error", e);
            }
          }
        } catch (e) {
          warnOnce("npcRematchReqLoop", "[ui-loops] NPC rematch request loop error", e);
        }

        scheduleNpcRematchRequest();
      }, delay);
    }

    function scheduleNpcBattle() {
      // Battle tempo: 50-110s (slower cadence x2).
      npcBattleTimer = setTimeout(() => {
        try { runNpcBattleOnce({ source: "timer" }); } catch (e) { warnOnce("npcBattle", "[ui-loops] NPC battle loop error", e); }
        scheduleNpcBattle();
      }, 25000 + Math.floor(Math.random() * 30001));
    }

    function safeEventNpcPool() {
      // Prefer deterministic list if available
      if (Game.NPC && typeof Game.NPC.getAll === "function") {
        const all = Game.NPC.getAll() || [];
        const safe = all.filter(p => {
          if (villainInitiativePaused() && !autoNpcAllowed(p)) return false;
          const roleRaw = (p && (p.role || p.type)) ? String(p.role || p.type) : "";
          const role = roleRaw.trim().toLowerCase();
          const name = (p && p.name) ? String(p.name).trim().toLowerCase() : "";
          // Exclude special/trap roles from events by default (normalize role + name fallbacks)
          if (role === "cop" || role === "police") return false;
          if (role === "bandit" || role === "toxic") return false;
          if (role === "mafioso" || role === "mafia") return false;
          // Name-based fallback (in case role is missing)
          if (name === "cop" || name === "коп" || name.includes("коп")) return false;
          return true;
        });
        return safe;
      }
      return [];
    }

    function pickSafeEventNpc() {
      const safe=safeEventNpcPool();
      if (safe.length >= 2) return safe[Math.floor(Math.random() * safe.length)];
      if (safe.length === 1) return safe[0];
      // During the temporary pause, no ordinary candidate means no event.
      if (villainInitiativePaused()) return null;
      // Fallback
      if (Game.NPC && typeof Game.NPC.randomNonCop === "function") return Game.NPC.randomNonCop();
      if (Game.NPC && typeof Game.NPC.randomAny === "function") return Game.NPC.randomAny();
      return null;
    }

    // Only the target of an already scheduled ordinary round can change.
    // Do not add timers, rounds, effects, or a second relationship store.
    function ordinaryMemoryTarget(a,b) {
      try {
        if(!["npc_hot","npc_weak"].includes(a?.id))return b;
        const st=getStateSafe(), npc=Game.NPC;
        const ordinary=p=>p?.npc===true&&p.role==="crowd"&&st?.players?.[p.id]===p&&autoNpcAllowed(p)&&
          ["y","o","r"].includes(Game.Data?.allowedColorsByInfluence?.(p.influence,p.role)?.[0])&&
          Game.Data.allowedColorsByInfluence(p.influence,p.role).length===1;
        if(!ordinary(a)||!ordinary(b)||typeof npc?.ordinaryPairMemory!=="function")return b;
        const busy=p=>(st.events||[]).some(e=>e&&[e.aId,e.bId].includes(p.id)&&
          (e.canonicalNpcRound===true?e.canonicalNpcStage!=="complete":e.state!=="resolved"))||
          (st.battles||[]).some(battle=>battle?.opponentId===p.id&&!(battle.finished===true&&battle.resolved===true));
        if(busy(a)||busy(b))return b;
        const safe=safeEventNpcPool().filter(p=>p.id!==a.id&&ordinary(p)&&!busy(p));
        if(!safe.includes(b))return b;
        const memory=p=>npc.ordinaryPairMemory(a,p);
        if(a.id==="npc_weak"){
          if(memory(b)?.block!=="defeat")return b;
          // No alternative? Do not change normal scheduler availability.
          const alternatives=safe.filter(p=>p!==b&&memory(p)?.block!=="defeat");
          return alternatives[0]||b;
        }
        const latest=npc.ownOrdinaryRoundFact?.(a);
        if(!latest||!npc.ordinaryPairMemory(a,st.players[latest.opponentId]))return b;
        // Prefer an older loss only after an intervening own round, so the
        // remembered defeat cannot force an immediate chain of rematches.
        const candidates=safe.filter(p=>p.id!==latest.opponentId&&memory(p)?.block==="defeat");
        candidates.sort((p,q)=>memory(q).createdAt-memory(p).createdAt||p.id.localeCompare(q.id));
        return candidates[0]||b;
      }catch(_){return b;}
    }

    // Prospective ordinary NPC exchange, not active until the authoritative
    // owner and crowd/other-rank contracts are integrated. The caller supplies
    // the existing scheduler's chosen NPC pair and authoritative battle clock.
    function prepareCanonicalNpcExchange(a, b, options) {
      const st = getStateSafe(), D = Game.Data, draft = Game.LocalDraftDuel;
      const lifecycleApi = globalThis.TacticalCombatLifecycleV1;
      const resolver = Game.TacticalCombatV1;
      const validNpc = actor => actor && actor.npc === true && actor.role === "crowd" &&
        st && st.players?.[actor.id] === actor && actor.id !== st.me?.id && actor.id !== "me" && autoNpcAllowed(actor);
      if (!validNpc(a) || !validNpc(b) || a.id === b.id) return { ok: false, reason: "ordinary_pair_required" };
      if (!options || typeof options.battleId !== "string" || !Number.isSafeInteger(options.now) ||
          !Number.isSafeInteger(options.deadlineAt) || options.deadlineAt <= options.now ||
          !D || typeof D.allowedColorsByInfluence !== "function" || typeof D.pick !== "function" ||
          !draft || typeof draft.playerLine !== "function" || !lifecycleApi || typeof lifecycleApi.createLifecycle !== "function" || !resolver) {
        return { ok: false, reason: "round_dependencies_not_ready" };
      }
      const colors = [a,b].map(actor => D.allowedColorsByInfluence(actor.influence,actor.role));
      if (!colors.every(x=>Array.isArray(x)&&x.length===1&&["y","o","r"].includes(x[0]))) return { ok: false, reason: "rank_not_connected" };
      const choose = typeof options.pick === "function" ? options.pick : values=>D.pick(values);
      const attacks = ["N","P","T"], defenses = ["S","C","G"];
      const turns = [];
      for (const [side, actor] of [["A",a],["B",b]]) {
        const color=colors[side==="A"?0:1][0];
        const attackIndex = choose([0,1,2]), defenseIndex = choose([0,1,2]);
        if (![0,1,2].includes(attackIndex) || ![0,1,2].includes(defenseIndex)) return { ok: false, reason: "choice_not_in_catalog" };
        const attackText = draft.playerLine("attack",attackIndex,side==="B"), defenseText = draft.playerLine("defense",defenseIndex,side==="B");
        if (!attackText || !defenseText) return { ok: false, reason: "missing_existing_offer" };
        turns.push({side,actorId:actor.id,selection:{attackColor:color,defenseColor:color,attackType:attacks[attackIndex],defenseType:defenses[defenseIndex],role:actor.role},attackText,defenseText});
      }
      const lifecycle = lifecycleApi.createLifecycle(resolver);
      const created = lifecycle.createBattle({battleId:options.battleId,participants:{A:{id:a.id,role:a.role},B:{id:b.id,role:b.role}},createdAt:options.now,deadlineAt:options.deadlineAt});
      if (!created.ok) return created;
      let state = created.state;
      for (const turn of turns) {
        const committed = lifecycle.execute(state,{commandId:options.battleId+":commit:"+turn.side,expectedVersion:state.version,type:"commit",actorId:turn.actorId,participantId:turn.actorId,selection:turn.selection},options.now);
        if (!committed.ok) return committed;
        state = committed.state;
      }
      const revealed = lifecycle.execute(state,{commandId:options.battleId+":reveal",expectedVersion:state.version,type:"reveal",actorId:"system"},options.now);
      if (!revealed.ok) return revealed;
      state = revealed.state;
      if (state.socialVoteTrigger === "NONE") {
        const finalized = lifecycle.execute(state,{commandId:options.battleId+":finalize",expectedVersion:state.version,type:"finalize",actorId:"system",recognizedOutcome:state.mechanicalOutcome},options.now);
        if (!finalized.ok) return finalized;
        state = finalized.state;
      }
      // Presentation is existing ready phrases, not an alternative result source.
      const [A,B] = turns;
      const lines = [{actorId:A.actorId,kind:"attack",text:A.attackText},{actorId:B.actorId,kind:"defense",text:B.defenseText},{actorId:B.actorId,kind:"attack",text:B.attackText},{actorId:A.actorId,kind:"defense",text:A.defenseText}];
      return {ok:true,state,lines};
    }

    // Existing world event is the only owner of the ordinary NPC round.
    // It is also the existing Events ballot when mechanical result is DRAW.
    function appendCanonicalNpcChat(owner, phase) {
      const st=getStateSafe(),state=owner?.canonicalFinalState,lines=owner?.canonicalRoundLines;
      if(!owner||!state||!st?.events?.includes(owner)||owner.id!==state.battleId||!Array.isArray(lines)||lines.length!==4) return false;
      const a=st.players?.[state.participants.A.id],b=st.players?.[state.participants.B.id];
      if(!a||!b||a.npc!==true||b.npc!==true||a.role!=="crowd"||b.role!=="crowd"||a.id===b.id) return false;
      const isDraw=state.mechanicalOutcome==="DRAW", eventId=owner.id,finalId=eventId+":final";
      const key=phase==="reveal"?"canonicalNpcRevealChatReceipt":"canonicalNpcChatReceipt";
      if(owner[key]) return owner[key].status==="published";
      let messages=[];
      if(phase==="reveal" || !isDraw) messages=lines.map((line,index)=>({id:eventId+":line:"+index,battleId:eventId,name:st.players[line.actorId]?.name,text:line.text,speakerId:line.actorId,sourceTag:"npc_canonical_exchange",preserveText:true,system:false}));
      if(phase==="reveal") {
        if(!isDraw||owner.state!=="open")return false;
        const D=Game.Data,t=typeof D?.t==="function"?D.t:k=>k;
        messages.push({id:eventId+":reveal",eventId,battleId:eventId,name:"Система",text:(String(t("tie_chat_start")||"")+" "+String(t("tie_call_to_action")||"")).trim(),system:true,action:"event"});
      } else {
        const receipt=owner.canonicalNpcDecisiveEffectsReceipt;
        if(receipt?.status!=="applied"||receipt.eventId!==finalId||!Game.Data?.SYS) return false;
        const recognized=receipt.recognizedOutcome;
        if(isDraw && owner.canonicalNpcRevealChatReceipt?.status!=="published")return false;
        const winner=recognized==="A_WIN"?a:b,loser=winner===a?b:a;
        const text=recognized==="DRAW"?Game.Data.SYS.npcBattleEndDraw(a.name,b.name):Game.Data.SYS.npcBattleEndWin(winner.name,loser.name);
        messages.push({id:finalId+":summary",battleId:eventId,name:"Система",text,system:true,sourceTag:"npc_canonical_exchange"});
      }
      if(messages.some(msg=>!msg.name||!msg.text||st.chat.some(old=>old?.id===msg.id)))return false;
      owner[key]={eventId,status:"appending"};
      for(const msg of messages){UI.pushChat(msg);if(st.chat.filter(old=>old?.id===msg.id&&old.text===msg.text).length!==1){owner[key].status="review_required";return false;}}
      owner[key].status="published";return true;
    }

    function markCanonicalReview(owner,reason){
      owner.canonicalNpcStage="review_required";owner.canonicalNpcFailure=String(reason||"uncertain");owner.closed=true;
      owner.state="review_required";
      return false;
    }
    UI.finishLocalCanonicalNpcRound = owner => {
      if(!owner?.canonicalNpcRound || owner.canonicalNpcStage==="review_required")return false;
      try {
      const Econ=Game._ConflictEconomy,A=Game.__A;
      if(typeof Econ?.applyCanonicalNpcFinalConsequencesOnce!=="function"||typeof A?.applyOrdinaryNpcRepConversion!=="function")return markCanonicalReview(owner,"existing_effect_owner_unavailable");
      const result=Econ.applyCanonicalNpcFinalConsequencesOnce(owner.id,A.applyOrdinaryNpcRepConversion);
      if(result?.ok!==true)return markCanonicalReview(owner,result?.reason);
      if(!appendCanonicalNpcChat(owner,"final"))return markCanonicalReview(owner,"chat_not_confirmed");
      owner.canonicalLocalTerminal={eventId:owner.id+":final",recognizedOutcome:owner.canonicalNpcDecisiveEffectsReceipt.recognizedOutcome,
        mechanicalOutcome:owner.canonicalFinalState.mechanicalOutcome,source:owner.canonicalLocalRecognition?.source||"canonical_local_no_vote"};
      owner.canonicalNpcStage="complete";
      Game.NPC?.rememberOwnOrdinaryRound?.(owner);
      Game.NPC?.rememberOrdinaryWitnesses?.(owner);
      // Presentation only: preserve the completed exchange in the existing
      // ordinary profile archive without replaying effects during restoration.
      try{Game.OrdinaryHistory?.forState?.(getStateSafe())?.captureNpcRound?.(owner,getStateSafe());}catch(_){}
      try{Game.OrdinaryWorld?.captureConfirmed?.();}catch(_){}
      return true;
      } catch (_) { return markCanonicalReview(owner,"completion_uncertain"); }
    };

    function startLocalCanonicalNpcRound(a,b){
      const st=getStateSafe();
      if(st?.events?.some(e=>e?.canonicalNpcStage==="review_required"))return {ok:false,reason:"canonical_owner_review_required"};
      if(![a,b].every(actor=>actor?.npc===true&&actor.role==="crowd"))return {ok:false,reason:"ordinary_pair_required"};
      if(typeof Game.Data?.allowedColorsByInfluence!=="function")return {ok:false,reason:"round_dependencies_not_ready"};
      const colors=[a,b].map(actor=>Game.Data.allowedColorsByInfluence(actor.influence,actor.role));
      if(!colors.every(x=>Array.isArray(x)&&x.length===1&&["y","o","r"].includes(x[0])))return {ok:false,reason:"rank_not_connected"};
      const nowMs=Date.now(),id=`ed_npc_${nowMs}_${Math.floor(Math.random()*9999)}`;
      if(!st||st.events?.some(e=>e?.id===id))return {ok:false,reason:"round_id_unavailable"};
      const round=prepareCanonicalNpcExchange(a,b,{battleId:id,now:nowMs,deadlineAt:nowMs+3600000});
      if(!round.ok)return round;
      const draw=round.state.mechanicalOutcome==="DRAW";
      let owner;
      if(draw){
        owner=Game.Events?.makeNpcEvent?.(a.id,b.id);
        if(!owner)return {ok:false,reason:"existing_crowd_unavailable"};
        owner.id=id;owner.refId=id;owner.endsAt=nowMs+60000;owner.crowd.endAt=owner.endsAt;
        owner.crowd.cap=7;owner.crowd.ordinaryLocalBallot=true;owner.crowd.ordinaryStyleJudgesVersion="ordinary_style_v1";owner.crowd.totalPlayers=Object.values(st.players||{}).length;
        owner.skipSys=true;
      }else owner={id,kind:"canonicalNpc",type:"canonicalNpc",state:"resolved",resolved:true,closed:true,aId:a.id,bId:b.id,createdAt:nowMs,resolveAt:nowMs};
      owner.canonicalNpcRound=true;owner.canonicalFinalState=round.state;owner.canonicalRoundLines=round.lines;
      if(draw){
        Game.Events.addEvent(owner);if(!st.events.includes(owner))return {ok:false,reason:"event_owner_rejected"};
        owner.canonicalNpcStage="voting";
        let revealed=false;try{revealed=appendCanonicalNpcChat(owner,"reveal");}catch(_){}
        if(!revealed){markCanonicalReview(owner,"reveal_chat_not_confirmed");return {ok:false,reason:"canonical_owner_review_required",ownerCreated:true,eventId:id};}
      }else{
        if(typeof Game.__A?.upsertEvent!=="function")return {ok:false,reason:"event_owner_unavailable"};const stored=Game.__A.upsertEvent(owner);if(stored!==owner)return {ok:false,reason:"event_owner_rejected"};
        if(!UI.finishLocalCanonicalNpcRound(owner))return {ok:false,reason:"canonical_owner_review_required",ownerCreated:true,eventId:id};
      }
      return {ok:true,eventId:id,draw};
    }

    function runNpcEventOnce(opts = {}) {
      logGenTick();
      const snapshot = getEconomySnapshot();
      const lowState = updateLowEconomyState(snapshot);
      ensureLowEconomyActions(lowState.enabled);

      if (!isLive()) {
        logGenSkip("not_live", snapshot);
        return { skipped: true, reason: "not_live", lowEconomy: lowState.enabled };
      }
      if (Game && Game.__D && Game.__D.PAUSE_EVENTS === true) {
        logGenSkip("pause_events", snapshot);
        return { skipped: true, reason: "pause_events", lowEconomy: lowState.enabled };
      }

      // Don't create/announce events only while the player is actively choosing a button.
      if (isInBattleDecision()) {
        logStallDiag();
        logGenSkip("in_battle_decision", snapshot);
        return { skipped: true, reason: "in_battle_decision", lowEconomy: lowState.enabled, stall: true };
      }

      // Global NPC action cooldown guard
      if (!canNpcEventAct()) {
        if (!opts.forceBreaker) {
          logGenSkip("npc_event_cooldown", snapshot);
          return { skipped: true, reason: "npc_event_cooldown", lowEconomy: lowState.enabled };
        }
      }

      const a = pickSafeEventNpc();
      let b = pickSafeEventNpc();

      if (!a || !b) {
        logGenSkip("no_event_npcs", snapshot);
        return { skipped: true, reason: "no_event_npcs", lowEconomy: lowState.enabled };
      }

      // Avoid duplicates
      if (b.id === a.id) {
        let tries = 0;
        while (tries < 6 && b && a && b.id === a.id) {
          b = pickSafeEventNpc();
          tries += 1;
        }
      }

      if (!a || !b || a.id === b.id) {
        logGenSkip("event_same_npc", snapshot);
        return { skipped: true, reason: "event_same_npc", lowEconomy: lowState.enabled };
      }

      let createdEventId = null;
      let createdType = "npc_event";
      let added = false;
      try {
        if (Game.Events && typeof Game.Events.makeNpcEvent === "function") {
          const useEscape = Math.random() < 0.35;
          const ordinaryFlag = Game.SocialConfig?.read?.();
          const ordinaryCanonical = ordinaryFlag?.enabled === false && ordinaryFlag.reason === "FLAG_OFF" && Game.__S?.flags?.stage715Demo !== true;
          if (!useEscape && ordinaryCanonical) {
            const selectedTarget=ordinaryMemoryTarget(a,b);
            const canonical = startLocalCanonicalNpcRound(a,selectedTarget);
            if(canonical.ok){
              b=selectedTarget;
              markNpcEventAct();try{Game.__A?.markNpcAction?.();}catch(_){}
              logGenCreated({type:"npc_canonical_round",costPoints:0,sourceId:a.id,targetId:b.id,lowEconomy:lowState.enabled});
              return {created:true,type:"npc_canonical_round",eventId:canonical.eventId,sourceId:a.id,targetId:b.id,lowEconomy:lowState.enabled};
            }
            // Only unsupported ranks retain the pre-existing branch for now;
            // a started/uncertain canonical path must never create another fight.
            if(canonical.reason!=="rank_not_connected" && canonical.reason!=="ordinary_pair_required" && canonical.reason!=="round_dependencies_not_ready"){
              if(canonical.ownerCreated)markNpcEventAct();
              logGenSkip("npc_canonical_unavailable",snapshot);return {skipped:true,reason:canonical.reason,eventId:canonical.eventId||null,lowEconomy:lowState.enabled};
            }
          }
          let ev = null;
          if (useEscape && typeof Game.Events.makeNpcEscapeEvent === "function") {
            ev = Game.Events.makeNpcEscapeEvent(a.id, b.id);
            if (ev) createdType = "npc_escape";
          }
          if (!ev) ev = Game.Events.makeNpcEvent(a.id, b.id);
          if (ev) {
            createdEventId = ev.id || ev.eventId || null;
            if (Game.Events && typeof Game.Events.addEvent === "function") {
              Game.Events.addEvent(ev);
            }
            added = !!(createdEventId && Game.__S && Array.isArray(Game.__S.events)
              && Game.__S.events.some(x => x && x.id === createdEventId));
          }
        } else {
          // Fallback maker might not return an id
          makeNpcEventFallback(a.id, b.id);
          added = true;
        }
      } catch (_) {}

      if (!added) {
        logGenSkip("event_create_failed", snapshot);
        return { skipped: true, reason: "event_create_failed", lowEconomy: lowState.enabled };
      }

      // Announce the tie in chat with a clickable CTA bound to eventId (if available)
      try {
        if (added) {
          const aName = a && a.name ? String(a.name) : "";
          const bName = b && b.name ? String(b.name) : "";
          const ev = createdEventId ? (Game.__S.events || []).find(x => x && (x.id === createdEventId)) : null;
          const isEscape = !!(ev && (ev.kind === "escape" || ev.type === "escape"));
          const extra = (aName && bName)
            ? ("выбирай, за кого топишь: " + aName + " или " + bName + ".")
            : "выбирай, за кого топишь.";
          if (!isEscape && createdEventId && UI && typeof UI.pushTieCtaToChat === "function") {
            UI.pushTieCtaToChat(createdEventId, extra);
          } else if (UI && typeof UI.pushChat === "function") {
            const text = isEscape
              ? (ev && ev.text ? String(ev.text) : "Толпа решает: свалить или остаться.")
              : ("Тут ничья!!! " + extra);
            UI.pushChat({ name: "Система", text, system: true, isSystem: true, eventId: createdEventId || null });
          }
        }
      } catch (_) {}

      // Nudge the events system to compute initial remaining time immediately
      try {
        if (Game.Events && typeof Game.Events.tick === "function") Game.Events.tick();
      } catch (_) {}

      if (added) {
        markNpcEventAct();
        try { if (Game.__A && typeof Game.__A.markNpcAction === "function") Game.__A.markNpcAction(); } catch (_) {}
      }

      logGenCreated({
        type: createdType,
        costPoints: 0,
        targetId: b.id,
        sourceId: a.id,
        lowEconomy: lowState.enabled
      });

      return {
        created: true,
        type: createdType,
        eventId: createdEventId,
        sourceId: a.id,
        targetId: b.id,
        lowEconomy: lowState.enabled
      };
    }

    function scheduleNpcEventTick() {
      // Keep Events timers moving so NPC-NPC draw votes can resolve.
      // Very light cadence, and pauses while player is choosing battle options.
      npcEventTickTimer = setTimeout(() => {
        try {
          if (!isLive()) {
            scheduleNpcEventTick();
            return;
          }
          if (Game && Game.__D && Game.__D.PAUSE_EVENTS === true) {
            scheduleNpcEventTick();
            return;
          }
          // Tick events (timers, resolution) on every cadence.
          if (Game.Events && typeof Game.Events.tick === "function") {
            Game.Events.tick();
          }

          // Some builds split vote ticking into a separate function.
          // If present, keep it running regardless of whether the player already voted.
          if (Game.Events && typeof Game.Events.tickVotes === "function") {
            Game.Events.tickVotes();
          }

          // IMPORTANT:
          // Do NOT duplicate NPC voting simulation here.
          // `events.js/Events.tick()` already simulates NPC votes and requests render when needed.
          // Duplicating it here causes render storms and can freeze Safari (especially with DevTools open).
        } catch (e) {
          warnOnce("eventsTick", "[ui-loops] Events.tick error", e);
        }
        scheduleNpcEventTick();
      }, 600);
    }

    function makeNpcEventFallback(aId, bId) {
      // If a dedicated events module is missing, create a basic tie-vote event via UI.
      // This prevents "events silent" when Game.Events is not wired yet.
      const endsAtMs = Date.now() + 30000;
      if (typeof UI.signalTieBetween === "function") {
        UI.signalTieBetween(aId, bId, endsAtMs);
      }
    }

    function scheduleNpcEvent() {
      // Events cadence: fixed 24s (x2 activity).
      npcEventTimer = setTimeout(() => {
        try { runNpcEventOnce({ source: "timer" }); } catch (e) { warnOnce("npcEvent", "[ui-loops] NPC event loop error", e); }
        scheduleNpcEvent();
      }, 24000);
    }

    if (Game.__DEV && typeof Game.__DEV === "object") {
      Game.__DEV.__eventGenTickOnce = (opts = {}) => {
        const silentLimit = Number.isFinite(opts.maxSilentStreak) ? (opts.maxSilentStreak | 0) : 90;
        const battleRes = runNpcBattleOnce({ source: "smoke" });
        const eventRes = runNpcEventOnce({ source: "smoke" });
        const battleCreated = !!(battleRes && battleRes.created);
        const eventCreated = !!(eventRes && eventRes.created);
        const created = battleCreated || eventCreated;
        const npc = getNpcRuntime();
        if (npc) {
          npc.silentStreak = Number.isFinite(npc.silentStreak) ? npc.silentStreak : 0;
          if (created) npc.silentStreak = 0;
          else npc.silentStreak += 1;
        }
        const battleReason = battleRes && battleRes.reason ? String(battleRes.reason) : null;
        const eventReason = eventRes && eventRes.reason ? String(eventRes.reason) : null;
        const cooldownOnly = !created
          && battleReason && eventReason
          && battleReason === "npc_battle_cooldown"
          && eventReason === "npc_event_cooldown";
        if (npc && cooldownOnly && npc.silentStreak > silentLimit) {
          try {
            console.warn("EVENT_SILENT_BREAKER_V1", { tick: npc.silentStreak, reason: "silent_streak_limit" });
          } catch (_) {}
          const forced = runNpcEventOnce({ source: "silent_breaker", forceBreaker: true });
          if (forced && forced.created) {
            npc.silentStreak = 0;
            return { battle: battleRes || null, event: forced || null, forced: true };
          }
        }
        return { battle: battleRes || null, event: eventRes || null };
      };
    }

    // Hook into player chat sending to add exactly one NPC reaction per player message
    const originalPushChat = UI.pushChat;
    UI.pushChat = function(msg) {
      // Always append the message first
      try {
        originalPushChat.call(UI, msg);
      } catch (e) {
        warnOnce("pushChatWrap", "[ui-loops] UI.pushChat wrapper failed (originalPushChat)", e);
        return;
      }

      // A typed ordinary local sticker is not a textual player message.
      // The existing append owner has already accepted/rejected its row.
      if (msg?.sourceTag === "ordinary_sticker" && Game.OrdinaryStickers?.validId?.(msg.stickerId)) return;
      // The new typed NPC sticker is never a text message by the player,
      // including a rejected append or a nickname identical to Мемолог.
      if (msg?.sourceTag === "ordinary_npc_sticker") return;
      // A first-lesson script owns these exact rows. Do not generate an
      // unrelated bystander reaction, even if the user's nickname is Райхан.
      if(msg?.sourceTag==="light_onboarding"&&Game.LightOnboardingUI?.active?.()&&
         (/^light-ob-v1:(greeting|expand|reminder|challenge|explain[1-5]|farewell)$/.test(msg.id)&&msg.speakerId==="npc_light_onboarding_rayhan"||
          msg.id==="light-ob-v1:reply"&&msg.speakerId==="me"))return;

      try {
        // Detect player message robustly using the pushed msg + current state
        const meName = (S && S.me && S.me.name) ? String(S.me.name) : "";
        const isMeMsg = !!(msg && (
          msg.from === "me" ||
          msg.speakerId === "me" ||
          (meName && String(msg.name || "") === meName && !msg.system)
        ));

        if (!isMeMsg) return;

        const msgId = (msg && msg.id != null) ? String(msg.id) : ("me-" + Date.now() + "-" + Math.random().toString(16).slice(2));
        if (msgId === lastReactedMsgId) return;
        lastReactedMsgId = msgId;
        S.lastPlayerMessageAt = Date.now();

        if (!(Game.NPC && typeof Game.NPC.generateReactionToMe === "function")) return;

        // Pick reacting NPC (prefer dedicated picker, else fallback)
        let npc = null;
        try {
          if (Game.NPC.pickReactingNpc) npc = Game.NPC.pickReactingNpc();
          else if (Game.NPC.randomForChat) npc = Game.NPC.randomForChat({ excludeRoles: ["cop", "police"] });
          else if (Game.NPC.randomAny) npc = Game.NPC.randomAny();
        } catch (_) {}

        if (!autoNpcAllowed(npc) || !npc.name) return;

        const text = Game.NPC.generateReactionToMe(npc, meName);
        if (text != null && String(text).trim().length > 0) {
          // Avoid recursive reaction: this call will go through wrapper but won't match isMeMsg
          UI.pushChat({ name: npc.name, text: String(text), system: false, speakerId: npc.id, sourceTag: "player_reaction" });
        }
      } catch (_) {}
    };

  }

  boot();
})();
