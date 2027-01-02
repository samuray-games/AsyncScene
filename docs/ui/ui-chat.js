//
//  ui-chat.js
//  AsyncScene
//
//  Created by Ray on 2025/12/17.
//

// ui-chat.js
window.Game = window.Game || {};

(() => {
  const Game = window.Game;
  if (!Game.UI) return;
  const UI = Game.UI;

  // IMPORTANT: do not capture UI.S at module-load time.
  // ui-chat.js can load before ui-core.js finishes initializing UI.S.
  const getS = () => (Game.__S || UI.S || (UI.S = {}));

  // Ensure chat container exists.
  const S = getS();
  S.chat = S.chat || [];

  const $ = UI.$;
  const escapeHtml = UI.escapeHtml;
  const nameHTMLWithPill = UI.nameHTMLWithPill;
  const devInfluenceEnabled = () => !UI.isDevBalanceEnabled || UI.isDevBalanceEnabled();

  const escapeRe = (s) => String(s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const isSystemMsg = (msg) => {
    try {
      return !!(msg && (msg.system || msg.isSystem));
    } catch (_) {
      return false;
    }
  };

  const getPlayerByNameSafe = (name) => {
    if (!name) return null;
    if (UI.getPlayerByName) return UI.getPlayerByName(name);
    const ps = (Game.__S && Game.__S.players) ? Object.values(Game.__S.players) : [];
    return ps.find(p => p && p.name === name) || null;
  };

  // Detect NPC messages (for styling rules)
  const isNpcSpeaker = (msg) => {
    try {
      if (!msg || isSystemMsg(msg)) return false;
      // Prefer speakerId lookup
      if (msg.speakerId && Game.__S && Game.__S.players && Game.__S.players[msg.speakerId]) {
        const p = Game.__S.players[msg.speakerId];
        if (p && p.npc) return true;
      }
      // Fallback by name vs NPC list
      if (msg.name && Game.NPC && typeof Game.NPC.getAll === "function") {
        const nn = String(msg.name);
        return Game.NPC.getAll().some(x => x && x.name === nn);
      }
      return false;
    } catch (_) {
      return false;
    }
  };

  const isCopSpeaker = (msg) => {
    try {
      if (!msg || isSystemMsg(msg)) return false;
      // Prefer speakerId lookup
      if (msg.speakerId && Game.__S && Game.__S.players && Game.__S.players[msg.speakerId]) {
        const p = Game.__S.players[msg.speakerId];
        return p && p.npc && (p.role === "cop" || p.role === "police");
      }
      // Fallback by name vs NPC list
      if (msg.name && Game.NPC && typeof Game.NPC.getAll === "function") {
        const nn = String(msg.name);
        return Game.NPC.getAll().some(x => x && x.name === nn && (x.role === "cop" || x.role === "police"));
      }
      return false;
    } catch (_) {
      return false;
    }
  };

  const isMafiaSpeaker = (msg) => {
    try {
      if (!msg || isSystemMsg(msg)) return false;
      // Prefer speakerId lookup
      if (msg.speakerId && Game.__S && Game.__S.players && Game.__S.players[msg.speakerId]) {
        const p = Game.__S.players[msg.speakerId];
        return p && p.npc && (p.role === "mafia" || p.role === "mafioso");
      }
      // Fallback by name vs NPC list
      if (msg.name && Game.NPC && typeof Game.NPC.getAll === "function") {
        const nn = String(msg.name);
        return Game.NPC.getAll().some(x => x && x.name === nn && (x.role === "mafia" || x.role === "mafioso"));
      }
      return false;
    } catch (_) {
      return false;
    }
  };

  // Normalize ONLY NPC chat text (system text must keep perfect punctuation)
  const normalizeNpcChatText = (s) => {
    const raw = (s == null) ? "" : String(s);
    let t = raw.trim();
    t = t.toLowerCase();
    t = t.replace(/[.!?]+/g, "");
    t = t.replace(/[,;:]+$/g, "");
    t = t.replace(/\s+/g, " ").trim();
    return t;
  };

  // Bubble click fallbacks
  if (!UI.openDMByName) {
    UI.openDMByName = (name) => {
      if (!name) return;

      // If UI.openDM exists, prefer it (it expects playerId).
      if (typeof UI.openDM === "function") {
        const p = getPlayerByNameSafe(name);
        if (p && p.id) UI.openDM(p.id);
        return;
      }

      // Soft fallback: store target in state and ask ui-dm to render.
      if (!S.dm) S.dm = {};
      S.dm.peerName = name;
      const p2 = getPlayerByNameSafe(name);
      if (p2 && p2.id) S.dm.withId = p2.id;
      S.dm.open = true;
      const dmBlock = $("dmBlock");
      if (dmBlock) dmBlock.classList.remove("hidden");
      if (typeof UI.renderDM === "function") {
        try { UI.renderDM(); } catch (e) {}
      }
    };
  }

  const pick = (arr) => (arr && arr.length ? arr[Math.floor(Math.random() * arr.length)] : "");

  const getRandomPlace = () => {
    // Prefer explicit places list, then locations names, then a small default.
    const D = Game.Data || {};
    const places = D.PLACES || D.PLACES_LIST || D.PLACES_WORDS || null;
    if (places && Array.isArray(places) && places.length) return pick(places);
    if (D.LOCATIONS && Array.isArray(D.LOCATIONS) && D.LOCATIONS.length) return pick(D.LOCATIONS.map(x => x && x.name).filter(Boolean));
    return pick(["площадь", "переулок", "уголок", "набережная", "метро", "двор"]);
  };

  const getRandomName = () => {
    const D = Game.Data || {};
    const names = D.RANDOM_NAMES || D.NAMES || null;
    if (names && Array.isArray(names) && names.length) return pick(names);
    // fall back to known players
    const ps = (Game.__S && Game.__S.players) ? Object.values(Game.__S.players) : [];
    const pool = ps.map(p => p && p.name).filter(Boolean);
    return pool.length ? pick(pool) : pick(["мирка", "кай", "рин", "юна", "сора", "алекс", "сен"]);
  };

  const expandTemplates = (raw) => {
    const txt = String(raw || "");
    if (!txt.includes("{")) return txt;

    // Support case variants: {name}/{Name}/{NAME}, {place}/{Place}/{PLACE}
    let out = txt
      .replace(/\{\s*name\s*\}/gi, getRandomName())
      .replace(/\{\s*place\s*\}/gi, getRandomPlace());

    // Remove any other leftover {tokens} entirely (do not show raw braces)
    out = out.replace(/\{[^}]*\}/g, "");

    // Cleanup double spaces that can appear after token removal
    out = out.replace(/\s{2,}/g, " ").trim();
    return out;
  };

  // Mentions rendering (always used here):
  // - converts @nick into a highlighted nick (the @ disappears)
  // - highlights mentions of me and other players (case-insensitive)
  const renderMentionsLocal = (rawText, opts = {}) => {
    const S = getS();
    const me = (S.me && S.me.name) ? String(S.me.name) : "";
    const speakerName = opts && opts.speakerName ? String(opts.speakerName) : "";
    const text = String(rawText || "").replace(/__mention_\\d+__/gi, "");

    const matches = [];
    const nameMap = Object.create(null);
    try {
      if (me) nameMap[me.toLowerCase()] = me;
      if (Game.__S && Game.__S.players) {
        Object.values(Game.__S.players).forEach(p => {
          if (!p || !p.name) return;
          const nm = String(p.name);
          nameMap[nm.toLowerCase()] = nm;
        });
      }
    } catch (_) {}

    const overlaps = (start, end) => {
      return matches.some(m => !(end <= m.start || start >= m.end));
    };

    // 1) @mentions (highest priority)
    const atRe = /(^|\s)@([\p{L}0-9_\-]{1,24})/gu;
    let m;
    while ((m = atRe.exec(text)) !== null) {
      const prefixLen = (m[1] || "").length;
      const atPos = m.index + prefixLen;
      const nick = m[2] || "";
      const canon = nameMap[String(nick).toLowerCase()] || nick;
      const start = atPos;
      const end = atPos + 1 + nick.length;
      if (!overlaps(start, end)) {
        matches.push({ start, end, type: "at", name: canon });
      }
    }

    const addNameMatches = (name, type) => {
      if (!name) return;
      const escaped = escapeRe(name);
      const re = new RegExp(`(^|[^\\p{L}0-9_\\-])(${escaped})(?=[^\\p{L}0-9_\\-]|$)`, "giu");
      let mm;
      while ((mm = re.exec(text)) !== null) {
        const pre = mm[1] || "";
        const start = mm.index + pre.length;
        const end = start + (mm[2] || "").length;
        if (!overlaps(start, end)) {
          matches.push({ start, end, type, name });
        }
      }
    };

    // 2) me-name mentions
    if (me) addNameMatches(me, "me");

    // 3) other player mentions
    try {
      const names = [];
      if (Game.__S && Game.__S.players) {
        Object.values(Game.__S.players).forEach(p => {
          if (!p || !p.name) return;
          const nm = String(p.name);
          if (nm === me) return;
          if (speakerName && nm === speakerName) return;
          if (!names.includes(nm)) names.push(nm);
        });
      }
      names.sort((a, b) => b.length - a.length);
      names.forEach(nm => addNameMatches(nm, "other"));
    } catch (_) {}

    if (!matches.length) return escapeHtml(text);

    matches.sort((a, b) => a.start - b.start);
    let out = "";
    let idx = 0;
    for (const mt of matches) {
      if (mt.start < idx) continue;
      out += escapeHtml(text.slice(idx, mt.start));
      let seg = mt.name || text.slice(mt.start, mt.end);
      if (mt.type === "at") seg = String(mt.name || "").trim() || text.slice(mt.start + 1, mt.end);
      let cls = "mention";
      if (mt.type === "me") cls += " me";
      else if (mt.type === "other") cls += " other";
      else if (mt.type === "at" && me && seg.toLowerCase() === me.toLowerCase()) cls += " me";
      out += `<span class="${cls}">${escapeHtml(seg)}</span>`;
      idx = mt.end;
    }
    out += escapeHtml(text.slice(idx));
    return out;
  };

  // ---- Mentions autocomplete (@) ----
  let mentionOpen = false;
  let mentionQuery = "";
  let mentionIndex = -1;

  const getAllMentionNames = () => {
    const S = getS();
    const names = [];
    if (S.me && S.me.name) names.push(S.me.name);
    if (Game.__S && Game.__S.players) {
      Object.values(Game.__S.players).forEach(p => {
        if (p && p.name && !names.includes(p.name)) names.push(p.name);
      });
    }
    return names;
  };

  const filterMentionNames = (q) => {
    const qq = q.toLowerCase();
    return getAllMentionNames().filter(n => n.toLowerCase().startsWith(qq));
  };

  const closeMention = () => {
    mentionOpen = false;
    mentionQuery = "";
    mentionIndex = -1;
    const el = $("mentionList");
    if (el) el.remove();
  };

  const renderMentionList = (items) => {
    const query = mentionQuery;
    const selectedIndex = mentionIndex;
    closeMention();
    mentionQuery = query;
    mentionIndex = selectedIndex;
    if (!items || !items.length) return;
    const list = document.createElement("div");
    list.id = "mentionList";
    list.className = "mention-list";
    list.style.position = "fixed"; // Fixed positioning to escape parent overflow
    list.style.zIndex = "9999"; // High z-index to appear above all elements
    list.style.maxHeight = "200px";
    list.style.overflowY = "auto";
    
    items.forEach((name, i) => {
      const it = document.createElement("div");
      it.className = "mention-item" + (i === mentionIndex ? " active" : "");
      it.textContent = name;
      it.onclick = () => applyMention(name);
      list.appendChild(it);
    });
    
    // Position ABOVE chatInput (user requested dropdown upward)
    const inp = $("chatInput");
    if (inp) {
      const rect = inp.getBoundingClientRect();
      list.style.left = `${rect.left}px`;
      // Use maxHeight to compute "upward" placement
      const gap = 6;
      const maxH = 200;
      const top = Math.max(8, Math.floor(rect.top - gap - maxH));
      list.style.top = `${top}px`;
      list.style.width = `${Math.max(rect.width, 200)}px`;
    }
    
    document.body.appendChild(list);
    mentionOpen = true;
  };

  const applyMention = (name) => {
    const inp = $("chatInput");
    if (!inp) return;
    const v = String(inp.value || "");
    const at = v.lastIndexOf("@");
    if (at >= 0) {
      // Replace only the @token (keeps the rest of the message intact).
      const afterAt = v.slice(at + 1);
      const ws = afterAt.search(/\s/);
      const tokenEnd = (ws >= 0) ? (at + 1 + ws) : v.length;
      const before = v.slice(0, at + 1);
      const after = v.slice(tokenEnd);
      // Ensure we keep a trailing space after a mention if it was at the end.
      const needSpace = after.length === 0 || !/^\s/.test(after);
      inp.value = before + String(name || "").trim() + (needSpace ? " " : "") + after;
    } else {
      // No @ in the input: append a mention-like token (do not destroy typed text).
      const trimmed = v.trim();
      const sep = trimmed.length === 0 ? "" : (/\s$/.test(v) ? "" : " ");
      inp.value = v + sep + "@" + String(name || "").trim() + " ";
    }
    closeMention();
    inp.focus();
  };

  if (!UI.pinBattleToTop) {
    UI.pinBattleToTop = (battleId) => {
      const arr = (Game.__S && Game.__S.battles) ? Game.__S.battles : (S.battles || null);
      if (!arr || !Array.isArray(arr)) return;
      const i = arr.findIndex(b => b && b.id === battleId);
      if (i <= 0) return;
      const [b] = arr.splice(i, 1);
      arr.unshift(b);
      if (UI.renderBattles) UI.renderBattles();
      if (UI.renderAll) UI.renderAll();
    };
  }

  if (!UI.openBattlesAndScroll) {
    UI.openBattlesAndScroll = () => {
      if (typeof UI.setPanelSize === "function") {
        UI.setPanelSize("battles", "medium");
      }
      const el = $("battlesBody") || $("battlesBlock");
      if (el && el.scrollTo) el.scrollTo({ top: 0, behavior: "smooth" });
    };
  }

  const renderNameWithInfluence = (msgName, isSystem = false, speakerId = null) => {
    // System label in meta stays clean (no influence pill)
    if (isSystem) {
      const n = String(msgName || "").trim().toLowerCase();
      const label = (!n || n === "sys" || n === "system" || n === "система") ? "Система" : msgName;
      return `${escapeHtml(label || "Система")}`;
    }

    const p = speakerId==="npc_light_onboarding_rayhan" ? Game.__S?.players?.[speakerId] : getPlayerByNameSafe(msgName);
    // Prefer shared helper (keeps format identical across chat/battles/events/dm)
    if (p && typeof nameHTMLWithPill === "function") return nameHTMLWithPill(p);

    return `${escapeHtml(msgName)}`;
  };

  // ---- System text helpers (used by conflict/events/UI to build correctly punctuated lines) ----
  // These helpers return PLAIN TEXT (not HTML) so they can be safely passed into UI.pushSystem
  // and then rendered/escaped by chat renderer.

  const getPlayerByIdSafe = (id) => {
    if (!id) return null;
    const p = (Game.__S && Game.__S.players) ? Game.__S.players[id] : null;
    return p || null;
  };

  const nameWithInfText = (playerOrIdOrName) => {
    let p = null;
    if (typeof playerOrIdOrName === "string") {
      // try id first, then name
      p = getPlayerByIdSafe(playerOrIdOrName) || getPlayerByNameSafe(playerOrIdOrName);
    } else if (playerOrIdOrName && typeof playerOrIdOrName === "object") {
      p = playerOrIdOrName;
    }
    const n = p
      ? (UI.displayName ? UI.displayName(p) : (p.name || ""))
      : String(playerOrIdOrName || "");
    return devInfluenceEnabled() && p ? `${n} [${p.influence || 0}]` : n;
  };

  // Public helpers for other modules
  // Example output:
  // "Между Иваном [12] и Токсиком [9] возникла ничья. Решает толпа."
  if (!UI.formatTieSystemLine) {
    UI.formatTieSystemLine = (aIdOrName, bIdOrName) => {
      const a = nameWithInfText(aIdOrName);
      const b = nameWithInfText(bIdOrName);
      return `Между ${a} и ${b} возникла ничья. Решает толпа.`;
    };
  }

  // Variant for challenges (system line that can be used with action=battle)
  if (!UI.formatChallengeSystemLine) {
    UI.formatChallengeSystemLine = (challengerIdOrName, targetIdOrName) => {
      const a = nameWithInfText(challengerIdOrName);
      const b = nameWithInfText(targetIdOrName);
      return `${a} вызывает ${b} на баттл.`;
    };
  }

  // Chat scroll behavior:
  // - if at bottom: stick to bottom
  // - if user scrolled up: keep viewport anchored (no jumps)
  let autoScroll = true;
  let activeChallenge = null;
  let challengePanel = null;
  let challengeNoticeTimeout = null;

  // Local participant presentation only. The engine still owns the battle.
  const chatDuels = new Map();
  UI.hasInlineNpcChatDuel = (id) => chatDuels.has(String(id));
  UI.getInlineNpcChatDuelHost = (id) => chatDuels.get(String(id))?.host || null;
  UI.prepareInlineNpcChatDuelHosts = () => {
    const ids = new Set((getS().battles || []).map(b => String(b.id)));
    for (const [id, item] of chatDuels) {
      if (!ids.has(id)) {
        item.host.remove();
        chatDuels.delete(id);
      } else {
        item.host.replaceChildren();
      }
    }
  };

  const createInlineNpcDuelHost = (id) => {
    const host = document.createElement("section");
    host.className = "inlineNpcChatDuel";
    host.dataset.inlineNpcDuel = id;
    host.id = "chat-duel-" + id;
    host.setAttribute("aria-label", "Спор в переписке");
    return host;
  };

  // Restore presentation only when an ordinary finished NPC exchange already
  // exists in the supplied game state. This does not save or settle a battle.
  const restoreInlineNpcDuelHosts = (state) => {
    let restored = false;
    for (const battle of (state.battles || [])) {
      if (!battle || battle.localDraftMode !== "two-role-v1"
          || !battle.finished || !battle.resolved || !battle.localDraftExchange) continue;
      if(battle.opponentId==="npc_light_onboarding_rayhan"&&state.progress?.lightOnboarding?.sceneClosed!==true)continue;
      const id = String(battle.id || "");
      const targetId = String(battle.opponentId || "");
      const npc = state.players && state.players[targetId];
      if (!id || !targetId || chatDuels.has(id) || !npc || npc.npc !== true || npc.role !== "crowd") continue;
      const anchor = battle.localChatAnchor;
      let messageId = typeof anchor?.messageId === "string" && anchor.targetId === targetId ? anchor.messageId : "";
      if (!messageId && !anchor && battle.fromThem === true) {
        const inviteId = "npc-invite-" + id;
        if ((state.chat || []).some(row => row && String(row.id) === inviteId
            && String(row.speakerId) === targetId && row.sourceTag === "local_draft_invite")) messageId = inviteId;
      }
      if (!messageId) continue;
      chatDuels.set(id, {messageId, targetId, host: createInlineNpcDuelHost(id)});
      restored = true;
    }
    return restored;
  };

  const showInlineNpcChatDuel = (messageId, targetId, battle) => {
    const id = String(battle && battle.id || "");
    const box = $("chatLog");
    if (!box || !id || String(battle.opponentId) !== targetId) return false;
    const host = createInlineNpcDuelHost(id);
    if (battle.localDraftMode === "two-role-v1") {
      battle.localChatAnchor = {messageId: String(messageId), targetId};
    }
    chatDuels.set(id, {messageId, targetId, host});
    UI.renderChatSmart();
    if (typeof UI.renderBattles === "function") UI.renderBattles();
    if (host.scrollIntoView) host.scrollIntoView({block:"nearest"});
    return true;
  };

  UI.showIncomingLocalDraftDuelInChat = (battle, target) => {
    if (!battle || battle.localDraftMode !== "two-role-v1" || !battle.fromThem || !target || !target.id) return false;
    const messageId = "npc-invite-" + String(battle.id);
    UI.pushChat({id: messageId, speakerId: target.id, name: target.name, text: "Вызываю тебя на спор.", preserveText: true, sourceTag: "local_draft_invite"});
    return showInlineNpcChatDuel(messageId, String(target.id), battle);
  };

  const isChallengeEligibleMessage = (message) => {
    if (!message || isSystemMsg(message) || !message.id || !message.speakerId || Object.hasOwn(message,"stickerId")) return false;
    if ((message.battleId && message.action === "battle") || message.eventId || message.sourceTag === "local_draft_invite") return false;

    const state = getS();
    const speakerId = String(message.speakerId);
    if(Game.LightOnboardingUI?.active?.())return Game.LightOnboardingUI.canChallenge(speakerId);
    if(speakerId==="npc_light_onboarding_rayhan")return false;
    const meId = String((state.me && state.me.id) || "me");
    if (speakerId === "me" || speakerId === meId) return false;

    const players = Game.__S && Game.__S.players;
    const player = players && players[speakerId];
    return !!(player && player.npc === true
      && UI && typeof UI.canStartOrdinaryNpcChatChallenge === "function"
      && UI.canStartOrdinaryNpcChatChallenge(speakerId));
  };

  // Only known visible names have an explicit accusative form. Never infer
  // gender/role from a player record or guess the spelling of an arbitrary nick.
  const ordinaryChallengeNames = new Map([
    ["Слабак","Слабака"],["Грустный","Грустного"],["Мемолог","Мемолога"],
    ["Рин","Рин"],["Троль","Троля"],["Горячий","Горячего"],["Юна","Юну"],
    ["Королева","Королеву"],["Ветеран","Ветерана"],["Слава","Славу"],
    ["Глеб","Глеба"],["Ксю","Ксю"],["Олег","Олега"],["Егор","Егора"],["Макс","Макса"],
    ["Владимир Иванович","Владимира Ивановича"],["Кирилл Олегович","Кирилла Олеговича"],
    ["Алексей Петрович","Алексея Петровича"],["Аркадий Петрович","Аркадия Петровича"]
  ]);
  const ordinaryChallengeCaption = name => {
    if(typeof name!=="string"||!name.trim())return "собеседника на спор!";
    return (ordinaryChallengeNames.get(name) || "«"+name+"»")+" на спор!";
  };

  const openChallengeMenu = (box, m) => {
    const messageId = String(m.id);
    const targetId = String(m.speakerId);
    const menu = document.createElement("div");
    menu.className = "chatChallengeMenu";
    menu.dataset.chatChallengeMenu = "true";
    menu.style.cssText = "display:flex;flex:0 0 auto;gap:8px;align-items:center;justify-content:flex-end;padding:4px 8px";
    const lightGuide = Game.LightOnboardingUI?.canChallenge?.(targetId) === true;
    const caption = document.createElement("span");
    caption.textContent = lightGuide ? "Райхана на спор!" : (m.name ? "Спор: " + m.name : "Начать спор?");

    const confirm = document.createElement("button");
    confirm.type = "button";
    confirm.textContent = "Вызвать";
    confirm.dataset.chatChallengeAction = "confirm";
    confirm.style.cssText = "font:inherit;min-height:44px;padding:4px 12px;border:1px solid currentColor;border-radius:10px;background:transparent;color:inherit;cursor:pointer";
    confirm.onclick = (actionEvent) => {
      if (actionEvent && actionEvent.preventDefault) actionEvent.preventDefault();
      if (actionEvent && actionEvent.stopPropagation) actionEvent.stopPropagation();

      const selection = activeChallenge;
      if (!selection || selection.menu !== menu || selection.messageId !== messageId || selection.targetId !== targetId) return;
      activeChallenge = null;
      menu.hidden = true;

      const currentState = getS();
      const currentMessage = (currentState.chat || []).find(row =>
        row && String(row.id) === messageId && String(row.speakerId) === targetId
      );
      const showFailure = (reason) => {
        const messages = {
          cooldown: "Этот соперник ещё не готов к новому спору. Подожди немного.",
          no_points: "Не хватает очков, чтобы начать спор.",
          insufficient: "Не хватает очков, чтобы начать спор.",
          security_blocked: "Служба безопасности не дала начать спор.",
          target_missing: "Не удалось найти собеседника.",
          not_eligible: "Сейчас этого собеседника нельзя вызвать."
        };
        const text = Object.prototype.hasOwnProperty.call(messages, reason)
          ? messages[reason] : "Не удалось начать спор. Попробуй ещё раз.";
        menu.hidden = false;
        menu.replaceChildren();
        const status = document.createElement("span");
        status.setAttribute("role", "status");
        status.textContent = text;
        menu.appendChild(status);
        clearTimeout(challengeNoticeTimeout);
        challengeNoticeTimeout = setTimeout(() => menu.remove(), 4200);
      };
      if (!isChallengeEligibleMessage(currentMessage)) {
        showFailure("not_eligible");
        return;
      }
      if(Game.LightOnboardingUI?.active?.()){
        if(Game.LightOnboardingUI.beginChallenge(targetId))menu.remove();
        else showFailure("not_eligible");
        return;
      }
      let result = null;
      try {
        if (typeof UI.startOrdinaryNpcChatChallenge === "function") {
          result = UI.startOrdinaryNpcChatChallenge(targetId);
        }
      } catch (_) {}
      if (!result || result.ok !== true) {
        showFailure(result && result.reason);
        return;
      }
      menu.remove();
      showInlineNpcChatDuel(messageId, targetId, result.battle);
    };

    const dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.textContent = "×";
    dismiss.dataset.chatChallengeAction = "dismiss";
    dismiss.setAttribute("aria-label", "Закрыть вызов");
    dismiss.style.cssText = "font:inherit;min-width:44px;min-height:44px;padding:4px 8px;border:0;background:transparent;color:inherit;cursor:pointer";
    dismiss.onclick = (dismissEvent) => {
      if (dismissEvent && dismissEvent.preventDefault) dismissEvent.preventDefault();
      if (dismissEvent && dismissEvent.stopPropagation) dismissEvent.stopPropagation();
      if (activeChallenge && activeChallenge.menu === menu) activeChallenge = null;
      menu.remove();
    };

    const dm = document.createElement("button");
    dm.type = "button";
    dm.className = "btn small";
    dm.style.minHeight = "44px";
    dm.textContent = "Личка";
    dm.onclick = event => {
      event.stopPropagation();
      if (activeChallenge?.menu === menu) activeChallenge = null;
      menu.remove();
      UI.openDMBySpeakerId?.(targetId);
    };
    if(lightGuide)menu.append(confirm,caption,dismiss);
    else if(Game.LightOnboardingUI?.active?.())menu.append(caption,confirm,dismiss);
    else {
      // Keep the real button and its caption adjacent. The private-chat and
      // dismiss actions can wrap together, without squeezing a long nickname.
      caption.textContent=ordinaryChallengeCaption(m.name);
      menu.style.flexWrap="wrap";
      const phrase=document.createElement("div");phrase.className="chatChallengePhrase";
      phrase.style.cssText="display:flex;align-items:center;gap:8px;flex:1 1 195px;min-width:0;max-width:100%";
      confirm.style.flex="0 0 auto";confirm.style.minWidth="44px";
      caption.style.cssText="min-width:0;flex:1 1 auto;overflow-wrap:anywhere;white-space:pre-wrap";
      phrase.append(confirm,caption);
      const actions=document.createElement("div");actions.className="chatChallengeActions";
      actions.style.cssText="display:flex;align-items:center;gap:8px;flex:0 0 auto;max-width:100%";
      dm.style.minWidth="44px";
      actions.append(dm,dismiss);
      menu.append(phrase,actions);
    }
    // Chat repaints all bubbles frequently. Keep the pending button outside
    // that replaceable list so it cannot disappear between pointerdown and click.
    if (challengePanel) challengePanel.remove();
    challengePanel = menu;
    box.insertAdjacentElement("afterend", menu);
    activeChallenge = { messageId, targetId, menu };
  };

  const chatBox = $("chatLog");
  if (chatBox && !chatBox.__autoScrollBound) {
    chatBox.addEventListener("scroll", () => {
      const nearBottom = (chatBox.scrollHeight - (chatBox.scrollTop + chatBox.clientHeight)) < 40;
      autoScroll = nearBottom;
    });
    chatBox.__autoScrollBound = true;
  }

  // Only messages from the actual ordinary bound local composer are marked.
  // Legacy rows without that provenance are not guessed from their display name.
  const OWN_ORDINARY_TEXT = "ordinary_player_text";
  const DELETED_ORDINARY_TEXT = "ordinary_player_text_deleted";
  const DELETED_ORDINARY_LABEL = "Сообщение удалено";
  function boundOrdinaryTextOwner(state) {
    try {
      const cfg = Game.SocialConfig?.read?.();
      return state === Game.__S && state?.me?.id === "me" &&
        typeof state.me.name === "string" && state.me.name.length > 0 &&
        cfg?.enabled === false && cfg.reason === "FLAG_OFF" &&
        (state.flags?.started === true || state.isStarted === true) &&
        state.flags?.stage715Demo !== true && Game.OrdinaryProgressMode !== "server-owned" &&
        !!Game.OrdinaryHistory?.forState?.(state) &&
        typeof Game.OrdinaryWorld?.captureConfirmed === "function";
    } catch (_) { return false; }
  }
  function findEditableOwnText(state, id) {
    if (!boundOrdinaryTextOwner(state) || typeof id !== "string" || !id ||
        !Array.isArray(state.chat)) return null;
    const rows = state.chat.filter(row => row?.id === id);
    if (rows.length !== 1) return null;
    const row = rows[0];
    if (row.sourceTag !== OWN_ORDINARY_TEXT || row.speakerId !== "me" ||
        row.name !== state.me.name || row.system !== false || row.isSystem !== false ||
        row.action != null || row.battleId != null || row.eventId != null ||
        row.stickerId != null || row.trophyId != null || row.trophyCard != null ||
        row.preserveText !== false || typeof row.text !== "string" || !row.text.trim() ||
        (Object.hasOwn(row, "edited") && row.edited !== true)) return null;
    if ((state.battles || []).some(b => b?.localChatAnchor?.messageId === id)) return null;
    return row;
  }
  function editOrdinaryOwnText(state, id, expectedText, rawText) {
    const row = findEditableOwnText(state, id);
    if (!row || row.text !== expectedText || typeof rawText !== "string" ||
        rawText.length > 10000 || typeof UI.normalizePublicChatText !== "function") return "unavailable";
    // Same existing ordinary public text normalization and trailing @ handling.
    const next = UI.normalizePublicChatText(rawText.replace(/\s*@\s*$/, "").trim());
    if (!next.trim()) return "empty";
    if (next === row.text) return "unchanged";
    const before = row.text, hadEdited = Object.hasOwn(row, "edited");
    row.text = next;
    row.edited = true;
    // The exact existing settled-world owner must confirm this update. Pending
    // or unavailable save keeps the original row, not an unsaved edited view.
    let saved = false;
    try { saved = Game.OrdinaryWorld.captureConfirmed().kind === "saved"; } catch (_) {}
    if (!saved) {
      row.text = before;
      if (!hadEdited) delete row.edited;
      return "not-saved";
    }
    UI.requestRenderAll?.();
    return "saved";
  }
  function deleteOrdinaryOwnText(state, id, expectedText) {
    const row = findEditableOwnText(state, id);
    if (!row || row.text !== expectedText) return "unavailable";
    const previous = row.text, hadEdited = Object.hasOwn(row, "edited");
    // A terminal ordinary row, not a removed array slot. The former text is
    // replaced, never copied elsewhere. Even the previous edit-only reader
    // cannot mistake this distinct source tag for an editable message.
    row.text = DELETED_ORDINARY_LABEL;
    row.sourceTag = DELETED_ORDINARY_TEXT;
    delete row.edited;
    let saved = false;
    try { saved = Game.OrdinaryWorld.captureConfirmed().kind === "saved"; } catch (_) {}
    if (!saved) {
      row.text = previous;
      row.sourceTag = OWN_ORDINARY_TEXT;
      if (hadEdited) row.edited = true;
      return "not-saved";
    }
    UI.requestRenderAll?.();
    return "saved";
  }
  function ordinaryMovePeers(state) {
    if (!boundOrdinaryTextOwner(state)) return [];
    return Object.entries(state.players || {}).filter(([id, p]) =>
      id !== "me" && p?.id === id && p.npc === true && p.role === "crowd" &&
      typeof p.name === "string" && p.name.length > 0).map(([, p]) => p);
  }
  function moveOrdinaryOwnTextToDm(state, id, expectedText, peerId) {
    const row = findEditableOwnText(state, id);
    if (!row || row.text !== expectedText ||
        !ordinaryMovePeers(state).some(peer => peer.id === peerId) ||
        !Game.Util?.safeId || typeof UI.nowHHMM !== "function") return "unavailable";
    const logs = state.dm?.logs;
    if (!logs || typeof logs !== "object" || Array.isArray(logs)) return "unavailable";
    const existed = Object.hasOwn(logs, peerId);
    const thread = existed ? logs[peerId] : [];
    if (!Array.isArray(thread)) return "unavailable";
    // The current visible private history bound is 120. No neighbor is
    // silently trimmed by moving an additional message into this thread.
    if (thread.length >= 120) return "full";
    const nextId = "ordinary-dm-own:" + Game.Util.safeId();
    if (Object.values(logs).some(log => Array.isArray(log) && log.some(line => line?.id === nextId))) return "unavailable";
    const moved = { t: UI.nowHHMM(), from: state.me.name, text: row.text,
      id: nextId, ownOrdinaryText: true, originallyPublished: true };
    const previousThread = thread.slice();
    // The actual existing DM history schema must retain every neighbor. Do
    // not call the ordinary send path, which would involve reply/UI effects.
    if (!Game.OrdinaryStickers?.validDmHistory?.({ [peerId]: [...thread, moved] }, state.players, state.me.name))
      return "unsupported-thread";
    const previousText = row.text, hadEdited = Object.hasOwn(row, "edited");
    if (!existed) logs[peerId] = thread;
    thread.push(moved);
    row.text = DELETED_ORDINARY_LABEL;
    row.sourceTag = DELETED_ORDINARY_TEXT;
    delete row.edited;
    // Both changes are committed by exactly one existing settled-world save.
    // The public terminal row never contains a recipient or private row ID.
    let saved = false;
    try { saved = Game.OrdinaryWorld.captureConfirmed().kind === "saved"; } catch (_) {}
    if (!saved) {
      row.text = previousText; row.sourceTag = OWN_ORDINARY_TEXT;
      if (hadEdited) row.edited = true;
      if (existed) thread.splice(0, thread.length, ...previousThread);
      else delete logs[peerId];
      return "not-saved";
    }
    UI.requestRenderAll?.();
    return "saved";
  }
  function boundOrdinaryPublicFeedForSave(state) {
    if (!boundOrdinaryTextOwner(state) || !Array.isArray(state.chat)) return false;
    if (state.chat.length <= 200) return true;
    const removeCount = state.chat.length - 200, prefix = state.chat.slice(0, removeCount);
    // Same existing recent-feed boundary as native State chat and typed
    // stickers. Never age out an unresolved conflict's active cue.
    if ((state.battles || []).some(b => (!b.finished || !b.resolved) &&
        prefix.some(m => m && (m.id === b.localChatAnchor?.messageId || m.battleId === b.id)))) return false;
    if ((state.events || []).some(e =>
        (e.canonicalNpcRound === true ? e.canonicalNpcStage !== "complete" : e.state !== "resolved") &&
        prefix.some(m => m && (m.eventId === e.id || m.battleId === e.id)))) return false;
    // Completed personal cards already own their durable anchor and phrases
    // independently of the public feed. Canonical NPC exchange lines must
    // have their existing confirmed archive before aging out here.
    const npcLines = prefix.filter(m => m?.sourceTag === "npc_canonical_exchange");
    if (npcLines.length) {
      let archive;
      try { archive = Game.OrdinaryHistory?.forState?.(state)?.read?.(); } catch (_) { return false; }
      if (archive?.kind !== "history" || !Array.isArray(archive.npcRows) ||
          npcLines.some(m => !m.battleId || !archive.npcRows.some(row => row.id === m.battleId))) return false;
    }
    state.chat.splice(0, removeCount);
    return true;
  }
  let ownEditDialog = null, ownEditSelection = null;
  function openOwnTextEditor(id) {
    const row = findEditableOwnText(getS(), id);
    if (!row) return;
    if (!ownEditDialog) {
      const dialog = document.createElement("dialog");
      dialog.id = "ordinaryOwnTextEditDialog";
      dialog.setAttribute("aria-label", "Изменить сообщение");
      dialog.style.cssText = "max-width:min(90vw,480px);width:100%;box-sizing:border-box";
      const input = document.createElement("textarea");
      input.setAttribute("aria-label", "Текст сообщения");
      input.maxLength = 10000;
      input.style.cssText = "display:block;box-sizing:border-box;width:100%;min-height:90px";
      const status = document.createElement("p");
      status.setAttribute("role", "status");
      const save = document.createElement("button");
      save.type = "button"; save.className = "btn"; save.textContent = "Сохранить";
      const cancel = document.createElement("button");
      cancel.type = "button"; cancel.className = "btn"; cancel.textContent = "Отмена";
      cancel.onclick = () => dialog.close();
      const remove = document.createElement("button");
      remove.type = "button"; remove.className = "btn"; remove.textContent = "Удалить сообщение";
      remove.onclick = () => {
        const selected = ownEditSelection;
        if (!selected || !findEditableOwnText(getS(), selected.id)) return;
        if (!window.confirm("Удалить сообщение? Вместо текста останется отметка «Сообщение удалено».")) return;
        const result = deleteOrdinaryOwnText(getS(), selected.id, selected.text);
        if (result === "saved") dialog.close();
        else status.textContent = result === "not-saved"
          ? "Не удалось сохранить удаление. Исходное сообщение сохранено."
          : "Это сообщение больше нельзя удалить.";
      };
      const recipientLabel = document.createElement("label");
      recipientLabel.textContent = "Кому в личку";
      const recipient = document.createElement("select");
      recipient.setAttribute("aria-label", "Кому в личку");
      recipient.style.cssText = "display:block;max-width:100%";
      recipientLabel.appendChild(recipient);
      const move = document.createElement("button");
      move.type = "button"; move.className = "btn"; move.textContent = "Перенести в личку";
      move.disabled = true;
      recipient.onchange = () => { move.disabled = !recipient.value; };
      move.onclick = () => {
        const selected = ownEditSelection, peerId = recipient.value;
        const peer = ordinaryMovePeers(getS()).find(p => p.id === peerId);
        if (!selected || !peer || !findEditableOwnText(getS(), selected.id)) return;
        if (!window.confirm("Перенести сообщение в личку? Публичный текст будет заменён отметкой «Сообщение удалено». Это не отменяет того, что его уже могли прочитать.")) return;
        const result = moveOrdinaryOwnTextToDm(getS(), selected.id, selected.text, peerId);
        if (result === "saved") { dialog.close(); UI.openDM?.(peerId); }
        else status.textContent = result === "full" ? "Переписка заполнена. Перенос не выполнен." :
          result === "unsupported-thread" ? "Не удалось сохранить всю переписку. Перенос не выполнен." :
          result === "not-saved" ? "Не удалось сохранить перенос. Исходное сообщение сохранено." :
          "Это сообщение больше нельзя перенести.";
      };
      save.onclick = () => {
        const selected = ownEditSelection;
        if (!selected) return;
        const result = editOrdinaryOwnText(getS(), selected.id, selected.text, input.value);
        if (result === "saved" || result === "unchanged") dialog.close();
        else status.textContent = result === "empty" ? "Напиши текст сообщения." :
          result === "not-saved" ? "Не удалось сохранить изменение. Исходное сообщение сохранено." :
          "Это сообщение больше нельзя изменить.";
      };
      dialog.addEventListener("close", () => {
        const selected = ownEditSelection;
        ownEditSelection = null;
        if (selected) Array.from(document.querySelectorAll("#chatLog [data-msg-id]"))
          .find(el => el.dataset.msgId === selected.id)?.querySelector(".ordinaryOwnTextEdit")?.focus();
      });
      dialog.append(input, status, save, remove, recipientLabel, move, cancel);
      document.body.appendChild(dialog);
      ownEditDialog = { dialog, input, status, recipient, move };
    }
    const { dialog, input, status, recipient, move } = ownEditDialog;
    if (dialog.open) return;
    ownEditSelection = { id, text: row.text };
    input.value = row.text;
    status.textContent = "";
    recipient.replaceChildren();
    const empty = document.createElement("option");
    empty.value = ""; empty.textContent = "Выбери собеседника";
    recipient.appendChild(empty);
    for (const peer of ordinaryMovePeers(getS())) {
      const option = document.createElement("option");
      option.value = peer.id; option.textContent = peer.name;
      recipient.appendChild(option);
    }
    recipient.value = "";
    move.disabled = true;
    try { dialog.showModal(); input.focus(); } catch (_) { ownEditSelection = null; }
  }

  const chatRowKey = (id, speakerId) => JSON.stringify([String(id ?? ""), String(speakerId ?? "")]);

  const isAppendableOrdinaryChatMessage = message => !!message
    && !isSystemMsg(message)
    && message.id != null && String(message.id).trim() !== ""
    && message.speakerId != null && String(message.speakerId).trim() !== ""
    && message.action == null && message.battleId == null && message.eventId == null
    && (message.sourceTag == null || message.sourceTag === "" || message.sourceTag === "ambient_npc_chat" || message.sourceTag === OWN_ORDINARY_TEXT || message.sourceTag === DELETED_ORDINARY_TEXT);

  const appendMissingFocusedOrdinaryChatRows = (box, state) => {
    const active = document.activeElement;
    if (String(active?.tagName || "").toUpperCase() !== "TEXTAREA"
        || !active?.classList?.contains("localDraftPhraseEditor") || !box.contains(active)) return false;

    const messages = Array.isArray(state.chat) ? state.chat : [];
    const children = Array.from(box.children || []);
    const bubbles = children.filter(child => child.classList?.contains("bubble"));
    if (bubbles.length > messages.length) return false;

    const messageKeys = new Set();
    for (let index = 0; index < messages.length; index += 1) {
      const message = messages[index];
      if (!message || message.id == null || String(message.id).trim() === "") return false;
      const key = chatRowKey(message.id, message.speakerId);
      if (messageKeys.has(key)) return false;
      messageKeys.add(key);
      if (index < bubbles.length) {
        const bubble = bubbles[index];
        const bubbleKey = chatRowKey(bubble.dataset?.msgId, bubble.dataset?.speakerId);
        if (bubbleKey !== key) return false;
      }
    }

    const firstNoticeIndex = children.findIndex(child => child.classList?.contains("inlineDuelNotice"));
    if (firstNoticeIndex >= 0
        && children.slice(firstNoticeIndex).some(child => !child.classList?.contains("inlineDuelNotice"))) {
      return false;
    }

    const missing = messages.slice(bubbles.length);
    if (missing.some(message => !isAppendableOrdinaryChatMessage(message))) return false;
    if (missing.length === 0) return true;

    const previousScrollTop = box.scrollTop;
    const wasAtBottom = (box.scrollHeight - (box.scrollTop + box.clientHeight)) < 40;
    const activeInlineDuel = children.some(child => child.classList?.contains("inlineNpcChatDuel"));
    if (wasAtBottom) autoScroll = true;
    const noticeBefore = firstNoticeIndex >= 0 ? children[firstNoticeIndex] : null;

    for (const message of missing) {
      const bubble = createChatBubbleElement(message, box);
      box.insertBefore(bubble, noticeBefore);
    }

    box.scrollTop = wasAtBottom && !activeInlineDuel ? box.scrollHeight : previousScrollTop;
    return true;
  };

  const battleParticipantKeys = [
    "attackerId", "aId", "playerAId", "p1Id", "p1", "fromId", "from",
    "defenderId", "dId", "playerBId", "p2Id", "p2", "toId", "to"
  ];

  // Preserve the legacy battle route only for explicitly tagged, active Stage 7.15 script messages.
  const isOwnScriptedBattleTarget = (message) => {
    if (!message || !message.battleId || message.action !== "battle"
      || message.sourceTag !== "stage7_15_demo"
      || typeof UI.pinBattleToTop !== "function") return false;
    const stage715Demo = Game.Stage715Demo;
    if (!stage715Demo || typeof stage715Demo.isActive !== "function"
      || stage715Demo.isActive({state: getS(), UI}) !== true) return false;
    const currentPlayerBattles = (Game.__S && Array.isArray(Game.__S.battles))
      ? Game.__S.battles
      : getS().battles;
    const currentPlayerId = String((getS().me && getS().me.id) || "me");
    return Array.isArray(currentPlayerBattles)
      && currentPlayerBattles.some((battle) => {
        if (!battle || battle.id !== message.battleId) return false;
        const meta = battle.meta && typeof battle.meta === "object" ? battle.meta : {};
        const isStage715ScriptBattle = meta.stage715DemoBattle === true
          || meta.stage7_15_demo_battle === true
          || meta.demoId === "stage7_15_first_battle"
          || meta.sourceTag === "stage7_15_demo"
          || battle.sourceTag === "stage7_15_demo";
        const isOwnedBattle = (typeof battle.fromThem === "boolean" && !!battle.opponentId)
          || battleParticipantKeys.some((key) =>
            battle[key] != null && String(battle[key]) === currentPlayerId
          );
        return isStage715ScriptBattle && isOwnedBattle;
      });
  };

  // Only add the continuation hint for known, non-terminal states of this player's exact battle.
  const isOwnActiveScriptedBattleTarget = (message) => {
    if (!isOwnScriptedBattleTarget(message)) return false;
    const currentPlayerBattles = (Game.__S && Array.isArray(Game.__S.battles))
      ? Game.__S.battles
      : getS().battles;
    const battle = Array.isArray(currentPlayerBattles)
      ? currentPlayerBattles.find((item) => item && item.id === message.battleId)
      : null;
    if (!battle
      || battle.resolved === true
      || battle.finished === true
      || battle.status === "finished"
      || battle.status === "resolved"
      || battle.result != null
      || battle.outcome != null
      || battle.endedBy != null
      || battle.winnerId != null
      || battle.winner != null
      || battle.resultIfAny != null) return false;
    return battle.status === "pickAttack"
      || battle.status === "pickDefense"
      || (battle.status === "waiting" && battle.opponentThinking === true);
  };

  const createChatBubbleElement = (m, box) => {
      const el = document.createElement("div");
      const sys = isSystemMsg(m);
      el.className = "bubble" + (sys ? " sys" : "");
      if (sys && isOwnScriptedBattleTarget(m)) {
        el.setAttribute("role", "button");
        el.setAttribute("tabindex", "0");
        let spacePressed = false;
        const activateBattleFromKeyboard = () => {
          if (!isOwnScriptedBattleTarget(m)) return false;
          UI.pinBattleToTop(m.battleId);
          if (typeof UI.openBattlesAndScroll === "function") {
            UI.openBattlesAndScroll();
          }
          return true;
        };
        const isSpaceKey = (event) =>
          event.key === " " || event.key === "Spacebar" || event.code === "Space";

        el.addEventListener("focus", () => {
          if (isOwnScriptedBattleTarget(m)) return;
          spacePressed = false;
          el.removeAttribute("tabindex");
          el.removeAttribute("role");
          el.blur();
        });
        el.addEventListener("blur", () => {
          spacePressed = false;
        });
        el.addEventListener("keydown", (event) => {
          if (event.target !== el) return;
          const isEnter = event.key === "Enter";
          const isSpace = isSpaceKey(event);
          if ((!isEnter && !isSpace) || !isOwnScriptedBattleTarget(m)) return;
          if (event.preventDefault) event.preventDefault();
          if (event.stopPropagation) event.stopPropagation();
          if (event.repeat) return;
          if (isSpace) {
            spacePressed = true;
            return;
          }
          activateBattleFromKeyboard();
        });
        el.addEventListener("keyup", (event) => {
          if (event.target !== el || !isSpaceKey(event) || !spacePressed) return;
          spacePressed = false;
          if (!isOwnScriptedBattleTarget(m)) return;
          if (event.preventDefault) event.preventDefault();
          if (event.stopPropagation) event.stopPropagation();
          activateBattleFromKeyboard();
        });
      }

      el.dataset.msgId = m.id;
      if (m.speakerId) el.dataset.speakerId = m.speakerId;

      if (m.action) el.dataset.action = m.action;
      if (m.battleId) el.dataset.battleId = m.battleId;
      if (m.eventId) el.dataset.eventId = m.eventId;

      let expanded = expandTemplates(m.text);
      if (!UI.isDevBalanceEnabled || !UI.isDevBalanceEnabled()) {
        expanded = expanded.replace(/\s*\[\d+\]/g, "");
      }
      // Enforce NPC chat style at render-time (safety net)
      // Cop and Mafioso messages must keep perfect punctuation and casing.
      if (isNpcSpeaker(m) && !isCopSpeaker(m) && !isMafiaSpeaker(m) && m.preserveText !== true) {
        expanded = normalizeNpcChatText(expanded);
      }
      let rendered = renderMentionsLocal(expanded, { speakerName: m.name });
      // Cop messages: do NOT prefix text with "Name:" — name is shown in meta.
      try {
        if (isCopSpeaker(m)) {
          // intentionally leave 'rendered' unchanged so chat text has no "Name:" prefix
        }
      } catch (_) {}

      // Mark bubble if it mentions me
      const S = getS();
      const meName = (S.me && S.me.name) ? S.me.name : "";
      const mentionsMe = meName ? new RegExp(`(^|[^\\p{L}0-9_\-])${escapeRe(meName)}([^\\p{L}0-9_\-]|$)`, "iu").test(expanded) : false;
      if (mentionsMe) el.className += " meMention";

      el.innerHTML = `
        <div class="meta">
          <span class="name">${renderNameWithInfluence(m.name, sys, m.speakerId)}</span>
          <span class="time">${escapeHtml(m.t)}</span>
        </div>
        <div class="txt">${rendered}</div>
      `;

      if (m.sourceTag === DELETED_ORDINARY_TEXT && m.speakerId === "me" &&
          m.text === DELETED_ORDINARY_LABEL && !sys) {
        const deleted = el.querySelector(".txt");
        if (deleted) {
          deleted.textContent = DELETED_ORDINARY_LABEL;
          deleted.classList.add("ordinaryOwnTextDeleted");
        }
      }
      if (findEditableOwnText(S, m.id) === m) {
        if (m.edited === true) {
          const marker = document.createElement("span");
          marker.className = "ordinaryOwnTextEdited";
          marker.textContent = "Изменено";
          marker.style.cssText = "margin-inline-start:8px;font-size:0.8em;opacity:.8";
          el.querySelector(".meta")?.appendChild(marker);
        }
        const edit = document.createElement("button");
        edit.type = "button";
        edit.className = "ordinaryOwnTextEdit";
        edit.textContent = "Изменить";
        edit.style.cssText = "display:block;margin-top:4px;min-height:44px;padding:6px 12px;pointer-events:auto";
        edit.onclick = event => { event.stopPropagation(); openOwnTextEditor(m.id); };
        el.appendChild(edit);
      }

      if(typeof m.stickerId==="string"){
        const sticker=Game.OrdinaryStickers?.renderChatSticker?.(document,m),txt=el.querySelector(".txt");
        if(sticker&&txt){txt.textContent="";txt.appendChild(sticker);}
      }
      if(m.sourceTag==="ordinary_trophy_share"&&m.speakerId==="me"&&typeof m.trophyId==="string"){
        const trophy=Game.OrdinaryTrophies?.sharedCard?.(m),txt=el.querySelector(".txt");
        if(trophy&&txt){txt.textContent="";txt.appendChild(Game.OrdinaryTrophies.renderCard(document,trophy,false));}
      }
      if (sys && isOwnActiveScriptedBattleTarget(m)) {
        const hint = document.createElement("span");
        hint.className = "chatBattleContinueHint";
        hint.textContent = "Продолжить";
        hint.style.cssText = "display:inline-flex;align-items:center;margin-inline-start:8px;padding:2px 8px;border:1px solid currentColor;border-radius:999px;font-weight:600;white-space:nowrap";
        const messageText = el.querySelector(".txt");
        if (messageText) messageText.append(document.createTextNode(" "), hint);
      }

      // Source-defined ordinary and generated NPC events have canonical identities.
      // Preserve old public messages, but do not navigate to an event that left the list.
      let ordinaryEventHint = null;
      let ordinaryEventLink = null;
      const refreshOrdinaryEventHint = () => {
        if (!sys || typeof m.eventId !== "string") return false;
        const genericOrdinary = m.eventId.startsWith("ordinary_");
        const generatedDraw = /^ed_npc_[0-9]+_[0-9]+$/.test(m.eventId);
        const generatedEscape = /^ed_escape_[0-9]+_[0-9]+$/.test(m.eventId);
        if (!genericOrdinary && !generatedDraw && !generatedEscape) return false;
        const currentEvents = getS()?.events;
        if (!Array.isArray(currentEvents)) return false;
        const missing = !currentEvents.some(entry => entry && entry.id === m.eventId
          && (genericOrdinary ? entry.type === "ordinary" && entry.category === "ordinary"
            : generatedDraw ? entry.type === "draw" && entry.kind === "draw"
            : entry.type === "escape" && entry.kind === "escape"));
        const lostFocusedLink = missing && ordinaryEventLink && document.activeElement === ordinaryEventLink;
        if (missing && ordinaryEventLink) {
          ordinaryEventLink.remove();
          ordinaryEventLink = null;
        }
        if (missing && !ordinaryEventHint) {
          ordinaryEventHint = document.createElement("span");
          ordinaryEventHint.className = "chatOrdinaryEventUnavailable";
          ordinaryEventHint.textContent = "Событие больше недоступно";
          ordinaryEventHint.setAttribute("role", "status");
          ordinaryEventHint.setAttribute("tabindex", "-1");
          ordinaryEventHint.style.cssText = "display:block;margin-top:4px;font-size:0.9em";
          el.appendChild(ordinaryEventHint);
        } else if (!missing && ordinaryEventHint) {
          ordinaryEventHint.remove();
          ordinaryEventHint = null;
        }
        if (lostFocusedLink) ordinaryEventHint?.focus?.({preventScroll:true});
        if (!missing && !ordinaryEventLink) {
          ordinaryEventLink = document.createElement("button");
          ordinaryEventLink.type = "button";
          ordinaryEventLink.className = "chatOrdinaryEventLink";
          ordinaryEventLink.textContent = "К событию";
          ordinaryEventLink.style.cssText = "display:block;margin-top:4px;min-height:44px;padding:6px 12px;pointer-events:auto";
          ordinaryEventLink.onclick = event => {
            event?.stopPropagation?.();
            el.onclick?.(event);
          };
          el.appendChild(ordinaryEventLink);
        }
        return missing;
      };
      refreshOrdinaryEventHint();

      el.onclick = (event) => {
        if (refreshOrdinaryEventHint()) {
          if (event && event.preventDefault) event.preventDefault();
          if (event && event.stopPropagation) event.stopPropagation();
          return;
        }
        if (isChallengeEligibleMessage(m)) {
          // The legacy chatLog click listener opens DM when this click bubbles.
          // This bubble handled the tap; leave that fallback to other bubbles.
          if (event && event.preventDefault) event.preventDefault();
          if (event && event.stopPropagation) event.stopPropagation();
          if (activeChallenge && activeChallenge.messageId === String(m.id)
            && activeChallenge.targetId === String(m.speakerId)) {
            if (activeChallenge.menu) activeChallenge.menu.remove();
            activeChallenge = null;
          } else {
            if (activeChallenge && activeChallenge.menu) activeChallenge.menu.remove();
            openChallengeMenu(box, m);
          }
          return;
        }

        if (activeChallenge && activeChallenge.menu) activeChallenge.menu.remove();
        activeChallenge = null;
        if(Game.LightOnboardingUI?.active?.()||m.speakerId==="npc_light_onboarding_rayhan"){
          event?.stopPropagation?.();return;
        }

        // For system bubbles: allow battle navigation, but do not open DM.
        const isSystem = sys;

        if (!isSystem) {
          if (m.speakerId && typeof UI.openDMBySpeakerId === "function") {
            UI.openDMBySpeakerId(m.speakerId);
          } else if (m.name && typeof UI.openDMByName === "function") {
            UI.openDMByName(m.name);
          }
        }

        if (isOwnScriptedBattleTarget(m)) {
          UI.pinBattleToTop(m.battleId);
          if (typeof UI.openBattlesAndScroll === "function") {
            UI.openBattlesAndScroll();
          }
        }
        // jump to related event (e.g., draw)
        if (m.eventId) {
          const evId = m.eventId;

          // Ensure state flags exist
          try {
            const SS = getS();
            SS.flags = SS.flags || {};
            SS.flags.eventsOpen = true;
            SS.flags.eventsCollapsed = false;
            SS.flags.activeEventId = evId;
            SS.flags.selectedEventId = evId;
            SS.flags.highlightEventId = evId;
          } catch (_) {}

          // On mobile the event tab must be visible before its card can scroll.
          // Leave the expanded chat only as part of this explicit navigation.
          try {
            if (UI.isMobilePanelMode?.()) {
              if ($("app")?.hasAttribute("data-chat-focus")) $("chatFocusToggle")?.click();
              UI.selectMobilePanel?.("events");
            }
          } catch (_) {}

          // Prefer explicit UI helpers if present
          try {
            if (typeof UI.openEventsPanel === "function") UI.openEventsPanel();
          } catch (_) {}

          try {
            if (typeof UI.selectEvent === "function") UI.selectEvent(evId);
            else if (typeof UI.setActiveEvent === "function") UI.setActiveEvent(evId);
          } catch (_) {}

          try {
            if (typeof UI.scrollToEvent === "function") UI.scrollToEvent(evId);
          } catch (_) {}

          // Ensure UI updates (avoid double-click feel)
          try {
            if (typeof UI.requestRenderAll === "function") UI.requestRenderAll();
            else if (typeof UI.renderAll === "function") UI.renderAll();
          } catch (_) {}
        }
      };

    return el;
  };

  UI.focusSignedChatCard = (card, selector) => {
    if (!card?.isConnected) return;
    if (UI.isMobilePanelMode?.() && !$("app")?.hasAttribute("data-chat-focus")) {
      $("chatFocusToggle")?.click();
    }
    window.requestAnimationFrame(() => {
      if (!card.isConnected) return;
      card.scrollIntoView({ block: "start" });
      const target = card.querySelector(selector) || card;
      target.focus({ preventScroll: true });
    });
  };

  // Keep live controls connected to the document, even while ordinary bubbles are
  // rebuilt. New messages go below the dispute. Never copy signed data into S.chat.
  function prepareChatRows(box, messages) {
    if (!box.children.length || !Array.from(box.children).some(row =>
      row.id === "socialBattlesBlock" || row.id === "socialSpectatorRoot")) {
      box.innerHTML = "";
      return node => box.appendChild(node);
    }
    const positions = new Map(messages.map((m, i) => [chatRowKey(m.id, m.speakerId), i + 1]));
    const pinned = [];
    let after = 0;
    for (const row of Array.from(box.children)) {
      if (row.id === "socialBattlesBlock" || row.id === "socialSpectatorRoot") {
        pinned.push({ row, after });
      } else {
        if (row.classList.contains("bubble")) {
          after = positions.get(chatRowKey(row.dataset.msgId, row.dataset.speakerId)) || 0;
        }
        row.remove();
      }
    }
    let next = 0;
    return (node, index) => {
      while (next < pinned.length && pinned[next].after <= index) next++;
      box.insertBefore(node, pinned[next]?.row || null);
    };
  }

  UI.renderChatSmart = () => {
    const box = $("chatLog");
    if (!box) return;
    const S = getS();
    S.chat = S.chat || [];

    if (UI.isLocalDuelPointerHeld?.()) {
      if (document.activeElement?.classList?.contains("localDraftPhraseEditor")) {
        appendMissingFocusedOrdinaryChatRows(box, S);
      }
      return;
    }

    const prevScrollTop = box.scrollTop;
    const prevScrollHeight = box.scrollHeight;

    const nearBottom = (box.scrollHeight - (box.scrollTop + box.clientHeight)) < 40;
    if (nearBottom) autoScroll = true;

    const focused = document.activeElement?.closest?.("#socialBattlesBlock, #socialSpectatorRoot");
    const offset = focused?.getBoundingClientRect().top;
    const restoredInlineHosts = restoreInlineNpcDuelHosts(S);
    const archivedOpen = new Set(Array.from(box.children).filter(row => row.dataset?.archivedOrdinaryDuel && row.open === true).map(row => row.dataset.archivedOrdinaryDuel));
    const insertRow = prepareChatRows(box, S.chat);
    const presentBattleIds = new Set((S.battles || []).map(b => String(b.id)));
    // Ordinary archived cards are historical presentation, never active battles.
    // Use the ordinary profile owner only; signed social mode never reads this archive.
    const archive = Game.OrdinaryHistory?.forState?.(S) || null;
    if (archive && typeof Game.Conflict?.readOrdinaryLocalDraftCardHistory === "function") {
      try {
        archive.capture(Game.Conflict.readOrdinaryLocalDraftCardHistory(), id => {
          const npc = S.players && S.players[id];
          return npc?.npc === true && npc.role === "crowd" ? npc.name : null;
        });
        const historical = archive.read();
        if (historical.kind === "history") for (const row of historical.rows) {
          if (!presentBattleIds.has(row.id)) {
            const card = archive.renderCard(row);
            card.open = archivedOpen.has(row.id);
            insertRow(card, 0);
          }
        }
        if (historical.kind === "history" && Array.isArray(historical.npcRows)) {
          const liveNpcIds = new Set(S.chat.filter(m=>m?.battleId&&m?.sourceTag==="npc_canonical_exchange").map(m=>String(m.battleId)));
          for (const row of historical.npcRows) if (!liveNpcIds.has(row.id)) {
            const card=archive.renderNpcRound(row);
            card.open=archivedOpen.has(row.id);
            insertRow(card,0);
          }
        }
      } catch (_) { /* Unavailable historical projection must not stop ordinary play. */ }
    }

    Game.OrdinaryTrophies?.refresh?.();
    for (const [id, item] of chatDuels) {
      if (!presentBattleIds.has(id)) {
        chatDuels.delete(id);
        continue;
      }
      // If the original bubble has aged out, keep the dispute above newer messages.
      if (!S.chat.some(row => row && String(row.id) === item.messageId && String(row.speakerId) === item.targetId)) {
        insertRow(item.host, 0);
      }
    }
    S.chat.forEach((m, index) => {
      const el = createChatBubbleElement(m, box);
      insertRow(el, index);
      for (const item of chatDuels.values()) {
        if (String(m.id) === item.messageId && String(m.speakerId) === item.targetId) insertRow(item.host, index);
      }
    });


    for (const [id, item] of chatDuels) {
      const duel = (S.battles || []).find(b => b && String(b.id) === id && b.localDraftExchange && b.finished && b.resolved);
      if (!duel) continue;
      const npc = S.players && S.players[item.targetId];
      const notice = document.createElement("a");
      notice.className = "inlineDuelNotice";
      const anchor = UI.localDraftDuelResultId?.(id) || item.host.id;
      notice.href = "#" + anchor;
      notice.textContent = "Спор завершён" + (npc?.name ? " (" + npc.name + ")" : "") + ". К итогу";
      notice.style.cssText = "display:block;padding:8px 4px";
      notice.onclick = event => {
        event.preventDefault();
        const spot = document.getElementById(anchor) || item.host;
        spot.scrollIntoView?.({block:"start"});
        spot.querySelector("h3")?.focus({preventScroll:true});
      };
      box.appendChild(notice);
    }
    Game.SocialBattles?.reattachChatCard?.(box);
    Game.SocialSpectator?.reattachChatCard?.(box);
    // A standalone restore must fill hosts before measuring final scroll height.
    // The ordinary full renderAll already follows chat with battles.
    if (restoredInlineHosts && !UI.__renderAllRunning && typeof UI.renderBattles === "function") {
      UI.renderBattles();
    }
    if (focused && box.contains(focused)) {
      box.scrollTop += focused.getBoundingClientRect().top - offset;
    } else if (autoScroll) {
      box.scrollTop = box.scrollHeight;
    } else {
      const newScrollHeight = box.scrollHeight;
      const delta = newScrollHeight - prevScrollHeight;
      box.scrollTop = prevScrollTop + Math.max(0, delta);
    }
  };

  const bindMentionInput = () => {
    const inp = $("chatInput");
    if (!inp || inp.__mentionBound) return;

    const updateMentionListFromInput = (forceOpen = false) => {
      const v = String(inp.value || "");
      const at = v.lastIndexOf("@");
      let q = "";
      if (at >= 0) {
        const afterAt = v.slice(at + 1);
        const ws = afterAt.search(/\s/);
        q = (ws >= 0) ? afterAt.slice(0, ws) : afterAt;
      } else {
        // If dropdown is open (user explicitly clicked/focused), filter by last word.
        const parts = v.trim().split(/\s+/).filter(Boolean);
        q = parts.length ? parts[parts.length - 1] : "";
      }
      mentionQuery = String(q || "");
      mentionIndex = 0;
      const items = filterMentionNames(mentionQuery);
      if (forceOpen || mentionOpen || at >= 0) renderMentionList(items);
    };

    inp.addEventListener("keydown", (e) => {
      if (mentionOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        const items = filterMentionNames(mentionQuery);
        if (!items.length) return;
        mentionIndex = (mentionIndex + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        renderMentionList(items);
        return;
      }
      if (e.key === "Enter" && (e.isComposing || e.keyCode === 229)) {
        // Let the IME commit its text, but keep the chat sender from consuming Enter.
        e.stopImmediatePropagation();
        return;
      }
      if (mentionOpen && e.key === "Enter") {
        e.preventDefault();
        const items = filterMentionNames(mentionQuery);
        if (items[mentionIndex]) {
          e.stopImmediatePropagation();
          applyMention(items[mentionIndex]);
          return;
        }
      }
      if (e.key === "Escape") {
        closeMention();
      }
    });

    inp.addEventListener("input", () => {
      // While dropdown is open (or user typed @), keep it updated.
      updateMentionListFromInput(false);
    });

    // Click/focus in input should show the list (even if query is empty).
    inp.addEventListener("focus", () => {
      updateMentionListFromInput(true);
    });
    inp.addEventListener("click", (e) => {
      // Don't let click-outside handler instantly close it.
      try { e.stopPropagation(); } catch (_) {}
      updateMentionListFromInput(true);
    });

    // Click outside to hide dropdown
    const handleClickOutside = (e) => {
      if (!mentionOpen) return;
      const mentionList = $("mentionList");
      if (!mentionList) return;
      if (!inp.contains(e.target) && !mentionList.contains(e.target)) {
        closeMention();
      }
    };
    document.addEventListener("click", handleClickOutside, true);

    inp.__mentionBound = true;
  };

  UI.sendChat = () => {
    const S = getS();
    S.chat = S.chat || [];
    if (!S.me || !S.me.name) return;

    const inp = $("chatInput");
    const txt = (inp ? (inp.value || "").trim() : "");
    if (!txt) return;
    if(Game.LightOnboardingUI?.handleReply?.(txt))return;

    if (inp) inp.value = "";
    // Remove trailing @ if present (user typed "hi @" and sent)
    const playerName = S.me.name;
    let sendText = txt.replace(/\s*@\s*$/, "").trim();
    const playerId = (S.me && S.me.id) ? S.me.id : "me";
    const playerMessageId = (Game && Game.Util && typeof Game.Util.safeId === "function")
      ? Game.Util.safeId()
      : `chat_${Date.now()}_${Math.floor(Math.random() * 9999)}`;
    const coreApi = (typeof window !== "undefined" && window.Core && typeof window.Core.handleNpcAutoReplyCore === "function")
      ? window.Core
      : null;
    let coreResult = null;
    if (coreApi) {
      try {
        coreResult = coreApi.handleNpcAutoReplyCore({
          playerMessageId,
          playerName,
          playerId,
          text: sendText,
        });
      } catch (_) {
        coreResult = null;
      }
    }
    const ownOrdinarySend = boundOrdinaryTextOwner(S) &&
      !S.chat.some(row => row?.id === playerMessageId);
    const playerMsg = UI.pushChat({
      id: playerMessageId,
      name: playerName,
      text: sendText,
      system: false,
      playerId,
      isMe: true,
      ...(ownOrdinarySend ? { speakerId: "me", sourceTag: OWN_ORDINARY_TEXT } : {})
    });
    if (playerMsg && Game.__A && typeof Game.__A.handleNpcAutoReply === "function") {
      try {
        Game.__A.handleNpcAutoReply({
          playerMessageId,
          text: sendText,
          playerId,
        }, { coreResult });
      } catch (_) {}
    }
    if (Game.__A && typeof Game.__A.handleBattleProvocationZeroPoints === "function") {
      try {
        Game.__A.handleBattleProvocationZeroPoints({
          senderId: playerId,
          text: sendText,
          channel: "chat"
        });
      } catch (_) {}
    }

    // Chat activity reward disabled: chat messages must not change points or show economy toasts.
    try {
      const now = Date.now();
      S.points = S.points || { lastChatRewardAt: 0 };
      S.points.lastChatRewardAt = now;
    } catch (_) {}
    // Capture the actual completed local send, including the existing
    // synchronous reaction/side effects. Later async messages remain normal
    // gameplay and are not asserted saved here. No retry/overwrite on failure.
    if (ownOrdinarySend && findEditableOwnText(S, playerMessageId) && boundOrdinaryPublicFeedForSave(S)) {
      try { Game.OrdinaryWorld.captureConfirmed(); } catch (_) {}
    }
  };

  // ---- System CTA: tie event bubble ----
  // Creates a system bubble bound to an events card via eventId.
  // Other modules (events/conflict) can call this to notify the chat.
  if (!UI.pushTieCtaToChat) {
    UI.pushTieCtaToChat = (eventId, extraText) => {
      const S = getS();
      S.chat = S.chat || [];

      const t = (Game.Data && typeof Game.Data.t === "function") ? Game.Data.t : (k) => String(k || "");
      const base = t("tie_chat_start");
      const call = t("tie_call_to_action");
      const tail = (call && call !== "tie_call_to_action")
        ? (" " + String(call).trim())
        : (extraText ? (" " + String(extraText).trim()) : "");

      // Always push through UI.pushChat to preserve eventId for click navigation.
      const msg = {
        name: "Система",
        text: (String(base || "") + tail).trim(),
        system: true,
        isSystem: true,
        eventId: eventId || null,
        action: "event"
      };

      if (typeof UI.pushChat === "function") {
        UI.pushChat(msg);
      } else {
        S.chat.push(msg);
      }

      try {
        if (typeof UI.requestRenderAll === "function") UI.requestRenderAll();
        else if (typeof UI.renderChatSmart === "function") UI.renderChatSmart();
        else if (typeof UI.renderAll === "function") UI.renderAll();
      } catch (_) {}
    };
  }

  // Expose helpers
  UI.nameWithInfText = nameWithInfText;

  // expose for other UI modules
  UI.renderChat = UI.renderChatSmart;

  // Bind mentions autocomplete on load/render
  setTimeout(bindMentionInput, 0);
})();
