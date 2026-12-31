// ui-battles.js
(() => {
  const Game = window.Game;
  if (!Game || !Game.UI) return;

  const UI = Game.UI;
  const S = UI.S;
  const $ = UI.$;
  const escapeHtml = UI.escapeHtml;
  const stop = (e) => {
    try { e && e.preventDefault && e.preventDefault(); } catch(_) {}
    try { e && e.stopPropagation && e.stopPropagation(); } catch(_) {}
    try { e && e.stopImmediatePropagation && e.stopImmediatePropagation(); } catch(_) {}
  };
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
  const isBoomerUiMode = () => resolveUiMode() === "boomer";
  const resolveProfileCopy = (key, fallback, profile) => {
    const Data = Game.Data || null;
    if (Data && typeof Data.resolveProfileCopy === "function") {
      const resolved = Data.resolveProfileCopy(key, profile);
      if (resolved) return resolved;
    }
    return String(fallback || "");
  };
  if (!Game.__DEV) Game.__DEV = {};
  Game.__DEV.__smokeBoomerTermsStep42Battles = function smokeBoomerTermsStep42Battles(profile) {
    const mode = String(profile || "").trim().toLowerCase() === "boomer" ? "boomer" : "millennial";
    return {
      rematchAlreadyRequested: mode === "boomer" ? "Реванш уже запрошен." : "Реванш: ожидание",
      rematchNotEligible: mode === "boomer" ? "Повторный спор недоступен: текущий спор ещё не завершён." : "Недоступно. Конфликт: активно",
      rematchNotFound: mode === "boomer" ? "Повторный спор для этого конфликта недоступен." : "Недоступно.",
      choosePlayer: resolveProfileCopy("argument.select.player", mode === "boomer" ? "Выберите игрока." : "Выбери игрока.", mode),
      targetMissing: mode === "boomer" ? "Такой игрок не найден." : "Такого нет.",
      cooldownShort: mode === "boomer" ? "Нужно подождать перед повторным действием." : systemSay("warnings", "cooldownShort"),
      insufficientPoints: mode === "boomer" ? "Недостаточно 💰." : systemSay("errors", "insufficientPoints")
    };
  };

  function argCanonUiText(arg, side) {
    const p = arg || {};
    if (p.stage715DisplayText) return String(p.stage715DisplayText);
    const D = Game && Game.Data ? Game.Data : null;
    const sideU = String(side || "").toUpperCase() === "A" ? "A" : "Q";
    const classic = String(p.text || "");
    const fallback = String(p.displayText || classic);
    if (!D || typeof D.resolveArgCanonText !== "function") return fallback;
    const id = sideU === "A" ? p._canonAId : p._canonQId;
    if (!id) return fallback;
    return D.resolveArgCanonText(id, classic);
  }

  const isDevCrowdMode = (() => {
    if (typeof window === "undefined") return false;
    const devQuery = (typeof location !== "undefined" && location.search) ? location.search : "";
    return window.__DEV__ === true || window.DEV === true || (devQuery && devQuery.includes("dev=1"));
  })();

  UI._battleUiDiagOnce = UI._battleUiDiagOnce || new Set();
  function _pushBattleDiagTrail(battleId, tag, payload){
    try {
      const dev = Game && Game.__DEV;
      if (dev && typeof dev.__pushBattleDiagTrail === "function") {
        dev.__pushBattleDiagTrail(battleId, tag, payload);
      }
    } catch (_) {}
  }
  function logBattleUiDecisionDiagOnce(b, uiThinksResolved, uiThinksCrowd, sourceKey){
    try {
      if (!isDevCrowdMode) return;
      const battleId = b && b.id;
      if (!battleId || UI._battleUiDiagOnce.has(battleId)) return;
      UI._battleUiDiagOnce.add(battleId);
      const payload = {
        battleId,
        uiThinksResolved: !!uiThinksResolved,
        uiThinksCrowd: !!uiThinksCrowd,
        battleStatus: b.status || null,
        resultIfAny: b.result || null,
        nowMs: Date.now(),
        sourceKey: sourceKey || "renderBattles"
      };
      console.warn("BATTLE_UI_DECISION_DIAG_V1", payload);
      _pushBattleDiagTrail(battleId, "BATTLE_UI_DECISION_DIAG_V1", payload);
    } catch (_) {}
  }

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

  const requestAll = () => {
    try {
      if (UI && typeof UI.renderBattles === "function") return UI.renderBattles();
      if (UI && typeof UI.requestRenderAll === "function") return UI.requestRenderAll();
      if (UI && typeof UI.renderAll === "function") {
        // Avoid synchronous re-render inside click handlers.
        return setTimeout(() => {
          try { UI.renderAll(); } catch (_) {}
        }, 0);
      }
    } catch (_) {}
  };

  function isEligibleInviteTarget(player) {
    if (!player || player.isMe || player.role === "cop") return false;
    if (player.npc && (player.role === "toxic" || player.role === "bandit")
      && Game.__A && typeof Game.__A.isNpcJailed === "function") {
      try { if (Game.__A.isNpcJailed(player.id)) return false; } catch (_) {}
    }
    return true;
  }

  function getOrdinaryNpcChatInviteTarget(targetId) {
    try {
      const stage7 = Game && Game.Stage7FirstExperience;
      if (!stage7 || typeof stage7.isPending !== "function") return null;
      const config=Game.SocialConfig?.read?.();
      const pending=config?.enabled===false&&config.reason==="FLAG_OFF"&&typeof stage7.isActivePending==="function"
        ?stage7.isActivePending():stage7.isPending();
      if(pending!==false)return null;
      const stage715 = Game && Game.Stage715Demo;
      if (!stage715 || typeof stage715.isActive !== "function"
        || stage715.isActive({ state: S, UI }) !== false) return null;
      const players = S.players || {};
      const target = players[String(targetId)] || null;
      return target && target.npc === true && isEligibleInviteTarget(target) ? target : null;
    } catch (_) {
      return null;
    }
  }

  function startInviteTarget(target, inline = false) {
    const cid = String(target && target.id || "");
    if (!cid) return {blocked: true, result: {ok: false, reason: "target_missing"}};
    const last = (S.battleCooldowns || {})[cid] || 0;
    if (last && (Date.now() - last) < 3 * 60 * 1000) {
      const msg = isBoomerUiMode() ? "Нужно подождать перед повторным действием." : systemSay("warnings", "cooldownShort");
      if (UI && typeof UI.showStatToast === "function") UI.showStatToast("points", msg);
      return {blocked: true, result: {ok: false, reason: "cooldown"}};
    }

    if (!inline) {
      try { if (UI && typeof UI.ensurePanelExpanded === "function") UI.ensurePanelExpanded("battles"); } catch (_) {}
    }
    const stage715Demo = Game && Game.Stage715Demo;
    let result = null;
    try {
      // Tutorial callbacks belong only to an explicitly active tutorial route.
      // Ordinary NPC challenges never activate it, even for a shared NPC ID.
      const tutorialActive = !inline && stage715Demo && typeof stage715Demo.isActive === "function"
        && stage715Demo.isActive({state: S, UI}) === true;
      const startOptions = tutorialActive && typeof stage715Demo.firstIndependentBattleStartOptions === "function"
        ? stage715Demo.firstIndependentBattleStartOptions({opponentId: cid, state: S, UI})
        : null;
      const options = inline ? {...(startOptions || {}), inlineDraftExchange:true} : startOptions;
      if (Game.Conflict && typeof Game.Conflict.start === "function") {
        result = Game.Conflict.start(cid, options || undefined);
      } else if (Game.Conflict && typeof Game.Conflict.startWith === "function") {
        result = Game.Conflict.startWith(cid, options || undefined);
      }
      if (result && result.ok === true && tutorialActive
        && typeof stage715Demo.firstIndependentBattleStarted === "function") {
        stage715Demo.firstIndependentBattleStarted({
          opponentId: (result.battle && result.battle.opponentId) || cid,
          battle: result.battle || null,
          state: S,
          UI,
        });
      }
    } catch (_) {}

    if (result && result.ok === false && result.reason === "security_blocked") {
      const blockerText = result.blocker || "security_flag";
      const msg = `Служба безопасности блокирует баттл.${blockerText ? ` Причина: ${blockerText}` : ""}`;
      if (UI && typeof UI.showStatToast === "function") UI.showStatToast("points", msg);
      try { console.log(`[UX_AUDIT] action-disabled-hint action=call reason=${blockerText}`); } catch (_) {}
      return {blocked: true, result};
    }
    if (result && result.ok === false && Game.OrdinaryTerritory?.reason?.(result.reason)) {
      if (UI && typeof UI.showStatToast === "function") UI.showStatToast("points",Game.OrdinaryTerritory.reason(result.reason));
      return {blocked:true,result};
    }
    if (result && result.ok === false && (result.reason === "no_points" || result.reason === "insufficient")) {
      const msg = isBoomerUiMode() ? "Недостаточно 💰." : systemSay("errors", "insufficientPoints");
      if (UI && typeof UI.showStatToast === "function") UI.showStatToast("points", msg);
      return {blocked: true, result};
    }
    return {blocked: false, result};
  }

  UI.canStartOrdinaryNpcChatChallenge = (targetId) => !!getOrdinaryNpcChatInviteTarget(targetId);
  UI.startOrdinaryNpcChatChallenge = (targetId) => {
    const target = getOrdinaryNpcChatInviteTarget(targetId);
    if (!target) {
      const player = (S.players || {})[String(targetId)];
      if (player && player.npc === true) return {ok: false, reason: "not_eligible"};
      if (UI && typeof UI.showStatToast === "function") UI.showStatToast("points", isBoomerUiMode() ? "Такой игрок не найден." : "Такого нет.");
      return {ok: false, reason: "target_missing"};
    }
    const attempt = startInviteTarget(target, true);
    return attempt.result || {ok: false, reason: "start_unavailable"};
  };

  function isStage715DemoBattle(battle) {
    if (!battle || typeof battle !== "object") return false;
    const meta = battle.meta && typeof battle.meta === "object" ? battle.meta : {};
    return meta.stage715DemoBattle === true
      || meta.stage7_15_demo_battle === true
      || meta.demoId === "stage7_15_first_battle"
      || meta.sourceTag === "stage7_15_demo"
      || battle.sourceTag === "stage7_15_demo";
  }

  function isStage715OlegEscapeBattle(battle) {
    const demo = Game && Game.Stage715Demo;
    return !!(demo
      && typeof demo.isOlegEscapeBattle === "function"
      && demo.isOlegEscapeBattle(battle));
  }

  function isStage715RayhanScriptedBattle(battle) {
    return !!(battle
      && ((battle.meta && battle.meta.stage715RayhanScripted === true)
        || (battle.meta && battle.meta.stage715BattleId === "stage7_15_first_battle")
        || battle.battleId === "stage7_15_first_battle"
        || battle.id === "stage7_15_first_battle"));
  }

  function isStage715RayhanEventOwnedBattle(battle) {
    return !!(isStage715RayhanScriptedBattle(battle)
      && battle.meta
      && (battle.meta.stage715RayhanEventVotePending === true
        || battle.meta.stage715RayhanEventResolved === true));
  }

  function isStage715NastyaScriptedBattle(battle) {
    return !!(battle
      && ((battle.meta && battle.meta.stage715NastyaBattle === true)
        || (battle.meta && battle.meta.stage715BattleId === "stage7_15_nastya_battle")
        || battle.battleId === "stage7_15_nastya_battle"
        || battle.id === "stage7_15_nastya_battle"
        || (battle.attack && battle.attack.text === "Ты на проблемы нарываешься?")));
  }

  function isStage715OlegScriptedBattle(battle) {
    return !!(battle && battle.meta && battle.meta.stage715OlegBattle === true);
  }

  function stage715RayhanDomElementInfo(element) {
    if (!element) return null;
    let computed = null;
    try {
      computed = window.getComputedStyle ? window.getComputedStyle(element) : null;
    } catch (_) {}
    return {
      tag: element.tagName || null,
      id: element.id || null,
      className: element.className || null,
      hidden: !!element.hidden,
      inlineDisplay: element.style ? (element.style.display || null) : null,
      inlineVisibility: element.style ? (element.style.visibility || null) : null,
      display: computed ? computed.display : null,
      visibility: computed ? computed.visibility : null,
      isConnected: element.isConnected !== false,
      text: String(element.textContent || "").slice(0, 160)
    };
  }

  function traceStage715RayhanDom(stage, rendererBody, activeBattle, extra) {
    try {
      const devTrace = !!(Game && Game.__DEV && Game.__DEV.stage715RayhanDomTrace === true);
      const sourceBattles = [];
      if (S && Array.isArray(S.battles)) sourceBattles.push(...S.battles);
      if (Game && Game.__S && Array.isArray(Game.__S.battles)) sourceBattles.push(...Game.__S.battles);
      const rayhanBattle = activeBattle || sourceBattles.find(isStage715RayhanScriptedBattle) || null;
      if (!devTrace && !rayhanBattle) return;

      const queriedBody = document.querySelector("#battlesBody");
      const body = queriedBody || rendererBody || null;
      const payload = Object.assign({
        stage,
        selector: "#battlesBody",
        battlesBodyExists: !!queriedBody,
        rendererBodyMatchesQuery: !!(rendererBody && queriedBody && rendererBody === queriedBody),
        battlesBodyInnerHTMLLength: body ? body.innerHTML.length : 0,
        battlesBodyChildrenLength: body ? body.children.length : 0,
        activeBattle: rayhanBattle,
        body: stage715RayhanDomElementInfo(body),
        children: body ? Array.from(body.children).map(stage715RayhanDomElementInfo) : []
      }, extra || {});
      console.log("STAGE715_RAYHAN_DOM_TRACE", payload);
    } catch (_) {}
  }

  function stage715BattleBlockName() {
    const title = document.querySelector("#battlesHeader .battleTitleText");
    const raw = title && title.textContent ? title.textContent.trim() : "Баттлы";
    return raw.replace(/^[^А-Яа-яA-Za-zЁё]+|[^А-Яа-яA-Za-zЁё]+$/g, "").toLowerCase() || "баттлы";
  }

  function shouldHideStage715BattleBlock() {
    const demo = Game && Game.Stage715Demo;
    if (!demo || typeof demo.isActive !== "function") return false;
    let active = false;
    try { active = !!demo.isActive({ state: S, UI }); } catch (_) { active = false; }
    if (!active) return false;

    if (typeof demo.shouldRevealBattleBlock === "function") {
      try { return !demo.shouldRevealBattleBlock({ state: S, UI }); } catch (_) {}
    }

    const battles = S && Array.isArray(S.battles) ? S.battles : [];
    return !battles.some(isStage715DemoBattle);
  }

  function getRawCountsFromVoters(c) {
    if (!c || !c.voters || typeof c.voters !== "object") {
      const a = Number.isFinite(c && c.votesA) ? (c.votesA | 0) : (Number.isFinite(c && c.aVotes) ? (c.aVotes | 0) : 0);
      const b = Number.isFinite(c && c.votesB) ? (c.votesB | 0) : (Number.isFinite(c && c.bVotes) ? (c.bVotes | 0) : 0);
      return { a, b, total: (a + b) | 0 };
    }
    let a = 0;
    let b = 0;
    for (const id of Object.keys(c.voters)) {
      const side = c.voters[id];
      if (side === "a" || side === "attacker") a++;
      else if (side === "b" || side === "defender") b++;
    }
    return { a, b, total: (a + b) | 0 };
  }

  function showBtnToastRight(btn, text) {
    if (!btn) return;
    const msg = String(text || "").trim();
    if (!msg) return;
    // Render toast as a body-level absolutely positioned element so it survives
    // rapid re-renders of the battle card (which may detach button's parent).
    let el = document.querySelector(".btnToastRight[data-for-btid=\"" + (btn.dataset && btn.dataset.battleId ? String(btn.dataset.battleId) : "") + "\"]");
    if (!el) {
      el = document.createElement("div");
      el.className = "btnToastRight";
      el.setAttribute("data-for-btid", (btn.dataset && btn.dataset.battleId) ? String(btn.dataset.battleId) : "");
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
      const r = btn.getBoundingClientRect();
      const left = (r.right + (window.pageXOffset || document.documentElement.scrollLeft || 0) + 8);
      const top = (r.top + (window.pageYOffset || document.documentElement.scrollTop || 0) + (r.height / 2));
      el.style.left = String(Math.round(left)) + "px";
      el.style.top = String(Math.round(top)) + "px";
      el.style.transform = "translateY(-50%)";
      el.style.display = "block";
      // show
    } catch (_) {}
  }

  function showChipToastAbove(chip, text) {
    if (!chip) return;
    const msg = String(text || "").trim();
    if (!msg) return;
    try { chip.style.position = "relative"; } catch (_) {}
    const battleId = chip.dataset && chip.dataset.battleId ? String(chip.dataset.battleId) : "";
    let el = Array.from(document.querySelectorAll(".chipToast")).find((node) => String(node.dataset && node.dataset.forBattleId || "") === battleId);
    if (!el) {
      el = document.createElement("div");
      el.className = "chipToast";
      el.dataset.forBattleId = battleId;
      el.style.position = "absolute";
      el.style.left = "50%";
      el.style.transform = "translateX(-50%)";
      el.style.padding = "4px 8px";
      el.style.borderRadius = "8px";
      el.style.fontSize = "12px";
      el.style.fontWeight = "900";
      el.style.whiteSpace = "nowrap";
      el.style.background = "rgba(0,0,0,0.75)";
      el.style.color = "white";
      el.style.zIndex = "9999";
      el.style.pointerEvents = "auto";
      el.style.cursor = "pointer";
      el.onclick = () => { try { el.remove(); } catch (_) { el.style.display = "none"; } };
      try { document.body.appendChild(el); } catch (_) {}
    }
    el.textContent = msg;
    try {
      const r = chip.getBoundingClientRect();
      el.style.left = `${Math.round(r.left + (r.width / 2) + (window.pageXOffset || document.documentElement.scrollLeft || 0))}px`;
      el.style.top = `${Math.round(r.top + (window.pageYOffset || document.documentElement.scrollTop || 0) - 6)}px`;
      el.style.transform = "translate(-50%, -100%)";
    } catch (_) {}
    el.style.display = "block";
    el.style.opacity = "1";
  }

  const UI_CROWD_TIMER_WARMUP_MS = 60000;
  const UI_CROWD_TIMER_COUNTDOWN_MS = 10000;
  function getUiCrowdTimerState(crowd){
  const nowMs = Date.now();
  const startedAtMs = (crowd && Number.isFinite(crowd.startedAtMs)) ? (crowd.startedAtMs | 0) : (nowMs - UI_CROWD_TIMER_WARMUP_MS);
  const warmupEndMs = startedAtMs + UI_CROWD_TIMER_WARMUP_MS;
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
  return { inWarmup, countdownActive, warmupEndMs, seconds, leftMs, countdownStartMs, countdownEndMs };
}

  // Keep a specific battle card in view across re-renders.
  UI._battleFocus = UI._battleFocus || { id: null, offset: null, at: 0 };

  function _findScrollParent(el) {
    let p = el;
    while (p && p !== document.body) {
      try {
        const cs = window.getComputedStyle(p);
        const oy = cs && cs.overflowY;
        if (oy === "auto" || oy === "scroll") return p;
      } catch (_) {}
      p = p.parentElement;
    }
    return window;
  }

  function _captureBattleFocus(battleId, cardEl) {
    try {
      if (!battleId || !cardEl) return;
      const sp = _findScrollParent(cardEl);
      if (sp === window) {
        const r = cardEl.getBoundingClientRect();
        UI._battleFocus = { id: battleId, offset: r.top, at: Date.now() };
      } else {
        const sr = sp.getBoundingClientRect();
        const cr = cardEl.getBoundingClientRect();
        UI._battleFocus = { id: battleId, offset: (cr.top - sr.top), at: Date.now() };
      }
    } catch (_) {}
  }

  function _applyBattleFocus() {
    try {
      const f = UI._battleFocus;
      if (!f || !f.id) return;
      // Only auto-follow shortly after a user action.
      if (!f.at || (Date.now() - f.at) > 1200) return;

      const body = $("battlesBody");
      if (!body) return;
      const card = body.querySelector(`[data-battle-id="${CSS.escape(String(f.id))}"]`);
      if (!card) return;

      const sp = _findScrollParent(card);
      if (sp === window) {
        const r = card.getBoundingClientRect();
        const delta = r.top - f.offset;
        if (Math.abs(delta) > 2) window.scrollBy(0, delta);
      } else {
        const sr = sp.getBoundingClientRect();
        const cr = card.getBoundingClientRect();
        const newOffset = cr.top - sr.top;
        const delta = newOffset - f.offset;
        if (Math.abs(delta) > 2) sp.scrollTop += delta;
      }
    } catch (_) {}
  }

 // Draw voting tickers (kept stable across renders)
 UI._drawTickers = UI._drawTickers || Object.create(null);
 UI._ensureDrawTicker = (battleId, getBattle, onTick) => {
   if (UI._drawTickers[battleId]) return;
   UI._drawTickers[battleId] = setInterval(() => {
      try {
        const b = getBattle();
       if (!b || (!isDrawBattle(b))) {
         clearInterval(UI._drawTickers[battleId]);
         delete UI._drawTickers[battleId];
         return;
       }
        onTick(b);
      } catch (_) {}
    }, 250);
  };
  UI._clearDrawTicker = (battleId) => {
    if (!UI._drawTickers[battleId]) return;
    try { clearInterval(UI._drawTickers[battleId]); } catch (_) {}
    delete UI._drawTickers[battleId];
  };

  // Escape voting tickers (kept stable across renders)
  UI._escapeTickers = UI._escapeTickers || Object.create(null);
  UI._ensureEscapeTicker = (battleId, getBattle, onTick) => {
    if (UI._escapeTickers[battleId]) return;
    UI._escapeTickers[battleId] = setInterval(() => {
      try {
        const b = getBattle();
        if (!b || (!isEscapeVote(b))) {
          clearInterval(UI._escapeTickers[battleId]);
          delete UI._escapeTickers[battleId];
          return;
        }
        onTick(b);
      } catch (_) {}
    }, 250);
  };
  UI._clearEscapeTicker = (battleId) => {
    if (!UI._escapeTickers[battleId]) return;
    try { clearInterval(UI._escapeTickers[battleId]); } catch (_) {}
    delete UI._escapeTickers[battleId];
  };

  // Coalesced async finalization / render scheduling for draw tickers.
  // Prevents synchronous spikes when many tickers fire near the same end time.
  UI._drawFinalizePending = UI._drawFinalizePending || Object.create(null);
  UI._drawRenderPending = UI._drawRenderPending || false;
  UI._scheduleDrawFinalize = (battleId) => {
    try {
      if (UI._drawFinalizePending[battleId]) return;
      UI._drawFinalizePending[battleId] = true;
      setTimeout(() => {
        try { delete UI._drawFinalizePending[battleId]; } catch(_) {}
        try { if (Game && Game.Conflict && typeof Game.Conflict.finalizeCrowdVote === "function") Game.Conflict.finalizeCrowdVote(battleId); } catch (_) {}
      }, 0);
    } catch (_) {}
  };
  UI._scheduleDrawRequestAll = () => {
    try {
      if (UI._drawRenderPending) return;
      UI._drawRenderPending = true;
      setTimeout(() => {
        try { UI._drawRenderPending = false; } catch(_) {}
        try { requestAll(); } catch (_) {}
      }, 0);
    } catch (_) {}
  };

  const nowMs = () => Date.now();
  const fmtSec = (ms) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return String(s);
  };

  // Normalize timer field names across modules (some use endAt, some endsAt).
  // Returns the best-effort numeric end time (ms) or 0.
  function _normEnds(v) {
    try {
      if (!v || typeof v !== "object") return 0;
      const ea = Number(v.endAt);
      const es = Number(v.endsAt);
      const hasEA = Number.isFinite(ea) && ea > 0;
      const hasES = Number.isFinite(es) && es > 0;
      if (!hasEA && hasES) v.endAt = es;
      if (!hasES && hasEA) v.endsAt = ea;
      const out = Number(v.endAt || v.endsAt || 0);
      return Number.isFinite(out) ? out : 0;
    } catch (_) {
      return 0;
    }
  }

 const spendPoints = (amount, reason) => {
   try {
     if (Game.__A && typeof Game.__A.spendPoints === "function") {
       return Game.__A.spendPoints(amount, reason);
     }
   } catch (_) {}
   return false;
 };

 function trackBattleChoice(action, argId, battleId, result) {
   if (result === false || (result && result.ok === false)) return;
   if (Game.Telemetry && typeof Game.Telemetry.choiceSelected === "function") {
     Game.Telemetry.choiceSelected({
       flowId: "argument_battle",
       stateId: action,
       choiceId: argId,
       battleId,
     });
   }
 }

 function bindBattleArgClicks(body = $("battlesBody")) {
   if (!body || body.__argClicksBound) return;
   body.__argClicksBound = true;
   body.addEventListener("click", (e) => {
     const chip = e && e.target && e.target.closest
       ? e.target.closest(".chip[data-action='pickDefense'][data-arg-id]")
       : null;
     const card = chip && chip.closest ? chip.closest(".battleCard") : null;
     if (!chip || !card || !String(card.textContent || "").includes("Ты на проблемы нарываешься?")) return;
     const controller = Game && Game.Stage715Demo;
     if (!controller || typeof controller.handleNastyaDefenseChoice !== "function") return;
     stop(e);
     const result = controller.handleNastyaDefenseChoice(chip.dataset.battleId, chip.dataset.argId);
     trackBattleChoice("pickDefense", chip.dataset.argId, chip.dataset.battleId, result);
   }, true);
   body.addEventListener("click", (e) => {
     const chip = e && e.target && e.target.closest
       ? e.target.closest(".chip[data-action][data-arg-id]")
       : null;
     if (!chip || !body.contains(chip)) return;
     const action = chip.dataset.action;
     const argId = chip.dataset.argId;
     const battleId = chip.dataset.battleId;
     if (!battleId || !argId) return;

     const card = chip.closest(".battleCard");
     _captureBattleFocus(battleId, card);

     if (action === "pickAttack") {
       const fn = (Game.Conflict && typeof Game.Conflict.pickAttack === "function")
         ? Game.Conflict.pickAttack
         : (Game.Conflict && typeof Game.Conflict.chooseAttack === "function")
           ? Game.Conflict.chooseAttack
           : (Game.Conflict && typeof Game.Conflict.selectAttack === "function")
             ? Game.Conflict.selectAttack
             : null;
       if (fn) {
         stop(e);
         const result = fn.call(Game.Conflict, battleId, argId);
         trackBattleChoice(action, argId, battleId, result);
       }
       return;
     }

     if (action === "pickDefense") {
       const cardText = card ? String(card.textContent || "") : "";
       if (battleId === "stage7_15_first_battle"
         || battleId === "stage7_15_nastya_battle"
         || cardText.includes("Ты на проблемы нарываешься?")) {
         stop(e);
         return;
       }
       const fn = (Game.Conflict && typeof Game.Conflict.pickDefense === "function")
         ? Game.Conflict.pickDefense
         : (Game.Conflict && typeof Game.Conflict.chooseDefense === "function")
           ? Game.Conflict.chooseDefense
           : (Game.Conflict && typeof Game.Conflict.selectDefense === "function")
             ? Game.Conflict.selectDefense
             : null;
       if (fn) {
         stop(e);
         const result = fn.call(Game.Conflict, battleId, argId);
         trackBattleChoice(action, argId, battleId, result);
       }
     }
   }, false);
 }

  function clearBattleChoices(b){
    if (!b) return;
    delete b._attackChoices;
    delete b._defenseChoices;
    delete b._choicesForStatus;
    const id = b.id != null ? String(b.id) : null;
    if (id && UI._battleChoiceCache) {
      delete UI._battleChoiceCache.attack[id];
      delete UI._battleChoiceCache.defense[id];
      delete UI._battleChoiceCache.status[id];
    }
  }

  const shuffleInPlace = (arr) => {
    try {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
      }
    } catch (_) {}
    return arr;
  };

  // Helpers
  const clsForColor = (color, hidden = false) => {
    if (hidden) return "chip hiddenPower";

    // Support only short codes.
    if (color === "y") return "chip y";
    if (color === "o") return "chip o";
    if (color === "r") return "chip r";
    if (color === "k") return "chip k";

    return "chip";
  };

  const oppInfluence = (opp) => opp ? (opp.influence || 0) : 0;

  // Normalize battle result text to the canonical trio: Победа / Поражение / Толпа решает
  function _normalizeResultText(bb) {
    try {
      if (!bb) return "Результат готов.";

      const raw = (bb.resultLine != null) ? String(bb.resultLine) : "";
      const rawL = raw.toLowerCase();

      // If core/UI used flavor text for draw, normalize it.
      if (rawL.includes("чил")) return raw;
      if (rawL.includes("нич") || rawL.includes("draw") || rawL.includes("tie") || rawL.includes("peace")) {
        return t("battle_draw");
      }
      if (rawL.includes("побед") || rawL.includes("win") || rawL.includes("victory") || rawL.includes("won")) {
        return t("battle_win");
      }
      if (rawL.includes("пораж") || rawL.includes("проиг") || rawL.includes("lose") || rawL.includes("loss") || rawL.includes("lost")) {
        return t("battle_loss");
      }

      // Derive from common structured outcome fields.
      const r = (bb.result || bb.outcome || bb.final || bb.status || "");
      const rr = String(r).toLowerCase();

      if (rr === "win" || rr === "victory" || rr === "won" || rr === "attacker_win" || rr === "a_win") return t("battle_win");
      if (rr === "lose" || rr === "loss" || rr === "lost" || rr === "defender_win" || rr === "b_win") return t("battle_loss");
      if (rr === "draw" || rr === "tie" || rr === "peace" || rr === "chill") return t("battle_draw");

      // If there was some other text, keep it (but avoid empty).
      if (raw && raw.trim()) return raw;
      return "Результат готов.";
    } catch (_) {
      return "Результат готов.";
    }
  }

  const OUTCOME_PATTERNS = {
    win: ["побед", "victory", "winner", "attacker_win", "a_win", "won"],
    lose: ["пораж", "проиг", "lose", "loss", "defender_win", "b_win", "lost"],
    draw: ["нич", "draw", "tie", "peace", "chill"]
  };

  function outcomeKeyFromValue(raw) {
    if (raw == null) return null;
    const normalized = String(raw).toLowerCase();
    for (const part of OUTCOME_PATTERNS.win) {
      if (normalized.includes(part)) return "win";
    }
    for (const part of OUTCOME_PATTERNS.lose) {
      if (normalized.includes(part)) return "lose";
    }
    for (const part of OUTCOME_PATTERNS.draw) {
      if (normalized.includes(part)) return "draw";
    }
    return null;
  }

  function getBattleOutcomeKey(battle) {
    if (!battle) return null;
    const keys = ["result", "outcome", "final", "status"];
    for (const key of keys) {
      const normalized = outcomeKeyFromValue(battle[key]);
      if (normalized) return normalized;
    }
    return outcomeKeyFromValue(battle.resultLine || "");
  }

  function getBattleOutcomeLabel(battle) {
    const key = getBattleOutcomeKey(battle);
    if (key === "win") return t("battle_win");
    if (key === "lose") return t("battle_loss");
    if (key === "draw") return t("battle_draw");
    return "";
  }

  const OUTGOING_DIRECTION_TOKENS = new Set(["outgoing", "out"]);
  const INCOMING_DIRECTION_TOKENS = new Set(["incoming", "in"]);
  const ARG_TEXT_KEYS = ["text", "value", "arg", "statement", "line", "label", "title", "description", "q"];

  function getSafeId(value) {
    if (value == null) return null;
    try {
      const cleaned = String(value).trim();
      return cleaned ? cleaned : null;
    } catch (_) {
      return null;
    }
  }

  function getMeId() {
    return (S && S.me && S.me.id) ? String(S.me.id) : "me";
  }

  function getBattleAttackerId(battle) {
    if (!battle) return null;
    const keys = ["attackerId", "aId", "playerAId", "p1Id", "p1", "fromId", "from"]; 
    for (const key of keys) {
      if (battle[key] != null) {
        return String(battle[key]);
      }
    }
    if (typeof battle.fromThem === "boolean") {
      return battle.fromThem ? (getSafeId(battle.opponentId) || "opponent") : getMeId();
    }
    return null;
  }

  function getBattleDefenderId(battle) {
    if (!battle) return null;
    const keys = ["defenderId", "dId", "playerBId", "p2Id", "p2", "toId", "to"];
    for (const key of keys) {
      if (battle[key] != null) {
        return String(battle[key]);
      }
    }
    if (typeof battle.fromThem === "boolean") {
      return battle.fromThem ? getMeId() : (getSafeId(battle.opponentId) || "opponent");
    }
    if (battle.opponentId != null) {
      return String(battle.opponentId);
    }
    return null;
  }

  function getBattleInitiatorId(battle) {
    if (!battle) return null;
    const keys = ["createdBy", "created_by", "creatorId", "initiatorId", "initiatedBy", "meInitiated", "meInitiatedBy", "initiated"];
    for (const key of keys) {
      if (battle[key] != null) {
        return String(battle[key]);
      }
    }
    return null;
  }

  function getBattleDirectionInfo(battle) {
    const attackerId = getBattleAttackerId(battle);
    const defenderId = getBattleDefenderId(battle);
    const info = {
      isOutgoing: false,
      direction: null,
      hasBDirection: false,
      fallbackUsed: false,
      reason: null,
      unknownDirection: false,
      attackerId: attackerId,
      defenderId: defenderId,
      hasAttackerId: !!attackerId,
      hasDefenderId: !!defenderId
    };
    if (!battle) return info;
    const meId = getMeId();
    const explicitDirection = (typeof battle.direction === "string") ? battle.direction : null;
    let rawDirection = explicitDirection;
    if (rawDirection == null) {
      if (typeof battle.bDirection === "string") rawDirection = battle.bDirection;
      else if (typeof battle.bdirection === "string") rawDirection = battle.bdirection;
    }
    info.hasBDirection = typeof explicitDirection === "string" && explicitDirection.length > 0;

    if (rawDirection != null) {
      const cleaned = String(rawDirection).trim();
      info.direction = cleaned || null;
      if (cleaned) {
        const norm = cleaned.toLowerCase();
        if (OUTGOING_DIRECTION_TOKENS.has(norm)) {
          info.isOutgoing = true;
          info.reason = "direction";
          return info;
        }
        if (INCOMING_DIRECTION_TOKENS.has(norm)) {
          info.isOutgoing = false;
          info.reason = "direction";
          return info;
        }
      }
    }

    if (attackerId) {
      info.isOutgoing = attackerId === meId;
      info.reason = "attackerId";
      return info;
    }

    const initiatorId = getBattleInitiatorId(battle);
    if (initiatorId) {
      info.isOutgoing = initiatorId === meId;
      info.fallbackUsed = true;
      info.reason = "initiator";
      return info;
    }

    info.unknownDirection = true;
    info.reason = "unknown";
    return info;
  }

  function isOutgoingBattle(battle) {
    return getBattleDirectionInfo(battle).isOutgoing;
  }

  function extractArgText(arg) {
    if (!arg) return null;
    for (const key of ARG_TEXT_KEYS) {
      if (arg[key] != null) {
        const value = String(arg[key]).trim();
        if (value) return value;
      }
    }
    return null;
  }

  function normalizeArgText(value) {
    if (value == null) return null;
    const text = String(value).trim();
    return text ? text : null;
  }

  function findFirstArgText(sources) {
    if (!Array.isArray(sources)) return null;
    for (const src of sources) {
      const text = extractArgText(src);
      if (text) return text;
    }
    return null;
  }

  function getBattleArgumentTexts(battle) {
    if (!battle) return { opponent: null, mine: null };
    const opponent = findFirstArgText([
      battle.attack,
      battle.battleCtx && battle.battleCtx.attack,
      battle.ctx && battle.ctx.attack,
      battle.log && battle.log.attack
    ]) || normalizeArgText(battle.opponentArgText || battle.opponentArg);

    const scriptedMine = battle.meta && battle.meta.stage715SelectedDefenseText
      ? normalizeArgText(battle.meta.stage715SelectedDefenseText)
      : (battle.defense && battle.defense.stage715DisplayText
        ? normalizeArgText(battle.defense.stage715DisplayText)
        : null);
    const mine = scriptedMine || findFirstArgText([
      battle.defense,
      battle.battleCtx && battle.battleCtx.defense,
      battle.ctx && battle.ctx.defense,
      battle.log && battle.log.defense
    ]) || normalizeArgText(battle.myCounterArgText || battle.myCounterArg);

    return { opponent, mine };
  }

  function normalizeArgColorKey(value) {
    if (value == null) return null;
    const str = String(value).trim().toLowerCase();
    return str ? str : null;
  }

  function findFirstArgColorKey(sources) {
    if (!Array.isArray(sources)) return null;
    for (const arg of sources) {
      if (!arg || typeof arg !== "object") continue;
      const colorValue = arg.color || arg.argColor || arg.colorKey || arg.argColorKey || arg._color;
      const normalized = normalizeArgColorKey(colorValue);
      if (normalized) return normalized;
    }
    return null;
  }

  function getBattleArgumentColorKeys(battle) {
    if (!battle) return { opponent: null, mine: null };
    const opponentSources = [
      battle.attack,
      battle.battleCtx && battle.battleCtx.attack,
      battle.ctx && battle.ctx.attack,
      battle.log && battle.log.attack
    ];
    const mineSources = [
      battle.defense,
      battle.battleCtx && battle.battleCtx.defense,
      battle.ctx && battle.ctx.defense,
      battle.log && battle.log.defense
    ];
    const fallbackOpponent = normalizeArgColorKey(
      battle.attackColor || battle.oppColor || battle.opponentColor || battle.attackColorKey || battle.color
    );
    const fallbackMine = normalizeArgColorKey(
      battle.defenseColor || battle.myColor || battle.counterColor || battle.myColorKey
    );
    return {
      opponent: findFirstArgColorKey(opponentSources) || fallbackOpponent,
      mine: findFirstArgColorKey(mineSources) || fallbackMine
    };
  }

  function createBattleRenderNodeState() {
    return {
      wroteOppArgNode: false,
      wroteMyCounterNode: false,
      wroteResultNode: false,
      wroteRematchNode: false
    };
  }

  function determineBattleCardMode(isEscape, isDraw, isResolved, isOutgoingCard) {
    if (isEscape) return "escape_vote";
    if (isDraw) return "draw_vote";
    if (isResolved) return isOutgoingCard ? "outgoing_resolved" : "incoming_resolved";
    return "active";
  }

  function logBattleCardRenderFinal(battleId, mode, nodes) {
    const bid = battleId != null ? String(battleId) : null;
    const nodesState = nodes || createBattleRenderNodeState();
    const payload = Object.assign(
      {
        battleId: bid,
        mode: mode != null ? String(mode) : null
      },
      nodesState
    );
    try { console.info("UI_BATTLE_CARD_RENDER_FINAL_V1", payload); } catch (_) {}
    try {
      if (bid) {
        UI._lastBattleCardRenderFinalLog[bid] = payload;
      }
    } catch (_) {}
  }

  function renderResolvedBattleCardCore(card, battle, opts) {
    if (!card || !battle) return createBattleRenderNodeState();
    const ctx = Object.assign({
      argumentTexts: null,
      labels: null,
      testIds: null,
      rematchHandler: null,
      outcomeLabel: null,
      showResolvedChoices: true,
      canRematch: false,
      suppressOutcome: false
    }, opts || {});

    const argumentTexts = ctx.argumentTexts || getBattleArgumentTexts(battle);
    const rawArgumentColors = ctx.argumentColors || getBattleArgumentColorKeys(battle);
    const argumentColors = {
      opponent: normalizeArgColorKey(rawArgumentColors && rawArgumentColors.opponent),
      mine: normalizeArgColorKey(rawArgumentColors && rawArgumentColors.mine)
    };
    const labels = ctx.labels || { opponent: "Аргумент оппонента", mine: "Мой контраргумент" };
    const testIds = ctx.testIds || { opponent: "outgoing-opp-arg", mine: "outgoing-my-counter" };
    const rematchHandler = (typeof ctx.rematchHandler === "function") ? ctx.rematchHandler : (id => triggerRematchFlow(id));
    const result = createBattleRenderNodeState();
    const normalizeLine = (value) => {
      const text = (value != null) ? String(value).trim() : "";
      return text ? text : "—";
    };

    const removeExistingArgRows = (testId) => {
      if (!testId) return;
      const selector = `[data-testid="${String(testId)}"]`;
      const existingRows = Array.from(card.querySelectorAll(selector));
      existingRows.forEach((row) => {
        const prev = row.previousElementSibling;
        if (prev && prev.classList && prev.classList.contains("noteLine")) {
          prev.remove();
        }
        row.remove();
      });
    };

    const revealColor = battle.revealColor || (battle.attack && (battle.attack.color || battle.attack._color)) || (battle.defense && battle.defense.color) || null;
    if (battle.attack && !battle.attack.color && revealColor) {
      battle.attack.color = revealColor;
    }

    const appendArgRow = (label, text, colorKey, testId) => {
      if (testId) removeExistingArgRows(testId);
      const title = document.createElement("div");
      title.className = "noteLine";
      title.textContent = label;
      card.appendChild(title);
      const row = document.createElement("div");
      row.className = "choiceRow";
      if (testId) row.dataset.testid = testId;
      const chip = document.createElement("div");
      const resolvedColorKey = normalizeArgColorKey(colorKey);
      chip.className = clsForColor(resolvedColorKey);
      if (!resolvedColorKey) {
        chip.style.color = "rgba(255,255,255,.92)";
        chip.dataset.argColorKey = "neutral";
      } else {
        chip.dataset.argColorKey = resolvedColorKey;
        if (resolvedColorKey === "k") {
          chip.style.color = "#ddd";
        } else {
          chip.style.color = "black";
        }
      }
      chip.textContent = normalizeLine(text);
      row.appendChild(chip);
      card.appendChild(row);
      return {
        colorKey: resolvedColorKey,
        chipClass: chip.className
      };
    };

    const oppChipInfo = appendArgRow(labels.opponent, argumentTexts.opponent, argumentColors.opponent, testIds.opponent);
    result.wroteOppArgNode = true;
    const myChipInfo = appendArgRow(labels.mine, argumentTexts.mine, argumentColors.mine, testIds.mine);
    result.wroteMyCounterNode = true;

    const shouldShowResolvedChoiceChips = !!ctx.showResolvedChoices && ctx.mode !== "incoming_resolved";

    if (ctx.mode === "incoming_resolved") {
      const gatherArgNodes = (testId) => {
        if (!testId) return { nodes: [], colorKeys: [], testIds: [] };
        const selector = `[data-testid="${String(testId)}"]`;
        const nodes = Array.from(card.querySelectorAll(selector));
        const colorKeys = nodes.map((node) => {
          const chip = node.querySelector(".chip");
          if (!chip || !chip.dataset) return null;
          const key = chip.dataset.argColorKey;
          return (typeof key === "string" && key.trim()) ? key.trim() : null;
        });
        const ids = nodes.map((node) => (node.dataset && node.dataset.testid) ? node.dataset.testid : null);
        return { nodes, colorKeys, testIds: ids };
      };
      const oppDiag = gatherArgNodes(testIds.opponent);
      const myDiag = gatherArgNodes(testIds.mine);
      const dupPayload = {
        battleId: battle.id != null ? String(battle.id) : null,
        mode: ctx.mode,
        oppArgPillsCount: oppDiag.nodes.length,
        myCounterPillsCount: myDiag.nodes.length,
        oppArgColorKeys: oppDiag.colorKeys,
        myCounterColorKeys: myDiag.colorKeys,
        oppArgTestIds: oppDiag.testIds,
        myCounterTestIds: myDiag.testIds,
        dupFlags: {
          oppDup: oppDiag.nodes.length > 1,
          myDup: myDiag.nodes.length > 1
        }
      };
      try {
        console.info("UI_BATTLE_RESOLVED_ARGS_DUP_V1", dupPayload);
      } catch (_) {}
    }

    try {
      const payload = {
        battleId: battle.id != null ? String(battle.id) : null,
        mode: ctx.mode || null,
        oppColorKey: oppChipInfo && oppChipInfo.colorKey ? oppChipInfo.colorKey : null,
        myColorKey: myChipInfo && myChipInfo.colorKey ? myChipInfo.colorKey : null,
        oppClass: oppChipInfo && oppChipInfo.chipClass ? oppChipInfo.chipClass : null,
        myClass: myChipInfo && myChipInfo.chipClass ? myChipInfo.chipClass : null
      };
      console.info("UI_BATTLE_ARG_COLOR_V1", payload);
    } catch (_) {}

    if (shouldShowResolvedChoiceChips && battle.attack) {
      const aRow = document.createElement("div");
      aRow.className = "choiceRow";
      const a = document.createElement("div");
      a.className = clsForColor(battle.attack.color);
      a.textContent = argCanonUiText(battle.attack, "Q");
      if (!battle.attack.color) {
        a.className = clsForColor(null, true);
        a.style.color = "rgba(255,255,255,.92)";
      } else if (battle.attack.color === "k") {
        a.style.color = "#ddd";
      } else {
        a.style.color = "black";
      }
      aRow.appendChild(a);
      card.appendChild(aRow);
    }

    if (shouldShowResolvedChoiceChips && battle.defense) {
      const dRow = document.createElement("div");
      dRow.className = "choiceRow";
      const d = document.createElement("div");
      d.className = clsForColor(battle.defense.color);
      const stage715NastyaResolvedText = battle.attack
        && battle.attack.text === "Ты на проблемы нарываешься?"
        && (battle.result === "win" || battle.status === "finished")
        ? "Кажется, нет…"
        : null;
      d.textContent = battle.meta && battle.meta.stage715SelectedDefenseText
        ? String(battle.meta.stage715SelectedDefenseText)
        : (stage715NastyaResolvedText || argCanonUiText(battle.defense, "A"));
      if (!battle.defense.color) {
        d.className = clsForColor(null, true);
        d.style.color = "rgba(255,255,255,.92)";
      } else if (battle.defense.color === "k") {
        d.style.color = "#ddd";
      } else {
        d.style.color = "black";
      }
      dRow.appendChild(d);
      card.appendChild(dRow);
    }

    const outcomeLabel = ctx.suppressOutcome
      ? ""
      : (ctx.outcomeLabel && String(ctx.outcomeLabel).trim())
      ? String(ctx.outcomeLabel).trim()
      : (getBattleOutcomeLabel(battle) || _normalizeResultText(battle));
    if (ctx.suppressOutcome) return result;
    const res = document.createElement("div");
    res.className = "battleTop";
    res.dataset.testid = "battle-result-pill";
    res.innerHTML = `<div class="kpill"><strong>${escapeHtml(outcomeLabel)}</strong></div>`;
    card.appendChild(res);
    result.wroteResultNode = true;
    try {
      const rl = (battle.resultLine != null) ? String(battle.resultLine) : "";
      const rll = rl.toLowerCase();
      if (!rl.trim() || rll.includes("чил") || rll.includes("peace") || rll.includes("draw") || rll.includes("tie")) {
        battle.resultLine = outcomeLabel;
      }
    } catch (_) {}

    if (ctx.canRematch) {
      const rematchActions = document.createElement("div");
      rematchActions.className = "actions";
      const rematchBtn = document.createElement("button");
      rematchBtn.className = "btn small";
      rematchBtn.type = "button";
      rematchBtn.dataset.testid = "battle-rematch-btn";
      rematchBtn.textContent = t("battle_action_rematch");
      rematchBtn.onclick = (e) => {
        stop(e);
        _captureBattleFocus(battle.id, card);
        rematchHandler(battle.id);
      };
      rematchActions.appendChild(rematchBtn);
      card.appendChild(rematchActions);
      result.wroteRematchNode = true;
    }

    return result;
  }

  function countIncomingRematchButtons(battle) {
    if (!battle) return 0;
    const youAreLoser = isBattleLossForMe(battle);
    if (!youAreLoser) return 0;
    const rem = battle.rematch || null;
    let buttons = 0;
    if (rem && rem.requestedAt && rem.decided !== true) {
      const requesterId = rem.requestedBy || null;
      const isFromMe = requesterId === "me";
      if (!isFromMe) buttons += 2;
    }
    if (rem && rem.requestedAt && rem.decided === true) {
      if (rem.accepted === false) {
        buttons += 1;
      }
    }
    if (!rem || (rem.decided === true && rem.accepted === true)) {
      buttons += 1;
    }
    return buttons;
  }

  function getBattleOutcomeValue(battle) {
    if (!battle) return null;
    const keys = ["result", "outcome", "final", "status", "resultLine"];
    for (const key of keys) {
      if (battle[key] != null) {
        const value = String(battle[key]).trim();
        if (value) return value;
      }
    }
    return null;
  }

  function isBattleLossForMe(battle) {
    const outcome = getBattleOutcomeValue(battle);
    if (!outcome) return false;
    const normalized = String(outcome).trim().toLowerCase();
    return normalized === "lose" || normalized === "loss" || normalized === "defeat";
  }

  function isBattleResolved(battle) {
    if (!battle) return false;
    if (battle.resolved === true) return true;
    if (battle.status === "finished") return true;
    if (battle.result != null || battle.outcome != null) return true;
    if (battle.endedBy != null) return true;
    if (battle.winnerId != null || battle.winner != null) return true;
    if (battle.resultIfAny != null) return true;
    return false;
  }

  function buildBattleCardBranchPayload(battle, directionInfo, argumentTexts, branch, resolved, playerLost) {
    if (!battle || !directionInfo) return null;
    const args = argumentTexts || { opponent: null, mine: null };
    const rematchButtons = countIncomingRematchButtons(battle);
    const lost = !!playerLost;
    return {
      battleId: battle.id != null ? String(battle.id) : null,
      isResolved: resolved === true || battle.resolved === true,
      isOutgoing: !!directionInfo.isOutgoing,
      attackerId: directionInfo.attackerId || null,
      defenderId: directionInfo.defenderId || null,
      meId: getMeId(),
      direction: directionInfo.direction || null,
      hasBDirection: !!directionInfo.hasBDirection,
      hasAttackerId: !!directionInfo.hasAttackerId,
      hasDefenderId: !!directionInfo.hasDefenderId,
      outcome: getBattleOutcomeValue(battle),
      hasOppArg: !!args.opponent,
      hasMyCounter: !!args.mine,
      canRematch: lost && (!!directionInfo.isOutgoing || rematchButtons > 0),
      fallbackUsed: !!directionInfo.fallbackUsed,
      unknownDirection: !!directionInfo.unknownDirection,
      branch: branch || null
    };
  }

  function logBattleCardBranch(payload) {
    if (!payload) return;
    try { console.info("UI_BATTLE_CARD_BRANCH_V1", payload); } catch (_) {}
    try { if (UI) UI._lastBattleCardBranchLog = payload; } catch (_) {}
  }

  function rematchErrorToast(reason) {
    if (!reason) return;
    const statToast = (msg) => {
      if (UI && typeof UI.showStatToast === "function") UI.showStatToast("points", msg);
    };
    const toast = (msg) => {
      if (UI && typeof UI.showToast === "function") UI.showToast(msg);
    };
    const normalized = String(reason).toLowerCase();
    const territoryReason=Game.OrdinaryTerritory?.reason?.(normalized);
    if(territoryReason){statToast(territoryReason);return;}
    if (["no_points", "insufficient", "min_reserve", "minreserve"].includes(normalized)) {
      statToast(isBoomerUiMode() ? "Недостаточно 💰." : systemSay("errors", "insufficientPoints"));
      return;
    }
    if (normalized === "already_requested") {
      toast(isBoomerUiMode() ? "Реванш уже запрошен." : "Реванш: ожидание");
      return;
    }
    if (normalized === "not_eligible") {
      toast(isBoomerUiMode() ? "Повторный спор недоступен: текущий спор ещё не завершён." : "Недоступно. Конфликт: активно");
      return;
    }
    if (normalized === "not_found") {
      toast(isBoomerUiMode() ? "Повторный спор для этого конфликта недоступен." : "Недоступно.");
    }
  }

  function requestRematchWithFeedback(battleId) {
    if (!battleId) return;
    try {
      if (Game.Conflict && typeof Game.Conflict.requestRematch === "function") {
        const res = Game.Conflict.requestRematch(battleId);
        if (res && res.ok === false) {
          rematchErrorToast(res.reason);
        }
      }
    } catch (_) {}
  }

  function triggerRematchFlow(battleId) {
    requestRematchWithFeedback(battleId);
    requestAll();
  }

  function emitBattleCardRenderLog(battleId, isOutgoing, payload = {}) {
    if (!battleId) return;
    try {
      const tag = isOutgoing ? "UI_BATTLE_CARD_OUTGOING_RENDER_V1" : "UI_BATTLE_CARD_INCOMING_RENDER_V1";
      const logPayload = Object.assign({}, payload, { battleId: String(battleId) });
      console.info(tag, logPayload);
    } catch (_) {}
  }

  // Keep 3-choice sets stable across UI re-renders.
  UI._battleChoiceCache = UI._battleChoiceCache || { attack: Object.create(null), defense: Object.create(null), status: Object.create(null) };
  UI._lastBattleCardBranchLog = UI._lastBattleCardBranchLog || null;
  UI._battleCardCache = UI._battleCardCache || Object.create(null);
  UI._lastBattleCardRenderFinalLog = UI._lastBattleCardRenderFinalLog || Object.create(null);
  UI._lastBattleCardCacheLog = UI._lastBattleCardCacheLog || Object.create(null);
  function _resetChoiceCacheIfNeeded(b) {
    if (!b) return;
    const id = b.id != null ? String(b.id) : null;
    if (b.resolved === true) {
      delete b._attackChoices;
      delete b._defenseChoices;
      delete b._choicesForStatus;
      if (id) {
        delete UI._battleChoiceCache.attack[id];
        delete UI._battleChoiceCache.defense[id];
        delete UI._battleChoiceCache.status[id];
      }
      return;
    }
    if (id) {
      const lastStatus = UI._battleChoiceCache.status[id];
      if (lastStatus && lastStatus !== b.status) {
        delete UI._battleChoiceCache.attack[id];
        delete UI._battleChoiceCache.defense[id];
      }
      UI._battleChoiceCache.status[id] = b.status;
    }
    if (b._choicesForStatus !== b.status) {
      delete b._attackChoices;
      delete b._defenseChoices;
      b._choicesForStatus = b.status;
    }
  }

  function _getOrBuildChoices(b, key, buildFn) {
    try {
      _resetChoiceCacheIfNeeded(b);
      const cacheKey = (key === "_attackChoices") ? "attack" : "defense";
      if (b && Array.isArray(b[key]) && b[key].length === 3) return b[key];
      if (b && b.id != null) {
        const id = String(b.id);
        const cached = UI._battleChoiceCache[cacheKey] && UI._battleChoiceCache[cacheKey][id];
        if (Array.isArray(cached) && cached.length === 3) {
          b[key] = cached;
          return cached;
        }
      }
      const built = (buildFn && typeof buildFn === "function") ? (buildFn() || []) : [];
      if (b) b[key] = built;
      if (b && b.id != null) {
        const id = String(b.id);
        if (UI._battleChoiceCache[cacheKey]) UI._battleChoiceCache[cacheKey][id] = built;
      }
      return built;
    } catch (_) {
      return [];
    }
  }

  function setInlineNote(battleId, text) {
    try {
      const b = S.battles.find(x => x && x.id === battleId);
      if (!b) return;
      b.inlineNote = text || "";
      requestAll();
    } catch (_) {}
  }

  function tryEscapeBattle(battleId, mode, anchorBtn, costOverride) {
    try {
      const Core = (Game && (Game._ConflictCore || Game.ConflictCore)) ? (Game._ConflictCore || Game.ConflictCore) : null;
      const useCore = !!(Core && typeof Core.escape === "function");
      const useApi = !!(Game.Conflict && typeof Game.Conflict.escape === "function");
      if (!useCore && !useApi) return;

      const opts = (typeof mode === "string" || mode == null)
        ? { mode: String(mode || "smyt") }
        : mode;
      if (typeof costOverride === "number") opts.cost = costOverride | 0;

      const res = useCore ? Core.escape(battleId, opts) : Game.Conflict.escape(battleId, opts);
      // If player has no points, show a nearby toast immediately (UI-level guidance),
      // but still call core so rep_escape_click is applied and core can return its result.
      try {
        const mePts = (Game && Game.__S && Game.__S.me && Number.isFinite(Game.__S.me.points)) ? (Game.__S.me.points | 0) : 0;
        if ((mePts | 0) <= 0 && opts && String(opts.mode || "").toLowerCase() !== "off") {
          const msg = systemSay("errors", "insufficientPoints");
          if (anchorBtn) {
            showBtnToastRight(anchorBtn, msg);
          } else if (UI && typeof UI.showStatToast === "function") {
            UI.showStatToast("points", msg);
          } else {
            setInlineNote(battleId, msg);
          }
        }
      } catch (_) {}

      if (res && res.ok === false) {
        const cost = (typeof res.cost === "number") ? res.cost : null;
        if (
          res.reason === "no_points" ||
          res.reason === "insufficient" ||
          res.reason === "min_reserve" ||
          res.error === "not_enough_points"
        ) {
         const msg = systemSay("errors", "insufficientPoints");
         if (anchorBtn) {
           showBtnToastRight(anchorBtn, msg);
         } else if (UI && typeof UI.showStatToast === "function") {
           UI.showStatToast("points", msg);
         } else {
           setInlineNote(battleId, msg);
         }
       } else {
         setInlineNote(battleId, "Этот мув не зашёл.");
       }
      }
      requestAll();
    } catch (_) {
      // silent
    }
  }

  UI.pinBattleToTop = (battleId) => {
    const b = S.battles.find(x => x && x.id === battleId);
    if (!b) return;

    // Mark as pinned and bump to "most recent pin" so it floats to the top.
    b.pinned = true;
    b.pinnedAt = Date.now();

    requestAll();
  };

 function activeBattles() {
   return S.battles.filter(b => b && (b.resolved !== true || isDrawBattle(b)));
 }

 function resolvedBattles() {
   return S.battles.filter(b => b && b.resolved === true && !isDrawBattle(b));
 }

  function removeResolvedBattles() {
    // clear any tickers that might be attached
   try {
     S.battles.forEach(b => {
       if (b && b.id && b.resolved === true && !isDrawBattle(b)) {
         UI._clearDrawTicker(b.id);
         UI._clearEscapeTicker(b.id);
       }
     });
   } catch (_) {}
   S.battles = S.battles.filter(b => !(b && b.resolved === true && !isDrawBattle(b)));
    requestAll();
  }

 // Escape all only affects ACTIVE battles
 function escapeAllActive(mode) {
   const act = activeBattles();
   if (act.length === 0) return;

   const canFreeOff = (S && S.me && Number.isFinite(S.me.influence) ? S.me.influence : (S && S.me ? (S.me.influence || 0) : 0)) >= 5;

   // "Отвали" (free dismiss) - only if unlocked.
   // Mafioso cannot be dismissed with "off" - only escape is allowed.
   if (mode === "off") {
     if (!canFreeOff) return;

     let hadMafia = false;

     // Close ONLY active battles, keep resolved ones.
     act.forEach(b => {
       try {
         const opp = S.players[b.opponentId];
         const isMafia = !!(opp && opp.role === "mafia");
         if (isMafia) {
           hadMafia = true;
           // Show note inside that mafia battle card
           if (b && b.id) setInlineNote(b.id, "С мафиози так нельзя. Только свалить.");
           return;
         }
         if (Game.Conflict && typeof Game.Conflict.escape === "function") {
           Game.Conflict.escape(b.id, "off");
         }
       } catch (_) {}
     });

     // If there were mafia battles, keep UI stable and do not claim global success.
     return;
   }

    // "Свалить от всех": cost is sum of per-battle costs (variable by opponent)
    let need = act.length;
    try {
      if (Game.Conflict && typeof Game.Conflict.escapeAllCost === "function") {
        need = Game.Conflict.escapeAllCost();
      }
    } catch (_) {}

    if ((S.me.points || 0) < need) {
      const msg = systemSay("errors", "insufficientPoints");
      if (UI && typeof UI.showStatToast === "function") {
        UI.showStatToast("points", msg);
      } else if (act[0] && act[0].id) {
        setInlineNote(act[0].id, msg);
      }
      return;
    }

    // Close ONLY active battles. Conflict.escape handles point transfer per battle.
    act.forEach(b => {
      if (Game.Conflict && typeof Game.Conflict.escape === "function") {
        Game.Conflict.escape(b.id, "smyt");
      }
    });
  }

 function isDrawBattle(b) {
   if (!b) return false;
   const c = b.crowd;
   if (!c || c.decided) return false;
   // Accept either endAt or endsAt as evidence that vote is ongoing.
   const end = _normEnds(c);
   if (b.status === "draw") return true;
   if (b.draw === true) return true;
   return !!(end > 0);
 }

 function isEscapeVote(b) {
   if (!b || !b.escapeVote || b.escapeVote.decided) return false;
   _normEnds(b.escapeVote);
   return true;
 }

  function sortedBattles() {
    const active = activeBattles();
    const resolved = resolvedBattles();

    // pinned active battles first
    const activePinned = active.filter(b => b.pinned);
    const activeUnpinned = active.filter(b => !b.pinned);

    // Pinned battles: newest pin first, then keep original order as tie-breaker.
    activePinned.sort((a, b) => {
      const ap = (typeof a.pinnedAt === "number") ? a.pinnedAt : 0;
      const bp = (typeof b.pinnedAt === "number") ? b.pinnedAt : 0;
      if (bp !== ap) return bp - ap;
      return S.battles.indexOf(a) - S.battles.indexOf(b);
    });
    // Ensure activeUnpinned keeps S.battles order; do NOT sort by time or any other criteria!
    activeUnpinned.sort((a, b) => S.battles.indexOf(a) - S.battles.indexOf(b));
    resolved.sort((a, b) => S.battles.indexOf(a) - S.battles.indexOf(b));

    return activePinned.concat(activeUnpinned).concat(resolved);
  }


  // Ordinary play uses the existing inline chat host as the single battle UI.
  function getInlineChatHostForBattle(battleId) {
    const id = String(battleId);
    if (typeof UI.getInlineNpcChatDuelHost !== "function") return null;
    const host = UI.getInlineNpcChatDuelHost(id);
    if (!host || !host.isConnected
      || String(host.dataset && host.dataset.inlineNpcDuel || "") !== id
      || host.id !== "chat-duel-" + id) return null;
    return host;
  }

  function getOrdinaryChatBattleTargets() {
    const battles = (Game && Game.__S && Array.isArray(Game.__S.battles))
      ? Game.__S.battles
      : (S && Array.isArray(S.battles) ? S.battles : []);
    const currentPlayerId = String((S && S.me && S.me.id) || "me");
    const participantKeys = [
      "attackerId", "aId", "playerAId", "p1Id", "p1", "fromId", "from",
      "defenderId", "dId", "playerBId", "p2Id", "p2", "toId", "to"
    ];

    return battles.filter((battle) => {
      if (!battle || battle.id == null) return false;
      const id = String(battle.id);
      const isOwnBattle = (typeof battle.fromThem === "boolean" && !!battle.opponentId)
        || participantKeys.some((key) => battle[key] != null && String(battle[key]) === currentPlayerId);
      if (!isOwnBattle) return false;
      if (battle.resolved === true
        || battle.finished === true
        || battle.status === "finished"
        || battle.status === "resolved"
        || battle.result != null
        || battle.outcome != null
        || battle.endedBy != null
        || battle.winnerId != null
        || battle.winner != null
        || battle.resultIfAny != null) return false;
      const isLive = battle.status === "pickAttack"
        || battle.status === "pickDefense"
        || (battle.status === "waiting" && battle.opponentThinking === true);
      return isLive && !!getInlineChatHostForBattle(id);
    });
  }

  function focusOrdinaryChatBattle(battleId) {
    const id = String(battleId);
    if (!getOrdinaryChatBattleTargets().some((battle) => String(battle.id) === id)) return;
    if (UI && typeof UI.isMobilePanelMode === "function" && UI.isMobilePanelMode()) {
      const app = document.getElementById("app");
      const chatToggle = document.getElementById("chatFocusToggle");
      if (app && chatToggle && !app.hasAttribute("data-chat-focus")) chatToggle.click();
    }
    window.requestAnimationFrame(() => {
      if (!getOrdinaryChatBattleTargets().some((battle) => String(battle.id) === id)) return;
      const host = getInlineChatHostForBattle(id);
      if (!host) return;
      try { host.scrollIntoView({block:"center", behavior:"smooth"}); } catch (_) {}
    });
  }

