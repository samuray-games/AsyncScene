// Exact existing first-battle lines from AsyncScene/Web/conflict/local-draft-duel.js.
// The test compares the source so this server module cannot silently drift.
const FIRST_BATTLE_LINES = {
  "open": [
    "Ты за собственные слова вообще отвечаешь?",
    "Ты обещал показать результат. Где он?",
    "Ты, похоже, принёс на спор только уверенность."
  ],
  "reply": [
    "Говори по делу. Громче не значит убедительнее.",
    "Стоп. Назови хоть один факт, который это подтверждает.",
    "Шуму как от грозы, а дождя ни капли."
  ],
  "defense": [
    "Я выслушал. Теперь давай без ярлыков.",
    "Так. А что конкретно ты мне предъявляешь?",
    "Не переводи стрелки. Отвечай за свои слова."
  ]
};
export function playerLine(channel,index,incoming) {
  if (!Number.isInteger(index) || index < 0 || index > 2) return "";
  return FIRST_BATTLE_LINES[channel === "defense" ? "defense" : incoming ? "reply" : "open"][index];
}
