// ui-events.js
window.Game = window.Game || {};

(() => {
  const UI = Game.UI;
  const S = UI.S;
  const influenceLabel = (player) => (
    UI && typeof UI.isDevBalanceEnabled === "function" && UI.isDevBalanceEnabled()
      ? ` [${Number(player && player.influence || 0) | 0}]`
      : ""
  );
  const t = (key, vars) => (Game.Data && typeof Game.Data.t === "function")
    ? Game.Data.t(key, vars)
    : String(key || "");
  const systemSay = (kind, code, ctx) => (Game.System && typeof Game.System.say === "function") ? Game.System.say(kind, code, ctx) : "";
  const resolveUiMode = () => {
    const Data = Game.Data || null;
    const profile = Data && typeof Data.getUiProfile === "function"
      ? Data.getUiProfile()
      : ((Data && Data.UI_PROFILE) || "");
    if (Data && typeof Data.resolveUiTextMode === "function") return Data.resolveUiTextMode(profile);
    const normalized = String(profile || "").trim().toLowerCase();
    return normalized === "boomer" ? "boomer" : ((normalized === "alpha" || normalized === "zoomer") ? "zoomer" : "millennial");
  };
  const EVENT_VOTE_PROFILE_KEYS = Object.freeze(["default", "millennial", "genx", "zoomer", "alpha", "boomer"]);
  const EVENT_VOTE_PROFILE_SET = new Set(EVENT_VOTE_PROFILE_KEYS);
  const EVENT_VOTE_PRESENTATION_BASE = Object.freeze({
    "vote.disabled": () => systemSay("errors", "unavailable"),
    "vote.no_points": "Мало 💰",
  });
  const EVENT_VOTE_PRESENTATION_OVERRIDES = Object.freeze({
    default: Object.freeze({}),
    millennial: Object.freeze({}),
    zoomer: Object.freeze({}),
    alpha: Object.freeze({
      "vote.disabled": "Голос: уже принято",
    }),
    boomer: Object.freeze({
      "vote.disabled": "Вы уже проголосовали.",
      "vote.no_points": "Недостаточно 💰.",
    }),
  });
  const resolveEventVoteProfile = (profile) => {
    const explicitRaw = String(profile == null ? "" : profile).trim();
    if (explicitRaw) {
      const explicitProfile = explicitRaw.toLowerCase();
      return EVENT_VOTE_PROFILE_SET.has(explicitProfile) ? explicitProfile : "default";
    }
    const Data = Game.Data || null;
    let runtimeRaw = "";
    if (Data && typeof Data.getUiProfile === "function") {
      runtimeRaw = Data.getUiProfile();
    } else if (Data) {
      runtimeRaw = Data.UI_PROFILE;
    }
    const runtimeProfile = String(runtimeRaw == null ? "" : runtimeRaw).trim().toLowerCase();
    return EVENT_VOTE_PROFILE_SET.has(runtimeProfile) ? runtimeProfile : "default";
  };
  const resolveEventVotePresentation = (key, profile) => {
    const keyId = String(key == null ? "" : key).trim();
    const profileKey = resolveEventVoteProfile(profile);
    const overrides = EVENT_VOTE_PRESENTATION_OVERRIDES[profileKey] || EVENT_VOTE_PRESENTATION_OVERRIDES.default;
    const overrideValue = Object.prototype.hasOwnProperty.call(overrides, keyId)
      ? overrides[keyId]
      : EVENT_VOTE_PRESENTATION_BASE[keyId];
    return typeof overrideValue === "function" ? String(overrideValue() || "") : String(overrideValue || "");
  };
  const resolveProfileCopy = (key, fallback, profile) => {
    const Data = Game.Data || null;
    if (Data && typeof Data.resolveProfileCopy === "function") {
      const resolved = Data.resolveProfileCopy(key, profile);
      if (resolved) return resolved;
    }
    return String(fallback || "");
  };
  const isVoteNoPointsNote = (note) => {
    const text = String(note || "").trim();
    return text === "Мало 💰" || text === "Не хватает 💰.";
  };
  if (!Game.__DEV) Game.__DEV = {};
  Game.__DEV.__smokeBoomerTermsStep42Events = function smokeBoomerTermsStep42Events(profile) {
    const mode = resolveEventVoteProfile(profile) === "boomer" ? "boomer" : "default";
    return {
      voteDisabled: resolveEventVotePresentation("vote.disabled", mode),
      voteNoPoints: resolveEventVotePresentation("vote.no_points", mode),
      voteDuplicateNoPoints: resolveEventVotePresentation("vote.no_points", mode)
    };
  };
  Game.__DEV.__smokeEventVotePresentationMatrix = function smokeEventVotePresentationMatrix() {
    return {
      default: {
        voteDisabled: resolveEventVotePresentation("vote.disabled", "default"),
        voteNoPoints: resolveEventVotePresentation("vote.no_points", "default"),
      },
      millennial: {
        voteDisabled: resolveEventVotePresentation("vote.disabled", "millennial"),
        voteNoPoints: resolveEventVotePresentation("vote.no_points", "millennial"),
      },
      zoomer: {
        voteDisabled: resolveEventVotePresentation("vote.disabled", "zoomer"),
        voteNoPoints: resolveEventVotePresentation("vote.no_points", "zoomer"),
      },
      alpha: {
        voteDisabled: resolveEventVotePresentation("vote.disabled", "alpha"),
        voteNoPoints: resolveEventVotePresentation("vote.no_points", "alpha"),
      },
      boomer: {
        voteDisabled: resolveEventVotePresentation("vote.disabled", "boomer"),
        voteNoPoints: resolveEventVotePresentation("vote.no_points", "boomer"),
      },
      unknown: {
        voteDisabled: resolveEventVotePresentation("vote.disabled", "unknown"),
        voteNoPoints: resolveEventVotePresentation("vote.no_points", "unknown"),
      },
    };
  };
  Game.__DEV.__smokeProfileCopyMatrix = function smokeProfileCopyMatrix() {
    const profiles = ["boomer", "genX", "millennial", "zoomer", "alpha"];
    return profiles.reduce((result, profile) => {
      result[profile] = {
        argumentSelect: resolveProfileCopy("argument.select", "", profile),
        defenseSelect: resolveProfileCopy("argument.select.defense", "", profile),
        playerSelect: resolveProfileCopy("argument.select.player", "", profile),
        voteChoice: resolveProfileCopy("vote.choice", "", profile),
        voteAlready: resolveProfileCopy("vote.already", "", profile),
        notVoted: resolveProfileCopy("vote.not_voted", "", profile),
      };
      return result;
    }, {});
  };
  const $ = UI.$;
  const escapeHtml = UI.escapeHtml;
  const isDevCrowdMode = (() => {
    if (typeof window === "undefined") return false;
    const devQuery = (typeof location !== "undefined" && location.search) ? location.search : "";
    return window.__DEV__ === true || window.DEV === true || (devQuery && devQuery.includes("dev=1"));
  })();
  function formatCrowdEligibleLine(crowd) {
    const breakdown = crowd && crowd.eligibleBreakdown;
    if (!breakdown) return "";
    const eligible = Number.isFinite(breakdown.npcEligible) ? (breakdown.npcEligible | 0) : 0;
    const excluded0 = Number.isFinite(breakdown.npcExcludedZeroPts) ? (breakdown.npcExcludedZeroPts | 0) : 0;
    return `eligible: ${eligible}, excluded0: ${excluded0}`;
  }
  function updateCrowdEligibleLine(el, crowd) {
    if (!el) return;
    const text = formatCrowdEligibleLine(crowd);
    if (isDevCrowdMode && text) {
      el.textContent = text;
      el.style.display = "block";
    } else {
      el.style.display = "none";
    }
  }

  function stop(ev){
    try { ev.preventDefault(); } catch(_) {}
    try { ev.stopPropagation(); } catch(_) {}
  }

  function getEventsRootBlock(headerEl){
    if (!headerEl) return null;
    // Prefer explicit id if present, otherwise closest .block container
    const byId = $("eventsBlock");
    if (byId) return byId;
    return headerEl.closest ? headerEl.closest(".block") : null;
  }

  function applyEventsSizeClass(rootEl, size){
    if (!rootEl) return;
    try {
      if (UI && typeof UI.applyPanelSizeClasses === "function") {
        UI.applyPanelSizeClasses(rootEl, "events");
        return;
      }
    } catch (_) {}
    rootEl.classList.remove("panel--collapsed","panel--medium","panel--full");
    const s = (size === "collapsed" || size === "max" || size === "medium") ? size : "medium";
    const cls =
      s === "collapsed" ? "panel--collapsed" :
      s === "max" ? "panel--full" :
      "panel--medium";
    rootEl.classList.add(cls);
  }

  function getEventsSize(){
    return (S.flags && S.flags.eventsSize) || "medium";
  }

  function setEventsSize(next){
    S.flags = S.flags || {};
    S.flags.eventsSize = next;
  }

  // NOTE:
  // - Events показывают открытые события (свои + чужие).
  // - Этот UI не создаёт события сам. Он только рендерит то, что лежит в State/Events.
  // - Сворачивание/разворачивание хранится в state-флагах, а не в DOM.

  function setEventNote(e, msg) {
    e.uiNote = msg || "";
  }

  function showVoteBtnToast(anchorEl, text) {
    if (!anchorEl) return;
    const msg = String(text || "").trim();
    if (!msg) return;
    // Render toast on body so it survives DOM re-renders of the events card.
    try {
      // Associate a stable id with the anchor element if not present
      if (!anchorEl.__voteToastId) anchorEl.__voteToastId = `voteToast_${Date.now()}_${Math.floor(Math.random()*1e6)}`;
      const sid = String(anchorEl.__voteToastId);
      let el = document.querySelector(`.voteBtnToast[data-for='${sid}']`);
      if (!el) {
        el = document.createElement("div");
        el.className = "voteBtnToast";
        el.setAttribute("data-for", sid);
        el.style.position = "absolute";
        el.style.padding = "6px 10px";
        el.style.borderRadius = "8px";
        el.style.fontSize = "12px";
        el.style.fontWeight = "900";
        el.style.whiteSpace = "nowrap";
        el.style.background = "rgba(0,0,0,0.85)";
        el.style.color = "white";
        el.style.zIndex = "999999";
        el.style.pointerEvents = "auto";
        el.style.cursor = "pointer";
        el.onclick = () => { try { el.remove(); } catch (_) { el.style.display = "none"; } };
        el.style.opacity = "1";
        try { document.body.appendChild(el); } catch (_) {}
      }
      el.textContent = msg;
      try {
        const r = anchorEl.getBoundingClientRect();
        const left = (r.right + (window.pageXOffset || document.documentElement.scrollLeft || 0) + 8);
        const top = (r.top + (window.pageYOffset || document.documentElement.scrollTop || 0) + (r.height / 2));
        el.style.left = String(Math.round(left)) + "px";
        el.style.top = String(Math.round(top)) + "px";
        el.style.transform = "translateY(-50%)";
        el.style.display = "block";
      } catch (_) {}
    } catch (_) {}
  }

  // Cop chatter is driven by StateAPI.tickCops (state.js / events.js). UI must not duplicate it here.
  function maybeEmitCopChatter(_ctx) { return; }

  function isMySideId(id) {
    const meId = (S && S.me && S.me.id) ? S.me.id : "me";
    return id === "me" || (id && id === meId);
  }

  function isMyEvent(e) {
    const aId = e?.a?.id || e?.aId;
    const bId = e?.b?.id || e?.bId;
    return isMySideId(aId) || isMySideId(bId);
  }

  function getEventBattleId(e) {
    return (e && (e.battleId || e.battle?.id || e.tie?.battleId || e.refBattleId)) || null;
  }

  function highlightEvent(eventId) {
    S.flags = S.flags || {};
    S.flags.highlightEventId = eventId || null;
  }

  function getActiveEventId(){
    const evs = S && S.events;
    if (evs && (evs.activeId || evs.selectedId)) return evs.activeId || evs.selectedId;
    if (S && S.flags && (S.flags.activeEventId || S.flags.selectedEventId)) return S.flags.activeEventId || S.flags.selectedEventId;
    return null;
  }

  function setActiveEventId(eventId){
    // Prefer S.events container if it exists (ui-chat fallback writes here)
    if (S) {
      if (!S.events || Array.isArray(S.events)) {
        // If S.events is an array, keep it, but create a sidecar container
        S.eventsMeta = S.eventsMeta || {};
        S.eventsMeta.activeId = eventId || null;
        S.eventsMeta.selectedId = eventId || null;
      } else {
        S.events.activeId = eventId || null;
        S.events.selectedId = eventId || null;
      }
      S.flags = S.flags || {};
      S.flags.activeEventId = eventId || null;
      S.flags.selectedEventId = eventId || null;
    }
  }

  function getHighlightEventId(){
    return (S && S.flags && S.flags.highlightEventId) ? S.flags.highlightEventId : null;
  }

  function ensureEventsExpanded() {
    try {
      if (UI && typeof UI.ensureEventsExpanded === "function") return UI.ensureEventsExpanded();
    } catch (_) {}

    // Fallback if ui-core helpers are not present
    const body = $("eventsBody");
    if (body) body.classList.remove("hidden");

    S.flags = S.flags || {};
    S.flags.eventsCollapsed = false;
  }

  function scrollToEventCard(eventId) {
    if (!eventId) return false;

    // mark highlight BEFORE render so the element can be styled when it appears
    highlightEvent(eventId);
    setActiveEventId(eventId);

    ensureEventsExpanded();

    // Render once so the card exists in DOM
    rerenderEventsOnly();

    const body = $("eventsBody");
    if (!body) return false;

    const card = body.querySelector(`[data-event-id="${CSS.escape(eventId)}"]`);
    if (!card) return false;

    card.scrollIntoView({ block: "nearest", behavior: "smooth" });

    // clear highlight after a short pulse
    setTimeout(() => {
      if (S.flags && S.flags.highlightEventId === eventId) {
        S.flags.highlightEventId = null;
        rerenderEventsOnly();
      }
    }, 1500);

    return true;
  }

  // Если у тебя есть отдельный модуль Events - читаем оттуда, иначе из S.events
  function getEventsList() {
    if (Game.Events && typeof Game.Events.getAll === "function") {
      const arr = Game.Events.getAll();
      return Array.isArray(arr) ? arr : [];
    }
    return Array.isArray(S.events) ? S.events : [];
  }

  function rerenderEventsOnly() {
    // Avoid full re-render because Battles may randomize options on render.
    if (UI && typeof UI.renderEvents === "function") {
      UI.renderEvents();
      return;
    }
    // Fallback: prefer requestRenderAll to avoid click-double issues
    if (UI && typeof UI.requestRenderAll === "function") return UI.requestRenderAll();
    if (UI && typeof UI.renderAll === "function") {
      return setTimeout(() => { try { UI.renderAll(); } catch (_) {} }, 0);
    }
  }

  // Auto-refresh the Events panel while at least one crowd vote is active
  function scheduleEventsAutoRefresh(openList) {
    try {
      if (UI && UI._eventsAutoTimer) {
        clearTimeout(UI._eventsAutoTimer);
        UI._eventsAutoTimer = null;
      }
    } catch (_) {}

    if (!Array.isArray(openList) || openList.length === 0) return;

    // Keep refreshing while any crowd-vote event is unresolved.
    let nextDelay = null;
    let hasPending = false;
    openList.forEach(ne => {
      const e = ne && ne.raw;
      if (!ne || !e) return;
      if (!ne.crowd) return;
      if (e.resolved) return;
      hasPending = true;
      if (nextDelay === null) nextDelay = 500;
    });

    if (!hasPending) return;

    const delay = Math.min(1000, Math.max(200, (nextDelay | 0)));

    UI._eventsAutoTimer = setTimeout(() => {
      try { UI._eventsAutoTimer = null; } catch (_) {}
      try {
        if (UI && UI._eventsClickHold && Date.now() < UI._eventsClickHold) return;
      } catch (_) {}
      rerenderEventsOnly();
    }, delay);
  }

  // Унификация структуры события (чтобы не было «пустых событий»)
  function normalizeEvent(e) {
    const displayNameSafe = (id, name) => {
      if (UI && typeof UI.displayNameByIdOrName === "function") {
        const v = UI.displayNameByIdOrName(id || name);
        if (v) return v;
      }
      return String(name || "???");
    };
    const A = e?.a || (e?.aId ? S.players?.[e.aId] : null);
    const B = e?.b || (e?.bId ? S.players?.[e.bId] : null);

    const aId = e?.a?.id || e?.aId || A?.id || null;
    const bId = e?.b?.id || e?.bId || B?.id || null;

    const stage715RayhanPlayerName = e?.stage715RayhanEvent === true
      ? String(Game && Game.__S && Game.__S.me && Game.__S.me.name
        || S && S.me && S.me.name
        || e?.aName || A?.name || "игрок")
      : "";
    const aNameRaw = stage715RayhanPlayerName || e?.a?.name || e?.aName || A?.name || "???";
    const bNameRaw = e?.b?.name || e?.bName || B?.name || "???";
    const aName = e?.stage715RayhanEvent === true ? stage715RayhanPlayerName : displayNameSafe(aId, aNameRaw);
    const bName = displayNameSafe(bId, bNameRaw);

    const aInf = Number.isFinite(e?.a?.influence)
      ? e.a.influence
      : (Number.isFinite(A?.influence) ? A.influence : 0);

    const bInf = Number.isFinite(e?.b?.influence)
      ? e.b.influence
      : (Number.isFinite(B?.influence) ? B.influence : 0);

    const createdAt = (typeof e?.createdAt === "number") ? e.createdAt : Date.now();
    const endsAt = null;

    const resolved = !!e?.resolved;

    const titleFallback = UI.isDevBalanceEnabled && UI.isDevBalanceEnabled()
      ? `${aName} [${aInf}] vs ${bName} [${bInf}]`
      : `${aName} vs ${bName}`;
    let safeTitle = (e?.title && String(e.title).trim().length)
      ? String(e.title)
      : titleFallback;

    if (e?.stage715RayhanEvent === true) {
      const rayhanTitleName = bId === "npc_stage7_ken" ? "Райхана" : bName;
      safeTitle = `${aName} против ${rayhanTitleName}`;
    }

    // Task 1: Use attempt formulation for title if it's an escape event
    if (e && e.voteLabels && e.escapeMode) {
      const isOff = e.escapeMode === "off";
      const action = isOff ? "Отвали" : "Свалить";
      safeTitle = `${aName} пытается ${action} ${bName}`;
    }

    const stableId = e?.id || `e_${createdAt}_${Math.floor(Math.random() * 9999)}`;
    // IMPORTANT: If raw event has no id, persist the generated one so Game.Events can reference it.
    if (e && !e.id) e.id = stableId;

    return {
      raw: e,
      id: stableId,
      battleId: getEventBattleId(e),
      createdAt,
      endsAt,
      resolved,
      a: { id: aId, name: aName, influence: aInf },
      b: { id: bId, name: bName, influence: bInf },
      title: safeTitle,
      resultLine: (e?.resultLine || e?.result || ""),
      closed: !!e?.closed,
      uiNote: e?.uiNote || "",
      voteLabels: e?.voteLabels || null,
      escapeMode: e?.escapeMode || null,
      // crowd votes (если есть)
      crowd: getCrowdState(e),
      devCard: e?.devCard || null,
    };
  }

  function getCrowdState(rawEvent) {
    if (!rawEvent) return null;
    // Prefer existing crowd container, otherwise create one on the raw event (so mutations persist)
    const c = rawEvent.crowd || rawEvent.tieVote || rawEvent.tie || null;
    if (c && typeof c === "object") {
      // normalize common fields
      if (!Number.isFinite(c.aVotes) && Number.isFinite(c.votesA)) c.aVotes = c.votesA;
      if (!Number.isFinite(c.bVotes) && Number.isFinite(c.votesB)) c.bVotes = c.votesB;
      if (!Number.isFinite(c.aVotes)) c.aVotes = 0;
      if (!Number.isFinite(c.bVotes)) c.bVotes = 0;
      if (!c.voters || typeof c.voters !== "object") c.voters = {};
      return c;
    }

    const created = { aVotes: 0, bVotes: 0, voters: {} };
    rawEvent.crowd = created;
    return created;
  }

  function getCrowdRawCounts(crowd) {
    if (!crowd || !crowd.voters || typeof crowd.voters !== "object") {
      const a = Number.isFinite(crowd && crowd.aVotes) ? (crowd.aVotes | 0) : 0;
      const b = Number.isFinite(crowd && crowd.bVotes) ? (crowd.bVotes | 0) : 0;
      return { a, b, total: (a + b) | 0 };
    }
    let a = 0;
    let b = 0;
    for (const id of Object.keys(crowd.voters)) {
      const side = crowd.voters[id];
      if (side === "a") a++;
      else if (side === "b") b++;
    }
    return { a, b, total: (a + b) | 0 };
  }

  const EVENTS_CROWD_TIMER_WARMUP_MS = 60000;
  const EVENTS_CROWD_TIMER_COUNTDOWN_MS = 10000;
  function getEventCrowdTimerState(crowd){
    const nowMs = Date.now();
    const startedAtMs = (crowd && Number.isFinite(crowd.startedAtMs)) ? (crowd.startedAtMs | 0) : (nowMs - EVENTS_CROWD_TIMER_WARMUP_MS);
    const warmupEndMs = startedAtMs + EVENTS_CROWD_TIMER_WARMUP_MS;
    const countdownStartMs = (crowd && Number.isFinite(crowd.countdownStartMs))
      ? (crowd.countdownStartMs | 0)
      : null;
    const countdownEndMs = (crowd && Number.isFinite(crowd.countdownEndMs))
      ? (crowd.countdownEndMs | 0)
      : null;
    const countdownActive = countdownStartMs !== null && nowMs >= countdownStartMs;
    const leftMs = countdownEndMs ? Math.max(0, countdownEndMs - nowMs) : 0;
    const seconds = countdownEndMs ? Math.max(0, Math.ceil(leftMs / 1000)) : 0;
    const inWarmup = nowMs < warmupEndMs && !countdownActive;
    return { inWarmup, countdownActive, warmupEndMs, seconds, leftMs, countdownStartMs, countdownEndMs, startedAtMs };
  }

  function canVoteOnEvent(ne, rawEvent) {
    if (!ne || !rawEvent) return false;
    if (isStage715TutorialVotingBlocked()) return false;
    if (ne.resolved || rawEvent.resolved || rawEvent.state === "resolved") return false;
    if (!ne.crowd) return false;
    if (isMyEvent(rawEvent)) return false;
    // One vote per player
    const meId = (S && S.me && S.me.id) ? S.me.id : "me";
    const crowd = getCrowdState(rawEvent);
    if (!crowd) return false;
    if (crowd.decided) return false;
    return !crowd.voters[meId];
  }

  function isStage715TutorialVotingBlocked() {
    const demo = Game && Game.Stage715Demo;
    return !!(demo && typeof demo.isTutorialVotingBlocked === "function"
      && demo.isTutorialVotingBlocked());
  }

  function voteForSide(rawEvent, side) {
    if (isStage715TutorialVotingBlocked()) return false;
    const crowd = getCrowdState(rawEvent);
    if (!crowd) return false;

    const meId = (S && S.me && S.me.id) ? S.me.id : "me";
    if (crowd.voters[meId]) return false;

    crowd.voters[meId] = side;
    if (side === "a") crowd.aVotes = (Number.isFinite(crowd.aVotes) ? crowd.aVotes : 0) + 1;
    if (side === "b") crowd.bVotes = (Number.isFinite(crowd.bVotes) ? crowd.bVotes : 0) + 1;
    crowd.votesA = (crowd.aVotes | 0);
    crowd.votesB = (crowd.bVotes | 0);
    if (rawEvent) {
      rawEvent.aVotes = crowd.aVotes;
      rawEvent.bVotes = crowd.bVotes;
      rawEvent.votesA = crowd.votesA;
      rawEvent.votesB = crowd.votesB;
    }

    return true;
  }

  function computeCrowdWinner(rawEvent) {
    const crowd = getCrowdState(rawEvent);
    if (!crowd) return { winner: null, aVotes: 0, bVotes: 0 };
    const aVotes = Number.isFinite(crowd.aVotes) ? crowd.aVotes : 0;
    const bVotes = Number.isFinite(crowd.bVotes) ? crowd.bVotes : 0;
    let winner = null;
    if (aVotes > bVotes) winner = "a";
    else if (bVotes > aVotes) winner = "b";
    return { winner, aVotes, bVotes };
  }

  function escapeResultLine(ne, rawEvent) {
    const mode = ne.escapeMode || (rawEvent && rawEvent.escapeMode) || "smyt";
    const { winner } = computeCrowdWinner(rawEvent);
    const aName = (UI && typeof UI.displayNameByIdOrName === "function")
      ? (UI.displayNameByIdOrName(ne.a.id || ne.a.name) || ne.a.name)
      : ne.a.name;
    const bName = (UI && typeof UI.displayNameByIdOrName === "function")
      ? (UI.displayNameByIdOrName(ne.b.id || ne.b.name) || ne.b.name)
      : ne.b.name;
    if (mode === "off") {
      return (winner === "a")
        ? `${aName}: Отвали ${bName}`
        : `${aName}: Отвали не прошел ${bName}`;
    }
    return (winner === "a")
      ? `${aName}: Свалить ${bName}`
      : `${aName}: Свалить не удалось ${bName}`;
  }

  function finalizeEventIfExpired(rawEvent, ne) {
    return false;
    if (!rawEvent || !ne) return false;
    if (rawEvent.resolved || ne.resolved) return false;
    if (!ne.crowd) return false;

    const kind = rawEvent.type || rawEvent.kind;
    if (kind === "escape") return false;

    const aName = (UI && typeof UI.displayNameByIdOrName === "function")
      ? (UI.displayNameByIdOrName(ne.a.id || ne.a.name) || ne.a.name)
      : ne.a.name;
    const bName = (UI && typeof UI.displayNameByIdOrName === "function")
      ? (UI.displayNameByIdOrName(ne.b.id || ne.b.name) || ne.b.name)
      : ne.b.name;

    const now = Date.now();
    const endsAt = (typeof rawEvent.endsAt === "number") ? rawEvent.endsAt : ne.endsAt;
    if (!Number.isFinite(endsAt)) return false;
    if (now < endsAt) return false;

    const { winner, aVotes, bVotes } = computeCrowdWinner(rawEvent);

    rawEvent.resolved = true;
    rawEvent.resolvedAt = now;

    if (winner === "a") {
      rawEvent.winnerSide = "a";
      rawEvent.resultLine = t("tie_end_winner", { name: aName, aVotes, bVotes });
    } else if (winner === "b") {
      rawEvent.winnerSide = "b";
      rawEvent.resultLine = t("tie_end_winner", { name: bName, aVotes, bVotes });
    } else {
      rawEvent.winnerSide = null;
      rawEvent.resultLine = t("tie_end_draw", { aVotes, bVotes });
    }

    // Clear any UI-only notes when the outcome is locked
    rawEvent.uiNote = "";
    return true;
  }

  // PUBLIC: scroll to event by eventId (used from chat SYS bubbles)
  UI.scrollToEvent = (eventId) => {
    return scrollToEventCard(eventId);
  };

  // PUBLIC: allow other modules to focus a particular event
  UI.scrollToEventByBattleId = (battleId) => {
    if (!battleId) return false;
    const list = getEventsList();
    const rawFound = list.find(x => getEventBattleId(x) === battleId);
    if (!rawFound) return false;

    const ne = normalizeEvent(rawFound);
    // IMPORTANT: normalizeEvent may generate an id if raw event has none
    return scrollToEventCard(ne.id);
  };

  function isFirstEventEntryEligible(state) {
    return !!(Game.Stage715Demo
      && typeof Game.Stage715Demo.isFirstEventEligible === "function"
      && Game.Stage715Demo.isFirstEventEligible(state));
  }

  function renderFirstEventEntry(body, state, ui, expandEvents, rerender, eligible) {
    if (!eligible || !body) return false;
    const entry = document.createElement("div");
    entry.className = "eventCard stage715FirstEventEntry";
    entry.dataset.entryId = "stage715-first-event-entry";
    const title = document.createElement("div");
    title.className = "eventTop";
    title.innerHTML = '<div class="title">Первое событие</div><div class="meta">Доступно</div>';
    entry.appendChild(title);
    const action = document.createElement("button");
    action.type = "button";
    action.className = "miniBtn";
    action.dataset.action = "open-first-event-entry";
    action.textContent = "Открыть";
    action.onclick = (ev) => {
      stop(ev);
      state.flags = state.flags || {};
      state.flags.eventsOpen = true;
      state.flags.eventsCollapsed = false;
      if (ui && typeof ui.setPanelSize === "function") ui.setPanelSize("events", "medium");
      expandEvents();
      rerender();
    };
    entry.appendChild(action);
    body.appendChild(entry);
    return true;
  }

  UI.renderEvents = () => {
    const body = $("eventsBody");
    const header = $("eventsHeader");
    if (!body || !header) return;

    // IMPORTANT: Do NOT call Events.tick() here!
    // It causes infinite loop: renderEvents → tick → simulateVotes → requestRender → renderEvents...
    // Events.tick() is called by ui-loops.js on a safe timer instead.
    // Only finalize expired events (read-only check, no render trigger).
    try {
      if (Game.Events && typeof Game.Events.finalizeExpired === "function") Game.Events.finalizeExpired();
    } catch (_) {}

    const rootBlock = getEventsRootBlock(header);
    const size = getEventsSize();
    applyEventsSizeClass(rootBlock, size);
    if (rootBlock) rootBlock.classList.remove("hidden");

    // Ensure header right controls exist (size cycler + close)
    // We do not rely on innerHTML of header to avoid ломать структуру.
    let right = header.querySelector(".righty");
    if (!right) {
      right = document.createElement("div");
      right.className = "righty";
      header.appendChild(right);
    }
    // Ensure a dedicated title node (avoid clobbering .righty and causing layout flicker)
    let titleEl = header.querySelector(".eventsTitle");
    if (!titleEl) {
      titleEl = document.createElement("div");
      titleEl.className = "eventsTitle";
      // Put title before right controls
      header.insertBefore(titleEl, right);
    } else if (titleEl.parentNode !== header) {
      header.insertBefore(titleEl, right);
    }
    let titleTextEl = titleEl.querySelector(".headerTitleText");
    if (!titleTextEl) {
      titleTextEl = document.createElement("span");
      titleTextEl.className = "headerTitleText";
      titleEl.appendChild(titleTextEl);
    }
    let headerCountEl = titleEl.querySelector(".headerCountWrapper");
    if (!headerCountEl) {
      headerCountEl = document.createElement("span");
      headerCountEl.className = "headerCountWrapper";
      titleEl.appendChild(headerCountEl);
    }

    if (!right.__controlsBuilt) {
      right.__controlsBuilt = true;
      right.textContent = "";
    }
    try {
      const legacyClose = document.getElementById("eventsCloseX");
      if (legacyClose) legacyClose.remove();
    } catch (_) {}

    const setSize = (next) => {
      setEventsSize(next);
      if (next === "collapsed") body.classList.add("hidden");
      else body.classList.remove("hidden");
      try {
        if (UI && typeof UI.setEventsCollapsed === "function") UI.setEventsCollapsed(next === "collapsed");
        else { S.flags = S.flags || {}; S.flags.eventsCollapsed = (next === "collapsed"); }
      } catch(_) {}
      rerenderEventsOnly();
    };

    const ensureBtn = (id, glyph, title, onClick) => {
      let btn = document.getElementById(id);
      if (!btn) {
        btn = document.createElement("button");
        btn.id = id;
        btn.type = "button";
        btn.className = "panelCtrlBtn";
        btn.title = title;
        btn.textContent = glyph;
        btn.onclick = onClick;
        right.appendChild(btn);
      } else if (!right.contains(btn)) {
        right.appendChild(btn);
      }
      return btn;
    };

    const btnMax = ensureBtn("eventsBtnMax", "□", "Развернуть", (ev) => { stop(ev); setSize("max"); });
    const btnMed = ensureBtn("eventsBtnMed", "⧉", "Стандартный размер", (ev) => { stop(ev); setSize("medium"); });

    try {
      const cur = getEventsSize();
      btnMed.classList.toggle("is-active", cur === "medium");
      btnMax.classList.toggle("is-active", cur === "max");
    } catch(_) {}

    header.onclick = (ev) => {
      if (UI && typeof UI.isMobilePanelMode === "function" && UI.isMobilePanelMode()) return;
      try {
        if (header && header.classList) header.classList.remove("panelHeader--hot");
        if (UI && typeof UI.resetCollapsedCounter === "function") UI.resetCollapsedCounter("events");
      } catch (_) {}
      const t = ev && ev.target;
      if (t && (t.tagName === "BUTTON" || t.closest("button"))) return;
    };

    // Only open events (свои + чужие)
    const raw = getEventsList();
    const panelHintText = t("events_panel_hint");
    void panelHintText;
    const open = raw
      .filter(e => e && !e.closed)
      .filter(e => {
        const kind = e.kind || e.type || e.result || e.status;
        const isCrowd = (kind === "draw" || kind === "tie" || kind === "escape");
        if (!isCrowd) return true;
        return !isMyEvent(e);
      })
      .map(normalizeEvent);

    // Stage 7.15 scripted Oleg escape is a real Core battle, not a second
    // economy-bearing event. Render a read-only Events card from live vote state.
    const scriptedOlegBattle = [Game && Game.__S, S]
      .filter((store, index, all) => store && all.indexOf(store) === index)
      .flatMap((store) => Array.isArray(store.battles) ? store.battles : [])
      .find((battle) => battle && battle.meta && battle.meta.stage715OlegEscape === true
        && battle.escapeVote && !battle.escapeVote.decided) || null;

    // Mark the empty panel for mobile presentation and safe swipe arbitration.
    // This does not reveal the body or override its renderer-owned .hidden state.
    // This entry is a real Events action even when there are no ordinary
    // events. Keep the same eligibility result for both the empty marker and
    // the rendered card so the mobile layout cannot clip actionable content.
    const firstEventEligible = isFirstEventEntryEligible(S);
    // The same existing history used by the chat supplies archived NPC rows.
    // Live chat cards and open events remain authoritative and are not duplicated.
    let archivedNpcRows = [];
    try {
      const history = Game.OrdinaryHistory?.forState?.(S)?.read();
      const liveIds = new Set(open.map(e => e.id || e.battleId).filter(Boolean));
      const liveNpcIds = new Set((S.chat || []).filter(m => m?.battleId && m?.sourceTag === "npc_canonical_exchange").map(m => String(m.battleId)));
      if (history?.kind === "history") archivedNpcRows = (history.npcRows || []).filter(row => !liveIds.has(row.id) && !liveNpcIds.has(row.id));
    } catch (_) {}
    const emptyEventsState = open.length === 0 && !scriptedOlegBattle && !firstEventEligible && archivedNpcRows.length === 0;
    if (rootBlock) rootBlock.classList.toggle("mobile-empty-events", emptyEventsState);
    body.classList.toggle("mobile-empty-events-body", emptyEventsState);

    // Keep the Events panel updating while crowd voting is active (NPC votes should continue after player vote)
    scheduleEventsAutoRefresh(open);

    // My events first, then newest
    open.sort((a, b) => {
      const am = isMyEvent(a) ? 1 : 0;
      const bm = isMyEvent(b) ? 1 : 0;
      if (am !== bm) return bm - am;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

    // Update header title (do not overwrite controls)
    if (titleEl) {
      const collapsedCount = (UI && typeof UI.getCollapsedCounter === "function") ? UI.getCollapsedCounter("events") : 0;
      const displayCount = Math.max(collapsedCount, open.length + (scriptedOlegBattle ? 1 : 0));
      titleTextEl.textContent = t("events_header");
      const showZeroCount = UI && typeof UI.isMobilePanelMode === "function" && UI.isMobilePanelMode();
      if (headerCountEl) headerCountEl.textContent = (displayCount || showZeroCount) ? ` (${displayCount})` : "";
      header && UI.pulsePanelHeader && UI.pulsePanelHeader("events", header, displayCount);
    }

    // Persist count to flags for other UI blocks (if needed)
    try {
      if (Game && Game.__A && typeof Game.__A.setEventCount === "function") {
        Game.__A.setEventCount(open.length);
      } else {
        S.flags = S.flags || {};
        S.flags.eventCount = open.length;
      }
    } catch (_) {}

    body.innerHTML = "";

    // Close / clear workflow (dynamic: active vs resolved vs empty)
    const activeCount = open.filter(e => e && !e.resolved).length;
    const resolvedCount = open.filter(e => e && e.resolved).length;

    renderFirstEventEntry(body, S, UI, ensureEventsExpanded, rerenderEventsOnly, firstEventEligible);

    if (scriptedOlegBattle) {
      const vote = scriptedOlegBattle.escapeVote;
      const sides = Object.values(vote.voters || {});
      const votesA = sides.filter((side) => side === "a").length;
      const votesB = sides.filter((side) => side === "b").length;
      const me = (Game && Game.__S && Game.__S.me) || (S && S.me) || {};
      const nickname = String(me.name || "Игрок").trim() || "Игрок";
      const escapeCard = document.createElement("div");
      escapeCard.className = "eventCard stage715OlegEscapeVote";
      escapeCard.dataset.battleId = String(scriptedOlegBattle.id);
      escapeCard.dataset.testid = "stage715-oleg-escape-event-vote";
      const heading = document.createElement("div");
      heading.className = "eventTop";
      const title = document.createElement("div");
      title.className = "title";
      title.textContent = `${nickname} пытается уйти от Олега! Толпа решает.`;
      heading.appendChild(title);
      escapeCard.appendChild(heading);
      const voteRow = document.createElement("div");
      voteRow.className = "eventVoteRow";
      [["Уйти", votesA], ["Остаться", votesB]].forEach(([label, total]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "eventVoteBtn is-disabled";
        button.disabled = true;
        button.setAttribute("aria-disabled", "true");
        button.textContent = `${label} - ${total}`;
        voteRow.appendChild(button);
      });
      escapeCard.appendChild(voteRow);
      const progress = document.createElement("div");
      progress.className = "noteLine";
      progress.textContent = `Толпа решает: ${votesA + votesB}/5`;
      escapeCard.appendChild(progress);
      body.appendChild(escapeCard);
    }

    if (activeCount > 0) {
      const topRow = document.createElement("div");
      topRow.className = "eventRow";
      const btn = document.createElement("button");
      btn.className = "miniBtn danger";
      btn.textContent = t("events_close_extra");
      btn.onclick = () => {
        // Close resolved only
        if (Array.isArray(S.events)) {
          S.events.forEach(e => {
            if (e && !e.closed && e.resolved) e.closed = true;
          });
        }
        rerenderEventsOnly();
      };
      topRow.appendChild(btn);
      body.appendChild(topRow);
    } else if (resolvedCount > 0) {
      const topRow = document.createElement("div");
      topRow.className = "eventRow";
      const btn = document.createElement("button");
      btn.className = "miniBtn danger";
      btn.textContent = t("events_clear");
      btn.onclick = () => {
        if (Array.isArray(S.events)) {
          S.events.forEach(e => { if (e) e.closed = true; });
        }
        rerenderEventsOnly();
      };
      topRow.appendChild(btn);
      body.appendChild(topRow);
    }

    const renderOne = (ne) => {
      const e = ne.raw; // original reference (so buttons can mutate)
      const aName = (UI && typeof UI.displayNameByIdOrName === "function")
        ? (UI.displayNameByIdOrName(ne?.a?.id || ne?.a?.name) || ne?.a?.name || "???")
        : (ne?.a?.name || "???");
      const bName = (UI && typeof UI.displayNameByIdOrName === "function")
        ? (UI.displayNameByIdOrName(ne?.b?.id || ne?.b?.name) || ne?.b?.name || "???")
        : (ne?.b?.name || "???");

      // Ensure crowd state exists if this event supports voting
      if (ne.crowd) getCrowdState(e);

      const card = document.createElement("div");
      card.className = "eventCard";
      card.dataset.eventId = ne.id;
      if (ne.battleId) card.dataset.battleId = ne.battleId;

      card.onclick = (ev) => {
        const t = ev.target;
        if (t && (t.tagName === "BUTTON" || t.closest("button"))) return;

        highlightEvent(ne.id);
        setActiveEventId(ne.id);

        if (ne.battleId && Game.UI && typeof Game.UI.focusBattle === "function") {
          Game.UI.focusBattle(ne.battleId);
        }

        rerenderEventsOnly();
      };

      const crowdForResolve = getCrowdState(e);
      const resolvedNow = !!(e && (e.resolved || e.state === "resolved" || (crowdForResolve && crowdForResolve.decided)));
      const metaText = resolvedNow ? "" : "";

      card.innerHTML = `
        <div class="eventTop">
          <div class="title">${escapeHtml(ne.title)}</div>
          <div class="meta">${escapeHtml(metaText)}</div>
        </div>
      `;

      if (ne.voteLabels && ne.a && ne.b && !e.stage715RayhanEvent && !e.stage715NastyaEvent) {
        const who = document.createElement("div");
        who.className = "pill";
        who.textContent = `${aName}${influenceLabel(ne.a)} vs ${bName}${influenceLabel(ne.b)}`;
        card.appendChild(who);
      }

      // Crowd vote UI (clickable names + counters)
      if (ne.crowd && !resolvedNow) {
        const crowd = getCrowdState(e);
        const raw = getCrowdRawCounts(crowd);
        const aVotes = raw.a;
        const bVotes = raw.b;

        // Keep the action-specific escape prompt. A generic explanation of
        // how participant names map to sides is redundant with the vote buttons.
        if (ne.voteLabels && ne.escapeMode) {
          const escapeHint = document.createElement("div");
          escapeHint.className = "pill";
          escapeHint.textContent = (ne.escapeMode === "off")
            ? `Отвали ${bName}?`
            : `Свалить ${aName}?`;
          card.appendChild(escapeHint);
        }

        const row = document.createElement("div");
        row.className = "eventVoteRow";

        const meId = (S && S.me && S.me.id) ? S.me.id : "me";
        const myPick = crowd.voters && crowd.voters[meId] ? crowd.voters[meId] : null;
        const votingAllowed = canVoteOnEvent(ne, e);
        const tutorialVotingBlocked = isStage715TutorialVotingBlocked();

        const mkSideBtn = (side, label, votes) => {
        const slot = document.createElement("div");
        slot.style.position = "relative";
        slot.style.display = "inline-block";

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "eventVoteBtn";
        btn.style.cursor = "pointer";
        btn.textContent = `${label} - ${votes}`;
        btn.setAttribute("data-side", side);
        btn.__toastHost = slot;

        // Visual state: picked vs locked
        if (myPick === side) btn.classList.add("selected");

        // After the player vote, BOTH buttons should look greyed (locked).
        // This must NOT stop NPC voting (NPC voting is time-based in Events tick).
        if (!votingAllowed) {
          btn.classList.add("is-disabled");
          btn.setAttribute("aria-disabled", "true");
          if (tutorialVotingBlocked) btn.disabled = true;
          // Outside the guided tutorial, keep click handling available for the
          // explanatory toast. Tutorial actions are natively disabled above.
        } else {
          btn.classList.remove("is-disabled");
          btn.removeAttribute("aria-disabled");
          try { btn.disabled = false; } catch(_) {}
        }

        // Make the picked side visibly distinct even when locked/disabled
        if (myPick === side) {
          btn.classList.add("selected");
        } else {
          btn.classList.remove("selected");
        }

        btn.onclick = (ev) => {
          stop(ev);
          if (UI) UI._eventsClickHold = Date.now() + 420;

          // Disabled button hint: do not run economic checks / toasts
          if (!votingAllowed) {
            if (tutorialVotingBlocked) return;
            try { showVoteBtnToast(btn, resolveEventVotePresentation("vote.disabled")); } catch (_) {}
            return;
          }

          const havePts = (Game && Game.__S && Game.__S.me && Number.isFinite(Game.__S.me.points))
            ? (Game.__S.me.points | 0)
            : ((S && S.me && Number.isFinite(S.me.points)) ? (S.me.points | 0) : 0);
          if (havePts <= 0) {
            const msg = resolveEventVotePresentation("vote.no_points");
            try { showVoteBtnToast(btn, msg); } catch (_) {}
            try { if (UI && typeof UI.showStatToast === "function") UI.showStatToast("points", msg); } catch(_) {}
            return;
          }

          // One vote per player: lock only the player, never stop NPC voting.
          if (!canVoteOnEvent(ne, e)) {
            const secLeft = Math.max(0, Math.ceil((ne.endsAt - Date.now()) / 1000));
            setEventNote(e, secLeft <= 0 ? "Всё, тайм-аут." : "Голос: уже принято");
            // Prefer a soft render to avoid click flicker
            if (UI && typeof UI.requestRenderAll === "function") UI.requestRenderAll();
            else rerenderEventsOnly();
            return;
          }

          // IMPORTANT: route the vote through Game.Events if available (single source of truth)
          const eventId = (e && e.id) ? e.id : (ne.id || null);
          let ok = false;
          try {
            if (Game && Game.Events && typeof Game.Events.helpEvent === "function") {
              ok = !!Game.Events.helpEvent(eventId, side);
              // Sync local state from Game.__S immediately after vote
              if (ok && Game.__S && Array.isArray(Game.__S.events)) {
                const freshEvent = Game.__S.events.find(x => x.id === eventId);
                if (freshEvent && freshEvent.crowd) {
                  const crowdLocal = getCrowdState(e);
                  if (crowdLocal) {
                    crowdLocal.voters = freshEvent.crowd.voters || {};
                    crowdLocal.aVotes = freshEvent.crowd.aVotes | 0;
                    crowdLocal.bVotes = freshEvent.crowd.bVotes | 0;
                    crowdLocal.votesA = freshEvent.crowd.votesA | 0;
                    crowdLocal.votesB = freshEvent.crowd.votesB | 0;
                  }
                }
              }
            } else {
              ok = !!voteForSide(e, side);
            }
          } catch (_) {
            ok = false;
          }

          if (!ok) {
            // Show "Не хватает 💰." when vote failed due to insufficient points
            try {
              if (Game && Game.__S && Array.isArray(Game.__S.events)) {
                const freshEvent = Game.__S.events.find(x => x && x.id === eventId);
                if (freshEvent && isVoteNoPointsNote(freshEvent.note)) {
                  const msg = resolveEventVotePresentation("vote.no_points");
                  setEventNote(e, msg);
                  try { showVoteBtnToast(btn, msg); } catch (_) {}
                  try { if (UI && typeof UI.showStatToast === "function") UI.showStatToast("points", msg); } catch(_) {}
                }
              }
            } catch (_) {}
          }

          // Sync battle crowd data from Game.__S.battles before render
          if (ok && Game && Game.__S && Array.isArray(Game.__S.battles)) {
            const battleId = (e && e.battleId) || (ne && ne.battleId) || null;
            if (battleId) {
              const freshBattle = Game.__S.battles.find(x => x.id === battleId);
              const localBattle = S && Array.isArray(S.battles) ? S.battles.find(x => x.id === battleId) : null;
              if (freshBattle && localBattle && freshBattle.crowd) {
                localBattle.crowd = localBattle.crowd || {};
                localBattle.crowd.votesA = freshBattle.crowd.votesA | 0;
                localBattle.crowd.votesB = freshBattle.crowd.votesB | 0;
                localBattle.crowd.voters = freshBattle.crowd.voters || {};
              }
            }
          }

          // Immediate synchronous render for battles to show vote counts instantly (fixes DUM-009)
          if (UI && typeof UI.renderBattles === "function") UI.renderBattles();
          
          // Prefer a soft render to avoid re-entrant synchronous rerenders ("need to click twice")
          if (UI && typeof UI.requestRenderAll === "function") UI.requestRenderAll();
          else rerenderEventsOnly();
        };

        slot.appendChild(btn);
        return slot;
      };

        const useLabels = !!(ne.voteLabels && ne.voteLabels.a && ne.voteLabels.b);
        const aLabel = useLabels ? ne.voteLabels.a : `${aName}${influenceLabel(ne.a)}`;
        const bLabel = useLabels ? ne.voteLabels.b : `${bName}${influenceLabel(ne.b)}`;

        row.appendChild(mkSideBtn("a", aLabel, aVotes));
        row.appendChild(mkSideBtn("b", bLabel, bVotes));
        card.appendChild(row);

        const cap = Number.isFinite(crowd.cap) ? (crowd.cap | 0) : 0;
        const capLine = document.createElement("div");
        capLine.className = "noteLine";
        capLine.textContent = cap > 0 ? `Толпа решает: ${raw.total}/${cap}` : `Толпа решает: ${raw.total}`;
        card.appendChild(capLine);

        const diagLine = document.createElement("div");
        diagLine.className = "noteLine crowdDiag";
        diagLine.style.display = "none";
        diagLine.style.fontSize = "11px";
        diagLine.style.opacity = "0.7";
        card.appendChild(diagLine);
        updateCrowdEligibleLine(diagLine, crowd);

        const timerLine = document.createElement("div");
        timerLine.className = "noteLine crowdTimer";
        const timerState = getEventCrowdTimerState(crowd);
        const showTimer = timerState.countdownActive && Number.isFinite(timerState.countdownStartMs);
        timerLine.style.display = "block";
        timerLine.textContent = showTimer ? `Таймер: ${timerState.seconds}с` : "Толпа решает";
        card.appendChild(timerLine);

        const D0 = Game.Data || {};
        const extraCost = Number.isFinite(D0.COST_CROWD_EXTRA_VOTE) ? (D0.COST_CROWD_EXTRA_VOTE | 0) : 2;
        // Removed "Недоступно" buttons - they are not displayed anymore
      }

      // In-card note (no chat spam)
      if (e && e.uiNote) {
        const note = document.createElement("div");
        note.className = "noteLine";
        note.textContent = e.uiNote;
        card.appendChild(note);
      }

      if (resolvedNow) {
        const crowd = getCrowdState(e);
        const raw = getCrowdRawCounts(crowd);
        const aVotes = raw.a;
        const bVotes = raw.b;
        const winnerSide = (e && e.crowd && e.crowd.winner) ? e.crowd.winner : computeCrowdWinner(e).winner;

        // Build compact final info block per spec:
        // Line 1: use escapeResultLine for escape or ignore events when available
        // Line 2: "Твой выбор: X" (only if player voted)
        // Line 3: "Итог: A:B"
        // Line 4: single summary line with deltas: "+{rep}⭐ {pointsSign}{points}💰"
        const info = document.createElement("div");
        info.className = "noteLine";
        info.style.marginTop = "4px";
        info.style.borderTop = "1px solid rgba(255,255,255,0.1)";
        info.style.paddingTop = "6px";
        try {
          const devCard = ne.devCard;
          const customLines = (devCard && Array.isArray(devCard.lines)) ? devCard.lines.filter(line => typeof line === "string" && line.trim().length) : [];
          const useCustomLines = customLines.length > 0;

          const meId = (S && S.me && S.me.id) ? S.me.id : "me";
          const crowdForChoice = getCrowdState(e);
          const myVote = (crowdForChoice && crowdForChoice.voters && crowdForChoice.voters[meId])
            ? crowdForChoice.voters[meId]
            : (e && e.myVote ? e.myVote : null);
          const didMeVote = !!myVote;

          if (useCustomLines) {
            if (devCard && devCard.debugMarker && !devCard._warned) {
              console.warn("UI_USING_DEV_LINES", e && e.id, customLines.slice());
              devCard._warned = true;
            }
            customLines.forEach(line => {
              const row = document.createElement("div");
              row.textContent = line;
              info.appendChild(row);
              try { info.appendChild(document.createTextNode("\n")); } catch (_) {}
            });
          } else {
            // Line 1: canonical result phrasing.
            let resLine = "";
            if (ne && ne.escapeMode) {
              resLine = escapeResultLine(ne, e);
            } else {
              // Use A as subject: "<A> победил/не победил <B>"
              if (winnerSide === "a") resLine = `${aName} победил ${bName}`;
              else if (winnerSide === "b") resLine = `${aName} не победил ${bName}`;
              else resLine = `${aName} не победил ${bName}`;
            }
            if (e.hideResolvedParticipantLine !== true) {
              const rowRes = document.createElement("div");
              rowRes.textContent = resLine;
              info.appendChild(rowRes);
              try { info.appendChild(document.createTextNode("\n")); } catch(_) {}
            }

            // Line 2: player's choice (if any)
            try {
              if (myVote) {
                const useLabels = !!(ne.voteLabels && ne.voteLabels.a && ne.voteLabels.b);
                const myChoiceLabel = (myVote === "a") ? (useLabels ? ne.voteLabels.a : aName) : (useLabels ? ne.voteLabels.b : bName);
                const rowChoice = document.createElement("div");
                rowChoice.textContent = `${resolveProfileCopy("vote.choice", "Твой выбор")}: ${myChoiceLabel}`;
                info.appendChild(rowChoice);
                try { info.appendChild(document.createTextNode("\n")); } catch(_) {}
              }
              if (!myVote && !e.stage715NastyaEvent && !e.stage715RayhanEvent) {
                const rowChoice = document.createElement("div");
                rowChoice.textContent = resolveProfileCopy("vote.not_voted", "Ты не голосовал");
                info.appendChild(rowChoice);
                try { info.appendChild(document.createTextNode("\n")); } catch(_) {}
              }
            } catch (_) {}
          }

          // Line 3: vote tally
          const rowTally = document.createElement("div");
          rowTally.textContent = `Итог: ${aVotes}:${bVotes}`;
          info.appendChild(rowTally);
          try { info.appendChild(document.createTextNode("\n")); } catch(_) {}

          // Line 4: single aggregated delta line from Game.__D.moneyLog / toastLog
          let repSum = 0;
          let ptsSum = 0;
          try {
            const bid = ne.battleId || ne.id || null;
            const money = (Game && Game.__D && Array.isArray(Game.__D.moneyLog)) ? Game.__D.moneyLog : null;
            const toasts = (Game && Game.__D && Array.isArray(Game.__D.toastLog)) ? Game.__D.toastLog : null;
            if (Array.isArray(money)) {
              for (const it of money) {
                try {
                  if (!it) continue;
                  if (bid && String(it.battleId || it.eventId || "") !== String(bid)) continue;
                  if (String(it.kind || "").toLowerCase() === "rep" || String(it.reason || "").toLowerCase().includes("rep")) repSum += Number(it.delta || 0);
                  if (String(it.kind || "").toLowerCase() === "points" || String(it.reason || "").toLowerCase().includes("points")) ptsSum += Number(it.delta || 0);
                } catch (_) {}
              }
            }
            if (Array.isArray(toasts)) {
              for (const it of toasts) {
                try {
                  if (!it) continue;
                  if (bid && String(it.battleId || it.eventId || "") !== String(bid)) continue;
                  if (String(it.kind || "").toLowerCase() === "rep") repSum += Number(it.delta || 0);
                  if (String(it.kind || "").toLowerCase() === "points") ptsSum += Number(it.delta || 0);
                } catch (_) {}
              }
            }
          } catch (_) {}
          const repStr = (repSum >= 0) ? `+${repSum}⭐` : `${repSum}⭐`;
          const ptsStr = (ptsSum >= 0) ? `+${ptsSum}💰` : `${ptsSum}💰`;
          if (didMeVote) {
            const rowDelta = document.createElement("div");
            rowDelta.textContent = `${repStr} ${ptsStr}`;
            rowDelta.style.fontWeight = "900";
            info.appendChild(rowDelta);
            try { info.appendChild(document.createTextNode("\n")); } catch(_) {}
          }
        } catch (_) {}
        card.appendChild(info);
      }

      const hlId = getHighlightEventId();
      if (hlId && hlId === ne.id) {
        card.style.outline = "2px solid rgba(191,195,255,0.65)";
        card.style.boxShadow = "0 0 0 4px rgba(191,195,255,0.10)";
      }

      const activeId = getActiveEventId();
      if (activeId && activeId === ne.id) {
        card.classList.add("eventCard--active");
      }

      body.appendChild(card);
      if(ne.crowd&&!resolvedNow&&!isMyEvent(e)){try{Game.MiniOnboarding?.noteCrowdViewer?.(e);}catch(_){}}
    };

    if (open.length) {
      open.forEach(renderOne);
    } else if (emptyEventsState) {
      const empty = document.createElement("div");
      empty.className = "pill";
      empty.textContent = t("events_empty");
      body.appendChild(empty);
    }

    // Archive cards are a navigation index, not live events or a second journal.
    for (const row of archivedNpcRows) {
      const card = document.createElement("div");
      card.className = "eventCard";
      card.dataset.archivedEventFor = row.id;
      const top = document.createElement("div");
      top.className = "eventTop";
      const title = document.createElement("span");
      title.className = "title";
      title.textContent = row.aName + " — " + row.bName + " · История";
      top.appendChild(title);
      card.appendChild(top);
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Показать в истории";
      button.style.minHeight = "44px";
      button.addEventListener("click", () => {
        const selector = '[data-archived-ordinary-duel="' + CSS.escape(row.id) + '"]';
        const target = document.querySelector(selector);
        if (!target) {
          button.disabled = true;
          button.textContent = "История недоступна";
          return;
        }
        // Use the existing native mobile chat-focus transition, not panel flags.
        UI.focusMobileChat?.();
        target.open = true;
        window.requestAnimationFrame(() => {
          const current = document.querySelector(selector);
          if (current) { current.open = true; current.scrollIntoView({ block: "nearest" }); }
        });
      });
      card.appendChild(button);
      body.appendChild(card);
    }

    try { if (UI && typeof UI.updateRightScroll === "function") UI.updateRightScroll(); } catch (_) {}
  };

  // Hook from chat/battles: try to focus the corresponding Event if it exists.
  // NOTE: we DO NOT create Events for my own ties.
  UI.signalTieFromBattle = (battleId) => {
    if (!battleId) return;
    // Only focus if the corresponding Event exists (we do NOT create events here)
    UI.scrollToEventByBattleId(battleId);
  };

})();
