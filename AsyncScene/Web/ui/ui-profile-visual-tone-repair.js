// Stage 6 final presentation authority v4.
// Presentation-only: one canonical profile layer and one unified stat-toast pipeline.
// Gameplay, economy, battle rules, NPC behavior, state, persistence and outcomes are untouched.
window.Game = window.Game || {};

(function installStage6FinalPresentationV4() {
  const Game = window.Game;
  const Data = Game.Data;
  const UI = Game.UI;
  const OriginalSystem = Game.System;
  const Util = Game.Util || {};

  if (!Data || !UI || !OriginalSystem) {
    console.error("STAGE6_FINAL_PRESENTATION_V4_INSTALL_FAILED", {
      hasData: !!Data,
      hasUI: !!UI,
      hasSystem: !!OriginalSystem
    });
    return;
  }

  Game.__DEV = Game.__DEV || {};
  if (Game.__DEV.__stage6FinalPresentationV4Installed) return;

  const BUILD_TAG = "build_2026_07_23_stage6_final_presentation_v4";
  const SMOKE_VERSION = "stage6_final_presentation_v20260723_004";
  const PROFILE_KEYS = Object.freeze(["boomer", "genX", "millennial", "zoomer", "alpha"]);
  const STAT_KINDS = Object.freeze(["points", "rep", "influence", "wins"]);
  const STAT_ICONS = Object.freeze({ points: "💰", rep: "⭐", influence: "⚡", wins: "🏆" });
  const COALESCE_MS = 90;
  const STARTUP_NAME_STORAGE_KEY = "stage7_startup_stat_name_toasts_v5";
  const parseInteger = (value, fallback = null) => {
    if (typeof Util.parseInteger === "function") return Util.parseInteger(value, fallback);
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? parsed : fallback;
  };

  const CONTROL_COPY = Object.freeze({
    millennial: Object.freeze({
      chatPlaceholder: "Напиши сообщение",
      chatSend: "Отправить",
      dmPlaceholder: "Напиши в личку",
      dmSend: "Отправить",
      dmHeader: "Личка",
      battlesHeader: "Споры",
      eventsHeader: "События",
      menu: "Меню",
      attackBadge: "Аргумент",
      defenseBadge: "Контраргумент",
      opponentArgLabel: "Аргумент соперника",
      ownDefenseLabel: "Твой контраргумент",
      dismiss: "Отойти",
      escape: "Уйти"
    }),
    zoomer: Object.freeze({
      chatPlaceholder: "Что скажешь?",
      chatSend: "Кинуть",
      dmPlaceholder: "В личку",
      dmSend: "Кинуть",
      dmHeader: "ЛС",
      battlesHeader: "Баттлы",
      eventsHeader: "Движ",
      menu: "Меню",
      attackBadge: "Аргумент",
      defenseBadge: "Контра",
      opponentArgLabel: "Аргумент соперника",
      ownDefenseLabel: "Твоя контра",
      dismiss: "Отойти",
      escape: "Уйти"
    }),
    alpha: Object.freeze({
      chatPlaceholder: "чат...",
      chatSend: "Отправить",
      dmPlaceholder: "в личку...",
      dmSend: "Отправить",
      dmHeader: "Личка",
      battlesHeader: "Бои",
      eventsHeader: "Ивенты",
      menu: "Меню",
      attackBadge: "Ход",
      defenseBadge: "Ответ",
      opponentArgLabel: "Ход соперника",
      ownDefenseLabel: "Мой ответ",
      dismiss: "Стоп",
      escape: "Уйти"
    }),
    boomer: Object.freeze({
      chatPlaceholder: "Введите сообщение",
      chatSend: "Отправить сообщение",
      dmPlaceholder: "Введите личное сообщение",
      dmSend: "Отправить",
      dmHeader: "Личные сообщения",
      battlesHeader: "Конфликты",
      eventsHeader: "События",
      menu: "Меню",
      attackBadge: "Аргумент",
      defenseBadge: "Ответ",
      opponentArgLabel: "Аргумент оппонента",
      ownDefenseLabel: "Ваш ответ",
      dismiss: "Отказаться",
      escape: "Выйти"
    }),
    genX: Object.freeze({
      chatPlaceholder: "Пиши сюда",
      chatSend: "Отправить",
      dmPlaceholder: "Пиши лично",
      dmSend: "Отправить",
      dmHeader: "Личка",
      battlesHeader: "Стычки",
      eventsHeader: "Что происходит",
      menu: "Меню",
      attackBadge: "Ход",
      defenseBadge: "Ответ",
      opponentArgLabel: "Что сказал соперник",
      ownDefenseLabel: "Твой ответ",
      dismiss: "Отказаться",
      escape: "Уйти"
    })
  });

  const NPC_VISIBLE_ROLE_LABELS = Object.freeze({
    BANDIT: Object.freeze({ boomer: "Грабитель", genX: "Бандит", millennial: "Гопник", zoomer: "Бандит", alpha: "Грабитель" }),
    TOXIC: Object.freeze({ boomer: "Скандалист", genX: "Провокатор", millennial: "Тролль", zoomer: "Токсик", alpha: "Токсик" }),
    COP: Object.freeze({ boomer: "Полицейский", genX: "Мент", millennial: "Коп", zoomer: "Коп", alpha: "Коп" }),
    CROWD: Object.freeze({ boomer: "Зеваки", genX: "Народ", millennial: "Толпа", zoomer: "Чат", alpha: "Чат" }),
    MAFIA: Object.freeze({ boomer: "Мафиози", genX: "Братва", millennial: "Мафия", zoomer: "Мафия", alpha: "Мафия" })
  });

  const COMBINED_RESPECT_COPY = Object.freeze({
    boomer: "Списана 1 монета. Репутация цели выросла на 1.",
    genX: "−1 из кармана. Цели +1 к репутации.",
    millennial: "Баланс −1. Цели +1 к репутации. Карма, но с бухгалтерией.",
    zoomer: "−1💰 тебе · +1⭐ цели. Баланс вселенной восстановлен.",
    alpha: "−1💰 / цели +1⭐"
  });

  const TEXT_OVERRIDES = Object.freeze({
    boomer: Object.freeze({
      escape_button_label: "Выйти −{X} 💰",
      events_header: "События",
      events_title: "События: {count}",
      battle_invite_title: "Конфликты",
      battle_action_accept: "Принять вызов",
      battle_action_decline: "Отказаться",
      battle_action_attack: "Атаковать",
      battle_action_rematch: "Предложить реванш",
      battle_action_report: "Сообщить",
      result_win: "Победа.",
      result_loss: "Поражение.",
      result_draw: "Ничья.",
      vote_majority: "Вы поддержали большинство.",
      vote_minority: "Вы оказались в меньшинстве.",
      dm_empty: "Личных сообщений пока нет.",
      dm_action_unavailable: "Действие недоступно.",
      events_empty: "Новых событий нет.",
      battles_empty: "Активных конфликтов нет.",
      cost_confirm_generic: "Потратить {cost} 💰?",
      battle_boost_action: "Усилить - {cost} 💰",
      argument_reroll_action: "Обновить аргументы - {cost} 💰",
      hint_weakness_action: "Подсказка - {cost} 💰",
      conflict_intervene_action: "Вмешаться - {cost} 💰",
      npc_force_event_action: "Запустить событие - {cost} 💰",
      dismiss_action: "Отказаться",
      report_false_repeat: "Повторное ложное сообщение. Репутация снижена на {rep}."
    }),
    genX: Object.freeze({
      escape_button_label: "Уйти −{X} 💰",
      events_header: "Что происходит",
      events_title: "Что происходит: {count}",
      battle_invite_title: "Стычки",
      battle_action_accept: "Вписаться",
      battle_action_decline: "Пас",
      battle_action_attack: "Атаковать",
      battle_action_rematch: "Ещё разок",
      battle_action_report: "Пожаловаться",
      result_win: "Нормально разобрались.",
      result_loss: "Вот это облом.",
      result_draw: "Разошлись по нулям.",
      vote_majority: "Ты оказался с большинством.",
      vote_minority: "Ты остался в меньшинстве.",
      dm_empty: "Пусто. Никто не пишет.",
      dm_action_unavailable: "Недоступно.",
      events_empty: "Тишина. Ничего не происходит.",
      battles_empty: "Разборок нет.",
      cost_confirm_generic: "Потратить {cost} 💰?",
      battle_boost_action: "Усилить - {cost} 💰",
      argument_reroll_action: "Другие аргументы - {cost} 💰",
      hint_weakness_action: "Подсказка - {cost} 💰",
      conflict_intervene_action: "Влезть - {cost} 💰",
      npc_force_event_action: "Подкинуть событие - {cost} 💰",
      dismiss_action: "Отказаться",
      report_false_repeat: "Опять мимо. Репутация −{rep}."
    }),
    millennial: Object.freeze({
      escape_button_label: "Уйти −{X} 💰",
      events_header: "События",
      events_title: "События ({count})",
      battle_invite_title: "Споры",
      battle_action_accept: "Принять",
      battle_action_decline: "Отклонить",
      battle_action_attack: "Атаковать",
      battle_action_rematch: "Реванш",
      battle_action_report: "Пожаловаться",
      result_win: "Победа. Можно выдохнуть.",
      result_loss: "Ну всё, приехали.",
      result_draw: "Ничья. Никто не победил, зато все устали.",
      vote_majority: "Ты с большинством. Сегодня демократия сработала.",
      vote_minority: "Ты в меньшинстве. Бывает.",
      dm_empty: "Пока пусто. Даже спама нет.",
      dm_action_unavailable: "Недоступно.",
      events_empty: "Событий нет. Подозрительно спокойно.",
      battles_empty: "Никто не зовёт спорить. Наслаждайся моментом.",
      cost_confirm_generic: "Потратить {cost} 💰?",
      battle_boost_action: "Усилить · {cost} 💰",
      argument_reroll_action: "Перебрать аргументы · {cost} 💰",
      hint_weakness_action: "Подсказка · {cost} 💰",
      conflict_intervene_action: "Вмешаться · {cost} 💰",
      npc_force_event_action: "Запустить событие · {cost} 💰",
      dismiss_action: "Отказаться",
      report_false_repeat: "Репутация −{rep}. Повторный ложный репорт остался в истории."
    }),
    zoomer: Object.freeze({
      escape_button_label: "Уйти −{X} 💰",
      events_header: "Движ",
      events_title: "Движ {count}",
      battle_invite_title: "Баттлы",
      battle_action_accept: "Залететь",
      battle_action_decline: "Скип",
      battle_action_attack: "Влететь",
      battle_action_rematch: "Рематч",
      battle_action_report: "Репорт",
      result_win: "W. Разнесли.",
      result_loss: "Нас вынесли 💀",
      result_draw: "По нулям.",
      vote_majority: "Ты с большинством. W.",
      vote_minority: "Ты против толпы 💀",
      dm_empty: "В личке тишина.",
      dm_action_unavailable: "Недоступно.",
      events_empty: "Движ пока спит.",
      battles_empty: "Баттлов нет.",
      cost_confirm_generic: "−{cost} 💰?",
      battle_boost_action: "Буст −{cost} 💰",
      argument_reroll_action: "Реролл −{cost} 💰",
      hint_weakness_action: "Хинт −{cost} 💰",
      conflict_intervene_action: "Вмешаться −{cost} 💰",
      npc_force_event_action: "Форснуть ивент −{cost} 💰",
      dismiss_action: "Отказаться",
      report_false_repeat: "опять репорт мимо 💀 · −{rep} репы"
    }),
    alpha: Object.freeze({
      tie_start: "Голос",
      tie_call_to_action: "Выбрать",
      tie_click_name_hint: "Имя",
      vote_ok: "Учтено",
      vote_already: "Уже",
      vote_fail: "Нет",
      events_header: "Ивенты",
      events_title: "Ивенты {count}",
      events_empty: "ивентов 0",
      events_panel_hint: "События.",
      battles_empty: "боёв 0",
      battle_invite_title: "Бои",
      battle_action_accept: "В бой",
      battle_action_decline: "Нет",
      battle_action_attack: "Ход",
      battle_action_rematch: "Ещё",
      battle_action_report: "Репорт",
      result_win: "W",
      result_loss: "L 💀",
      result_draw: "ничья =",
      vote_majority: "большинство W",
      vote_minority: "в меньшинстве 💀",
      dm_empty: "личка 0",
      dm_action_unavailable: "Нет.",
      battle_energy_locked_hint: "Нужно ⚡{energy}",
      cost_confirm_generic: "−{cost}💰?",
      events_close_extra: "Свернуть",
      events_clear_all: "Очистить",
      events_clear: "Очистить",
      events_done: "Готово",
      events_left: "{sec} сек",
      menu_title: "Меню",
      return_to_start: "На старт",
      menu_unavailable: "Нет.",
      goal_label: "Цель",
      battle_boost_action: "Буст −{cost}💰",
      argument_reroll_action: "Реролл −{cost}💰",
      hint_weakness_action: "Хинт −{cost}💰",
      conflict_intervene_action: "Вмешаться −{cost}💰",
      npc_force_event_action: "Форснуть ивент −{cost}💰",
      dismiss_action: "Нет",
      report_false_repeat: "опять мимо 💀 −{rep}⭐"
    })
  });

  const START_PROFILE_OVERRIDES = Object.freeze({
    boomer: Object.freeze({
      title: "полЕмия",
      start_title: "полЕмия",
      birth_digits_label: "Последние две цифры года рождения",
      digit_up_first: "Увеличить первую цифру",
      digit_down_first: "Уменьшить первую цифру",
      digit_up_second: "Увеличить вторую цифру",
      digit_down_second: "Уменьшить вторую цифру",
      profile_helper: "Это влияет только на оформление. Год рождения не сохраняется; стиль можно изменить позже.",
      fantasy_birth_label: "Какой год вам ближе по ощущениям?",
      async_value: "Здесь чужая ссора может неожиданно стать вашим делом.",
      no_simultaneous_required: "За кого вступиться, кому возразить и когда отступить — решаете вы.",
      start_continue: "Продолжить игру",
      start_start: "Начать",
      start_reset: "Сбросить выбор",
      rules_action: "Что за игра?",
      start_action: "Начать"
    }),
    genX: Object.freeze({
      title: "полЕмия",
      start_title: "полЕмия",
      birth_digits_label: "Две последние цифры года рождения",
      digit_up_first: "Увеличить первую цифру",
      digit_down_first: "Уменьшить первую цифру",
      digit_up_second: "Увеличить вторую цифру",
      digit_down_second: "Уменьшить вторую цифру",
      profile_helper: "Год нужен только для оформления. Не сохраняем. Стиль можно сменить потом.",
      fantasy_birth_label: "Год по ощущениям",
      async_value: "Зашёл узнать, что тут происходит. Уже кто-то выясняет отношения.",
      no_simultaneous_required: "Не лезть или ввязаться — решай сам.",
      start_continue: "Продолжить игру",
      start_start: "Начать",
      start_reset: "Сбросить",
      rules_action: "Что за игра?",
      start_action: "Начать"
    }),
    millennial: Object.freeze({
      title: "полЕмия",
      start_title: "полЕмия",
      birth_digits_label: "Последние 2 цифры года рождения",
      digit_up_first: "Увеличить первую цифру",
      digit_down_first: "Уменьшить первую цифру",
      digit_up_second: "Увеличить вторую цифру",
      digit_down_second: "Уменьшить вторую цифру",
      profile_helper: "Подбираем оформление по году. Сам год не храним, стиль можно сменить позже.",
      fantasy_birth_label: "А по ощущениям я из...",
      async_value: "Хотел просто почитать чат. А тебя уже втянули в спор.",
      no_simultaneous_required: "Встать на чью-то сторону легко. Разгрести последствия — сложнее.",
      start_continue: "Продолжить игру",
      start_start: "Начать",
      start_reset: "Сбросить выбор",
      rules_action: "Что за игра?",
      start_action: "Начать"
    }),
    zoomer: Object.freeze({
      title: "полЕмия",
      start_title: "полЕмия",
      birth_digits_label: "Последние 2 цифры года",
      digit_up_first: "Увеличить первую цифру",
      digit_down_first: "Уменьшить первую цифру",
      digit_up_second: "Увеличить вторую цифру",
      digit_down_second: "Уменьшить вторую цифру",
      profile_helper: "Это чисто для внешнего вида. Год не сохраняем, стиль можно сменить.",
      fantasy_birth_label: "по вайбу я из...",
      async_value: "Зашёл на минутку — уже кто-то устроил разбор.",
      no_simultaneous_required: "Впишешься, поддержишь или скипнешь?",
      start_continue: "Продолжить игру",
      start_start: "Начать",
      start_reset: "Сбросить",
      rules_action: "Что за игра?",
      start_action: "Начать"
    }),
    alpha: Object.freeze({
      title: "полЕмия",
      start_title: "полЕмия",
      birth_digits_label: "2 цифры года рождения",
      digit_up_first: "Увеличить первую цифру",
      digit_down_first: "Уменьшить первую цифру",
      digit_up_second: "Увеличить вторую цифру",
      digit_down_second: "Уменьшить вторую цифру",
      profile_helper: "это только стиль. год не сохраняем. сменить можно.",
      fantasy_birth_label: "по вайбу я из...",
      async_value: "в чате замес.",
      no_simultaneous_required: "ты в деле или мимо?",
      start_continue: "Продолжить игру",
      start_start: "Начать",
      start_reset: "Сброс",
      rules_action: "Что за игра?",
      start_action: "Начать"
    }),
  });

  const ALPHA_FROZEN_EXPECTED = Object.freeze({
    escape_button_label: "Уйти: −{X}💰",
    teach_sent_dm: "{student}: {arg}. -{cost}💰.",
    teach_sent_chat: "{teacher} → {student}: аргумент.",
    invite_open_hint: "Указать имя",
    invite_invalid: "Игрок: нет"
  });

  const PROFILE_TEXT_OVERRIDES = Object.freeze({
    boomer: Object.freeze({
      not_enough_money: "Недостаточно монет.",
      not_enough_stars: "Недостаточно репутации.",
      purchase_success: "Куплено.",
      sale_success: "Продажа готова.",
      reward_received: "Награда получена.",
      penalty_received: "Штраф применён.",
      generic_error: "Ошибка.",
      generic_success: "Готово.",
      money_received: "Деньги получены.",
      money_spent: "Деньги списаны.",
      money_changed_positive: "Баланс пополнен.",
      money_changed_negative: "Списано.",
      poverty_state: "Денег мало.",
      rich_state: "Денег достаточно.",
      bankrupt_state: "Денег нет.",
      income_event: "Доход получен.",
      expense_event: "Расход учтён.",
      economy_neutral: "Баланс без изменений.",
      reputation_increased: "Репутация выросла.",
      reputation_decreased: "Репутация снизилась.",
      reputation_unchanged: "Репутация без изменений.",
      respect_gained: "Уважение к вам выросло.",
      respect_lost: "Уважение снизилось.",
      disrespect_event: "Отношение ухудшилось.",
      reputation_high: "Репутация высокая.",
      reputation_low: "Репутация низкая.",
      reputation_recovered: "Репутация восстановлена.",
      reputation_damaged: "Репутация снижена."
    }),
    genX: Object.freeze({
      not_enough_money: "Денег не хватает.",
      not_enough_stars: "Репутации не хватает.",
      purchase_success: "Куплено. Деньги ушли.",
      sale_success: "Продажа готова.",
      reward_received: "Награда получена.",
      penalty_received: "Штраф применён.",
      generic_error: "Ошибка.",
      generic_success: "Готово.",
      money_received: "Деньги получены.",
      money_spent: "Деньги списаны.",
      money_changed_positive: "+{X} в карман.",
      money_changed_negative: "−{X}. Ну бывает.",
      poverty_state: "Денег мало.",
      rich_state: "Денег достаточно.",
      bankrupt_state: "Денег нет.",
      income_event: "Доход получен.",
      expense_event: "Расход учтён.",
      economy_neutral: "Баланс без изменений.",
      reputation_increased: "Репутация +{X}. Нормально.",
      reputation_decreased: "Репутация −{X}. Облом.",
      reputation_unchanged: "Репутация без изменений.",
      respect_gained: "Тебя зауважали.",
      respect_lost: "Уважение снизилось.",
      disrespect_event: "Отношение ухудшилось.",
      reputation_high: "Репутация высокая.",
      reputation_low: "Репутация низкая.",
      reputation_recovered: "Репутацию выправили.",
      reputation_damaged: "Репутация снижена."
    }),
    millennial: Object.freeze({
      not_enough_money: "Не хватает денег.",
      not_enough_stars: "Не хватает репутации.",
      purchase_success: "Куплено. Финансовая ответственность снова отложена.",
      sale_success: "Продажа готова.",
      reward_received: "Награда получена.",
      penalty_received: "Штраф применён.",
      generic_error: "Ошибка.",
      generic_success: "Готово.",
      money_received: "Деньги получены.",
      money_spent: "Деньги списаны.",
      money_changed_positive: "Баланс: +{X}. Наконец-то.",
      money_changed_negative: "Баланс: −{X}. Бюджет снова страдает.",
      poverty_state: "Денег мало.",
      rich_state: "Денег достаточно.",
      bankrupt_state: "Денег нет.",
      income_event: "Доход получен.",
      expense_event: "Расход учтён.",
      economy_neutral: "Баланс без изменений.",
      reputation_increased: "Репутация +{X}. Карма пошла вверх.",
      reputation_decreased: "Репутация −{X}. Интернет помнит всё.",
      reputation_unchanged: "Репутация без изменений.",
      respect_gained: "Уважение выросло. Карма плюс.",
      respect_lost: "Уважение снизилось.",
      disrespect_event: "Отношение ухудшилось.",
      reputation_high: "Репутация высокая.",
      reputation_low: "Репутация низкая.",
      reputation_recovered: "Репутация восстановилась. Цифровой след немного простил.",
      reputation_damaged: "Репутация снижена."
    }),
    zoomer: Object.freeze({
      not_enough_money: "Кошелёк пуст 💀",
      not_enough_stars: "Репы не хватает.",
      purchase_success: "Забрали. −💰.",
      sale_success: "Продажа готова.",
      reward_received: "Награда получена.",
      penalty_received: "Штраф применён.",
      generic_error: "Ошибка.",
      generic_success: "Готово.",
      money_received: "Деньги получены.",
      money_spent: "Деньги списаны.",
      money_changed_positive: "+{X} к банку 💸",
      money_changed_negative: "−{X} 💀",
      poverty_state: "Денег мало.",
      rich_state: "Денег достаточно.",
      bankrupt_state: "Денег нет.",
      income_event: "Доход получен.",
      expense_event: "Расход учтён.",
      economy_neutral: "Баланс без изменений.",
      reputation_increased: "Репа +{X} 📈",
      reputation_decreased: "Репа −{X} 💀",
      reputation_unchanged: "Репутация без изменений.",
      respect_gained: "Респект +.",
      respect_lost: "Уважение снизилось.",
      disrespect_event: "Отношение ухудшилось.",
      reputation_high: "Репутация высокая.",
      reputation_low: "Репутация низкая.",
      reputation_recovered: "Репа отхилилась.",
      reputation_damaged: "Репутация снизилась."
    }),
    alpha: Object.freeze({
      not_enough_money: "0 денег 💀",
      not_enough_stars: "⭐ мало",
      purchase_success: "куплено / −💰",
      sale_success: "Продано.",
      reward_received: "Награда.",
      penalty_received: "Штраф.",
      generic_error: "Ошибка.",
      generic_success: "Готово.",
      money_received: "Деньги получены.",
      money_spent: "Деньги списаны.",
      money_changed_positive: "+{X}💰 W",
      money_changed_negative: "−{X}💰 L",
      poverty_state: "Мало денег.",
      rich_state: "Денег хватает.",
      bankrupt_state: "Нет денег.",
      income_event: "Доход.",
      expense_event: "Расход.",
      economy_neutral: "Без изменений.",
      reputation_increased: "+{X}⭐ · аура ↑",
      reputation_decreased: "−{X}⭐ aura−",
      reputation_unchanged: "Без изменений.",
      respect_gained: "респект ↑",
      respect_lost: "Уважение снизилось.",
      disrespect_event: "Отношение хуже.",
      reputation_high: "Репутация высокая.",
      reputation_low: "Репутация низкая.",
      reputation_recovered: "репутация вернулась",
      reputation_damaged: "Репутация снижена."
    })
  });

  const LEGACY_SYSTEM_PHRASE_OVERRIDES = Object.freeze({
    zoomer: Object.freeze({
      "Кошелёк в нуле 💀": "Не хватает денег.",
      "Звёзд не завезли ⭐": "Не хватает репутации.",
      "Забрал. Минус монеты.": "Покупка готова.",
      "Слил в плюс.": "Продажа готова.",
      "Лут прилетел.": "Награда получена.",
      "Минуснули.": "Штраф применён.",
      "Что-то сломалось 🫠": "Ошибка.",
      "Есть.": "Готово.",
      "Монеты зашли.": "Деньги получены.",
      "Монеты ушли.": "Деньги списаны.",
      "Баланс подрос.": "Баланс вырос.",
      "Баланс просел.": "Баланс снизился.",
      "Кошелёк дышит на мемах.": "Денег мало.",
      "Кошелёк жирный.": "Денег достаточно.",
      "Финансовый ноль 💀": "Денег нет.",
      "Плюс к кассе.": "Доход получен.",
      "Кассу подрезало.": "Расход учтён.",
      "По монетам без движухи.": "Баланс без изменений.",
      "Репа подросла.": "Репутация выросла.",
      "Репа просела.": "Репутация снизилась.",
      "По репе без движухи.": "Репутация без изменений.",
      "Тебя начали респектить.": "Уважение выросло.",
      "Респект просел.": "Уважение снизилось.",
      "На тебя косо смотрят.": "Отношение ухудшилось.",
      "Репа на весу.": "Репутация высокая.",
      "Репа тонкая.": "Репутация низкая.",
      "Репа отлипла.": "Репутация восстановилась.",
      "Репу помяло.": "Репутация снизилась."
    }),
    alpha: Object.freeze({
      "Кошелёк в нуле 💀": "Нет денег.",
      "Есть.": "Готово."
    })
  });

  const SYSTEM_ROUTE_OVERRIDES = Object.freeze({
    boomer: Object.freeze({
      "errors.insufficientPoints": "Недостаточно монет.",
      "errors.pointsLowBattle": "Недостаточно монет.",
      "warnings.escapeNeedsPoints": "Недостаточно монет.",
      "notifications.escapePaid": "Списана 1 монета.",
      "notifications.escapeVoteCost": "Списано {escapeCost}.",
      "notifications.trainingSent": "Аргумент передан: {teacher} → {student}.",
      "systemEvents.joined": "{name} появился на площади.",
      "systemEvents.moved": "Вы перешли в локацию: {location}.",
      "systemEvents.battleChallenge": "{attackerName} [⚡{attackerInf}] бросил вызов.",
      "systemEvents.npcBattleStart": "{a} бросил вызов {b}.",
      "systemEvents.unlockBlack": "Открыты чёрные аргументы."
    }),
    genX: Object.freeze({
      "errors.insufficientPoints": "Денег не хватает.",
      "errors.pointsLowBattle": "Денег не хватает.",
      "warnings.escapeNeedsPoints": "Денег не хватает.",
      "notifications.escapePaid": "−1 из кармана.",
      "notifications.escapeVoteCost": "−{escapeCost} из кармана.",
      "notifications.trainingSent": "Аргумент: {teacher} → {student}.",
      "systemEvents.joined": "{name} пришёл на площадь.",
      "systemEvents.moved": "Перешёл: {location}.",
      "systemEvents.battleChallenge": "{attackerName} [⚡{attackerInf}] полез в спор.",
      "systemEvents.npcBattleStart": "{a} вызвал {b}.",
      "systemEvents.unlockBlack": "Чёрный уровень открыт."
    }),
    millennial: Object.freeze({
      "errors.insufficientPoints": "Недостаточно денег.",
      "errors.pointsLowBattle": "Недостаточно денег для конфликта.",
      "warnings.escapeNeedsPoints": "Не хватает денег, чтобы уйти.",
      "notifications.escapePaid": "Уход: −1.",
      "notifications.escapeVoteCost": "Уход: −{escapeCost}.",
      "notifications.trainingSent": "Аргумент передан: {teacher} → {student}.",
      "systemEvents.joined": "{name} появился на площади. Новый участник треда.",
      "systemEvents.moved": "Переход: {location}. Новая вкладка мира открыта.",
      "systemEvents.battleChallenge": "{attackerName} [⚡{attackerInf}] бросил вызов. Ну всё, начался тред.",
      "systemEvents.npcBattleStart": "{a} вызывает {b}. NPC тоже решили выяснить отношения.",
      "systemEvents.unlockBlack": "Чёрные аргументы открыты. Финальный босс риторики найден."
    }),
    zoomer: Object.freeze({
      "errors.insufficientPoints": "Не хватает денег.",
      "errors.pointsLowBattle": "Не хватает денег.",
      "warnings.escapeNeedsPoints": "Не хватает денег.",
      "notifications.escapePaid": "Уход: −1.",
      "notifications.escapeVoteCost": "Уход: −{escapeCost}.",
      "notifications.trainingSent": "Аргумент: {teacher} → {student}.",
      "systemEvents.joined": "{name} залетел на площадь.",
      "systemEvents.moved": "Мув → {location}.",
      "systemEvents.battleChallenge": "{attackerName} [⚡{attackerInf}] залетел в баттл.",
      "systemEvents.npcBattleStart": "{a} vs {b}. го.",
      "systemEvents.unlockBlack": "⚫ аргументы открыты. имба."
    }),
    alpha: Object.freeze({
      "errors.insufficientPoints": "Нет денег.",
      "errors.pointsLowBattle": "Нет денег.",
      "warnings.escapeNeedsPoints": "Нет денег.",
      "notifications.escapePaid": "Уход −1.",
      "notifications.escapeVoteCost": "Уход −{escapeCost}.",
      "notifications.trainingSent": "{teacher} → {student}: аргумент.",
      "systemEvents.joined": "{name} в игре.",
      "systemEvents.moved": "→ {location}",
      "systemEvents.battleChallenge": "{attackerName} ⚡{attackerInf}: 1v1",
      "systemEvents.npcBattleStart": "{a} vs {b} · го",
      "systemEvents.unlockBlack": "⚫ макс ✓"
    })
  });

  function activeProfile() {
    const raw = typeof Data.getUiProfile === "function" ? Data.getUiProfile() : Data.UI_PROFILE;
    const normalized = typeof Data.normalizeUiProfile === "function"
      ? Data.normalizeUiProfile(raw)
      : String(raw || "").trim();
    if (normalized === "genX") return normalized;
    const key = String(normalized || "").trim().toLowerCase();
    if (key === "genx") return "genX";
    return PROFILE_KEYS.includes(key) ? key : "millennial";
  }

  function normalizeProfileKey(profile) {
    const raw = String(profile || "").trim();
    if (raw === "genX" || raw.toLowerCase() === "genx") return "genX";
    const key = raw.toLowerCase();
    return PROFILE_KEYS.includes(key) ? key : "millennial";
  }

  function renderSimpleTemplate(template, ctx) {
    const vars = ctx && typeof ctx === "object" ? ctx : {};
    return String(template || "").replace(/\{([A-Za-z0-9_]+)\}/g, (_, key) => (
      Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : ""
    )).replace(/\s+([.,!?;:])/g, "$1").trim();
  }

  function patchProfileDictionaries() {
    const texts = Data.TEXTS || (Data.TEXTS = {});
    const millennialBase = texts.millennial || texts.genz || {};
    const boomerBase = texts.boomer || millennialBase;
    const genXBase = texts.genX || texts.genx || millennialBase;
    const zoomerBase = texts.zoomer || millennialBase;
    const alphaBase = texts.alpha || millennialBase;

    texts.boomer = Object.freeze({ ...boomerBase, ...TEXT_OVERRIDES.boomer });
    texts.genX = Object.freeze({ ...genXBase, ...TEXT_OVERRIDES.genX });
    texts.millennial = Object.freeze({ ...millennialBase, ...TEXT_OVERRIDES.millennial });
    texts.default = texts.millennial;
    texts.zoomer = Object.freeze({ ...zoomerBase, ...TEXT_OVERRIDES.zoomer });
    texts.alpha = Object.freeze({ ...alphaBase, ...TEXT_OVERRIDES.alpha });

    const starts = Data.START_SCREEN_PROFILE_TEXTS || {};
    const startBase = starts.millennial || {};
    const startFor = (profile) => Object.freeze({
      ...startBase,
      ...(starts[profile] || {}),
      ...START_PROFILE_OVERRIDES[profile],
      "introLines[0]": START_PROFILE_OVERRIDES[profile].async_value,
      "introLines[1]": START_PROFILE_OVERRIDES[profile].no_simultaneous_required,
      "introLines[2]": "",
      economyHonestyLine: ""
    });
    Data.START_SCREEN_PROFILE_TEXTS = Object.freeze({
      ...starts,
      boomer: startFor("boomer"),
      genX: Object.freeze({
        ...startBase,
        ...(starts.genX || starts.genx || {}),
        ...START_PROFILE_OVERRIDES.genX,
        "introLines[0]": START_PROFILE_OVERRIDES.genX.async_value,
        "introLines[1]": START_PROFILE_OVERRIDES.genX.no_simultaneous_required,
        "introLines[2]": "",
        economyHonestyLine: ""
      }),
      millennial: startFor("millennial"),
      zoomer: startFor("zoomer"),
      alpha: startFor("alpha")
    });
  }

  function canonicalizeLegacySystemPhrase(profile, text) {
    const source = String(text == null ? "" : text);
    const bucket = LEGACY_SYSTEM_PHRASE_OVERRIDES[profile];
    return bucket && Object.prototype.hasOwnProperty.call(bucket, source) ? bucket[source] : source;
  }

  function canonicalSystemText(profile, kind, code, ctx) {
    const groupAliases = {
      error: "errors", errors: "errors", warning: "warnings", warnings: "warnings",
      notification: "notifications", notifications: "notifications",
      event: "systemEvents", events: "systemEvents", systemEvent: "systemEvents", systemEvents: "systemEvents"
    };
    const group = groupAliases[String(kind || "").trim()] || String(kind || "").trim();
    const routeKey = `${group}.${String(code || "").trim()}`;
    const bucket = SYSTEM_ROUTE_OVERRIDES[profile] || SYSTEM_ROUTE_OVERRIDES.millennial;
    if (Object.prototype.hasOwnProperty.call(bucket, routeKey)) return renderSimpleTemplate(bucket[routeKey], ctx);
    return canonicalizeLegacySystemPhrase(profile, OriginalSystem.say(kind, code, ctx));
  }

  function installSystemPresentationRouting() {
    const old = Game.System;
    if (!old || old.__stage6FinalPresentationV4Wrapped) return;

    const wrappedProfileText = function stage6ProfileTextV4(key, ctx) {
      const profile = activeProfile();
      const bucket = PROFILE_TEXT_OVERRIDES[profile];
      if (bucket && Object.prototype.hasOwnProperty.call(bucket, String(key || ""))) {
        return renderSimpleTemplate(bucket[String(key || "")], ctx);
      }
      return canonicalizeLegacySystemPhrase(profile, old.profileText(key, ctx));
    };

    const wrappedSay = function stage6SystemSayV4(kind, code, ctx) {
      return canonicalSystemText(activeProfile(), kind, code, ctx);
    };

    const wrappedPolicy = function stage6DeliveryPolicyV4(kind, code, ctx) {
      const base = old.deliveryPolicy(kind, code, ctx);
      return { ...base, text: wrappedSay(kind, code, ctx) };
    };

    const wrappedDeliver = function stage6DeliverV4(kind, code, ctx, opts) {
      const policy = wrappedPolicy(kind, code, ctx);
      const options = opts && typeof opts === "object" ? opts : {};
      const currentUI = Game.UI;
      if (policy.devLog && Game.__DEV && Array.isArray(Game.__DEV.systemLog)) {
        try { Game.__DEV.systemLog.push({ kind: policy.kind, code: policy.code, text: policy.text, ts: Date.now() }); } catch (_) {}
      }
      if (options.silentIncoming && policy.panel && currentUI && typeof currentUI.pushIncomingSystem === "function") {
        currentUI.pushIncomingSystem(policy.panel, policy.kind, policy.code, ctx, { ...options, text: policy.text, policy });
        return policy;
      }
      if (policy.toast && currentUI && typeof currentUI.showStatToast === "function") {
        const routeKind = String(kind || "").trim();
        const actionFeedback = /^(errors?|warnings?)$/.test(routeKind) ||
          (/^(notifications?)$/.test(routeKind) &&
            (code === "escapePaid" || code === "escapeVoteCost"));
        currentUI.showStatToast(policy.statKind, policy.text, { actionFeedback });
        return policy;
      }
      if (policy.chat && currentUI && typeof currentUI.pushSystem === "function") {
        currentUI.pushSystem(policy.text, { ...options, routed: true, policy });
        return policy;
      }
      return policy;
    };

    Game.System = Object.freeze({
      ...old,
      say: wrappedSay,
      profileText: wrappedProfileText,
      deliveryPolicy: wrappedPolicy,
      route: wrappedPolicy,
      deliver: wrappedDeliver,
      __stage6FinalPresentationV4Wrapped: true,
      __stage6FinalPresentationOriginal: old
    });
  }

  function cleanOwnIcon(kind, text) {
    const icon = STAT_ICONS[String(kind || "").trim()];
    let value = String(text == null ? "" : text);
    if (icon) value = value.split(icon).join("");
    return value.replace(/\s{2,}/g, " ").replace(/\s+([.,!?;:])/g, "$1").trim();
  }

  function containsTargetReference(text) {
    return /(?:^|[^\p{L}\p{N}_])(?:цель|цели)(?=$|[^\p{L}\p{N}_])/iu.test(String(text || ""));
  }

  function parseDeltaCandidate(kind, text) {
    if (!STAT_KINDS.includes(String(kind || ""))) return null;
    const cleaned = cleanOwnIcon(kind, text).replace(/−/g, "-");
    if (containsTargetReference(cleaned)) return null;
    const signed = cleaned.match(/([+-])\s*(\d+)/);
    if (signed) {
      const n = parseInteger(signed[2], null);
      if (Number.isFinite(n) && n > 0) return signed[1] === "-" ? -n : n;
    }
    const unsigned = cleaned.match(/\b(\d+)\b/);
    if (!unsigned) return null;
    const n = parseInteger(unsigned[1], null);
    if (!Number.isFinite(n) || n <= 0) return null;
    if (/(потрат|списан|уменьш|сниз|расход|штраф|оплат|стоим|минус|ушл)/i.test(cleaned)) return -n;
    if (/(получ|увелич|вырос|рост|доход|возврат|награ|плюс|пришл)/i.test(cleaned)) return n;
    return null;
  }

  function emptyBurst() {
    return { authoritative: Object.create(null), candidates: Object.create(null), messages: [] };
  }

  const toastState = {
    pending: emptyBurst(),
    visible: { deltas: Object.create(null), messages: [], lastUpdateAt: 0 },
    flushTimer: null,
    el: null,
  };

  const deltaToastStates = Object.create(null);
  let startupNameLifecycleStarted = false;
  let startupNameLayoutCleanup = null;
  let startupNameLayoutFrame = null;

  function getDeltaToastState(kind) {
    const key = STAT_KINDS.includes(String(kind || "")) ? String(kind) : "points";
    if (!deltaToastStates[key]) {
      deltaToastStates[key] = { pending: 0, total: 0, flushTimer: null, el: null };
    }
    return { key, state: deltaToastStates[key] };
  }

  function signedDelta(value) {
    const n = Number(value || 0) | 0;
    return n > 0 ? `+${n}` : String(n);
  }

  function deltaName(kind) {
    return ({ points: "Баланс", rep: "Репутация", influence: "Влияние", wins: "Победы" })[String(kind || "")] || "Изменение";
  }

  function namedDeltaText(kind, delta) {
    return `${deltaName(kind)}: ${signedDelta(delta)}`;
  }

  function deltaAnchor(kind) {
    if (UI && typeof UI.getStatAnchor === "function") return UI.getStatAnchor(kind);
    const chip = document.querySelector(`[data-profile-stat="${kind}"]`);
    return chip ? (chip.querySelector(".statIcon") || chip) : null;
  }

  function startupStatValueAnchor(kind) {
    const chip = document.querySelector(`[data-profile-stat="${kind}"]`);
    if (!chip) return null;
    const id = kind === "points" ? "mePoints" : kind === "rep" ? "meRep" : "";
    const target = (id && chip.querySelector(`#${id}`)) || chip.querySelector(".pointsValue") || chip.querySelector(".statValue");
    if (!target || !target.getBoundingClientRect) return null;
    const r = target.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? target : null;
  }

  function resetDeltaToast(kind) {
    const entry = getDeltaToastState(kind);
    const state = entry.state;
    if (state.flushTimer) clearTimeout(state.flushTimer);
    state.pending = 0;
    state.total = 0;
    state.flushTimer = null;
    if (state.el) {
      untrackToastRemovalObservation(state.el);
      try { state.el.remove(); } catch (_) { state.el.style.display = "none"; }
    }
    state.el = null;
    queueToastReposition();
  }

  function positionDeltaToast(kind, el) {
    const anchor = deltaAnchor(kind);
    if (!el) return false;
    const r = visibleLayoutRect(anchor);
    if (r) {
      el.style.maxWidth = "";
      el.style.boxSizing = "";
      el.style.left = `${Math.round(r.left + (r.width / 2))}px`;
      el.style.top = `${Math.round(r.bottom + 8)}px`;
      el.style.transform = "translateX(-50%)";
      return true;
    }
    return positionWithinVisibleChat(el);
  }

  function startupNameToastId(kind) {
    return `stage6StartupNameToast_${kind}`;
  }

  function removeStartupNameToast(kind) {
    const el = document.getElementById(startupNameToastId(kind));
    if (el) {
      try { el.remove(); } catch (_) { el.style.display = "none"; }
    }
    const anyVisible = ["rep", "points"].some((key) => {
      const node = document.getElementById(startupNameToastId(key));
      return node && node.style.display !== "none";
    });
    if (!anyVisible && startupNameLayoutCleanup) {
      startupNameLayoutCleanup();
      startupNameLayoutCleanup = null;
    }
  }

  function positionStartupNameToast(kind, el) {
    const target = startupStatValueAnchor(kind);
    if (!target || !el) return false;
    const r = target.getBoundingClientRect();
    const viewportWidth = Math.max(240, Number(window.innerWidth || document.documentElement.clientWidth || 320));
    const measuredWidth = Math.max(Number(el.offsetWidth) || 0, Number(el.scrollWidth) || 0)
      || Math.min(160, Math.max(48, String(el.textContent || "").length * 8 + 18));
    const width = Math.min(measuredWidth, viewportWidth - 16);
    const height = Math.max(28, Number(el.offsetHeight || 28));
    const top = Math.max(8, r.top - height - 6);
    const center = Math.min(
      viewportWidth - (width / 2),
      Math.max(width / 2, r.left + (r.width / 2))
    );
    el.style.left = `${Math.round(center)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.style.maxWidth = `${Math.round(width)}px`;
    el.style.transform = "translateX(-50%)";
    return true;
  }

  function repositionVisibleStartupNameToast() {
    ["rep", "points"].forEach((kind) => {
      const el = document.getElementById(startupNameToastId(kind));
      if (el && el.style.display !== "none") positionStartupNameToast(kind, el);
    });
  }

  function queueStartupNameReposition() {
    repositionVisibleStartupNameToast();
    if (startupNameLayoutFrame !== null || typeof requestAnimationFrame !== "function") return;
    startupNameLayoutFrame = requestAnimationFrame(() => {
      startupNameLayoutFrame = null;
      repositionVisibleStartupNameToast();
    });
  }

  function trackStartupNameToastLayout() {
    if (startupNameLayoutCleanup) return;
    const disposers = [];
    const topbar = document.getElementById("topBar") || document.getElementById("balance");
    if (typeof MutationObserver === "function" && topbar) {
      const observer = new MutationObserver(queueStartupNameReposition);
      observer.observe(topbar, {
        attributes: true,
        attributeFilter: ["class", "style", "hidden"],
        childList: true,
        characterData: true,
        subtree: true
      });
      disposers.push(() => observer.disconnect());
    }
    if (typeof ResizeObserver === "function") {
      const observer = new ResizeObserver(queueStartupNameReposition);
      if (topbar) observer.observe(topbar);
      ["rep", "points"].forEach((kind) => {
        const target = startupStatValueAnchor(kind);
        if (target) observer.observe(target);
      });
      disposers.push(() => observer.disconnect());
    }
    if (typeof document !== "undefined" && document.fonts && document.fonts.ready
      && typeof document.fonts.ready.then === "function") {
      let active = true;
      document.fonts.ready.then(() => {
        if (active && startupNameLayoutCleanup) queueStartupNameReposition();
      });
      disposers.push(() => { active = false; });
    }
    ["renderAll", "updateArgStrengthPills", "updateMeNamePill"].forEach((hookName) => {
      const originalHook = UI && UI[hookName];
      if (typeof originalHook !== "function") return;
      const wrappedHook = function stage7StartupToastAwareLayoutHook(...args) {
        const result = originalHook.apply(this, args);
        queueStartupNameReposition();
        return result;
      };
      UI[hookName] = wrappedHook;
      disposers.push(() => {
        if (UI[hookName] === wrappedHook) UI[hookName] = originalHook;
      });
    });
    startupNameLayoutCleanup = () => {
      disposers.splice(0).forEach((dispose) => dispose());
      if (startupNameLayoutFrame !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(startupNameLayoutFrame);
      }
      startupNameLayoutFrame = null;
    };
  }

  function showStartupNameToast(kind) {
    const key = String(kind || "");
    if (!(["rep", "points"].includes(key))) return false;
    const existing = document.getElementById(startupNameToastId(key));
    if (existing) {
      positionStartupNameToast(key, existing);
      return true;
    }
    if (!startupStatValueAnchor(key)) return false;
    const el = document.createElement("div");
    el.id = startupNameToastId(key);
    el.className = "statToast statToast--startup-name";
    el.dataset.statKind = key;
    const label = document.createElement("span");
    label.className = "statToast__label";
    label.textContent = deltaName(key);
    el.appendChild(label);
    if (key === "rep") {
      const hint = document.createElement("span");
      hint.className = "statToast__hint";
      hint.textContent = "нажми, чтобы закрыть";
      hint.style.fontSize = "9px";
      hint.style.fontWeight = "600";
      hint.style.color = "var(--muted)";
      el.appendChild(hint);
    }
    el.style.padding = "5px 9px";
    el.style.fontSize = "12px";
    el.style.display = "inline-flex";
    el.style.flexDirection = "column";
    el.style.alignItems = "center";
    el.style.gap = "2px";
    el.style.whiteSpace = "normal";
    label.style.display = "block";
    label.style.whiteSpace = "nowrap";
    if (key === "rep") {
      const hint = el.querySelector(".statToast__hint");
      if (hint) {
        hint.style.display = "block";
        hint.style.whiteSpace = "nowrap";
      }
    }
    el.style.pointerEvents = "auto";
    el.style.cursor = "pointer";
    el.setAttribute("role", "button");
    el.setAttribute("tabindex", "0");
    el.setAttribute("aria-label", `${deltaName(key)}. нажми, чтобы закрыть.`);
    el.onclick = (event) => {
      if (event && typeof event.stopPropagation === "function") event.stopPropagation();
      advanceStartupNameToast(key);
    };
    document.body.appendChild(el);
    if (!positionStartupNameToast(key, el)) {
      removeStartupNameToast(key);
      return false;
    }
    el.style.display = "inline-flex";
    el.style.opacity = "1";
    trackStartupNameToastLayout();
    queueStartupNameReposition();
    return true;
  }

  function renderDeltaToast(kind) {
    const entry = getDeltaToastState(kind);
    const state = entry.state;
    if (!state.total) return;
    let el = state.el;
    if (el && !el.isConnected) {
      untrackToastRemovalObservation(el);
      clearRemovedToastState(el);
      return;
    }
    if (!el || !el.isConnected) {
      el = document.createElement("div");
      el.id = `stage6DeltaToast_${entry.key}`;
      el.className = "statToast statToast--delta statToast--stage6-delta";
      el.dataset.deltaKey = entry.key;
      el.dataset.deltaResource = entry.key;
      el.onclick = (event) => {
        if (event && typeof event.stopPropagation === "function") event.stopPropagation();
        state.total = 0;
        state.pending = 0;
        state.el = null;
        untrackToastRemovalObservation(el);
        try { el.remove(); } catch (_) { el.style.display = "none"; }
        queueToastReposition();
      };
      document.body.appendChild(el);
      state.el = el;
    }
    el.textContent = namedDeltaText(entry.key, state.total);
    el.style.display = "block";
    el.style.opacity = "1";
    repositionToastStack();
  }

  function repositionActiveDeltaToasts() {
    repositionToastStack();
  }

  function showNamedDeltaToast(kind, delta) {
    const anchor = deltaAnchor(kind);
    if (!anchor) return;
    const id = `stage6DeltaNameToast_${kind}`;
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement("div");
      el.id = id;
      el.className = "statToast statToast--delta statToast--stage6-delta-name";
      el.onclick = () => {
        untrackToastRemovalObservation(el);
        try { el.remove(); } catch (_) { el.style.display = "none"; }
        queueToastReposition();
      };
      document.body.appendChild(el);
    }
    el.textContent = delta ? namedDeltaText(kind, delta) : deltaName(kind);
    positionDeltaToast(kind, el);
    el.style.display = "block";
    el.style.opacity = "1";
    repositionToastStack();
  }

  function bindDeltaChipTaps() {
    ["rep", "points"].forEach((kind) => {
      const chip = document.querySelector(`[data-profile-stat="${kind}"]`);
      if (!chip || chip.__stage7DeltaTapBound) return;
      chip.__stage7DeltaTapBound = true;
      chip.setAttribute("role", "button");
      chip.setAttribute("tabindex", "0");
      const show = () => {
        const state = getDeltaToastState(kind).state;
        showNamedDeltaToast(kind, state.total || state.pending || 0);
      };
      chip.addEventListener("click", show);
      chip.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          show();
        }
      });
    });
  }

  function startupNameLifecycleCompleted() {
    return startupNameSessionState().completed === true;
  }

  function startupNameSessionState() {
    try {
      const raw = window.sessionStorage && window.sessionStorage.getItem(STARTUP_NAME_STORAGE_KEY);
      if (raw === "completed") return { repDismissed: true, pointsDismissed: true, completed: true };
      const parsed = typeof Util.parseJsonObject === "function"
        ? Util.parseJsonObject(raw, {})
        : (() => {
            if (typeof raw !== "string" || !raw.trim()) return {};
            try {
              const value = JSON.parse(raw);
              return value && typeof value === "object" && !Array.isArray(value) ? value : {};
            } catch (_) {
              return {};
            }
          })();
      return {
        repDismissed: parsed && parsed.repDismissed === true,
        pointsDismissed: parsed && parsed.pointsDismissed === true,
        completed: parsed && parsed.completed === true
      };
    } catch (_) {
      return { repDismissed: false, pointsDismissed: false, completed: false };
    }
  }

  function startupNameDismissed(kind) {
    const state = startupNameSessionState();
    return kind === "rep" ? state.repDismissed : state.pointsDismissed;
  }

  function persistStartupNameSessionState(state) {
    try { window.sessionStorage.setItem(STARTUP_NAME_STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
  }

  function completeStartupNameToastLifecycle() {
    persistStartupNameSessionState({ repDismissed: true, pointsDismissed: true, completed: true });
    startupNameLifecycleStarted = false;
  }

  function startStartupNameToastLifecycle() {
    if (startupNameLifecycleStarted || startupNameLifecycleCompleted()) return;
    if (!startupStatValueAnchor("rep") || !startupStatValueAnchor("points")) return;
    startupNameLifecycleStarted = true;
    const state = startupNameSessionState();
    const repShown = state.repDismissed || showStartupNameToast("rep");
    const pointsShown = state.pointsDismissed || showStartupNameToast("points");
    if (!repShown || !pointsShown) startupNameLifecycleStarted = false;
  }

  function advanceStartupNameToast(kind) {
    if (!startupNameLifecycleStarted) return;
    if (kind !== "rep" && kind !== "points") return;
    const state = startupNameSessionState();
    state[`${kind}Dismissed`] = true;
    removeStartupNameToast(kind);
    if (state.repDismissed && state.pointsDismissed) completeStartupNameToastLifecycle();
    else persistStartupNameSessionState(state);
  }

  function requestStartupNameToasts() {
    if (startupNameLifecycleStarted || startupNameLifecycleCompleted()) return;
    const startScreen = document.getElementById("startScreen");
    if (startScreen && !startScreen.hidden && !startScreen.classList.contains("hidden")) return;
    startStartupNameToastLifecycle();
  }

  function flushDeltaToast(kind) {
    const entry = getDeltaToastState(kind);
    const state = entry.state;
    state.flushTimer = null;
    if (!state.pending) return;
    state.total += state.pending;
    state.pending = 0;
    renderDeltaToast(entry.key);
  }

  function queueDeltaToast(kind, delta) {
    // Ordinary wallet/REP changes already appear in the stat panel.
    if (kind === "points" || kind === "rep") return null;
    const entry = getDeltaToastState(kind);
    const value = Number(delta || 0) | 0;
    if (!value) return null;
    entry.state.pending += value;
    if (!entry.state.flushTimer) {
      entry.state.flushTimer = setTimeout(() => flushDeltaToast(entry.key), COALESCE_MS);
    }
    return entry.state;
  }

  function addUniqueMessage(list, text) {
    const value = String(text || "").trim();
    if (value && !list.includes(value)) list.push(value);
  }

  function addCandidate(kind, delta, text) {
    const key = String(kind || "");
    if (!STAT_KINDS.includes(key) || !Number.isFinite(delta) || !delta) return;
    const list = toastState.pending.candidates[key] || (toastState.pending.candidates[key] = []);
    const signature = `${delta}|${String(text || "").trim()}`;
    if (!list.some((entry) => entry.signature === signature)) list.push({ delta: delta | 0, signature });
  }

  function addAuthoritativeDelta(kind, delta) {
    const key = String(kind || "");
    const value = Number(delta || 0) | 0;
    if (!STAT_KINDS.includes(key) || !value) return;
    toastState.pending.authoritative[key] = (toastState.pending.authoritative[key] || 0) + value;
  }

  function neutralizeLegacyStatToasts() {
    try {
      document.querySelectorAll('.statToast--delta, [id^="statToast_"]').forEach((el) => {
        if (el && el.id === "stage6UnifiedStatToast") return;
        if (el && el.style && el.style.display !== "none") return;
        try { el.remove(); } catch (_) { try { el.style.display = "none"; } catch (_) {} }
      });
    } catch (_) {}
  }

  function formatDelta(profile, kind, delta) {
    const value = Number(delta || 0) | 0;
    if (!value) return "";
    const abs = Math.abs(value);
    const templates = Object.freeze({
      boomer: Object.freeze({
        points: value > 0 ? "Баланс пополнен на {X}." : "Списано {X}.",
        rep: value > 0 ? "Репутация выросла на {X}." : "Репутация снизилась на {X}.",
        influence: value > 0 ? "Влияние увеличилось на {X}." : "Влияние снизилось на {X}.",
        wins: value > 0 ? "Победа." : "Поражение."
      }),
      genX: Object.freeze({
        points: value > 0 ? "+{X} в карман." : "−{X}. Ну бывает.",
        rep: value > 0 ? "Репутация +{X}. Нормально." : "Репутация −{X}. Облом.",
        influence: value > 0 ? "Влияние +{X}. Вес появился." : "Влияние −{X}.",
        wins: value > 0 ? "Нормально разобрались." : "Вот это облом."
      }),
      millennial: Object.freeze({
        points: value > 0 ? "Баланс: +{X}. Наконец-то." : "Баланс: −{X}. Бюджет снова страдает.",
        rep: value > 0 ? "Репутация +{X}. Карма пошла вверх." : "Репутация −{X}. Интернет помнит всё.",
        influence: value > 0 ? "Влияние +{X}. Кажется, нас услышали." : "Влияние −{X}.",
        wins: value > 0 ? "Победа. Можно выдохнуть." : "Ну всё, приехали."
      }),
      zoomer: Object.freeze({
        points: value > 0 ? "+{X} к банку 💸" : "−{X} 💀",
        rep: value > 0 ? "Репа +{X} 📈" : "Репа −{X} 💀",
        influence: value > 0 ? "Влияние +{X}. Имба." : "Влияние −{X}.",
        wins: value > 0 ? "W. Разнесли." : "Нас вынесли 💀"
      }),
      alpha: Object.freeze({
        points: value > 0 ? "+{X}💰 W" : "−{X}💰 L",
        rep: value > 0 ? "+{X}⭐ · аура ↑" : "−{X}⭐ aura−",
        influence: value > 0 ? "+{X}⚡ W" : "−{X}⚡ L",
        wins: value > 0 ? "W" : "L 💀"
      })
    });
    const bucket = templates[profile] || templates.millennial;
    return renderSimpleTemplate(bucket[kind] || "", { X: abs });
  }

  function targetRepMessage(profile, amount) {
    const n = Math.abs(Number(amount || 1) | 0) || 1;
    if (n === 1 && COMBINED_RESPECT_COPY[profile]) {
      return COMBINED_RESPECT_COPY[profile].replace(/^(Списана 1 монета\.|−1 из кармана\.|Баланс −1\.|−1💰 тебе ·|−1💰 \/)\s*/, "").trim();
    }
    if (profile === "boomer") return `Репутация цели выросла на ${n}.`;
    if (profile === "genX") return `Цели +${n} к репутации.`;
    if (profile === "zoomer") return `+${n}⭐ цели.`;
    if (profile === "alpha") return `цели +${n}⭐`;
    return `Цели +${n} к репутации.`;
  }

  function renderBurstText(profile, burst) {
    const parts = [];
    STAT_KINDS.forEach((kind) => {
      const value = burst.deltas[kind] || 0;
      const line = formatDelta(profile, kind, value);
      if (line) parts.push(line);
    });
    burst.messages.forEach((message) => addUniqueMessage(parts, message));
    if (profile === "boomer") return parts.join(" ");
    if (profile === "alpha") return parts.join(" / ");
    return parts.join(" · ");
  }

  function hasVisibleToastState() {
    return STAT_KINDS.some((kind) => !!toastState.visible.deltas[kind]) || toastState.visible.messages.length > 0;
  }

  function visibleLayoutRect(node) {
    if (!node || node.hidden || typeof node.getBoundingClientRect !== "function") return null;
    const style = typeof window.getComputedStyle === "function" ? window.getComputedStyle(node) : null;
    if (style && (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0)) return null;
    if (node.style && (node.style.display === "none" || node.style.visibility === "hidden" || node.style.opacity === "0")) return null;
    const rect = node.getBoundingClientRect();
    return rect && rect.width > 0 && rect.height > 0 ? rect : null;
  }

  function positionWithinVisibleChat(el, stackOffset = 0) {
    if (!el || typeof document === "undefined") return false;
    const chatRect = visibleLayoutRect(document.getElementById("chatLog"));
    const viewport = window.visualViewport;
    const root = document.documentElement || {};
    const viewportLeft = Number(viewport && viewport.offsetLeft) || 0;
    const viewportTop = Number(viewport && viewport.offsetTop) || 0;
    const viewportWidth = Number(viewport && viewport.width) || Number(window.innerWidth) || Number(root.clientWidth) || 0;
    const viewportHeight = Number(viewport && viewport.height) || Number(window.innerHeight) || Number(root.clientHeight) || 0;
    if (!chatRect || viewportWidth <= 16 || viewportHeight <= 16) return false;

    const safeLeft = Math.max(viewportLeft, chatRect.left) + 8;
    const safeRight = Math.min(viewportLeft + viewportWidth, chatRect.right) - 8;
    const safeTop = Math.max(viewportTop, chatRect.top) + 8;
    const safeBottom = Math.min(viewportTop + viewportHeight, chatRect.bottom) - 8;
    const safeWidth = safeRight - safeLeft;
    const safeHeight = safeBottom - safeTop;
    if (safeWidth <= 0 || safeHeight <= 0) return false;

    const previousDisplay = el.style.display;
    const previousVisibility = el.style.visibility;
    const previousMaxWidth = el.style.maxWidth;
    const previousBoxSizing = el.style.boxSizing;
    el.style.maxWidth = `${Math.floor(safeWidth)}px`;
    el.style.boxSizing = "border-box";
    el.style.visibility = "hidden";
    el.style.display = "block";
    const bounds = el.getBoundingClientRect();
    const width = Math.max(Number(el.offsetWidth) || 0, Number(bounds && bounds.width) || 0, Number(el.scrollWidth) || 0);
    const height = Math.max(Number(el.offsetHeight) || 0, Number(bounds && bounds.height) || 0, Number(el.scrollHeight) || 0);
    el.style.visibility = previousVisibility || "";
    el.style.display = previousDisplay || "";
    if (width <= 0 || height <= 0 || width > safeWidth || height + stackOffset > safeHeight) {
      el.style.maxWidth = previousMaxWidth || "";
      el.style.boxSizing = previousBoxSizing || "";
      return false;
    }

    const halfWidth = width / 2;
    const center = Math.min(safeRight - halfWidth, Math.max(safeLeft + halfWidth, chatRect.left + (chatRect.width / 2)));
    const top = safeBottom - height - stackOffset;
    if (center - halfWidth < safeLeft || center + halfWidth > safeRight || top < safeTop || top + height > safeBottom - stackOffset) {
      el.style.maxWidth = previousMaxWidth || "";
      el.style.boxSizing = previousBoxSizing || "";
      return false;
    }
    el.style.left = `${Math.round(center)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.style.transform = "translateX(-50%)";
    return true;
  }

  function toastSafeChatBounds() {
    const chatRect = visibleLayoutRect(document.getElementById("chatLog"));
    const viewport = window.visualViewport;
    const root = document.documentElement || {};
    const viewportLeft = Number(viewport && viewport.offsetLeft) || 0;
    const viewportTop = Number(viewport && viewport.offsetTop) || 0;
    const viewportWidth = Number(viewport && viewport.width) || Number(window.innerWidth) || Number(root.clientWidth) || 0;
    const viewportHeight = Number(viewport && viewport.height) || Number(window.innerHeight) || Number(root.clientHeight) || 0;
    if (!chatRect || viewportWidth <= 16 || viewportHeight <= 16) return null;
    const safeLeft = Math.max(viewportLeft, chatRect.left) + 8;
    const safeRight = Math.min(viewportLeft + viewportWidth, chatRect.right) - 8;
    const safeTop = Math.max(viewportTop, chatRect.top) + 8;
    const safeBottom = Math.min(viewportTop + viewportHeight, chatRect.bottom) - 8;
    if (safeRight - safeLeft <= 0 || safeBottom - safeTop <= 0) return null;
    return { chatRect, safeLeft, safeRight, safeTop, safeBottom, safeWidth: safeRight - safeLeft };
  }

  function measureToastForStack(el, safeWidth) {
    const previousDisplay = el.style.display;
    const previousVisibility = el.style.visibility;
    const previousMaxWidth = el.style.maxWidth;
    const previousBoxSizing = el.style.boxSizing;
    el.style.maxWidth = `${Math.floor(safeWidth)}px`;
    el.style.boxSizing = "border-box";
    el.style.visibility = "hidden";
    el.style.display = "block";
    const bounds = el.getBoundingClientRect();
    const width = Math.max(Number(el.offsetWidth) || 0, Number(bounds && bounds.width) || 0, Number(el.scrollWidth) || 0);
    const height = Math.max(Number(el.offsetHeight) || 0, Number(bounds && bounds.height) || 0, Number(el.scrollHeight) || 0);
    el.style.visibility = previousVisibility || "";
    el.style.display = previousDisplay || "";
    if (width <= 0 || height <= 0 || width > safeWidth) {
      el.style.maxWidth = previousMaxWidth || "";
      el.style.boxSizing = previousBoxSizing || "";
      return null;
    }
    return { width, height, previousMaxWidth, previousBoxSizing };
  }

  function setToastAnchorPosition(el, anchor) {
    const r = visibleLayoutRect(anchor);
    if (!r) return false;
    el.style.maxWidth = "";
    el.style.boxSizing = "";
    el.style.left = `${Math.round(r.left + (r.width / 2))}px`;
    el.style.top = `${Math.round(r.bottom + 8)}px`;
    el.style.transform = "translateX(-50%)";
    el.style.display = "block";
    el.style.opacity = "1";
    return true;
  }

  let toastLayoutMutationObserver = null;
  let toastLayoutResizeObserver = null;
  let toastLayoutRemovalObserver = null;
  const observedToastAnchors = new WeakSet();
  const observedToastElements = new Set();

  function releaseToastResizeObservation(el) {
    if (!el || !observedToastElements.has(el)) return;
    if (toastLayoutResizeObserver && typeof toastLayoutResizeObserver.unobserve === "function") {
      toastLayoutResizeObserver.unobserve(el);
    }
    observedToastElements.delete(el);
  }

  function clearRemovedToastState(el) {
    STAT_KINDS.forEach((kind) => {
      const entry = deltaToastStates[kind];
      if (!entry || entry.el !== el) return;
      if (entry.flushTimer) clearTimeout(entry.flushTimer);
      entry.flushTimer = null;
      entry.pending = 0;
      entry.total = 0;
      entry.el = null;
    });
    if (toastState.el === el) {
      toastState.el = null;
      toastState.visible = { deltas: Object.create(null), messages: [], lastUpdateAt: 0 };
    }
  }

  function stopToastRemovalObserverWhenIdle() {
    if (trackedToastElements.size || !toastLayoutRemovalObserver) return;
    toastLayoutRemovalObserver.disconnect();
    toastLayoutRemovalObserver = null;
  }

  function untrackToastRemovalObservation(el) {
    if (!el || !trackedToastElements.delete(el)) return;
    releaseToastResizeObservation(el);
    stopToastRemovalObserverWhenIdle();
  }

  function syncToastRemovalTracking(elements) {
    const next = new Set((elements || []).filter((el) => el && el.isConnected));
    Array.from(trackedToastElements).forEach((el) => {
      if (next.has(el) && el.isConnected) return;
      trackedToastElements.delete(el);
      releaseToastResizeObservation(el);
    });
    next.forEach((el) => trackedToastElements.add(el));
    if (trackedToastElements.size && !toastLayoutRemovalObserver
      && typeof MutationObserver === "function" && document.body) {
      toastLayoutRemovalObserver = new MutationObserver(releaseRemovedToastObservations);
      toastLayoutRemovalObserver.observe(document.body, { childList: true });
    }
    stopToastRemovalObserverWhenIdle();
  }

  function pruneDisconnectedToastElements() {
    Array.from(trackedToastElements).forEach((el) => {
      if (el.isConnected) return;
      trackedToastElements.delete(el);
      releaseToastResizeObservation(el);
      clearRemovedToastState(el);
    });
    stopToastRemovalObserverWhenIdle();
  }

  function releaseRemovedToastObservations(records) {
    let removedActiveToast = false;
    (records || []).forEach((record) => {
      Array.from(record && record.removedNodes || []).forEach((removed) => {
        if (!trackedToastElements.has(removed)) return;
        trackedToastElements.delete(removed);
        releaseToastResizeObservation(removed);
        clearRemovedToastState(removed);
        removedActiveToast = true;
      });
    });
    stopToastRemovalObserverWhenIdle();
    if (removedActiveToast) queueToastReposition();
  }

  function syncToastResizeObservations(elements) {
    const next = new Set((elements || []).filter((el) => el && el.isConnected));
    Array.from(observedToastElements).forEach((el) => {
      if (!next.has(el) || !el.isConnected) releaseToastResizeObservation(el);
    });
    if (!toastLayoutResizeObserver) return;
    next.forEach((el) => {
      if (observedToastElements.has(el)) return;
      observedToastElements.add(el);
      toastLayoutResizeObserver.observe(el);
    });
  }

  const trackedToastElements = new Set();

  function observeRelevantToastAnchors() {
    const root = document.getElementById("app");
    if (!toastLayoutMutationObserver && typeof MutationObserver === "function" && root) {
      toastLayoutMutationObserver = new MutationObserver(queueToastReposition);
      toastLayoutMutationObserver.observe(root, { attributes: true, attributeFilter: ["data-chat-focus"] });
    }
    if (!toastLayoutResizeObserver && typeof ResizeObserver === "function") {
      toastLayoutResizeObserver = new ResizeObserver(queueToastReposition);
    }
    ["chatLog", "balance", "topBar"].forEach((id) => {
      const anchor = document.getElementById(id);
      if (!anchor || observedToastAnchors.has(anchor)) return;
      observedToastAnchors.add(anchor);
      if (toastLayoutMutationObserver) {
        toastLayoutMutationObserver.observe(anchor, { attributes: true, attributeFilter: ["class", "hidden", "style"] });
      }
      if (toastLayoutResizeObserver) toastLayoutResizeObserver.observe(anchor);
    });
  }

  function observeToastElements(elements) {
    syncToastResizeObservations(elements);
  }

  function renderedToastSize(el) {
    const bounds = el.getBoundingClientRect();
    const width = Math.max(Number(el.offsetWidth) || 0, Number(bounds && bounds.width) || 0, Number(el.scrollWidth) || 0);
    const height = Math.max(Number(el.offsetHeight) || 0, Number(bounds && bounds.height) || 0, Number(el.scrollHeight) || 0);
    return { bounds, width, height };
  }

  function toastFitsSafeChatBounds(el) {
    const bounds = toastSafeChatBounds();
    if (!bounds) return false;
    const rendered = renderedToastSize(el);
    const rect = rendered && rendered.bounds;
    if (!rect || ![rect.left, rect.top, rect.right, rect.bottom].map(Number).every(Number.isFinite)) return false;
    return Number.isFinite(rendered.width) && Number.isFinite(rendered.height)
      && rendered.width > 0 && rendered.height > 0
      && rendered.width <= bounds.safeWidth
      && rendered.height <= bounds.safeBottom - bounds.safeTop
      && rect.left >= bounds.safeLeft && rect.right <= bounds.safeRight
      && rect.top >= bounds.safeTop && rect.bottom <= bounds.safeBottom;
  }

  function hasActiveToastLayout() {
    if (STAT_KINDS.some((kind) => {
      const entry = deltaToastStates[kind];
      return !!(entry && entry.total && entry.el && entry.el.isConnected);
    })) return true;
    if (hasVisibleToastState() && toastState.el && toastState.el.isConnected) return true;
    return STAT_KINDS.some((kind) => {
      const named = document.getElementById(`stage6DeltaNameToast_${kind}`);
      return !!(named && named.isConnected && named.style.display !== "none");
    });
  }

  function repositionToastStack() {
    pruneDisconnectedToastElements();
    if (!hasActiveToastLayout()) {
      syncToastRemovalTracking([]);
      observeToastElements([]);
      return true;
    }
    observeRelevantToastAnchors();
    const fallbackItems = [];
    const activeToastItems = [];
    STAT_KINDS.forEach((kind) => {
      const entry = deltaToastStates[kind];
      if (entry && entry.total && entry.el && entry.el.isConnected) {
        activeToastItems.push(entry.el);
        const anchor = deltaAnchor(kind);
        if (!setToastAnchorPosition(entry.el, anchor)) fallbackItems.push(entry.el);
      }
      const named = document.getElementById(`stage6DeltaNameToast_${kind}`);
      if (named && named.isConnected && named.style.display !== "none") {
        activeToastItems.push(named);
        fallbackItems.push(named);
      }
    });

    const unified = toastState.el;
    if (hasVisibleToastState() && unified && unified.isConnected) {
      activeToastItems.push(unified);
      const normalAnchor = [document.getElementById("balance"), document.getElementById("topBar")]
        .find((node) => visibleLayoutRect(node));
      if (normalAnchor) {
        const app = document.getElementById("app");
        // This attribute is the explicit mobile expand-chat state; do not infer it from viewport size.
        const mobileExpandedChat = !!(app && typeof app.hasAttribute === "function"
          && app.hasAttribute("data-chat-focus"));
        const anchored = setToastAnchorPosition(unified, normalAnchor);
        if (mobileExpandedChat && (!anchored || !toastFitsSafeChatBounds(unified))) fallbackItems.push(unified);
      } else fallbackItems.push(unified);
    }

    syncToastRemovalTracking(activeToastItems);
    observeToastElements(fallbackItems);
    if (!fallbackItems.length) return true;
    const bounds = toastSafeChatBounds();
    if (!bounds) {
      fallbackItems.forEach((el) => { el.style.display = "none"; });
      return false;
    }

    let cursor = bounds.safeBottom;
    const gap = 8;
    fallbackItems.forEach((el) => {
      const measured = measureToastForStack(el, bounds.safeWidth);
      if (!measured || measured.height > bounds.safeBottom - bounds.safeTop) {
        el.style.display = "none";
        return;
      }
      let width = measured.width;
      let height = measured.height;
      let placedTop = null;
      let placed = false;
      for (let pass = 0; pass < 3; pass += 1) {
        if (width > bounds.safeWidth || height > bounds.safeBottom - bounds.safeTop) break;
        const top = cursor - height;
        if (top < bounds.safeTop) break;
        const center = Math.min(bounds.safeRight - width / 2,
          Math.max(bounds.safeLeft + width / 2, bounds.chatRect.left + bounds.chatRect.width / 2));
        if (center - width / 2 < bounds.safeLeft || center + width / 2 > bounds.safeRight) break;
        el.style.left = `${Math.round(center)}px`;
        el.style.top = `${Math.round(top)}px`;
        el.style.transform = "translateX(-50%)";
        el.style.display = "block";
        el.style.opacity = "1";

        // The hidden preflight size can differ from the visible box after final wrapping/layout.
        const rendered = renderedToastSize(el);
        const actualTop = Number(rendered.bounds && rendered.bounds.top);
        const actualLeft = Number(rendered.bounds && rendered.bounds.left);
        const actualRight = Number(rendered.bounds && rendered.bounds.right);
        const actualBottom = Number(rendered.bounds && rendered.bounds.bottom);
        if (![actualTop, actualLeft, actualRight, actualBottom].every(Number.isFinite)) break;
        if (rendered.width > bounds.safeWidth || rendered.height > bounds.safeBottom - bounds.safeTop) break;
        width = rendered.width;
        height = rendered.height;
        if (actualTop >= bounds.safeTop && actualBottom <= cursor
          && actualLeft >= bounds.safeLeft && actualRight <= bounds.safeRight
          && Math.abs(actualTop - (cursor - height)) <= 1) {
          placedTop = actualTop;
          placed = true;
          break;
        }
      }
      if (!placed) {
        el.style.display = "none";
        el.style.maxWidth = measured.previousMaxWidth || "";
        el.style.boxSizing = measured.previousBoxSizing || "";
        return;
      }
      cursor = placedTop - gap;
    });
    return true;
  }

  function ensureUnifiedToast() {
    let el = document.getElementById("stage6UnifiedStatToast");
    if (!el && toastState.el && !toastState.el.isConnected) {
      const detached = toastState.el;
      untrackToastRemovalObservation(detached);
      clearRemovedToastState(detached);
      return null;
    }
    if (!el) {
      el = document.createElement("div");
      el.id = "stage6UnifiedStatToast";
      el.className = "statToast statToast--stage6-unified";
      el.dataset.stage6Unified = "1";
      el.onclick = () => {
        el.style.display = "none";
        toastState.visible = { deltas: Object.create(null), messages: [], lastUpdateAt: 0 };
        untrackToastRemovalObservation(el);
        queueToastReposition();
      };
      document.body.appendChild(el);
    }
    toastState.el = el;
    return el;
  }

  function rerenderVisibleToast(forceVisible = false) {
    if (!hasVisibleToastState()) return false;
    const el = ensureUnifiedToast();
    if (!el) return false;
    const text = renderBurstText(activeProfile(), toastState.visible);
    if (!text) return false;
    if (el.textContent !== text) el.textContent = text;
    el.style.display = "block";
    repositionToastStack();
    el.style.opacity = "1";
    return el.style.display === "block";
  }

  function resolvePendingBurst() {
    const burst = { deltas: Object.create(null), messages: [] };
    STAT_KINDS.forEach((kind) => {
      const authoritative = toastState.pending.authoritative[kind] || 0;
      if (authoritative) {
        burst.deltas[kind] = authoritative;
        return;
      }
      const candidates = toastState.pending.candidates[kind] || [];
      if (candidates.length) burst.deltas[kind] = candidates.reduce((sum, entry) => sum + (entry.delta | 0), 0);
    });
    toastState.pending.messages.forEach((message) => addUniqueMessage(burst.messages, message));
    toastState.pending = emptyBurst();
    return burst;
  }

  function flushUnifiedToast() {
    toastState.flushTimer = null;
    const burst = resolvePendingBurst();
    const hasDelta = STAT_KINDS.some((kind) => !!burst.deltas[kind]);
    if (!hasDelta && !burst.messages.length) return;

    const now = Date.now();

    STAT_KINDS.forEach((kind) => {
      const value = burst.deltas[kind] || 0;
      if (value) toastState.visible.deltas[kind] = (toastState.visible.deltas[kind] || 0) + value;
    });
    burst.messages.forEach((message) => addUniqueMessage(toastState.visible.messages, message));
    toastState.visible.lastUpdateAt = now;

    rerenderVisibleToast(true);
  }

  function scheduleToastFlush() {
    if (toastState.flushTimer) return;
    toastState.flushTimer = setTimeout(flushUnifiedToast, COALESCE_MS);
  }

  function canonicalNonDeltaToast(kind, text) {
    const profile = activeProfile();
    let value = cleanOwnIcon(kind, text);
    if (!value) return "";

    if (kind === "rep" && containsTargetReference(value)) {
      const amountMatch = value.replace(/−/g, "-").match(/\+\s*(\d+)/);
      if (amountMatch) return targetRepMessage(profile, parseInteger(amountMatch[1], 0));
    }

    value = canonicalizeLegacySystemPhrase(profile, value);
    if (profile !== "zoomer" && profile !== "alpha") return value;
    const replacements = [
      [/кошел[её]к в нуле/ig, "Нет денег"],
      [/зв[её]зд не завезли/ig, "Нет репутации"],
      [/лут прилетел/ig, profile === "alpha" ? "Награда" : "Награда получена"],
      [/минуснули/ig, "Штраф"],
      [/репа/ig, "репутация"],
      [/без движухи/ig, "без изменений"],
      [/залетел/ig, "отправлен"],
      [/зашли/ig, "получены"],
      [/ушли/ig, "списаны"]
    ];
    replacements.forEach(([pattern, replacement]) => { value = value.replace(pattern, replacement); });
    return value.replace(/\s{2,}/g, " ").trim();
  }

  // Suppress routine stat commentary, not transaction effects or actionable
  // messages. Match the active profile vocabulary, not a substring in chat.
  const QUIET_STAT_MESSAGE_KEYS = Object.freeze({
    points: Object.freeze([
      "money_received", "money_spent", "money_changed_positive", "money_changed_negative",
      "income_event", "expense_event", "economy_neutral", "poverty_state", "rich_state"
    ]),
    rep: Object.freeze([
      "reputation_increased", "reputation_decreased", "reputation_unchanged",
      "reputation_high", "reputation_low", "reputation_recovered", "reputation_damaged"
    ])
  });
  const ACTION_STAT_MESSAGE_KEYS = Object.freeze([
    "not_enough_money", "not_enough_stars", "generic_error", "purchase_success",
    "sale_success", "reward_received", "penalty_received", "respect_gained", "respect_lost", "disrespect_event"
  ]);

  function matchesStatProfileMessage(kind, value, keys) {
    if (!keys || !value || !Game.System || typeof Game.System.profileText !== "function") return false;
    return keys.some((key) => canonicalNonDeltaToast(kind, Game.System.profileText(key)) === value);
  }

  function installUnifiedToastOwner() {
    neutralizeLegacyStatToasts();
    bindDeltaChipTaps();
    window.addEventListener("stage7:player-entered-game", requestStartupNameToasts);

    const show = function stage6UnifiedShowStatToastV4(kind, text, options) {
      const key = STAT_KINDS.includes(String(kind || "")) ? String(kind) : "points";
      const value = canonicalNonDeltaToast(key, text);
      const actionFeedback = options?.actionFeedback === true ||
        matchesStatProfileMessage(key, value, ACTION_STAT_MESSAGE_KEYS);
      if (!value || (!actionFeedback &&
        matchesStatProfileMessage(key, value, QUIET_STAT_MESSAGE_KEYS[key]))) return null;
      const candidate = actionFeedback ? null : parseDeltaCandidate(key, text);
      if (candidate) queueDeltaToast(key, candidate);
      else {
        addUniqueMessage(toastState.pending.messages, value);
        scheduleToastFlush();
      }
      return null;
    };
    show.__stage6UnifiedToastV4 = true;

    const emit = function stage6UnifiedEmitStatDeltaV4(kind, delta) {
      queueDeltaToast(kind, delta);
      return null;
    };
    emit.__stage6UnifiedToastV4 = true;

    UI.showStatToast = show;
    UI.emitStatDelta = emit;
    UI.showInfluenceToast = (text) => UI.showStatToast("influence", text);

    window.addEventListener("resize", () => {
      queueToastReposition();
      repositionVisibleStartupNameToast();
    });
    window.addEventListener("scroll", queueToastReposition, true);
    if (window.visualViewport && typeof window.visualViewport.addEventListener === "function") {
      window.visualViewport.addEventListener("resize", queueToastReposition);
      window.visualViewport.addEventListener("scroll", queueToastReposition);
    }
    window.addEventListener("load", bindDeltaChipTaps, { once: true });
  }

  const LABEL_VARIANTS = Object.freeze({
    attack: new Set(["Вброс", "Аргумент", "Атака", "Атк", "Ход"]),
    defense: new Set(["Ответка", "Ответ", "Контраргумент"]),
    dismiss: new Set(["Отвали", "Отойти", "Отказаться", "Стоп"]),
    escape: new Set(["Свалить", "Уйти", "Выйти"])
  });

  function replaceSemanticExactText(el, variants, target) {
    if (!el || !target) return;
    const current = String(el.textContent || "").trim();
    if (variants.has(current) && current !== target) el.textContent = target;
  }

  function routeScopedNodeText(root, copy) {
    if (!root || typeof NodeFilter === "undefined") return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const parent = node.parentElement;
      if (parent && !parent.closest("#chatLog") && !parent.closest("#dmLog")) {
        const before = String(node.nodeValue || "");
        const trimmed = before.trim();
        let after = before;
        if (/^Вброс:\s*/i.test(trimmed)) after = before.replace(/Вброс:\s*/i, `${copy.attackBadge}: `);
        else if (trimmed === "Вброс" || trimmed === "Атк") after = before.replace(trimmed, copy.attackBadge);
        else if (trimmed === "Ответка" || trimmed === "Контраргумент") after = before.replace(trimmed, copy.defenseBadge);
        else if (trimmed === "Мой контраргумент") after = before.replace(trimmed, copy.ownDefenseLabel);
        else if (trimmed === "Аргумент оппонента") after = before.replace(trimmed, copy.opponentArgLabel);
        else if (trimmed === "Отвали" || trimmed === "Свалить") {
          const target = trimmed === "Отвали" ? copy.dismiss : copy.escape;
          after = before.replace(trimmed, target);
        }
        if (after !== before) node.nodeValue = after;
      }
      node = walker.nextNode();
    }
  }

  function syncHardcodedControls() {
    if (typeof document === "undefined") return;
    const profile = activeProfile();
    const copy = CONTROL_COPY[profile] || CONTROL_COPY.millennial;
    const setText = (id, value) => {
      const el = document.getElementById(id);
      if (el && String(el.textContent || "") !== value) el.textContent = value;
    };
    const setPlaceholder = (id, value) => {
      const el = document.getElementById(id);
      if (el && el.placeholder !== value) el.placeholder = value;
    };

    setPlaceholder("chatInput", copy.chatPlaceholder);
    setText("btnSend", copy.chatSend);
    setPlaceholder("dmInput", copy.dmPlaceholder);
    setText("dmSend", copy.dmSend);
    setText("btnMenu", copy.menu);

    const dmHeader = document.querySelector("#dmBlock .headerTitleText");
    if (dmHeader && dmHeader.textContent !== copy.dmHeader) dmHeader.textContent = copy.dmHeader;
    const dmTitle = document.getElementById("dmTitle");
    if (dmTitle) {
      const firstText = Array.from(dmTitle.childNodes).find((node) => node.nodeType === Node.TEXT_NODE);
      if (firstText) {
        const raw = String(firstText.nodeValue || "");
        const next = raw.includes(":") ? raw.replace(/^[^:]+:/, `${copy.dmHeader}:`) : copy.dmHeader;
        if (next !== raw) firstText.nodeValue = next;
      }
    }
    const battlesHeader = document.querySelector("#battlesBlock .battleTitleText");
    if (battlesHeader && battlesHeader.textContent !== copy.battlesHeader) battlesHeader.textContent = copy.battlesHeader;
    const eventsHeader = document.querySelector("#eventsBlock .headerTitleText");
    const eventsText = copy.eventsHeader || (typeof Data.t === "function" ? Data.t("events_header") : "События");
    if (eventsHeader && eventsHeader.textContent !== eventsText) eventsHeader.textContent = eventsText;

    document.querySelectorAll("#teachPanel .badge").forEach((el) => {
      replaceSemanticExactText(el, LABEL_VARIANTS.attack, copy.attackBadge);
      replaceSemanticExactText(el, LABEL_VARIANTS.defense, copy.defenseBadge);
    });

    const app = document.getElementById("app");
    if (app) {
      app.querySelectorAll("button, .miniBtn").forEach((el) => {
        replaceSemanticExactText(el, LABEL_VARIANTS.dismiss, copy.dismiss);
        replaceSemanticExactText(el, LABEL_VARIANTS.escape, copy.escape);
      });
    }

    routeScopedNodeText(document.getElementById("battlesBlock"), copy);
    routeScopedNodeText(document.getElementById("teachPanel"), copy);
    routeScopedNodeText(document.getElementById("dmActions"), copy);
  }

  function eventTextForProfile(text, profile) {
    const copy = CONTROL_COPY[profile] || CONTROL_COPY.millennial;
    return String(text || "")
      .replace(/\bОтвали\b/g, copy.dismiss)
      .replace(/\bСвалить\b/g, copy.escape)
      .replace(/\bВброс\b/g, copy.attackBadge)
      .replace(/\bОтветка\b/g, copy.defenseBadge)
      .replace(/\bконтраргумент\b/gi, copy.defenseBadge.toLowerCase());
  }

  function syncEventCopy() {
    if (typeof document === "undefined" || typeof NodeFilter === "undefined") return;
    const root = document.getElementById("eventsBody");
    if (!root) return;
    const profile = activeProfile();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const before = String(node.nodeValue || "");
      const after = eventTextForProfile(before, profile);
      if (after !== before) node.nodeValue = after;
      node = walker.nextNode();
    }
  }

  let syncing = false;
  function syncVisibleProfileCopy() {
    if (syncing) return;
    syncing = true;
    try {
      if (document.body) document.body.dataset.uiProfile = activeProfile();
      syncHardcodedControls();
      syncEventCopy();
    } finally {
      syncing = false;
    }
  }

  let toastRepositionQueued = false;
  function queueToastReposition() {
    if ((!hasActiveToastLayout() && observedToastElements.size === 0) || toastRepositionQueued) return;
    toastRepositionQueued = true;
    const run = () => {
      toastRepositionQueued = false;
      repositionToastStack();
    };
    if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(run);
    else setTimeout(run, 16);
  }

  let syncQueued = false;
  function queueSync() {
    if (syncQueued) return;
    syncQueued = true;
    const run = () => { syncQueued = false; syncVisibleProfileCopy(); };
    if (typeof queueMicrotask === "function") queueMicrotask(run);
    else setTimeout(run, 0);
  }

  function installProfileChangeHook() {
    if (typeof Data.setUiProfile !== "function" || Data.setUiProfile.__stage6FinalPresentationV4Wrapped) return;
    const original = Data.setUiProfile;
    const wrapped = function stage6ProfileSetV4(profile) {
      const previousProfile = activeProfile();
      const result = original.call(this, profile);
      queueSync();
      if (activeProfile() !== previousProfile && hasVisibleToastState()) rerenderVisibleToast(true);
      return result;
    };
    wrapped.__stage6FinalPresentationV4Wrapped = true;
    wrapped.__stage6FinalPresentationOriginal = original;
    Data.setUiProfile = wrapped;
  }

  function installScopedObserver() {
    if (typeof MutationObserver !== "function" || typeof document === "undefined") return null;
    const root = document.getElementById("app");
    if (!root) return null;
    const observer = new MutationObserver(() => queueSync());
    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true
    });
    return observer;
  }

  function installProfileWatcher() {
    let last = activeProfile();
    return setInterval(() => {
      const current = activeProfile();
      if (current === last) return;
      last = current;
      rerenderVisibleToast(true);
      queueSync();
    }, 250);
  }

  function visibleRoleLabel(role, profile) {
    const row = NPC_VISIBLE_ROLE_LABELS[String(role || "").trim().toUpperCase()];
    if (!row) return String(role || "");
    const key = normalizeProfileKey(profile || activeProfile());
    return row[key] || row.millennial || String(role || "");
  }

  patchProfileDictionaries();
  installSystemPresentationRouting();
  installUnifiedToastOwner();
  installProfileChangeHook();
  syncVisibleProfileCopy();
  const observer = installScopedObserver();
  observeRelevantToastAnchors();
  const profileWatcher = installProfileWatcher();

  Game.__DEV.__stage6FinalPresentationV4Installed = true;
  Game.__DEV.__stage6FinalPresentationV4Observer = observer;
  Game.__DEV.__stage6FinalPresentationV4ProfileWatcher = profileWatcher;
  Game.__DEV.__stage6Step9NpcVisibleRoleLabels = NPC_VISIBLE_ROLE_LABELS;
  Game.__DEV.stage6Step9VisibleRoleLabel = visibleRoleLabel;

  Game.__DEV.previewStage6FinalProfileV4 = function previewStage6FinalProfileV4(profile) {
    const key = normalizeProfileKey(profile);
    const layer = Data.TEXTS && Data.TEXTS[key] ? Data.TEXTS[key] : {};
    return {
      profile: key,
      controls: CONTROL_COPY[key],
      text: {
        events_header: layer.events_header,
        battle_action_accept: layer.battle_action_accept,
        battle_action_decline: layer.battle_action_decline,
        battle_action_attack: layer.battle_action_attack,
        escape_button_label: layer.escape_button_label,
        dm_empty: layer.dm_empty,
        teach_sent_dm: layer.teach_sent_dm,
        teach_sent_chat: layer.teach_sent_chat,
        invite_open_hint: layer.invite_open_hint,
        invite_invalid: layer.invite_invalid
      },
      npcRoleLabels: Object.fromEntries(Object.keys(NPC_VISIBLE_ROLE_LABELS).map((role) => [role, visibleRoleLabel(role, key)]))
    };
  };

  Game.__DEV.previewStage6UnifiedToastV4 = function previewStage6UnifiedToastV4(profile, deltas, messages) {
    const key = normalizeProfileKey(profile);
    return renderBurstText(key, {
      deltas: { ...(deltas || {}) },
      messages: Array.isArray(messages) ? messages.slice() : []
    });
  };

  Game.__DEV.smokeStage6FinalVisualToneRepairOnce = function smokeStage6FinalVisualToneRepairOnce() {
    const previews = Object.fromEntries(PROFILE_KEYS.map((profile) => [profile, Game.__DEV.previewStage6FinalProfileV4(profile)]));
    const startProfiles = Data.START_SCREEN_PROFILE_TEXTS || {};
    const roleProfilesComplete = Object.keys(NPC_VISIBLE_ROLE_LABELS).every((role) => (
      PROFILE_KEYS.every((profile) => !!visibleRoleLabel(role, profile))
    ));
    const checks = {
      installed: Game.__DEV.__stage6FinalPresentationV4Installed === true,
      fiveDistinctProfiles: new Set(PROFILE_KEYS.map((profile) => JSON.stringify(previews[profile]))).size === 5,
      genXFirstClass: !!(Data.TEXTS && Data.TEXTS.genX) && normalizeProfileKey("genx") === "genX",
      genXDmHeaderFrozen: previews.genX && previews.genX.controls.dmHeader === "Личка",
      genXBattlesFrozen: previews.genX && previews.genX.controls.battlesHeader === "Стычки",
      alphaExplicitAttackAction: previews.alpha && previews.alpha.text.battle_action_attack === "Ход",
      alphaNoZoomerEventsHeader: previews.alpha && previews.alpha.text.events_header === "Ивенты",
      startGenXExplicit: startProfiles.genX && startProfiles.genX.birth_digits_label === "Две последние цифры года рождения",
      startAlphaExplicit: startProfiles.alpha
        && startProfiles.alpha.async_value === "в чате замес."
        && startProfiles.alpha.no_simultaneous_required === "ты в деле или мимо?",
      frozenCostPlaceholdersPreserved: Data.TEXTS.genX && Data.TEXTS.genX.argument_reroll_action === "Другие аргументы - {cost} 💰",
      frozenRepPlaceholderPreserved: Data.TEXTS.alpha && Data.TEXTS.alpha.report_false_repeat === "опять мимо 💀 −{rep}⭐",
      roleProfilesComplete,
      npcGenXRoleLabels: visibleRoleLabel("COP", "genX") === "Мент" && visibleRoleLabel("MAFIA", "genX") === "Братва",
      unifiedToastShowOwned: !!(UI.showStatToast && UI.showStatToast.__stage6UnifiedToastV4),
      unifiedToastDeltaOwned: !!(UI.emitStatDelta && UI.emitStatDelta.__stage6UnifiedToastV4),
      noLegacyDeltaNodesAtInstall: !document.querySelector('.statToast--delta'),
      combinedMillennialPreview: Game.__DEV.previewStage6UnifiedToastV4("millennial", { points: -1, rep: 1 }, ["Цели +1 к репутации."]) === "Баланс: −1. Бюджет снова страдает. · Репутация +1. Карма пошла вверх. · Цели +1 к репутации.",
      combinedGenXPreview: Game.__DEV.previewStage6UnifiedToastV4("genX", { points: -1, rep: 1 }, []) === "−1. Ну бывает. · Репутация +1. Нормально.",
      combinedZoomerPreview: Game.__DEV.previewStage6UnifiedToastV4("zoomer", { points: -1, rep: 1 }, []) === "−1 💀 · Репа +1 📈",
      combinedAlphaPreview: Game.__DEV.previewStage6UnifiedToastV4("alpha", { points: -1, rep: 1 }, []) === "−1💰 L / +1⭐ · аура ↑",
      combinedBoomerPreview: Game.__DEV.previewStage6UnifiedToastV4("boomer", { points: -1, rep: 1 }, []) === "Списано 1. Репутация выросла на 1.",
      targetRepNotParsedAsPlayerDelta: [
        "Цель получила +1 ⭐.",
        "Цель: +1⭐.",
        "Цели +1⭐."
      ].every((text) => parseDeltaCandidate("rep", text) === null),
      playerRepPositiveStillParses: parseDeltaCandidate("rep", "Вы получили +1 ⭐.") === 1,
      playerRepNegativeStillParses: parseDeltaCandidate("rep", "Репутация −1 ⭐.") === -1,
      playerPointsPositiveStillParses: parseDeltaCandidate("points", "Вы получили +2 💰.") === 2,
      playerPointsNegativeStillParses: parseDeltaCandidate("points", "Списано 2 💰.") === -2,
      profileChangeWrapped: !!(Data.setUiProfile && Data.setUiProfile.__stage6FinalPresentationV4Wrapped),
      systemPresentationWrapped: !!(Game.System && Game.System.__stage6FinalPresentationV4Wrapped),
      observerInstalled: !!observer,
      profileWatcherInstalled: !!profileWatcher
    };
    const failures = Object.keys(checks).filter((key) => checks[key] !== true);
    return {
      ok: failures.length === 0,
      buildTag: BUILD_TAG,
      smokeVersion: SMOKE_VERSION,
      activeProfile: activeProfile(),
      checks,
      failures,
      previews,
      toastPreviews: {
        boomer: Game.__DEV.previewStage6UnifiedToastV4("boomer", { points: -1, rep: 1 }, []),
        genX: Game.__DEV.previewStage6UnifiedToastV4("genX", { points: -1, rep: 1 }, []),
        millennial: Game.__DEV.previewStage6UnifiedToastV4("millennial", { points: -1, rep: 1 }, []),
        zoomer: Game.__DEV.previewStage6UnifiedToastV4("zoomer", { points: -1, rep: 1 }, []),
        alpha: Game.__DEV.previewStage6UnifiedToastV4("alpha", { points: -1, rep: 1 }, [])
      },
      targetRepPreviews: {
        boomer: targetRepMessage("boomer", 1),
        genX: targetRepMessage("genX", 1),
        millennial: targetRepMessage("millennial", 1),
        zoomer: targetRepMessage("zoomer", 1),
        alpha: targetRepMessage("alpha", 1)
      }
    };
  };

  Game.__DEV.smokeStage6Step9FiveProfileRuntimeOnce = Game.__DEV.smokeStage6FinalVisualToneRepairOnce;

  console.warn("STAGE6_FINAL_PRESENTATION_V4_READY", {
    buildTag: BUILD_TAG,
    smokeVersion: SMOKE_VERSION,
    profile: activeProfile(),
    unifiedToast: true
  });
})();
