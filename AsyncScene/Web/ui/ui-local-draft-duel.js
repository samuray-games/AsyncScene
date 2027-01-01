/* Participant view for an actual local NPC battle, rendered in the chat host. */
(() => {
  const Game = window.Game;
  const UI = Game && Game.UI;
  const Draft = Game && Game.LocalDraftDuel;
  if (!UI || !Draft) return;
  const picks = new WeakMap();
  const openAnalysis = new WeakMap();
  const collapsedResults = new WeakSet();
  let pointerHeld = false;
  let pointerTimer;
  const releasePointer = () => {
    clearTimeout(pointerTimer);
    pointerHeld = false;
  };
  const deferRelease = () => {
    clearTimeout(pointerTimer);
    pointerTimer = setTimeout(releasePointer, 100);
  };
  document.addEventListener("pointerdown", event => {
    if (!event.target?.closest("[data-inline-npc-duel] [data-local-draft-control]")) return;
    pointerHeld = true;
    clearTimeout(pointerTimer);
    pointerTimer = setTimeout(releasePointer, 900);
  }, true);
  document.addEventListener("pointerup", deferRelease, true);
  document.addEventListener("pointercancel", releasePointer, true);
  UI.isLocalDuelPointerHeld = () => pointerHeld
    || document.activeElement?.classList.contains("localDraftPhraseEditor") === true
    || document.activeElement?.classList.contains("localDraftEditCancel") === true;

  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const control = (text, run) => {
    const node = el("button", text, "localDraftControl");
    node.type = "button";
    node.dataset.localDraftControl = "true";
    node.addEventListener("click", event => {
      releasePointer();
      event.stopPropagation();
      run();
    });
    return node;
  };
  const rankCodes = new Set(["y", "o", "r", "k"]);
  const resultId = id => "chat-duel-result-" + String(id);
  UI.localDraftDuelResultId = resultId;
  const caption = (who, role) => {
    const cap = el("div", null, "localDraftCaption");
    cap.append(el("strong", who));
    if (role) cap.append(el("span", role));
    return cap;
  };
  const bubble = (who, role, text, mine, hidden = false, rank) => {
    const row = el("div", null, "localDraftBubble " + (mine ? "isMine" : "isNpc"));
    row.dataset.duelTone = hidden ? "hidden" : "plain";
    if (!hidden && rankCodes.has(rank)) row.dataset.duelRank = rank;
    row.dataset.duelSide = mine ? "me" : "npc";
    row.append(caption(who, role), el("p", text));
    return row;
  };
  UI.renderLocalDraftDuel = (card, battle, npcName) => {
    const incoming = battle.fromThem === true;
    const turn = battle.localDraftExchange;
    const attackChoices = ["наезжаю", "кидаю предъяву", "делаю подкол"];
    const defenseChoices = ["спокойно", "обычно", "агрессивно"];
    const defenseKinds = ["Спокойная защита", "Обычная защита", "Агрессивная защита"];
    if (!turn && (battle.finished || battle.resolved)) return false;
    card.classList.add("localDraftCard");
    card.dataset.duelPhase = turn ? "revealed" : "choosing";
    const duelHeading = el("h2", incoming ? npcName + " тебя атаковал!" : "Твой вызов: " + npcName);
    card.append(duelHeading);
    const turns = el("div", null, "localDraftTurns");
    card.append(turns);
    if (turn) {
      const turnsId = resultId(battle.id) + "-turns";
      const detailsId = resultId(battle.id) + "-details";
      turns.id = turnsId;
      const details = el("div", null, "localDraftResultDetails");
      details.id = detailsId;
      const toggle = control("", () => {
        if (collapsedResults.has(battle)) collapsedResults.delete(battle);
        else collapsedResults.add(battle);
        syncVisibility();
      });
      toggle.classList.add("localDraftCollapse");
      toggle.setAttribute("aria-controls", turnsId + " " + detailsId);
      function syncVisibility() {
        const expanded = !collapsedResults.has(battle);
        toggle.textContent = expanded ? "Свернуть бой" : "Развернуть бой";
        toggle.setAttribute("aria-expanded", String(expanded));
        turns.hidden = details.hidden = !expanded;
      }
      // The result heading remains visible and reachable by the existing “К итогу” link.
      duelHeading.after(toggle);
      syncVisibility();
      for (const [step, [side, type, text]] of turn.sequence.entries()) {
        const mine = side === "me";
        const role = type === "Защита" ? "Защита" : "Атака";
        const moveIndex = type === "Защита"
          ? (mine ? turn.defense : turn.npcDefense)
          : (mine ? turn.attack : turn.npcAttack);
        const moveLabels = type === "Защита" ? defenseKinds : Draft.ATTACK;
        const moveLabel = Number.isInteger(moveIndex) && moveIndex >= 0 && moveIndex < moveLabels.length
          ? moveLabels[moveIndex]
          : role;
        const name = mine ? "Я" : npcName;
        const row = bubble(name, moveLabel, text, mine, false, turn.actorRanks?.[side]);
        row.dataset.duelStep = String(step + 1);
        turns.append(row);
      }
      const playerName = String(Game.__S?.me?.name || "Ты");
      const pendingCrowd = battle.status === "crowd" && battle.crowd && !battle.crowd.decided;
      const finalVerdict = battle.resolved && ["win","lose","draw"].includes(battle.result) ? battle.result : turn.verdict;
      const title = pendingCrowd ? "Толпа решает" : finalVerdict === "win" ? "Победитель боя: " + playerName
        : finalVerdict === "lose" ? "Победитель боя: " + npcName : "Бой закончился вничью";
      const result = el("section", null, "localDraftResult");
      result.id = resultId(battle.id);
      result.setAttribute("aria-label", "Итог спора");
      const heading = el("h3", title);
      heading.tabIndex = -1;
      result.append(heading);
      if ((turn.verdict === "draw" || turn.authoredText === true) && battle.crowd &&
          (pendingCrowd || battle.crowd.decided === true)) {
        const votes = Object.values(battle.crowd.voters || {});
        const meSide = battle.fromThem ? "b" : "a";
        const meVotes = votes.filter(v=>v===meSide).length;
        const otherVotes = votes.filter(v=>v===(meSide==="a"?"b":"a")).length;
        const tally = el("p", "Толпа: Я "+meVotes+" · "+npcName+" "+otherVotes);
        tally.className = "localDraftCrowdTally";
        const mechanical = {win:"победа",lose:"поражение",draw:"ничья"};
        result.append(el("p","Механический исход: " + mechanical[turn.verdict]),tally);
      }
      if (turn.authoredText === true && battle.crowd) details.append(el("p", battle.crowd.ordinaryStyleJudgesVersion==="ordinary_style_v1"?"Судьи учитывают выбранные приёмы и свои предпочтения. Смысл собственных слов отдельно не оценивается.":"Толпа оценивает собственную реплику."));
      else if (typeof turn.scene === "string" && turn.scene.trim()) details.append(el("p", turn.scene));
      const coach = el("details", null, "localDraftCoach");
      coach.open = openAnalysis.get(battle) === true;
      const summary = el("summary", "Разбор спора");
      summary.dataset.localDraftControl = "true";
      summary.addEventListener("click", event => {
        releasePointer();
        event.stopPropagation();
        openAnalysis.set(battle, !coach.open);
      });
      coach.append(summary);
      const section = el("div", null, "localDraftAnalysis");
      const line = (label, detail) => {
        const p = el("p");
        p.append(el("strong", label), el("span", " " + detail));
        return p;
      };
      const defenseGenitive = ["спокойной защиты", "обычной защиты", "агрессивной защиты"];
      const describeMatch = (attackType, defenseIndex, hit) => attackType && defenseGenitive[defenseIndex]
        ? `«${attackType}» против ${defenseGenitive[defenseIndex]}: ${hit ? "выпад прошёл" : "защита выдержала"}.`
        : (hit ? "Выпад прошёл." : "Защита выдержала.");
      section.append(
        line("Мой выпад.", describeMatch(Draft.ATTACK[turn.attack], turn.npcDefense, turn.ours)),
        line("Выпад соперника.", describeMatch(Draft.ATTACK[turn.npcAttack], turn.defense, turn.theirs))
      );

      const canonical=turn.rulesVersion==="tactical_v1";
      const judgeForTurn=canonical?(attack,defense,npcAttack,npcDefense)=>Draft.judgeCanonical?.(attack,defense,npcAttack,npcDefense,turn.actorRanks):Draft.judge;
      const vulnerability = [];
      if (typeof judgeForTurn === "function") {
        Draft.ATTACK.forEach((attackType, attackIndex) => {
          const vulnerable = defenseKinds.filter((_, defenseIndex) => judgeForTurn(attackIndex, canonical?turn.defense:0, canonical?turn.npcAttack:0, defenseIndex)?.ours === true);
          if (vulnerable.length) vulnerability.push([attackType, vulnerable]);
        });
      }
      if (vulnerability.length) {
        section.append(el("h4", canonical?"Что могло пробить защиту при остальных выбранных приёмах":"Какая атака пробивает какую защиту"));
        const pairs = el("ul");
        for (const [attackType, vulnerable] of vulnerability) {
          pairs.append(el("li", attackType + " → " + vulnerable.map(x => x.toLowerCase()).join(", ")));
        }
        section.append(pairs, el("p", canonical?"Если оба выпада прошли, сравнивается давление. При равном давлении или двух удержанных защитах — ничья.":"Другие защиты останавливают этот выпад. Если оба выпада прошли или оба остановлены, это ничья."));
      }

      const score = {lose: 0, draw: 1, win: 2};
      let best = null;
      const compare = (change, attack, defense) => {
        const alternative = judgeForTurn?.(attack, defense, turn.npcAttack, turn.npcDefense);
        if (alternative && score[alternative.verdict] > score[best?.verdict ?? turn.verdict]) {
          best = {change, verdict: alternative.verdict};
        }
      };
      Draft.ATTACK.forEach((type, i) => {
        if (i !== turn.attack) compare("смена атаки на «" + type.toLowerCase() + "»", i, turn.defense);
      });
      defenseKinds.forEach((type, i) => {
        if (i !== turn.defense) compare("смена защиты на вариант «" + type + "»", turn.attack, i);
      });
      const improvedOutcome = {draw: "к ничьей", win: "к твоей победе"};
      if (best) section.append(line("Что изменить.", `При тех же ходах соперника ${best.change} привела бы ${improvedOutcome[best.verdict]}.`));
      section.append(el("p", canonical?"Цвет показывает силу бойца и влияет на давление и защиту по общим правилам спора.":"Цвет показывает уровень бойца. В этом локальном споре попадания определяет пара приёмов, а не цвет."));
      coach.append(section);
      details.append(coach);
      result.append(details);
      card.append(result);
      // These lessons follow the actual revealed exchange, not a hidden rank or a public chat line.
      try{Game.MiniOnboarding?.noteRevealed?.(battle);}catch(_){}
      return true;
    }
    const choice = picks.get(battle) || {};
    picks.set(battle, choice);
    const status = el("div");
    status.setAttribute("role", "status");
    const authoredCueAllowed=Game.MiniOnboarding?.authoredCueAvailable?.(battle)===true&&
      Game.MiniOnboarding?.authoredCueDismissed?.(battle)===false;
    let authoredCue=null;
    const commitOpenEditors = [];
    const reveal = control("Раскрыть бой", () => {
      if (!choice.attack || !choice.defense) return;
      commitOpenEditors.forEach(commit => commit());
      const outcome = Game.Conflict?.commitLocalDraftExchange?.(
        battle.id, choice.attack.index, choice.defense.index,
        {attack: choice.attack.text, defense: choice.defense.text,
          attackVariant: choice.attack.variant, defenseVariant: choice.defense.variant}
      );
      if (outcome?.ok) {
        UI.requestRenderAll?.();
        requestAnimationFrame(() => document.getElementById(resultId(battle.id))?.querySelector("h3")?.focus({preventScroll:true}));
      } else {
        status.textContent = "Не удалось раскрыть спор. Проверь, не завершился ли он.";
      }
    });
    reveal.classList.add("localDraftReveal");
    const update = () => {
      reveal.disabled = !choice.attack || !choice.defense;
      if(authoredCue)authoredCue.hidden=!choice.attack&&!choice.defense;
    };
    const group = (key, label, options) => {
      const box = el("div", null, "localDraftBubble isMine isPick");
      box.dataset.duelSide = "me";
      const row = el("div", null, "localDraftChoices");
      row.setAttribute("role", "group");
      row.setAttribute("aria-label", label);
      const mark = () => {
        box.dataset.duelTone = "plain";
        const selected = choice[key];
        phrase.textContent = selected?.text || "";
        phrase.hidden = !selected;
        buttons.forEach((n, j) => n.setAttribute("aria-pressed", String(selected?.index === j)));
      };
      let editor;
      let cancel;
      const finishEdit = (save, focus) => {
        if (!editor) return;
        const input = editor;
        editor = null;
        if (save && choice[key]) choice[key].text = Draft.cleanLine(input.value) || choice[key].text;
        cancel.remove();
        cancel = null;
        input.remove();
        mark();
        if (focus) phrase.focus({preventScroll: true});
      };
      commitOpenEditors.push(() => finishEdit(true, false));
      const phrase = control("", () => {
        if (!choice[key] || editor || battle.resolved || battle.finished) return;
        editor = el("textarea", null, "localDraftPhraseEditor");
        editor.dataset.localDraftControl = "true";
        editor.setAttribute("aria-label", "Редактировать реплику: " + label);
        editor.rows = 2;
        editor.maxLength = Draft.MAX_LINE_LENGTH;
        editor.value = choice[key].text;
        editor.addEventListener("click", event => event.stopPropagation());
        cancel = control("✕", () => finishEdit(false, true));
        cancel.classList.add("localDraftEditCancel");
        cancel.setAttribute("aria-label", "Отменить редактирование реплики: " + label);
        // Keep pointer activation from blurring and saving the draft before click.
        const keepEditorFocus = event => event.preventDefault();
        cancel.addEventListener("pointerdown", keepEditorFocus);
        cancel.addEventListener("mousedown", keepEditorFocus);
        // Tab may move focus to Cancel without deciding whether to keep the edit.
        editor.addEventListener("blur", event => {
          if (event.relatedTarget !== cancel) finishEdit(true, false);
        });
        cancel.addEventListener("blur", event => {
          if (event.relatedTarget !== editor) finishEdit(true, false);
        });
        editor.addEventListener("keydown", event => {
          if (event.isComposing || (event.key !== "Escape" && (event.key !== "Enter" || event.shiftKey))) return;
          event.preventDefault();
          event.stopPropagation();
          finishEdit(event.key === "Enter", true);
        });
        phrase.after(editor);
        editor.after(cancel);
        phrase.hidden = true;
        editor.focus({preventScroll: true});
      });
      phrase.classList.add("localDraftPreview");
      phrase.title = "Редактировать реплику";
      const buttons = options.map((text, i) => {
        const button = control(text, () => {
          if (battle.resolved || battle.finished) return;
          finishEdit(true, false);
          const prev = choice[key];
          const variant = prev?.index === i ? (prev.variant + 1) % Draft.LINE_VARIANTS : 0;
          choice[key] = {index: i, variant, text: Draft.playerLine(key, i, incoming, variant)};
          mark();
          update();
        });
        row.append(button);
        return button;
      });
      box.append(caption(label, ""), phrase, row);
      mark();
      turns.append(box);
    };
    const hidden = role => turns.append(bubble(npcName, role, "Скрыто", false, true));
    if (incoming) {
      hidden("Атака");
      group("defense", "Я защищаюсь", defenseChoices);
      group("attack", "В ответ я", attackChoices);
      hidden("Защита");
    } else {
      group("attack", "Я", attackChoices);
      hidden("Защита");
      hidden("Атака");
      group("defense", "Я защищаюсь", defenseChoices);
    }
    Array.from(turns.children).forEach((row, step) => { row.dataset.duelStep = String(step + 1); });
    if(authoredCueAllowed){
      authoredCue=el("aside",null,"localDraftAuthoredCue");
      authoredCue.setAttribute("role","note");
      authoredCue.style.gridColumn="1 / -1";
      authoredCue.style.minWidth="0";
      authoredCue.style.overflowWrap="anywhere";
      const copy=el("p","Выбранную реплику можно отредактировать. Это необязательно.");
      const dismiss=control("×",()=>{
        // Even on storage refusal, do not trap the player in this optional UI.
        Game.MiniOnboarding?.dismissAuthoredCue?.(battle);
        authoredCue.remove();
      });
      dismiss.setAttribute("aria-label","Скрыть подсказку о редактировании реплики");
      dismiss.style.minHeight="44px";
      dismiss.style.minWidth="44px";
      authoredCue.append(copy,dismiss);
      turns.append(authoredCue);
    }
    update();
    card.append(reveal, status);
    return true;
  };
})();
