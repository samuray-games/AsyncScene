// K2 spectator views and the signed ballot in the same chat.
// Renders the server-authorized spectator ballot in the ordinary game.
// Non-published environments retain their separate local opt-in.
(function (root) {
  "use strict";

  const doc = root.document;
  const STORAGE_KEY = "asynchronia.spectator.v1";
  const POLL_MS = 10000;

  // Reuse the already approved gameplay origin. Production needs no second opt-in.
  function readConfig() {
    const entry=root.Game?.OrdinaryGameplayEntry;
    if(entry?.blocked?.())return entry.networkMount?.()
      ? root.Game?.SocialConfig?.ordinaryDraftConfig?.() || {enabled:false}
      : {enabled:false};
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
  })[key] || "итог уточняется";

  const voteTarget = name => /^Сторона [АБ]$/.test(name) ? "сторону " + name.at(-1) : name;
  const winnerText = name => /^Игрок [0-9]+$/.test(name) ? name + " победил" : "Победитель: " + name;

  function spectatorView(proj, battleId) {
    // The signed pilot supplies a minimal ballot. The full directory adds a
    // public dialogue. Neither may carry side-specific K1 fields.
    if (!proj || proj.battleId !== battleId || !Object.hasOwn(PHASE_LABEL, proj.phase) ||
        ["selfSide", "participants", "selections", "committedTexts", "readyTextOffers",
          "selfCommitted", "opponentCommitted", "resolution"].some(key => Object.hasOwn(proj, key))) return false;
    const vote = proj.vote;
    if (!vote || !["none", "open", "closed"].includes(vote.status) || typeof vote.eligible !== "boolean" ||
        (vote.status === "open" && proj.phase !== "revealed") ||
        (vote.eligible && vote.status !== "open") ||
        (Object.hasOwn(vote, "myBallot") && (!["A", "B"].includes(vote.myBallot) || vote.eligible))) return false;
    const names = proj.participantNames;
    if (names && (typeof names.A !== "string" || typeof names.B !== "string")) return false;
    if (proj.phase !== "final" &&
        ["finalScore", "recognizedOutcome", "socialOutcome", "narrative"].some(key => Object.hasOwn(proj, key))) return false;
    if (proj.phase === "waiting" || proj.phase === "expired") {
      return vote.status === "none" && !proj.dialogue && !proj.mechanicalOutcome;
    }
    if (proj.phase !== "final") return true;
    if (!["A_WIN", "B_WIN", "DRAW"].includes(proj.recognizedOutcome)) return false;
    if (vote.status === "none") {
      return proj.socialOutcome === "NONE" && !proj.finalScore && proj.recognizedOutcome === proj.mechanicalOutcome;
    }
    const score = proj.finalScore;
    return ["A_SUPPORT", "B_SUPPORT"].includes(proj.socialOutcome) &&
      Number.isSafeInteger(score?.A) && score.A >= 0 && Number.isSafeInteger(score.B) && score.B >= 0 &&
      Number.isSafeInteger(score.total) && score.A + score.B === score.total;
  }

  function renderCard(proj, voteUi = {}) {
    const names = proj.participantNames || { A: "Сторона А", B: "Сторона Б" };
    const card = el("article", "sp-card");
    card.setAttribute("data-battle-id", proj.battleId);
    if(typeof proj.voteId==="string"&&/^sv1_[0-9a-f]{64}$/.test(proj.voteId))card.setAttribute("data-vote-id",proj.voteId);

    const head = el("div", "sp-card-head");
    head.append(el("span", "sp-names", names.A + " и " + names.B));
    head.append(el("span", "sp-phase", PHASE_LABEL[proj.phase] || proj.phase));
    card.append(head);

    if (proj.phase === "expired") {
      card.append(el("p", "sp-status", "Время вышло. Бой завершён без победителя."));
      return card;
    }

    if (proj.phase === "waiting") {
      card.append(el("p", "sp-status sp-waiting", "Выбирают ход… Реплики откроются после ходов обоих."));
      return card;
    }

    // Only the approved spectator dialogue, without types or private explanations.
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
        slot.append(el("span", "sp-slot-title", name));
        slot.append(el("div", "sp-plate", entry?.text || ""));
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
      const receipt = v.status === "open" && proj.phase === "revealed" ? voteUi.receipt : null;
      if (receipt && (receipt.choice === "A" || receipt.choice === "B")) {
        const voter = receipt.choice === "A" ? names.A : names.B;
        card.append(el("p", "sp-vote sp-vote-confirmed", "Твой голос учтён: за " + voteTarget(voter)));
      } else if (v.status === "open" && v.myBallot) {
        const voter = v.myBallot === "A" ? names.A : names.B;
        card.append(el("p", "sp-vote", "Твой голос учтён: за " + voteTarget(voter)));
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
          const button = el("button", "sp-vote-button", "Голосовать за " + voteTarget(name));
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

    // Approved V4 short copy, only for the existing ordinary card.
    if (voteUi.ordinary === true) {
      const mech = proj.mechanicalOutcome, recognized = proj.recognizedOutcome, social = proj.socialOutcome;
      const name = side => {
        const value = proj.participantNames?.[side];
        return typeof value === "string" && value.trim() ? value : null;
      };
      const copy = text => card.append(el("p", "sp-approved-copy", text));
      if (mech === "DRAW") copy("Бой закончился вничью.");
      else if (["A_WIN", "B_WIN"].includes(mech) && name(mech[0])) copy("Победитель боя: " + name(mech[0]) + ".");
      if (proj.phase === "revealed" && v?.status === "open" && ["A_WIN", "B_WIN", "DRAW"].includes(mech) &&
          recognized == null && social == null) copy("Итог боя уже известен. Голосование продолжается.");
      if (proj.phase === "final" && v?.status === "none" && social === "NONE" &&
          ["A_WIN", "B_WIN"].includes(mech) && recognized === mech) {
        copy("Итог боя стал официальным итогом.");
      } else if (proj.phase === "final" && v?.status === "closed" &&
                 ["A_SUPPORT", "B_SUPPORT"].includes(social) && ["A_WIN", "B_WIN"].includes(mech) &&
                 ["A_WIN", "B_WIN"].includes(recognized)) {
        const supported = social[0];
        if (supported === mech[0] && recognized === mech) copy("Зрители поддержали победителя боя.");
        else if (supported !== mech[0] && recognized[0] === supported && name(supported)) copy("Зрители поддержали " + name(supported) + ". Официальная победа за ним.");
        else if (supported !== mech[0] && recognized === mech && name(supported)) copy("Зрители поддержали " + name(supported) + ", но официальный итог не изменился.");
      }
    }

    return card;
  }

  function createController({ api, mount, sessionId }) {
    let disposed = false;
    let timer = null;
    let expandedId = null;
    let pollGen = 0; // incremented to invalidate in-flight polls on click or dispose
    const pendingVotes = new Map();
    const confirmedVotes = new Map();
    const unknownVotes = new Set();
    const shownCards = new Map();
    let ordinaryDirectory=new Map(),ordinaryFocus=null,ordinaryHistory=new Map();

    // Navigation only. Never put a second ballot in the legacy NPC events store.
    function historyPlaceTime(item){
      const zone=item.territoryId==="common"&&item.npcDialogue?"Общий спор":root.Game?.OrdinaryTerritory?.zones?.[item.territoryId]?.name||"Территория";
      return zone+" · "+new Date(item.completedAt).toLocaleString("ru-RU");
    }
    // One read-only rendering of precisely the same verified common NPC
    // history row. No synthetic message, voter eligibility or second result.
    function npcHistoryCard(item,opened,idAttribute){
      const names=item.participants,summary=OUTCOME_LABEL(item.recognizedOutcome,names);
      const title=names.A+" и "+names.B+" · "+summary+" · "+historyPlaceTime(item);
      const row=el("details","sp-event-final");
      row.open=opened;row.setAttribute(idAttribute,item.eventId);
      const summaryEl=el("summary","",title);
      if(item.npcReaction){const reaction=el("span","sp-npc-reaction",item.npcReaction.speaker+": "+item.npcReaction.text);reaction.dataset.reactionId=item.npcReaction.id;reaction.style.display="block";summaryEl.append(reaction);}
      row.append(summaryEl);
      const dialogue=el("div","sp-npc-dialogue");
      for(const line of item.npcDialogue)dialogue.append(el("div","sp-plate",line.speaker+": "+line.text));
      row.append(dialogue);
      // Approved V4 short mechanical copy. Common history does not carry
      // the social outcome/ballot ID, so never infer crowd copy from it.
      const mech=item.mechanicalOutcome;
      const decisive=["A_WIN","B_WIN"].includes(mech);
      const winner=decisive?names[mech[0]]:null;
      const copy=text=>row.append(el("p","sp-approved-copy",text));
      if(mech==="DRAW")copy("Бой закончился вничью.");
      else if(decisive&&typeof winner==="string"&&winner.trim())copy("Победитель боя: "+winner+".");
      // The reader assigns this provenance only for the verified native
      // final event with socialVoteTrigger NONE; null voteId alone proves nothing.
      if(item.provenance==="ordinary-npc-direct-result"&&item.voteId===null&&decisive&&item.recognizedOutcome===mech)
        copy("Итог боя стал официальным итогом.");
      return row;
    }
    function updateEvents() {
      const nav = mount.events;
      if (!nav) return;
      const openedNpcHistory=new Set([...nav.querySelectorAll("details[open][data-event-id]")].map(row=>row.dataset.eventId));
      nav.replaceChildren();
      if(mount.ordinary){
        if(result&&isVoteId(result.voteId)){
          const final=el("p","sp-event-final",winnerText(result.winnerName)+" · "+result.winnerVotes+":"+result.otherVotes);
          final.dataset.voteId=result.voteId;
          const savedHistory=[...ordinaryHistory.values()].find(item=>item.battleId===result.battleId);
          if(savedHistory){final.dataset.eventId=savedHistory.eventId;final.append(el("span",""," · "+historyPlaceTime(savedHistory)));}
          nav.append(final);
        }
        for(const [id,row] of ordinaryDirectory){
          if(!isVoteId(row.voteId))continue;
          const event=el("div","sp-event");event.dataset.voteId=row.voteId;
          const names=row.participantNames;
          event.append(el("span","",(confirmedVotes.has(id)?"Голос учтён":"Голосование")+(names?" · "+names.A+" и "+names.B:"")));
          const jump=el("button","sp-jump","Показать в чате");jump.type="button";
          jump.addEventListener("click",()=>{
            if(disposed||ordinaryDirectory.get(id)?.voteId!==row.voteId)return;
            expandedId=id;ordinaryFocus=id;
            const shown=shownCards.get(id);
            if(shown?.slot.isConnected){focusOrdinary(shown.slot,id);return;}
            poll();
          });
          event.append(jump);nav.append(event);
        }
        for(const item of ordinaryHistory.values()){
          if(item.battleId===result?.battleId||ordinaryDirectory.has(item.battleId))continue;
          const names=item.participants,summary=OUTCOME_LABEL(item.recognizedOutcome,names);
          const title=names.A+" и "+names.B+" · "+summary+" · "+historyPlaceTime(item);
          const row=item.npcDialogue?npcHistoryCard(item,openedNpcHistory.has(item.eventId),"data-event-id"):el("p","sp-event-final",title);
          row.dataset.eventId=item.eventId;if(item.voteId)row.dataset.voteId=item.voteId;nav.append(row);
        }
        return;
      }
      if (result) {
        nav.append(el("p", "sp-event-final", winnerText(result.winnerName) + " · " +
          result.winnerVotes + ":" + result.otherVotes));
      }
      for (const [id, { proj, slot }] of shownCards) {
        if (!slot.isConnected || proj.phase !== "revealed" || proj.vote?.status !== "open" ||
            (!proj.vote.eligible && !proj.vote.myBallot)) continue;
        const names = proj.participantNames;
        const row = el("div", "sp-event");
        const voted = confirmedVotes.has(id) || proj.vote.myBallot;
        const title = voted ? "Голос учтён" : "Голосование";
        row.append(el("span", "", title + (names ? " · " + names.A + " и " + names.B : "")));
        const button = el("button", "sp-jump", "Показать в чате");
        button.type = "button";
        button.addEventListener("click", () => {
          if (disposed || shownCards.get(id)?.slot !== slot) return;
          root.Game.UI?.focusSignedChatCard?.(slot, ".sp-vote-button:not(:disabled)");
        });
        row.append(button);
        nav.append(row);
      }
      for (const [id, { proj, slot }] of shownCards) {
        if (!slot.isConnected || (proj.phase !== "final" && proj.phase !== "expired")) continue;
        const names = proj.participantNames;
        const o = proj.recognizedOutcome;
        const winner = (o === "A_WIN" || o === "B_WIN") ? names?.[o[0]] : null;
        const termLabel = proj.phase === "expired" ? "Время вышло"
          : o === "DRAW" ? "Ничья"
          : winner ? winnerText(winner) : "Завершён";
        const trow = el("div", "sp-event-final");
        trow.append(el("span", "", (names ? names.A + " и " + names.B + " · " : "") + termLabel));
        const tbtn = el("button", "sp-jump", "Показать");
        tbtn.type = "button";
        tbtn.addEventListener("click", () => {
          if (disposed || shownCards.get(id)?.slot !== slot) return;
          root.Game.UI?.focusSignedChatCard?.(slot, ".sp-recognized, .sp-status");
        });
        trow.append(tbtn);
        nav.append(trow);
      }
      root.Game.UI?.updateMobileCounters?.();
    }

    function focusOrdinary(slot,id){
      if(!mount.ordinary||ordinaryFocus!==id||!slot.isConnected)return;
      ordinaryFocus=null;slot.scrollIntoView({block:"nearest"});slot.focus({preventScroll:true});
    }

    function repaintCard(battleId, proj, slot) {
      if (disposed || !slot.isConnected) return;
      shownCards.set(battleId, { proj, slot });
      slot.replaceChildren(renderCard(proj, {
        ordinary: mount.ordinary === true,
        pendingChoice: pendingVotes.get(battleId) || null,
        receipt: confirmedVotes.get(battleId) || null,
        unknown: unknownVotes.has(battleId),
        onVote: choice => submitVote(battleId, proj, choice, slot)
      }));
      updateEvents();focusOrdinary(slot,battleId);
    }

    async function submitVote(battleId, proj, choice, slot) {
      const vote = proj.vote;
      if (disposed || !slot.isConnected || shownCards.get(battleId)?.proj !== proj || proj.phase !== "revealed" ||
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
        root.Game.SocialBattles?.controller?.refreshAfterOrdinaryViewerVote?.(sessionId);
      } catch (error) {
        if (error?.status === 401 || error?.status === 403 || error?.code === "UNAUTHORIZED") {
          dispose();
          return;
        }
        if (!disposed) unknownVotes.add(battleId);
      } finally {
        pendingVotes.delete(battleId);
        const shown = shownCards.get(battleId);
        if (shown) repaintCard(battleId, shown.proj, shown.slot);
      }
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      pollGen++;
      if (timer) { clearTimeout(timer); timer = null; }
      mount.body.replaceChildren();
      mount.events?.replaceChildren();
      root.Game.UI?.updateMobileCounters?.();
      shownCards.clear();
      ordinaryDirectory.clear();ordinaryHistory.clear();ordinaryFocus=null;
      slots.clear();
      confirmedVotes.clear();
      pendingVotes.clear();
      unknownVotes.clear();
      result = null;
      resultSlot = null;
      root.Game.SocialBattles?.controller?.showChatResult(null, sessionId);
      api.dispose();
    }

    async function poll() {
      if (disposed) return;
      if (timer) { clearTimeout(timer); timer = null; }
      const gen = ++pollGen;
      try {
        const result = await api.listPublicBattles();
        if (disposed || pollGen !== gen) return; // stale: a newer poll was started
        renderDirectory(Array.isArray(result?.battles) ? result.battles : [], result?.chatResult,result?.ordinaryHistory);
      } catch (error) {
        if (disposed || pollGen !== gen) return;
        if (error?.status === 401 || error?.status === 403 || error?.code === "UNAUTHORIZED") return dispose();
        renderDirectory([], null);
        // A network failure must not reveal a previous list to a new session.
      }
      if (!disposed && pollGen === gen) timer = setTimeout(poll, POLL_MS);
    }

    const isId = value => typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
    const isVoteId=value=>typeof value==="string"&&/^sv1_[0-9a-f]{64}$/.test(value);
    let result = null;
    let resultSlot = null;
    let lastList = "";
    const slots = new Map();
    const loading = new WeakSet();

    function syncResult() {
      if (disposed) return;
      const joined = root.Game.SocialBattles?.controller?.showChatResult(result, sessionId);
      if (!resultSlot || !result) return;
      if (joined) {
        resultSlot.replaceChildren();
        return;
      }
      if (resultSlot.querySelector(".sp-recognized")) return;
      const card = el("article", "sp-card");
      card.setAttribute("data-battle-id", result.battleId);
      card.append(el("p", "sp-recognized", winnerText(result.winnerName) + " · " +
        result.winnerVotes + ":" + result.otherVotes));
      card.append(el("p", "sp-status", "Голосование завершено"));
      resultSlot.append(card);
    }

    function renderDirectory(list, saved, history=[]) {
      // The full K2 directory names public disputes. The signed pilot only
      // returns IDs of open draws. Never discover additional IDs or infer eligibility.
      const items = new Map();
      for (const row of list) {
        if (!row || !Object.hasOwn(PHASE_LABEL, row.phase) || items.has(row.battleId)) continue;
        if (mount.inline && !isId(row.battleId)) continue;
        const directory = typeof row.participantNames?.A === "string" &&
          typeof row.participantNames?.B === "string" && typeof row.voteStatus === "string";
        if (mount.inline && !directory && row.phase !== "revealed") continue;
        items.set(row.battleId, { row, direct: mount.inline && !directory });
      }
      if (!items.has(expandedId)) expandedId = null;
      if(mount.ordinary){ordinaryDirectory=new Map([...items].map(([id,item])=>[id,item.row]));if(!items.has(ordinaryFocus))ordinaryFocus=null;}
      if(mount.ordinary){
        ordinaryHistory=new Map();
        for(const row of Array.isArray(history)?history.slice(0,50):[]){
          if(!row||!isId(row.battleId)||row.eventId!=="ordinary-result:"+row.battleId||ordinaryHistory.has(row.eventId)||
             row.voteId!==null&&!isVoteId(row.voteId)||typeof row.participants?.A!=="string"||typeof row.participants?.B!=="string"||
             !["A_WIN","B_WIN","DRAW"].includes(row.recognizedOutcome)||!Number.isSafeInteger(row.completedAt)||row.completedAt<0||
             typeof row.territoryId!=="string")continue;
          // Completed ordinary NPC events are common, read-only dialogue. No
          // signed vote ID or participant capabilities are inferred from them.
          if(row.npcDialogue!==undefined&&(
             !["ordinary-npc-direct-result","ordinary-npc-event-ballots"].includes(row.provenance)||row.territoryId!=="common"||row.voteId!==null||
             !Array.isArray(row.npcDialogue)||row.npcDialogue.length!==4||row.npcDialogue.some((l,i)=>
               l?.speaker!==row.participants[i===0||i===3?"A":"B"]||l.kind!==(i===0||i===2?"attack":"defense")||
               typeof l.text!=="string"||!l.text.trim())))continue;
          if(row.npcReaction!==undefined){
            const losingSide=row.recognizedOutcome==="A_WIN"?"B":row.recognizedOutcome==="B_WIN"?"A":null;
            const reaction=row.npcReaction;
            if(!row.npcDialogue||!losingSide||!reaction||reaction.id!==row.eventId+":relationship:"+losingSide||
               reaction.speaker!==row.participants[losingSide]||typeof reaction.text!=="string"||!reaction.text.trim()||reaction.text.length>180){
              const {npcReaction:unused,...verifiedCard}=row;ordinaryHistory.set(row.eventId,verifiedCard);continue;
            }
          }
          ordinaryHistory.set(row.eventId,row);
        }
      }
      result = !items.size && isId(saved?.battleId) &&
        typeof saved.winnerName === "string" && saved.winnerName.trim() &&
        Number.isSafeInteger(saved.winnerVotes) && Number.isSafeInteger(saved.otherVotes) &&
        saved.winnerVotes > saved.otherVotes && saved.otherVotes >= 0 && (!mount.ordinary||isVoteId(saved.voteId)) ? saved : null;

      const key = JSON.stringify([[...items.values()], expandedId, result,mount.ordinary?[...ordinaryHistory.values()]:null]);
      if (key !== lastList) {
        if(result)root.Game.SocialBattles?.controller?.refreshAfterOrdinaryViewerVote?.(sessionId);
        lastList = key;
        shownCards.clear();
        slots.clear();
        resultSlot = null;
        const npcHistory=mount.ordinary?[...ordinaryHistory.values()].filter(row=>row.npcDialogue&&!items.has(row.battleId)&&row.battleId!==result?.battleId):[];
        const openedNpcSquare=new Set([...mount.body.querySelectorAll("details[open][data-npc-event-id]")].map(row=>row.dataset.npcEventId));
        mount.body.replaceChildren();
        const container = el("div", "sp-root");
        if (mount.inline) container.id = "socialSpectatorBlock";
        if (items.size || result || npcHistory.length || !mount.inline) mount.body.append(container);
        if (!items.size && !mount.inline) container.append(el("p", "sp-empty", "Публичных боёв пока нет."));
        for (const [id, { row, direct }] of items) {
          if (!direct) {
            const item = el("button", "sp-item");
            item.type = "button";
            item.setAttribute("data-battle-id", id);
            item.setAttribute("aria-expanded", String(expandedId === id));
            const names = row.participantNames;
            item.append(el("span", "sp-item-names", names.A + " и " + names.B));
            item.append(el("span", "sp-item-phase", PHASE_LABEL[row.phase]));
            item.append(el("span", "sp-watch", expandedId === id ? "Свернуть" : "Смотреть"));
            item.addEventListener("click", () => {
              if (disposed || !item.isConnected) return;
              expandedId = expandedId === id ? null : id;
              poll();
            });
            container.append(item);
          }
          if (direct || expandedId === id) {
            const slot = el("div", "sp-card-slot");
            slot.setAttribute("data-for-battle-id", id);
            slot.tabIndex = -1;
            container.append(slot);
            slots.set(id, slot);
          }
        }
        if(npcHistory.length){
          const common=el("section","sp-ordinary-npc-history");common.setAttribute("aria-label","Завершённые общие споры NPC");
          for(const item of npcHistory)common.append(npcHistoryCard(item,openedNpcSquare.has(item.eventId),"data-npc-event-id"));
          container.append(common);
        }
        if (result) {
          resultSlot = el("div", "sp-saved");
          container.append(resultSlot);
        }
        updateEvents();
      }
      syncResult();
      for (const [id, slot] of slots) loadCard(id, slot);
    }

    async function loadCard(battleId, slot) {
      // An unchanged directory keeps its slots, even when a card is slower
      // than the next directory poll. A replaced slot must never be reused.
      if (loading.has(slot)) return;
      loading.add(slot);
      const current = () => !disposed && slots.get(battleId) === slot && slot.isConnected;
      try {
        const proj = await api.getBattle(battleId);
        if (!current()) return;
        if (!spectatorView(proj, battleId)||mount.ordinary&&(!isVoteId(proj.voteId)||ordinaryDirectory.get(battleId)?.voteId!==proj.voteId)) {
          shownCards.delete(battleId);
          updateEvents();
          slot.replaceChildren();
          return;
        }
        if (proj.vote.myBallot === "A" || proj.vote.myBallot === "B") {
          unknownVotes.delete(battleId);
          confirmedVotes.set(battleId, { choice: proj.vote.myBallot });
        }
        const shown = shownCards.get(battleId);
        if (shown && JSON.stringify(shown.proj) === JSON.stringify(proj)) return;
        repaintCard(battleId, proj, slot);
      } catch (error) {
        if (!current()) return;
        if (error?.status === 401 || error?.status === 403 || error?.code === "UNAUTHORIZED") return dispose();
        shownCards.delete(battleId);
        updateEvents();
        slot.replaceChildren(el("p", "sp-error", "Не удалось загрузить спор."));
      } finally {
        loading.delete(slot);
      }
    }

    return { dispose, start: poll, syncResult };
  }

  let chatVoteHost = null;

  function reattachChatCard(chat) {
    const entry=root.Game?.OrdinaryGameplayEntry;
    if(entry?.blocked?.()&&chat!==entry.networkMount?.())return;
    if (chatVoteHost && chat && chatVoteHost.parentNode !== chat) chat.append(chatVoteHost);
  }

  function ensureMount() {
    const entry=root.Game?.OrdinaryGameplayEntry;
    const isolated=entry?.blocked?.()?entry.networkMount?.():null;
    if(entry?.blocked?.()&&!isolated)return null;
    const chat = isolated || doc.getElementById("chatLog");
    if (chat) {
      if (!chatVoteHost) {
        chatVoteHost = el("div", "sp-chat-vote");
        chatVoteHost.id = "socialSpectatorRoot";
      }
      reattachChatCard(chat);
      if(isolated){
        let events=isolated.querySelector("#ordinaryNetworkEvents");
        if(!events){
          const panel=el("section","sp-ordinary-events");
          panel.append(el("h3","","События"));
          events=el("nav","sp-links");events.id="ordinaryNetworkEvents";events.setAttribute("aria-label","Сетевые события");
          panel.append(events);isolated.prepend(panel);
        }
        return {body:chatVoteHost,inline:true,events,ordinary:true};
      }
      const panel = isolated?null:doc.getElementById("eventsBlock");
      let events = doc.getElementById("socialVoteLinks");
      if (panel && !events) {
        events = el("nav", "sp-links");
        events.id = "socialVoteLinks";
        events.setAttribute("aria-label", "Голосования в чате");
        panel.insertBefore(events, doc.getElementById("eventsBody"));
      }
      return { body: chatVoteHost, inline: true, events };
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
    const entry=root.Game?.OrdinaryGameplayEntry;
    if(entry?.blocked?.()&&!entry.acceptsSession?.(session?.sessionId))return;
    if (!session) {
      if (!mount.inline) mount.body.replaceChildren(el("p", "sp-empty", "Споры доступны после входа по приглашению."));
      return;
    }
    const api = root.Game.SocialApi.create({ apiOrigin: config.apiOrigin, sessionId: session.sessionId });
    const ctrl = createController({ api, mount, sessionId: session.sessionId });
    active = ctrl;
    await ctrl.start();
  }

  root.Game = root.Game || {};
  root.Game.SocialSpectator = { boot, reattachChatCard, getActive: () => active, syncResult: () => active?.syncResult() };
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", () => { boot(); });
  else boot();
})(window);
