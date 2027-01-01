// K1 participant views live in the ordinary chat. Other panels only link here.
// Outcomes and identity come exclusively from the server.
// All player/server text is written with textContent.
(function (root) {
  "use strict";

  const doc = root.document;
  const POLL_MS = 3000;
  const LIST_POLL_MS = 10000;
  const MAX_TEXT = 280;
  // Smallest signed request budget supported by the rankless pilot.
  // Include both choices, IDs, JSON escaping and UTF-8 expansion.
  const MAX_PILOT_COMMIT_BYTES = 512;
  const DRAFT_PREFIX = "asynchronia.socialBattles.draft.";

  const ATTACK_TYPES = [["N", "Наезд"], ["P", "Предъява"], ["T", "Подкол"]];
  const DEFENSE_TYPES = [["S", "Спокойная защита"], ["C", "Обычная защита"], ["G", "Агрессивная защита"]];
  const TYPE_LABEL = Object.fromEntries([...ATTACK_TYPES, ...DEFENSE_TYPES]);
  const COLOR_LABEL = { y: "Жёлтый", o: "Оранжевый", r: "Красный", k: "Чёрный" };
  const ERROR_TEXT = {
    NETWORK_ERROR: "Нет связи с сервером. Попробуй ещё раз.",
    COLOR_NOT_ALLOWED: "Этот цвет тебе пока недоступен.",
    COMMIT_IMMUTABLE: "Ход уже подтверждён.",
    COMMIT_REJECTED: "Сервер не принял ход. Проверь статус спора.",
    BATTLE_EXPIRED: "Время на ход вышло.",
    MOVE_TOO_LARGE: "Ход не отправлен. Выбери другие готовые реплики.",
    NOT_FOUND: "Бой не найден.",
    INVALID_INPUT: "Ход не принят: проверь выбор.",
    IDEMPOTENCY_CONFLICT: "Этот запрос уже был отправлен с другими данными. Попробуй ещё раз.",
    RESERVATION_CONFLICT: "У тебя или у соперника уже идёт бой. Дождись его окончания.",
    UNAUTHORIZED: "Сессия недействительна. Войди заново.",
    INVALID_PROJECTION: "Ответ боя неполный. Обнови список боёв."
  };

  const el = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  };
  const button = (label, onClick, className) => {
    const b = el("button", className || "", label);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  };
  function localPlayButton() {
    const config = root.Game?.SocialConfig;
    if (config?.canOpenLocalPlay?.() !== true) return null;
    return button("Обычная игра", (event) => {
      event.stopPropagation();
      config.openLocalPlay();
    }, "btn sb-local-play");
  }
  function recognizedOutcomeLabel(view, names) {
    if (view.phase !== "final" || view.socialOutcome === "PENDING") return null;
    const outcome = view.recognizedOutcome;
    if (outcome === "DRAW") return "Признанный итог: ничья";
    if (outcome !== "A_WIN" && outcome !== "B_WIN") return null;
    const winnerSide = outcome[0];
    const winnerName = winnerSide === view.selfSide ? (names.self || "Ты") : (names.opponent || "Соперник");
    return "Признанный победитель: " + winnerName;
  }
  const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

  function isCompleteReveal(view, battleId) {
    if (!isRecord(view) || view.battleId !== battleId || !Number.isInteger(view.version) ||
        view.version < 0 || view.schemaVersion !== 1 || view.rulesVersion !== "tactical_v1" ||
        !Number.isInteger(view.deadlineAt) || !["revealed", "final"].includes(view.phase) || view.revealed !== true ||
        !["A", "B"].includes(view.selfSide) ||
        view.selfCommitted !== true || view.opponentCommitted !== true ||
        Object.prototype.hasOwnProperty.call(view, "readyTextOffers")) return false;
    if (!isRecord(view.participants) || typeof view.participants.self !== "string" ||
        typeof view.participants.opponent !== "string" ||
        !isRecord(view.participantNames) || typeof view.participantNames.self !== "string" ||
        typeof view.participantNames.opponent !== "string" ||
        !isRecord(view.selections) || !isRecord(view.selections.A) || !isRecord(view.selections.B) ||
        !isRecord(view.committedTexts) || !isRecord(view.resolution)) return false;
    for (const side of ["A", "B"]) {
      const choice = view.selections[side];
      if (!isRecord(view.committedTexts[side]) ||
          !ATTACK_TYPES.some(([type]) => type === choice.attackType) ||
          !DEFENSE_TYPES.some(([type]) => type === choice.defenseType) ||
          !Object.hasOwn(COLOR_LABEL, choice.attackColor) || !Object.hasOwn(COLOR_LABEL, choice.defenseColor) ||
          typeof view.resolution["hit" + side] !== "boolean") return false;
      for (const channel of ["attack", "defense"]) {
        const text = view.committedTexts[side][channel];
        if (!isRecord(text) || typeof text.text !== "string") return false;
      }
    }
    const noVote = view.socialVoteTrigger === "NONE" && view.socialOutcome === "NONE";
    return ["A_WIN", "B_WIN", "DRAW"].includes(view.mechanicalOutcome) &&
      ["A_SUPPORT", "B_SUPPORT", "PENDING", "NONE"].includes(view.socialOutcome) &&
      ["A_WIN", "B_WIN", "DRAW", "PENDING"].includes(view.recognizedOutcome) &&
      ["NONE", "DRAW", "AUTHORED_TEXT", "BOTH"].includes(view.socialVoteTrigger) &&
      (view.phase !== "final" || !noVote || view.recognizedOutcome === view.mechanicalOutcome);
  }
  function isParticipantView(view, id, actor) {
    if (!isRecord(view) || view.battleId !== id || !Number.isSafeInteger(view.version) ||
        view.version < 0 || !["A", "B"].includes(view.selfSide) ||
        !actor || view.participants?.self !== actor || !view.participants.opponent ||
        view.participants.opponent === actor) return false;
    if (view.phase === "revealed" || view.phase === "final") return isCompleteReveal(view, id);
    return ["created", "waiting", "committed", "expired"].includes(view.phase) &&
      view.revealed === false && typeof view.selfCommitted === "boolean" &&
      typeof view.opponentCommitted === "boolean" && !view.committedTexts && !view.selections &&
      !view.resolution && !view.mechanicalOutcome;
  }

  const uuid = () => (root.crypto && root.crypto.randomUUID) ? root.crypto.randomUUID()
    : Array.from(root.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

  // ---------- drafts: own side only, this tab only, removed after commit ----------
  // A draft belongs to one (API origin, actor, side, battle). Drafts of any other account or API
  // are purged as soon as the current actor is known, so switching accounts in one tab never
  // shows or sends another account's draft.
  const draftScopePrefix = (scope) => DRAFT_PREFIX + encodeURIComponent(scope.apiOrigin) + "|" + encodeURIComponent(scope.actorId) + "|";
  const draftKey = (scope, side, battleId) => draftScopePrefix(scope) + side + "|" + battleId;
  function loadDraft(scope, side, battleId) {
    try {
      const draft = JSON.parse(root.sessionStorage.getItem(draftKey(scope, side, battleId)) || "null");
      if (!draft || draft.apiOrigin !== scope.apiOrigin || draft.actorId !== scope.actorId ||
          draft.side !== side || draft.battleId !== battleId) return null;
      return draft;
    } catch (_) { return null; }
  }
  function saveDraft(scope, side, battleId, draft) {
    Object.assign(draft, { apiOrigin: scope.apiOrigin, actorId: scope.actorId, side, battleId });
    try { root.sessionStorage.setItem(draftKey(scope, side, battleId), JSON.stringify(draft)); } catch (_) {}
  }
  function dropDraft(scope, side, battleId) {
    try { root.sessionStorage.removeItem(draftKey(scope, side, battleId)); } catch (_) {}
  }
  function purgeForeignDrafts(scope) {
    try {
      const keep = scope ? draftScopePrefix(scope) : null;
      for (let i = root.sessionStorage.length - 1; i >= 0; i--) {
        const key = root.sessionStorage.key(i);
        if (key && key.startsWith(DRAFT_PREFIX) && (!keep || !key.startsWith(keep))) root.sessionStorage.removeItem(key);
      }
    } catch (_) {}
  }

  function offersFor(view, channel, type) {
    const all = (view.readyTextOffers && Array.isArray(view.readyTextOffers.offers)) ? view.readyTextOffers.offers : [];
    const forChannel = all.filter((o) => o.channel === channel);
    const typed = forChannel.filter((o) => o.tacticType === type);
    // Older catalogs have no tactic type: cycle every phrase of the channel.
    return typed.length ? typed : forChannel.filter((o) => !o.tacticType);
  }

  function freshSlot(view, channel, type, color) {
    const offer = offersFor(view, channel, type)[0] || null;
    return { type, color, offerId: offer ? offer.offerId : null, text: offer ? offer.text : "" };
  }

  function initialDraft(view, me) {
    const color = (me.allowedColors && me.allowedColors[0]) || "y";
    return { attack: freshSlot(view, "attack", "P", color), defense: freshSlot(view, "defense", "S", color) };
  }

  function selectedOffer(view, channel, slot) {
    return offersFor(view, channel, slot.type).find(o => o.offerId === slot.offerId);
  }

  function validDraft(draft, view, me) {
    if (!draft || !draft.attack || !draft.defense) return false;
    for (const [channel, types] of [["attack", ATTACK_TYPES], ["defense", DEFENSE_TYPES]]) {
      const slot = draft[channel];
      if (!types.some(([id]) => id === slot.type)) return false;
      if (!(me.allowedColors || []).includes(slot.color)) return false;
      if (!selectedOffer(view, channel, slot)) return false;
      if (typeof slot.text !== "string" || !slot.text.trim() || slot.text.length > MAX_TEXT) return false;
    }
    return true;
  }

  // ---------- inline WYSIWYG editor on the plate itself (Tactical V1 §17 V9) ----------
  function makeEditablePlate(plate, getText, onSave, onEditingChange) {
    let editing = false;
    let original = "";
    let cancelBtn = null;
    const finish = (save) => {
      if (!editing) return;
      editing = false;
      doc.removeEventListener("pointerdown", outside, true);
      const value = plate.textContent.replace(/\s+/g, " ").trim();
      plate.removeAttribute("contenteditable");
      plate.classList.remove("is-editing");
      if (cancelBtn) { cancelBtn.remove(); cancelBtn = null; }
      if (save && value && value.length <= MAX_TEXT && value !== original) {
        plate.textContent = value;
        onSave(value);
      }
      else plate.textContent = original; // empty, too long or cancelled → previous text
      onEditingChange(false);
    };
    const outside = (event) => {
      if (event.target === plate || plate.contains(event.target) || event.target === cancelBtn) return;
      finish(true);
    };
    plate.addEventListener("click", () => {
      if (editing || !plate.isConnected) return;
      editing = true;
      original = getText();
      onEditingChange(true, () => finish(false));
      plate.setAttribute("contenteditable", "plaintext-only");
      if (plate.contentEditable !== "plaintext-only") plate.setAttribute("contenteditable", "true");
      plate.classList.add("is-editing");
      cancelBtn = button("✕", (e) => { e.stopPropagation(); finish(false); }, "sb-cancel-edit");
      // WebKit can blur the plate with a null relatedTarget before a button click.
      cancelBtn.addEventListener("pointerdown", event => event.preventDefault());
      cancelBtn.setAttribute("aria-label", "Отменить правку");
      plate.after(cancelBtn);
      doc.addEventListener("pointerdown", outside, true);
      plate.focus();
      const range = doc.createRange();
      range.selectNodeContents(plate);
      range.collapse(false);
      const sel = root.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    });
    plate.addEventListener("keydown", (event) => {
      if (!editing && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        plate.click();
        return;
      }
      if (!editing) return;
      if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); finish(true); }
      else if (event.key === "Escape") { event.preventDefault(); finish(false); }
    });
    plate.addEventListener("focusout", event => {
      if (event.relatedTarget !== cancelBtn) finish(true);
    });
    plate.addEventListener("paste", (event) => {
      if (!editing) return;
      event.preventDefault();
      const text = (event.clipboardData && event.clipboardData.getData("text/plain")) || "";
      doc.execCommand("insertText", false, text.replace(/\s+/g, " "));
    });
    plate.setAttribute("role", "textbox");
    plate.setAttribute("aria-label", "Реплика, нажми чтобы изменить");
    plate.tabIndex = 0;
  }

  // ---------- controller ----------
  const DISPOSED = Object.freeze({ code: "DISPOSED" });
  const ACCESS_REVOKED = Object.freeze({ code: "ACCESS_REVOKED" });

  function createController({ api: rawApi, mount, apiOrigin, sessionId, npcInitiative=false }) {
    // After dispose() ignore late responses and never write a previous account's drafts.
    let disposed = false;
    let accessRevoked = false;
    const api = Object.fromEntries(Object.keys(rawApi).filter((name) => name !== "dispose").map((name) => [name, (...args) => {
      if (disposed) return Promise.reject(DISPOSED);
      if (accessRevoked) return Promise.reject(ACCESS_REVOKED);
      return rawApi[name](...args).then(
        (value) => {
          if (disposed) throw DISPOSED;
          if (accessRevoked) throw ACCESS_REVOKED;
          return value;
        },
        (error) => { throw disposed ? DISPOSED : (accessRevoked ? ACCESS_REVOKED : error); });
    }]));
    const state = {
      me: null, players: [], battles: [], awaiting: 0,
      views: new Map(), expanded: null, error: null, editing: 0, busy: new Set(), pendingCreate: null,
      selectedOpponent: null, creating: false
    };
    let npcInitiativeTimer = null;
    let npcInitiativePending = false;
    let npcInitiativeRecovery = null; // one known post-commit operation, current mount only
    let pollTimer = null;
    let listTimer = null;
    const scope = () => ({ apiOrigin, actorId: state.me.actorId });
    let listGeneration = 0;
    let playerListGeneration = 0;
    let initialOpen = true;
    let lastPaint = null;
    let lastView = null;
    let lastCard = null;
    let cancelEdit = null;
    let starting = false;
    let pollingList = false;
    const requests = new Map();
    // Draft ordinary product response extension. The current me record is the
    // only client progress view; no local wallet or second economy/cache owner.
    let ownsOrdinaryProgress = false;
    let ownProgressDirty = false;
    let ownProgressRequest = null;
    let ownProgressPresentation = null;
    let ownPresentationLoading = null;
    const ownSource = { source: "social-own-progress-draft", read: () =>
      ownProgressPresentation ? ownProgressPresentation("server-owned", state.me?.ordinaryProgress) : {kind:"canonical_unavailable"} };
    const ordinaryOwned = me => me?.ordinaryProgressMode === "server-owned" && me.ranklessFirstBattle !== true;
    function redrawOwnProgress(){ root.Game?.UI?.requestRenderAll?.(); }
    function installOwnProgress(me){
      if (!ordinaryOwned(me)) return;
      ownsOrdinaryProgress = true;
      root.Game.OrdinaryProgressMode = "server-owned";
      root.Game.OrdinaryProgressTopbar = ownSource;
      redrawOwnProgress();
      if (!ownPresentationLoading) ownPresentationLoading = import("../ui/ordinary-progress-topbar.local.mjs")
        .then(module => {
          ownProgressPresentation = module.ordinaryTopbarPresentation;
          if (!disposed && root.Game.OrdinaryProgressTopbar === ownSource) {
            if (ownSource.read().kind !== "canonical") ownProgressDirty = true;
            redrawOwnProgress();
          }
        })
        .catch(async () => {
          if (disposed || accessRevoked || root.Game.OrdinaryProgressTopbar !== ownSource) return;
          redrawOwnProgress();
          const entry = root.Game?.OrdinaryGameplayEntry;
          if (!entry?.blocked?.() || !entry.acceptsSession?.(sessionId) ||
              !ordinaryOwned(state.me) || state.me?.actorId !== me.actorId) return;
          const session = await root.Game.SocialSession.getSession(apiOrigin).catch(() => null);
          if (disposed || accessRevoked || root.Game.OrdinaryProgressTopbar !== ownSource ||
              !ordinaryOwned(state.me) || state.me?.actorId !== me.actorId || session?.sessionId !== sessionId) return;
          entry.notifyOwnPresentationFailure?.(sessionId, ownSource);
        });
    }
    function acceptOwnProfile(me){
      const wasOwn = ownsOrdinaryProgress && state.me?.actorId === me?.actorId;
      state.me = me;
      if (ordinaryOwned(me)) {
        ownProgressDirty = me.ordinaryProgress?.kind !== "available";
        installOwnProgress(me); return;
      }
      if (wasOwn) {
        // A successful but incomplete refresh of this established ordinary
        // profile is not evidence that local ownership has returned.
        state.me = {...me, ordinaryProgress:{kind:"unavailable"}};
        ownProgressDirty = true;
        redrawOwnProgress(); return;
      }
      if (root.Game.OrdinaryProgressTopbar?.source === "social-own-progress-draft") {
        delete root.Game.OrdinaryProgressTopbar;
        root.Game.OrdinaryProgressMode = "ordinary-local";
        redrawOwnProgress();
      }
      ownsOrdinaryProgress = false;
    }
    function refreshOrdinaryOwnProgress(){
      if (!ownsOrdinaryProgress || !ownProgressDirty || disposed || accessRevoked || ownProgressRequest) return;
      ownProgressDirty = false;
      const ownActor = state.me.actorId;
      state.me = {...state.me, ordinaryProgress:{kind:"unavailable"}};
      redrawOwnProgress();
      ownProgressRequest = api.me().then(me => {
        if (disposed || accessRevoked || root.Game.OrdinaryProgressTopbar !== ownSource || state.me?.actorId !== ownActor) return;
        // Another confirmed terminal arrived during this read. Its result may
        // be absent from this response; keep unavailable until the next
        // existing refresh obtains the newest ordinary snapshot.
        if (ownProgressDirty) return;
        if (ordinaryOwned(me) && me.actorId === ownActor) {
          state.me = {...state.me, ordinaryProgress:me.ordinaryProgress};
          ownProgressDirty = ownProgressDirty || me.ordinaryProgress?.kind !== "available" ||
            (ownProgressPresentation && ownSource.read().kind !== "canonical");
        } else { ownProgressDirty = true; }
        redrawOwnProgress();
      }).catch(() => {
        if (!disposed && !accessRevoked && root.Game.OrdinaryProgressTopbar === ownSource && state.me?.actorId === ownActor) {
          ownProgressDirty = true; redrawOwnProgress();
        }
      }).finally(() => { ownProgressRequest = null; });
    }
    const drafts = new Map(); // Safari may deny sessionStorage. Never fall back to shared storage.
    const load = (view) => {
      // An open editor can outlive its view when the other player commits.
      // Keep the restored object shared by the editor, save and commit.
      if (!drafts.has(view.battleId)) {
        const stored = loadDraft(scope(), view.selfSide, view.battleId);
        if (stored) drafts.set(view.battleId, stored);
      }
      return drafts.get(view.battleId);
    };
    const save = (view, draft) => {
      const current = state.views.get(view.battleId);
      if (disposed || accessRevoked || !current || current.selfCommitted || current.revealed ||
          current.phase === "expired" || current.selfSide !== view.selfSide ||
          (current !== view && drafts.get(view.battleId) !== draft)) return;
      drafts.set(view.battleId, draft);
      saveDraft(scope(), view.selfSide, view.battleId, draft);
    };
    function forgetDraft(view) {
      drafts.delete(view.battleId);
      dropDraft(scope(), view.selfSide, view.battleId);
    }
    // Any change to the draft starts a new command: the previous commandId may only be retried
    // with exactly the payload it was first sent with (K1 §4.2).
    const touch = (view, draft) => {
      if (disposed || accessRevoked || state.busy.has(view.battleId)) return;
      delete draft.commandId;
      save(view, draft);
    };

    const clearProtectedState = ({ purgeSavedDrafts = true } = {}) => {
      root.clearTimeout(npcInitiativeTimer);
      accessRevoked = true;
      requests.clear();
      drafts.clear();
      cancelEdit?.();
      cancelEdit = null;
      lastView = lastCard = lastPaint = null;
      state.me = null;
      state.players = [];
      state.battles = [];
      state.awaiting = 0;
      state.views.clear();
      state.expanded = null;
      state.selectedOpponent = null;
      state.error = null;
      state.editing = 0;
      state.busy.clear();
      state.pendingCreate = null;
      root.clearInterval(pollTimer);
      root.clearInterval(listTimer);
      pollTimer = null;
      listTimer = null;
      if (purgeSavedDrafts) purgeForeignDrafts(null);
    };

    const setError = (error) => {
      if (disposed || accessRevoked || error === DISPOSED || error === ACCESS_REVOKED) return;
      if (error && (error.code === "UNAUTHORIZED" || error.status === 401 || error.status === 403)) clearProtectedState();
      state.error = error ? (ERROR_TEXT[error.code] || "Не удалось обновить спор. Попробуй ещё раз.") : null;
    };

    async function refreshList() {
      const generation = ++listGeneration;
      const data = await api.listBattles();
      if (generation !== listGeneration || disposed || accessRevoked) return false;
      if (!Array.isArray(data?.battles)) throw { code: "INVALID_PROJECTION" };
      const items = new Map();
      for (const item of data.battles) {
        if (typeof item?.battleId === "string" && item.battleId && !items.has(item.battleId)) {
          items.set(item.battleId, item);
        }
      }
      for (const { battleId } of state.battles) {
        if (items.has(battleId)) continue;
        const old = state.views.get(battleId);
        if (old) forgetDraft(old);
        if (state.expanded === battleId) cancelEdit?.();
        state.views.delete(battleId);
        requests.delete(battleId);
      }
      state.battles = Array.from(items.values());
      state.awaiting = Number(data.awaitingMyAction) || 0;
      if (state.expanded && !items.has(state.expanded)) {
        state.expanded = null;
        initialOpen = true;
      }
      if (initialOpen && items.size) {
        const first = state.battles.find((b) => b.awaitingMyAction) || state.battles[0];
        state.expanded = first.battleId;
        initialOpen = false;
      }
      return true;
    }

    function refreshBattle(battleId) {
      // Slow connections may span multiple ticks. Share one read until a
      // commit, removal or change of session invalidates this specific card.
      if (requests.has(battleId)) return requests.get(battleId);
      const request = api.getBattle(battleId).then(view => {
        if (disposed || accessRevoked || requests.get(battleId) !== request) return null;
        return applyView(battleId, view);
      }, error => {
        if (error?.code === "NOT_FOUND" && requests.get(battleId) === request) {
          const old = state.views.get(battleId);
          if (old) forgetDraft(old);
          if (state.expanded === battleId) cancelEdit?.();
          state.views.delete(battleId);
          state.battles = state.battles.filter((summary) => summary.battleId !== battleId);
          if (state.expanded === battleId) state.expanded = null;
        }
        throw error;
      }).finally(() => {
        if (requests.get(battleId) === request) requests.delete(battleId);
      });
      requests.set(battleId, request);
      return request;
    }

    function applyView(battleId, view) {
      const previous = state.views.get(battleId);
      // Recognition is a separate record. Its arrival does not increment the battle version.
      // Once recognized, a completed result is immutable.
      if (!isParticipantView(view, battleId, state.me.actorId)) {
        if (previous?.phase === "final" && view?.battleId === battleId &&
            view?.participants?.self === state.me.actorId) return previous;
        if (state.expanded === battleId) cancelEdit?.();
        state.views.delete(battleId);
        throw { code: "INVALID_PROJECTION" };
      }
      if (previous && (view.version < previous.version || previous.phase === "expired")) return previous;
      if (previous?.selfCommitted && !view.selfCommitted) return previous;
      const canResolvePendingFinal = previous?.phase === "final" &&
        ["A_SUPPORT", "B_SUPPORT"].includes(previous.socialOutcome) &&
        previous.recognizedOutcome === "PENDING" &&
        view.phase === "final" && view.socialOutcome === previous.socialOutcome &&
        view.recognizedOutcome !== "PENDING" &&
        view.mechanicalOutcome === previous.mechanicalOutcome &&
        view.selfSide === previous.selfSide &&
        view.participants?.self === previous.participants?.self &&
        view.participants?.opponent === previous.participants?.opponent;
      if (previous?.phase === "final" &&
          (view.phase !== "final" || (previous.socialOutcome !== "PENDING" && !canResolvePendingFinal))) return previous;
      if (previous?.revealed && (!view.revealed || previous.mechanicalOutcome !== view.mechanicalOutcome)) return previous;
      if (view.selfCommitted || view.phase === "expired") {
        if (state.expanded === battleId) cancelEdit?.();
        forgetDraft(view);
      }
      if (previous && previous.version === view.version && previous.phase === view.phase &&
          previous.socialOutcome === view.socialOutcome && previous.recognizedOutcome === view.recognizedOutcome &&
          previous.readyTextOffers?.catalogVersion === view.readyTextOffers?.catalogVersion) return previous;
      state.views.set(battleId, view);
      if (ownsOrdinaryProgress && view.phase === "final" &&
          ["A_WIN","B_WIN","DRAW"].includes(view.recognizedOutcome) &&
          !(previous?.phase === "final" && ["A_WIN","B_WIN","DRAW"].includes(previous.recognizedOutcome))) {
        ownProgressDirty = true;
        refreshOrdinaryOwnProgress();
      }
      return view;
    }

    async function refreshAll(actionError = null) {
      const before = state.expanded;
      try {
        if (!await refreshList()) return;
        if (state.expanded) await refreshBattle(state.expanded);
        if (disposed) return;
        if (accessRevoked) throw ACCESS_REVOKED;
        setError(actionError);
      } catch (error) {
        setError(error);
      }
      render(before !== state.expanded);
      // Existing ordinary refresh loop retries a failed own-profile read; no
      // second polling timer or requests in legacy/rankless mode.
      refreshOrdinaryOwnProgress();
    }

    async function refreshPlayers() {
      const generation = ++playerListGeneration;
      let players;
      try { players = await api.players(); }
      catch (error) {
        if (generation !== playerListGeneration || disposed || accessRevoked) return false;
        throw error;
      }
      if (generation !== playerListGeneration || disposed || accessRevoked) return false;
      state.players = Array.isArray(players.players) ? players.players : [];
      if (ordinaryOwned(state.me) && state.selectedOpponent && !state.players.some(p => p.actorId === state.selectedOpponent)) {
        state.selectedOpponent = null;
      }
      return true;
    }

    function scheduleOrdinaryNpcInitiative(){
      root.clearTimeout(npcInitiativeTimer);
      if(!npcInitiative||disposed||accessRevoked||!ordinaryOwned(state.me))return;
      const currentActor=actorId=>typeof actorId==="string"&&actorId.length>0&&!disposed&&!accessRevoked&&ordinaryOwned(state.me)&&state.me.actorId===actorId&&
        root.Game.OrdinaryGameplayEntry?.acceptsSession?.(sessionId);
      const validCreated=result=>result?.kind==="created"&&typeof result.battleId==="string"&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(result.battleId)&&typeof result.replayed==="boolean"&&Object.keys(result).length===3;
      const validSkipped=result=>result?.kind==="skipped"&&Object.keys(result).length===1;
      const canDispatch=actorId=>currentActor(actorId)&&!doc.hidden&&!state.editing&&!state.creating;
      async function recoverKnown(pending){
        if(pending.used||!canDispatch(pending.actorId))return null;
        pending.used=true; // no repeated retry or new UUID if recovery is inconclusive
        const result=await api.requestOrdinaryNpcInitiative(pending.id,pending.mode);
        if(currentActor(pending.actorId)&&validCreated(result)&&result.replayed===true){
          npcInitiativeRecovery=null;return result;
        }
        return null;
      }
      npcInitiativeTimer=root.setTimeout(async()=>{
        try{
          const actorId=state.me?.actorId;
          const active=state.battles.some(b=>!["final","expired"].includes(state.views.get(b.battleId)?.phase||b.phase));
          if(!canDispatch(actorId)||npcInitiativePending||(!npcInitiativeRecovery&&active))return;
          if(npcInitiativeRecovery&&(npcInitiativeRecovery.actorId!==actorId||npcInitiativeRecovery.used))return;
          npcInitiativePending=true;
          let result;
          if(npcInitiativeRecovery)result=await recoverKnown(npcInitiativeRecovery);
          else {
            const id=uuid();
            try{result=await api.requestOrdinaryNpcInitiative(id);
              if(currentActor(actorId)&&!validSkipped(result)&&!validCreated(result))
                npcInitiativeRecovery={id,actorId,used:true};
            }
            catch(error){
              // Only the server's typed post-commit/ready failure proves an existing receipt.
              // Never retry a generic 503 or a lost response by creating another operation.
              if(!currentActor(actorId))throw error;
              const mode=error?.status===503?(error?.code==="NPC_PREPARATION_PENDING"?true:error?.code==="NPC_CATALOG_PENDING"?"catalog":null):null;
              if(mode===null){
                if(error?.code==="NETWORK_ERROR"||error?.code==="NPC_INITIATIVE_UNKNOWN"||error?.status>=500)npcInitiativeRecovery={id,actorId,used:true};
                throw error;
              }
              npcInitiativeRecovery={id,actorId,mode,used:false};
              result=await recoverKnown(npcInitiativeRecovery);
            }
          }
          if(!currentActor(actorId))return;
          if(validCreated(result)){
            state.expanded=result.battleId;await refreshAll();await refreshPlayers();render();
          }
        }catch(error){if(error?.status===401||error?.status===403)setError(error);}
        finally{npcInitiativePending=false;scheduleOrdinaryNpcInitiative();}
      },25000+Math.floor(Math.random()*30001));
    }
    async function start() {
      if (disposed || accessRevoked || starting) return;
      starting = true;
      ++playerListGeneration;
      root.clearInterval(listTimer);
      root.clearInterval(pollTimer);
      try {
        const me = await api.me();
        if (disposed || accessRevoked) return;
        if(root.Game?.OrdinaryGameplayEntry?.blocked?.()&&!ordinaryOwned(me)){
          root.Game.OrdinaryProgressMode="server-owned";
          root.Game.UI?.renderOrdinaryEntryUnavailable?.();
          mount.body.replaceChildren(el("p","sb-empty","Сетевой профиль недоступен."));
          return;
        }
        acceptOwnProfile(me);
        purgeForeignDrafts(scope());
        if (!await refreshPlayers()) return;
      } catch (error) {
        // A signed spectator may have no fighter profile. K2 has its own admission.
        if (error?.code === "PLAYER_PROFILE_UNAVAILABLE" && !state.me) return;
        setError(error);
        render();
        if (!disposed && !accessRevoked) {
          listTimer = root.setInterval(() => { if (!doc.hidden) start(); }, LIST_POLL_MS);
        }
        return;
      } finally {
        starting = false;
      }
      await refreshAll();
      if (disposed || accessRevoked) return;
      scheduleOrdinaryNpcInitiative();
      pollTimer = root.setInterval(pollExpanded, POLL_MS);
      listTimer = root.setInterval(async () => {
        if (pollingList || state.editing || doc.hidden) return;
        pollingList = true;
        try {
          await refreshAll();
          if (ordinaryOwned(state.me) && !starting && !disposed && !accessRevoked && !state.editing) {
            try { if (await refreshPlayers()) render(); } catch (error) { setError(error); render(); }
          }
        } finally { pollingList = false; }
      }, LIST_POLL_MS);
    }

    function unavailablePilotVote(view) {
      return state.me?.ranklessFirstBattle && view?.socialOutcome === "PENDING" &&
        ["AUTHORED_TEXT", "BOTH"].includes(view.socialVoteTrigger);
    }

    // The signed directory can withdraw a turn before the stored battle
    // reaches expired. Keep the draft until an authoritative terminal view.
    function turnUnavailable(view) {
      return state.me?.ranklessFirstBattle && view && !view.selfCommitted &&
        ["created", "waiting"].includes(view.phase) && state.battles.some(item =>
          item.battleId === view.battleId && item.awaitingMyAction === false);
    }

    async function pollExpanded() {
      if (doc.hidden || !state.expanded || state.busy.has(state.expanded) || requests.has(state.expanded)) return;
      const view = state.views.get(state.expanded);
      if (view?.phase === "expired" || unavailablePilotVote(view) ||
          (view?.phase === "final" && view.socialOutcome !== "PENDING" && view.recognizedOutcome !== "PENDING")) return;
      try {
        const next = await refreshBattle(state.expanded);
        if (next && next !== view) {
          render();
          if (await refreshList()) render();
        }
      } catch (error) {
        if (error?.code !== "NETWORK_ERROR") { setError(error); render(); }
        /* Other transient errors retry on the next tick. */
      }
    }

    async function challenge(opponentActorId) {
      if (disposed || accessRevoked || !opponentActorId || state.creating) return;
      state.creating = true;
      render();
      if (!state.pendingCreate || state.pendingCreate.opponentActorId !== opponentActorId) {
        state.pendingCreate = { opponentActorId, clientOperationId: uuid() };
      }
      try {
        const res = await api.createBattle(opponentActorId, state.pendingCreate.clientOperationId);
        if (disposed || accessRevoked) return;
        state.pendingCreate = null;
        state.creating = false;
        if (state.me.ranklessFirstBattle) state.players = [];
        initialOpen = false;
        state.expanded = res.battleId;
        // Successful ordinary initiation may have charged the confirmed entry fee.
        // Refresh from the existing canonical progress source, never the local wallet.
        if (ownsOrdinaryProgress && ordinaryOwned(state.me)) ownProgressDirty = true;
        await refreshAll();
        focusCard();
      } catch (error) {
        state.creating = false;
        if (error && error.code === "IDEMPOTENCY_CONFLICT") state.pendingCreate = null;
        setError(error);
        render();
      }
    }

    // Two simultaneous confirmations can race on the same battle version.
    // Retry only the original command, once, after a signed opponent-only transition.
    async function canRetryMove(error, view, draft, commandId) {
      if (error?.code !== "COMMIT_REJECTED" || error.status !== 409 || !state.me?.ranklessFirstBattle ||
          view.phase !== "created" || view.opponentCommitted || !await refreshList()) return false;
      const id = view.battleId;
      if (!state.battles.some(b => b.battleId === id && b.awaitingMyAction === true)) return false;
      const next = await refreshBattle(id);
      if (!next || disposed || accessRevoked || state.views.get(id) !== next ||
          next.version !== view.version + 1 || next.phase !== "waiting" ||
          next.selfCommitted || !next.opponentCommitted || next.selfSide !== view.selfSide ||
          next.participants.opponent !== view.participants.opponent || next.deadlineAt !== view.deadlineAt ||
          !state.battles.some(b => b.battleId === id && b.version === next.version && b.awaitingMyAction === true) ||
          load(next) !== draft || draft.commandId !== commandId || !validDraft(draft, next, state.me)) return false;
      return ["attack", "defense"].every(key => selectedOffer(next, key, draft[key]).text === draft[key].text);
    }

    async function commit(battleId) {
      const view = state.views.get(battleId);
      const draft = view ? load(view) : null;
      if (!view || view.selfCommitted || view.revealed || view.phase === "expired" || turnUnavailable(view) ||
          !validDraft(draft, view, state.me) || state.busy.has(battleId)) return;
      const commandId = draft.commandId || uuid();
      const textIntent = {};
      for (const channel of ["attack", "defense"]) {
        const slot = draft[channel];
        const offer = selectedOffer(view, channel, slot);
        textIntent[channel] = { offerId: slot.offerId };
        if (offer.text !== slot.text) {
          // The signed pilot currently admits and recognizes only DRAW ballots.
          // Recheck even for restored drafts and stale buttons.
          if (state.me.ranklessFirstBattle) return;
          textIntent[channel].finalText = slot.text;
        }
      }
      const selection = {
        attackColor: draft.attack.color, defenseColor: draft.defense.color,
        attackType: draft.attack.type, defenseType: draft.defense.type, role: state.me.role
      };
      if (state.me.ranklessFirstBattle &&
          new TextEncoder().encode(JSON.stringify({ commandId, selection, textIntent })).byteLength > MAX_PILOT_COMMIT_BYTES) {
        setError({ code: "MOVE_TOO_LARGE" });
        render();
        mount.body.querySelector(".sb-error")?.scrollIntoView?.({ block: "nearest" });
        return;
      }
      state.busy.add(battleId);
      draft.commandId = commandId;
      save(view, draft);
      render();
      let failure = null;
      try {
        const send = () => api.commit(battleId, commandId, selection, textIntent);
        let receipt;
        try { receipt = await send(); }
        catch (error) {
          if (!await canRetryMove(error, view, draft, commandId)) throw error;
          receipt = await send();
        }
        if (disposed || accessRevoked) return;
        // The commit response is a participant view too. A subsequent list read can
        // fail or arrive late. Never reopen the editor for an acknowledged move.
        const next = receipt?.view;
        if (typeof receipt?.replayed !== "boolean" || !isParticipantView(next, battleId, state.me.actorId) ||
            next.selfSide !== view.selfSide || next.participants.opponent !== view.participants.opponent ||
            !(receipt.code === "TIMED_OUT" && next.phase === "expired" ||
              ["COMMITTED", "ALREADY_COMMITTED"].includes(receipt.code) && next.selfCommitted)) {
          throw { code: "INVALID_PROJECTION" };
        }
        if (state.views.has(battleId)) {
          requests.delete(battleId);
          applyView(battleId, next);
          setError(null);
          render();
        }
      } catch (error) {
        failure = error;
        setError(error);
      }
      state.busy.delete(battleId);
      if (!disposed && !accessRevoked) await refreshAll(failure);
      else render();
    }

    // ---------- rendering ----------
    function render(moveToEnd = false, force = false) {
      if (disposed || state.editing) return;
      const expandedView = state.views.get(state.expanded);
      const paint = JSON.stringify([state.battles, state.awaiting, state.expanded, state.error,
        state.creating, [...state.busy], state.players]);
      // Background polling must not close a select, steal focus or collapse the analysis.
      if (!force && lastPaint === paint && lastView === expandedView) return;
      // On a narrow screen the four lines can fill the chat. Follow a new
      // result only if the reader was at the end before the card grew.
      const chat = mount.chat;
      const followResult = chat && expandedView?.revealed && expandedView !== lastView &&
        (moveToEnd || lastView?.battleId === expandedView.battleId) &&
        chat.scrollHeight - chat.scrollTop - chat.clientHeight < 40;
      lastView = expandedView;
      lastPaint = paint;
      lastCard = null;
      mount.body.replaceChildren();
      mount.links?.replaceChildren();
      mount.links?.setAttribute("aria-label", "Споры в чате. Ждут хода: " + state.awaiting);
      if(mount.ordinaryCounter)mount.ordinaryCounter.textContent="Ваш ход: "+state.awaiting;
      if (state.error) {
        const error = el("p", "sb-error", state.error);
        error.setAttribute("role", "alert");
        mount.body.append(error);
        if (accessRevoked) {
          const local = localPlayButton();
          if (local) mount.body.append(local);
        }
      }
      if (state.me) {
        if (state.players.length || !state.battles.length || (ordinaryOwned(state.me) && state.battles.every(summary => ["final", "expired"].includes(state.views.get(summary.battleId)?.phase || summary.phase)))) mount.body.append(renderChallenge());
        for (const summary of state.battles) {
          const card = renderCard(summary);
          if (state.expanded === summary.battleId) lastCard = card;
          mount.body.append(card);
          if (mount.links) {
            const link = button("Показать в чате", () => openCard(summary.battleId, true), "sb-jump");
            const phase = state.views.get(summary.battleId)?.phase || summary.phase;
            const row = el("div", ["final", "expired"].includes(phase) ? "sb-link" : "sb-link sb-active");
            if(mount.ordinaryCounter)row.dataset.battleId=summary.battleId;
            row.append(el("span", "", (summary.opponentName || "Соперник") + " · " + statusOf(summary)), link);
            mount.links.append(row);
          }
        }
      }
      if (moveToEnd && mount.chat && state.battles.length &&
          !(mount.ordinaryCounter && mount.block.closest("#ordinaryNetworkPublicChat"))) mount.chat.append(mount.block);
      root.Game.UI?.updateMobileCounters?.();
      root.Game.SocialSpectator?.syncResult?.();
      if (followResult) chat.scrollTop = chat.scrollHeight;
    }

    function focusCard() {
      if (!lastCard || !mount.chat || disposed) return;
      if(mount.ordinaryCounter){
        lastCard.scrollIntoView({block:"nearest"});
        const head=lastCard.querySelector(".sb-card-head");head?.focus({preventScroll:true});return;
      }
      root.Game.UI?.focusSignedChatCard?.(lastCard, ".sb-card-head");
    }

    async function openCard(id, jump) {
      if (disposed || accessRevoked || !state.battles.some(item => item.battleId === id)) return;
      const expand = jump || state.expanded !== id;
      state.expanded = expand ? id : null;
      initialOpen = false;
      render();
      if (expand) {
        try { await refreshBattle(id); } catch (error) { setError(error); }
        render();
        if (jump && state.expanded === id) focusCard();
      }
    }

    function renderChallenge() {
      const row = el("div", "sb-challenge");
      const select = el("select", "sb-opponent");
      select.setAttribute("aria-label", "Соперник");
      select.append(new Option(state.players.length ? "Кого вызвать?" : "Пока нет соперников", ""));
      for (const p of state.players) select.append(new Option(p.displayName, p.actorId));
      select.value = state.selectedOpponent || "";
      select.addEventListener("change", () => { state.selectedOpponent = select.value; });
      const go = button(state.creating ? "Вызываем…" : "Вызвать", () => challenge(select.value), "sb-challenge-btn");
      select.disabled = go.disabled = state.creating || !state.players.length;
      row.append(select, go);
      if (ordinaryOwned(state.me) && !state.players.length && state.battles.length) {
        row.append(el("small", "sb-cooldown-hint", "Список обновляется сам. Повторный вызов того же игрока — не раньше чем через 3 минуты после прошлого вызова."));
      }
      return row;
    }

    function outcomeForMe(outcome, selfSide) {
      if (outcome === "DRAW") return "Ничья";
      if (outcome === "A_WIN" || outcome === "B_WIN") return outcome[0] === selfSide ? "Победа" : "Поражение";
      return "Ожидается";
    }

    function statusOf(summary) {
      const view = state.views.get(summary.battleId);
      if (unavailablePilotVote(view)) return "Голосование недоступно";
      if (turnUnavailable(view)) return "Ход недоступен";
      if (view?.phase === "final" || view?.phase === "expired") return phaseText(view.phase);
      if (view?.socialOutcome === "PENDING") return "Голосование";
      if (view?.selfCommitted && !view.revealed) return "Ход принят";
      return summary.awaitingMyAction ? "Твой ход" : phaseText(summary.phase);
    }

    function renderCard(summary) {
      const id = summary.battleId;
      const view = state.views.get(id);
      const card = el("article", "sb-card");
      card.dataset.battleId = id;
      const expanded = state.expanded === id;
      // Keep the saved, recognized outcome readable when a result card is collapsed.
      const status = (!expanded && view && recognizedOutcomeLabel(view, view.participantNames || {})) ||
        statusOf(summary);
      const head = button((expanded ? "▾ " : "▸ ") + (view?.npcInitiated===true||summary.npcInitiated===true?"Входящий спор · ":"Спор · ") + (summary.opponentName || "Соперник") + " · " + status,
        () => openCard(id, false), "sb-card-head");
      head.setAttribute("aria-expanded", String(expanded));
      card.append(head);
      if (!expanded || !view) return card; // collapsed or waiting for the signed projection
      card.append(renderBattleBody(view));
      return card;
    }

    function phaseText(phase) {
      return { created: "Ждём ходы", waiting: "Ждём соперника", committed: "Раскрываем",
        revealed: "Раскрыт", final: "Завершён", expired: "Время вышло" }[phase] || "";
    }

    function renderBattleBody(view) {
      const body = el("section", "sb-body");
      const self = view.selfSide;
      const rival = self === "A" ? "B" : "A";
      const names = view.participantNames || {};
      if (view.phase === "expired") {
        body.append(el("p", "sb-status", "Время на ход вышло. Бой завершён без победителя."));
        return body;
      }
      if (turnUnavailable(view)) {
        body.append(el("p", "sb-status", "Сервер не принимает ход. Ждём обновления статуса спора."));
        return body;
      }
      const draftable = !view.revealed && !view.selfCommitted;
      let draft = null;
      let restore = null;
      if (draftable) {
        draft = load(view);
        const valid = validDraft(draft, view, state.me);
        if (state.me.ranklessFirstBattle && typeof draft?.attack?.text === "string" &&
            typeof draft?.defense?.text === "string" && (!valid ||
            ["attack", "defense"].some(key => selectedOffer(view, key, draft[key]).text !== draft[key].text))) {
          // Never silently replace or submit an author's previous draft.
          restore = button("Вернуть готовые реплики", () => {
            if (disposed || accessRevoked || turnUnavailable(view) || state.busy.has(view.battleId) ||
                state.views.get(view.battleId) !== view || load(view) !== draft) return;
            if (valid) {
              draft.attack.text = selectedOffer(view, "attack", draft.attack).text;
              draft.defense.text = selectedOffer(view, "defense", draft.defense).text;
            }
            touch(view, valid ? draft : initialDraft(view, state.me));
            render(false, true);
          }, "sb-restore");
        } else if (!valid) {
          draft = initialDraft(view, state.me);
          save(view, draft);
        }
      }
      const grid = el("div", "sb-dialogue");
      const slots = view.npcInitiated===true ? [[rival, "attack", "right"], [self, "defense", "left"], [self, "attack", "left"], [rival, "defense", "right"]] : [[self, "attack", "left"], [rival, "defense", "right"], [rival, "attack", "right"], [self, "defense", "left"]];
      for (const [side, channel, dir] of slots) {
        const who = side === self ? (names.self || "Ты") : (names.opponent || "Соперник");
        grid.append(renderSlot(view, side === self, channel, dir, who, draft, side, !!restore));
      }
      body.append(grid);
      if (view.revealed) body.append(renderResult(view, names));
      else if (view.selfCommitted) body.append(el("p", "sb-status", view.opponentCommitted
        ? "Оба хода подтверждены. Ждём результат." : "Твой ход подтверждён. Ждём ход соперника."));
      else if (restore) {
        body.append(el("p", "sb-status", "В черновике есть свои слова. В сетевом бою пока можно отправлять только готовые реплики."), restore);
      }
      else {
        const busy = state.busy.has(view.battleId);
        const ready = button(busy ? "Отправляем…" : "Готово", () => commit(view.battleId), "sb-commit");
        ready.disabled = busy || !validDraft(draft, view, state.me);
        body.append(ready);
      }
      return body;
    }

    function renderSlot(view, isSelf, channel, dir, who, draft, side, restoring) {
      const slot = el("div", "sb-slot sb-" + dir);
      slot.append(el("div", "sb-slot-title", view.revealed ? who : who + " · " + (channel === "attack" ? "Атака" : "Защита")));
      if (view.revealed) {
        // A selected tactic colour is not a verified fighter level. The current
        // rankless pilot deliberately supplies no level for either participant.
        slot.append(el("div", "sb-plate", view.committedTexts[side][channel].text));
        return slot;
      }
      if (!isSelf) {
        slot.append(el("div", "sb-plate sb-c-hidden", "Скрыто до раскрытия"));
        return slot;
      }
      if (!draft) { // own side already committed: own choice stays visible to me only
        slot.append(el("div", "sb-plate sb-c-hidden", "Ход подтверждён"));
        return slot;
      }
      const d = draft[channel];
      if (restoring) {
        slot.append(el("div", "sb-plate", d.text));
        return slot;
      }
      const tools = el("div", "sb-tools");
      const typeSelect = el("select", "sb-type-select");
      typeSelect.setAttribute("aria-label", channel === "attack" ? "Тип атаки" : "Тип защиты");
      for (const [id, label] of (channel === "attack" ? ATTACK_TYPES : DEFENSE_TYPES)) typeSelect.append(new Option(label, id));
      typeSelect.value = d.type;
      typeSelect.addEventListener("change", () => {
        draft[channel] = freshSlot(view, channel, typeSelect.value, d.color);
        touch(view, draft); render(false, true);
      });
      const colorSelect = el("select", "sb-color-select");
      colorSelect.setAttribute("aria-label", "Цвет реплики");
      for (const c of state.me.allowedColors || []) colorSelect.append(new Option(COLOR_LABEL[c] || c, c));
      colorSelect.value = d.color;
      colorSelect.addEventListener("change", () => { d.color = colorSelect.value; touch(view, draft); render(false, true); });
      const rotate = button("↻", () => {
        const options = offersFor(view, channel, d.type);
        if (!options.length) return;
        const at = options.findIndex((o) => o.offerId === d.offerId);
        const next = options[(at + 1) % options.length];
        d.offerId = next.offerId; d.text = next.text;
        touch(view, draft); render(false, true);
      }, "sb-rotate");
      rotate.setAttribute("aria-label", "Другая готовая фраза");
      typeSelect.disabled = colorSelect.disabled = rotate.disabled = state.busy.has(view.battleId);
      tools.append(typeSelect);
      if (!state.me.ranklessFirstBattle) tools.append(colorSelect);
      if (offersFor(view, channel, d.type).length > 1) tools.append(rotate);
      slot.append(tools);
      const plateRow = el("div", "sb-plate-row");
      const editable = !state.me.ranklessFirstBattle && !state.busy.has(view.battleId);
      const plate = el("div", editable ? "sb-plate sb-own sb-editable" : "sb-plate sb-own", d.text);
      if (editable) makeEditablePlate(plate, () => d.text, (value) => { d.text = value; touch(view, draft); },
        // No re-render when editing ends: the plate already shows the saved text, and replacing
        // the DOM here would swallow the click that closed the editor (e.g. on «Готово»).
        (on, cancel) => {
          cancelEdit = on ? cancel : null;
          if (!disposed && !accessRevoked) state.editing += on ? 1 : -1;
        });
      plateRow.append(plate);
      slot.append(plateRow);
      return slot;
    }

    // Explore a single different choice only after the server has revealed both
    // sides. This read-only explanation never supplies a result, vote or command.
    function alternative(view) {
      const resolver = root.Game.TacticalCombatV1;
      const self = view.selfSide;
      const win = self + "_WIN";
      if (!resolver || view.mechanicalOutcome === win) return "";
      const choices = view.selections;
      let draw = "";
      for (const [field, types] of [["attackType", ATTACK_TYPES], ["defenseType", DEFENSE_TYPES]]) {
        for (const [type, label] of types) {
          if (type === choices[self][field]) continue;
          const changed = { ...choices, [self]: { ...choices[self], [field]: type } };
          const result = resolver.resolve(changed.A, changed.B, view.rulesVersion);
          if (!result.ok) continue;
          const change = "Если заменить «" + TYPE_LABEL[choices[self][field]] + "» на «" + label +
            "» и оставить остальные решения прежними, ";
          if (result.mechanicalOutcome === win) return change + "ты бы выиграл по ходам.";
          if (view.mechanicalOutcome !== "DRAW" && result.mechanicalOutcome === "DRAW") {
            draw = change + "по ходам была бы ничья.";
          }
        }
      }
      return draw;
    }

    function renderResult(view, names) {
      const box = el("section", "sb-result");
      const outcome = el("p", "sb-mechanical", "Механический итог: ");
      outcome.append(el("strong", "sb-outcome", outcomeForMe(view.mechanicalOutcome, view.selfSide)));
      box.append(outcome);
      const r = view.resolution || {};
      const self = view.selfSide;
      const rival = self === "A" ? "B" : "A";
      const details = el("div", "sb-details");
      details.hidden = true;
      const special = {
        BLACK_ATTACK_BREAKS_NON_BLACK_GUARD: "чёрная атака пробивает любую нечёрную защиту",
        BLACK_GUARD_STOPS_NON_BLACK_ATTACK: "чёрная защита держит любую нечёрную атаку",
        COLOR_GAP_STOPS_ATTACK: "защита выше на два уровня"
      };
      for (const [side, target, author] of [[self, rival, names.self || "Ты"], [rival, self, names.opponent || "Соперник"]]) {
        const attack = TYPE_LABEL[view.selections[side].attackType];
        const defense = TYPE_LABEL[view.selections[target].defenseType];
        const hit = r["hit" + side];
        const pressure = r["pressure" + side];
        const guard = r["defense" + target];
        let why = special[r.explanation?.["hitReason" + side]];
        if (!why && Number.isFinite(pressure) && Number.isFinite(guard)) {
          why = "давление " + pressure + (hit ? " выше защиты " : " не выше защиты ") + guard;
        }
        details.append(el("p", "", author + " · " + attack + " против «" + defense + "». " +
          (hit ? "Пробитие" : "Защита устояла") + (why ? " - " + why : "") + "."));
      }
      if (r.hitA && r.hitB) details.append(el("p", "", "При двух пробитиях решает давление. Если оно равно, выходит ничья."));
      details.append(el("p", "", "Наезд даёт +1 к давлению и -1 к своей защите. Предъява без поправок. " +
        "Подкол даёт -1 к давлению и ещё +3 против агрессивной защиты."));
      details.append(el("p", "", "Спокойная защита даёт +2 к защите и -1 к давлению. Обычная без поправок. " +
        "Агрессивная даёт -2 к защите и +1 к давлению."));
      const suggestion = alternative(view);
      if (suggestion) details.append(el("p", "sb-alternative", suggestion));
      const why = button("Разбор спора", () => {
        details.hidden = !details.hidden;
        why.setAttribute("aria-expanded", String(!details.hidden));
      }, "sb-why");
      why.setAttribute("aria-expanded", "false");
      const recognizedLabel = recognizedOutcomeLabel(view, names);
      if (recognizedLabel) {
        if (view.socialOutcome === "A_SUPPORT" || view.socialOutcome === "B_SUPPORT") {
          const supported = view.socialOutcome[0] === self ? names.self : names.opponent;
          box.append(el("p", "sb-support", "Голосование поддержало: " + supported));
        } else if (view.socialOutcome === "NONE" && view.socialVoteTrigger === "NONE") {
          box.append(el("p", "sb-support", "Голосования не было."));
        }
        box.append(el("h3", "sb-recognized-outcome", recognizedLabel));
      } else if (state.me.ranklessFirstBattle && view.socialOutcome === "NONE" &&
                 view.socialVoteTrigger === "NONE" && view.recognizedOutcome === "PENDING") {
        box.append(el("p", "sb-support", "Голосование не требуется. Итог ещё не подтверждён."));
      } else if (unavailablePilotVote(view)) {
        box.append(el("p", "sb-social", "Итог голосования по изменённым репликам пока недоступен."));
      } else if (view.socialOutcome === "PENDING" || ["DRAW", "AUTHORED_TEXT", "BOTH"].includes(view.socialVoteTrigger)) {
        box.append(el("p", "sb-social", "Толпа решает. Признанный итог появится после голосования."));
      }
      // Approved V4 short copy, only after an authorized ordinary reveal.
      if (ownsOrdinaryProgress && view.revealed === true) {
        const mech = view.mechanicalOutcome, recognized = view.recognizedOutcome, social = view.socialOutcome;
        const name = side => {
          const value = side === view.selfSide ? names.self : names.opponent;
          return typeof value === "string" && value.trim() ? value : null;
        };
        const copy = text => box.append(el("p", "sb-approved-copy", text));
        if (mech === "DRAW") copy("Бой закончился вничью.");
        else if (["A_WIN", "B_WIN"].includes(mech) && name(mech[0])) copy("Победитель боя: " + name(mech[0]) + ".");
        if (view.phase === "final" && view.socialVoteTrigger === "NONE" && social === "NONE" &&
            ["A_WIN", "B_WIN"].includes(mech) && recognized === mech) {
          copy("Итог боя стал официальным итогом.");
        } else if (view.phase === "final" && ["DRAW", "AUTHORED_TEXT", "BOTH"].includes(view.socialVoteTrigger) &&
                   ["A_SUPPORT", "B_SUPPORT"].includes(social) && ["A_WIN", "B_WIN"].includes(mech) &&
                   ["A_WIN", "B_WIN"].includes(recognized)) {
          const supported = social[0];
          if (supported === mech[0] && recognized === mech) copy("Зрители поддержали победителя боя.");
          else if (supported !== mech[0] && recognized[0] === supported && name(supported)) copy("Зрители поддержали " + name(supported) + ". Официальная победа за ним.");
          else if (supported !== mech[0] && recognized === mech && name(supported)) copy("Зрители поддержали " + name(supported) + ", но официальный итог не изменился.");
        }
      }
      box.append(why, details);
      return box;
    }

    // The public feed also sends the participants the saved tally. Join by
    // session and battle only. A public tally never supplies a participant outcome.
    function showChatResult(result, sourceSession) {
      if (disposed || accessRevoked || sourceSession !== sessionId) return false;
      mount.body.querySelector(".sb-score")?.remove();
      if (!result) return false;
      const card = Array.from(mount.body.querySelectorAll(".sb-card"))
        .find(node => node.dataset.battleId === result.battleId);
      if (!card) return false;
      const view = state.views.get(result.battleId);
      if (!view || view.phase !== "final" || view.socialOutcome === "PENDING") return true;
      const winner = view.recognizedOutcome;
      if (!["A_WIN", "B_WIN"].includes(winner) ||
          view.participantNames[winner[0] === view.selfSide ? "self" : "opponent"] !== result.winnerName) return true;
      const label = card.querySelector(".sb-recognized-outcome");
      const score = result.winnerVotes + ":" + result.otherVotes;
      if (label) label.append(el("span", "sb-score", " · " + score));
      else card.append(el("p", "sb-score", "Победитель: " + result.winnerName + " · " + score));
      return true;
    }

    function dispose({ pagehide = false } = {}) {
      if (disposed) return;
      disposed = true;
      // The departing document owns cancellation of dispatched reads. Stop
      // refresh handlers without deleting a same-session saved draft.
      clearProtectedState({ purgeSavedDrafts: !pagehide });
      if (ownsOrdinaryProgress && root.Game.OrdinaryProgressTopbar === ownSource) redrawOwnProgress();
      if (typeof rawApi.dispose === "function") rawApi.dispose({ abortReads: !pagehide });
    }

    function refreshAfterOrdinaryViewerVote(sourceSession){
      if(disposed||accessRevoked||sourceSession!==sessionId||!ownsOrdinaryProgress||
        !root.Game?.OrdinaryGameplayEntry?.acceptsSession?.(sourceSession))return;
      ownProgressDirty=true;refreshOrdinaryOwnProgress();
    }

    return { start, render, refresh: refreshAll, state, showChatResult, refreshAfterOrdinaryViewerVote, dispose, get disposed() { return disposed; } };
  }

  let mounted = null;

  function reattachChatCard(chat) {
    if (chat && mounted?.chat === chat && mounted.block.parentNode !== chat) chat.append(mounted.block);
  }

  function ensureMount() {
    if (mounted) return mounted;
    const entry = root.Game?.OrdinaryGameplayEntry;
    const isolated = entry?.blocked?.() ? entry.networkMount?.() : null;
    if (entry?.blocked?.() && !isolated) return null;
    const anchor = isolated ? null : doc.getElementById("battlesBlock");
    const chat = isolated || doc.getElementById("chatLog");
    if (!chat && !anchor?.parentNode) return null;
    const block = el("div", "sb-chat");
    block.id = "socialBattlesBlock";
    const body = el("div", "sb-root");
    body.id = "socialBattlesRoot";
    block.append(body);
    let links = null,ordinaryCounter=null;
    if (chat) {
      chat.append(block);
      if(isolated){
        const panel=el("section","sb-ordinary-links");
        panel.append(el("h3","","Споры"));
        ordinaryCounter=el("p","sb-awaiting","Ваш ход: 0");
        links=el("nav","sb-links");links.id="ordinaryNetworkOwnBattles";
        panel.append(ordinaryCounter,links);chat.prepend(panel);
      }else if (anchor) {
        links = el("nav", "sb-links");
        links.id = "socialBattleLinks";
        links.setAttribute("aria-label", "Споры в чате");
        anchor.insertBefore(links, doc.getElementById("battlesBody"));
      }
    } else {
      anchor.parentNode.insertBefore(block, anchor.nextSibling);
    }
    mounted = { block, body, chat, links, ordinaryCounter };
    return mounted;
  }

  // One live controller per page. A session change (login as someone else, logout, another tab)
  // disposes it, wipes the panel and boots again for the new session without a reload.
  let active = null;
  let bootSeq = 0;
  let listening = false;
  let pageDeparted = false;

  function teardown(mount, options) {
    if (active) { active.dispose(options); active = null; }
    root.Game.SocialBattles.controller = null;
    if (mount) {
      mount.body.replaceChildren();
      mount.links?.replaceChildren();
      if(mount.ordinaryCounter)mount.ordinaryCounter.textContent="Ваш ход: 0";
      root.Game.UI?.updateMobileCounters?.();
    }
  }

  async function boot() {
    if (pageDeparted) return null;
    const entry = root.Game?.OrdinaryGameplayEntry;
    const modeBound = entry?.blocked?.();
    const config = modeBound ? root.Game?.SocialConfig?.ordinaryDraftConfig?.() || {enabled:false} : root.Game && root.Game.SocialConfig ? root.Game.SocialConfig.read() : { enabled: false };
    if (!config.enabled) {
      ++bootSeq;
      teardown(mounted);
      return null;
    }
    const mount = ensureMount();
    if (!mount) return null;
    if (!listening && root.Game.SocialSession && root.Game.SocialSession.SESSION_EVENT) {
      listening = true;
      root.addEventListener(root.Game.SocialSession.SESSION_EVENT, () => { boot(); });
    }
    const seq = ++bootSeq;
    teardown(mount);
    const session = await root.Game.SocialSession.getSession(config.apiOrigin).catch(() => null);
    if (seq !== bootSeq) return null; // a newer session change already took over
    if (modeBound && !entry.acceptsSession?.(session?.sessionId)) {
      root.Game.OrdinaryProgressMode = "server-owned";
      root.Game.UI?.renderOrdinaryEntryUnavailable?.();
      mount.body.replaceChildren(el("p", "sb-empty", "Сетевой профиль недоступен."));
      return null;
    }
    if (!session) {
      purgeForeignDrafts(null);
      mount.body.replaceChildren(el("p", "sb-empty", "Бои с людьми доступны после входа по приглашению."));
      const local = localPlayButton();
      if (local) mount.body.append(local);
      return null;
    }
    const api = root.Game.SocialApi.create({ apiOrigin: config.apiOrigin, sessionId: session.sessionId });
    const controller = createController({ api, mount, apiOrigin: config.apiOrigin, sessionId: session.sessionId, npcInitiative: config.npcInitiative===true });
    active = controller;
    root.Game.SocialBattles.controller = controller;
    await controller.start();
    return controller.disposed ? null : controller;
  }

  root.Game = root.Game || {};
  root.Game.SocialBattles = { boot, controller: null, purgeForeignDrafts, recognizedOutcomeLabel, reattachChatCard };
  root.addEventListener("pagehide", () => {
    pageDeparted = true;
    ++bootSeq;
    teardown(mounted, { pagehide: true });
  });
  root.addEventListener("pageshow", event => {
    if (event.persisted && pageDeparted) { pageDeparted = false; boot(); }
  });
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", () => { boot(); });
  else boot();
})(window);
