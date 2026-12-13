// K2 read-only spectator client (contracts/social-battle-spectator-v1.md, §7, §10).
// Renders the server-authorized spectator ballot in the ordinary game.
// Non-published environments retain their separate local opt-in.
(function (root) {
  "use strict";

  const doc = root.document;
  const STORAGE_KEY = "asynchronia.spectator.v1";
  const POLL_MS = 10000;

  // Reuse the already approved gameplay origin. Production needs no second opt-in.
  function readConfig() {
    const k1 = root.Game && root.Game.SocialConfig ? root.Game.SocialConfig.read() : { enabled: false };
    if (!k1.enabled) return { enabled: false };
    if (root.Game.SocialConfig.isPublishedGame?.()) return { enabled: true, apiOrigin: k1.apiOrigin };
    let raw = null;
    try { raw = JSON.parse(root.localStorage.getItem(STORAGE_KEY) || "null"); } catch (_) { raw = null; }
    if (!raw || raw.enabled !== true) return { enabled: false };
    return { enabled: true, apiOrigin: k1.apiOrigin };
  }

  const el = (tag, cls, text) => {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  };

  const PHASE_LABEL = {
    waiting: "Идёт бой",
    revealed: "Результат ожидается",
    final: "Итог признан",
    expired: "Время вышло"
  };

  const OUTCOME_LABEL = (key, names) => ({
    A_WIN: "победа " + names.A,
    B_WIN: "победа " + names.B,
    DRAW: "ничья"
  })[key] || key;

  function renderCard(proj, voteUi = {}) {
    const names = proj.participantNames || { A: "?", B: "?" };
    const card = el("article", "sp-card");
    card.setAttribute("data-battle-id", proj.battleId);

    const head = el("div", "sp-card-head");
    head.append(el("span", "sp-names", names.A + " vs " + names.B));
    head.append(el("span", "sp-phase", PHASE_LABEL[proj.phase] || proj.phase));
    card.append(head);

    if (proj.phase === "expired") {
      card.append(el("p", "sp-status", "Время вышло. Бой не состоялся."));
      return card;
    }

    if (proj.phase === "waiting") {
      card.append(el("p", "sp-status sp-waiting", "Бой идёт. Реплики откроются после ходов обоих."));
      const grid = el("div", "sp-dialogue");
      for (const [name, channel] of [[names.A, "attack"], [names.B, "defense"], [names.B, "attack"], [names.A, "defense"]]) {
        const slot = el("div", "sp-slot");
        slot.append(el("span", "sp-slot-title", name + " · " + (channel === "attack" ? "Атака" : "Защита")));
        slot.append(el("div", "sp-plate sp-c-hidden", ""));
        grid.append(slot);
      }
      card.append(grid);
      return card;
    }

    // Revealed or final: dialogue with real colors and texts.
    if (proj.dialogue) {
      const grid = el("div", "sp-dialogue");
      // V5 chess order: A attack, B defense, B attack, A defense.
      const order = [
        [names.A, "A", "attack"],
        [names.B, "B", "defense"],
        [names.B, "B", "attack"],
        [names.A, "A", "defense"]
      ];
      for (const [name, side, channel] of order) {
        const d = proj.dialogue[side];
        const entry = d && d[channel];
        const slot = el("div", "sp-slot");
        slot.append(el("span", "sp-slot-title", name + " · " + (channel === "attack" ? "Атака" : "Защита")));
        const rawColor = entry && entry.color;
        const color = ["y", "o", "r", "k"].includes(rawColor) ? rawColor : "hidden";
        const text = entry && entry.text;
        slot.append(el("div", "sp-plate sp-c-" + color, text || ""));
        grid.append(slot);
      }
      card.append(grid);
    }

    if (proj.mechanicalOutcome) {
      card.append(el("p", "sp-mechanical", "Механически: " + OUTCOME_LABEL(proj.mechanicalOutcome, names)));
    }

    // Vote line. Eligibility and open state are always server-provided.
    const v = proj.vote;
    if (v) {
      const receipt = voteUi.receipt;
      if (receipt && (receipt.choice === "A" || receipt.choice === "B")) {
        const voter = receipt.choice === "A" ? names.A : names.B;
        card.append(el("p", "sp-vote sp-vote-confirmed", "Твой голос учтён: за " + voter));
      } else if (v.status === "open" && v.myBallot) {
        const voter = v.myBallot === "A" ? names.A : names.B;
        card.append(el("p", "sp-vote", "Твой голос учтён: за " + voter));
      } else if (v.status === "open" && voteUi.unknown) {
        card.append(el("p", "sp-vote sp-vote-unknown", "Не удалось подтвердить отправку. Обнови карточку позже."));
      } else if (v.status === "open" && voteUi.pendingChoice) {
        card.append(el("p", "sp-vote sp-vote-pending", "Отправляем голос…"));
      } else if (v.status === "open") {
        card.append(el("p", "sp-vote", "Толпа решает"));
      } else if (v.status === "closed" && !proj.socialOutcome) {
        card.append(el("p", "sp-vote", "Голосование закрыто. Итог подводится."));
      } else if (v.status === "none" && proj.phase === "revealed" && !proj.recognizedOutcome) {
        card.append(el("p", "sp-vote sp-vote-awaiting", "Результат ожидается."));
      }

      if (proj.phase === "revealed" && v.status === "open" && v.eligible === true && !v.myBallot && !voteUi.receipt) {
        for (const [choice, name] of [["A", names.A], ["B", names.B]]) {
          const button = el("button", "sp-vote-button", "Голосовать за " + name);
          button.type = "button";
          button.setAttribute("data-vote-choice", choice);
          button.disabled = Boolean(voteUi.pendingChoice || voteUi.unknown);
          button.addEventListener("click", () => {
            if (typeof voteUi.onVote === "function") voteUi.onVote(choice);
          });
          card.append(button);
        }
      }
    }

    // Final outcomes.
    if (proj.phase === "final") {
      if ((proj.socialOutcome === "A_SUPPORT" || proj.socialOutcome === "B_SUPPORT") && proj.recognizedOutcome) {
        const supporter = proj.socialOutcome === "A_SUPPORT" ? names.A : names.B;
        const scoreText = proj.finalScore ? " · " + proj.finalScore.A + ":" + proj.finalScore.B : "";
        card.append(el("p", "sp-vote", "Толпа поддержала " + supporter + scoreText));
        card.append(el("p", "sp-recognized", "Признанный итог: " + OUTCOME_LABEL(proj.recognizedOutcome, names)));
      } else if (proj.recognizedOutcome) {
        card.append(el("p", "sp-recognized", "Признанный итог: " + OUTCOME_LABEL(proj.recognizedOutcome, names)));
      }
      if (proj.narrative) card.append(el("p", "sp-narrative", proj.narrative));
    }

    return card;
  }

  function createController({ api, mount }) {
    let disposed = false;
    let timer = null;
    let expandedId = null;
    let pollGen = 0; // incremented to invalidate in-flight polls on click or dispose
    const pendingVotes = new Map();
    const confirmedVotes = new Map();
    const unknownVotes = new Set();
    const shownCards = new Map();

    function repaintCard(battleId, proj, slot) {
      if (disposed || !slot.isConnected) return;
      shownCards.set(battleId, { proj, slot });
      slot.replaceChildren(renderCard(proj, {
        pendingChoice: pendingVotes.get(battleId) || null,
        receipt: confirmedVotes.get(battleId) || null,
        unknown: unknownVotes.has(battleId),
        onVote: choice => submitVote(battleId, proj, choice, slot)
      }));
    }

    async function submitVote(battleId, proj, choice, slot) {
      const vote = proj.vote;
      if (disposed || !slot.isConnected || proj.phase !== "revealed" ||
          pendingVotes.has(battleId) || confirmedVotes.has(battleId) || unknownVotes.has(battleId)) return;
      if (!vote || vote.status !== "open" || vote.eligible !== true || vote.myBallot) return;
      if (choice !== "A" && choice !== "B") return;

      pendingVotes.set(battleId, choice);
      repaintCard(battleId, proj, slot);
      try {
        if (typeof api.castVote !== "function") throw new Error("castVote unavailable");
        const receipt = await api.castVote(battleId, choice);
        if (!receipt || receipt.choice !== choice || typeof receipt.replayed !== "boolean") {
          throw new Error("invalid vote receipt");
        }
        if (disposed) return;
        confirmedVotes.set(battleId, receipt);
        unknownVotes.delete(battleId);
      } catch (_) {
        if (!disposed) unknownVotes.add(battleId);
      } finally {
        pendingVotes.delete(battleId);
        const shown = shownCards.get(battleId);
        if (shown) repaintCard(battleId, shown.proj, shown.slot);
      }
    }

    function dispose() {
      disposed = true;
      pollGen++;
      if (timer) { clearTimeout(timer); timer = null; }
      api.dispose();
    }

    async function poll() {
      const gen = pollGen;
      if (disposed) return;
      try {
        const result = await api.listPublicBattles();
        if (disposed || pollGen !== gen) return; // stale: a newer poll was started
        if (mount.inline) renderChatBattle(result.battles || [], result.chatResult);
        else render(result.battles || []);
      } catch (_) {}
      if (!disposed && pollGen === gen) timer = setTimeout(poll, POLL_MS);
    }

    function renderChatBattle(list, finalResult) {
      const ids = [...new Set(list.filter(item => item?.phase === "revealed"
        && typeof item.battleId === "string"
        && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(item.battleId))
        .map(item => item.battleId))];
      shownCards.clear();
      mount.body.replaceChildren();
      if (ids.length === 0) {
        const r = finalResult;
        if (r && typeof r.winnerName === "string" && r.winnerName.trim() &&
            Number.isSafeInteger(r.winnerVotes) && Number.isSafeInteger(r.otherVotes) &&
            r.winnerVotes > r.otherVotes && r.otherVotes >= 0) {
          const card = el("article", "sp-card");
          card.append(el("p", "sp-recognized",
            r.winnerName + " победил · " + r.winnerVotes + ":" + r.otherVotes));
          card.append(el("p", "sp-status", "Голосование завершено"));
          mount.body.append(card);
        }
        return;
      }
      if (ids.length !== 1) return;
      const slot = el("div", "sp-card-slot");
      mount.body.append(slot);
      loadCard(ids[0], slot);
    }

    function render(list) {
      shownCards.clear();
      mount.body.replaceChildren();
      if (!list.length) {
        mount.body.append(el("p", "sp-empty", "Публичных боёв пока нет."));
        return;
      }
      for (const summary of list) {
        const names = summary.participantNames || { A: "?", B: "?" };
        const item = el("div", "sp-item");
        item.setAttribute("data-battle-id", summary.battleId);
        item.append(el("span", "sp-item-names", names.A + " vs " + names.B));
        item.append(el("span", "sp-item-phase", PHASE_LABEL[summary.phase] || summary.phase));
        item.addEventListener("click", () => { expandedId = expandedId === summary.battleId ? null : summary.battleId; pollGen++; if (timer) { clearTimeout(timer); timer = null; } poll(); });
        mount.body.append(item);
        if (expandedId === summary.battleId) {
          const slot = el("div", "sp-card-slot");
          slot.setAttribute("data-for-battle-id", summary.battleId);
          mount.body.append(slot);
          loadCard(summary.battleId, slot);
        }
      }
    }

    async function loadCard(battleId, slot) {
      try {
        const proj = await api.getBattle(battleId);
        if (!proj || proj.battleId !== battleId) return;
        if (!disposed && slot.isConnected) repaintCard(battleId, proj, slot);
      } catch (_) {
        if (slot.isConnected) slot.replaceChildren(el("p", "sp-error", "Не удалось загрузить бой."));
      }
    }

    return { dispose, start: poll };
  }

  let chatVoteHost = null;

  function reattachChatCard(chat) {
    if (chatVoteHost && chat && chatVoteHost.parentNode !== chat) chat.append(chatVoteHost);
  }

  function ensureMount() {
    const chat = doc.getElementById("chatLog");
    if (chat) {
      if (!chatVoteHost) {
        chatVoteHost = el("div", "sp-chat-vote");
        chatVoteHost.id = "socialSpectatorRoot";
      }
      reattachChatCard(chat);
      return { body: chatVoteHost, inline: true };
    }
    let block = doc.getElementById("socialSpectatorBlock");
    if (block) return { block, body: block.querySelector(".sp-root") };
    const anchor = doc.getElementById("socialBattlesBlock") || doc.getElementById("battlesBlock");
    if (!anchor || !anchor.parentNode) return null;
    block = el("div", "block panel sp-block");
    block.id = "socialSpectatorBlock";
    const header = el("div", "blockHeader panelHeader");
    header.append(el("span", "battleTitleText", "Бои в городе"));
    const body = el("div", "blockBody panelBody scroll sp-root");
    body.id = "socialSpectatorRoot";
    block.append(header, body);
    anchor.parentNode.insertBefore(block, anchor.nextSibling);
    return { block, body };
  }

  let active = null;
  let bootSeq = 0;
  let listening = false;

  async function boot() {
    const config = readConfig();
    if (!config.enabled) {
      bootSeq++; // invalidate any pending enabled boot before this return
      if (active) { active.dispose(); active = null; }
      const existingBody = doc.getElementById("socialSpectatorRoot");
      if (existingBody) existingBody.replaceChildren(); // synchronous DOM clear
      return;
    }
    const mount = ensureMount();
    if (!mount) return;
    if (!listening && root.Game.SocialSession && root.Game.SocialSession.SESSION_EVENT) {
      listening = true;
      root.addEventListener(root.Game.SocialSession.SESSION_EVENT, () => { boot(); });
    }
    const seq = ++bootSeq;
    if (active) { active.dispose(); active = null; }
    mount.body.replaceChildren(); // synchronous clear: prevents stale account data from persisting during session lookup
    const session = await root.Game.SocialSession.getSession(config.apiOrigin).catch(() => null);
    if (seq !== bootSeq) return;
    if (!session) {
      mount.body.replaceChildren(el("p", "sp-empty", "Бои в городе доступны после входа по приглашению."));
      return;
    }
    const api = root.Game.SocialApi.create({ apiOrigin: config.apiOrigin, sessionId: session.sessionId });
    const ctrl = createController({ api, mount });
    active = ctrl;
    await ctrl.start();
  }

  root.Game = root.Game || {};
  root.Game.SocialSpectator = { boot, reattachChatCard, getActive: () => active };
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", () => { boot(); });
  else boot();
})(window);