UI.renderBattles = () => {
  if (UI.isLocalDuelPointerHeld?.()) return;
  UI._lastBattleCardBranchLog = null;
  const body = $("battlesBody");
  traceStage715RayhanDom("render-start", body, null, {
    stateBattles: S && Array.isArray(S.battles) ? S.battles.length : 0,
    canonicalBattles: Game && Game.__S && Array.isArray(Game.__S.battles) ? Game.__S.battles.length : 0
  });
  let countEl = $("battleCount");
  const countWrapper = $("battleCountWrapper");
  if (countWrapper && !countEl) {
    // Restore missing counter span if wrapper was overwritten.
    countWrapper.textContent = "(";
    countEl = document.createElement("span");
    countEl.id = "battleCount";
    countEl.textContent = "0";
    countWrapper.appendChild(countEl);
    countWrapper.appendChild(document.createTextNode(")"));
  }
  if (!body || !countEl) {
    traceStage715RayhanDom("render-missing-dom", body, null, {
      countExists: !!countEl
    });
    return;
  }
  const battlesBlock = $("battlesBlock") || document.getElementById("battlesBlock");
  const stage715Demo = Game && Game.Stage715Demo;
  const stage715DemoActive = !!(stage715Demo
    && typeof stage715Demo.isActive === "function"
    && stage715Demo.isActive({ state: S, UI }));
  const hasScriptedBattle = Array.isArray(S.battles) && S.battles.some((battle) =>
    isStage715DemoBattle(battle)
    || isStage715OlegEscapeBattle(battle)
    || isStage715RayhanScriptedBattle(battle)
    || isStage715NastyaScriptedBattle(battle)
    || isStage715OlegScriptedBattle(battle));
  const preserveScriptedBattleUi = stage715DemoActive || hasScriptedBattle;
  const hideStage715BattleBlock = shouldHideStage715BattleBlock();
  if (battlesBlock && battlesBlock.classList) {
    battlesBlock.classList.toggle("hidden", hideStage715BattleBlock);
  }
  if (hideStage715BattleBlock) {
    countEl.textContent = "0";
    body.classList.add("hidden");
    traceStage715RayhanDom("render-hidden", body, null);
    return;
  }
  body.classList.remove("hidden");
  bindBattleArgClicks();
  if (typeof UI.prepareInlineNpcChatDuelHosts === "function") UI.prepareInlineNpcChatDuelHosts();
  const appendBattleCard = (card) => {
    const id = card.getAttribute("data-battle-id");
    const host = typeof UI.getInlineNpcChatDuelHost === "function" && UI.getInlineNpcChatDuelHost(id);
    if (host && host.isConnected) {
      bindBattleArgClicks(host);
      host.appendChild(card);
    } else if (preserveScriptedBattleUi) {
      body.appendChild(card);
    }
  };

   const header = $("battlesHeader");
   let headerBtns = null;
   if (header) {
     header.__toggleBound = true;
     header.onpointerdown = null;
     header.onclick = (ev) => {
       if (UI && typeof UI.isMobilePanelMode === "function" && UI.isMobilePanelMode()) return;
       const t = ev && ev.target;
       if (t && (t.tagName === "BUTTON" || (t.closest && t.closest("button")))) return;
       try {
         if (header && header.classList) header.classList.remove("panelHeader--hot");
         if (UI && typeof UI.resetCollapsedCounter === "function") UI.resetCollapsedCounter("battles");
       } catch (_) {}
     };
   }
    if (header) {
      let right = header.querySelector(".righty");
     if (!right) {
       right = document.createElement("div");
       right.className = "righty";
       header.appendChild(right);
     }
     if (!right.__controlsBuilt) {
       right.__controlsBuilt = true;
       right.textContent = "";
     }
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

     const setSizeHeader = (next) => {
       try {
         if (UI && typeof UI.setPanelSize === "function") UI.setPanelSize("battles", next);
         else { S.flags = S.flags || {}; S.flags.battlesSize = next; }
       } catch (_) {}
       requestAll();
     };

     const btnMax = ensureBtn("battlesBtnMax", "□", "Развернуть", (ev) => { stop(ev); setSizeHeader("max"); });
     const btnMed = ensureBtn("battlesBtnMed", "⧉", "Стандартный размер", (ev) => { stop(ev); setSizeHeader("medium"); });
    headerBtns = { btnMed, btnMax };
    try {
      const collapsedCount = (UI && typeof UI.getCollapsedCounter === "function") ? UI.getCollapsedCounter("battles") : 0;
      const battlesCount = Array.isArray(S.battles) ? S.battles.filter(b => b && !UI.hasInlineNpcChatDuel?.(b.id)).length : 0;
      const displayCount = Math.max(collapsedCount, battlesCount);
      const battleTitle = header.querySelector(".battleTitleText");
      if (battleTitle) battleTitle.textContent = stage715BattleBlockName();
      const showZeroCount = UI && typeof UI.isMobilePanelMode === "function" && UI.isMobilePanelMode();
      if (countWrapper) countWrapper.style.display = (displayCount || showZeroCount) ? "" : "none";
      countEl.textContent = String(displayCount);
      if (header) {
        if (displayCount > 0) header.classList.add("panelHeader--hot");
        UI.pulsePanelHeader && UI.pulsePanelHeader("battles", header, displayCount, 0);
      }
    } catch (_) {}
  }

   // Ensure default size on start
   S.flags = S.flags || {};
   if (!S.flags.battlesSize) S.flags.battlesSize = "medium";

   const keepMobileDefaultCollapsed = UI && typeof UI.isMobilePanelMode === "function" && UI.isMobilePanelMode();
   const stage715Progressive = Game && Game.Stage715Demo
     && typeof Game.Stage715Demo.isActive === "function"
     && Game.Stage715Demo.isActive({ state: S, UI });
   if (!keepMobileDefaultCollapsed && !stage715Progressive && !UI._battlesInitExpanded) {
     UI._battlesInitExpanded = true;
     try {
       if (typeof UI.ensurePanelExpanded === "function") UI.ensurePanelExpanded("battles");
       else {
         S.flags = S.flags || {};
         if (S.flags.battlesSize === "collapsed") S.flags.battlesSize = "medium";
       }
     } catch (_) {}
   }

   // Panel size state (Step 10): source of truth is StateAPI via UI helpers if present
   const size = (UI && typeof UI.getPanelSize === "function")
     ? UI.getPanelSize("battles")
     : ((S.flags && S.flags.battlesSize) || "medium");
  if (headerBtns) {
    headerBtns.btnMed.classList.toggle("is-active", size === "medium");
    headerBtns.btnMax.classList.toggle("is-active", size === "max");
  }

    // Local invite UI state (kept stable across renders)
    UI._battleInvite = UI._battleInvite || { open:false, q:"", sel:0, lastPicked:null };

  const battlesCount = Array.isArray(S.battles) ? S.battles.length : 0;
  countEl.textContent = String(battlesCount);

   // We'll render invite controls even when there are no battles.
   // The empty-state hint will be shown AFTER invite UI.

    // Apply size classes to the battles container (Step 10)
    try {
      const parent = body.closest(".panel") || body.closest(".block") || null;
      if (parent && UI && typeof UI.applyPanelSizeClasses === "function") {
        UI.applyPanelSizeClasses(parent, "battles");
      }
    } catch (_) {}

    const _focusIdBefore = UI._battleFocus && UI._battleFocus.id ? UI._battleFocus.id : null;
    // Preserve visible anchor to avoid shifting cards when new ones are prepended.
    // If the user is viewing a specific card (focused) or any visible card, keep it fixed.
    let _anchor = null;
    try {
      const container = body;
      const rect = container.getBoundingClientRect();
      // Prefer focused card if exists
      const focusId = UI._battleFocus && UI._battleFocus.id ? String(UI._battleFocus.id) : null;
      let anchorEl = null;
      if (focusId) {
        try {
          anchorEl = container.querySelector(`[data-battle-id="${(window.CSS && typeof CSS.escape === 'function') ? CSS.escape(focusId) : focusId}"]`);
        } catch (_) { anchorEl = null; }
      }
      // Fallback: first visible child
      if (!anchorEl) {
        for (const ch of Array.from(container.children)) {
          try {
            const cr = ch.getBoundingClientRect();
            if (cr.bottom > rect.top + 2) { anchorEl = ch; break; }
          } catch(_) {}
        }
      }
      if (anchorEl) {
        const id = anchorEl.getAttribute && anchorEl.getAttribute("data-battle-id");
        if (id) _anchor = { id: String(id), offset: (anchorEl.offsetTop - container.scrollTop) };
      }
    } catch (_) { _anchor = null; }

    body.innerHTML = "";
    traceStage715RayhanDom("after-clear", body, null);
    // Schedule a deferred restore so the anchor's visual position stays stable
    // after the synchronous DOM build completes.
    try {
      const _savedAnchor = _anchor;
      setTimeout(() => {
        try {
          if (!_savedAnchor || !_savedAnchor.id) return;
          const container = body;
          const aid = (window.CSS && typeof CSS.escape === "function") ? CSS.escape(_savedAnchor.id) : _savedAnchor.id;
          const newEl = container.querySelector(`[data-battle-id="${aid}"]`);
          if (newEl) {
            const newOffset = newEl.offsetTop;
            container.scrollTop = Math.max(0, newOffset - (_savedAnchor.offset || 0));
          }
        } catch (_) {}
      }, 0);
    } catch (_) {}

    // Invite to battle button → input with dropdown when clicked.
    // Stage715Demo exposes this control only after the scripted Oleg flow.
    {
      const stage715Demo = Game && Game.Stage715Demo;
      const stage715InviteAvailable = preserveScriptedBattleUi && (
        !stage715DemoActive
        || typeof stage715Demo.isChallengeButtonAvailable !== "function"
        || stage715Demo.isChallengeButtonAvailable({ state: S, UI })
      );
      if (preserveScriptedBattleUi && !stage715InviteAvailable) {
        if (!Array.isArray(S.battles) || S.battles.length === 0) {
          const hint = document.createElement("div");
          hint.className = "hint";
          hint.textContent = t("battles_empty");
          body.appendChild(hint);
          traceStage715RayhanDom("invite-guard-empty", body, null);
          try { if (UI && typeof UI.updateRightScroll === "function") UI.updateRightScroll(); } catch (_) {}
          return;
        }
        traceStage715RayhanDom("invite-guard-with-battles", body, null, {
          inviteAvailable: false,
          battlesCount: S.battles.length
        });
      }
      if (stage715InviteAvailable) {
        const inviteRow = document.createElement("div");
        inviteRow.className = "actions";
        inviteRow.style.position = "relative";
        inviteRow.style.display = "flex";
        inviteRow.style.gap = "8px";
        inviteRow.style.alignItems = "center";

      if (!UI._battleInvite || !UI._battleInvite.open) {
        // Show button for opening the invite flow.
        const inviteBtn = document.createElement("button");
        inviteBtn.className = "btn";
        inviteBtn.textContent = stage715DemoActive ? "Вызвать" : `пошли в ${stage715BattleBlockName()}`;
        inviteBtn.onclick = (e) => {
          stop(e);
          UI._battleInvite = UI._battleInvite || {};
          UI._battleInvite.open = true;
          UI._battleInvite.sel = 0;
          UI._battleInvite.q = "";
          requestAll();
          setTimeout(() => {
            const el = document.getElementById("battleInviteInput");
            if (el) el.focus();
          }, 0);
        };
        inviteRow.appendChild(inviteBtn);
      } else {
        // Show input with clear × inside + battle action button + dropdown below
        const inputWrap = document.createElement("div");
        inputWrap.style.position = "relative";
        inputWrap.style.display = "flex";
        inputWrap.style.alignItems = "center";
        inputWrap.style.flex = "1";

        const input = document.createElement("input");
        input.type = "text";
        input.id = "battleInviteInput";
        input.className = "input";
        input.placeholder = "Ник. Как в чате.";
        input.value = String(UI._battleInvite.q || "");
        input.autocomplete = "off";
        // This input already has a dedicated clear button inside inputWrap.
        // Prevent global auto-clear wrapper from double-wrapping it.
        try { input.dataset.noAutoClear = "1"; } catch (_) {}
        try { input.__clearBtnAdded = true; } catch (_) {}
        input.style.paddingRight = "28px"; // Space for clear × button

        const clearBtn = document.createElement("button");
        clearBtn.textContent = "×";
        clearBtn.className = "btn small";
        clearBtn.style.position = "absolute";
        clearBtn.style.right = "4px";
        clearBtn.style.top = "50%";
        clearBtn.style.transform = "translateY(-50%)";
        clearBtn.style.padding = "0 6px";
        clearBtn.style.minWidth = "0";
        clearBtn.style.background = "transparent";
        clearBtn.style.border = "none";
        clearBtn.style.cursor = "pointer";
        clearBtn.style.fontSize = "18px";
        clearBtn.style.lineHeight = "1";
        clearBtn.style.display = (UI._battleInvite.q && UI._battleInvite.q.trim()) ? "" : "none";
        clearBtn.onclick = (e) => {
          stop(e);
          UI._battleInvite.q = "";
          input.value = "";
          clearBtn.style.display = "none";
          input.focus();
          requestAll();
        };

        inputWrap.appendChild(input);
        inputWrap.appendChild(clearBtn);
        inviteRow.appendChild(inputWrap);

        const battleBtn = document.createElement("button");
        battleBtn.className = "btn small";
        battleBtn.textContent = stage715DemoActive ? "Вызвать" : t("battle_action_attack");
        battleBtn.onclick = (e) => {
          stop(e);
          // Start battle from input value
          const nameRaw = String(input.value || "").trim();
          if (!nameRaw) {
            const msg = resolveProfileCopy("argument.select.player", isBoomerUiMode() ? "Выберите игрока." : "Выбери игрока.");
            if (UI && typeof UI.showActionToast === "function") UI.showActionToast(battleBtn, msg);
            else if (UI && typeof UI.showStatToast === "function") UI.showStatToast("points", msg);
            return;
          }

          const all = Object.values(S.players || {}).filter(isEligibleInviteTarget);
          const target = all.find(p => p && String(p.name || "").toLowerCase() === nameRaw.toLowerCase());
          if (!target) {
            UI.showStatToast("points", isBoomerUiMode() ? "Такой игрок не найден." : "Такого нет.");
            return;
          }

          const attempt = startInviteTarget(target);
          if (attempt.blocked) return;

          // Close input and return to button
          UI._battleInvite.open = false;
          UI._battleInvite.q = "";
          UI._battleInvite.sel = 0;
          requestAll();
        };
        inviteRow.appendChild(battleBtn);
      }

      body.appendChild(inviteRow);

      // Create dropdown AFTER inviteRow is added to DOM (so input has correct position)
      if (UI._battleInvite && UI._battleInvite.open) {
        const input = document.getElementById("battleInviteInput");
        if (!input) return;

        // Dropdown list below input
        const isTargetablePlayer = (p) => {
          if (!p) return false;
          if (p.isMe) return false;
          if (p.role === "cop") return false;
          if (p.npc && (p.role === "toxic" || p.role === "bandit") && Game.__A && typeof Game.__A.isNpcJailed === "function") {
            try { if (Game.__A.isNpcJailed(p.id)) return false; } catch (_) {}
          }
          // Filter out players with active battle cooldown (3 minutes)
          const cdMap = S.battleCooldowns || {};
          const last = cdMap[p.id] || 0;
          const cdMs = 3 * 60 * 1000;
          if (last && (Date.now() - last) < cdMs) return false;
          return true;
        };

        const all = Object.values(S.players || {}).filter(isTargetablePlayer);
        const q = String(UI._battleInvite.q || "").trim().toLowerCase();
        const list = q ? all.filter(p => p && String(p.name || "").toLowerCase().includes(q)) : all.slice(0, 10);

        // Remove old dropdown if exists
        const oldListWrap = document.getElementById("battleInviteDropdown");
        if (oldListWrap) oldListWrap.remove();

        const listWrap = document.createElement("div");
        listWrap.id = "battleInviteDropdown";
        listWrap.className = "mention-list";
        listWrap.style.position = "fixed"; // Fixed positioning to escape parent overflow
        listWrap.style.zIndex = "9999"; // High z-index to appear above all battle cards
        listWrap.style.maxHeight = "200px";
        listWrap.style.overflowY = "auto";

        // Position dropdown below input using getBoundingClientRect
        const positionDropdown = () => {
          const rect = input.getBoundingClientRect();
          listWrap.style.left = `${rect.left}px`;
          listWrap.style.top = `${rect.bottom + 4}px`;
          listWrap.style.width = `${Math.max(rect.width, 200)}px`;
        };

        list.forEach((p, idx) => {
          const it = document.createElement("div");
          it.className = "mention-item";
          if (idx === (UI._battleInvite.sel || 0)) it.classList.add("active");
          it.textContent = (UI.displayName ? UI.displayName(p) : String(p.name || ""));
          it.onclick = (e) => {
            stop(e);
            UI._battleInvite.q = String(p.name || "");
            UI._battleInvite.sel = idx;
            input.value = UI._battleInvite.q;
            // Update clear button visibility
            const clearBtn = input.nextElementSibling;
            if (clearBtn) clearBtn.style.display = UI._battleInvite.q ? "" : "none";
            // Close dropdown after selection
            UI._battleInvite.open = false;
            listWrap.remove();
          };
          listWrap.appendChild(it);
        });

        // Append to body to render outside inviteRow container
        document.body.appendChild(listWrap);

        // Position dropdown after adding to DOM (delayed to get correct coordinates)
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            positionDropdown();
          });
        });

        // Input event handlers
        input.oninput = () => {
          UI._battleInvite.q = String(input.value || "");
          UI._battleInvite.sel = 0;
          const clearBtn = input.nextElementSibling;
          if (clearBtn) clearBtn.style.display = UI._battleInvite.q.trim() ? "" : "none";
          requestAll();
        };

        input.onkeydown = (e) => {
          const k = e.key;
          if (k === "Escape") {
            stop(e);
            UI._battleInvite.open = false;
            requestAll();
            return;
          }
          if (k === "ArrowDown") {
            stop(e);
            UI._battleInvite.sel = Math.min((UI._battleInvite.sel || 0) + 1, list.length - 1);
            requestAll();
            return;
          }
          if (k === "ArrowUp") {
            stop(e);
            UI._battleInvite.sel = Math.max(0, (UI._battleInvite.sel || 0) - 1);
            requestAll();
            return;
          }
          if (k === "Enter") {
            stop(e);
            // Snap to selection if no exact match
            if (!UI._battleInvite.q.trim() && list[UI._battleInvite.sel || 0]) {
              UI._battleInvite.q = list[UI._battleInvite.sel || 0].name;
              input.value = UI._battleInvite.q;
            }
            // Trigger the battle submit button click
            battleBtn.click();
            return;
          }
        };

        // Reposition dropdown on focus (in case of scroll/resize)
        input.onfocus = () => {
          setTimeout(() => positionDropdown(), 0);
        };

        // Click in input to show dropdown if closed
        input.onclick = (e) => {
          stop(e);
          const dropdown = document.getElementById("battleInviteDropdown");
          if (!UI._battleInvite.open) {
            UI._battleInvite.open = true;
            requestAll();
          } else if (dropdown && dropdown.style.display === "none") {
            // Dropdown exists but hidden, just show and reposition
            dropdown.style.display = "";
            requestAnimationFrame(() => positionDropdown());
          }
        };

        // Click outside to hide dropdown (delayed to avoid immediate trigger)
        // Prevent leaking multiple document listeners across re-renders.
        try {
          if (UI._battleInvite && UI._battleInvite._clickOutsideHandler) {
            document.removeEventListener("click", UI._battleInvite._clickOutsideHandler, true);
          }
          if (UI._battleInvite && UI._battleInvite._clickOutsideTimer) {
            clearTimeout(UI._battleInvite._clickOutsideTimer);
            UI._battleInvite._clickOutsideTimer = null;
          }
        } catch (_) {}

        const handleClickOutside = (e) => {
          // If state/input/dropdown is gone, clean up this listener.
          if (!UI._battleInvite || !UI._battleInvite.open) {
            try { document.removeEventListener("click", handleClickOutside, true); } catch (_) {}
            try { if (UI._battleInvite) UI._battleInvite._clickOutsideHandler = null; } catch (_) {}
            return;
          }
          const dropdown = document.getElementById("battleInviteDropdown");
          if (!dropdown || !input || input.isConnected !== true) {
            UI._battleInvite.open = false;
            try { if (dropdown && dropdown.parentNode) dropdown.remove(); } catch (_) {}
            try { document.removeEventListener("click", handleClickOutside, true); } catch (_) {}
            try { UI._battleInvite._clickOutsideHandler = null; } catch (_) {}
            return;
          }
          // Check if click is outside both input and dropdown
          if (!input.contains(e.target) && !dropdown.contains(e.target)) {
            UI._battleInvite.open = false;
            if (dropdown.parentNode) dropdown.remove();
            document.removeEventListener("click", handleClickOutside, true);
            try { UI._battleInvite._clickOutsideHandler = null; } catch (_) {}
          }
        };

        // Delay listener to avoid triggering on the same click that opened dropdown
        try { UI._battleInvite._clickOutsideHandler = handleClickOutside; } catch (_) {}
        try {
          UI._battleInvite._clickOutsideTimer = setTimeout(() => {
            document.addEventListener("click", handleClickOutside, true);
          }, 200);
        } catch (_) {}
      }
      }
      // header toggle is bound near header creation (always on)
    }


   if (!preserveScriptedBattleUi) {
     const targets = getOrdinaryChatBattleTargets();
     countEl.textContent = String(targets.length);
     if (countWrapper) {
       const mobile = UI && typeof UI.isMobilePanelMode === "function" && UI.isMobilePanelMode();
       countWrapper.style.display = (targets.length || mobile) ? "" : "none";
     }
     if (targets.length === 0) {
       const hint = document.createElement("div");
       hint.className = "hint";
       hint.textContent = t("battles_empty");
       body.appendChild(hint);
     } else {
       const list = document.createElement("div");
       list.className = "battleChatLinks";
       const heading = document.createElement("div");
       heading.className = "hint";
       heading.textContent = "Текущие споры находятся в чате";
       list.appendChild(heading);
       targets.forEach((battle) => {
         const opponent = S.players && S.players[battle.opponentId];
         const opponentName = opponent
           ? (UI.displayName ? UI.displayName(opponent) : opponent.name)
           : "Собеседник";
         const link = document.createElement("button");
         link.type = "button";
         link.className = "btn small";
         link.style.display = "block";
         link.style.marginBlock = "8px";
         link.textContent = "Перейти к спору с " + String(opponentName || "Собеседником");
         link.onclick = (event) => {
           stop(event);
           focusOrdinaryChatBattle(battle.id);
         };
         list.appendChild(link);
       });
       body.appendChild(list);
     }
     try { if (UI && typeof UI.updateRightScroll === "function") UI.updateRightScroll(); } catch (_) {}
   }

   // Empty state (after invite controls)
   if (!Array.isArray(S.battles) || S.battles.length === 0) {
     if (!preserveScriptedBattleUi) return;
     const hint = document.createElement("div");
     hint.className = "hint";
     hint.textContent = t("battles_empty");
     body.appendChild(hint);
     try { if (UI && typeof UI.updateRightScroll === "function") UI.updateRightScroll(); } catch (_) {}
     return;
   }

   // Cards
    sortedBattles().forEach(b => {
      try {
        if (Game && Game.__S && Array.isArray(Game.__S.battles)) {
          const fresh = Game.__S.battles.find(x => x && x.id === b.id);
          if (fresh) b = fresh;
        }
      } catch (_) {}
       // The escape lesson replaces the original Oleg card visually.
       // Preserve the original battle in canonical state and history.
       if (isStage715OlegScriptedBattle(b) && !isStage715OlegEscapeBattle(b)
         && [S, Game && Game.__S].some((store) => store && Array.isArray(store.battles)
           && store.battles.some((candidate) => candidate && isStage715OlegEscapeBattle(candidate)))) return;

      const opp = S.players[b.opponentId];
      const oppName = opp ? (UI.displayName ? UI.displayName(opp) : opp.name) : "Кто-то";

      const card = document.createElement("div");
      card.className = "battleCard";
      card.setAttribute("data-battle-id", String(b.id));
      const battleId = b.id != null ? String(b.id) : null;

      if (b.localDraftMode === "two-role-v1" && typeof UI.renderLocalDraftDuel === "function") {
        const rendered = UI.renderLocalDraftDuel(card, b, oppName);
        if (rendered) { appendBattleCard(card); return; }
      }

      // Click card background to pin (chips/buttons stopPropagation)
      card.onclick = (e) => {
        stop(e);
        if (UI._battleClickLock) return;
        UI._battleClickLock = true;
        setTimeout(() => { UI._battleClickLock = false; }, 0);

        _captureBattleFocus(b.id, card);
        UI.pinBattleToTop(b.id);
      };

      const top = document.createElement("div");
      top.className = "battleTop";
      top.innerHTML = `
        <div class="kpill"><strong>${escapeHtml(oppName)}</strong>${UI.isDevBalanceEnabled && UI.isDevBalanceEnabled() ? ` <span class="badge">[${escapeHtml(String(oppInfluence(opp)))}]</span>` : ""}</div>
      `;
      card.appendChild(top);

      const line = document.createElement("div");
      line.className = "noteLine";

      const isEscape = isEscapeVote(b);
      const isDraw = isDrawBattle(b) || !!(b.meta && b.meta.stage715NastyaBattle === true
        && b.meta.stage715NastyaCrowdStarted === true && b.crowd && b.crowd.decided === true);
      const uiThinksResolved = isBattleResolved(b);
      const stage715NastyaIntermediate = !!(b.meta
        && b.meta.stage715NastyaResolvedAnswer === true
        && b.meta.stage715NastyaPayoff
        && b.meta.stage715NastyaPayoff.status === "intermediate");
      const uiThinksCrowd = !!(isEscape || isDraw);
      const directionInfo = getBattleDirectionInfo(b);
      const isOutgoingCard = directionInfo.isOutgoing;
      const argumentTexts = getBattleArgumentTexts(b);
      const playerLost = isBattleLossForMe(b);
      const logMeta = {
        hasOppArg: !!argumentTexts.opponent,
        hasMyCounter: !!argumentTexts.mine,
        hasResult: false,
        hasRematchBtn: false
      };
      const incomingRematchButtons = countIncomingRematchButtons(b);
      let finalLogMode = "unknown";
      let finalLogNodes = createBattleRenderNodeState();
      const nextMode = determineBattleCardMode(isEscape, isDraw, uiThinksResolved, isOutgoingCard);
      const cacheEntry = (battleId && UI._battleCardCache) ? UI._battleCardCache[battleId] : null;
      const cachedMode = cacheEntry ? cacheEntry.mode : null;
      const resolvedMode = nextMode === "outgoing_resolved" || nextMode === "incoming_resolved";
      const forcedMiss = resolvedMode && cachedMode === "active";
      const cacheHit = !!(cacheEntry && cachedMode === nextMode && !forcedMiss);
      const cachePayload = { battleId, cacheHit, cachedMode, nextMode };
      try { console.info("UI_BATTLE_CARD_CACHE_V1", cachePayload); } catch (_) {}
      try {
        if (battleId) UI._lastBattleCardCacheLog[battleId] = cachePayload;
      } catch (_) {}
      if (battleId && forcedMiss) {
        delete UI._battleCardCache[battleId];
      }
      logBattleUiDecisionDiagOnce(b, uiThinksResolved, uiThinksCrowd, "renderBattles");

      if (uiThinksResolved) {
        const branch = isEscape ? "escape_vote"
          : isDraw ? "draw"
          : nextMode;
      const payload = buildBattleCardBranchPayload(b, directionInfo, argumentTexts, branch, uiThinksResolved, playerLost);
        logBattleCardBranch(payload);
      }
      const stage715OlegPendingResult = isStage715OlegScriptedBattle(b)
        && b.meta.stage715OlegResultRevealed !== true
        && b.meta.stage715OlegNoPostLossActions === true;
      const shouldRenderResolvedCard = (uiThinksResolved || stage715NastyaIntermediate) && !isEscape && !isDraw;
      if (stage715NastyaIntermediate) line.textContent = "";

      if (!uiThinksResolved) {
       if (b.status === "pickDefense") line.textContent = resolveProfileCopy("argument.select.defense", isBoomerUiMode() ? "Выберите контраргумент." : "Выбери контраргумент.");
       else if (b.status === "pickAttack") line.textContent = resolveProfileCopy("argument.select", "Выбери аргумент.");
       else if (isEscapeVote(b)) {
         const mode = (b.escapeVote && b.escapeVote.mode) ? b.escapeVote.mode : "smyt";
         line.textContent = mode === "off"
           ? resolveProfileCopy("escape.confirm.off", isBoomerUiMode() ? "Отказаться?" : "Отвали?")
           : resolveProfileCopy("escape.confirm.smyt", isBoomerUiMode() ? "Выйти?" : "Свалить?");
       }
       else if (isDrawBattle(b)) line.textContent = t("battle_draw");
       else line.textContent = resolveProfileCopy("argument.select", "Выбери аргумент.");
      } else {
        line.textContent = stage715OlegPendingResult ? "" : ((b.meta && b.meta.stage715NastyaBattle === true
          && (b.meta.stage715NastyaCrowdStarted === true || b.result === "win" || b.outcome === "win"))
          ? "" : _normalizeResultText(b));
      }
      card.appendChild(line);

      const rayhanEventVotePending = isStage715RayhanEventOwnedBattle(b)
        && b.meta.stage715RayhanEventVotePending === true;
      if (rayhanEventVotePending) {
        line.textContent = "Толпа решает в Событиях.";
        renderResolvedBattleCardCore(card, b, {
          argumentTexts,
          argumentColors: getBattleArgumentColorKeys(b),
          labels: { opponent: "Аргумент Райхана", mine: "Твой контраргумент" },
          testIds: { opponent: "stage715-rayhan-event-attack", mine: "stage715-rayhan-event-counter" },
          mode: "incoming_resolved",
          suppressOutcome: true,
          showResolvedChoices: false,
        });
        emitBattleCardRenderLog(b.id, isOutgoingCard, logMeta);
        finalLogMode = "rayhan_event_vote";
        finalLogNodes = createBattleRenderNodeState();
        logBattleCardRenderFinal(b.id, finalLogMode, finalLogNodes);
        appendBattleCard(card);
        return;
      }

      if (b.meta && b.meta.stage715NastyaBattle === true
        && (b.meta.stage715NastyaRematchGate === true || b.meta.stage715NastyaSurrenderWaitingReply === true)
        && b.result !== "win" && b.outcome !== "win") {
        line.textContent = "Поражение";
        const nastyaPrompt = getBattleArgumentTexts(b).opponent
          || String(b.attack && (b.attack.displayText || b.attack.text) || "");
        const selectedAnswer = String(b.meta.stage715NastyaSelectedAnswer || b.meta.stage715SelectedDefenseText || "");
        renderResolvedBattleCardCore(card, b, {
          argumentTexts: { opponent: nastyaPrompt, mine: selectedAnswer },
          argumentColors: getBattleArgumentColorKeys(b),
          labels: { opponent: "Аргумент", mine: "Твой контраргумент" },
          testIds: { opponent: "stage715-nastya-loss-prompt", mine: "stage715-nastya-selected-answer" },
          mode: "incoming_resolved",
          suppressOutcome: true,
          showResolvedChoices: false,
        });
        if (b.meta.stage715NastyaRematchGate === true) {
          const actions = document.createElement("div");
          actions.className = "actions";
          const rematch = document.createElement("button");
          rematch.type = "button";
          rematch.className = "btn small";
          rematch.dataset.testid = "stage715-nastya-rematch";
          rematch.textContent = "Реванш!";
          rematch.onclick = (e) => {
            stop(e);
            const controller = Game && Game.Stage715Demo;
            if (controller && typeof controller.startNastyaRematch === "function") {
              controller.startNastyaRematch(b.id);
            }
          };
          actions.appendChild(rematch);
          card.appendChild(actions);
        }
        emitBattleCardRenderLog(b.id, isOutgoingCard, logMeta);
        finalLogMode = "stage715_nastya_rematch_gate";
        finalLogNodes = createBattleRenderNodeState();
        logBattleCardRenderFinal(b.id, finalLogMode, finalLogNodes);
        appendBattleCard(card);
        return;
      }

      // Stage 7.15 escape voting belongs to Events, not to the argument card.
      if (isEscapeVote(b) && isStage715OlegEscapeBattle(b)) {
        const player = (Game && Game.__S && Game.__S.me) || (S && S.me) || {};
        const nickname = String(player.name || "Игрок").trim() || "Игрок";
        line.textContent = `${nickname} пытается уйти от Олега! Толпа решает.`;
        if (UI._clearEscapeTicker) UI._clearEscapeTicker(b.id);
        appendBattleCard(card);
        return;
      }

      // Ordinary escape vote presentation stays unchanged.
      if (isEscapeVote(b)) {
          const v = b.escapeVote || {};
          const isOff = v.mode === "off";
          const isStage715Escape = isStage715OlegEscapeBattle(b);
          const voteLabelA = isOff ? "Отвали" : (isStage715Escape ? "Уйти" : "Свалить");
          const voteLabelB = isOff ? "Останься" : "Остаться";
          const escapeWrap = document.createElement("div");
          escapeWrap.className = "eventCard";

          const ttl = document.createElement("div");
          ttl.className = "battleTop";
          ttl.innerHTML = `<div class="kpill"><strong>${voteLabelA} — Толпа решает</strong></div>`;
          escapeWrap.appendChild(ttl);

          const info = document.createElement("div");
          info.className = "noteLine";
          info.id = `escapeInfo_${b.id}`;
          escapeWrap.appendChild(info);

          const diagLine = document.createElement("div");
          diagLine.className = "noteLine crowdDiag";
          diagLine.style.display = "none";
          diagLine.style.fontSize = "11px";
          diagLine.style.opacity = "0.7";
          escapeWrap.appendChild(diagLine);

          // NOTE: battles panel is fully re-rendered via `body.innerHTML = ""`.
          // Any previously captured DOM nodes become detached. We keep a mutable
          // reference and re-acquire the current row from DOM on each tick.
          let voteRowEl = document.createElement("div");
          voteRowEl.className = "eventVoteRow";
          escapeWrap.appendChild(voteRowEl);

          const mkVoteBtn = (label, votes) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "eventVoteBtn is-disabled";
            btn.disabled = true;
            btn.setAttribute("aria-disabled", "true");
            btn.textContent = `${label} - ${votes}`;
            return btn;
          };

          const update = (bb) => {
            // IMPORTANT: votes may be mutated on Game.__S battles (core/api),
            // while UI.S.battles can lag until a full render is triggered (e.g. chat).
            // During the ticker we read authoritative values from Game.__S by id.
            let freshBattle = null;
            try {
              if (Game && Game.__S && Array.isArray(Game.__S.battles)) {
                freshBattle = Game.__S.battles.find(x => x && x.id === bb.id) || null;
              }
            } catch (_) {}
            const freshVote = (freshBattle && freshBattle.escapeVote) ? freshBattle.escapeVote : null;

            const c = freshVote || bb.escapeVote || {};
            // Re-acquire current vote row if the panel was re-rendered.
            try {
              const bid0 = String(bb.id || "");
              const bidSel = (window && window.CSS && typeof window.CSS.escape === "function")
                ? window.CSS.escape(bid0)
                : bid0;
              if (!voteRowEl || voteRowEl.isConnected !== true) {
                const bodyEl = $("battlesBody") || document.getElementById("battlesBody") || null;
                const cardEl = bodyEl
                  ? bodyEl.querySelector(`[data-battle-id="${bidSel}"]`)
                  : document.querySelector(`[data-battle-id="${bidSel}"]`);
                const row = cardEl ? cardEl.querySelector(".eventVoteRow") : null;
                if (row) voteRowEl = row;
              }
            } catch (_) {}

            const infoEl = document.getElementById(`escapeInfo_${bb.id}`);
            if (infoEl) {
              const cap = Number.isFinite(c.cap) ? (c.cap | 0) : 0;
              const raw = getRawCountsFromVoters(c);
              infoEl.textContent = cap > 0 ? `Толпа решает: ${raw.total}/${cap}` : `Толпа решает: ${raw.total}`;
              updateCrowdEligibleLine(diagLine, c);
            }

            try {
              if (timerLine) {
                const timerState = getUiCrowdTimerState(c);
                const showTimer = timerState.countdownActive && Number.isFinite(timerState.countdownStartMs);
                timerLine.style.display = "block";
                timerLine.textContent = showTimer ? `Таймер: ${timerState.seconds}с` : "Толпа решает";
              }
            } catch (_) {}

            try {
            // Best-effort: keep local battle in sync so other UI code reads fresh numbers.
            try {
              bb.escapeVote = bb.escapeVote || {};
              bb.escapeVote.votesA = (c.votesA | 0);
              bb.escapeVote.votesB = (c.votesB | 0);
              bb.escapeVote.decided = !!c.decided;
            } catch (_) {}

            const raw = getRawCountsFromVoters(c);
            if (voteRowEl && voteRowEl.childElementCount === 0) {
                voteRowEl.appendChild(mkVoteBtn(voteLabelA, raw.a || 0));
                voteRowEl.appendChild(mkVoteBtn(voteLabelB, raw.b || 0));
              } else if (voteRowEl && voteRowEl.childElementCount === 2) {
                voteRowEl.children[0].textContent = `${voteLabelA} - ${raw.a || 0}`;
                voteRowEl.children[1].textContent = `${voteLabelB} - ${raw.b || 0}`;
              }
            } catch (_) {}

            // Optional debug (opt-in): window.__logBattleCounters = true
            try {
              if (window && window.__logBattleCounters) {
                const raw0 = getRawCountsFromVoters(c);
                const a0 = raw0.a | 0;
                const b0 = raw0.b | 0;
                if (bb._lastEscapeVotesA !== a0 || bb._lastEscapeVotesB !== b0) {
                  bb._lastEscapeVotesA = a0;
                  bb._lastEscapeVotesB = b0;
                  console.log("[escapeCounters]", bb.id, "votesA=", a0, "votesB=", b0);
                }
              }
            } catch (_) {}

            // Force a re-render when vote finishes, even if API suppresses renders (e.g. uiOnly).
            try {
              if (c.decided && !bb._uiEscapeFinalRenderQueued) {
                bb._uiEscapeFinalRenderQueued = true;
                requestAll();
              }
            } catch (_) {}
          };

          UI._ensureEscapeTicker(
            b.id,
            () => S.battles.find(x => x.id === b.id),
            (bb) => update(bb)
          );
          update(b);

          if (v.decided && !escapeWrap._resultShown) {
            const resLine = document.createElement("div");
            resLine.className = "noteLine";
            resLine.textContent = b.resultLine || "Всё, финал.";
            escapeWrap.appendChild(resLine);
            escapeWrap._resultShown = true;

            const closeRow = document.createElement("div");
            closeRow.className = "actions";

            const closeBtn = document.createElement("button");
            closeBtn.className = "btn small";
            closeBtn.textContent = "Закрыть";
            closeBtn.onclick = (e) => {
              stop(e);
              _captureBattleFocus(b.id, card);
              UI._clearEscapeTicker(b.id);
              S.battles = S.battles.filter(x => x.id !== b.id);
              requestAll();
            };
            closeRow.appendChild(closeBtn);
            escapeWrap.appendChild(closeRow);
          }

          card.appendChild(escapeWrap);
          emitBattleCardRenderLog(b.id, isOutgoingCard, logMeta);
          finalLogMode = "escape_vote";
          finalLogNodes = createBattleRenderNodeState();
          logBattleCardRenderFinal(b.id, finalLogMode, finalLogNodes);
          appendBattleCard(card);
          return;
        }

      // DRAW (crowd vote) - render even if resolved is true
      if (isDraw) {
          const isMyDraw = (b.fromThem === true || b.fromThem === false);
          const crowd = b.crowd || {};
          if (!b.crowd) b.crowd = { votesA: 0, votesB: 0, decided: false };
          b.crowd.uiOnly = true;

          if (!isStage715RayhanEventOwnedBattle(b)
            && !b._crowdLoopStarted && !b.crowd.decided
            && Game.Conflict && typeof Game.Conflict.startCrowdVote === "function") {
            b._crowdLoopStarted = true;
            try { Game.Conflict.startCrowdVote(b.id); } catch (_) {}
          }

          // While draw vote is running, still show the resolved pair: attack (revealed color) then defense.
          // Incoming attacks may keep true color in attack._color until resolution, so reveal from _color as needed.
          const drawRevealColor = b.revealColor || (b.attack && (b.attack.color || b.attack._color)) || (b.defense && b.defense.color) || null;
          if (b.attack && !b.attack.color && drawRevealColor) b.attack.color = drawRevealColor;

          const showArgs = !!(b.attack || b.defense);
          if (showArgs) {
            if (b.attack) {
              const aRow = document.createElement("div");
             aRow.className = "choiceRow";
             const a = document.createElement("div");
             a.className = clsForColor(b.attack.color);
             a.textContent = argCanonUiText(b.attack, "Q");
             if (!b.attack.color) {
               a.className = clsForColor(null, true);
               a.style.color = "rgba(255,255,255,.92)";
             } else if (b.attack.color === "k") {
               a.style.color = "#ddd";
             } else {
               a.style.color = "black";
             }
             aRow.appendChild(a);
             card.appendChild(aRow);
           }

           if (b.defense) {
             const dRow = document.createElement("div");
             dRow.className = "choiceRow";
             const d = document.createElement("div");
             d.className = clsForColor(b.defense.color);
             d.textContent = argCanonUiText(b.defense, "A");
             if (!b.defense.color) {
               d.className = clsForColor(null, true);
               d.style.color = "rgba(255,255,255,.92)";
             } else if (b.defense.color === "k") {
               d.style.color = "#ddd";
             } else {
               d.style.color = "black";
             }
             dRow.appendChild(d);
             card.appendChild(dRow);
           }
          }

           const drawWrap = document.createElement("div");
           drawWrap.className = "eventCard";

          const ttl = document.createElement("div");
          ttl.className = "battleTop";
          ttl.innerHTML = `<div class="kpill"><strong>Толпа решает</strong></div>`;
          drawWrap.appendChild(ttl);

          const info = document.createElement("div");
          info.className = "noteLine";
          info.id = `drawInfo_${b.id}`;
          drawWrap.appendChild(info);

          const diagLine = document.createElement("div");
          diagLine.className = "noteLine crowdDiag";
          diagLine.style.display = "none";
          diagLine.style.fontSize = "11px";
          diagLine.style.opacity = "0.7";
          drawWrap.appendChild(diagLine);


          if (!isMyDraw) {
            const statusHint = document.createElement("div");
            statusHint.className = "pill";
            statusHint.textContent = "Смотри исход.";
            drawWrap.appendChild(statusHint);
          }

          const timerLine = document.createElement("div");
          timerLine.className = "noteLine crowdTimer";
          timerLine.textContent = "Толпа решает";
          drawWrap.appendChild(timerLine);

          // NOTE: battles panel is fully re-rendered via `body.innerHTML = ""`.
          // Any previously captured DOM nodes become detached. We keep a mutable
          // reference and re-acquire the current row from DOM on each tick.
          let voteRowEl = document.createElement("div");
          voteRowEl.className = "eventVoteRow";
          drawWrap.appendChild(voteRowEl);

          const me = S.me || {};
          const attackerId = b.fromThem ? b.opponentId : "me";
          const defenderId = b.fromThem ? "me" : b.opponentId;

           const nameWithInf = (id) => {
             if (!id || id === "me") {
               const n = (UI.displayName ? UI.displayName(me) : me.name) || "Ты";
               const inf = Number.isFinite(me.influence) ? me.influence : 0;
               return UI.isDevBalanceEnabled && UI.isDevBalanceEnabled() ? `${n} [${inf}]` : n;
             }
             const p = S.players ? S.players[id] : null;
             const n = (p && (UI.displayName ? UI.displayName(p) : p.name)) ? (UI.displayName ? UI.displayName(p) : p.name) : "Игрок";
             const inf = (p && Number.isFinite(p.influence)) ? p.influence : 0;
               return UI.isDevBalanceEnabled && UI.isDevBalanceEnabled() ? `${n} [${inf}]` : n;
           };

          const mkVoteBtn = (label, votes) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "eventVoteBtn is-disabled";
            btn.disabled = true;
            btn.setAttribute("aria-disabled", "true");
            btn.textContent = `${label} - ${votes}`;
            return btn;
          };

          const update = (bb) => {
            // IMPORTANT: votes may be mutated on Game.__S battles (core/api),
            // while UI.S.battles can lag until a full render is triggered (e.g. chat).
            // During the ticker we read authoritative values from Game.__S by id.
            let freshBattle = null;
            try {
              if (Game && Game.__S && Array.isArray(Game.__S.battles)) {
                freshBattle = Game.__S.battles.find(x => x && x.id === bb.id) || null;
              }
            } catch (_) {}
            const freshCrowd = (freshBattle && freshBattle.crowd) ? freshBattle.crowd : null;

            const c = freshCrowd || bb.crowd || {};
            // Re-acquire current vote row if the panel was re-rendered.
            try {
              const bid0 = String(bb.id || "");
              const bidSel = (window && window.CSS && typeof window.CSS.escape === "function")
                ? window.CSS.escape(bid0)
                : bid0;
              if (!voteRowEl || voteRowEl.isConnected !== true) {
                const bodyEl = $("battlesBody") || document.getElementById("battlesBody") || null;
                const cardEl = bodyEl
                  ? bodyEl.querySelector(`[data-battle-id="${bidSel}"]`)
                  : document.querySelector(`[data-battle-id="${bidSel}"]`);
                const row = cardEl ? cardEl.querySelector(".eventVoteRow") : null;
                if (row) voteRowEl = row;
              }
            } catch (_) {}

            const infoEl = document.getElementById(`drawInfo_${bb.id}`);
            if (infoEl) {
              const cap = Number.isFinite(c.cap) ? (c.cap | 0) : 0;
              const raw = getRawCountsFromVoters(c);
              infoEl.textContent = cap > 0 ? `Толпа решает: ${raw.total}/${cap}` : `Толпа решает: ${raw.total}`;
              updateCrowdEligibleLine(diagLine, c);
            }

            try {
              const vRow = voteRowEl;
              // Best-effort: keep local battle in sync so other UI code reads fresh numbers.
              try {
                bb.crowd = bb.crowd || {};
                bb.crowd.votesA = (c.votesA | 0);
                bb.crowd.votesB = (c.votesB | 0);
                bb.crowd.decided = !!c.decided;
              } catch (_) {}

              if (vRow && vRow.childElementCount === 0) {
                const aLabel = nameWithInf(attackerId);
                const bLabel = nameWithInf(defenderId);
                const raw = getRawCountsFromVoters(c);
                vRow.appendChild(mkVoteBtn(aLabel, raw.a || 0));
                vRow.appendChild(mkVoteBtn(bLabel, raw.b || 0));
              } else if (vRow && vRow.childElementCount === 2) {
                const raw = getRawCountsFromVoters(c);
                vRow.children[0].textContent = `${nameWithInf(attackerId)} - ${raw.a || 0}`;
                vRow.children[1].textContent = `${nameWithInf(defenderId)} - ${raw.b || 0}`;
              }
            } catch (_) {}

            // Optional debug (opt-in): window.__logBattleCounters = true
            try {
              if (window && window.__logBattleCounters) {
                const raw0 = getRawCountsFromVoters(c);
                const a0 = raw0.a | 0;
                const b0 = raw0.b | 0;
                if (bb._lastCrowdVotesA !== a0 || bb._lastCrowdVotesB !== b0) {
                  bb._lastCrowdVotesA = a0;
                  bb._lastCrowdVotesB = b0;
                  console.log("[drawCounters]", bb.id, "votesA=", a0, "votesB=", b0);
                }
              }
            } catch (_) {}

            // Schedule a coalesced render when decided
            try {
              if (c.decided && !bb._uiDrawFinalRenderQueued) {
                bb._uiDrawFinalRenderQueued = true;
                UI._scheduleDrawRequestAll();
              }
            } catch (_) {}
          };

          UI._ensureDrawTicker(
            b.id,
            () => S.battles.find(x => x.id === b.id),
            (bb) => update(bb)
          );
          update(b);

          if (b.meta && b.meta.stage715NastyaBattle === true && b.crowd.decided === true) {
            const finalLine = document.createElement("div");
            finalLine.className = "noteLine";
            finalLine.textContent = b.result === "win" ? "Победа!" : "";
            if (finalLine.textContent) drawWrap.appendChild(finalLine);
            const closeRow = document.createElement("div");
            closeRow.className = "actions";
            const closeBtn = document.createElement("button");
            closeBtn.className = "btn small";
            closeBtn.type = "button";
            closeBtn.textContent = "Закрыть";
            closeBtn.onclick = (e) => {
              stop(e);
              _captureBattleFocus(b.id, card);
              UI._clearDrawTicker(b.id);
              const stage715 = Game && Game.Stage715Demo;
              if (b.meta && b.meta.stage715NastyaBattle === true
                && stage715 && typeof stage715.removeResolvedNastyaBattle === "function") {
                stage715.removeResolvedNastyaBattle(b.id);
              }
              S.battles = S.battles.filter((item) => item.id !== b.id);
              requestAll();
            };
            closeRow.appendChild(closeBtn);
            drawWrap.appendChild(closeRow);
            card.appendChild(drawWrap);
            emitBattleCardRenderLog(b.id, isOutgoingCard, logMeta);
            finalLogMode = "stage715_nastya_final";
            finalLogNodes = createBattleRenderNodeState();
            logBattleCardRenderFinal(b.id, finalLogMode, finalLogNodes);
            appendBattleCard(card);
            return;
          }

          if ((b.drawResolved === true || b.crowd.decided) && !drawWrap._resultShown) {
            const resLine = document.createElement("div");
            resLine.className = "noteLine";
            resLine.textContent = b.drawResultLine || b.resultLine || "Всё, финал.";
            drawWrap.appendChild(resLine);
            drawWrap._resultShown = true;

            const closeRow = document.createElement("div");
            closeRow.className = "actions";

            const closeBtn = document.createElement("button");
            closeBtn.className = "btn small";
            closeBtn.textContent = "Закрыть";
            closeBtn.onclick = (e) => {
              stop(e);
              _captureBattleFocus(b.id, card);
              UI._clearDrawTicker(b.id);
              // Draws should NOT auto-disappear; close removes the battle card only when user clicks.
              S.battles = S.battles.filter(x => x.id !== b.id);
              requestAll();
            };
            closeRow.appendChild(closeBtn);
            drawWrap.appendChild(closeRow);
          }

          card.appendChild(drawWrap);
          logMeta.hasResult = true;
          emitBattleCardRenderLog(b.id, isOutgoingCard, logMeta);
          finalLogMode = "draw_vote";
          finalLogNodes = createBattleRenderNodeState();
          logBattleCardRenderFinal(b.id, finalLogMode, finalLogNodes);
          appendBattleCard(card);
          return;
        }

      const stage715RayhanDemo = isStage715RayhanScriptedBattle(b);
      const stage715OlegEscape = isStage715OlegEscapeBattle(b);
      const stage715NastyaDemo = !stage715OlegEscape && (isStage715NastyaScriptedBattle(b)
        || String(b.attack && (b.attack.text || b.attack.displayText) || "") === "Ты на проблемы нарываешься?"
        || String(b.opponentId || "") === "npc_stage7_mika"
        || (Array.isArray(b._defenseChoices)
          && b._defenseChoices.some((choice) => choice && choice.stage715DisplayText === "Кажется, нет…")));
      const stage715OlegDemo = isStage715OlegScriptedBattle(b);

      // UNRESOLVED
      if (!shouldRenderResolvedCard) {
        finalLogMode = nextMode;
        finalLogNodes = createBattleRenderNodeState();
        const D0 = Game.Data || {};
        const boostCost = Number.isFinite(D0.COST_BATTLE_BOOST) ? (D0.COST_BATTLE_BOOST | 0) : 2;
        const rerollCost = Number.isFinite(D0.COST_REROLL_ARGUMENTS) ? (D0.COST_REROLL_ARGUMENTS | 0) : 3;
        const hintCost = Number.isFinite(D0.COST_HINT_WEAKNESS) ? (D0.COST_HINT_WEAKNESS | 0) : 2;
        const canFreeOff = (S && S.me && Number.isFinite(S.me.influence) ? S.me.influence : (S && S.me ? (S.me.influence || 0) : 0)) >= 5;
        const stage7DenyEvidencePayoff = b && b.meta && b.meta.stage7DenyEvidencePayoff
          ? b.meta.stage7DenyEvidencePayoff
          : null;
        const stage7AccuseKenPayoff = b && b.meta && b.meta.stage7AccuseKenPayoff
          ? b.meta.stage7AccuseKenPayoff
          : null;
        const stage7PayPayoff = b && b.meta && b.meta.stage7PayPayoff
          ? b.meta.stage7PayPayoff
          : null;
        const stage715NastyaPayoff = b && b.meta && b.meta.stage715NastyaPayoff
          ? b.meta.stage715NastyaPayoff
          : null;
        const tactRow = document.createElement("div");
        tactRow.className = "actions";

      // Removed 3 "Недоступно." buttons (boost/reroll/hint) - they are not displayed anymore

        if (tactRow.childElementCount > 0) card.appendChild(tactRow);

        // Show incoming hidden attack (no color yet) for pickDefense
        if (b.status === "pickDefense" && b.attack) {
          const incoming = document.createElement("div");
          incoming.className = "choiceRow";

          const chip = document.createElement("div");
          const evidenceRevealed = !!(stage7DenyEvidencePayoff
            && stage7DenyEvidencePayoff.status === "revealed"
            && b.attack.color);
          const witnessRevealed = !!(stage7AccuseKenPayoff
            && stage7AccuseKenPayoff.mode === "witness"
            && stage7AccuseKenPayoff.status === "revealed"
            && b.attack.color);
          const nastyaRevealed = !!(stage715NastyaPayoff
            && stage715NastyaPayoff.status === "revealed"
            && b.attack.color);
          const stage715RayhanRevealed = !!(stage715RayhanDemo
            && b.meta
            && b.meta.stage715RayhanArgumentRevealed === true);
          const stage715OlegRevealed = !!(stage715OlegDemo && b.meta.stage715OlegResultRevealed === true);
          const stage7ColorRevealed = evidenceRevealed || witnessRevealed || nastyaRevealed || stage715RayhanRevealed || stage715OlegRevealed;
          chip.className = clsForColor(stage7ColorRevealed ? b.attack.color : null, !stage7ColorRevealed);
          chip.textContent = `Аргумент: ${String(argCanonUiText(b.attack, "Q") || "")}`;
          if (!stage7ColorRevealed) chip.style.color = "rgba(255,255,255,.92)";
          else if (b.attack.color === "k") chip.style.color = "#ddd";
          else chip.style.color = "black";
          chip.dataset.stage7DenyEvidenceRevealed = String(evidenceRevealed);
          chip.dataset.stage7AccuseWitnessRevealed = String(witnessRevealed);
          chip.dataset.stage715NastyaRevealed = String(nastyaRevealed);
          // show toast above incoming (grey) attack when clicked
          chip.onclick = (e) => {
            stop(e);
          const typeRaw = (b.attack && (b.attack.type || b.attack.group || b.attack.kind || b.attack.pool)) ? String(b.attack.type || b.attack.group || b.attack.kind || b.attack.pool).toLowerCase() : "";
          const norm = (typeRaw === "yesno") ? "yn" : typeRaw;
          const hints = {
            who: "Ответь кто.",
            where: "Ответь где.",
            about: "Ответь про кого.",
            yn: "Ответь да или нет."
          };
          const msg = hints[norm] || "Ответь ...";
          showChipToastAbove(chip, msg);
          };
          incoming.appendChild(chip);
          card.appendChild(incoming);
          if (evidenceRevealed) {
            const evidenceNote = document.createElement("div");
            evidenceNote.className = "noteLine";
            evidenceNote.dataset.testid = "stage7-deny-evidence-revealed";
            evidenceNote.textContent = stage7DenyEvidencePayoff.mode === "held"
              ? "Сохранённое доказательство раскрыло цвет аргумента."
              : "Публичное доказательство раскрыло цвет аргумента.";
            card.appendChild(evidenceNote);
          }
          if (witnessRevealed) {
            const witnessNote = document.createElement("div");
            witnessNote.className = "noteLine";
            witnessNote.dataset.testid = "stage7-accuse-witness-revealed";
            witnessNote.textContent = "Свидетель Насти раскрыл цвет аргумента.";
            card.appendChild(witnessNote);
          }
          if (nastyaRevealed) {
            const nastyaNote = document.createElement("div");
            nastyaNote.className = "noteLine";
            nastyaNote.dataset.testid = "stage715-nastya-tone-revealed";
            nastyaNote.textContent = "Оранжевый аргумент Насти сильнее жёлтых ответов игрока.";
            card.appendChild(nastyaNote);
          }
        }

       // Attack choices (ALWAYS 3) - built once per battle/status, then reused
        if (b.status === "pickAttack") {
          const row = document.createElement("div");
          row.className = "choiceRow";

          const pickAttackFn = (Game.Conflict && typeof Game.Conflict.pickAttack === "function")
            ? Game.Conflict.pickAttack
            : (Game.Conflict && typeof Game.Conflict.chooseAttack === "function")
              ? Game.Conflict.chooseAttack
              : (Game.Conflict && typeof Game.Conflict.selectAttack === "function")
                ? Game.Conflict.selectAttack
                : null;

          const buildAttackChoices = () => {
            const listRaw = (Game.Conflict && Game.Conflict.myAttackOptions)
              ? Game.Conflict.myAttackOptions(b)
              : [];

            const seenA = new Set();
            const listUniq = [];
            (listRaw || []).forEach(x => {
              if (!x || !x.id) return;
              if (seenA.has(x.id)) return;
              seenA.add(x.id);
              listUniq.push(x);
            });

            const pool = listUniq.slice();
            shuffleInPlace(pool);

            const list = [];
            const usedTypes = new Set();
            const usedTexts = new Set();
            const usedIds = new Set();

            const normType = (it) => {
              const raw = (it && (it.group || it.type || it.qtype || it.kind)) ? String(it.group || it.type || it.qtype || it.kind) : "";
              const s = raw.trim().toLowerCase();
              if (!s) return "";
              if (s === "yesno" || s === "yes-no" || s === "yes_no" || s === "да/нет" || s === "да-нет") return "yn";
              return s;
            };

            for (const it of pool) {
              if (!it || list.length >= 3) break;
              const id = it.id;
              if (!id || usedIds.has(id)) continue;
              const t0 = normType(it);
              if (!t0) continue;
              if (usedTypes.has(t0)) continue;
              const txt = String(it.text || "");
              if (txt && usedTexts.has(txt)) continue;
              list.push(it);
              usedIds.add(id);
              usedTypes.add(t0);
              if (txt) usedTexts.add(txt);
            }

            if (list.length < 3) {
              for (const it of pool) {
                if (!it || list.length >= 3) break;
                const id = it.id;
                if (!id || usedIds.has(id)) continue;
                const txt = String(it.text || "");
                if (txt && usedTexts.has(txt)) continue;
                list.push(it);
                usedIds.add(id);
                const t0 = normType(it);
                if (t0) usedTypes.add(t0);
                if (txt) usedTexts.add(txt);
              }
            }

            shuffleInPlace(list);

            while (list.length < 3) {
              list.push({ id: `__pad_attack_${list.length}`, text: "...", _pad: true });
            }
            return list;
          };

          const list = _getOrBuildChoices(b, "_attackChoices", buildAttackChoices);

          (list || []).forEach(p => {
            const chip = document.createElement("div");
            // Outgoing attack choices should be color-visible.
            chip.className = clsForColor(p && p.color ? p.color : null, false);
            chip.textContent = argCanonUiText(p, "Q");

            // UI type hints (Canon hover)
            try {
              if (p && !p._pad && Game.Data && typeof Game.Data.t === "function") {
                const typeRaw = (p.group || p.type || p.pool || "").toString().toLowerCase();
                const type = (typeRaw === "yesno") ? "yn" : typeRaw;
                if (type === "who") chip.title = Game.Data.t("hint_type_who");
                else if (type === "where") chip.title = Game.Data.t("hint_type_where");
                else if (type === "about") chip.title = Game.Data.t("hint_type_about");
                else if (type === "yn") chip.title = Game.Data.t("hint_type_yn");
              }
            } catch (_) {}

            // Text color rules: black on colored chips, light on black chips, light on unknown.
            if (p && p.color === "k") chip.style.color = "#ddd";
            else if (p && p.color) chip.style.color = "black";
            else chip.style.color = "rgba(255,255,255,.92)";

          if (p && p._pad) {
            chip.style.opacity = "0.55";
            chip.style.cursor = "default";
            chip.onclick = (e) => {
              stop(e);
              const typeRaw = (p.group || p.type || p.pool || "").toString().toLowerCase();
              const norm = (typeRaw === "yesno") ? "yn" : typeRaw;
              const hints = {
                who: "Ответь кто.",
                where: "Ответь где.",
                about: "Ответь про кого.",
                yn: "Ответь да или нет."
              };
              const msg = hints[norm] || "Ответь ...";
              showChipToastAbove(chip, msg);
            };
              row.appendChild(chip);
              return;
            }

            if (pickAttackFn) {
              chip.onclick = (e) => {
                stop(e);
                _captureBattleFocus(b.id, card);
                const result = pickAttackFn.call(Game.Conflict, b.id, p.id);
                trackBattleChoice("pickAttack", chip.dataset.argId, chip.dataset.battleId, result);
                // Clear cached choices after pick to keep result stable
                try { delete b._attackChoices; } catch (_) {}
                try {
                  if (UI._battleChoiceCache && UI._battleChoiceCache.attack) {
                    delete UI._battleChoiceCache.attack[String(b.id)];
                  }
                } catch (_) {}
              };
            }
           if (p && p.id != null) {
             chip.dataset.action = "pickAttack";
             chip.dataset.argId = String(p.id);
             chip.dataset.battleId = String(b.id);
           }

            row.appendChild(chip);
          });

          card.appendChild(row);

          // "Свалить за 1💰" button
          const leaveActions = document.createElement("div");
          leaveActions.className = "actions";

          const leaveBtn = document.createElement("button");
          leaveBtn.className = "btn small";
          leaveBtn.textContent = systemSay("notifications", "escapePaid");
          leaveBtn.title = "−1⭐, при успехе +1⭐";
          leaveBtn.onclick = (e) => {
            stop(e);
            _captureBattleFocus(b.id, card);
            // Leave battle: applies -1 ⭐ REP (core), then resolves via escape pipeline
            tryEscapeBattle(b.id, "smyt", leaveBtn, 1);
          };
          leaveActions.appendChild(leaveBtn);
          card.appendChild(leaveActions);
        }

        // Defense choices (LIMIT to 3) - built once per battle/status, then reused
        if (b.status === "pickDefense") {
          const row = document.createElement("div");
          row.className = "choiceRow";

          const attackArg = b.attack || null;
          const wantType = attackArg ? (attackArg.qtype || attackArg.type || attackArg.kind || null) : null;

          const buildDefenseChoices = () => {
            let choices = [];

            // Preferred API (new split conflict)
            if (Game.Conflict && typeof Game.Conflict.getDefenseChoicesForBattle === "function") {
              choices = Game.Conflict.getDefenseChoicesForBattle(b.id, 3) || [];
            }

            // Alternative split module namespace
            if ((!choices || choices.length === 0) && Game._ConflictArguments && typeof Game._ConflictArguments.myDefenseOptions === "function") {
              try {
                choices = Game._ConflictArguments.myDefenseOptions(b) || [];
              } catch (_) {
                choices = Game._ConflictArguments.myDefenseOptions() || [];
              }
            }

            // Fallback: use myDefenseOptions() and filter by incoming attack type
            if ((!choices || choices.length === 0) && Game.Conflict && typeof Game.Conflict.myDefenseOptions === "function") {
              let all = [];
              try {
                if (Game.Conflict.myDefenseOptions.length >= 1) all = Game.Conflict.myDefenseOptions(b) || [];
                else all = Game.Conflict.myDefenseOptions() || [];
              } catch (_) {
                all = Game.Conflict.myDefenseOptions() || [];
              }

              let filtered = all;
              if (wantType) {
                filtered = all.filter(x => (x.qtype || x.type || x.kind) === wantType);
              }

              choices = (filtered && filtered.length > 0) ? filtered : all;
            }

            // Dedup and pad to exactly 3
            const seen = new Set();
            const uniq = [];
            const pushUniq = (arr) => {
              (arr || []).forEach(x => {
                if (!x || !x.id) return;
                if (seen.has(x.id)) return;
                seen.add(x.id);
                uniq.push(x);
              });
            };

            pushUniq(choices);
            const rematchRefreshUsed = !!(stage7AccuseKenPayoff
              && stage7AccuseKenPayoff.mode === "public_rematch"
              && stage7AccuseKenPayoff.status === "used");

            if (uniq.length < 3) {
              let all = [];
              try {
                if (Game.Conflict && typeof Game.Conflict.myDefenseOptions === "function") {
                  if (Game.Conflict.myDefenseOptions.length >= 1) all = Game.Conflict.myDefenseOptions(b) || [];
                  else all = Game.Conflict.myDefenseOptions() || [];
                }
              } catch (_) {
                all = [];
              }

              if (wantType) {
                pushUniq(all.filter(x => (x.qtype || x.type || x.kind) === wantType));
              }
              pushUniq(all);
            }

            let finalChoices = [];
            if (rematchRefreshUsed) {
              const stage7 = Game && Game.Stage7FirstExperience;
              const restoredChoices = stage7
                && typeof stage7.chooseAccuseKenRematchDefenseChoices === "function"
                ? stage7.chooseAccuseKenRematchDefenseChoices(b.id)
                : null;
              if (Array.isArray(restoredChoices) && restoredChoices.length === 3) {
                finalChoices = restoredChoices;
              }
            }
            if (finalChoices.length !== 3) {
              finalChoices = uniq.slice(0, 3);
              shuffleInPlace(finalChoices);
            }

            while (finalChoices.length < 3) {
              finalChoices.push({ id: `__pad_${finalChoices.length}`, color: null, text: "...", _pad: true });
            }

            return finalChoices;
          };

          let choices = null;
          const stage7Controller = Game && Game.Stage7FirstExperience;
          const stage715DemoController = Game && Game.Stage715Demo;
          const restoredPayChoices = stage7Controller
            && typeof stage7Controller.choosePayDefenseChoices === "function"
            ? stage7Controller.choosePayDefenseChoices(b.id)
            : null;
          if (Array.isArray(restoredPayChoices) && restoredPayChoices.length === 3) {
            choices = restoredPayChoices;
            b._defenseChoices = restoredPayChoices;
            if (UI._battleChoiceCache && UI._battleChoiceCache.defense) {
              UI._battleChoiceCache.defense[String(b.id)] = restoredPayChoices;
            }
          } else if (stage715OlegEscape
            && stage715DemoController
            && typeof stage715DemoController.getOlegEscapeDefenseChoices === "function") {
            const scriptedChoices = stage715DemoController.getOlegEscapeDefenseChoices(b.id);
            choices = Array.isArray(scriptedChoices) ? scriptedChoices.slice(0, 3) : [];
            b._defenseChoices = choices;
            b._choicesForStatus = b.status;
          } else if (stage715RayhanDemo && Array.isArray(b._defenseChoices)) {
            choices = b._defenseChoices.slice(0, 3);
          } else {
            choices = _getOrBuildChoices(b, "_defenseChoices", buildDefenseChoices);
            const preparedPayChoices = stage7Controller
              && typeof stage7Controller.preparePayDefenseChoices === "function"
              ? stage7Controller.preparePayDefenseChoices(b.id, choices)
              : null;
            if (Array.isArray(preparedPayChoices) && preparedPayChoices.length === 3) {
              choices = preparedPayChoices;
              b._defenseChoices = preparedPayChoices;
              if (UI._battleChoiceCache && UI._battleChoiceCache.defense) {
                UI._battleChoiceCache.defense[String(b.id)] = preparedPayChoices;
              }
            }
          }

          const pickDefenseFn = stage715RayhanDemo
            && stage715DemoController
            && typeof stage715DemoController.handleRayhanDefenseChoice === "function"
            ? stage715DemoController.handleRayhanDefenseChoice
            : stage715NastyaDemo
              && stage715DemoController
              && typeof stage715DemoController.handleNastyaDefenseChoice === "function"
              ? stage715DemoController.handleNastyaDefenseChoice
            : (stage715OlegDemo || stage715OlegEscape)
              && stage715DemoController
              && typeof stage715DemoController.handleOlegDefenseChoice === "function"
              ? stage715DemoController.handleOlegDefenseChoice
            : (Game.Conflict && typeof Game.Conflict.pickDefense === "function")
            ? Game.Conflict.pickDefense
            : (Game.Conflict && typeof Game.Conflict.chooseDefense === "function")
              ? Game.Conflict.chooseDefense
              : (Game.Conflict && typeof Game.Conflict.selectDefense === "function")
                ? Game.Conflict.selectDefense
                : null;

          (choices || []).forEach(p => {
            const chip = document.createElement("div");

            if (p && p._pad) {
              chip.className = clsForColor(null, true);
              chip.textContent = argCanonUiText(p, "A");
              chip.style.opacity = "0.55";
              chip.style.cursor = "default";
              chip.style.color = "rgba(255,255,255,.92)";
              chip.onclick = (e) => {
                stop(e);
                const typeRaw = (p.group || p.type || p.pool || "").toString().toLowerCase();
                const norm = (typeRaw === "yesno") ? "yn" : typeRaw;
                const hints = {
                  who: "Ответь кто.",
                  where: "Ответь где.",
                  about: "Ответь про кого.",
                  yn: "Ответь да или нет."
                };
                const msg = hints[norm] || "Ответь ...";
                showChipToastAbove(chip, msg);
              };
              row.appendChild(chip);
              return;
            }

            chip.className = clsForColor(stage715OlegDemo ? "y" : p.color);
            chip.textContent = argCanonUiText(p, "A");
            const livePayPayoff = b && b.meta && b.meta.stage7PayPayoff
              ? b.meta.stage7PayPayoff
              : null;
            const payMarked = !!(livePayPayoff
              && livePayPayoff.markedDefenseId
              && String(livePayPayoff.markedDefenseId) === String(p.id));
            if (payMarked) {
              const originalDefenseText = chip.textContent;
              chip.textContent = livePayPayoff.mode === "receipt"
                ? `✓ По расписке: ${originalDefenseText}`
                : `⚠ Давление Олега: ${originalDefenseText}`;
              chip.dataset.stage7PayMarked = "true";
              chip.dataset.testid = livePayPayoff.mode === "receipt"
                ? "stage7-pay-receipt-marked-defense"
                : "stage7-pay-pressure-marked-defense";
              chip.style.outline = "2px solid currentColor";
              chip.style.outlineOffset = "2px";
            }

            // Counter-arguments: hover hints disabled
            try { chip.removeAttribute("title"); } catch (_) {}

            if (pickDefenseFn) {
              chip.onclick = (e) => {
                stop(e);
                _captureBattleFocus(b.id, card);
                const scriptedNastyaController = Game && Game.Stage715Demo;
                if (String(card.textContent || "").includes("Ты на проблемы нарываешься?")
                  && scriptedNastyaController
                  && typeof scriptedNastyaController.handleNastyaDefenseChoice === "function") {
                  const scriptedResult = scriptedNastyaController.handleNastyaDefenseChoice(b.id, p.id);
                  trackBattleChoice("pickDefense", p.id, b.id, scriptedResult);
                  return;
                }
                if ((stage715OlegDemo || stage715OlegEscape)
                  && stage715DemoController
                  && typeof stage715DemoController.handleOlegDefenseChoice === "function") {
                  const scriptedResult = stage715DemoController.handleOlegDefenseChoice(b.id, p.id);
                  trackBattleChoice("pickDefense", p.id, b.id, scriptedResult);
                  return;
                }
                const result = pickDefenseFn.call(Game.Conflict, b.id, p.id);
                trackBattleChoice("pickDefense", chip.dataset.argId, chip.dataset.battleId, result);
                if (b.meta && b.meta.stage715DemoBattle === true && p.stage715DisplayText) {
                  b.defense = Object.assign({}, b.defense || {}, { stage715DisplayText: p.stage715DisplayText });
                  b.meta.stage715SelectedDefenseText = p.stage715DisplayText;
                }
                // Stage 7.15 owns scripted choices through its waiting-for-reply phase.
                if (!stage715RayhanDemo) {
                  try { delete b._defenseChoices; } catch (_) {}
                  try {
                    if (UI._battleChoiceCache && UI._battleChoiceCache.defense) {
                      delete UI._battleChoiceCache.defense[String(b.id)];
                    }
                  } catch (_) {}
                }
              };
            }
           if (p && p.id != null) {
             chip.dataset.action = "pickDefense";
             chip.dataset.argId = String(p.id);
             chip.dataset.battleId = String(b.id);
           }

            // Text color for defense chips:
            if (p.color === "k") {
              chip.style.color = "#ddd";
            } else {
              chip.style.color = "black";
            }

            row.appendChild(chip);
          });

          card.appendChild(row);
          const livePayNote = b && b.meta && b.meta.stage7PayPayoff
            ? b.meta.stage7PayPayoff
            : null;
          if (livePayNote && livePayNote.mode === "receipt" && livePayNote.status === "marked") {
            const note = document.createElement("div");
            note.className = "noteLine";
            note.dataset.testid = "stage7-pay-receipt-note";
            note.textContent = "Расписка подтверждает: отмеченный ответ подходит к типу аргумента.";
            card.appendChild(note);
          } else if (livePayNote && livePayNote.mode === "pressure" && livePayNote.status === "used") {
            const note = document.createElement("div");
            note.className = "noteLine";
            note.dataset.testid = "stage7-pay-pressure-note";
            note.textContent = "Ты разобрал давление Олега: отмеченный ответ не подходит к типу аргумента.";
            card.appendChild(note);
          }
        }

       // Per-battle actions (only while picking defense)
       if (b.status === "pickDefense") {
          const actions = document.createElement("div");
          actions.className = "actions";

          const livePayAction = b && b.meta && b.meta.stage7PayPayoff
            ? b.meta.stage7PayPayoff
            : stage7PayPayoff;
          if (!stage715OlegEscape && livePayAction
            && livePayAction.mode === "pressure"
            && livePayAction.status === "pending") {
            const pressureBtn = document.createElement("button");
            pressureBtn.className = "btn small";
            pressureBtn.type = "button";
            pressureBtn.dataset.testid = "stage7-pay-pressure-analyze";
            pressureBtn.textContent = "Разобрать давление";
            pressureBtn.onclick = (e) => {
              stop(e);
              _captureBattleFocus(b.id, card);
              const currentChoices = Array.isArray(b._defenseChoices)
                ? b._defenseChoices.filter((item) => item && !item._pad)
                : [];
              const stage7 = Game && Game.Stage7FirstExperience;
              const used = !!(stage7
                && typeof stage7.usePayPressureAnalysis === "function"
                && stage7.usePayPressureAnalysis(b.id, currentChoices));
              if (!used && UI && typeof UI.showActionToast === "function") {
                UI.showActionToast(pressureBtn, "Разбор давления уже недоступен.");
              }
              requestAll();
            };
            actions.appendChild(pressureBtn);
          }

          if (!stage715OlegEscape && stage7AccuseKenPayoff
            && stage7AccuseKenPayoff.mode === "public_rematch"
            && stage7AccuseKenPayoff.status === "pending") {
            const rematchRefreshBtn = document.createElement("button");
            rematchRefreshBtn.className = "btn small";
            rematchRefreshBtn.type = "button";
            rematchRefreshBtn.dataset.testid = "stage7-accuse-rematch-refresh";
            rematchRefreshBtn.textContent = "Сменить ответы";
            rematchRefreshBtn.onclick = (e) => {
              stop(e);
              _captureBattleFocus(b.id, card);
              const currentChoices = Array.isArray(b._defenseChoices)
                ? b._defenseChoices.filter((item) => item && !item._pad)
                : [];
              const freshCandidates = [];
              for (let attempt = 0; attempt < 4; attempt += 1) {
                let batch = [];
                try {
                  if (Game.Conflict && typeof Game.Conflict.myDefenseOptions === "function") {
                    batch = Game.Conflict.myDefenseOptions(b) || [];
                  } else if (Game._ConflictArguments && typeof Game._ConflictArguments.myDefenseOptions === "function") {
                    batch = Game._ConflictArguments.myDefenseOptions(b) || [];
                  }
                } catch (_) {
                  batch = [];
                }
                (batch || []).forEach((item) => {
                  if (item && !item._pad) freshCandidates.push(item);
                });
              }
              const stage7 = Game && Game.Stage7FirstExperience;
              const used = !!(stage7
                && typeof stage7.useAccuseKenRematchOptions === "function"
                && stage7.useAccuseKenRematchOptions(b.id, currentChoices, freshCandidates));
              if (used) {
                try { delete b._defenseChoices; } catch (_) {}
                try {
                  if (UI._battleChoiceCache && UI._battleChoiceCache.defense) {
                    delete UI._battleChoiceCache.defense[String(b.id)];
                  }
                } catch (_) {}
              } else if (UI && typeof UI.showActionToast === "function") {
                UI.showActionToast(rematchRefreshBtn, "Смена ответов уже недоступна.");
              }
              requestAll();
            };
            actions.appendChild(rematchRefreshBtn);
          }

          if (!stage715OlegEscape && stage7DenyEvidencePayoff
            && stage7DenyEvidencePayoff.mode === "held"
            && stage7DenyEvidencePayoff.status === "pending") {
            const evidenceBtn = document.createElement("button");
            evidenceBtn.className = "btn small";
            evidenceBtn.type = "button";
            evidenceBtn.dataset.testid = "stage7-deny-evidence-reveal";
            evidenceBtn.textContent = "Показать доказательство";
            evidenceBtn.onclick = (e) => {
              stop(e);
              _captureBattleFocus(b.id, card);
              const stage7 = Game && Game.Stage7FirstExperience;
              const used = !!(stage7
                && typeof stage7.revealHeldDenyEvidence === "function"
                && stage7.revealHeldDenyEvidence(b.id));
              if (!used && UI && typeof UI.showActionToast === "function") {
                UI.showActionToast(evidenceBtn, "Доказательство уже недоступно.");
              }
              requestAll();
            };
            actions.appendChild(evidenceBtn);
          }

          const isMafiaBattle = !!(opp && opp.role === "mafia");
          const isStage715Escape = stage715OlegEscape;
          const isStage715Rayhan = isStage715RayhanScriptedBattle(b);

          if (!isStage715Rayhan && !stage715NastyaDemo && !stage715OlegDemo) {
          const sm = document.createElement("button");
          sm.className = "btn small";

          let oneCost = 1;
          try {
            if (Game.Conflict && typeof Game.Conflict.escapeCost === "function") {
              oneCost = Game.Conflict.escapeCost(b.id);
            } else if (Game.Data && typeof Game.Data.escapeCostByRole === "function") {
              const r = (opp && opp.role) ? String(opp.role).toLowerCase() : "";
              oneCost = Game.Data.escapeCostByRole(r, b);
            }
          } catch (_) {}

         sm.textContent = isStage715Escape ? "Уйти" : t("escape_button_label", { X: oneCost });
          sm.title = isStage715Escape ? "−1⭐, −1💰" : "−1⭐, при успехе +1⭐";
          sm.onclick = (e) => {
            stop(e);
            _captureBattleFocus(b.id, card);
            if (isStage715Escape) {
              const demo = Game && Game.Stage715Demo;
              const started = !!(demo
                && typeof demo.startOlegEscape === "function"
                && demo.startOlegEscape(b.id));
              if (!started && UI && typeof UI.showActionToast === "function") {
                UI.showActionToast(sm, "Попробуй ещё раз.");
              }
              return;
            }
            tryEscapeBattle(b.id, "smyt", sm);
          };
          actions.appendChild(sm);

          if (!isMafiaBattle && !isStage715Escape) {
            const off = document.createElement("button");
            off.className = "btn small";
            off.textContent = "Отвали";
            // NOTE: disabled buttons do not fire hover/click events in browsers.
            // We keep it interactive, but block action when locked and show an inline toast under the button.
            off.disabled = false;
            off.setAttribute("aria-disabled", String(!canFreeOff));
            off.classList.toggle("is-disabled", !canFreeOff);

            const offWrap = document.createElement("div");
            offWrap.style.display = "flex";
            offWrap.style.flexDirection = "column";
            offWrap.style.alignItems = "flex-start";
            offWrap.style.gap = "4px";

            const offToast = document.createElement("div");
            offToast.className = "noteLine";
            offToast.style.display = "none";

            const showOffToast = () => {
              try {
                const msg = t("battle_energy_locked_hint", { energy: 5 });
                try { showBtnToastRight(off, msg); } catch (_) {}
                // ensure inline offToast stays hidden to avoid duplicate messages
                try { offToast.style.display = "none"; } catch (_) {}
              } catch (_) {}
            };

            off.onmouseenter = () => { if (!canFreeOff) showOffToast(); };
            off.onclick = (e) => {
              stop(e);
              if (!canFreeOff) {
                showOffToast();
                return;
              }
              _captureBattleFocus(b.id, card);
              tryEscapeBattle(b.id, "off", off);
            };
            offWrap.appendChild(off);
            offWrap.appendChild(offToast);
            actions.appendChild(offWrap);
            
            // Removed "Недоступно." pill - now showing toast on button click instead
          }
          }

          card.appendChild(actions);
          if (stage7AccuseKenPayoff
            && stage7AccuseKenPayoff.mode === "public_rematch"
            && stage7AccuseKenPayoff.status === "used") {
            const rematchNote = document.createElement("div");
            rematchNote.className = "noteLine";
            rematchNote.dataset.testid = "stage7-accuse-rematch-used";
            rematchNote.textContent = "Ты уже один раз сменил варианты ответа перед публичным реваншем.";
            card.appendChild(rematchNote);
          }
        }

        if (b.inlineNote) {
          const note = document.createElement("div");
          note.className = "noteLine";
          note.textContent = b.inlineNote;
          card.appendChild(note);
        }
      } else {
        const finalMode = nextMode;
        const stage715OlegNoPostLossActions = (isStage715OlegScriptedBattle(b) || isStage715OlegEscapeBattle(b))
          && b.meta.stage715OlegNoPostLossActions === true;
        const canRematch = !stage715OlegNoPostLossActions
          && playerLost && (directionInfo.isOutgoing || incomingRematchButtons > 0);
        const helperCtx = {
          argumentTexts,
          labels: isOutgoingCard
            ? { opponent: "Аргумент оппонента", mine: "Мой контраргумент" }
            : (stage715RayhanDemo || (b.meta && b.meta.stage715DemoBattle === true)
              ? { opponent: "Аргумент", mine: "Твой контраргумент" }
              : { opponent: "Его аргумент", mine: "Мой контраргумент" }),
          testIds: isOutgoingCard
            ? { opponent: "outgoing-opp-arg", mine: "outgoing-my-counter" }
            : { opponent: "incoming-opp-arg", mine: "incoming-my-counter" },
          showResolvedChoices: !isOutgoingCard,
          argumentColors: stage715OlegPendingResult ? { opponent: null, mine: null } : null,
          canRematch,
          outcomeLabel: b.meta && b.meta.stage715NastyaBattle === true
            && (b.result === "win" || b.outcome === "win")
            ? "Победа!" : getBattleOutcomeLabel(b),
          rematchHandler: (battleId) => triggerRematchFlow(battleId),
          mode: stage715NastyaIntermediate || stage715OlegPendingResult ? "incoming_resolved" : nextMode,
          suppressOutcome: stage715NastyaIntermediate || stage715OlegPendingResult
        };
        if (stage715NastyaIntermediate) {
          helperCtx.labels = { opponent: "Аргумент", mine: "Твой контраргумент" };
          helperCtx.testIds = { opponent: "incoming-opp-arg", mine: "incoming-my-counter" };
        }
        const renderResult = renderResolvedBattleCardCore(card, b, helperCtx);
        logMeta.hasOppArg = renderResult.wroteOppArgNode;
        logMeta.hasMyCounter = renderResult.wroteMyCounterNode;
        logMeta.hasResult = renderResult.wroteResultNode;
        logMeta.hasRematchBtn = renderResult.wroteRematchNode;
        emitBattleCardRenderLog(b.id, isOutgoingCard, logMeta);

        if (stage715NastyaIntermediate) {
          finalLogMode = "incoming_resolved_intermediate";
          finalLogNodes = renderResult;
          logBattleCardRenderFinal(battleId, finalLogMode, finalLogNodes);
          if (battleId) {
            try { UI._battleCardCache[battleId] = { mode: "incoming_resolved", updatedAt: Date.now(), nodes: Object.assign({}, finalLogNodes) }; } catch (_) {}
          }
          appendBattleCard(card);
          return;
        }

        if (!stage715OlegNoPostLossActions) {
          const closeRow = document.createElement("div");
          closeRow.className = "actions";

          const closeBtn = document.createElement("button");
          closeBtn.className = "btn small";
          closeBtn.textContent = "Закрыть";
          closeBtn.onclick = (e) => {
            stop(e);
            _captureBattleFocus(b.id, card);
            UI._clearDrawTicker(b.id);
            const stage715 = Game && Game.Stage715Demo;
            if (b.meta && b.meta.stage715NastyaBattle === true
              && stage715 && typeof stage715.removeResolvedNastyaBattle === "function") {
              stage715.removeResolvedNastyaBattle(b.id);
            }
            S.battles = S.battles.filter(x => x.id !== b.id);
            requestAll();
          };
          closeRow.appendChild(closeBtn);

          card.appendChild(closeRow);
        }

        finalLogMode = finalMode;
        finalLogNodes = renderResult;
      }

      logBattleCardRenderFinal(battleId, finalLogMode, finalLogNodes);
      if (battleId) {
        try {
          UI._battleCardCache[battleId] = {
            mode: nextMode,
            updatedAt: Date.now(),
            nodes: finalLogNodes ? Object.assign({}, finalLogNodes) : createBattleRenderNodeState()
          };
        } catch (_) {}
      }
      appendBattleCard(card);
      traceStage715RayhanDom("card-appended", body, b, {
        createdCard: stage715RayhanDomElementInfo(card)
      });
    });

    // Move dropdown to end of body AFTER all battle cards to ensure it's on top
    if (UI._battleDropdownElement && UI._battleDropdownElement.parentNode === body) {
      body.appendChild(UI._battleDropdownElement);
      delete UI._battleDropdownElement;
    }

    // Keep the interacted battle card in view as it moves between active/resolved sections.
   if (_focusIdBefore) {
     requestAnimationFrame(() => {
       try { _applyBattleFocus(); } catch (_) {}
     });
   }
   try { if (UI && typeof UI.updateRightScroll === "function") UI.updateRightScroll(); } catch (_) {}
   traceStage715RayhanDom("render-complete", body, null);
 };

 // Update crowd vote counters for a specific battle (fixes DUM-030)
 UI.updateBattleCounters = (battleId) => {
   if (!battleId) return;
   
   // Sync crowd data from Game.__S.battles to local S.battles
   if (Game && Game.__S && Array.isArray(Game.__S.battles)) {
     const freshBattle = Game.__S.battles.find(x => x.id === battleId);
     const localBattle = S && Array.isArray(S.battles) ? S.battles.find(x => x.id === battleId) : null;
     if (freshBattle && localBattle && freshBattle.crowd) {
       localBattle.crowd = localBattle.crowd || {};
       localBattle.crowd.votesA = freshBattle.crowd.votesA | 0;
       localBattle.crowd.votesB = freshBattle.crowd.votesB | 0;
       localBattle.crowd.voters = freshBattle.crowd.voters || {};
       
       // Update DOM immediately
       try {
         const card = document.querySelector(`[data-battle-id="${battleId}"]`);
         if (card) {
           const voteRow = card.querySelector('.eventVoteRow');
           if (voteRow && voteRow.childElementCount === 2) {
             const c = localBattle.crowd;
             // Find attacker/defender names from battle
             const attackerId = localBattle.attackerId || localBattle.fromId;
             const defenderId = localBattle.defenderId || localBattle.toId;
             
             // Helper to get name with influence badge
             const nameWithInf = (playerId) => {
               if (!playerId) return "?";
               const p = S.players && S.players[playerId] ? S.players[playerId] : null;
               if (!p) return playerId;
               const name = p.name || playerId;
               const pts = Number.isFinite(p.points) ? (p.points | 0) : 0;
               const inf = Number.isFinite(p.influence) ? (p.influence | 0) : 0;
               return UI.isDevBalanceEnabled && UI.isDevBalanceEnabled() ? `${name} 💰${pts} [${inf}]` : `${name} 💰${pts}`;
             };
             
            const raw = getRawCountsFromVoters(c);
            voteRow.children[0].textContent = `${nameWithInf(attackerId)} - ${raw.a || 0}`;
            voteRow.children[1].textContent = `${nameWithInf(defenderId)} - ${raw.b || 0}`;
            
            console.log('[updateBattleCounters]', battleId, 'votesA:', raw.a, 'votesB:', raw.b);
           }
         }
       } catch (e) {
         console.warn('[updateBattleCounters] DOM update failed:', e);
       }
   }
  }
};

// Expose battle-card helper sources for smoke diagnostics only.
try {
  UI._renderResolvedBattleCardCore = renderResolvedBattleCardCore;
  UI._normalizeResultText = _normalizeResultText;
  UI._getBattleOutcomeLabel = getBattleOutcomeLabel;
} catch (_) {}
})();
