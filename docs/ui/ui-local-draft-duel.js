/* Participant view for an actual local NPC battle, rendered in the chat host. */
(() => {
  const Game = window.Game;
  const UI = Game && Game.UI;
  const Draft = Game && Game.LocalDraftDuel;
  if (!UI || !Draft) return;
  const picks = new WeakMap();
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
  UI.isLocalDuelPointerHeld = () => pointerHeld;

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
  const tone = (role, index) => role === "Защита"
    ? ["calm", "ordinary", "firm"][index]
    : ["pressure", "claim", "joke"][index];
  const resultId = id => "chat-duel-result-" + String(id);
  UI.localDraftDuelResultId = resultId;
  const caption = (who, role) => {
    const cap = el("div", null, "localDraftCaption");
    cap.append(el("strong", who), el("span", role));
    return cap;
  };
  const bubble = (who, role, text, mine, tint) => {
    const row = el("div", null, "localDraftBubble " + (mine ? "isMine" : "isNpc"));
    row.dataset.duelTone = tint || "hidden";
    row.append(caption(who, role), el("p", text));
    return row;
  };
  UI.renderLocalDraftDuel = (card, battle, npcName) => {
    const incoming = battle.fromThem === true;
    const turn = battle.localDraftExchange;
    const attackChoices = ["наезжаю", "кидаю предъяву", "делаю подкол"];
    const defenseChoices = ["спокойно", "обычно", "агрессивно"];
    if (!turn && (battle.finished || battle.resolved)) return false;
    card.classList.add("localDraftCard");
    card.append(el("h2", incoming ? npcName + " вызывает тебя" : "Ты вызвал: " + npcName));
    if (!turn) card.append(el("p", incoming ? "Его реплики откроются после твоего выбора." : "Выбери атаку и защиту.", "localDraftHint"));
    const turns = el("div", null, "localDraftTurns");
    card.append(turns);
    if (turn) {
      for (const [side, type, text] of turn.sequence) {
        const mine = side === "me";
        const role = type === "Защита" ? "Защита" : "Атака";
        const index = mine ? (role === "Защита" ? turn.defense : turn.attack)
          : role === "Защита" ? (incoming ? 1 : 0) : (incoming ? 0 : 1);
        const name = mine ? (role === "Защита" ? "Я защищаюсь" : incoming ? "В ответ я" : "Я") : npcName;
        turns.append(bubble(name, mine ? "" : role, text, mine, tone(role, index)));
      }
      const title = turn.verdict === "win" ? "Ты выиграл спор"
        : turn.verdict === "lose" ? npcName + " выиграл спор" : "Спор закончился вничью";
      const result = el("section", null, "localDraftResult");
      result.id = resultId(battle.id);
      result.setAttribute("aria-label", "Итог спора");
      const heading = el("h3", title);
      heading.tabIndex = -1;
      result.append(heading, el("p", turn.scene));
      const coach = el("div", null, "localDraftCoach");
      coach.append(el("h4", "Разбор спора"));
      const attack = el("p", (incoming ? "Твой ответ: " : "Твой первый ход: ") + Draft.ATTACK[turn.attack] + ". " + turn.attackWhy);
      const defense = el("p", "Ты защищался " + Draft.DEFENSE[turn.defense].toLowerCase() + ". " + turn.defenseWhy);
      if (incoming) coach.append(defense, attack);
      else coach.append(attack, defense);
      if (turn.alternative) coach.append(el("p", turn.alternative));
      coach.append(el("p", "В жизни: прежде чем язвить в ответ, попробуй попросить один конкретный пример. Так проще вернуть разговор к делу."));
      result.append(coach);
      card.append(result);
      return true;
    }
    const choice = picks.get(battle) || {};
    picks.set(battle, choice);
    const status = el("div");
    status.setAttribute("role", "status");
    const reveal = control("Раскрыть бой", () => {
      if (!Number.isInteger(choice.attack) || !Number.isInteger(choice.defense)) return;
      const outcome = Game.Conflict?.commitLocalDraftExchange?.(battle.id, choice.attack, choice.defense);
      if (outcome?.ok) {
        UI.requestRenderAll?.();
        requestAnimationFrame(() => document.getElementById(resultId(battle.id))?.querySelector("h3")?.focus({preventScroll:true}));
      } else {
        status.textContent = "Не удалось раскрыть спор. Проверь, не завершился ли он.";
      }
    });
    reveal.classList.add("localDraftReveal");
    const update = () => { reveal.disabled = !Number.isInteger(choice.attack) || !Number.isInteger(choice.defense); };
    const group = (key, label, options) => {
      const role = key === "attack" ? "Атака" : "Защита";
      const box = el("div", null, "localDraftBubble isMine isPick");
      const row = el("div", null, "localDraftChoices");
      row.setAttribute("role", "group");
      row.setAttribute("aria-label", label);
      const mark = () => {
        box.dataset.duelTone = tone(role, choice[key]) || "ready";
        const text = Draft.playerLine?.(key, choice[key], incoming);
        phrase.textContent = text || "";
        phrase.hidden = !text;
        buttons.forEach((n, j) => n.setAttribute("aria-pressed", String(choice[key] === j)));
      };
      const phrase = el("p", null, "localDraftPreview");
      const buttons = options.map((text, i) => {
        const button = control(text, () => {
          if (battle.resolved || battle.finished) return;
          choice[key] = i;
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
    const hidden = role => turns.append(bubble(npcName, role, "Скрыто", false));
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
    update();
    card.append(reveal, status);
    return true;
  };
})();
