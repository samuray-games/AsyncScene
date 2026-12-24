/* Versioned local NPC exchange from approved two-role draft, not a PvP authority. */
(function (root) {
  "use strict";
  const ATTACK = Object.freeze(["Наезд", "Предъява", "Подкол"]);
  const DEFENSE = Object.freeze(["Спокойно", "Обычно", "Агрессивно"]);
  const OPEN = Object.freeze(["Ты за собственные слова вообще отвечаешь?", "Ты обещал показать результат. Где он?", "Ты, похоже, принёс на спор только уверенность."]);
  const REPLY = Object.freeze(["Говори по делу. Громче не значит убедительнее.", "Стоп. Назови хоть один факт, который это подтверждает.", "Шуму как от грозы, а дождя ни капли."]);
  const PARRY = Object.freeze(["Я выслушал. Теперь давай без ярлыков.", "Так. А что конкретно ты мне предъявляешь?", "Не переводи стрелки. Отвечай за свои слова."]);
  const VARIANTS = Object.freeze({
    open: [
      ["Ты сам уверен в том, что сказал?", "Давай прямо: ты готов за это ответить?"],
      ["Где подтверждение? Пока я слышу только обещание.", "Ты сказал, что всё готово. Покажи, что получилось."],
      ["Смело сказано. Факты ещё в пути?", "Уверенности на троих. А доказательства где?"]
    ],
    reply: [
      ["Сбавь тон и ответь на вопрос.", "Громкость я оценил. Теперь по существу."],
      ["Что именно ты можешь подтвердить?", "Назови пример, а не вывод за всех."],
      ["С вступлением всё ясно. А аргумент будет?", "Громкая была реплика. Смысл, видимо, шёпотом."]
    ],
    defense: [
      ["Я тебя услышал. Давай обсудим сам вопрос.", "Спокойно. Скажи, что тебя задело, без обвинений."],
      ["Уточни, в чём именно проблема.", "Давай по порядку: что именно я сделал не так?"],
      ["Не решай за меня, что я делал. Говори за себя.", "Стоп. На личности не переходи, отвечай по делу."]
    ]
  });
  const LINE_VARIANTS = 3;
  const MAX_LINE_LENGTH = 240;
  const cleanLine = text => typeof text === "string" ? text.slice(0, MAX_LINE_LENGTH).trim() : "";
  const TARGET = Object.freeze([1, 2, 0]);
  const valid = x => Number.isInteger(x) && x >= 0 && x < 3;
  function playerLine(kind, index, incoming, variant = 0) {
    if (!valid(index)) return "";
    const mode = kind === "defense" ? "defense" : incoming ? "reply" : "open";
    if (valid(variant) && variant > 0) return VARIANTS[mode][index][variant - 1];
    return (mode === "defense" ? PARRY : mode === "reply" ? REPLY : OPEN)[index];
  }
  // Local Russian templates: compare ordered words/symbols, not punctuation or case.
  const localWordSignature = text => JSON.stringify(text.normalize("NFKC").toLowerCase()
    .replace(/\p{P}/gu, "").match(/[\p{L}\p{M}\p{N}]+|\p{Extended_Pictographic}(?:\uFE0F|\p{M}|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*|\p{S}/gu) || []);
  function judge(attack, defense, npcAttack, npcDefense) {
    if (![attack, defense, npcAttack, npcDefense].every(valid)) return null;
    const ours = TARGET[attack] === npcDefense;
    const theirs = TARGET[npcAttack] === defense;
    return Object.freeze({ours, theirs, verdict: ours === theirs ? "draw" : ours ? "win" : "lose"});
  }
  function reveal(attack, defense, incoming, playerLines) {
    const npcAttack = incoming ? 0 : 1;
    const npcDefense = incoming ? 1 : 0;
    const judged = judge(attack, defense, npcAttack, npcDefense);
    if (!judged) return null;
    const npcHit = incoming ? "Ты опять громче всех, а толку от тебя ноль." : "Ты сам сорвал срок, а теперь ищешь крайнего.";
    const npcParry = incoming ? "С этим я не согласен. Ты даже не спросил, что случилось." : "Я не обещал делать всё за тебя. Покажи, где такое было.";
    const attackTemplate = playerLine("attack", attack, incoming, playerLines?.attackVariant);
    const defenseTemplate = playerLine("defense", defense, incoming, playerLines?.defenseVariant);
    const attackLine = cleanLine(playerLines?.attack) || attackTemplate;
    const defenseLine = cleanLine(playerLines?.defense) || defenseTemplate;
    const authoredText = localWordSignature(attackLine) !== localWordSignature(attackTemplate)
      || localWordSignature(defenseLine) !== localWordSignature(defenseTemplate);
    const sequence = incoming
      ? [["npc","Атака",npcHit],["me","Защита",defenseLine],["me","Ответ",attackLine],["npc","Защита",npcParry]]
      : [["me","Атака",attackLine],["npc","Защита",npcParry],["npc","Ответ",npcHit],["me","Защита",defenseLine]];
    const attackWhy = judged.ours
      ? ["Твой прямой вопрос заставил его отвечать по делу.","Ты попросил подтверждение, а предъявить ему оказалось нечего.","Подкол сбил его с заготовленной реплики."][attack]
      : ["На нажим он ответил тем же и не уступил.","Он ушёл от предъявы в оправдания вместо ответа на вопрос.","Он не зацепился за шутку и продолжил по-своему."][attack];
    const defenseWhy = judged.theirs
      ? ["Ты не стал повышать голос, но не остановил напор.","Ты попросил конкретики, но он уже навязал свой тон.","Ты ответил жёстко, но дал ему увести спор в сторону."][defense]
      : ["Ты не подхватил его тон и не дал перевести разговор на личности.","Ты попросил конкретики вместо того, чтобы оправдываться.","Ты сразу обозначил границу и не дал ему раскрутить нажим."][defense];
    const alternate = ATTACK.findIndex((_, i) => i !== attack && judge(i, defense, npcAttack, npcDefense).verdict === "win");
    const defenseAlternate = DEFENSE.findIndex((_, i) => i !== defense && !judge(attack, i, npcAttack, npcDefense).theirs);
    const alternative = judged.verdict !== "win" && alternate >= 0
      ? ["Эх! Если бы в этом раунде ты наехал, ты бы выиграл.","Эх! Если бы в этом раунде ты кинул предъяву, ты бы выиграл.","Эх! Если бы в этом раунде ты сделал подкол, ты бы выиграл."][alternate]
      : judged.theirs && defenseAlternate >= 0
        ? "Защита «"+DEFENSE[defenseAlternate].toLowerCase()+"» помогла бы не пропустить выпад." : "";
    const scene = judged.verdict === "win" ? "Соперник уже приготовился ответить, но промолчал. Площадь на секунду притихла."
      : judged.verdict === "lose" ? "Твоя реплика прозвучала, но последнее слово осталось за соперником."
      : judged.ours ? "Оба нашли слабое место. Ни одна реплика не перевесила."
      : "Оба отбили выпады, и спор выдохся.";
    return Object.freeze({ ...judged, authoredText, sequence, attack, defense, npcAttack, npcDefense, attackWhy, defenseWhy, alternative, scene });
  }
  const api = Object.freeze({ATTACK, DEFENSE, LINE_VARIANTS, MAX_LINE_LENGTH, cleanLine, judge, reveal, playerLine});
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root && root.Game) root.Game.LocalDraftDuel = api;
})(typeof window !== "undefined" ? window : null);
