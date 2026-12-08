// K2 spectator client (contracts/social-battle-spectator-v1.md, §7, §10).
// Renders public battles and supports one receipt-confirmed ballot, with no economy changes.
// Feature flag OFF by default: localStorage key "asynchronia.spectator.v1".
(function (root) {
  "use strict";

  const doc = root.document;
  const STORAGE_KEY = "asynchronia.spectator.v1";
  const POLL_MS = 10000;

  // Reuse K1 config for loopback/approved-origin check; require its own flag.
  function readConfig() {
    const k1 = root.Game && root.Game.SocialConfig ? root.Game.SocialConfig.read() : { enabled: false };
    if (!k1.enabled) return { enabled: false };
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

  function validBattleId(id) {
    return typeof id === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
  }

  function validDisplayedSides(names) {
    return !!names && ["A", "B"].every((side) =>
      typeof names[side] === "string" && names[side].trim().length > 0 && names[side].trim() !== "?"
    );
  }

  function validBallot(choice) {
    return choice === "A" || choice === "B";
  }

  function ballotNotRecorded(vote) {
    return vote.myBallot === null || vote.myBallot === undefined;
  }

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

    const vote = proj.vote;
    const voteStatus = voteUi.closed ? "closed" : vote?.status;
    if (vote || voteUi.closed) {
      const ballot = voteUi.confirmedBallot || vote?.myBallot;
      if ((voteStatus === "open" || voteStatus === "closed") && validBallot(ballot)) {
        const voter = ballot === "A" ? names.A : names.B;
        card.append(el("p", "sp-vote", "Твой голос учтён: за " + voter));
      } else if (voteStatus === "open") {
        card.append(el("p", "sp-vote", "Толпа решает"));
        const canVote = proj.phase === "revealed" &&
          vote.eligible === true &&
          ballotNotRecorded(vote) &&
          !voteUi.recoveryState &&
          validBattleId(proj.battleId) &&
          validDisplayedSides(names) &&
          typeof voteUi.castVote === "function" &&
          typeof voteUi.onVote === "function";
        if (canVote) {
          const actions = el("div", "sp-vote-actions");
          for (const side of ["A", "B"]) {
            const button = el("button", "sp-vote-button", "Поддержать " + names[side]);
            button.type = "button";
            button.disabled = voteUi.pending === true;
            button.setAttribute("data-vote-choice", side);
            button.addEventListener("click", () => voteUi.onVote(side, button));
            actions.append(button);
          }
          card.append(actions);
        }
        if (voteUi.recoveryState === "uncertain" && !voteUi.pending) {
          card.append(el("p", "sp-error", "Проверяем, был ли учтён голос."));
        }
      }
      if (voteStatus === "closed" && !proj.socialOutcome) {
        card.append(el("p", "sp-vote", "Голосование закрыто. Итог подводится."));
      } else if (voteStatus === "none" && proj.phase === "revealed" && !proj.recognizedOutcome) {
        card.append(el("p", "sp-vote sp-vote-awaiting", "Результат ожидается."));
      }
    }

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

  function createController({ api, mount, sessionId, apiOrigin, voteRecovery, closedVotes, isCurrent }) {
    let disposed = false;
    let timer = null;
    let expandedId = null;
    let pollGen = 0;
    const pendingVotes = new Set();

    const renderedProjections = new Map();

    function dispose() {
      disposed = true;
      pollGen++;
      pendingVotes.clear();
      if (timer) { clearTimeout(timer); timer = null; }
      api.dispose();
    }

    function current() {
      return !disposed && (!isCurrent || isCurrent());
    }

    async function sessionIsCurrent() {
      if (!current()) return false;
      try {
        const activeSession = await root.Game.SocialSession.getSession(apiOrigin);
        return current() && !!activeSession && activeSession.sessionId === sessionId;
      } catch (_) {
        return false;
      }
    }

    function withConfirmedBallot(proj) {
      const confirmed = voteRecovery.get(proj.battleId);
      if (validBallot(confirmed) && proj.vote && (proj.vote.status === "open" || proj.vote.status === "closed")) {
        return { ...proj, vote: { ...proj.vote, myBallot: confirmed } };
      }
      return proj;
    }

    async function poll() {
      const gen = pollGen;
      if (disposed) return;
      try {
        const result = await api.listPublicBattles();
        if (!current() || pollGen !== gen) return;
        render(result.battles || [], gen);
      } catch (_) {}
      if (current() && pollGen === gen) timer = setTimeout(poll, POLL_MS);
    }

    function render(list, gen) {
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
        item.addEventListener("click", () => {
          expandedId = expandedId === summary.battleId ? null : summary.battleId;
          pollGen++;
          if (timer) { clearTimeout(timer); timer = null; }
          poll();
        });
        mount.body.append(item);
        if (expandedId === summary.battleId) {
          const slot = el("div", "sp-card-slot");
          slot.setAttribute("data-for-battle-id", summary.battleId);
          mount.body.append(slot);
          loadCard(summary.battleId, slot, gen);
        }
      }
    }

    function optionsFor(proj, slot, gen) {
      const state = voteRecovery.get(proj.battleId);
      return {
        castVote: api.castVote,
        confirmedBallot: validBallot(state) ? state : undefined,
        pending: pendingVotes.has(proj.battleId),
        recoveryState: state,
        closed: closedVotes.has(proj.battleId),
        onVote: (choice, button) => submitVote(proj, slot, gen, choice, button)
      };
    }

    function currentSlotFor(battleId) {
      return Array.from(mount.body.children || []).find((node) =>
        node.getAttribute && node.getAttribute("data-for-battle-id") === battleId && node.isConnected
      ) || null;
    }

    function updateCard(proj, slot, gen) {
      if (!current() || !slot.isConnected || pollGen !== gen) return;
      renderedProjections.set(proj.battleId, proj);
      const displayProj = withConfirmedBallot(proj);
      slot.replaceChildren(renderCard(displayProj, optionsFor(displayProj, slot, gen)));
    }

    async function submitVote(proj, slot, gen, choice, button) {
      const battleId = proj.battleId;
      const vote = proj.vote;
      const names = proj.participantNames;
      if (pendingVotes.has(battleId) || !current() || !slot.isConnected || pollGen !== gen ||
          renderedProjections.get(battleId) !== proj ||
          !validBattleId(battleId) || proj.phase !== "revealed" || !vote ||
          vote.status !== "open" || vote.eligible !== true || !ballotNotRecorded(vote) ||
          voteRecovery.has(battleId) || closedVotes.has(battleId) || !validDisplayedSides(names) ||
          (choice !== "A" && choice !== "B") || typeof api.castVote !== "function") return;

      pendingVotes.add(battleId);
      if (button && button.parentNode) {
        for (const sibling of button.parentNode.children || []) sibling.disabled = true;
      }
      try {
        if (!await sessionIsCurrent() || voteRecovery.has(battleId) || closedVotes.has(battleId) || pollGen !== gen ||
            !slot.isConnected || renderedProjections.get(battleId) !== proj) return;
        // Claim before invoking the transport: a replacement controller for this
        // session cannot know whether an in-flight POST reached the server.
        voteRecovery.set(battleId, "uncertain");
        const receipt = await api.castVote(battleId, choice);
        if (!await sessionIsCurrent()) return;
        if (!receipt || receipt.choice !== choice || typeof receipt.replayed !== "boolean") {
          throw new Error("INVALID_VOTE_RECEIPT");
        }
        if (!validBallot(voteRecovery.get(battleId))) voteRecovery.set(battleId, choice);
        const currentSlot = currentSlotFor(battleId);
        const latest = renderedProjections.get(battleId);
        if (currentSlot && latest && latest.phase === "revealed" && latest.vote && latest.vote.status === "open") {
          updateCard({ ...latest, vote: { ...latest.vote, myBallot: choice } }, currentSlot, pollGen);
        } else if (currentSlot) {
          loadCard(battleId, currentSlot, pollGen);
        } else {
          updateCard({ ...proj, vote: { ...proj.vote, myBallot: choice } }, slot, gen);
        }
      } catch (_) {
        // Neither an error nor an absent ballot answers whether the POST committed.
      } finally {
        pendingVotes.delete(battleId);
      }

      if (current() && voteRecovery.get(battleId) === "uncertain") {
        pollGen++;
        if (timer) { clearTimeout(timer); timer = null; }
        await poll();
      } else if (current() && slot.isConnected && pollGen === gen) {
        updateCard(proj, slot, gen);
      }
    }

    async function loadCard(battleId, slot, gen) {
      try {
        const proj = await api.getBattle(battleId);
        if (!proj || proj.battleId !== battleId || !await sessionIsCurrent() || pollGen !== gen || !slot.isConnected) return;
        const vote = proj.vote;
        const state = voteRecovery.get(battleId);
        const closed = vote?.status === "closed" && (proj.phase === "revealed" || proj.phase === "final");
        if (closed) closedVotes.add(battleId);
        if (vote && !validBallot(state)) {
          if ((closed || (vote.status === "open" && proj.phase === "revealed")) && validBallot(vote.myBallot)) {
            voteRecovery.set(battleId, vote.myBallot);
          } else if (closed) {
            voteRecovery.set(battleId, "closed");
          }
        }
        updateCard(proj, slot, gen);
      } catch (_) {
        if (current() && pollGen === gen && slot.isConnected) {
          slot.replaceChildren(el("p", "sp-error", "Не удалось загрузить бой."));
        }
      }
    }

    return { dispose, start: poll };
  }

  function ensureMount() {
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
  // Keep unresolved votes through controller reboots and switching away and back.
  const recoveryBySession = new Map();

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
    const scope = JSON.stringify([config.apiOrigin, session.sessionId]);
    if (!recoveryBySession.has(scope)) recoveryBySession.set(scope, { voteRecovery: new Map(), closedVotes: new Set() });
    const ctrl = createController({ api, mount, sessionId: session.sessionId, apiOrigin: config.apiOrigin,
      ...recoveryBySession.get(scope), isCurrent: () => active === ctrl && seq === bootSeq });
    active = ctrl;
    await ctrl.start();
  }

  root.Game = root.Game || {};
  root.Game.SocialSpectator = { boot, getActive: () => active };
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", () => { boot(); });
  else boot();
})(window);
