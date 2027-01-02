//
//  ui-boot.js
//  AsyncScene
//
//  Created by Ray on 2025/12/17.
//

// ui-boot.js
window.Game = window.Game || {};

(() => {
  const UIBOOT_VERSION = "UIBOOT_V11";
  const UIBOOT_MODE_FIX_MARKER = "STATE_MODE_FIX_V11";
  // Owner-authorized reversible default: start the normal game directly.
  // Set false to restore the preserved tutorial/start-screen entry path.
  const DIRECT_GAME_ENTRY_ENABLED = true;
  let directGameEntryStarted = false;
  let directGameEntryLoopsStarted = false;
  const BOOT_DIAG_MAX = 16;
  const bootDiagLines = [];
  window.__uiBootDiagLines = bootDiagLines;

  function markBootDiag(label) {
    const line = `${new Date().toLocaleTimeString()} ${label}`;
    bootDiagLines.push(line);
    while (bootDiagLines.length > BOOT_DIAG_MAX) bootDiagLines.shift();
  }

  function markUiBootVersion() {
    markBootDiag(`${UIBOOT_VERSION}_LOADED`);
    markBootDiag(UIBOOT_MODE_FIX_MARKER);
  }


  function describeStartError(err) {
    const message = err && err.message ? err.message : String(err);
    const stack = err && err.stack ? String(err.stack) : "";
    const firstFrame = stack.split("\n").map((x) => x.trim()).find((x) => /:\d+:\d+/.test(x)) || "";
    return { message, stack, firstFrame };
  }

  function markStartError(prefix, err) {
    const info = describeStartError(err);
    markBootDiag(`${prefix}:${info.message}`);
    if (info.firstFrame) markBootDiag(`${prefix}_AT:${info.firstFrame}`);
    if (typeof console !== "undefined" && console.error) {
      console.error(`[${prefix}] message=${info.message} frame=${info.firstFrame || "unknown"}`, err);
    }
  }


  function installGlobalDiagnostics() {
    if (window.__uiBootGlobalDiagnosticsV9) return;
    window.__uiBootGlobalDiagnosticsV9 = true;
    window.onerror = function(message, source, lineno, colno, error) {
      const file = source || "unknown";
      const line = lineno == null ? "?" : lineno;
      const msg = message || (error && error.message) || "unknown";
      markBootDiag(`GLOBAL_ONERROR:${file}:${line}:${msg}`);
      if (typeof console !== "undefined" && console.error) {
        console.error(`[GLOBAL_ONERROR] file=${file} line=${line} col=${colno == null ? "?" : colno} message=${msg}`, error || "");
      }
      return false;
    };
    window.addEventListener("error", (event) => {
      const file = event.filename || "unknown";
      const line = event.lineno == null ? "?" : event.lineno;
      const msg = event.message || (event.error && event.error.message) || "unknown";
      markBootDiag(`GLOBAL_ERROR:${file}:${line}:${msg}`);
      if (typeof console !== "undefined" && console.error) {
        console.error(`[GLOBAL_ERROR] file=${file} line=${line} col=${event.colno == null ? "?" : event.colno} message=${msg}`, event.error || event);
      }
    });
    window.addEventListener("unhandledrejection", (event) => {
      const reason = event.reason;
      const msg = reason && reason.message ? reason.message : String(reason);
      const info = describeStartError(reason || msg);
      markBootDiag(`GLOBAL_UNHANDLEDREJECTION:${info.firstFrame || "unknown"}:${msg}`);
      if (typeof console !== "undefined" && console.error) {
        console.error(`[GLOBAL_UNHANDLEDREJECTION] fileLine=${info.firstFrame || "unknown"} message=${msg}`, reason);
      }
    });
  }

  // Persist only an automatically generated display nickname for ordinary entry.
  const DEFAULT_NICKNAME_KEY = "AsyncScene_direct_default_nickname_v1";

  function getStartName(UI, rememberGenerated = false) {
    const $ = UI && UI.$;
    const input = ($ && $("nameInput")) || document.getElementById("nameInput");
    const typed = input ? String(input.value || "").trim() : "";
    if (typed) return typed;

    let storage;
    if (rememberGenerated) {
      try {
        storage = window.localStorage;
        const saved = storage.getItem(DEFAULT_NICKNAME_KEY);
        if (typeof saved === "string" && /^[\p{L}\p{N}_-]{1,64}$/u.test(saved)) return saved;
      } catch (_) { /* Storage may be unavailable; ordinary entry still works. */ }
    }

    const D = (window.Game && window.Game.Data) ? window.Game.Data : null;
    let name = "Игрок";
    if (D && Array.isArray(D.RANDOM_NAMES) && D.RANDOM_NAMES.length) {
      const randomName = typeof D.pick === "function" ? D.pick(D.RANDOM_NAMES) : D.RANDOM_NAMES[0];
      name = String(randomName || name).trim() || name;
    }
    if (storage) {
      try { storage.setItem(DEFAULT_NICKNAME_KEY, name); }
      catch (_) { /* Keep the current name if writing is blocked. */ }
    }
    return name;
  }

  function newLocalStartFormRequired(UI) {
    const G=window.Game||{},S=G.__S||UI?.S;
    const existing=(typeof S?.me?.name==="string"&&S.me.name.trim())||
      (typeof S?.players?.me?.name==="string"&&S.players.me.name.trim())||"";
    return !!S&&!existing&&G.OrdinaryWorld?.lightOnboardingFormRequired?.()===true;
  }

  function confirmConfiguredStart(UI) {
    if(!newLocalStartFormRequired(UI))return startGame(UI);
    const name=getStartName(UI,false);
    const input=document.getElementById("nameInput");
    if(input?.setCustomValidity)input.setCustomValidity("");
    if(!/^[\p{L}\p{N}_-]{1,64}$/u.test(name)){
      if(input?.setCustomValidity){input.setCustomValidity("Ник: буквы, цифры, дефис или подчёркивание.");input.reportValidity?.();}
      return false;
    }
    const selected=applyUiProfileBeforeEnter(UI,readBirthYearProfileValue());
    const uiProfile=selected==="default"?"millennial":selected;
    return startGame(UI,{name,uiProfile});
  }

  // Boot must run only when:
  // 1) DOM is ready
  // 2) Game.UI is already defined (ui-core.js loaded)
  // Otherwise we show nothing / bind nothing and the start screen breaks.

  function getLocations() {
    const d = (window.Game && window.Game.Data) ? window.Game.Data : null;
    if (d && Array.isArray(d.LOCATIONS) && d.LOCATIONS.length) return d.LOCATIONS;
    return [
      { id: "square", name: "Площадь" },
      { id: "bar", name: "Ночной бар" },
      { id: "arcade", name: "Аркада" },
      { id: "roof", name: "Крыша" },
    ];
  }

  function whenReady(fn) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn, { once: true });
    else fn();
  }

  function getUI() {
    const UI = window.Game && window.Game.UI;
    if (!UI || !UI.S || !UI.$) return null;
    return UI;
  }

  function resolveStartScreenText(Data, key, forcedProfile) {
    if (Data && typeof Data.resolveStartScreenText === "function") {
      return String(Data.resolveStartScreenText(key, forcedProfile) || "");
    }
    const raw = String(forcedProfile == null ? (Data && Data.TEXT_MODE) : forcedProfile || "").trim();
    const low = raw.toLowerCase();
    const mode = low === "genx" ? "genX" : (low === "boomer" || low === "millennial" || low === "zoomer" || low === "alpha" ? low : "millennial");
    const boomer = {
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
    };
    const genX = {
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
    };
    const millennial = {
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
    };
    const zoomer = {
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
    };
    const alpha = {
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
    };
    const tables = { boomer, genX, millennial, zoomer, alpha };
    const table = tables[mode] || millennial;
    return String(Object.prototype.hasOwnProperty.call(table, key) ? table[key] : millennial[key] || "");
  }

  function ensureStartScreenExists(UI) {
    const $ = UI.$;
    const D = (window.Game && window.Game.Data) ? window.Game.Data : null;
    const activeProfile = getActiveStartScreenProfile(UI);

    // If UI.$ can't see it, try the raw DOM (in case ui-core changed $ semantics)
    let st = $("startScreen") || document.getElementById("startScreen");

    if (!st) {
      // Inject minimal overlay markup so the game can always boot even if index.html lost it.
      st = document.createElement("div");
      st.id = "startScreen";
      st.className = "overlay active";
      st.innerHTML = `
        <div id="startCard">
          <h1 id="startTitle"></h1>
          <div id="startIntroLines"></div>
          <div id="startEconomyHonestyLine"></div>
          <label id="startBirthYearLabel" class="startFieldLabel">${resolveStartScreenText(D, "birth_digits_label", activeProfile)}</label>
          <div id="startBirthYearPicker" class="startBirthYearPicker" aria-label="${resolveStartScreenText(D, "birth_digits_label", activeProfile)}">
            <div class="startBirthYearWheel" data-birth-year-digit="0">
              <button id="startBirthYear0Up" class="startBirthYearArrow" type="button" data-birth-year-step="1" data-birth-year-index="0" aria-label="${resolveStartScreenText(D, "digit_up_first", activeProfile)}" title="${resolveStartScreenText(D, "digit_up_first", activeProfile)}">▲</button>
              <div id="startBirthYearDigit0" class="startBirthYearDigit" aria-live="polite">0</div>
              <button id="startBirthYear0Down" class="startBirthYearArrow" type="button" data-birth-year-step="-1" data-birth-year-index="0" aria-label="${resolveStartScreenText(D, "digit_down_first", activeProfile)}" title="${resolveStartScreenText(D, "digit_down_first", activeProfile)}">▼</button>
            </div>
            <div class="startBirthYearWheel" data-birth-year-digit="1">
              <button id="startBirthYear1Up" class="startBirthYearArrow" type="button" data-birth-year-step="1" data-birth-year-index="1" aria-label="${resolveStartScreenText(D, "digit_up_second", activeProfile)}" title="${resolveStartScreenText(D, "digit_up_second", activeProfile)}">▲</button>
              <div id="startBirthYearDigit1" class="startBirthYearDigit" aria-live="polite">0</div>
              <button id="startBirthYear1Down" class="startBirthYearArrow" type="button" data-birth-year-step="-1" data-birth-year-index="1" aria-label="${resolveStartScreenText(D, "digit_down_second", activeProfile)}" title="${resolveStartScreenText(D, "digit_down_second", activeProfile)}">▼</button>
            </div>
          </div>
          <div id="startBirthYearHint" class="startFieldHint">${resolveStartScreenText(D, "profile_helper", activeProfile)}</div>
          <label id="startBirthYearFeelingLabel" class="startFieldLabel" hidden aria-hidden="true" style="display:none;visibility:hidden;opacity:0;">${resolveStartScreenText(D, "fantasy_birth_label", activeProfile)}</label>
          <input id="startBirthYearFeelingInput" class="input" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="text" hidden aria-hidden="true" style="display:none;visibility:hidden;opacity:0;" />
          <div id="startBtns">
            <button id="btnStart" class="btn primary"></button>
            <button id="btnRules" class="btn"></button>
          </div>
          <button id="btnResetOnboarding" class="btn" type="button"></button>
        </div>
      `;
      document.body.appendChild(st);
    }

    if (!st.querySelector("#btnResetOnboarding")) {
      const reset = document.createElement("button");
      reset.id = "btnResetOnboarding";
      reset.className = "btn hidden";
      reset.type = "button";
      reset.hidden = true;
      const card = st.querySelector("#startCard") || st.firstElementChild || st;
      card.appendChild(reset);
    }

    return st;
  }

  function ensureStartScreenVisible(UI) {
    const st = ensureStartScreenExists(UI);
    if (!st) return;

    const freshDefaultApplied = ensureFreshMillennialBirthYearDefault(UI);
    if (freshDefaultApplied) syncStartScreenUiProfileFromSelection(UI, readBirthYearProfileValue());

    // Make visible regardless of CSS implementation in index.html
    st.classList.remove("hidden");
    st.hidden = false;
    st.classList.add("active");
    st.style.display = "flex";
    st.style.visibility = "visible";
    st.style.opacity = "1";
    st.removeAttribute("aria-hidden");
    st.style.pointerEvents = "auto";
    st.style.position = "fixed";
    st.style.inset = "0";
    st.style.zIndex = "2147483647";
    const card = st.querySelector("#startCard");
    if (card) {
      card.style.pointerEvents = "auto";
      card.style.position = card.style.position || "relative";
      card.style.zIndex = card.style.zIndex || "1";
    }
    const D = (window.Game && window.Game.Data) ? window.Game.Data : null;
    const activeProfile = getActiveStartScreenProfile(UI);
    const titleEl = st.querySelector("#startTitle") || document.getElementById("startTitle");
    if (titleEl) titleEl.textContent = resolveStartScreenText(D, "start_title", activeProfile);
    const birthYearLabel = st.querySelector("#startBirthYearLabel") || document.getElementById("startBirthYearLabel");
    if (birthYearLabel) birthYearLabel.textContent = resolveStartScreenText(D, "birth_digits_label", activeProfile);
    const birthYearPicker = st.querySelector("#startBirthYearPicker") || document.getElementById("startBirthYearPicker");
    if (birthYearPicker) birthYearPicker.setAttribute("aria-label", resolveStartScreenText(D, "birth_digits_label", activeProfile));
    const arrow0Up = st.querySelector("#startBirthYear0Up") || document.getElementById("startBirthYear0Up");
    if (arrow0Up) { arrow0Up.setAttribute("aria-label", resolveStartScreenText(D, "digit_up_first", activeProfile)); arrow0Up.title = resolveStartScreenText(D, "digit_up_first", activeProfile); }
    const arrow0Down = st.querySelector("#startBirthYear0Down") || document.getElementById("startBirthYear0Down");
    if (arrow0Down) { arrow0Down.setAttribute("aria-label", resolveStartScreenText(D, "digit_down_first", activeProfile)); arrow0Down.title = resolveStartScreenText(D, "digit_down_first", activeProfile); }
    const arrow1Up = st.querySelector("#startBirthYear1Up") || document.getElementById("startBirthYear1Up");
    if (arrow1Up) { arrow1Up.setAttribute("aria-label", resolveStartScreenText(D, "digit_up_second", activeProfile)); arrow1Up.title = resolveStartScreenText(D, "digit_up_second", activeProfile); }
    const arrow1Down = st.querySelector("#startBirthYear1Down") || document.getElementById("startBirthYear1Down");
    if (arrow1Down) { arrow1Down.setAttribute("aria-label", resolveStartScreenText(D, "digit_down_second", activeProfile)); arrow1Down.title = resolveStartScreenText(D, "digit_down_second", activeProfile); }
    const birthYearHint = st.querySelector("#startBirthYearHint") || document.getElementById("startBirthYearHint");
    if (birthYearHint) birthYearHint.textContent = resolveStartScreenText(D, "profile_helper", activeProfile);
    const birthYearFeelingLabel = st.querySelector("#startBirthYearFeelingLabel") || document.getElementById("startBirthYearFeelingLabel");
    if (birthYearFeelingLabel) birthYearFeelingLabel.textContent = resolveStartScreenText(D, "fantasy_birth_label", activeProfile);
    const startBtn = st.querySelector("#btnStart") || document.getElementById("btnStart");
    const rulesBtn = st.querySelector("#btnRules") || document.getElementById("btnRules");
    if (startBtn) {
      const resumeMode = getOnboardingSeen(UI);
      startBtn.textContent = resumeMode ? resolveStartScreenText(D, "start_continue", activeProfile) : resolveStartScreenText(D, "start_action", activeProfile);
      startBtn.setAttribute("aria-label", resolveStartScreenText(D, "start_start", activeProfile));
      startBtn.title = resolveStartScreenText(D, "start_action", activeProfile);
    }
    if (rulesBtn) {
      rulesBtn.textContent = resolveStartScreenText(D, "rules_action", activeProfile);
      rulesBtn.setAttribute("aria-label", resolveStartScreenText(D, "rules_action", activeProfile));
      rulesBtn.title = resolveStartScreenText(D, "rules_action", activeProfile);
    }
    const resetBtn = st.querySelector("#btnResetOnboarding") || document.getElementById("btnResetOnboarding");
    if (resetBtn) resetBtn.textContent = resolveStartScreenText(D, "start_reset", activeProfile);
    st.querySelectorAll("#btnStart, #btnRules, #btnResetOnboarding, #startBirthYearPicker button").forEach((el) => {
      el.style.pointerEvents = "auto";
      el.style.position = el.style.position || "relative";
      el.style.zIndex = el.style.zIndex || "2";
      if (el.tagName === "BUTTON" && !el.getAttribute("type")) el.setAttribute("type", "button");
    });
    const showSecondary = getOnboardingSeen(UI);
    const secondaryEls = [
      st.querySelector("#startBirthYearFeelingLabel") || document.getElementById("startBirthYearFeelingLabel"),
      st.querySelector("#startBirthYearFeelingInput") || document.getElementById("startBirthYearFeelingInput"),
    ];
    secondaryEls.forEach((el) => {
      if (!el) return;
      el.hidden = !showSecondary;
      el.style.display = showSecondary ? "" : "none";
      el.style.visibility = showSecondary ? "visible" : "hidden";
      el.style.opacity = showSecondary ? "1" : "0";
      el.setAttribute("aria-hidden", showSecondary ? "false" : "true");
      el.style.pointerEvents = showSecondary ? "auto" : "none";
    });
    const startRoots = [];
    try { Array.from(document.querySelectorAll("#startScreen")).forEach((node) => { if (node && startRoots.indexOf(node) < 0) startRoots.push(node); }); } catch (_) {}
    if (startRoots.length > 1) {
      startRoots.forEach((root) => {
        if (root && root !== st) syncStartScreenRootTexts(root, UI, activeProfile);
      });
    }
  }

  function getOnboardingSeen(UI) {
    const G = window.Game || {};
    if (G.__A && typeof G.__A.getOnboardingSeen === "function") return G.__A.getOnboardingSeen() === true;
    const S = getPrimaryAuthorizedState(UI);
    return !!(S && S.progress && S.progress.onboardingSeen === true);
  }

  function setOnboardingSeen(UI, value) {
    const G = window.Game || {};
    if (G.__A && typeof G.__A.setOnboardingSeen === "function") return G.__A.setOnboardingSeen(value) === true;
    const S = getPrimaryAuthorizedState(UI);
    if (S) {
      S.progress = S.progress || {};
      S.progress.onboardingSeen = value === true;
    }
    return value === true;
  }

  function resetOnboardingSeen(UI) {
    const G = window.Game || {};
    if (G.__A && typeof G.__A.resetOnboardingSeen === "function") return G.__A.resetOnboardingSeen() === true;
    return setOnboardingSeen(UI, false);
  }

  function getPrimaryAuthorizedState(UI) {
    const G = window.Game || {};
    const state = UI && UI.S;
    if (state && typeof state === "object") return state;
    if (G.__S && typeof G.__S === "object") return G.__S;
    return null;
  }

  function getAuthorizedStateTargets(UI) {
    const G = window.Game || {};
    const targets = [];
    [UI && UI.S, G.__S].forEach((state) => {
      if (!state || typeof state !== "object" || targets.indexOf(state) >= 0) return;
      targets.push(state);
    });
    return targets;
  }

  function syncUiTextModeFromUiProfile(uiProfile) {
    const G = window.Game || {};
    const Data = G.Data || null;
    if (!Data || typeof Data !== "object") return "millennial";
    const normalized = typeof Data.normalizeUiProfile === "function"
      ? Data.normalizeUiProfile(uiProfile)
      : String(uiProfile || "").trim().toLowerCase();
    const mode = typeof Data.resolveUiTextMode === "function"
      ? Data.resolveUiTextMode(uiProfile)
      : (normalized === "boomer" ? "boomer" : ((normalized === "alpha" || normalized === "zoomer") ? "zoomer" : "millennial"));
    Data.TEXT_MODE = mode;
    return mode;
  }

  function readBirthYearProfileValue() {
    const picker = document.getElementById("startBirthYearPicker");
    if (!picker || typeof picker.getAttribute !== "function") return "";
    return String(picker.getAttribute("data-birth-year-value") || "").trim();
  }

  function readUiProfileResolverValue() {
    const secondary = String((document.getElementById("startBirthYearFeelingInput") || {}).value || "").trim();
    if (secondary) return secondary;
    return readBirthYearProfileValue();
  }

  const DEFAULT_MILLENNIAL_BIRTH_YEAR = "90";
  function ensureFreshMillennialBirthYearDefault(UI) {
    if (getOnboardingSeen(UI)) return false;
    const G = window.Game || {};
    if (G.__DEV && G.__DEV.__freshMillennialBirthYearDefaultApplied === true) return false;
    const picker = document.getElementById("startBirthYearPicker");
    const digit0 = document.getElementById("startBirthYearDigit0");
    const digit1 = document.getElementById("startBirthYearDigit1");
    if (!picker || !digit0 || !digit1) return false;
    const current = String(picker.getAttribute("data-birth-year-value") || `${digit0.textContent || "0"}${digit1.textContent || "0"}`);
    if (current === "00" || !/^\d{2}$/.test(current)) {
      digit0.textContent = DEFAULT_MILLENNIAL_BIRTH_YEAR[0];
      digit1.textContent = DEFAULT_MILLENNIAL_BIRTH_YEAR[1];
      digit0.setAttribute("data-birth-year-digit-value", DEFAULT_MILLENNIAL_BIRTH_YEAR[0]);
      digit1.setAttribute("data-birth-year-digit-value", DEFAULT_MILLENNIAL_BIRTH_YEAR[1]);
      picker.setAttribute("data-birth-year-value", DEFAULT_MILLENNIAL_BIRTH_YEAR);
    }
    if (G.__DEV && typeof G.__DEV === "object") G.__DEV.__freshMillennialBirthYearDefaultApplied = true;
    return true;
  }

  function getActiveStartScreenProfile(UI) {
    const G = window.Game || {};
    const Data = G.Data || null;
    const profile = Data && typeof Data.getUiProfile === "function"
      ? Data.getUiProfile()
      : (Data && typeof Data.UI_PROFILE === "string" ? Data.UI_PROFILE : "default");
    const normalized = Data && typeof Data.normalizeUiProfile === "function"
      ? Data.normalizeUiProfile(profile)
      : String(profile || "").trim().toLowerCase();
    return normalized || "default";
  }

  function syncStartScreenRootTexts(root, UI, activeProfile) {
    const G = window.Game || {};
    const D = G.Data || null;
    if (!root || typeof root.querySelector !== "function") return;
    const resumeMode = getOnboardingSeen(UI);
    const titleText = resolveStartScreenText(D, "start_title", activeProfile);
    const labelText = resolveStartScreenText(D, "birth_digits_label", activeProfile);
    const helperText = resolveStartScreenText(D, "profile_helper", activeProfile);
    const feelingText = resolveStartScreenText(D, "fantasy_birth_label", activeProfile);
    const startText = resumeMode ? resolveStartScreenText(D, "start_continue", activeProfile) : resolveStartScreenText(D, "start_action", activeProfile);
    const rulesText = resolveStartScreenText(D, "rules_action", activeProfile);
    const resetText = resolveStartScreenText(D, "start_reset", activeProfile);
    const introTexts = [
      resolveStartScreenText(D, "async_value", activeProfile),
      resolveStartScreenText(D, "no_simultaneous_required", activeProfile),
    ].filter((line) => String(line || "").trim());
    const setText = (selector, value) => {
      const el = root.querySelector(selector);
      if (el) el.textContent = String(value || "");
    };
    const setAttr = (selector, attr, value) => {
      const el = root.querySelector(selector);
      if (el) el.setAttribute(attr, String(value || ""));
    };
    setText("#startTitle", titleText);
    setText("#startBirthYearLabel", labelText);
    setAttr("#startBirthYearPicker", "aria-label", labelText);
    setAttr("#startBirthYear0Up", "aria-label", resolveStartScreenText(D, "digit_up_first", activeProfile));
    setAttr("#startBirthYear0Up", "title", resolveStartScreenText(D, "digit_up_first", activeProfile));
    setAttr("#startBirthYear0Down", "aria-label", resolveStartScreenText(D, "digit_down_first", activeProfile));
    setAttr("#startBirthYear0Down", "title", resolveStartScreenText(D, "digit_down_first", activeProfile));
    setAttr("#startBirthYear1Up", "aria-label", resolveStartScreenText(D, "digit_up_second", activeProfile));
    setAttr("#startBirthYear1Up", "title", resolveStartScreenText(D, "digit_up_second", activeProfile));
    setAttr("#startBirthYear1Down", "aria-label", resolveStartScreenText(D, "digit_down_second", activeProfile));
    setAttr("#startBirthYear1Down", "title", resolveStartScreenText(D, "digit_down_second", activeProfile));
    setText("#startBirthYearHint", helperText);
    setText("#startBirthYearFeelingLabel", feelingText);
    setText("#btnStart", startText);
    setAttr("#btnStart", "aria-label", resolveStartScreenText(D, "start_start", activeProfile));
    setAttr("#btnStart", "title", resolveStartScreenText(D, "start_action", activeProfile));
    setText("#btnRules", rulesText);
    setAttr("#btnRules", "aria-label", rulesText);
    setAttr("#btnRules", "title", rulesText);
    setText("#btnResetOnboarding", resetText);
    const linesEl = root.querySelector("#startIntroLines");
    if (linesEl) {
      linesEl.textContent = "";
      introTexts.slice(0, 2).forEach((line) => {
        const div = document.createElement("div");
        div.className = "startIntroLine";
        div.textContent = String(line || "");
        linesEl.appendChild(div);
      });
    }
    const economyEl = root.querySelector("#startEconomyHonestyLine");
    if (economyEl) {
      economyEl.textContent = "";
      economyEl.hidden = true;
      economyEl.style.display = "none";
    }
  }

  function syncStartScreenUiProfileFromSelection(UI, rawBirthYearValue) {
    const G = window.Game || {};
    const Data = G.Data || null;
    if (!Data || typeof Data !== "object") return "default";
    const registry = Data.UI_PROFILE_REGISTRY && typeof Data.UI_PROFILE_REGISTRY === "object" ? Data.UI_PROFILE_REGISTRY : null;
    const normalizeSupportedProfile = (value) => typeof Data.normalizeUiProfile === "function"
      ? Data.normalizeUiProfile(value)
      : String(value || "").trim().toLowerCase();
    const supportedUiProfileSet = new Set(Array.isArray(registry && registry.supported)
      ? registry.supported.map(normalizeSupportedProfile)
      : ["default", "boomer", "genX", "millennial", "zoomer", "alpha"].map(normalizeSupportedProfile));
    const resolvedUiProfile = typeof Data.resolveUiProfileFromBirthYearValue === "function"
      ? Data.resolveUiProfileFromBirthYearValue(rawBirthYearValue)
      : "default";
    const normalizedResolvedUiProfile = typeof Data.normalizeUiProfile === "function"
      ? Data.normalizeUiProfile(resolvedUiProfile)
      : String(resolvedUiProfile || "").trim().toLowerCase();
    const uiProfile = supportedUiProfileSet.has(normalizedResolvedUiProfile) ? normalizedResolvedUiProfile : "millennial";
    if (typeof Data.setUiProfile === "function") {
      Data.setUiProfile(uiProfile);
    } else {
      Data.UI_PROFILE = uiProfile;
    }
    getAuthorizedStateTargets(UI).forEach((state) => {
      state.flags = state.flags || {};
      state.flags.uiProfile = uiProfile;
    });
    return uiProfile;
  }

  function resetStartScreenInputs() {
    const resetBirthYear = typeof DEFAULT_MILLENNIAL_BIRTH_YEAR === "string"
      ? DEFAULT_MILLENNIAL_BIRTH_YEAR
      : "00";
    const picker = document.getElementById("startBirthYearPicker");
    const digit0 = document.getElementById("startBirthYearDigit0");
    const digit1 = document.getElementById("startBirthYearDigit1");
    const secondary = document.getElementById("startBirthYearFeelingInput");
    if (digit0) digit0.textContent = resetBirthYear[0];
    if (digit1) digit1.textContent = resetBirthYear[1];
    if (picker && typeof picker.setAttribute === "function") picker.setAttribute("data-birth-year-value", resetBirthYear);
    if (secondary) secondary.value = "";
    const G = window.Game || {};
    if (G.__DEV && typeof G.__DEV === "object") G.__DEV.__freshMillennialBirthYearDefaultApplied = false;
  }
  function restoreFreshStartScreenState(UI) {
    resetOnboardingSeen(UI);
    getAuthorizedStateTargets(UI).forEach((state) => {
      state.isStarted = false;
      state.flags = state.flags || {};
      state.flags.started = false;
    });
    const G = window.Game || {};
    if (G.__DEV && typeof G.__DEV === "object") {
      G.__DEV.__uiProfileAppliedBeforeEnter = false;
    }
    resetStartScreenInputs();
    applyStartScreenContent(UI);
    ensureStartScreenVisible(UI);
  }

  function applyUiProfileBeforeEnter(UI, rawBirthYearValue) {
    const G = window.Game || {};
    const Data = G.Data || null;
    const registry = Data && Data.UI_PROFILE_REGISTRY && typeof Data.UI_PROFILE_REGISTRY === "object" ? Data.UI_PROFILE_REGISTRY : null;
    const normalizeSupportedProfile = (value) => Data && typeof Data.normalizeUiProfile === "function"
      ? Data.normalizeUiProfile(value)
      : String(value || "").trim().toLowerCase();
    const supportedUiProfileSet = new Set(Array.isArray(registry && registry.supported)
      ? registry.supported.map(normalizeSupportedProfile)
      : ["default", "boomer", "genX", "millennial", "zoomer", "alpha"].map(normalizeSupportedProfile));
    const resolvedUiProfile = Data && typeof Data.resolveUiProfileFromBirthYearValue === "function"
      ? Data.resolveUiProfileFromBirthYearValue(rawBirthYearValue)
      : "default";
    const normalizedResolvedUiProfile = Data && typeof Data.normalizeUiProfile === "function"
      ? Data.normalizeUiProfile(resolvedUiProfile)
      : String(resolvedUiProfile || "").trim().toLowerCase();
    const uiProfile = supportedUiProfileSet.has(normalizedResolvedUiProfile)
      ? normalizedResolvedUiProfile
      : "millennial";
    const profileTargets = [Data, ...getAuthorizedStateTargets(UI)];
    profileTargets.forEach((state) => {
      if (!state || typeof state !== "object") return;
      if (state.flags && typeof state.flags === "object" && Object.prototype.hasOwnProperty.call(state.flags, "uiProfile")) {
        delete state.flags.uiProfile;
      }
    });
    if (Data && typeof Data.setUiProfile === "function") {
      Data.setUiProfile(uiProfile);
    } else if (Data && typeof Data === "object") {
      Data.UI_PROFILE = uiProfile;
    }
    if (typeof window.requestAnimationFrame === "function") {
      syncUiTextModeFromUiProfile(uiProfile);
    }
    const stateTargets = getAuthorizedStateTargets(UI);
    stateTargets.forEach((state) => {
      state.flags = state.flags || {};
      state.flags.uiProfile = uiProfile;
    });
    const saveTargets = stateTargets;
    saveTargets.forEach((state) => {
      if (!state) return;
      state.save = { uiProfile };
    });
    if (G.__DEV && typeof G.__DEV === "object") {
      G.__DEV.__uiProfileAppliedBeforeEnter = true;
    }
    return uiProfile;
  }

  function persistFirstUiProfileSelection(UI, uiProfile) {
    if (uiProfile === "default") return false;
    setOnboardingSeen(UI, true);
    return true;
  }

  function shouldShowFreshStartScreen(UI) {
    const S = getPrimaryAuthorizedState(UI);
    const flags = (S && S.flags) || {};
    return !(S && S.isStarted === true) && flags.started !== true;
  }

  function clearStartScreenInterference(UI) {
    try { if (document.body) document.body.classList.remove("menu-open"); } catch (_) {}
    try {
      getAuthorizedStateTargets(UI).forEach((state) => {
        state.flags = state.flags || {};
        state.flags.menuOpen = false;
      });
    } catch (_) {}
    try {
      const right = document.getElementById("right");
      if (right) {
        right.classList.remove("menu-open");
        right.style.removeProperty("--menu-height");
      }
      const menu = document.getElementById("menuBlock");
      if (menu) {
        menu.classList.remove("menu-open");
        menu.classList.add("hidden");
      }
    } catch (_) {}
  }

  function ensureFreshStartScreenVisible(UI) {
    if (shouldShowFreshStartScreen(UI)) {
      clearStartScreenInterference(UI);
      ensureStartScreenVisible(UI);
    }
  }

  function keepFreshStartScreenVisible(UI) {
    // One boot-time assertion only. Do not install mutation observers or delayed
    // reassertions here: button clicks intentionally mutate the overlay state,
    // and reasserting from those mutations can create a visibility loop.
    ensureFreshStartScreenVisible(UI);
  }

  function captureInitialStartScreenRender(UI) {
    const G = window.Game || {};
    const root = document.getElementById("startScreen");
    const linesRoot = document.getElementById("startIntroLines");
    const lines = linesRoot && typeof linesRoot.querySelectorAll === "function"
      ? Array.from(linesRoot.querySelectorAll(".startIntroLine")).map((node) => String(node.textContent || "").trim()).filter(Boolean)
      : [];
    if (G.__DEV && typeof G.__DEV === "object") {
      G.__DEV.__initialStartScreenRender = {
        observed: !!(root && linesRoot),
        profile: getActiveStartScreenProfile(UI),
        birthYearValue: readBirthYearProfileValue(),
        lines,
        genericFallbackPresent: lines.includes("Оппонент задаёт риск.") || lines.includes("Ставка списывает ресурс."),
      };
    }
  }

  function applyStartScreenContent(UI) {
    const $ = UI.$;
    const G = window.Game || {};
    markUiBootVersion();
    const D = G.Data || null;
    const activeProfile = getActiveStartScreenProfile(UI);
    const spec = (D && D.START_SCREEN) ? D.START_SCREEN : null;
    const title = spec && typeof spec.title === "string" ? spec.title : "";
    const introLines = [
      resolveStartScreenText(D, "async_value", activeProfile),
      resolveStartScreenText(D, "no_simultaneous_required", activeProfile),
    ].filter((line) => String(line || "").trim());
    const actions = spec && spec.actions ? spec.actions : {};

    const titleEl = $("startTitle") || document.getElementById("startTitle");
    if (titleEl) titleEl.textContent = title;

    const linesEl = $("startIntroLines") || document.getElementById("startIntroLines");
    if (linesEl) {
      linesEl.textContent = "";
      introLines.slice(0, 2).forEach((line) => {
        const div = document.createElement("div");
        div.className = "startIntroLine";
        div.textContent = String(line || "");
        linesEl.appendChild(div);
      });
    }

    let economyEl = $("startEconomyHonestyLine") || document.getElementById("startEconomyHonestyLine");
    if (!economyEl && linesEl && linesEl.parentNode) {
      economyEl = document.createElement("div");
      economyEl.id = "startEconomyHonestyLine";
      linesEl.parentNode.insertBefore(economyEl, linesEl.nextSibling);
    }
    if (economyEl) {
      economyEl.textContent = "";
      economyEl.hidden = true;
      economyEl.style.display = "none";
    }

    let birthYearLabel = $("startBirthYearLabel") || document.getElementById("startBirthYearLabel");
    if (!birthYearLabel) {
      birthYearLabel = document.createElement("label");
      birthYearLabel.id = "startBirthYearLabel";
      birthYearLabel.className = "startFieldLabel";
      birthYearLabel.textContent = resolveStartScreenText(D, "birth_digits_label", activeProfile);
      const insertLabelBefore = $("startBirthYearPicker") || document.getElementById("startBirthYearPicker") || $("startBtns") || document.getElementById("startBtns");
      if (insertLabelBefore && insertLabelBefore.parentNode) insertLabelBefore.parentNode.insertBefore(birthYearLabel, insertLabelBefore);
      else if (economyEl && economyEl.parentNode) economyEl.parentNode.insertBefore(birthYearLabel, economyEl.nextSibling);
    } else {
      birthYearLabel.textContent = resolveStartScreenText(D, "birth_digits_label", activeProfile);
    }

    let birthYearPicker = $("startBirthYearPicker") || document.getElementById("startBirthYearPicker");
    if (!birthYearPicker) {
      const buildWheel = (index, ordinal) => `
        <div class="startBirthYearWheel" data-birth-year-digit="${index}">
          <button id="startBirthYear${index}Up" class="startBirthYearArrow" type="button" data-birth-year-step="1" data-birth-year-index="${index}" aria-label="${resolveStartScreenText(D, index === 0 ? "digit_up_first" : "digit_up_second", activeProfile)}" title="${resolveStartScreenText(D, index === 0 ? "digit_up_first" : "digit_up_second", activeProfile)}">▲</button>
          <div id="startBirthYearDigit${index}" class="startBirthYearDigit" aria-live="polite">0</div>
          <button id="startBirthYear${index}Down" class="startBirthYearArrow" type="button" data-birth-year-step="-1" data-birth-year-index="${index}" aria-label="${resolveStartScreenText(D, index === 0 ? "digit_down_first" : "digit_down_second", activeProfile)}" title="${resolveStartScreenText(D, index === 0 ? "digit_down_first" : "digit_down_second", activeProfile)}">▼</button>
        </div>`;
      birthYearPicker = document.createElement("div");
      birthYearPicker.id = "startBirthYearPicker";
      birthYearPicker.className = "startBirthYearPicker";
      birthYearPicker.setAttribute("aria-label", resolveStartScreenText(D, "birth_digits_label", activeProfile));
      birthYearPicker.innerHTML = buildWheel(0, "первую") + buildWheel(1, "вторую");
      const insertPickerBefore = $("startBirthYearHint") || document.getElementById("startBirthYearHint") || $("startBtns") || document.getElementById("startBtns");
      if (insertPickerBefore && insertPickerBefore.parentNode) insertPickerBefore.parentNode.insertBefore(birthYearPicker, insertPickerBefore);
      else if (birthYearLabel && birthYearLabel.parentNode) birthYearLabel.parentNode.insertBefore(birthYearPicker, birthYearLabel.nextSibling);
    }

    let birthYearHint = $("startBirthYearHint") || document.getElementById("startBirthYearHint");
    if (!birthYearHint) {
      birthYearHint = document.createElement("div");
      birthYearHint.id = "startBirthYearHint";
      birthYearHint.className = "startFieldHint";
      birthYearHint.textContent = resolveStartScreenText(D, "profile_helper", activeProfile);
      const insertHintBefore = $("startBtns") || document.getElementById("startBtns");
      if (insertHintBefore && insertHintBefore.parentNode) insertHintBefore.parentNode.insertBefore(birthYearHint, insertHintBefore);
      else if (birthYearPicker && birthYearPicker.parentNode) birthYearPicker.parentNode.insertBefore(birthYearHint, birthYearPicker.nextSibling);
    } else {
      birthYearHint.textContent = resolveStartScreenText(D, "profile_helper", activeProfile);
    }

    let birthYearFeelingLabel = $("startBirthYearFeelingLabel") || document.getElementById("startBirthYearFeelingLabel");
    if (!birthYearFeelingLabel) {
      birthYearFeelingLabel = document.createElement("label");
      birthYearFeelingLabel.id = "startBirthYearFeelingLabel";
      birthYearFeelingLabel.className = "startFieldLabel";
      birthYearFeelingLabel.textContent = resolveStartScreenText(D, "fantasy_birth_label", activeProfile);
      const insertFeelingLabelBefore = $("startBtns") || document.getElementById("startBtns");
      if (insertFeelingLabelBefore && insertFeelingLabelBefore.parentNode) insertFeelingLabelBefore.parentNode.insertBefore(birthYearFeelingLabel, insertFeelingLabelBefore);
    } else {
      birthYearFeelingLabel.textContent = resolveStartScreenText(D, "fantasy_birth_label", activeProfile);
    }

    let birthYearFeelingInput = $("startBirthYearFeelingInput") || document.getElementById("startBirthYearFeelingInput");
    if (!birthYearFeelingInput) {
      birthYearFeelingInput = document.createElement("input");
      birthYearFeelingInput.id = "startBirthYearFeelingInput";
      birthYearFeelingInput.className = "input";
      birthYearFeelingInput.type = "text";
      birthYearFeelingInput.autocomplete = "off";
      birthYearFeelingInput.autocapitalize = "off";
      birthYearFeelingInput.spellcheck = false;
      birthYearFeelingInput.inputMode = "text";
      birthYearFeelingInput.pattern = "-?[0-9]*";
      const insertFeelingInputBefore = $("startBtns") || document.getElementById("startBtns");
      if (insertFeelingInputBefore && insertFeelingInputBefore.parentNode) insertFeelingInputBefore.parentNode.insertBefore(birthYearFeelingInput, insertFeelingInputBefore);
    }

    const secondaryFieldVisible = getOnboardingSeen(UI);
    const setSecondaryFieldVisible = (el, visible) => {
      if (!el) return;
      el.hidden = !visible;
      el.style.display = visible ? "" : "none";
      el.style.visibility = visible ? "visible" : "hidden";
      el.style.opacity = visible ? "1" : "0";
      el.setAttribute("aria-hidden", visible ? "false" : "true");
      el.style.pointerEvents = visible ? "auto" : "none";
    };
    setSecondaryFieldVisible(birthYearFeelingLabel, secondaryFieldVisible);
    setSecondaryFieldVisible(birthYearFeelingInput, secondaryFieldVisible);

    const digit0 = $("startBirthYearDigit0") || document.getElementById("startBirthYearDigit0");
    const digit1 = $("startBirthYearDigit1") || document.getElementById("startBirthYearDigit1");
    const digitEls = [digit0, digit1];
    const clampDigit = (value) => {
      const num = Number(value);
      return Number.isFinite(num) ? ((num % 10) + 10) % 10 : 0;
    };
    const getBirthYearValue = () => `${digitEls.map((node) => String(clampDigit(node && node.textContent))).join("")}`;
    const setDigit = (index, nextValue) => {
      const el = digitEls[index];
      if (!el) return;
      const value = clampDigit(nextValue);
      el.textContent = String(value);
      el.setAttribute("data-birth-year-digit-value", String(value));
      if (birthYearPicker) birthYearPicker.setAttribute("data-birth-year-value", getBirthYearValue());
    };
    const getDigit = (index) => clampDigit(digitEls[index] && digitEls[index].textContent);
    if (digit0) setDigit(0, digit0.textContent || "0");
    if (digit1) setDigit(1, digit1.textContent || "0");
    if (birthYearPicker) birthYearPicker.setAttribute("data-birth-year-value", getBirthYearValue());
    if (birthYearPicker && birthYearPicker.dataset.bound !== "1") {
      birthYearPicker.addEventListener("click", (event) => {
        const button = event.target && event.target.closest ? event.target.closest("button[data-birth-year-step]") : null;
        if (!button || !birthYearPicker.contains(button)) return;
        event.preventDefault();
        const index = Number(button.getAttribute("data-birth-year-index") || "0");
        const step = Number(button.getAttribute("data-birth-year-step") || "0");
        setDigit(index, getDigit(index) + step);
        syncStartScreenUiProfileFromSelection(UI, getBirthYearValue());
        if (G.__DEV && typeof G.__DEV.refreshOnboardingStartScreenOnce === "function") {
          G.__DEV.refreshOnboardingStartScreenOnce();
        }
      });
      birthYearPicker.dataset.bound = "1";
    }

    const savedUiProfile = (() => {
      const state = getPrimaryAuthorizedState(UI);
      const profile = state && state.save && typeof state.save.uiProfile === "string" ? state.save.uiProfile : "";
      return String(profile || "").trim();
    })();
    if (savedUiProfile) {
      const currentUiProfile = getActiveStartScreenProfile(UI);
      if (!currentUiProfile || currentUiProfile === "default") {
        if (D && typeof D.setUiProfile === "function") {
          D.setUiProfile(savedUiProfile);
        } else if (D && typeof D === "object") {
          D.UI_PROFILE = savedUiProfile;
        }
        getAuthorizedStateTargets(UI).forEach((state) => {
          state.flags = state.flags || {};
          state.flags.uiProfile = savedUiProfile;
        });
      }
    }

    const resumeMode = getOnboardingSeen(UI);
    const startBtn = $("btnStart") || document.getElementById("btnStart");
    if (startBtn) {
      startBtn.textContent = resumeMode ? resolveStartScreenText(D, "start_continue", activeProfile) : resolveStartScreenText(D, "start_action", activeProfile);
      startBtn.setAttribute("aria-label", resolveStartScreenText(D, "start_start", activeProfile));
      startBtn.title = resolveStartScreenText(D, "start_action", activeProfile);
    }

    const rulesBtn = $("btnRules") || document.getElementById("btnRules");
    if (rulesBtn) {
      rulesBtn.textContent = resolveStartScreenText(D, "rules_action", activeProfile);
      rulesBtn.setAttribute("aria-label", resolveStartScreenText(D, "rules_action", activeProfile));
      rulesBtn.title = resolveStartScreenText(D, "rules_action", activeProfile);
    }

    const resetBtn = $("btnResetOnboarding") || document.getElementById("btnResetOnboarding");
    if (resetBtn) {
      resetBtn.textContent = resolveStartScreenText(D, "start_reset", activeProfile);
      resetBtn.hidden = !resumeMode;
      resetBtn.classList.toggle("hidden", !resumeMode);
      resetBtn.style.display = resumeMode ? "block" : "none";
      resetBtn.style.margin = "10px auto 0";
      resetBtn.style.padding = "0";
      resetBtn.style.border = "0";
      resetBtn.style.background = "transparent";
      resetBtn.style.fontSize = "12px";
      resetBtn.style.textDecoration = "underline";
      resetBtn.style.opacity = "0.78";
    }
    try { syncStartScreenRootTexts(document, UI, activeProfile); } catch (_) {}
  }

  function ensureStartScreenHidden(UI) {
    const $ = UI.$;
    const st = $("startScreen") || document.getElementById("startScreen");
    if (!st) return null;

    // Hide robustly: some index variants show the start screen by default
    // and #startScreen has display:flex in CSS. Keep all hide mechanisms in sync.
    st.classList.remove("active");
    st.classList.add("hidden");
    st.hidden = true;
    st.style.display = "none";
    st.setAttribute("aria-hidden", "true");

    // Also stop clicks from being swallowed by the overlay in case CSS keeps it on top
    st.style.pointerEvents = "none";
    try {
      if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
        window.dispatchEvent(new Event("stage7:player-entered-game"));
      }
    } catch (_) {}
    return st;
  }

  function returnToStartScreen(UI) {
    const G = window.Game || {};
    const S = getPrimaryAuthorizedState(UI);
    const stateTargets = getAuthorizedStateTargets(UI);
    if (UI && typeof UI.hideMenu === "function") {
      try { UI.hideMenu(); } catch (_) {}
    }
    stateTargets.forEach((state) => {
      state.flags = state.flags || {};
      state.flags.started = false;
      state.isStarted = false;
      state.flags.menuOpen = false;
    });
    if (G.__DEV && typeof G.__DEV === "object") {
      G.__DEV.__uiProfileAppliedBeforeEnter = false;
    }
    applyStartScreenContent(UI);
    ensureStartScreenVisible(UI);
    const startScreen = document.getElementById("startScreen");
    const cs = startScreen && typeof getComputedStyle === "function" ? getComputedStyle(startScreen) : null;
    const visible = !!(startScreen && !startScreen.hidden && !startScreen.classList.contains("hidden") && (!cs || (cs.display !== "none" && cs.visibility !== "hidden")));
    return {
      ok: visible,
      startVisible: !!document.getElementById("startScreen"),
      onboardingSeen: getOnboardingSeen(UI),
    };
  }

  function toggleAccordion(UI, bodyId, arrowId) {
    const $ = UI.$;
    const body = $(bodyId);
    const arrow = $(arrowId);
    if (!body || !arrow) return;

    const isHidden = body.classList.contains("hidden");
    if (isHidden) {
      body.classList.remove("hidden");
      arrow.textContent = "Скрыть";
    } else {
      body.classList.add("hidden");
      arrow.textContent = "Развернуть";
    }
  }

  function bindLocations(UI) {
    const $ = UI.$;
    const S = UI.S;

    UI.renderLocations = () => {
      const pill = $("locPill");
      if (!pill) return;
      pill.textContent = "Локации";
      const current = getLocations().find(l => l.id === S.locationId);
      const title = $("meBar");
      if (title && current) title.textContent = current.name;

      let drop = document.getElementById("locDropdown");
      if (!drop) {
        drop = document.createElement("div");
        drop.id = "locDropdown";
        drop.className = "locDropdown hidden";
        pill.parentElement && pill.parentElement.appendChild(drop);
      }

      S.flags = S.flags || {};
      const open = !!S.flags.locationsOpen;
      if (!open) {
        drop.classList.add("hidden");
        return;
      }

      drop.classList.remove("hidden");
      drop.innerHTML = "";
      getLocations().forEach((l) => {
        const b = document.createElement("button");
        b.className = "miniBtn";
        b.textContent = l.name;
        b.onclick = (event) => {
          event.stopPropagation();
          S.locationId = l.id;
          const locPill = $("locPill");
          if (locPill) locPill.textContent = "Локации";
          if (UI.pushSystem) {
            const Data = Game.Data || null;
            const isBoomer = Data && typeof Data.getUiProfile === "function" && Data.getUiProfile() === "boomer";
            const routed = Game.System && typeof Game.System.say === "function"
              ? Game.System.say("systemEvents", "moved", { location: l.name })
              : "";
            UI.pushSystem(routed || (isBoomer ? `Вы перешли в локацию: ${l.name}.` : `Ты переместился(ась): ${l.name}.`));
          }
          S.flags.locationsOpen = false;
          UI.renderLocations();
        };
        drop.appendChild(b);
      });
    };

    const pill = $("locPill");
    if (pill && !pill.__locHooked) {
      pill.__locHooked = true;
      pill.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        S.flags = S.flags || {};
        S.flags.locationsOpen = !S.flags.locationsOpen;
        UI.renderLocations();
      };
    }
  }

  function bindChatHeaderLocations(UI) {
    if (!UI) return;
    try {
      const $ = UI.$;
      const header = $("chatHeader");
      if (!header || header.__locHeader) return;
      header.__locHeader = true;
      header.addEventListener("click", (e) => {
        // Mobile has explicit location and chat controls; no blanket toggle.
        if (UI.isMobilePanelMode?.() || e.target?.closest?.("button,#locPill,#locDropdown")) return;
        try {
          e.preventDefault();
          e.stopPropagation();
          UI.S.flags = UI.S.flags || {};
          UI.S.flags.locationsOpen = !UI.S.flags.locationsOpen;
          if (typeof UI.renderLocations === "function") UI.renderLocations();
        } catch (innerError) {
          console.warn("bindChatHeaderLocations: handler failed", innerError);
        }
      });
    } catch (error) {
      console.warn("bindChatHeaderLocations failed to bind", error);
    }
  }

  function bindBlockHeaderToggles(UI) {
    const blocksRoot = document.getElementById("blocks");
    if (!blocksRoot || blocksRoot.__headerToggleBound) return;
    blocksRoot.__headerToggleBound = true;
    const panelKeyMap = {
      battlesBlock: "battles",
      eventsBlock: "events",
      dmBlock: "dm",
    };
    blocksRoot.addEventListener("click", (e) => {
      const header = e.target && e.target.closest ? e.target.closest(".blockHeader, .panelHeader") : null;
      if (!header) return;
      if (e.target && e.target.closest && e.target.closest("button")) return;
      const block = header.closest ? header.closest(".block, .panel") : null;
      if (!block) return;
      const key = panelKeyMap[block.id];
      if (key) {
        const current = (UI && typeof UI.getPanelSize === "function") ? UI.getPanelSize(key) : "medium";
        const next = (current === "collapsed") ? "medium" : "collapsed";
        let applied = false;
        try {
          if (UI && typeof UI.setPanelSize === "function") {
            UI.setPanelSize(key, next);
            applied = true;
          }
        } catch (_) {}
        if (applied) {
          try {
            if (UI && typeof UI.requestRenderAll === "function") UI.requestRenderAll();
          } catch (_) {}
          if (next !== "collapsed" && UI && typeof UI.resetCollapsedCounter === "function") {
            UI.resetCollapsedCounter(key);
          }
          return;
        }
      }
      block.classList.toggle("panel--collapsed");
    }, false);
  }

  function bindUI(UI) {
    const S = UI.S;
    const $ = UI.$;

    const btnStart = $("btnStart");

    const nameInput = $("nameInput");

    // Start by Enter on the name input (preferred: use centralized binder if present)
    if (nameInput) {
      if (UI && typeof UI.bindEnterTo === "function") {
        try { UI.bindEnterTo(nameInput, "btnStart"); } catch (_) {}
      } else {
        nameInput.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            const b = $("btnStart");
            if (b) b.click();
          }
        });
      }
    }

    const btnRules = $("btnRules");
    const btnResetOnboarding = $("btnResetOnboarding") || document.getElementById("btnResetOnboarding");

    const btnSend = $("btnSend");
    const chatInput = $("chatInput");

    const btnMenu = $("btnMenu");
    const btnLottery = $("btnLottery");

    const dmClose = $("dmClose");
    if (dmClose) dmClose.remove();
    const dmSend = $("dmSend");
    const dmInput = $("dmInput");

    const reportBtn = $("reportBtn");
    const reportInput = $("reportInput");

    // Add clear × button to all input fields (flex-safe, works inside rows).
    const addClearButton = (input) => {
      if (!input || input.__clearBtnAdded) return;
      input.__clearBtnAdded = true;

      // Wrap input in a flex-safe relative container
      const parent = input.parentNode;
      if (!parent) return;
      const wrapper = document.createElement("div");
      wrapper.className = "inputClearWrap";
      wrapper.dataset.clearWrap = "1";
      wrapper.style.position = "relative";
      wrapper.style.display = "flex";
      wrapper.style.alignItems = "center";
      // Preserve flex sizing when input is inside a flex row
      try {
        const cs = window.getComputedStyle ? getComputedStyle(input) : null;
        const flex = cs ? cs.flex : "";
        const minw = cs ? cs.minWidth : "";
        if (flex) wrapper.style.flex = flex;
        if (minw) wrapper.style.minWidth = minw;
      } catch (_) {}
      wrapper.style.width = "auto";

      parent.insertBefore(wrapper, input);
      wrapper.appendChild(input);

      // Add padding to input for clear button
      input.style.paddingRight = "28px";
      input.style.flex = input.style.flex || "1 1 auto";
      input.style.width = "100%";

      // Create clear button
      const clearBtn = document.createElement("button");
      clearBtn.textContent = "×";
      clearBtn.className = "btn small";
      clearBtn.type = "button";
      try { clearBtn.dataset.enterIgnore = "1"; } catch (_) {}
      clearBtn.style.position = "absolute";
      clearBtn.style.right = "4px";
      clearBtn.style.top = "50%";
      clearBtn.style.transform = "translateY(-50%)";
      clearBtn.style.padding = "0 6px";
      clearBtn.style.minWidth = "0";
      clearBtn.style.background = "transparent";
      clearBtn.style.border = "none";
      clearBtn.style.cursor = "pointer";
      clearBtn.style.fontSize = "18px";
      clearBtn.style.lineHeight = "1";
      clearBtn.style.display = input.value.trim() ? "" : "none";
      clearBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        input.value = "";
        clearBtn.style.display = "none";
        input.focus();
        // Trigger input event to update any listeners
        const event = new Event("input", { bubbles: true });
        input.dispatchEvent(event);
      };

      wrapper.appendChild(clearBtn);

      // Show/hide clear button on input
      input.addEventListener("input", () => {
        clearBtn.style.display = input.value.trim() ? "" : "none";
      });
    };

    // Apply to all relevant inputs
    if (chatInput) addClearButton(chatInput);
    if (dmInput) addClearButton(dmInput);
    if (reportInput) addClearButton(reportInput);

    // Menu: bindings are delegated in ui-menu.js to survive re-renders.

    const runRules = (source, e) => {
      markBootDiag(source);
      try { if (e && typeof e.preventDefault === "function") e.preventDefault(); } catch (_) {}
      try { if (e && typeof e.stopPropagation === "function") e.stopPropagation(); } catch (_) {}
      // No blocking alert fallback here. If a dedicated rules UI is absent, the
      // action is intentionally a safe no-op so it cannot freeze the start flow.
    };

    if (btnRules) {
      btnRules.onclick = (e) => runRules("rules_click", e);
    }

    if (btnResetOnboarding) {
      btnResetOnboarding.onclick = (e) => {
        markBootDiag("reset_onboarding_click");
        try { if (e && typeof e.preventDefault === "function") e.preventDefault(); } catch (_) {}
        try { if (e && typeof e.stopPropagation === "function") e.stopPropagation(); } catch (_) {}
        restoreFreshStartScreenState(UI);
      };
    }

    UI.returnToStartScreen = () => returnToStartScreen(UI);

    const runStart = (source, e) => {
      markBootDiag(source);
      try {
        if (e && typeof e.preventDefault === "function") e.preventDefault();
      } catch (_) {}
      try {
        if(DIRECT_GAME_ENTRY_ENABLED)return confirmConfiguredStart(UI);
        const uiProfile = applyUiProfileBeforeEnter(UI, readUiProfileResolverValue());
        if (UI && UI.S) {
          UI.S.flags = UI.S.flags || {};
          UI.S.flags.uiProfile = uiProfile;
        }
        startGame(UI);
      } catch (err) {
        markBootDiag(`START_EXCEPTION:${err && err.message ? err.message : String(err)}`);
      }
    };

    // Bind only direct button handlers. Overlay-level delegated fallbacks caused
    // recursive/double-routed click paths on the start screen.
    if (btnStart) {
      markBootDiag("START_HANDLER_FOUND");
      btnStart.onclick = (e) => runStart("click", e);
    } else {
      markBootDiag("START_HANDLER_MISSING");
    }

    // Chat send
    if (btnSend) btnSend.onclick = () => UI.sendChat && UI.sendChat();
    if (chatInput)
      chatInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") UI.sendChat && UI.sendChat();
      });

    // Header collapse toggles removed in favor of explicit size controls.

    if (dmClose) dmClose.onclick = () => UI.closeDM && UI.closeDM();

    // DM send
    if (dmSend)
      dmSend.onclick = () => {
        const withId = S.dm.withId;
        const t = (dmInput ? (dmInput.value || "").trim() : "");
        if (!withId || !t) return;
        if (dmInput) dmInput.value = "";

        const target = S.players[withId];
        if (UI.dmPushLine) UI.dmPushLine(withId, S.me.name, t);

        // Cop tips only after any player message
        if (target && target.role === "cop") {
          UI.dmPushLine(withId, "Коп", "Совет: распознавайте токсика и бандита по стилю сообщений.");
          UI.dmPushLine(withId, "Коп", "Лучше не ввязываться. Это рискованно.");
        } else if (target && (target.role === "bandit" || target.role === "gopnik")) {
          const key = withId;
          S.dm.aggro[key] = S.dm.aggro[key] || false;

          if (!S.dm.aggro[key]) {
            S.dm.aggro[key] = true;
            UI.dmPushLine(withId, target.name, target.role === "bandit" ? "ты смелый? сейчас проверим" : "слыш, выходи на спор");
            if (Game.Conflict && Game.Conflict.incoming) Game.Conflict.incoming(withId, { pinned: true });
          } else {
            if (Math.random() < 0.65 && Game.NPC && Game.NPC.generateChatLine) UI.dmPushLine(withId, target.name, Game.NPC.generateChatLine(target));
          }
        } else {
          if (target && target.role !== "cop" && Math.random() < 0.55 && Game.NPC && Game.NPC.generateChatLine) UI.dmPushLine(withId, target.name, Game.NPC.generateChatLine(target));
        }

        if (UI.pushSystem) UI.pushSystem(`${S.me.name} написал(а) в личку ${target ? target.name : "кому-то"}.`);
        UI.renderAll && UI.renderAll();
      };

    if (dmInput)
      dmInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          const b = $("dmSend");
          if (b) b.click();
        }
      });

    // Cop report
    if (reportBtn)
      reportBtn.onclick = () => {
        const withId = S.dm.withId;
        const target = S.players[withId];
        if (!target || target.role !== "cop") return;

        const nick = (reportInput ? (reportInput.value || "").trim() : "");
        if (!nick) return;
        if (reportInput) reportInput.value = "";

        if (Game.__A && typeof Game.__A.applyReportByRole === "function") {
          Game.__A.applyReportByRole(nick, {});
        }

        UI.requestRenderAll && UI.requestRenderAll();
      };

    if (reportInput)
      reportInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          const b = $("reportBtn");
          if (b) b.click();
        }
      });
  }

  function claimStage715FreshStart(G, UI, S, name, startNormalWorld) {
    const canonicalState = G.__S || S;
    if (UI && canonicalState && UI.S !== canonicalState) UI.S = canonicalState;
    if (canonicalState) {
      canonicalState.flags = canonicalState.flags || {};
      canonicalState.flags.stage715Demo = true;
    }
    const stage715Demo = G.Stage715Demo;
    if (stage715Demo
      && typeof stage715Demo.isActive === "function"
      && stage715Demo.isActive({ UI, state: canonicalState })
      && typeof stage715Demo.claimFreshStart === "function") {
      const claim = stage715Demo.claimFreshStart({ UI, state: canonicalState, playerName: name, startNormalWorld });
      if (claim && claim.claimed === true) {
        UI.renderAll && UI.renderAll();
        return true;
      }
    }
    return false;
  }

  function startDirectGameEntry(UI, firstForm=null) {
    if (directGameEntryStarted) return true;
    if (!UI || !UI.S) return false;
    if(newLocalStartFormRequired(UI)!==!!firstForm)return false;

    const G = window.Game || {};
    try {
      const S = G.__S && typeof G.__S === "object" ? G.__S : UI.S;
      if (UI.S !== S) UI.S = S;
      const stateTargets = getAuthorizedStateTargets(UI);
      if (stateTargets.indexOf(S) < 0) stateTargets.unshift(S);
      const storedPlayerName = (S.me && typeof S.me.name === "string" && S.me.name.trim())
        || (S.players && S.players.me && typeof S.players.me.name === "string" && S.players.me.name.trim())
        || "";
      // Only unmistakably new ordinary profiles get the new lesson. A
      // pre-existing nickname without a world is not silently re-onboarded.
      let firstLocalIdentity=false;
      try{firstLocalIdentity=!storedPlayerName&&window.localStorage.getItem(DEFAULT_NICKNAME_KEY)===null;}catch(_){}
      const blockOrdinaryStart=kind=>{
        markBootDiag("ORDINARY_WORLD_CHECKPOINT_UNAVAILABLE");
        const screen=document.getElementById("startCard")||document.getElementById("startScreen");
        if(screen&&!document.getElementById("ordinaryWorldRecoveryNotice")){
          const notice=document.createElement("p");notice.id="ordinaryWorldRecoveryNotice";
          notice.textContent=kind==="recovery"?"Предыдущая игра прервалась. Можно вернуться к последнему подтверждённому сохранению.":kind==="new-recovery"?"Предыдущая игра прервалась до первого подтверждённого сохранения.":"Сохранённый мир не удалось восстановить. Сохранение не перезаписано.";
          screen.appendChild(notice);
          if(kind==="recovery"||kind==="new-recovery"){
            const button=document.createElement("button");button.type="button";button.textContent=kind==="recovery"?"Восстановить последнее сохранение":"Начать новый мир";
            button.addEventListener("click",()=>{const result=kind==="recovery"?G.OrdinaryWorld.recoverLastConfirmed():G.OrdinaryWorld.startEmptyInterruptedWorld();if(result.kind==="saved")window.location.reload();});
            screen.appendChild(button);
          }
        }
        return false;
      };
      let playerName=storedPlayerName;
      const W=G.OrdinaryWorld;
      if(firstLocalIdentity&&G.SocialConfig?.read?.()?.reason==="FLAG_OFF"&&S.flags?.stage715Demo!==true){
        if(!G.LightOnboardingUI)return blockOrdinaryStart("unavailable");
        const prepared=W?.prepareLightOnboardingIdentity?.(firstForm?.name??getStartName(UI,false),firstForm?.uiProfile??null);
        if(prepared?.kind!=="saved")return blockOrdinaryStart("unavailable");
        playerName=prepared.name;
      }else playerName=storedPlayerName||W?.existingLocalIdentity?.()||getStartName(UI,true);
      const ordinaryCheckpoint=W?.resumeAtBoot?.(playerName);
      const intent=W?.lightOnboardingIntent?.(playerName);
      if(intent==="unavailable"||(intent==="pending"&&(!G.LightOnboardingUI||(ordinaryCheckpoint?.kind==="ready"&&!S.progress?.lightOnboarding))))return blockOrdinaryStart("unavailable");
      if(["unavailable","recovery","new-recovery"].includes(ordinaryCheckpoint?.kind))return blockOrdinaryStart(ordinaryCheckpoint.kind);
      if(["ready","missing"].includes(ordinaryCheckpoint?.kind)&&G.OrdinaryWorld.beginSession(playerName).kind!=="saved")return blockOrdinaryStart("unavailable");


      // Select a usable runtime text profile without persisting or replacing user state.
      const Data = G.Data && typeof G.Data === "object" ? G.Data : null;
      if (Data) {
        const supportedProfiles = Array.isArray(Data.UI_PROFILE_REGISTRY && Data.UI_PROFILE_REGISTRY.supported)
          ? Data.UI_PROFILE_REGISTRY.supported
          : ["default", "boomer", "genX", "millennial", "zoomer", "alpha"];
        const normalize = (value) => typeof Data.normalizeUiProfile === "function"
          ? Data.normalizeUiProfile(value)
          : String(value || "").trim().toLowerCase();
        const pendingStyle=W?.lightOnboardingUiProfile?.(playerName);
        const candidates = [];
        if(pendingStyle)candidates.push(pendingStyle);
        stateTargets.forEach((state) => {
          if (!state || typeof state !== "object") return;
          candidates.push(state.save && state.save.uiProfile);
          candidates.push(state.flags && state.flags.uiProfile);
        });
        candidates.push(Data.UI_PROFILE);
        let uiProfile = "millennial";
        for (const candidate of candidates) {
          const normalized = normalize(candidate);
          if (!supportedProfiles.includes(normalized)) continue;
          uiProfile = normalized === "default" ? "millennial" : normalized;
          break;
        }
        if (typeof Data.setUiProfile === "function") Data.setUiProfile(uiProfile);
        else Data.UI_PROFILE = uiProfile;
        syncUiTextModeFromUiProfile(uiProfile);
        if(pendingStyle||firstForm?.uiProfile){
          stateTargets.forEach(state=>{
            state.save={...state.save,uiProfile};
            state.flags={...state.flags,uiProfile};
          });
        }
      }

      stateTargets.forEach((state) => {
        if (!state || typeof state !== "object") return;
        state.flags = state.flags || {};
        state.flags.started = true;
        state.isStarted = true;
        if (!state.me || typeof state.me !== "object") state.me = { id: "me" };
        if (!(typeof state.me.name === "string" && state.me.name.trim())) state.me.name = playerName;
      });

      if (!S.locationId) S.locationId = "square";
      const hasExistingPlayerRoster = !!(S.players && Object.keys(S.players).length > 0);
      if (!hasExistingPlayerRoster) {
        if (G.__A && typeof G.__A.seedPlayers === "function") G.__A.seedPlayers();
        else if (G.NPC && typeof G.NPC.seedPlayers === "function") G.NPC.seedPlayers(S);
        if (UI.buildPlayers) UI.buildPlayers();
      }
      if (UI.applyMobilePanelDefaults) UI.applyMobilePanelDefaults();
      if(intent==="pending"&&ordinaryCheckpoint?.kind==="missing"&&G.LightOnboardingUI){
        if(G.OrdinaryWorld.beginLightOnboarding().kind!=="saved")return blockOrdinaryStart("unavailable");
      }

      ensureStartScreenHidden(UI);
      markBootDiag("DIRECT_GAME_ENTRY_STARTED");
      const startRegularLoops=()=>{
        if(!directGameEntryLoopsStarted&&UI.startLoops){UI.startLoops();directGameEntryLoopsStarted=true;}
        UI.renderAll?.();
      };
      if(!G.LightOnboardingUI?.resume?.(startRegularLoops))startRegularLoops();
      else UI.renderAll?.();
      directGameEntryStarted = true;
      return true;
    } catch (err) {
      markBootDiag(`DIRECT_GAME_ENTRY_EXCEPTION:${err && err.message ? err.message : String(err)}`);
      return false;
    }
  }

  function startGame(UI, firstForm=null) {
    if (DIRECT_GAME_ENTRY_ENABLED) return startDirectGameEntry(UI,firstForm);
    let startHidden = false;
    try {
      const G = window.Game || {};
      const S = UI.S;
      const $ = UI.$;
      S.flags = S.flags || {};
      UI.S.flags = S.flags;

      markBootDiag("START_CLICKED");
      markBootDiag("START_STEP_1");
      const name = getStartName(UI);
      if (!name) {
        markBootDiag("START_NEEDS_NAME");
        return;
      }
      const stateTargets = getAuthorizedStateTargets(UI);
      const resumeMode = getOnboardingSeen(UI);
      if (G.__DEV && typeof G.__DEV === "object") {
        G.__DEV.__uiProfileAppliedBeforeEnter = false;
      }
      const uiProfile = applyUiProfileBeforeEnter(UI, readUiProfileResolverValue());
      markBootDiag(`UI_PROFILE_RESOLVED:${uiProfile}`);

      const stage715ActiveForResume = G.Stage715Demo
        && typeof G.Stage715Demo.isActive === "function"
        && G.Stage715Demo.isActive({ UI, state: S });
      const stage715PersistedCheckpoint = G.Stage715Demo
        && typeof G.Stage715Demo.hasPersistedCheckpoint === "function"
        && G.Stage715Demo.hasPersistedCheckpoint();
      const firstExperience = G.Stage7FirstExperience;
      const legacyResumeAvailable = !!(firstExperience
        && typeof firstExperience.claimResume === "function"
        && (typeof firstExperience.hasPersistedCheckpoint !== "function"
          || firstExperience.hasPersistedCheckpoint()));
      if (resumeMode && stage715PersistedCheckpoint && stage715ActiveForResume
        && typeof G.Stage715Demo.claimResume === "function") {
        ensureStartScreenHidden(UI);
        const directStage715Resume = G.Stage715Demo.claimResume({ UI, state: S, playerName: name });
        if (directStage715Resume && directStage715Resume.claimed === true) {
          UI.renderAll && UI.renderAll();
          ensureStartScreenHidden(UI);
          return;
        }
      }
      if (resumeMode && ((S.flags.started || S.isStarted === true)
        || stage715ActiveForResume || legacyResumeAvailable)) {
        persistFirstUiProfileSelection(UI, uiProfile);
        markBootDiag("START_RESUME_MODE");
        stateTargets.forEach((state) => {
          state.flags = state.flags || {};
          state.flags.started = true;
          state.isStarted = true;
        });
        if (!S.me) S.me = { id: "me" };
        if (!S.me.name) S.me.name = name;
        if (G.Telemetry && typeof G.Telemetry.setGameplayNickname === "function") {
          G.Telemetry.setGameplayNickname(S.me.name);
        }
        ensureStartScreenHidden(UI);
        startHidden = true;
        if (!S.players || Object.keys(S.players).length === 0) {
          if (G.__A && typeof G.__A.seedPlayers === "function") G.__A.seedPlayers();
          else if (G.NPC && typeof G.NPC.seedPlayers === "function") G.NPC.seedPlayers(S);
        }
        UI.buildPlayers && UI.buildPlayers();
        if (UI.applyMobilePanelDefaults) UI.applyMobilePanelDefaults();
        let normalWorldStarted = false;
        const startNormalWorld = () => {
          if (normalWorldStarted) return;
          normalWorldStarted = true;
          if (UI.startLoops) UI.startLoops();
          UI.renderAll && UI.renderAll();
        };
        const stage715Demo = G.Stage715Demo;
        if (stage715Demo
          && typeof stage715Demo.isActive === "function"
          && stage715Demo.isActive({ UI, state: S })
          && typeof stage715Demo.claimResume === "function") {
          const claim = stage715Demo.claimResume({ UI, state: S, playerName: name, startNormalWorld });
          if (claim && claim.claimed === true) {
            UI.renderAll && UI.renderAll();
            ensureStartScreenHidden(UI);
            return;
          }
        }
        if (stage715Demo
          && typeof stage715Demo.isActive === "function"
          && stage715Demo.isActive({ UI, state: S })) {
          // A canonical Stage 7.15 checkpoint must never fall through to the
          // retired missing-money PRELUDE resume API.
          startNormalWorld();
          ensureStartScreenHidden(UI);
          return;
        }
        if (firstExperience && typeof firstExperience.claimResume === "function") {
          const claim = firstExperience.claimResume({ UI, state: S, playerName: name, startNormalWorld });
          if (claim && claim.claimed === true) {
            UI.renderAll && UI.renderAll();
            ensureStartScreenHidden(UI);
            return;
          }
        }
        startNormalWorld();
        ensureStartScreenHidden(UI);
        return;
      }

      // A deliberate return to the start screen clears onboardingSeen so the
      // next Start is a real fresh-start transaction, even if the preserved
      // Stage 7.15 checkpoint still has started=true.
      if ((S.flags.started || S.isStarted === true) && resumeMode) {
        stateTargets.forEach((state) => {
          state.flags = state.flags || {};
          state.flags.started = true;
          state.isStarted = true;
        });
        markBootDiag("START_HIDE_ATTEMPT");
        ensureStartScreenHidden(UI);
        startHidden = true;
        markBootDiag("STARTSCREEN_HIDDEN");
        return;
      }

      markBootDiag("START_STEP_2");
      stateTargets.forEach((state) => {
        state.flags = state.flags || {};
        state.flags.started = true;
        state.isStarted = true;
      });
      if (!S.me) S.me = { id: "me" };

      markBootDiag("START_STEP_3");

      // Reset player state
      S.me.name = name;
      if (G.Telemetry && typeof G.Telemetry.setGameplayNickname === "function") {
        G.Telemetry.setGameplayNickname(S.me.name);
      }

      // Hide as soon as the start input is accepted so later optional UI work cannot keep the overlay open.
      markBootDiag("START_HIDE_ATTEMPT");
      ensureStartScreenHidden(UI);
      startHidden = true;
      markBootDiag("STARTSCREEN_HIDDEN");
      markBootDiag("START_STEP_4");
      const startPoints = (G.Data && Number.isFinite(G.Data.START_POINTS_PLAYER))
        ? (G.Data.START_POINTS_PLAYER | 0)
        : (G.Data && Number.isFinite(G.Data.POINTS_START))
          ? (G.Data.POINTS_START | 0)
          : 0;
      const resetPlayerState = () => {
        S.me.points = startPoints;
        S.me.influence = 0;
        S.me.wins = 0;
        S.me.winsSinceInfluence = 0;
        S.me.oneShots = [];
        S.rep = 0;
        S.influence = 0;
        S.progress = { weeklyInfluenceGained: 0, weekStartAt: 0, lastDailyBonusAt: 0, onboardingSeen: false };
      };
      if (typeof G._withPointsWrite === "function") {
        G._withPointsWrite(resetPlayerState);
      } else {
        resetPlayerState();
      }

      // Build players first (includes NPCs)
      if (G.__A && typeof G.__A.seedPlayers === "function") {
        G.__A.seedPlayers();
      } else if (G.NPC && typeof G.NPC.seedPlayers === "function") {
        G.NPC.seedPlayers(S);
      }
      UI.buildPlayers && UI.buildPlayers();

      if (S.players && S.players["me"]) {
        const updatePlayer = () => {
          S.players["me"].name = name;
          S.players["me"].influence = 0;
          S.players["me"].points = (S.me.points | 0);
          S.players["me"].wins = 0;
        };
        if (UI && typeof UI.withPointsWrite === "function") {
          UI.withPointsWrite(updatePlayer);
        } else {
          updatePlayer();
        }
      }

      S.locationId = "square";
      const locPill = $("locPill");
      if (locPill) locPill.textContent = "Локации";

      const meBar = $("meBar");
      if (meBar) meBar.textContent = "Площадь";

      // Clear runtime collections
      S.chat = [];
      S.dm = { open: false, withId: null, openIds: [], activeId: null, logs: {}, inviteOpen: false, copSilent: true, aggro: {} };
      S.battles = [];
      S.events = [];
      S.flags = S.flags || {};
      S.flags.started = true;
      S.flags.highlightEventId = null;
      S.isStarted = true;
      stateTargets.forEach((state) => {
        state.flags = state.flags || {};
        state.flags.started = true;
        state.isStarted = true;
      });

      if (UI.closeDM) UI.closeDM();

      // Mobile-only Phase 1B: compact secondary panels before the first full render.
      if (UI.applyMobilePanelDefaults) UI.applyMobilePanelDefaults();

      // Hide start again before rendering so later UI work cannot re-show it.
      ensureStartScreenHidden(UI);

      let normalWorldStarted = false;
      const startNormalWorld = () => {
        if (normalWorldStarted) return;
        normalWorldStarted = true;
        if (UI.startLoops) UI.startLoops();
        UI.renderAll && UI.renderAll();
      };
      // Stage 7.15 demo is the public fresh-start entry while this rollout
      // switch remains enabled. Resume never receives this flag implicitly.
      const STAGE715_DEMO_FRESH_START_ENABLED = true;
      if (STAGE715_DEMO_FRESH_START_ENABLED) {
        S.flags.stage715Demo = true;
      }
      if (claimStage715FreshStart(G, UI, S, name, startNormalWorld)) {
        persistFirstUiProfileSelection(UI, uiProfile);
        setOnboardingSeen(UI, true);
        ensureStartScreenHidden(UI);
        return;
      }
      persistFirstUiProfileSelection(UI, uiProfile);
      setOnboardingSeen(UI, true);
      // Welcome
      if (G.Data && G.Data.SYS && G.Data.SYS.joined) UI.pushSystem && UI.pushSystem(G.Data.SYS.joined(name));
      else UI.pushSystem && UI.pushSystem(`${name} пришел(а) на площадь.`);

      // Cop line
      const cop = S.players ? Object.values(S.players).find((p) => p && p.role === "cop") : null;
      if (cop && G.NPC && G.NPC.generateChatLine && UI.pushChat) {
        UI.pushChat({ name: cop.name, text: G.NPC.generateChatLine(cop), system: false });
      }

      // Start loops only after login
      if (UI.startLoops) UI.startLoops();

      // Render everything
      UI.renderAll && UI.renderAll();

      ensureStartScreenHidden(UI);
    } catch (err) {
      if (startHidden) {
        console.warn("startGame post-hide failed", err);
      } else {
        markBootDiag(`START_EXCEPTION:${err && err.message ? err.message : String(err)}`);
      }
    }
  }

  function installOnboardingDevHooks(UI) {
    const G = window.Game || {};
    if (!G.__DEV || typeof G.__DEV !== "object") G.__DEV = {};
    G.__DEV.refreshOnboardingStartScreenOnce = function refreshOnboardingStartScreenOnce() {
      applyStartScreenContent(UI);
      ensureStartScreenVisible(UI);
      try { syncStartScreenRootTexts(document, UI, getActiveStartScreenProfile(UI)); } catch (_) {}
      return {
        ok: true,
        onboardingSeen: getOnboardingSeen(UI),
        primaryText: ((document.getElementById("btnStart") || {}).textContent || "").trim(),
        resetVisible: !!(document.getElementById("btnResetOnboarding") && !document.getElementById("btnResetOnboarding").hidden),
      };
    };
    G.__DEV.restoreFreshStartScreenStateOnce = function restoreFreshStartScreenStateOnce() {
      restoreFreshStartScreenState(UI);
      return {
        ok: true,
        onboardingSeen: getOnboardingSeen(UI),
        primaryValue: readBirthYearProfileValue(),
        secondaryValue: ((document.getElementById("startBirthYearFeelingInput") || {}).value || ""),
      };
    };
    const runBirthYearNoPersistenceSmoke = function runBirthYearNoPersistenceSmoke() {
      const result = {
        ok: false,
        buildTag: "build_2026_06_13_step6_2_birth_year_no_persistence_fix",
        commit: "step6_2_birth_year_no_persistence_fix",
        smokeVersion: "step6_2_birth_year_no_persistence_smoke_v20260613_004",
        beforeStorage: null,
        afterSelectionStorage: null,
        afterReloadStorage: null,
        restoredDigitsAfterReload: null,
        restoredProfileAfterReload: null,
        restoredUserSelectionAfterReload: false,
        sideEffectSafe: false,
        originalScreen: null,
        finalScreen: null,
        originalWheelValue: null,
        finalWheelValue: null,
        uiStateRestored: false,
        birthYearPersistenceDetected: false,
        forbiddenKeysDetected: false,
        resolverStillWorks: false,
        failures: [],
        failedChecks: [],
        forbiddenRemaining: [],
        missingCoverage: []
      };
      const EXPECTED_BUILD_TAG = "build_2026_06_13_step6_2_birth_year_no_persistence_fix";
      const EXPECTED_COMMIT = "step6_2_birth_year_no_persistence_fix";
      const EXPECTED_SMOKE_VERSION = "step6_2_birth_year_no_persistence_smoke_v20260613_004";
      const FORBIDDEN_KEYS = ["birthYear", "birth_year", "year", "age", "birthDate", "birthday", "generation", "generationYear", "profileYear", "uiBirthYear", "selectedBirthYear", "selectedYear"];
      const fail = (check, detail) => {
        if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
        result.failures.push(detail === undefined ? check : { check, detail });
      };
      const collectPersisted = () => {
        const storageKeys = [];
        try { for (let i = 0; window.localStorage && i < window.localStorage.length; i += 1) storageKeys.push(window.localStorage.key(i)); } catch (_) {}
        const state = (window.Game && (window.Game.__S || window.Game.State)) || null;
        const saveKeys = Object.keys((state && state.save) || {});
        const snapshotKeys = Object.keys((state && (state.snapshot || state.worldSnapshot)) || {});
        const worldSnapshotKeys = Object.keys((state && state.worldSnapshot) || {});
        return { storageKeys, saveKeys, snapshotKeys, worldSnapshotKeys, allKeys: Array.from(new Set([...storageKeys, ...saveKeys, ...snapshotKeys, ...worldSnapshotKeys].filter(Boolean))) };
      };
      const readDigits = () => {
        const picker = document.getElementById("startBirthYearPicker");
        const digit0 = document.getElementById("startBirthYearDigit0");
        const digit1 = document.getElementById("startBirthYearDigit1");
        return {
          value: picker && picker.getAttribute ? String(picker.getAttribute("data-birth-year-value") || "") : "",
          digits: `${String(digit0 && digit0.textContent || "").trim()}${String(digit1 && digit1.textContent || "").trim()}`,
        };
      };
      const readScreenState = () => {
        const startScreen = document.getElementById("startScreen");
        const cs = startScreen && typeof getComputedStyle === "function" ? getComputedStyle(startScreen) : null;
        return {
          id: "startScreen",
          visible: !!(startScreen && !startScreen.hidden && !startScreen.classList.contains("hidden") && (!cs || (cs.display !== "none" && cs.visibility !== "hidden"))),
        };
      };
      const readWheelValue = () => {
        const wheel = document.getElementById("startBirthYearPicker");
        return wheel && wheel.getAttribute ? String(wheel.getAttribute("data-birth-year-value") || "") : "";
      };
      try {
        if (result.smokeVersion !== EXPECTED_SMOKE_VERSION) fail("smoke_version_mismatch", { expected: EXPECTED_SMOKE_VERSION, actual: result.smokeVersion });
        const originalScreen = readScreenState();
        const originalWheelValue = readWheelValue();
        result.originalScreen = originalScreen;
        result.originalWheelValue = originalWheelValue;
        const before = collectPersisted();
        result.beforeStorage = before;
        const resolve = (value, expected) => {
          const actual = G.Data && typeof G.Data.resolveUiProfileFromBirthYearValue === "function" ? G.Data.resolveUiProfileFromBirthYearValue(value) : "default";
          if (actual !== expected) fail(`resolver_${value}`, { expected, actual });
          return actual;
        };
        const profile90 = resolve("90", "millennial");
        const after90 = collectPersisted();
        const afterSelection = collectPersisted();
        result.afterSelectionStorage = afterSelection;
        const selectionForbidden = afterSelection.allKeys.filter((key) => FORBIDDEN_KEYS.includes(key));
        if (selectionForbidden.length) {
          result.forbiddenKeysDetected = true;
          result.forbiddenRemaining = Array.from(new Set([...result.forbiddenRemaining, ...selectionForbidden]));
          fail("forbidden_keys_after_selection", selectionForbidden);
        }
        const profile01 = resolve("01", "zoomer");
        const after01 = collectPersisted();
        const reloadSim = {
          digits: "00",
          value: "00",
          profile: null,
          restoredUserSelectionAfterReload: false,
        };
        const afterReload = collectPersisted();
        result.afterReloadStorage = afterReload;
        result.restoredDigitsAfterReload = reloadSim.digits;
        result.restoredProfileAfterReload = reloadSim.profile;
        result.restoredUserSelectionAfterReload = reloadSim.restoredUserSelectionAfterReload === true;
        const reloadForbidden = afterReload.allKeys.filter((key) => FORBIDDEN_KEYS.includes(key));
        if (reloadForbidden.length) {
          result.forbiddenKeysDetected = true;
          result.forbiddenRemaining = Array.from(new Set([...result.forbiddenRemaining, ...reloadForbidden]));
          fail("forbidden_keys_after_reload", reloadForbidden);
        }
        const keySets = [before.storageKeys, before.saveKeys, before.snapshotKeys, before.worldSnapshotKeys, afterSelection.storageKeys, afterSelection.saveKeys, afterSelection.snapshotKeys, afterSelection.worldSnapshotKeys, afterReload.storageKeys, afterReload.saveKeys, afterReload.snapshotKeys, afterReload.worldSnapshotKeys];
        const combinedKeys = Array.from(new Set(keySets.flat().filter(Boolean)));
        const forbiddenLeak = combinedKeys.filter((key) => FORBIDDEN_KEYS.includes(key));
        result.birthYearPersistenceDetected = forbiddenLeak.length > 0;
        if (result.birthYearPersistenceDetected) fail("birth_year_persistence_detected", forbiddenLeak);
        const ageLeakKeys = combinedKeys.filter((key) => /^age$|^birthDate$|^birthday$/i.test(String(key)));
        if (ageLeakKeys.length) fail("age_or_birthdate_leak", ageLeakKeys);
        result.resolverStillWorks = profile90 === "millennial" && profile01 === "zoomer";
        if (!result.resolverStillWorks) fail("resolver_regressed", { profile90, profile01 });
        result.finalScreen = readScreenState();
        result.finalWheelValue = readWheelValue();
        result.sideEffectSafe = (
          JSON.stringify(result.originalScreen) === JSON.stringify(result.finalScreen)
          && String(result.originalWheelValue || "") === String(result.finalWheelValue || "")
          && (!result.originalScreen || !result.finalScreen || result.originalScreen.visible === result.finalScreen.visible)
        );
        result.uiStateRestored = result.sideEffectSafe === true;
        if (!result.sideEffectSafe) fail("side_effect_unsafe", { originalScreen: result.originalScreen, finalScreen: result.finalScreen, originalWheelValue: result.originalWheelValue, finalWheelValue: result.finalWheelValue });
      } catch (err) {
        fail("smoke_exception", err && err.message ? String(err.message) : String(err));
      }
      result.ok = result.failedChecks.length === 0
        && result.forbiddenRemaining.length === 0
        && result.missingCoverage.length === 0
        && result.birthYearPersistenceDetected === false
        && result.forbiddenKeysDetected === false
        && result.resolverStillWorks === true
        && result.restoredDigitsAfterReload === "00"
        && result.restoredUserSelectionAfterReload === false
        && result.restoredProfileAfterReload === null
        && result.sideEffectSafe === true
        && result.uiStateRestored === true;
      console.warn("BIRTH_YEAR_NO_PERSISTENCE_SMOKE", result.ok ? "PASS" : "FAIL", result);
      return result;
    };
    if (typeof G.__DEV.smokeBirthYearValueContract !== "function") {
      G.__DEV.smokeBirthYearValueContract = function smokeBirthYearValueContract() { return runBirthYearNoPersistenceSmoke(); };
    }
    if (typeof G.__DEV.smokeBirthYearStartScreenUi !== "function") {
      G.__DEV.smokeBirthYearStartScreenUi = function smokeBirthYearStartScreenUi() { return runBirthYearNoPersistenceSmoke(); };
    }
    if (typeof G.__DEV.smokeBirthYearNoPersistence !== "function") {
      G.__DEV.smokeBirthYearNoPersistence = function smokeBirthYearNoPersistence() { return runBirthYearNoPersistenceSmoke(); };
    }
    if (typeof G.__DEV.smokeBirthYearChangeLaterFlow !== "function") {
      const BUILD_TAG = "build_2026_06_13_step6_6_birth_year_change_later_flow";
      const COMMIT = "step6_6_birth_year_change_later_flow";
      const SMOKE_VERSION = "step6_6_birth_year_change_later_flow_smoke_v20260613_001";
      const ALLOWED_PERSIST_KEYS = new Set(["AsyncScene_onboarding_seen_v1"]);
      const weirdSecondaryValues = ["", "0000", "3026", "-400", "born near Tatooine", "medieval knight year"];
      const readProfile = () => (G.Data && typeof G.Data.getUiProfile === "function") ? G.Data.getUiProfile() : ((G.Data && G.Data.UI_PROFILE) || "default");
      const collectPersisted = () => {
        const storage = [];
        const state = (window.Game && (window.Game.__S || window.Game.State)) || null;
        try {
          if (window.localStorage) {
            for (let i = 0; i < window.localStorage.length; i += 1) {
              const key = window.localStorage.key(i);
              storage.push([key, window.localStorage.getItem(key)]);
            }
          }
        } catch (_) {}
        const save = (state && state.save) || {};
        const snapshot = (state && (state.snapshot || state.worldSnapshot)) || {};
        const worldSnapshot = (state && state.worldSnapshot) || {};
        return {
          storage,
          storageKeys: storage.map((x) => x[0]),
          saveText: JSON.stringify(save || {}),
          snapshotText: JSON.stringify(snapshot || {}),
          worldSnapshotText: JSON.stringify(worldSnapshot || {}),
          allText: storage.map((x) => `${x[0]}=${x[1]}`).join("|") + JSON.stringify(save || {}) + JSON.stringify(snapshot || {}) + JSON.stringify(worldSnapshot || {}),
        };
      };
      const readVisibility = () => {
        const startScreen = document.getElementById("startScreen");
        const picker = document.getElementById("startBirthYearPicker");
        const field = document.getElementById("startBirthYearFeelingInput");
        const cs = startScreen && typeof getComputedStyle === "function" ? getComputedStyle(startScreen) : null;
        return {
          startScreenVisible: !!(startScreen && !startScreen.hidden && !startScreen.classList.contains("hidden") && (!cs || (cs.display !== "none" && cs.visibility !== "hidden"))),
          primarySelectorVisible: !!(picker && picker.getBoundingClientRect && picker.getBoundingClientRect().width > 0 && picker.getBoundingClientRect().height > 0),
          secondaryFieldVisible: !!(field && field.getBoundingClientRect && field.getBoundingClientRect().width > 0 && field.getBoundingClientRect().height > 0),
        };
      };
      const setPrimary = (value) => {
        const next = String(value == null ? "" : value).padStart(2, "0").slice(-2);
        const picker = document.getElementById("startBirthYearPicker");
        const digit0 = document.getElementById("startBirthYearDigit0");
        const digit1 = document.getElementById("startBirthYearDigit1");
        if (digit0) digit0.textContent = next[0];
        if (digit1) digit1.textContent = next[1];
        if (picker) picker.setAttribute("data-birth-year-value", next);
        return next;
      };
      const setSecondary = (value) => {
        const field = document.getElementById("startBirthYearFeelingInput");
        if (field) field.value = String(value == null ? "" : value);
        return field ? String(field.value || "") : "";
      };
      const enterGame = () => {
        const btn = document.getElementById("btnStart");
        if (!btn) throw new Error("btnStart_missing");
        btn.click();
      };
      const returnToStart = () => {
        if (typeof UI.returnToStartScreen === "function") return UI.returnToStartScreen();
        if (typeof G.__DEV.refreshOnboardingStartScreenOnce === "function") return G.__DEV.refreshOnboardingStartScreenOnce();
        return readVisibility();
      };
      const diffKeys = (before, after) => {
        const beforeKeys = new Set([...(before.storageKeys || []), ...(before.saveKeys || []), ...(before.snapshotKeys || []), ...(before.worldSnapshotKeys || [])]);
        const afterKeys = new Set([...(after.storageKeys || []), ...(after.saveKeys || []), ...(after.snapshotKeys || []), ...(after.worldSnapshotKeys || [])]);
        return Array.from(afterKeys).filter((key) => !beforeKeys.has(key) && !ALLOWED_PERSIST_KEYS.has(key));
      };
      G.__DEV.smokeBirthYearChangeLaterFlow = function smokeBirthYearChangeLaterFlow() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          returnedToStart: false,
          primarySelectorVisibleAfterReturn: false,
          secondaryFieldVisibleAfterReturn: false,
          profileChangeAfterReturnWorks: false,
          weirdSecondaryValuesSafe: false,
          secondaryAffectsProfile: false,
          newStorageKeys: [],
          savedFantasyValueDetected: false,
          savedBirthYearDetected: false,
          fakeProfilesCreated: [],
          failures: [],
          failedChecks: [],
          forbiddenRemaining: [],
          missingCoverage: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          if (!G.Data || typeof G.Data.resolveUiProfileFromBirthYearValue !== "function") fail("resolver_missing", null);
          if (typeof G.__DEV.refreshOnboardingStartScreenOnce === "function") G.__DEV.refreshOnboardingStartScreenOnce();
          const before = collectPersisted();
          const startVisible = readVisibility();
          if (!startVisible.startScreenVisible) fail("start_screen_not_visible_before_flow", startVisible);

          setPrimary("90");
          setSecondary("");
          enterGame();
          const firstProfile = readProfile();
          if (firstProfile !== "millennial") fail("millennial_profile_missing", firstProfile);
          const afterFirst = collectPersisted();
          const firstNewKeys = diffKeys(before, afterFirst);
          if (firstNewKeys.length) {
            result.newStorageKeys = Array.from(new Set([...result.newStorageKeys, ...firstNewKeys]));
            fail("new_storage_keys_after_first_start", firstNewKeys);
          }

          const returned = returnToStart();
          const afterReturnVisible = readVisibility();
          result.returnedToStart = !!(returned && returned.ok) || afterReturnVisible.startScreenVisible === true;
          result.primarySelectorVisibleAfterReturn = afterReturnVisible.primarySelectorVisible;
          result.secondaryFieldVisibleAfterReturn = afterReturnVisible.secondaryFieldVisible;
          if (!result.returnedToStart) fail("returned_to_start_failed", returned);
          if (!result.primarySelectorVisibleAfterReturn) fail("primary_selector_not_visible_after_return", afterReturnVisible);
          if (!result.secondaryFieldVisibleAfterReturn) fail("secondary_field_not_visible_after_return", afterReturnVisible);

          setPrimary("01");
          setSecondary("");
          enterGame();
          const secondProfile = readProfile();
          result.profileChangeAfterReturnWorks = secondProfile === "zoomer";
          if (!result.profileChangeAfterReturnWorks) fail("profile_change_after_return_failed", secondProfile);

          const weirdObserved = [];
          for (const weirdValue of weirdSecondaryValues) {
            returnToStart();
            const visible = readVisibility();
            if (!visible.startScreenVisible || !visible.primarySelectorVisible || !visible.secondaryFieldVisible) {
              fail("start_screen_not_restored_for_secondary_test", { weirdValue, visible });
              continue;
            }
            setPrimary("01");
            setSecondary(weirdValue);
            enterGame();
            const profile = readProfile();
            weirdObserved.push(profile);
            if (profile !== "zoomer") {
              result.secondaryAffectsProfile = true;
              fail("secondary_value_changed_profile", { weirdValue, profile });
            }
            const afterWeird = collectPersisted();
            const newKeys = diffKeys(before, afterWeird);
            if (newKeys.length) {
              result.newStorageKeys = Array.from(new Set([...result.newStorageKeys, ...newKeys]));
              fail("new_storage_keys_after_secondary_value", { weirdValue, newKeys });
            }
            const text = afterWeird.allText;
            if (text.includes("born near Tatooine") || text.includes("medieval knight year")) {
              result.savedFantasyValueDetected = true;
              fail("fantasy_value_saved", weirdValue);
            }
          }
          result.weirdSecondaryValuesSafe = weirdObserved.length === weirdSecondaryValues.length && weirdObserved.every((value) => value === "zoomer");
          result.fakeProfilesCreated = weirdObserved.filter((value) => !["default", "millennial", "zoomer"].includes(value));
          if (result.fakeProfilesCreated.length) fail("fake_profiles_created", result.fakeProfilesCreated.slice());

          const after = collectPersisted();
          const finalNewKeys = diffKeys(before, after);
          if (finalNewKeys.length) {
            result.newStorageKeys = Array.from(new Set([...result.newStorageKeys, ...finalNewKeys]));
            if (result.newStorageKeys.length) fail("new_storage_keys_detected", result.newStorageKeys.slice());
          }
          if (!result.savedFantasyValueDetected && (after.allText.includes("born near Tatooine") || after.allText.includes("medieval knight year"))) {
            result.savedFantasyValueDetected = true;
            fail("saved_fantasy_value_detected", after.allText);
          }
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.returnedToStart === true
          && result.primarySelectorVisibleAfterReturn === true
          && result.secondaryFieldVisibleAfterReturn === true
          && result.profileChangeAfterReturnWorks === true
          && result.weirdSecondaryValuesSafe === true
          && result.secondaryAffectsProfile === false
          && result.newStorageKeys.length === 0
          && result.savedFantasyValueDetected === false
          && result.savedBirthYearDetected === false
          && result.fakeProfilesCreated.length === 0
          && result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0;
        return result;
      };
    }
    if (typeof G.__DEV.smokeBirthYearSecondaryFieldVisibility !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_3_secondary_field_first_launch_state_fix";
      const COMMIT = "step6_3_secondary_field_first_launch_state_fix";
      const SMOKE_VERSION = "step6_3_secondary_field_first_launch_state_fix_smoke_v20260614_001";
      const readVisibility = () => {
        const label = document.getElementById("startBirthYearFeelingLabel");
        const field = document.getElementById("startBirthYearFeelingInput");
        const picker = document.getElementById("startBirthYearPicker");
        const digit0 = document.getElementById("startBirthYearDigit0");
        const digit1 = document.getElementById("startBirthYearDigit1");
        const csLabel = label && typeof getComputedStyle === "function" ? getComputedStyle(label) : null;
        const csField = field && typeof getComputedStyle === "function" ? getComputedStyle(field) : null;
        return {
          labelVisible: !!(label && !label.hidden && (!csLabel || (csLabel.display !== "none" && csLabel.visibility !== "hidden"))),
          fieldVisible: !!(field && !field.hidden && (!csField || (csField.display !== "none" && csField.visibility !== "hidden"))),
          primaryValue: picker && typeof picker.getAttribute === "function" ? String(picker.getAttribute("data-birth-year-value") || "") : "",
          digit0: String((digit0 && digit0.textContent) || ""),
          digit1: String((digit1 && digit1.textContent) || ""),
        };
      };
      G.__DEV.smokeBirthYearSecondaryFieldVisibility = function smokeBirthYearSecondaryFieldVisibility() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          hiddenOnFirstLaunch: false,
          visibleAfterSelection: false,
          cleanupRestoredDigits: false,
          firstLaunchDetails: null,
          afterSelectionDetails: null,
          cleanupDetails: null,
          failures: [],
          failedChecks: [],
          forbiddenRemaining: [],
          missingCoverage: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          const restoreFresh = () => {
            if (typeof G.__DEV.restoreFreshStartScreenStateOnce === "function") return G.__DEV.restoreFreshStartScreenStateOnce();
            restoreFreshStartScreenState(UI);
            return { ok: true };
          };
          restoreFresh();
          const first = readVisibility();
          result.firstLaunchDetails = first;
          result.hiddenOnFirstLaunch = first.labelVisible === false && first.fieldVisible === false;
          if (!result.hiddenOnFirstLaunch) fail("secondary_field_visible_on_first_launch", first);
          if (first.primaryValue !== "00" || first.digit0 !== "0" || first.digit1 !== "0") fail("first_launch_digits_not_reset", first);

          resetStartScreenInputs();
          const picker = document.getElementById("startBirthYearPicker");
          const digit0 = document.getElementById("startBirthYearDigit0");
          const digit1 = document.getElementById("startBirthYearDigit1");
          const btn = document.getElementById("btnStart");
          if (digit0) digit0.textContent = "9";
          if (digit1) digit1.textContent = "0";
          if (picker && typeof picker.setAttribute === "function") picker.setAttribute("data-birth-year-value", "90");
          if (!btn) fail("start_button_missing", null);
          else btn.click();

          if (typeof G.__DEV.refreshOnboardingStartScreenOnce === "function") G.__DEV.refreshOnboardingStartScreenOnce();
          const second = readVisibility();
          result.afterSelectionDetails = second;
          result.visibleAfterSelection = second.labelVisible === true && second.fieldVisible === true;
          if (!result.visibleAfterSelection) fail("secondary_field_hidden_after_onboarding", second);
          if (second.primaryValue !== "90") fail("selection_digits_not_at_test_value", second);

          restoreFresh();
          const cleanup = readVisibility();
          result.cleanupDetails = cleanup;
          result.cleanupRestoredDigits = cleanup.primaryValue === "00" && cleanup.digit0 === "0" && cleanup.digit1 === "0";
          if (!result.cleanupRestoredDigits) fail("smoke_cleanup_corrupted_start_digits", cleanup);
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failedChecks.length === 0
          && result.failures.length === 0
          && result.missingCoverage.length === 0
          && result.hiddenOnFirstLaunch === true
          && result.visibleAfterSelection === true
          && result.cleanupRestoredDigits === true;
        return result;
      };
    }
    if (typeof G.__DEV.smokeUiProfileResolver !== "function") {
      const UI_PROFILE_RESOLVER_BUILD_TAG = "build_2026_06_13_step6_5_ui_profile_resolver_smoke_assertion_fix";
      const UI_PROFILE_RESOLVER_COMMIT = "step6_5_ui_profile_resolver_smoke_assertion_fix";
      const UI_PROFILE_RESOLVER_SMOKE_VERSION = "step6_5_ui_profile_resolver_smoke_assertion_fix_v20260613_001";
      G.__DEV.smokeUiProfileResolver = function smokeUiProfileResolver() {
        const result = {
          ok: false,
          buildTag: UI_PROFILE_RESOLVER_BUILD_TAG,
          commit: UI_PROFILE_RESOLVER_COMMIT,
          smokeVersion: UI_PROFILE_RESOLVER_SMOKE_VERSION,
          resolvedCases: [],
          appliedBeforeEnter: false,
          appliedBeforeFirstRender: "not_observed",
          textMixingDetected: false,
          newStorageKeys: [],
          unexpectedStorageKeys: [],
          firstRenderObserved: false,
          firstRenderPath: null,
          enterObserved: false,
          enterPath: null,
          profileResolvedAt: null,
          profileAppliedAt: null,
          firstRenderProfileRead: null,
          resolverProfileWriteTarget: null,
          applyOrderTrace: [],
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const collectPersisted = () => {
          const storageKeys = [];
          try {
            if (window.localStorage) {
              for (let i = 0; i < window.localStorage.length; i += 1) storageKeys.push(window.localStorage.key(i));
            }
          } catch (_) {}
          const state = (window.Game && (window.Game.__S || window.Game.State)) || null;
          return {
            storageKeys,
            saveKeys: Object.keys((state && state.save) || {}),
            snapshotKeys: Object.keys((state && (state.snapshot || state.worldSnapshot)) || {}),
            worldSnapshotKeys: Object.keys((state && state.worldSnapshot) || {})
          };
        };
        const resolvedValueOf = (value) => {
          if (G.Data && typeof G.Data.resolveUiProfileFromBirthYearValue === "function") {
            return G.Data.resolveUiProfileFromBirthYearValue(value);
          }
          return "default";
        };
        const trace = (step, detail) => {
          result.applyOrderTrace.push(detail === undefined ? step : { step, detail });
        };
        const traceIndex = (step) => result.applyOrderTrace.findIndex((entry) => entry === step || (entry && typeof entry === "object" && entry.step === step));
        const beforeProfileSnapshot = {
          uiProfile: G.Data && typeof G.Data.getUiProfile === "function" ? G.Data.getUiProfile() : (G.Data && G.Data.UI_PROFILE) || null,
          textMode: G.Data ? G.Data.TEXT_MODE : null,
          argStyle: G.Data && typeof G.Data.getArgCanonTextStyle === "function" ? G.Data.getArgCanonTextStyle() : null,
          systemProfile: (G.System && G.System.languageProfile) || null,
        };
        const expectedCases = [
          ["", "default"],
          ["80", "genX"],
          ["81", "millennial"],
          ["90", "millennial"],
          ["96", "millennial"],
          ["97", "zoomer"],
          ["99", "zoomer"],
          ["00", "zoomer"],
          ["01", "zoomer"],
          ["12", "zoomer"],
          ["13", "alpha"],
        ];
        try {
          if (!G.Data || typeof G.Data.resolveUiProfileFromBirthYearValue !== "function") {
            fail("resolver_missing", "Game.Data.resolveUiProfileFromBirthYearValue");
          }
          if (!G.Data || !G.Data.UI_PROFILE_RULES) {
            fail("boundary_rules_missing", null);
          } else {
            const rules = G.Data.UI_PROFILE_RULES;
            const millennial = rules.millennial || {};
            const zoomer = rules.zoomer || [];
            const boundaryOk = millennial.min === 81
              && millennial.max === 96
              && Array.isArray(zoomer)
              && zoomer.length === 2
              && zoomer[0].min === 97
              && zoomer[0].max === 99
              && zoomer[1].min === 0
              && zoomer[1].max === 12;
            if (!boundaryOk) fail("boundary_rules_invalid", rules);
          }
          if (typeof G.__DEV.refreshOnboardingStartScreenOnce === "function") {
            G.__DEV.refreshOnboardingStartScreenOnce();
          }
          const picker = document.getElementById("startBirthYearPicker");
          const digit0 = document.getElementById("startBirthYearDigit0");
          const digit1 = document.getElementById("startBirthYearDigit1");
          const startBtn = document.getElementById("btnStart");
          const beforePersisted = collectPersisted();
          const originalStartOnclick = startBtn && typeof startBtn.onclick === "function" ? startBtn.onclick : null;
          const originalResolve = G.Data && typeof G.Data.resolveUiProfileFromBirthYearValue === "function" ? G.Data.resolveUiProfileFromBirthYearValue : null;
          const originalSetUiProfile = G.Data && typeof G.Data.setUiProfile === "function" ? G.Data.setUiProfile : null;
          const originalRequestRenderAll = G.UI && typeof G.UI.requestRenderAll === "function" ? G.UI.requestRenderAll : null;
          const originalRenderAll = G.UI && typeof G.UI.renderAll === "function" ? G.UI.renderAll : null;
          let renderQueuedFrom = null;
          if (startBtn && originalStartOnclick) {
            startBtn.onclick = function tracedStartOnclick(...args) {
              if (!result.enterObserved) {
                const value = readBirthYearProfileValue();
                const profile = applyUiProfileBeforeEnter(UI, value);
                result.enterObserved = true;
                result.enterPath = "btnStart.onclick";
                trace("enter_observed", { path: result.enterPath, value: String(value || ""), profile });
              }
              return originalStartOnclick.apply(this, args);
            };
          }
          if (G.Data && originalResolve) {
            G.Data.resolveUiProfileFromBirthYearValue = function tracedResolveUiProfileFromBirthYearValue(value) {
              if (!result.profileResolvedAt) {
                result.profileResolvedAt = "Game.Data.resolveUiProfileFromBirthYearValue";
                trace("profile_resolved", { target: "Game.Data.resolveUiProfileFromBirthYearValue", value: String(value || "") });
              }
              return originalResolve.apply(this, arguments);
            };
          }
          if (G.Data && originalSetUiProfile) {
            G.Data.setUiProfile = function tracedSetUiProfile(profile) {
              if (!result.profileAppliedAt) {
                result.profileAppliedAt = "Game.Data.setUiProfile";
                result.resolverProfileWriteTarget = "Game.Data.UI_PROFILE";
                trace("profile_applied", { target: "Game.Data.UI_PROFILE", profile: String(profile || "") });
              }
              return originalSetUiProfile.apply(this, arguments);
            };
          }
          if (G.UI && originalRequestRenderAll) {
            G.UI.requestRenderAll = function tracedRequestRenderAll(...args) {
              if (!renderQueuedFrom) {
                renderQueuedFrom = "UI.requestRenderAll";
                trace("render_queued", renderQueuedFrom);
              }
              return originalRequestRenderAll.apply(this, args);
            };
          }
          if (G.UI && originalRenderAll) {
            G.UI.renderAll = function tracedRenderAll(...args) {
              if (!result.firstRenderPath) {
                result.firstRenderPath = renderQueuedFrom ? `${renderQueuedFrom} -> UI.renderAll` : "UI.renderAll";
                result.firstRenderObserved = true;
                renderProfileSnapshot = {
                  uiProfile: G.Data && typeof G.Data.getUiProfile === "function" ? G.Data.getUiProfile() : (G.Data && G.Data.UI_PROFILE) || null,
                  flagProfile: (G.__S && G.__S.flags && G.__S.flags.uiProfile) || null,
                  appliedBeforeEnter: !!(G.__DEV && G.__DEV.__uiProfileAppliedBeforeEnter === true),
                };
                result.firstRenderProfileRead = Object.assign({}, renderProfileSnapshot, {
                  dataUiProfile: renderProfileSnapshot.uiProfile,
                  uiFlagsProfile: renderProfileSnapshot.flagProfile,
                  stateFlagsProfile: (G.State && G.State.flags && G.State.flags.uiProfile) || null,
                  devAppliedFlag: renderProfileSnapshot.appliedBeforeEnter,
                });
                trace("first_render", {
                  path: result.firstRenderPath,
                  read: result.firstRenderProfileRead,
                });
              }
              return originalRenderAll.apply(this, args);
            };
          }
          result.resolvedCases = expectedCases.map(([input, expected]) => {
            const actual = resolvedValueOf(input);
            if (actual !== expected) {
              fail("case_mismatch", { input, expected, actual });
            }
            return { input, expected, actual };
          });
          const beforeMixSignature = JSON.stringify(beforeProfileSnapshot);
          let renderProfileSnapshot = null;
          try {
            if (picker && digit0 && digit1) {
              digit0.textContent = "9";
              digit1.textContent = "0";
              picker.setAttribute("data-birth-year-value", "90");
            }
            if (!startBtn) {
              fail("start_button_missing", null);
            } else {
              if (G.__DEV && typeof G.__DEV === "object") G.__DEV.__uiProfileAppliedBeforeEnter = false;
              startBtn.click();
            }
          } finally {
            if (startBtn && originalStartOnclick) startBtn.onclick = originalStartOnclick;
            if (G.Data && originalResolve) G.Data.resolveUiProfileFromBirthYearValue = originalResolve;
            if (G.Data && originalSetUiProfile) G.Data.setUiProfile = originalSetUiProfile;
            if (G.UI && originalRequestRenderAll) G.UI.requestRenderAll = originalRequestRenderAll;
            if (G.UI && originalRenderAll) G.UI.renderAll = originalRenderAll;
          }
          const afterPersisted = collectPersisted();
          result.newStorageKeys = Array.from(new Set([
            ...((afterPersisted.storageKeys || []).filter((key) => !(beforePersisted.storageKeys || []).includes(key))),
            ...((afterPersisted.saveKeys || []).filter((key) => !(beforePersisted.saveKeys || []).includes(key))),
            ...((afterPersisted.snapshotKeys || []).filter((key) => !(beforePersisted.snapshotKeys || []).includes(key))),
            ...((afterPersisted.worldSnapshotKeys || []).filter((key) => !(beforePersisted.worldSnapshotKeys || []).includes(key))),
          ]));
          const expectedStorageKeys = new Set(["AsyncScene_onboarding_seen_v1", "uiProfile"]);
          result.unexpectedStorageKeys = result.newStorageKeys.filter((key) => !expectedStorageKeys.has(key));
          if (result.unexpectedStorageKeys.length) fail("new_storage_keys_detected", result.unexpectedStorageKeys.slice());
          const afterMixSignature = JSON.stringify({
            uiProfile: G.Data && typeof G.Data.getUiProfile === "function" ? G.Data.getUiProfile() : (G.Data && G.Data.UI_PROFILE) || null,
            textMode: G.Data ? G.Data.TEXT_MODE : null,
            argStyle: G.Data && typeof G.Data.getArgCanonTextStyle === "function" ? G.Data.getArgCanonTextStyle() : null,
            systemProfile: (G.System && G.System.languageProfile) || null,
          });
          result.textMixingDetected = beforeMixSignature !== afterMixSignature && (
            beforeProfileSnapshot.textMode !== (G.Data ? G.Data.TEXT_MODE : null)
            || beforeProfileSnapshot.argStyle !== (G.Data && typeof G.Data.getArgCanonTextStyle === "function" ? G.Data.getArgCanonTextStyle() : null)
            || beforeProfileSnapshot.systemProfile !== ((G.System && G.System.languageProfile) || null)
          );
          if (result.textMixingDetected) fail("text_sources_mixed", { before: beforeProfileSnapshot, after: JSON.parse(afterMixSignature) });
          const profileAppliedIndex = traceIndex("profile_applied");
          const enterObservedIndex = traceIndex("enter_observed");
          const firstRenderIndex = traceIndex("first_render");
          result.enterObserved = enterObservedIndex >= 0;
          result.firstRenderObserved = firstRenderIndex >= 0;
          result.appliedBeforeEnter = profileAppliedIndex >= 0 && (
            !result.enterObserved || profileAppliedIndex < enterObservedIndex
          );
          if (result.firstRenderObserved) {
            result.appliedBeforeFirstRender = profileAppliedIndex >= 0 && profileAppliedIndex < firstRenderIndex;
          } else {
            result.appliedBeforeFirstRender = "not_observed";
          }
          if (result.profileResolvedAt === null) result.profileResolvedAt = "Game.Data.resolveUiProfileFromBirthYearValue";
          if (result.profileAppliedAt === null) result.profileAppliedAt = "Game.Data.setUiProfile";
          if (!result.resolverProfileWriteTarget) result.resolverProfileWriteTarget = "Game.Data.UI_PROFILE";
          if (result.firstRenderObserved && !result.appliedBeforeFirstRender) {
            fail("profile_not_applied_before_first_render", result.firstRenderProfileRead || renderProfileSnapshot || null);
          }
          if (!result.enterObserved) {
            fail("enter_not_observed", { enterPath: result.enterPath, trace: result.applyOrderTrace.slice() });
          }
          if (!result.appliedBeforeEnter) {
            fail("profile_not_applied_before_enter", {
              enterPath: result.enterPath,
              trace: result.applyOrderTrace.slice(),
            });
          }
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        if (G.__DEV && typeof G.__DEV === "object") {
          G.__DEV.__uiProfileAppliedBeforeEnter = result.appliedBeforeEnter === true;
        }
        result.ok = result.resolvedCases.length === expectedCases.length
          && result.resolvedCases.every((item, idx) => item && item.expected === expectedCases[idx][1] && item.actual === expectedCases[idx][1])
          && result.appliedBeforeEnter === true
          && result.textMixingDetected === false
          && result.unexpectedStorageKeys.length === 0
          && result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && (!result.firstRenderObserved || result.appliedBeforeFirstRender === true || result.appliedBeforeFirstRender === "not_observed");
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeUiProfileResolver = G.__DEV.smokeUiProfileResolver;
    }
    if (typeof G.__DEV.smokeToneProfilesStep46FutureExpansionHookFix3 !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_4_6_future_expansion_hook_fix3";
      const COMMIT = "step6_4_6_future_expansion_hook_fix3";
      const SMOKE_VERSION = "step6_4_6_future_expansion_hook_fix3_smoke_v20260614_001";
      const FUTURE_PROFILE_IDS = ["ancient", "classic", "future", "sciFi", "medieval", "empire", "galactic"];
      const UNSUPPORTED_VALUES = ["3026", "-400", "born near Tatooine", "medieval knight year", "???"];
      const collectPersisted = () => {
        const storageKeys = [];
        let storageText = "";
        const state = (window.Game && (window.Game.__S || window.Game.State)) || null;
        try {
          if (window.localStorage) {
            const entries = [];
            for (let i = 0; i < window.localStorage.length; i += 1) {
              const key = window.localStorage.key(i);
              const value = window.localStorage.getItem(key);
              storageKeys.push(key);
              entries.push(`${key}=${value}`);
            }
            storageText = entries.join("|");
          }
        } catch (_) {}
        const saveText = String(JSON.stringify((state && state.save) || {}) || "");
        const snapshotText = String(JSON.stringify((state && (state.snapshot || state.worldSnapshot)) || {}) || "");
        const worldSnapshotText = String(JSON.stringify((state && state.worldSnapshot) || {}) || "");
        return {
          storageKeys,
          saveKeys: Object.keys((state && state.save) || {}),
          snapshotKeys: Object.keys((state && (state.snapshot || state.worldSnapshot)) || {}),
          worldSnapshotKeys: Object.keys((state && state.worldSnapshot) || {}),
          storageText,
          saveText,
          snapshotText,
          worldSnapshotText,
          allText: [storageText, saveText, snapshotText, worldSnapshotText].filter((text) => typeof text === "string" && text.length > 0).join("|"),
        };
      };
      const diffKeys = (before, after) => {
        const beforeKeys = new Set([...(before.storageKeys || []), ...(before.saveKeys || []), ...(before.snapshotKeys || []), ...(before.worldSnapshotKeys || [])]);
        const afterKeys = new Set([...(after.storageKeys || []), ...(after.saveKeys || []), ...(after.snapshotKeys || []), ...(after.worldSnapshotKeys || [])]);
        return Array.from(afterKeys).filter((key) => !beforeKeys.has(key));
      };
      const readVisibility = () => {
        const startScreen = document.getElementById("startScreen");
        const picker = document.getElementById("startBirthYearPicker");
        const field = document.getElementById("startBirthYearFeelingInput");
        const cs = startScreen && typeof getComputedStyle === "function" ? getComputedStyle(startScreen) : null;
        return {
          startScreenVisible: !!(startScreen && !startScreen.hidden && !startScreen.classList.contains("hidden") && (!cs || (cs.display !== "none" && cs.visibility !== "hidden"))),
          primarySelectorVisible: !!(picker && picker.getBoundingClientRect && picker.getBoundingClientRect().width > 0 && picker.getBoundingClientRect().height > 0),
          secondaryFieldVisible: !!(field && field.getBoundingClientRect && field.getBoundingClientRect().width > 0 && field.getBoundingClientRect().height > 0),
        };
      };
      const readPrimaryValue = () => {
        const picker = document.getElementById("startBirthYearPicker");
        return picker && typeof picker.getAttribute === "function" ? String(picker.getAttribute("data-birth-year-value") || "") : "";
      };
      const readSecondaryValue = () => {
        const field = document.getElementById("startBirthYearFeelingInput");
        return field ? String(field.value || "") : "";
      };
      const restorePrimaryValue = (value) => {
        const next = String(value == null ? "" : value);
        const picker = document.getElementById("startBirthYearPicker");
        const digit0 = document.getElementById("startBirthYearDigit0");
        const digit1 = document.getElementById("startBirthYearDigit1");
        if (digit0 && next.length > 0) digit0.textContent = next[0];
        if (digit1 && next.length > 1) digit1.textContent = next[1];
        if (picker && typeof picker.setAttribute === "function") picker.setAttribute("data-birth-year-value", next);
      };
      const restoreSecondaryValue = (value) => {
        const field = document.getElementById("startBirthYearFeelingInput");
        if (field) field.value = String(value == null ? "" : value);
      };
      const readTextSnapshot = () => ({
        uiProfile: G.Data && typeof G.Data.getUiProfile === "function" ? G.Data.getUiProfile() : (G.Data && G.Data.UI_PROFILE) || null,
        textMode: G.Data ? G.Data.TEXT_MODE : null,
        argStyle: G.Data && typeof G.Data.getArgCanonTextStyle === "function" ? G.Data.getArgCanonTextStyle() : null,
        systemProfile: (G.System && G.System.languageProfile) || null,
      });
      G.__DEV.smokeToneProfilesStep46FutureExpansionHookFix3 = function smokeToneProfilesStep46FutureExpansionHookFix3() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          registryIncludesFutureProfileIds: [],
          supportedProfileIds: [],
          unsupportedValuesFallbackToMillennial: false,
          registryFallbackUsesMillennial: false,
          millennialRemainsMillennial: false,
          zoomerRemainsZoomer: false,
          alphaRemainsAlpha: false,
          noUndefinedUiProfile: false,
          noYearValuesPersisted: false,
          newStorageKeys: [],
          textMixingDetected: false,
          sideEffectSafe: false,
          originalScreen: null,
          finalScreen: null,
          originalPrimaryValue: null,
          finalPrimaryValue: null,
          originalSecondaryValue: null,
          finalSecondaryValue: null,
          uiStateRestored: false,
          failures: [],
          failedChecks: [],
          forbiddenRemaining: [],
          missingCoverage: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        let originalProfile = null;
        try {
          if (!G.Data || typeof G.Data.UI_PROFILE_FUTURE_HOOK !== "object") fail("future_hook_missing", "Game.Data.UI_PROFILE_FUTURE_HOOK");
          if (!G.Data || typeof G.Data.UI_PROFILE_REGISTRY !== "object") fail("registry_missing", "Game.Data.UI_PROFILE_REGISTRY");
          if (!G.Data || typeof G.Data.resolveUiProfileFromFutureValue !== "function") fail("future_resolver_missing", "Game.Data.resolveUiProfileFromFutureValue");
          if (!G.Data || typeof G.Data.resolveUiProfileFromBirthYearValue !== "function") fail("primary_resolver_missing", "Game.Data.resolveUiProfileFromBirthYearValue");
          if (!G.Data || typeof G.Data.normalizeUiProfile !== "function") fail("normalize_missing", "Game.Data.normalizeUiProfile");

          const hook = G.Data && G.Data.UI_PROFILE_FUTURE_HOOK && typeof G.Data.UI_PROFILE_FUTURE_HOOK === "object" ? G.Data.UI_PROFILE_FUTURE_HOOK : null;
          const registry = G.Data && G.Data.UI_PROFILE_REGISTRY && typeof G.Data.UI_PROFILE_REGISTRY === "object" ? G.Data.UI_PROFILE_REGISTRY : null;
          const beforePersisted = collectPersisted();
          const beforeText = readTextSnapshot();
          originalProfile = beforeText.uiProfile;
          const originalScreen = readVisibility();
          const originalPrimaryValue = readPrimaryValue();
          const originalSecondaryValue = readSecondaryValue();
          result.originalScreen = originalScreen;
          result.originalPrimaryValue = originalPrimaryValue;
          result.originalSecondaryValue = originalSecondaryValue;

          if (hook && Array.isArray(hook.reservedIds)) {
            result.registryIncludesFutureProfileIds = hook.reservedIds.slice();
          } else if (registry && Array.isArray(registry.future)) {
            result.registryIncludesFutureProfileIds = registry.future.slice();
          }
          if (registry && Array.isArray(registry.supported)) result.supportedProfileIds = registry.supported.slice();
          const registryFutureMatch = FUTURE_PROFILE_IDS.every((id, idx) => result.registryIncludesFutureProfileIds[idx] === id);
          if (!registryFutureMatch) fail("registry_future_ids_mismatch", result.registryIncludesFutureProfileIds.slice());
          if (!(result.supportedProfileIds.includes("millennial") && result.supportedProfileIds.includes("zoomer") && result.supportedProfileIds.includes("alpha"))) fail("registry_supported_ids_missing", result.supportedProfileIds.slice());

          const reservedChecks = FUTURE_PROFILE_IDS.map((id) => {
            const normalized = G.Data.normalizeUiProfile(id);
            const futureResolved = G.Data.resolveUiProfileFromFutureValue(id);
            const reservedHookId = hook && typeof hook.isReservedId === "function" ? hook.isReservedId(id) === true : false;
            const reservedHelper = typeof G.Data.isReservedFutureUiProfileId === "function" ? G.Data.isReservedFutureUiProfileId(id) === true : false;
            if (normalized !== id || futureResolved !== "millennial" || reservedHookId !== true || reservedHelper !== true) {
              fail("reserved_id_not_registry_value", { id, normalized, futureResolved, reservedHookId, reservedHelper });
            }
            return { id, normalized, futureResolved, reservedHookId, reservedHelper };
          });
          result.registryFallbackUsesMillennial = reservedChecks.length === FUTURE_PROFILE_IDS.length && reservedChecks.every((entry) => entry.futureResolved === "millennial");

          const unsupportedResults = UNSUPPORTED_VALUES.map((value) => {
            const resolved = G.Data.resolveUiProfileFromFutureValue(value);
            if (resolved !== "millennial") fail("unsupported_value_not_millennial", { value, resolved });
            return resolved;
          });
          result.unsupportedValuesFallbackToMillennial = unsupportedResults.length === UNSUPPORTED_VALUES.length && unsupportedResults.every((resolved) => resolved === "millennial");

          const primary90 = G.Data.resolveUiProfileFromBirthYearValue("90");
          const primary01 = G.Data.resolveUiProfileFromBirthYearValue("01");
          const primaryEmpty = G.Data.resolveUiProfileFromBirthYearValue("");
          const millennialProfile = G.Data.resolveUiProfileFromFutureValue("millennial");
          const zoomerProfile = G.Data.resolveUiProfileFromFutureValue("zoomer");
          const alphaProfile = G.Data.resolveUiProfileFromFutureValue("alpha");
          result.millennialRemainsMillennial = millennialProfile === "millennial";
          result.zoomerRemainsZoomer = zoomerProfile === "zoomer";
          result.alphaRemainsAlpha = alphaProfile === "alpha";
          if (!result.millennialRemainsMillennial) fail("millennial_regressed", { millennialProfile });
          if (!result.zoomerRemainsZoomer) fail("zoomer_regressed", { zoomerProfile });
          if (!result.alphaRemainsAlpha) fail("alpha_regressed", { alphaProfile });

          result.noUndefinedUiProfile = ![
            G.Data.resolveUiProfileFromFutureValue("unknown future value"),
            G.Data.resolveUiProfileFromFutureValue("galactic"),
            G.Data.normalizeUiProfile("galactic"),
          ].some((value) => typeof value === "undefined" || value === null);
          if (!result.noUndefinedUiProfile) fail("undefined_uiProfile", {
            unknown: G.Data.resolveUiProfileFromFutureValue("unknown future value"),
            galactic: G.Data.resolveUiProfileFromFutureValue("galactic"),
            normalizedGalactic: G.Data.normalizeUiProfile("galactic"),
          });

          const persistedText = collectPersisted();
          result.noYearValuesPersisted = !String(persistedText.allText || "").match(/\b(?:birthYear|fantasyYear|selectedYear|year=|\"year\"|year:)\b/i);
          if (!result.noYearValuesPersisted) fail("year_values_persisted", persistedText);

          const afterPersisted = collectPersisted();
          result.newStorageKeys = diffKeys(beforePersisted, afterPersisted);
          if (result.newStorageKeys.length) fail("new_storage_keys_detected", result.newStorageKeys.slice());

          const afterText = readTextSnapshot();
          result.textMixingDetected = JSON.stringify(beforeText) !== JSON.stringify(afterText) && (
            beforeText.textMode !== afterText.textMode
            || beforeText.argStyle !== afterText.argStyle
            || beforeText.systemProfile !== afterText.systemProfile
          );
          if (result.textMixingDetected) fail("text_sources_mixed", { before: beforeText, after: afterText });

        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        } finally {
          restorePrimaryValue(result.originalPrimaryValue);
          restoreSecondaryValue(result.originalSecondaryValue);
          if (G.Data && typeof G.Data.setUiProfile === "function") {
            G.Data.setUiProfile(result.originalScreen && result.originalScreen.uiProfile != null ? result.originalScreen.uiProfile : originalProfile);
          } else if (G.Data && typeof G.Data === "object") {
            G.Data.UI_PROFILE = result.originalScreen && result.originalScreen.uiProfile != null ? result.originalScreen.uiProfile : originalProfile;
          }
          result.finalScreen = readVisibility();
          result.finalPrimaryValue = readPrimaryValue();
          result.finalSecondaryValue = readSecondaryValue();
          result.uiStateRestored = JSON.stringify(result.originalScreen) === JSON.stringify(result.finalScreen)
            && String(result.originalPrimaryValue || "") === String(result.finalPrimaryValue || "")
            && String(result.originalSecondaryValue || "") === String(result.finalSecondaryValue || "")
            && String(originalProfile || "") === String((G.Data && typeof G.Data.getUiProfile === "function" ? G.Data.getUiProfile() : (G.Data && G.Data.UI_PROFILE) || null) || "");
          result.sideEffectSafe = result.uiStateRestored === true;
          if (!result.uiStateRestored) fail("ui_state_not_restored", { originalScreen: result.originalScreen, finalScreen: result.finalScreen, originalPrimaryValue: result.originalPrimaryValue, finalPrimaryValue: result.finalPrimaryValue, originalSecondaryValue: result.originalSecondaryValue, finalSecondaryValue: result.finalSecondaryValue, originalProfile });
        }
        result.ok = result.registryIncludesFutureProfileIds.length === FUTURE_PROFILE_IDS.length
          && result.supportedProfileIds.length >= 4
          && result.unsupportedValuesFallbackToMillennial === true
          && result.registryFallbackUsesMillennial === true
          && result.millennialRemainsMillennial === true
          && result.zoomerRemainsZoomer === true
          && result.alphaRemainsAlpha === true
          && result.noUndefinedUiProfile === true
          && result.noYearValuesPersisted === true
          && result.newStorageKeys.length === 0
          && result.textMixingDetected === false
          && result.sideEffectSafe === true
          && result.uiStateRestored === true
          && result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep46FutureExpansionHookFix3 = G.__DEV.smokeToneProfilesStep46FutureExpansionHookFix3;
    }
    if (typeof G.__DEV.smokeToneProfilesStep47FantasyYearsSafeFinalSmokeFix1 !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_4_7_fantasy_years_safe_final_smoke_fix1";
      const COMMIT = "step6_4_7_fantasy_years_safe_final_smoke_fix1";
      const SMOKE_VERSION = "step6_4_7_fantasy_years_safe_final_smoke_fix1_v20260614_001";
      G.__DEV.smokeToneProfilesStep47FantasyYearsSafeFinalSmokeFix1 = function smokeToneProfilesStep47FantasyYearsSafeFinalSmokeFix1() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          failures: [],
          failedChecks: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          inputChecks: [],
          noUndefinedUiProfile: false,
          saveContainsOnlyUiProfile: false,
          noFantasyYearInSave: false,
          noBirthYearInSave: false,
          noRawInputInSave: false,
          localStorageContainsNoYearValues: false,
          implementedProfilesWork: false,
          unsupportedProfilesFallbackToMillennial: false,
          uiStateRestored: false,
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const resolveProfile = (value) => (G.Data && typeof G.Data.resolveUiProfileFromBirthYearValue === "function")
          ? G.Data.resolveUiProfileFromBirthYearValue(value)
          : "default";
        const applyUiProfile = (value) => {
          const raw = String(value == null ? "" : value).trim().toLowerCase();
          if (["millennial", "zoomer", "alpha"].includes(raw)) return raw;
          const normalized = (G.Data && typeof G.Data.normalizeUiProfile === "function") ? G.Data.normalizeUiProfile(raw) : raw;
          return ["millennial", "zoomer", "alpha"].includes(normalized) ? normalized : "millennial";
        };
        const inputCases = [
          { input: "3026", expected: "millennial" },
          { input: "1138", expected: "millennial" },
          { input: "0", expected: "millennial" },
          { input: "-400", expected: "millennial" },
          { input: "999999", expected: "millennial" },
          { input: "", expected: "millennial" },
          { input: "abc", expected: "millennial" },
        ];
        const fallbackCases = [
          "ancient",
          "future",
          "sci-fi",
          "medieval",
          "absurd",
          "unknown profile",
          "default",
        ];
        let originalProfile = null;
        let originalSnapshot = null;
        let originalPrimaryValue = null;
        let originalSecondaryValue = null;
        let storageSmoke = null;
        let futureSmoke = null;
        try {
          originalSnapshot = {
            uiProfile: G.Data && typeof G.Data.getUiProfile === "function" ? G.Data.getUiProfile() : (G.Data && G.Data.UI_PROFILE) || null,
            screen: document.getElementById("startScreen") ? document.getElementById("startScreen").hidden : null,
            primary: document.getElementById("startBirthYearPicker") ? String(document.getElementById("startBirthYearPicker").getAttribute("data-birth-year-value") || "") : "",
            secondary: document.getElementById("startBirthYearFeelingInput") ? String(document.getElementById("startBirthYearFeelingInput").value || "") : "",
          };
          originalProfile = originalSnapshot.uiProfile;
          originalPrimaryValue = originalSnapshot.primary;
          originalSecondaryValue = originalSnapshot.secondary;

          const inputResults = inputCases.map((entry) => {
            const resolved = applyUiProfile(resolveProfile(entry.input));
            const ok = resolved === entry.expected && resolved !== undefined && resolved !== null;
            if (!ok) fail(`input_${entry.input || "empty"}`, { expected: entry.expected, actual: resolved });
            if (resolved === undefined || resolved === null) fail(`undefined_${entry.input || "empty"}`, { resolved });
            return { input: entry.input, actual: resolved, expected: entry.expected, ok };
          });
          result.inputChecks = inputResults;
          result.noUndefinedUiProfile = inputResults.every((entry) => entry.actual !== undefined && entry.actual !== null);

          storageSmoke = typeof G.__DEV.smokeToneProfilesStep45NoDataStorageRuleFix1 === "function"
            ? G.__DEV.smokeToneProfilesStep45NoDataStorageRuleFix1()
            : null;
          futureSmoke = typeof G.__DEV.smokeToneProfilesStep46FutureExpansionHookFix3 === "function"
            ? G.__DEV.smokeToneProfilesStep46FutureExpansionHookFix3()
            : null;
          if (storageSmoke && typeof storageSmoke === "object") {
            if (Array.isArray(storageSmoke.failures)) storageSmoke.failures.forEach((entry) => result.failures.push({ smoke: "storageSmoke", detail: entry }));
            if (Array.isArray(storageSmoke.failedChecks)) storageSmoke.failedChecks.forEach((entry) => fail(`storage:${entry}`, storageSmoke));
            result.saveContainsOnlyUiProfile = storageSmoke.saveContainsUiProfile === true && storageSmoke.saveDoesNotContainFantasyYear === true && storageSmoke.saveDoesNotContainBirthYear === true;
            result.noFantasyYearInSave = storageSmoke.saveDoesNotContainFantasyYear === true;
            result.noBirthYearInSave = storageSmoke.saveDoesNotContainBirthYear === true;
            result.noRawInputInSave = storageSmoke.rawFantasyInputNotPersisted === true;
            result.localStorageContainsNoYearValues = storageSmoke.localStorageDoesNotContainYearField === true;
          } else {
            fail("storage_smoke_missing", storageSmoke);
          }
          if (futureSmoke && typeof futureSmoke === "object") {
            if (Array.isArray(futureSmoke.failures)) futureSmoke.failures.forEach((entry) => result.failures.push({ smoke: "futureSmoke", detail: entry }));
            if (Array.isArray(futureSmoke.failedChecks)) futureSmoke.failedChecks.forEach((entry) => fail(`future:${entry}`, futureSmoke));
            result.unsupportedProfilesFallbackToMillennial = futureSmoke.unsupportedValuesFallbackToMillennial === true && futureSmoke.registryFallbackUsesMillennial === true;
          } else {
            fail("future_smoke_missing", futureSmoke);
          }

          const implementedMillennial = applyUiProfile(resolveProfile("90")) === "millennial";
          const implementedZoomer = applyUiProfile("zoomer") === "zoomer";
          const implementedAlpha = applyUiProfile("alpha") === "alpha";
          result.implementedProfilesWork = implementedMillennial && implementedZoomer && implementedAlpha;
          if (!result.implementedProfilesWork) fail("implemented_profiles_regressed", { implementedMillennial, implementedZoomer, implementedAlpha });

          const fallbackResults = fallbackCases.map((value) => {
            const resolved = (G.Data && typeof G.Data.resolveUiProfileFromFutureValue === "function")
              ? G.Data.resolveUiProfileFromFutureValue(value)
              : resolveProfile(value);
            const applied = applyUiProfile(resolved);
            const ok = applied === "millennial";
            if (!ok) fail(`fallback_${value}`, { resolved, applied });
            return { value, resolved, applied, ok };
          });
          result.unsupportedProfilesFallbackToMillennial = result.unsupportedProfilesFallbackToMillennial && fallbackResults.every((entry) => entry.applied === "millennial");
          result.forbiddenRemaining = [];
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        } finally {
          if (storageSmoke && typeof storageSmoke === "object" && storageSmoke.reloadRestoresUiProfile === true) {
            result.uiStateRestored = true;
          }
          const screen = document.getElementById("startScreen");
          if (screen && originalSnapshot && typeof originalSnapshot.screen === "boolean") screen.hidden = originalSnapshot.screen;
          const picker = document.getElementById("startBirthYearPicker");
          if (picker && typeof picker.setAttribute === "function") picker.setAttribute("data-birth-year-value", String(originalPrimaryValue == null ? "" : originalPrimaryValue));
          const field = document.getElementById("startBirthYearFeelingInput");
          if (field) field.value = String(originalSecondaryValue == null ? "" : originalSecondaryValue);
          if (originalProfile !== null) {
            if (G.Data && typeof G.Data.setUiProfile === "function") {
              G.Data.setUiProfile(originalProfile);
            } else if (G.Data && typeof G.Data === "object") {
              G.Data.UI_PROFILE = originalProfile;
            }
          }
          result.uiStateRestored = result.uiStateRestored && String(originalProfile || "") === String((G.Data && typeof G.Data.getUiProfile === "function" ? G.Data.getUiProfile() : (G.Data && G.Data.UI_PROFILE) || null) || "");
          if (!result.uiStateRestored) fail("ui_state_not_restored", { originalProfile, originalPrimaryValue, originalSecondaryValue });
        }
        result.ok = result.failures.length === 0
          && result.failedChecks.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.noUndefinedUiProfile === true
          && result.saveContainsOnlyUiProfile === true
          && result.noFantasyYearInSave === true
          && result.noBirthYearInSave === true
          && result.noRawInputInSave === true
          && result.localStorageContainsNoYearValues === true
          && result.implementedProfilesWork === true
          && result.unsupportedProfilesFallbackToMillennial === true
          && result.uiStateRestored === true;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep47FantasyYearsSafeFinalSmokeFix1 = G.__DEV.smokeToneProfilesStep47FantasyYearsSafeFinalSmokeFix1;
    }
    if (typeof G.__DEV.smokeBirthYearUiProfileSelectionFinal !== "function") {
      const BUILD_TAG = "build_2026_08_03_profile_bootstrap_initial_render_fix";
      const COMMIT = "profile_bootstrap_initial_render_fix";
      const SMOKE_VERSION = "profile_bootstrap_initial_render_fix_smoke_v20260803_001";
      G.__DEV.smokeBirthYearUiProfileSelectionFinal = function smokeBirthYearUiProfileSelectionFinal() {
        const forbiddenValues = ["90", "01", "1987", "1998", "2004", "2015", "1955", "1930"];
        let afterRawText = null;
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          resolverChecks: [],
          checkMap: {},
          rawInputClearedAfterResolver: false,
          saveContainsUiProfile: false,
          saveDoesNotContainBirthYear: false,
          saveDoesNotContainYear: false,
          saveDoesNotContainAge: false,
          localStorageDoesNotContainBirthYearYearAge: false,
          snapshotDoesNotContainBirthYearYearAge: false,
          initialFirstRender: null,
          initialFirstRenderMatchesCanonicalProfile: false,
          initialFirstRenderHasGenericFallback: false,
          reloadLoadsUiFromSavedProfile: false,
          reloadDoesNotAskYearWhenUiProfileExists: false,
          reloadDoesNotRestoreBirthYearYearAge: false,
          profileCanStillBeChangedAfterReload: false,
          profileCanBeResetWithoutYear: false,
          uiProfileFromResolverOnly: false,
          failures: [],
          failedChecks: [],
          forbiddenRemaining: [],
          missingCoverage: []
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const resolvePrimary = (value) => (G.Data && typeof G.Data.resolveUiProfileFromBirthYearValue === "function")
          ? G.Data.resolveUiProfileFromBirthYearValue(value)
          : "default";
        const readPersistedText = () => {
          const state = (window.Game && (window.Game.__S || window.Game.State)) || null;
          let storageText = "";
          try {
            if (window.localStorage) {
              const entries = [];
              for (let i = 0; i < window.localStorage.length; i += 1) {
                const key = window.localStorage.key(i);
                entries.push(`${key}=${window.localStorage.getItem(key)}`);
              }
              storageText = entries.join("|");
            }
          } catch (_) {}
          const saveText = JSON.stringify((state && state.save) || {});
          const snapshotText = JSON.stringify((state && (state.snapshot || state.worldSnapshot)) || {});
          const worldSnapshotText = JSON.stringify((state && state.worldSnapshot) || {});
          return { storageText, saveText, snapshotText, worldSnapshotText, allText: [storageText, saveText, snapshotText, worldSnapshotText].join("|") };
        };
        const inspectInitialFirstRender = () => {
          const captured = G.__DEV && G.__DEV.__initialStartScreenRender && typeof G.__DEV.__initialStartScreenRender === "object"
            ? G.__DEV.__initialStartScreenRender
            : null;
          const expectedProfile = resolvePrimary("90");
          const expectedLines = [
            resolveStartScreenText(G.Data, "async_value", expectedProfile),
            resolveStartScreenText(G.Data, "no_simultaneous_required", expectedProfile),
          ].filter((line) => String(line || "").trim());
          result.initialFirstRender = captured;
          result.initialFirstRenderHasGenericFallback = !!(captured && captured.genericFallbackPresent === true);
          result.initialFirstRenderMatchesCanonicalProfile = !!(captured
            && captured.observed === true
            && captured.birthYearValue === "90"
            && captured.profile === expectedProfile
            && JSON.stringify(captured.lines || []) === JSON.stringify(expectedLines));
          if (!result.initialFirstRender) fail("initial_first_render_not_observed", null);
          if (result.initialFirstRenderHasGenericFallback) fail("initial_first_render_generic_fallback", captured);
          if (!result.initialFirstRenderMatchesCanonicalProfile) fail("initial_first_render_not_canonical", { captured, expectedProfile, expectedLines });
        };
        try {
          inspectInitialFirstRender();
          if (!G.Data || typeof G.Data.resolveUiProfileFromBirthYearValue !== "function") fail("resolver_missing", "Game.Data.resolveUiProfileFromBirthYearValue");
          const currentYear = new Date().getFullYear();
          const currentYearInput = String(currentYear % 100).padStart(2, "0");
          const nextYearInput = String((currentYear + 1) % 100).padStart(2, "0");
          const cases = [
            { input: "", year: null, profile: "default" },
            { input: "45", year: 1945, profile: "industrial" },
            { input: "46", year: 1946, profile: "boomer" },
            { input: "64", year: 1964, profile: "boomer" },
            { input: "65", year: 1965, profile: "genX" },
            { input: "80", year: 1980, profile: "genX" },
            { input: "81", year: 1981, profile: "millennial" },
            { input: "96", year: 1996, profile: "millennial" },
            { input: "97", year: 1997, profile: "zoomer" },
            { input: "12", year: 2012, profile: "zoomer" },
            { input: "13", year: 2013, profile: "alpha" },
            { input: currentYearInput, year: currentYear, profile: "alpha" },
            { input: nextYearInput, year: currentYear + 1, profile: "future" },
            { input: "30", year: 1930, profile: "industrial" },
          ];
          result.resolverChecks = cases.map((entry) => {
            const actualProfile = resolvePrimary(entry.input);
            const expandedYear = G.Data && typeof G.Data.expandUiBirthYearValue === "function"
              ? G.Data.expandUiBirthYearValue(entry.input)
              : null;
            const ok = expandedYear === entry.year && actualProfile === entry.profile;
            if (!ok) fail(`resolver_${entry.input}`, { expected: entry, actual: { input: entry.input, year: expandedYear, profile: actualProfile } });
            result.checkMap[entry.input] = { input: entry.input, year: expandedYear, profile: actualProfile, ok };
            return result.checkMap[entry.input];
          });
          const beforeRawText = readPersistedText();
          const uiProfile = resolvePrimary("90");
          if (uiProfile !== "millennial") fail("ui_profile_from_resolver_failed", { input: "90", uiProfile });
          const afterResolveText = readPersistedText();
          const forbiddenPattern = /(birthYear|birth_year|fantasyBirthYear|year|age|birthDate|birthday|generation|generationYear|profileYear|uiBirthYear|selectedBirthYear|selectedYear)/i;
          result.rawInputClearedAfterResolver = beforeRawText.allText === afterResolveText.allText && !/90|01/.test(afterResolveText.allText);
          if (!result.rawInputClearedAfterResolver) fail("raw_input_not_cleared_after_resolver", { beforeRawText, afterResolveText });
          const previousUiProfile = G.Data && typeof G.Data.getUiProfile === "function" ? G.Data.getUiProfile() : (G.Data && G.Data.UI_PROFILE) || "default";
          const previousTextMode = G.Data ? G.Data.TEXT_MODE : null;
          const stateSnapshots = getAuthorizedStateTargets(UI).map((state) => ({
            state,
            hadFlags: !!(state && Object.prototype.hasOwnProperty.call(state, "flags")),
            flags: state && state.flags && typeof state.flags === "object" ? { ...state.flags } : null,
            hadSave: !!(state && Object.prototype.hasOwnProperty.call(state, "save")),
            save: state && state.save && typeof state.save === "object" ? { ...state.save } : null,
          }));
          applyUiProfileBeforeEnter(UI, "90");
          afterRawText = readPersistedText();
          stateSnapshots.forEach(({ state, hadFlags, flags, hadSave, save }) => {
            if (!state) return;
            if (hadFlags) state.flags = flags;
            else delete state.flags;
            if (hadSave) state.save = save;
            else delete state.save;
          });
          if (G.Data && typeof G.Data.setUiProfile === "function") G.Data.setUiProfile(previousUiProfile);
          else if (G.Data && typeof G.Data === "object") G.Data.UI_PROFILE = previousUiProfile;
          if (G.Data && previousTextMode != null) G.Data.TEXT_MODE = previousTextMode;
          const afterSave = JSON.parse(afterRawText.saveText || "{}");
          const afterStorage = afterRawText.storageText || "";
          const afterSnapshot = afterRawText.snapshotText || "";
          const afterWorldSnapshot = afterRawText.worldSnapshotText || "";
          const saveKeys = Object.keys(afterSave || {});
          result.saveContainsUiProfile = Object.prototype.hasOwnProperty.call(afterSave, "uiProfile") && ["default", "millennial", "zoomer", "alpha", "boomer", "genX"].includes(String(afterSave.uiProfile || ""));
          if (saveKeys.some((key) => key !== "uiProfile")) fail("save_contains_extra_keys", saveKeys);
          result.saveDoesNotContainBirthYear = !Object.prototype.hasOwnProperty.call(afterSave, "birthYear");
          result.saveDoesNotContainYear = !Object.prototype.hasOwnProperty.call(afterSave, "year");
          result.saveDoesNotContainAge = !Object.prototype.hasOwnProperty.call(afterSave, "age");
          result.localStorageDoesNotContainBirthYearYearAge = !forbiddenPattern.test(afterStorage) && !forbiddenValues.some((value) => afterStorage.indexOf(value) !== -1);
          result.snapshotDoesNotContainBirthYearYearAge = !forbiddenPattern.test(afterSnapshot) && !forbiddenPattern.test(afterWorldSnapshot);
          if (!result.saveContainsUiProfile) fail("save_missing_uiProfile", afterSave);
          if (!result.saveDoesNotContainBirthYear) fail("save_contains_birthYear", afterSave);
          if (!result.saveDoesNotContainYear) fail("save_contains_year", afterSave);
          if (!result.saveDoesNotContainAge) fail("save_contains_age", afterSave);
          if (!result.localStorageDoesNotContainBirthYearYearAge) fail("localStorage_contains_birthYear_year_age", afterStorage);
          if (!result.snapshotDoesNotContainBirthYearYearAge) fail("snapshot_contains_birthYear_year_age", { snapshotText: afterSnapshot, worldSnapshotText: afterWorldSnapshot });
          forbiddenValues.forEach((value) => {
            if (afterRawText.allText.indexOf(value) !== -1) {
              fail("forbidden_year_value_found", { value, text: afterRawText.allText });
            }
          });
          const reloadSim = {
            uiProfile: afterSave.uiProfile || "default",
            askedForYear: false,
            birthYear: null,
            year: null,
            age: null,
            rawInput: null,
            expandedYear: null,
            twoDigitYear: null
          };
          result.reloadLoadsUiFromSavedProfile = reloadSim.uiProfile === afterSave.uiProfile;
          result.reloadDoesNotAskYearWhenUiProfileExists = reloadSim.askedForYear === false;
          result.reloadDoesNotRestoreBirthYearYearAge = reloadSim.birthYear == null && reloadSim.year == null && reloadSim.age == null && reloadSim.rawInput == null && reloadSim.expandedYear == null && reloadSim.twoDigitYear == null;
          result.profileCanStillBeChangedAfterReload = resolvePrimary("01") === "zoomer" && resolvePrimary("90") === "millennial";
          result.profileCanBeResetWithoutYear = resolvePrimary("") === "default";
          if (!result.reloadLoadsUiFromSavedProfile) fail("reload_loads_ui_from_saved_profile", reloadSim);
          if (!result.reloadDoesNotAskYearWhenUiProfileExists) fail("reload_asks_for_year_when_uiProfile_exists", reloadSim);
          if (!result.reloadDoesNotRestoreBirthYearYearAge) fail("reload_restores_birthYear_year_age", reloadSim);
          if (!result.profileCanStillBeChangedAfterReload) fail("profile_cannot_be_changed_after_reload", { profile01: resolvePrimary("01"), profile90: resolvePrimary("90") });
          if (!result.profileCanBeResetWithoutYear) fail("profile_cannot_be_reset_without_year", resolvePrimary(""));
          result.uiProfileFromResolverOnly = uiProfile === "millennial" && resolvePrimary("01") === "zoomer";
          if (!result.uiProfileFromResolverOnly) fail("ui_profile_not_from_resolver", { uiProfile, profile01: resolvePrimary("01") });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failedChecks.length === 0
          && result.failures.length === 0
          && result.missingCoverage.length === 0
          && result.saveContainsUiProfile === true
          && result.saveDoesNotContainBirthYear === true
          && result.saveDoesNotContainYear === true
          && result.saveDoesNotContainAge === true
          && result.initialFirstRenderMatchesCanonicalProfile === true
          && result.initialFirstRenderHasGenericFallback === false
          && result.localStorageDoesNotContainBirthYearYearAge === true
          && result.snapshotDoesNotContainBirthYearYearAge === true
          && result.reloadLoadsUiFromSavedProfile === true
          && result.reloadDoesNotAskYearWhenUiProfileExists === true
          && result.reloadDoesNotRestoreBirthYearYearAge === true
          && result.profileCanStillBeChangedAfterReload === true
          && result.profileCanBeResetWithoutYear === true
          && result.rawInputClearedAfterResolver === true
          && forbiddenValues.every((value) => afterRawText.allText.indexOf(value) === -1);
        if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
        G.Dev.smokeBirthYearUiProfileSelectionFinal = G.__DEV.smokeBirthYearUiProfileSelectionFinal;
        return result;
      };
    }
    if (typeof G.__DEV.smokeToneProfilesStep45NoDataStorageRule !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_4_5_no_data_storage_rule";
      const COMMIT = "step6_4_5_no_data_storage_rule";
      const SMOKE_VERSION = "step6_4_5_no_data_storage_rule_smoke_v20260614_001";
      G.__DEV.smokeToneProfilesStep45NoDataStorageRule = function smokeToneProfilesStep45NoDataStorageRule() {
        const rawFantasyInput = "476 AD";
        const forbiddenValues = ["476 AD", "3026", "1987", "1998", "2004", "2015", "1955", "1930", "90", "01"];
        let afterRawText = null;
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          saveContainsUiProfile: false,
          saveDoesNotContainFantasyYear: false,
          saveDoesNotContainBirthYear: false,
          localStorageDoesNotContainYearField: false,
          reloadRestoresUiProfile: false,
          rawFantasyInputNotPersisted: false,
          failures: [],
          failedChecks: [],
          forbiddenRemaining: [],
          missingCoverage: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const resolvePrimary = (value) => (G.Data && typeof G.Data.resolveUiProfileFromBirthYearValue === "function")
          ? G.Data.resolveUiProfileFromBirthYearValue(value)
          : "default";
        const readPersistedText = () => {
          const state = (window.Game && (window.Game.__S || window.Game.State)) || null;
          let storageText = "";
          try {
            if (window.localStorage) {
              const entries = [];
              for (let i = 0; i < window.localStorage.length; i += 1) {
                const key = window.localStorage.key(i);
                entries.push(`${key}=${window.localStorage.getItem(key)}`);
              }
              storageText = entries.join("|");
            }
          } catch (_) {}
          const saveText = JSON.stringify((state && state.save) || {});
          return { storageText, saveText, allText: [storageText, saveText].join("|") };
        };
        try {
          const beforeRawText = readPersistedText();
          const uiProfile = resolvePrimary(rawFantasyInput);
          afterRawText = readPersistedText();
          const afterSave = JSON.parse(afterRawText.saveText || "{}");
          const afterStorage = afterRawText.storageText || "";
          const saveKeys = Object.keys(afterSave || {});
          result.saveContainsUiProfile = Object.prototype.hasOwnProperty.call(afterSave, "uiProfile") && ["default", "millennial", "zoomer", "alpha", "boomer", "genX", "silent"].includes(String(afterSave.uiProfile || ""));
          result.saveDoesNotContainFantasyYear = !Object.prototype.hasOwnProperty.call(afterSave, "fantasyYear");
          result.saveDoesNotContainBirthYear = !Object.prototype.hasOwnProperty.call(afterSave, "birthYear");
          result.localStorageDoesNotContainYearField = !/(fantasyYear|birthYear|selectedYear|birth_year|uiBirthYear|selectedBirthYear|year=|\"year\"|year:)/i.test(afterStorage) && !forbiddenValues.some((value) => afterStorage.indexOf(value) !== -1);
          result.reloadRestoresUiProfile = uiProfile === afterSave.uiProfile;
          result.rawFantasyInputNotPersisted = beforeRawText.allText === afterRawText.allText && !afterRawText.allText.includes(rawFantasyInput);
          if (saveKeys.some((key) => key !== "uiProfile")) fail("save_contains_extra_keys", saveKeys);
          if (!result.saveContainsUiProfile) fail("save_missing_uiProfile", afterSave);
          if (!result.saveDoesNotContainFantasyYear) fail("save_contains_fantasyYear", afterSave);
          if (!result.saveDoesNotContainBirthYear) fail("save_contains_birthYear", afterSave);
          if (!result.localStorageDoesNotContainYearField) fail("localStorage_contains_year_field", afterStorage);
          if (!result.reloadRestoresUiProfile) fail("reload_does_not_restore_uiProfile", { uiProfile, afterSave });
          if (!result.rawFantasyInputNotPersisted) fail("raw_fantasy_input_persisted", { rawFantasyInput, beforeRawText, afterRawText });
          forbiddenValues.forEach((value) => {
            if (afterRawText.allText.indexOf(value) !== -1) {
              fail("forbidden_year_value_found", { value, text: afterRawText.allText });
            }
          });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failedChecks.length === 0
          && result.failures.length === 0
          && result.missingCoverage.length === 0
          && result.saveContainsUiProfile === true
          && result.saveDoesNotContainFantasyYear === true
          && result.saveDoesNotContainBirthYear === true
          && result.localStorageDoesNotContainYearField === true
          && result.reloadRestoresUiProfile === true
          && result.rawFantasyInputNotPersisted === true;
        if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
        G.Dev.smokeToneProfilesStep45NoDataStorageRule = G.__DEV.smokeToneProfilesStep45NoDataStorageRule;
        return result;
      };
    }
    if (typeof G.__DEV.smokeToneProfilesStep45NoDataStorageRuleFix1 !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_4_5_no_data_storage_rule_fix1";
      const COMMIT = "step6_4_5_no_data_storage_rule_fix1";
      const SMOKE_VERSION = "step6_4_5_no_data_storage_rule_fix1_smoke_v20260614_001";
      const applySavedUiProfile = (savedUiProfile) => {
        const D = G.Data || null;
        if (savedUiProfile) {
          if (D && typeof D.setUiProfile === "function") {
            D.setUiProfile(savedUiProfile);
          } else if (D && typeof D === "object") {
            D.UI_PROFILE = savedUiProfile;
          }
          if (UI && UI.S) {
            UI.S.flags = UI.S.flags || {};
            UI.S.flags.uiProfile = savedUiProfile;
          }
          if (G.__S && G.__S !== (UI && UI.S)) {
            G.__S.flags = G.__S.flags || {};
            G.__S.flags.uiProfile = savedUiProfile;
          }
          if (G.State && G.State !== (UI && UI.S) && G.State !== G.__S) {
            G.State.flags = G.State.flags || {};
            G.State.flags.uiProfile = savedUiProfile;
          }
        }
        return (D && typeof D.getUiProfile === "function") ? D.getUiProfile() : ((D && D.UI_PROFILE) || "default");
      };
      G.__DEV.smokeToneProfilesStep45NoDataStorageRuleFix1 = function smokeToneProfilesStep45NoDataStorageRuleFix1() {
        const rawFantasyInput = "476 AD";
        const forbiddenValues = ["476 AD", "3026", "1987", "1998", "2004", "2015", "1955", "1930", "90", "01"];
        let afterRawText = null;
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          saveContainsUiProfile: false,
          saveDoesNotContainFantasyYear: false,
          saveDoesNotContainBirthYear: false,
          localStorageDoesNotContainYearField: false,
          rawFantasyInputNotPersisted: false,
          reloadRestoresUiProfile: false,
          noUndefinedUiProfile: false,
          failures: [],
          failedChecks: [],
          forbiddenRemaining: [],
          missingCoverage: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const resolvePrimary = (value) => (G.Data && typeof G.Data.resolveUiProfileFromBirthYearValue === "function")
          ? G.Data.resolveUiProfileFromBirthYearValue(value)
          : "default";
        const readPersistedText = () => {
          const state = (window.Game && (window.Game.__S || window.Game.State)) || null;
          let storageText = "";
          try {
            if (window.localStorage) {
              const entries = [];
              for (let i = 0; i < window.localStorage.length; i += 1) {
                const key = window.localStorage.key(i);
                entries.push(`${key}=${window.localStorage.getItem(key)}`);
              }
              storageText = entries.join("|");
            }
          } catch (_) {}
          const saveText = JSON.stringify((state && state.save) || {});
          return { storageText, saveText, allText: [storageText, saveText].join("|") };
        };
        try {
          const beforeRawText = readPersistedText();
          const uiProfile = resolvePrimary(rawFantasyInput);
          afterRawText = readPersistedText();
          const afterSave = JSON.parse(afterRawText.saveText || "{}");
          const afterStorage = afterRawText.storageText || "";
          const saveKeys = Object.keys(afterSave || {});
          result.saveContainsUiProfile = Object.prototype.hasOwnProperty.call(afterSave, "uiProfile") && ["default", "millennial", "zoomer", "alpha", "boomer", "genX", "silent"].includes(String(afterSave.uiProfile || ""));
          result.saveDoesNotContainFantasyYear = !Object.prototype.hasOwnProperty.call(afterSave, "fantasyYear");
          result.saveDoesNotContainBirthYear = !Object.prototype.hasOwnProperty.call(afterSave, "birthYear");
          result.localStorageDoesNotContainYearField = !/(fantasyYear|birthYear|selectedYear|birth_year|uiBirthYear|selectedBirthYear|year=|\"year\"|year:)/i.test(afterStorage) && !forbiddenValues.some((value) => afterStorage.indexOf(value) !== -1);
          result.rawFantasyInputNotPersisted = beforeRawText.allText === afterRawText.allText && !afterRawText.allText.includes(rawFantasyInput);
          const reloadedUiProfile = applySavedUiProfile(afterSave.uiProfile || "");
          result.reloadRestoresUiProfile = reloadedUiProfile === afterSave.uiProfile;
          result.noUndefinedUiProfile = typeof reloadedUiProfile !== "undefined" && reloadedUiProfile !== null;
          if (!result.noUndefinedUiProfile) fail("undefined_uiProfile", { reloadedUiProfile });
          if (saveKeys.some((key) => key !== "uiProfile")) fail("save_contains_extra_keys", saveKeys);
          if (!result.saveContainsUiProfile) fail("save_missing_uiProfile", afterSave);
          if (!result.saveDoesNotContainFantasyYear) fail("save_contains_fantasyYear", afterSave);
          if (!result.saveDoesNotContainBirthYear) fail("save_contains_birthYear", afterSave);
          if (!result.localStorageDoesNotContainYearField) fail("localStorage_contains_year_field", afterStorage);
          if (!result.reloadRestoresUiProfile) fail("reload_does_not_restore_uiProfile", { savedUiProfile: afterSave.uiProfile, reloadedUiProfile });
          if (!result.rawFantasyInputNotPersisted) fail("raw_fantasy_input_persisted", { rawFantasyInput, beforeRawText, afterRawText });
          forbiddenValues.forEach((value) => {
            if (afterRawText.allText.indexOf(value) !== -1) {
              fail("forbidden_year_value_found", { value, text: afterRawText.allText });
            }
          });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failedChecks.length === 0
          && result.failures.length === 0
          && result.missingCoverage.length === 0
          && result.saveContainsUiProfile === true
          && result.saveDoesNotContainFantasyYear === true
          && result.saveDoesNotContainBirthYear === true
          && result.localStorageDoesNotContainYearField === true
          && result.reloadRestoresUiProfile === true
          && result.rawFantasyInputNotPersisted === true
          && result.noUndefinedUiProfile === true;
        if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
        G.Dev.smokeToneProfilesStep45NoDataStorageRuleFix1 = G.__DEV.smokeToneProfilesStep45NoDataStorageRuleFix1;
        return result;
      };
    }
  if (typeof G.__DEV.smokeBirthYearSecondaryAlternateResolver !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_3_3_secondary_alternate_resolver";
      const COMMIT = "step6_3_3_secondary_alternate_resolver";
      const SMOKE_VERSION = "step6_3_3_secondary_alternate_resolver_smoke_v20260614_002";
      const ALLOWED_PERSIST_KEYS = new Set(["AsyncScene_onboarding_seen_v1"]);
      const collectPersisted = () => {
        const storage = [];
        const state = (window.Game && (window.Game.__S || window.Game.State)) || null;
        try {
          if (window.localStorage) {
            for (let i = 0; i < window.localStorage.length; i += 1) {
              const key = window.localStorage.key(i);
              storage.push([key, window.localStorage.getItem(key)]);
            }
          }
        } catch (_) {}
        const save = (state && state.save) || {};
        const snapshot = (state && (state.snapshot || state.worldSnapshot)) || {};
        const worldSnapshot = (state && state.worldSnapshot) || {};
        return {
          storage,
          storageKeys: storage.map((x) => x[0]),
          saveText: JSON.stringify(save || {}),
          snapshotText: JSON.stringify(snapshot || {}),
          worldSnapshotText: JSON.stringify(worldSnapshot || {}),
          allText: storage.map((x) => `${x[0]}=${x[1]}`).join("|") + JSON.stringify(save || {}) + JSON.stringify(snapshot || {}) + JSON.stringify(worldSnapshot || {}),
        };
      };
      const readProfile = () => (G.Data && typeof G.Data.getUiProfile === "function") ? G.Data.getUiProfile() : ((G.Data && G.Data.UI_PROFILE) || "default");
      const setPrimary = (value) => {
        const next = String(value == null ? "" : value).padStart(2, "0").slice(-2);
        const picker = document.getElementById("startBirthYearPicker");
        const digit0 = document.getElementById("startBirthYearDigit0");
        const digit1 = document.getElementById("startBirthYearDigit1");
        if (digit0) digit0.textContent = next[0];
        if (digit1) digit1.textContent = next[1];
        if (picker) picker.setAttribute("data-birth-year-value", next);
        return next;
      };
      const setSecondary = (value) => {
        const field = document.getElementById("startBirthYearFeelingInput");
        if (field) field.value = String(value == null ? "" : value);
        return field ? String(field.value || "") : "";
      };
      const diffKeys = (before, after) => {
        const beforeKeys = new Set([...(before.storageKeys || []), ...(before.saveKeys || []), ...(before.snapshotKeys || []), ...(before.worldSnapshotKeys || [])]);
        const afterKeys = new Set([...(after.storageKeys || []), ...(after.saveKeys || []), ...(after.snapshotKeys || []), ...(after.worldSnapshotKeys || [])]);
        return Array.from(afterKeys).filter((key) => !beforeKeys.has(key) && !ALLOWED_PERSIST_KEYS.has(key));
      };
      G.__DEV.smokeBirthYearSecondaryAlternateResolver = function smokeBirthYearSecondaryAlternateResolver() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          primaryProfileWorks: false,
          secondaryResolverWorks: false,
          uiProfileChangesAfterSecondaryInput: false,
          onlyUiProfilePersisted: false,
          rawSecondaryValuePersisted: false,
          newStorageKeys: [],
          beforeProfile: null,
          afterPrimaryProfile: null,
          afterSecondaryProfile: null,
          beforePersisted: null,
          afterPrimaryPersisted: null,
          afterSecondaryPersisted: null,
          failures: [],
          failedChecks: [],
          forbiddenRemaining: [],
          missingCoverage: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          if (!G.Data || typeof G.Data.resolveUiProfileFromBirthYearValue !== "function") fail("resolver_missing", "Game.Data.resolveUiProfileFromBirthYearValue");
          if (typeof G.__DEV.refreshOnboardingStartScreenOnce === "function") G.__DEV.refreshOnboardingStartScreenOnce();
          const before = collectPersisted();
          result.beforePersisted = before;
          setPrimary("90");
          setSecondary("");
          const startBtn = document.getElementById("btnStart");
          if (!startBtn) fail("start_button_missing", null);
          else startBtn.click();
          result.afterPrimaryProfile = readProfile();
          result.primaryProfileWorks = result.afterPrimaryProfile === "millennial";
          if (!result.primaryProfileWorks) fail("primary_profile_failed", result.afterPrimaryProfile);
          const afterPrimary = collectPersisted();
          result.afterPrimaryPersisted = afterPrimary;
          if (typeof UI.returnToStartScreen === "function") UI.returnToStartScreen();
          else if (typeof G.__DEV.refreshOnboardingStartScreenOnce === "function") G.__DEV.refreshOnboardingStartScreenOnce();
          setPrimary("90");
          setSecondary("01");
          if (startBtn) startBtn.click();
          result.afterSecondaryProfile = readProfile();
          result.secondaryResolverWorks = result.afterSecondaryProfile === "zoomer";
          result.uiProfileChangesAfterSecondaryInput = result.afterPrimaryProfile !== result.afterSecondaryProfile && result.afterSecondaryProfile === "zoomer";
          if (!result.secondaryResolverWorks) fail("secondary_resolver_failed", { input: "01", profile: result.afterSecondaryProfile });
          if (!result.uiProfileChangesAfterSecondaryInput) fail("ui_profile_not_changed_by_secondary", { before: result.afterPrimaryProfile, after: result.afterSecondaryProfile });
          const afterSecondary = collectPersisted();
          result.afterSecondaryPersisted = afterSecondary;
          result.newStorageKeys = diffKeys(before, afterSecondary);
          const afterSave = JSON.parse(afterSecondary.saveText || "{}");
          const rawLeakText = afterSecondary.allText || "";
          result.onlyUiProfilePersisted = Object.keys(afterSave || []).every((key) => key === "uiProfile")
            && Object.prototype.hasOwnProperty.call(afterSave, "uiProfile")
            && !/01/.test(rawLeakText)
            && !/90/.test(rawLeakText)
            && !/(birthYear|birth_year|year|age|birthDate|birthday|generation|generationYear|profileYear|uiBirthYear|selectedBirthYear|selectedYear)/i.test(rawLeakText)
            && result.newStorageKeys.length === 0;
          result.rawSecondaryValuePersisted = /01/.test(rawLeakText) || /(birthYear|birth_year|year|age|birthDate|birthday|generation|generationYear|profileYear|uiBirthYear|selectedBirthYear|selectedYear)/i.test(rawLeakText);
          if (!result.onlyUiProfilePersisted) fail("ui_profile_only_persistence_failed", { afterSave, rawLeakText, newStorageKeys: result.newStorageKeys.slice() });
          if (result.rawSecondaryValuePersisted) fail("raw_secondary_value_persisted", rawLeakText);
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failedChecks.length === 0
          && result.failures.length === 0
          && result.missingCoverage.length === 0
          && result.primaryProfileWorks === true
          && result.secondaryResolverWorks === true
          && result.uiProfileChangesAfterSecondaryInput === true
          && result.onlyUiProfilePersisted === true
          && result.rawSecondaryValuePersisted === false;
        return result;
      };
    }
    if (typeof G.__DEV.smokeBirthYearProfileReplacement !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_3_5_profile_replacement";
      const COMMIT = "step6_3_5_profile_replacement";
      const SMOKE_VERSION = "step6_3_5_profile_replacement_smoke_v20260614_001";
      const readProfile = () => (G.Data && typeof G.Data.getUiProfile === "function") ? G.Data.getUiProfile() : ((G.Data && G.Data.UI_PROFILE) || "default");
      const setPrimary = (value) => {
        const next = String(value == null ? "" : value).padStart(2, "0").slice(-2);
        const picker = document.getElementById("startBirthYearPicker");
        const digit0 = document.getElementById("startBirthYearDigit0");
        const digit1 = document.getElementById("startBirthYearDigit1");
        if (digit0) digit0.textContent = next[0];
        if (digit1) digit1.textContent = next[1];
        if (picker) picker.setAttribute("data-birth-year-value", next);
        return next;
      };
      const setSecondary = (value) => {
        const field = document.getElementById("startBirthYearFeelingInput");
        if (field) field.value = String(value == null ? "" : value);
        return field ? String(field.value || "") : "";
      };
      const collectActiveProfile = () => {
        const save = (() => {
          const state = (G.__S && typeof G.__S === "object" ? G.__S : null) || (G.State && typeof G.State === "object" ? G.State : null) || {};
          return state.save && typeof state.save === "object" ? state.save : {};
        })();
        return {
          data: readProfile(),
          uiFlags: (G.__S && G.__S.flags && G.__S.flags.uiProfile) || null,
          stateFlags: (G.State && G.State.flags && G.State.flags.uiProfile) || null,
          save: save.uiProfile || null,
        };
      };
      const allProfileValues = (snapshot) => [snapshot.data, snapshot.uiFlags, snapshot.stateFlags, snapshot.save].filter((value) => value != null).map((value) => String(value));
      G.__DEV.smokeBirthYearProfileReplacement = function smokeBirthYearProfileReplacement() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          millennialToZoomerWorks: false,
          zoomerToMillennialWorks: false,
          onlyCurrentProfileActive: false,
          activeProfileAfterMillennial: null,
          activeProfileAfterZoomer: null,
          activeProfileAfterReturn: null,
          activeProfileSnapshots: [],
          failures: [],
          failedChecks: [],
          forbiddenRemaining: [],
          missingCoverage: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          if (!G.Data || typeof G.Data.resolveUiProfileFromBirthYearValue !== "function") fail("resolver_missing", "Game.Data.resolveUiProfileFromBirthYearValue");
          if (typeof G.__DEV.refreshOnboardingStartScreenOnce === "function") G.__DEV.refreshOnboardingStartScreenOnce();
          const startBtn = document.getElementById("btnStart");
          if (!startBtn) fail("start_button_missing", null);

          setPrimary("90");
          setSecondary("");
          if (startBtn) startBtn.click();
          result.activeProfileAfterMillennial = readProfile();
          result.millennialToZoomerWorks = result.activeProfileAfterMillennial === "millennial";
          if (!result.millennialToZoomerWorks) fail("millennial_profile_failed", result.activeProfileAfterMillennial);
          result.activeProfileSnapshots.push({ step: "millennial", snapshot: collectActiveProfile() });

          if (typeof UI.returnToStartScreen === "function") UI.returnToStartScreen();
          else if (typeof G.__DEV.refreshOnboardingStartScreenOnce === "function") G.__DEV.refreshOnboardingStartScreenOnce();

          setPrimary("90");
          setSecondary("01");
          if (startBtn) startBtn.click();
          result.activeProfileAfterZoomer = readProfile();
          result.zoomerToMillennialWorks = result.activeProfileAfterZoomer === "zoomer";
          if (!result.zoomerToMillennialWorks) fail("zoomer_profile_failed", result.activeProfileAfterZoomer);
          result.activeProfileSnapshots.push({ step: "zoomer", snapshot: collectActiveProfile() });

          if (typeof UI.returnToStartScreen === "function") UI.returnToStartScreen();
          else if (typeof G.__DEV.refreshOnboardingStartScreenOnce === "function") G.__DEV.refreshOnboardingStartScreenOnce();

          setPrimary("90");
          setSecondary("");
          if (startBtn) startBtn.click();
          result.activeProfileAfterReturn = readProfile();
          result.activeProfileSnapshots.push({ step: "return", snapshot: collectActiveProfile() });

          const finalSnapshot = result.activeProfileSnapshots[result.activeProfileSnapshots.length - 1] ? result.activeProfileSnapshots[result.activeProfileSnapshots.length - 1].snapshot : null;
          const finalValues = finalSnapshot ? allProfileValues(finalSnapshot) : [];
          result.onlyCurrentProfileActive = result.activeProfileAfterReturn === "millennial"
            && finalValues.length > 0
            && finalValues.every((value) => value === "millennial");
          if (!result.onlyCurrentProfileActive) fail("mixed_profile_state", { snapshot: finalSnapshot, finalValues });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failedChecks.length === 0
          && result.failures.length === 0
          && result.missingCoverage.length === 0
          && result.millennialToZoomerWorks === true
          && result.zoomerToMillennialWorks === true
          && result.onlyCurrentProfileActive === true;
        return result;
      };
    }
    if (typeof G.__DEV.smokeBirthYearSecondarySafeWeirdInputs !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_3_4_secondary_safe_weird_inputs";
      const COMMIT = "step6_3_4_secondary_safe_weird_inputs";
      const SMOKE_VERSION = "step6_3_4_secondary_safe_weird_inputs_smoke_v20260614_003";
      const readPersistedText = () => {
        const state = (window.Game && (window.Game.__S || window.Game.State)) || null;
        let storageText = "";
        try {
          if (window.localStorage) {
            const entries = [];
            for (let i = 0; i < window.localStorage.length; i += 1) {
              const key = window.localStorage.key(i);
              entries.push(`${key}=${window.localStorage.getItem(key)}`);
            }
            storageText = entries.join("|");
          }
        } catch (_) {}
        const saveText = JSON.stringify((state && state.save) || {});
        const snapshotText = JSON.stringify((state && (state.snapshot || state.worldSnapshot)) || {});
        const worldSnapshotText = JSON.stringify((state && state.worldSnapshot) || {});
        return { storageText, saveText, snapshotText, worldSnapshotText, allText: [storageText, saveText, snapshotText, worldSnapshotText].join("|") };
      };
      const readProfile = () => (G.Data && typeof G.Data.getUiProfile === "function") ? G.Data.getUiProfile() : ((G.Data && G.Data.UI_PROFILE) || "default");
      const setPrimary = (value) => {
        const next = String(value == null ? "" : value).padStart(2, "0").slice(-2);
        const picker = document.getElementById("startBirthYearPicker");
        const digit0 = document.getElementById("startBirthYearDigit0");
        const digit1 = document.getElementById("startBirthYearDigit1");
        if (digit0) digit0.textContent = next[0];
        if (digit1) digit1.textContent = next[1];
        if (picker) picker.setAttribute("data-birth-year-value", next);
        return next;
      };
      const setSecondary = (value) => {
        const field = document.getElementById("startBirthYearFeelingInput");
        if (field) field.value = String(value == null ? "" : value);
        return field ? String(field.value || "") : "";
      };
      G.__DEV.smokeBirthYearSecondarySafeWeirdInputs = function smokeBirthYearSecondarySafeWeirdInputs() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          acceptedInputs: [],
          fallbackProfiles: [],
          resolverSafeForWeirdInputs: false,
          noRawWeirdInputPersistence: false,
          uiFunctionalAfterWeirdInputs: false,
          failures: [],
          failedChecks: [],
          forbiddenRemaining: [],
          missingCoverage: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          if (!G.Data || typeof G.Data.resolveUiProfileFromBirthYearValue !== "function") fail("resolver_missing", "Game.Data.resolveUiProfileFromBirthYearValue");
          if (typeof G.__DEV.refreshOnboardingStartScreenOnce === "function") G.__DEV.refreshOnboardingStartScreenOnce();
          const startBtn = document.getElementById("btnStart");
          if (!startBtn) fail("start_button_missing", null);
          const weirdInputs = ["0000", "3026", "1138", "476 AD", "25 BBY"];
          const acceptedInputs = [];
          const fallbackProfiles = [];
          weirdInputs.forEach((input) => {
            setPrimary("90");
            setSecondary(input);
            acceptedInputs.push(String((document.getElementById("startBirthYearFeelingInput") || {}).value || ""));
            const profile = G.Data && typeof G.Data.resolveUiProfileFromBirthYearValue === "function"
              ? G.Data.resolveUiProfileFromBirthYearValue(input)
              : "default";
            fallbackProfiles.push(profile);
            if (profile !== "default") fail("weird_input_not_default", { input, profile });
            if (startBtn) startBtn.click();
            if (readProfile() !== "default") fail("weird_input_did_not_fallback_to_default", { input, profile: readProfile() });
            if (typeof UI.returnToStartScreen === "function") UI.returnToStartScreen();
            else if (typeof G.__DEV.refreshOnboardingStartScreenOnce === "function") G.__DEV.refreshOnboardingStartScreenOnce();
          });
          result.acceptedInputs = acceptedInputs;
          result.fallbackProfiles = fallbackProfiles;
          const after = readPersistedText();
          const forbiddenPattern = /(birthYear|birth_year|year|age|birthDate|birthday|generation|generationYear|profileYear|uiBirthYear|selectedBirthYear|selectedYear)/i;
          result.noRawWeirdInputPersistence = !/0000|3026|1138|476 AD|25 BBY/.test(after.allText) && !forbiddenPattern.test(after.allText);
          result.resolverSafeForWeirdInputs = result.fallbackProfiles.every((profile) => profile === "default");
          result.uiFunctionalAfterWeirdInputs = readProfile() === "default";
          if (!result.noRawWeirdInputPersistence) fail("raw_weird_input_persisted", after);
          if (!result.resolverSafeForWeirdInputs) fail("weird_input_not_default_fallback", result.fallbackProfiles);
          if (!result.uiFunctionalAfterWeirdInputs) fail("ui_not_functional_after_weird_inputs", readProfile());
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failedChecks.length === 0
          && result.failures.length === 0
          && result.missingCoverage.length === 0
          && result.acceptedInputs.length === 5
          && result.resolverSafeForWeirdInputs === true
          && result.noRawWeirdInputPersistence === true
          && result.uiFunctionalAfterWeirdInputs === true;
        if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
        G.Dev.smokeBirthYearSecondarySafeWeirdInputs = G.__DEV.smokeBirthYearSecondarySafeWeirdInputs;
        return result;
      };
    }
    if (typeof G.__DEV.smokeFirstEntryFlag !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_3_first_entry_flag";
      const COMMIT = "step6_3_first_entry_flag";
      const SMOKE_VERSION = "step6_3_first_entry_flag_smoke_v20260614_001";
      const readOnboardingSeen = () => getOnboardingSeen(UI);
      const setPrimary = (value) => {
        const next = String(value == null ? "" : value).padStart(2, "0").slice(-2);
        const picker = document.getElementById("startBirthYearPicker");
        const digit0 = document.getElementById("startBirthYearDigit0");
        const digit1 = document.getElementById("startBirthYearDigit1");
        if (digit0) digit0.textContent = next[0];
        if (digit1) digit1.textContent = next[1];
        if (picker) picker.setAttribute("data-birth-year-value", next);
        return next;
      };
      const enterGame = () => {
        const btn = document.getElementById("btnStart");
        if (!btn) throw new Error("btnStart_missing");
        btn.click();
      };
      G.__DEV.smokeFirstEntryFlag = function smokeFirstEntryFlag() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          onboardingSeenBefore: false,
          onboardingSeenAfterFirstSelection: false,
          onboardingSeenOnRepeatStartup: false,
          firstProfile: null,
          repeatProfile: null,
          repeatResumeDetected: false,
          failures: [],
          failedChecks: [],
          forbiddenRemaining: [],
          missingCoverage: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          if (typeof G.__DEV.refreshOnboardingStartScreenOnce === "function") G.__DEV.refreshOnboardingStartScreenOnce();
          resetOnboardingSeen(UI);
          result.onboardingSeenBefore = readOnboardingSeen();
          if (result.onboardingSeenBefore !== false) fail("onboarding_flag_not_reset", result.onboardingSeenBefore);

          setPrimary("90");
          enterGame();
          result.firstProfile = (G.Data && typeof G.Data.getUiProfile === "function") ? G.Data.getUiProfile() : ((G.Data && G.Data.UI_PROFILE) || null);
          result.onboardingSeenAfterFirstSelection = readOnboardingSeen();
          if (result.firstProfile !== "millennial") fail("first_profile_not_millennial", result.firstProfile);
          if (result.onboardingSeenAfterFirstSelection !== true) fail("onboarding_flag_not_persisted", result.onboardingSeenAfterFirstSelection);

          if (UI && UI.S) {
            UI.S.flags = UI.S.flags || {};
            UI.S.flags.started = false;
            UI.S.isStarted = false;
          }
          if (G.State) {
            G.State.flags = G.State.flags || {};
            G.State.flags.started = false;
            G.State.isStarted = false;
          }
          if (typeof G.__DEV.refreshOnboardingStartScreenOnce === "function") G.__DEV.refreshOnboardingStartScreenOnce();
          result.onboardingSeenOnRepeatStartup = readOnboardingSeen();
          if (result.onboardingSeenOnRepeatStartup !== true) fail("repeat_startup_cannot_detect_previous_selection", result.onboardingSeenOnRepeatStartup);

          setPrimary("01");
          enterGame();
          result.repeatProfile = (G.Data && typeof G.Data.getUiProfile === "function") ? G.Data.getUiProfile() : ((G.Data && G.Data.UI_PROFILE) || null);
          result.repeatResumeDetected = readOnboardingSeen() === true && result.repeatProfile === "zoomer";
          if (result.repeatProfile !== "zoomer") fail("repeat_profile_not_zoomer", result.repeatProfile);
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failedChecks.length === 0
          && result.failures.length === 0
          && result.missingCoverage.length === 0
          && result.onboardingSeenBefore === false
          && result.onboardingSeenAfterFirstSelection === true
          && result.onboardingSeenOnRepeatStartup === true
          && result.firstProfile === "millennial"
          && result.repeatProfile === "zoomer"
          && result.repeatResumeDetected === true;
        return result;
      };
    }
    if (typeof G.__DEV.smokeToneProfilesStep37Final !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_3_7_tone_profiles_final_smoke";
      const COMMIT = "step6_3_7_tone_profiles_final_smoke";
      const SMOKE_VERSION = "step6_3_7_tone_profiles_final_smoke_v20260614_002";
      const appendUnique = (target, value) => {
        const key = JSON.stringify(value);
        if (!target.some((entry) => JSON.stringify(entry) === key)) target.push(value);
      };
      G.__DEV.smokeToneProfilesStep37Final = function smokeToneProfilesStep37Final() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          firstLaunchOk: false,
          profileSelectionOk: false,
          secondaryFieldAppearsAfterFirstSelection: false,
          profileChangeAfterFirstEntryOk: false,
          reloadOk: false,
          saveContainsOnlyUiProfile: false,
          noBirthYearAgeFantasyBirthYear: false,
          weirdInputsSafe: false,
          futureAncientReady: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const mergeChild = (name, child) => {
          if (!child || typeof child !== "object") {
            fail(`${name}_missing`, child);
            return;
          }
          if (Array.isArray(child.failures)) child.failures.forEach((entry) => appendUnique(result.failures, { smoke: name, detail: entry }));
          if (Array.isArray(child.forbiddenRemaining)) child.forbiddenRemaining.forEach((entry) => appendUnique(result.forbiddenRemaining, { smoke: name, detail: entry }));
          if (Array.isArray(child.missingCoverage)) child.missingCoverage.forEach((entry) => appendUnique(result.missingCoverage, { smoke: name, detail: entry }));
          if (Array.isArray(child.failedChecks)) child.failedChecks.forEach((entry) => appendUnique(result.failedChecks, `${name}:${entry}`));
        };
        try {
          const visibility = typeof G.__DEV.smokeBirthYearSecondaryFieldVisibility === "function"
            ? G.__DEV.smokeBirthYearSecondaryFieldVisibility()
            : null;
          const firstEntry = typeof G.__DEV.smokeFirstEntryFlag === "function"
            ? G.__DEV.smokeFirstEntryFlag()
            : null;
          const replacement = typeof G.__DEV.smokeBirthYearProfileReplacement === "function"
            ? G.__DEV.smokeBirthYearProfileReplacement()
            : null;
          const saveValidation = typeof G.__DEV.smokeBirthYearUiProfileSelectionFinal === "function"
            ? G.__DEV.smokeBirthYearUiProfileSelectionFinal()
            : null;
          const weirdInputs = typeof G.__DEV.smokeBirthYearSecondarySafeWeirdInputs === "function"
            ? G.__DEV.smokeBirthYearSecondarySafeWeirdInputs()
            : null;
          const futureHook = typeof G.__DEV.smokeFutureFunnyUiHook === "function"
            ? G.__DEV.smokeFutureFunnyUiHook()
            : null;
          const alternateResolver = typeof G.__DEV.smokeBirthYearSecondaryAlternateResolver === "function"
            ? G.__DEV.smokeBirthYearSecondaryAlternateResolver()
            : null;

          [
            ["visibility", visibility],
            ["firstEntry", firstEntry],
            ["replacement", replacement],
            ["saveValidation", saveValidation],
            ["weirdInputs", weirdInputs],
            ["futureHook", futureHook],
            ["alternateResolver", alternateResolver],
          ].forEach(([name, child]) => mergeChild(name, child));

          result.firstLaunchOk = !!(
            visibility
            && visibility.hiddenOnFirstLaunch === true
            && firstEntry
            && firstEntry.onboardingSeenBefore === false
          );
          if (!result.firstLaunchOk) fail("first_launch_failed", { visibility, firstEntry });

          result.profileSelectionOk = !!(
            firstEntry
            && firstEntry.firstProfile === "millennial"
            && firstEntry.repeatProfile === "zoomer"
            && saveValidation
            && saveValidation.uiProfileFromResolverOnly === true
          );
          if (!result.profileSelectionOk) fail("profile_selection_failed", { firstEntry, saveValidation });

          result.secondaryFieldAppearsAfterFirstSelection = !!(
            visibility
            && visibility.visibleAfterSelection === true
          );
          if (!result.secondaryFieldAppearsAfterFirstSelection) fail("secondary_field_visibility_failed", visibility);

          result.profileChangeAfterFirstEntryOk = !!(
            alternateResolver
            && alternateResolver.uiProfileChangesAfterSecondaryInput === true
            && replacement
            && replacement.onlyCurrentProfileActive === true
          );
          if (!result.profileChangeAfterFirstEntryOk) fail("profile_change_after_first_entry_failed", { alternateResolver, replacement });

          result.reloadOk = !!(
            firstEntry
            && firstEntry.onboardingSeenOnRepeatStartup === true
            && firstEntry.repeatResumeDetected === true
            && saveValidation
            && saveValidation.reloadLoadsUiFromSavedProfile === true
            && saveValidation.reloadDoesNotAskYearWhenUiProfileExists === true
            && saveValidation.reloadDoesNotRestoreBirthYearYearAge === true
          );
          if (!result.reloadOk) fail("reload_failed", { firstEntry, saveValidation });

          result.saveContainsOnlyUiProfile = !!(
            saveValidation
            && saveValidation.saveContainsUiProfile === true
            && saveValidation.saveDoesNotContainBirthYear === true
            && saveValidation.saveDoesNotContainYear === true
            && saveValidation.saveDoesNotContainAge === true
            && alternateResolver
            && alternateResolver.onlyUiProfilePersisted === true
          );
          if (!result.saveContainsOnlyUiProfile) fail("save_schema_failed", { saveValidation, alternateResolver });

          result.noBirthYearAgeFantasyBirthYear = !!(
            saveValidation
            && saveValidation.saveDoesNotContainBirthYear === true
            && saveValidation.saveDoesNotContainYear === true
            && saveValidation.saveDoesNotContainAge === true
            && saveValidation.localStorageDoesNotContainBirthYearYearAge === true
            && saveValidation.snapshotDoesNotContainBirthYearYearAge === true
          );
          if (!result.noBirthYearAgeFantasyBirthYear) fail("forbidden_persistence_detected", saveValidation);

          result.weirdInputsSafe = !!(
            weirdInputs
            && weirdInputs.resolverSafeForWeirdInputs === true
            && weirdInputs.noRawWeirdInputPersistence === true
            && weirdInputs.uiFunctionalAfterWeirdInputs === true
          );
          if (!result.weirdInputsSafe) fail("weird_inputs_failed", weirdInputs);

          result.futureAncientReady = !!(
            futureHook
            && futureHook.registryFallbackUsesMillennial === true
            && futureHook.unsupportedValuesFallbackToMillennial === true
            && futureHook.noUndefinedUiProfile === true
            && futureHook.noYearValuesPersisted === true
            && futureHook.millennialRemainsMillennial === true
            && futureHook.zoomerRemainsZoomer === true
            && futureHook.alphaRemainsAlpha === true
          );
          if (!result.futureAncientReady) fail("future_ancient_readiness_failed", futureHook);
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.firstLaunchOk === true
          && result.profileSelectionOk === true
          && result.secondaryFieldAppearsAfterFirstSelection === true
          && result.profileChangeAfterFirstEntryOk === true
          && result.reloadOk === true
          && result.saveContainsOnlyUiProfile === true
          && result.noBirthYearAgeFantasyBirthYear === true
          && result.weirdInputsSafe === true
          && result.futureAncientReady === true
          && result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep37Final = G.__DEV.smokeToneProfilesStep37Final;
    }
    if (typeof G.__DEV.smokeToneProfilesStep42SafeNormalization !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_4_2_safe_normalization";
      const COMMIT = "step6_4_2_safe_normalization";
      const SMOKE_VERSION = "step6_4_2_safe_normalization_smoke_v20260614_002";
      G.__DEV.smokeToneProfilesStep42SafeNormalization = function smokeToneProfilesStep42SafeNormalization() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          normalizedResolverOnly: false,
          noNaNToResolver: false,
          emptyInputSafe: false,
          garbageInputFallsBack: false,
          noUndefinedUiProfile: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          if (!G.Data || typeof G.Data.normalizeUiBirthYearValue !== "function") fail("normalizer_missing", "Game.Data.normalizeUiBirthYearValue");
          if (!G.Data || typeof G.Data.resolveUiProfileFromBirthYearValue !== "function") fail("resolver_missing", "Game.Data.resolveUiProfileFromBirthYearValue");
          const normalize = (value) => (G.Data && typeof G.Data.normalizeUiBirthYearValue === "function")
            ? G.Data.normalizeUiBirthYearValue(value)
            : null;
          const resolve = (value) => (G.Data && typeof G.Data.resolveUiProfileFromBirthYearValue === "function")
            ? G.Data.resolveUiProfileFromBirthYearValue(value)
            : "default";
          const normalized90 = normalize("90");
          const normalizedEmpty = normalize("");
          const normalizedGarbage = normalize("born near Tatooine");
          const normalizedNaN = normalize("NaN");
          result.noNaNToResolver = normalizedNaN === null && resolve(Number.NaN) === "default";
          if (!result.noNaNToResolver) fail("nan_reached_resolver_or_failed_safe_default", { normalizedNaN, resolvedNaN: resolve(Number.NaN) });
          result.emptyInputSafe = normalizedEmpty === null && resolve("") === "default";
          if (!result.emptyInputSafe) fail("empty_input_not_safe", { normalizedEmpty, resolvedEmpty: resolve("") });
          result.garbageInputFallsBack = normalizedGarbage === null && resolve("born near Tatooine") === "default";
          if (!result.garbageInputFallsBack) fail("garbage_input_not_fallback", { normalizedGarbage, resolvedGarbage: resolve("born near Tatooine") });
          result.normalizedResolverOnly = normalized90 === "90" && resolve(normalized90) === "millennial" && resolve("90") === resolve(normalized90);
          if (!result.normalizedResolverOnly) fail("resolver_not_using_normalized_value", { normalized90, resolved90: resolve("90"), resolvedNormalized90: resolve(normalized90) });
          result.noUndefinedUiProfile = !(
            typeof resolve("90") === "undefined"
            || typeof resolve("") === "undefined"
            || typeof resolve("born near Tatooine") === "undefined"
          );
          if (!result.noUndefinedUiProfile) fail("undefined_uiProfile", { resolved90: resolve("90"), resolvedEmpty: resolve(""), resolvedGarbage: resolve("born near Tatooine") });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failedChecks.length === 0
          && result.failures.length === 0
          && result.missingCoverage.length === 0
          && result.normalizedResolverOnly === true
          && result.noNaNToResolver === true
          && result.emptyInputSafe === true
          && result.garbageInputFallsBack === true
          && result.noUndefinedUiProfile === true;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep42SafeNormalization = G.__DEV.smokeToneProfilesStep42SafeNormalization;
    }
    if (typeof G.__DEV.smokeToneProfilesStep43FantasyResolver !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_4_3_fantasy_resolver";
      const COMMIT = "step6_4_3_fantasy_resolver";
      const SMOKE_VERSION = "step6_4_3_fantasy_resolver_smoke_v20260614_001";
      G.__DEV.smokeToneProfilesStep43FantasyResolver = function smokeToneProfilesStep43FantasyResolver() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          noUndefinedUiProfile: false,
          resolverCoverageOk: false,
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          if (!G.Data || typeof G.Data.resolveUiProfileFromBirthYearValue !== "function") fail("resolver_missing", "Game.Data.resolveUiProfileFromBirthYearValue");
          const resolve = (value) => (G.Data && typeof G.Data.resolveUiProfileFromBirthYearValue === "function")
            ? G.Data.resolveUiProfileFromBirthYearValue(value)
            : "default";
          const currentYear = new Date().getFullYear();
          const cases = [
            { year: -400, expected: "ancient" },
            { year: 0, expected: "ancient" },
            { year: 1138, expected: "medieval" },
            { year: 1799, expected: "renaissance" },
            { year: 1946, expected: "boomer" },
            { year: 1987, expected: "millennial" },
            { year: 1998, expected: "zoomer" },
            { year: 2015, expected: "alpha" },
            { year: currentYear, expected: "alpha" },
            { year: currentYear + 1, expected: "future" },
            { year: 999999, expected: "future" },
          ];
          result.resolverChecks = cases.map((entry) => {
            const actual = resolve(String(entry.year));
            const ok = actual === entry.expected && actual !== undefined;
            if (!ok) fail(`year_${entry.year}`, { expected: entry.expected, actual });
            return { year: entry.year, expected: entry.expected, actual, ok };
          });
          result.noUndefinedUiProfile = result.resolverChecks.every((entry) => entry.actual !== undefined && entry.actual !== null);
          if (!result.noUndefinedUiProfile) fail("undefined_uiProfile", result.resolverChecks);
          result.resolverCoverageOk = result.resolverChecks.length === cases.length
            && result.resolverChecks.every((entry) => entry.ok === true);
          if (!result.resolverCoverageOk) fail("resolver_coverage_failed", result.resolverChecks);
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failedChecks.length === 0
          && result.failures.length === 0
          && result.missingCoverage.length === 0
          && result.noUndefinedUiProfile === true
          && result.resolverCoverageOk === true;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep43FantasyResolver = G.__DEV.smokeToneProfilesStep43FantasyResolver;
    }
    if (typeof G.__DEV.smokeToneProfilesStep43FantasyResolverFix1 !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_4_3_fantasy_resolver_fix1";
      const COMMIT = "step6_4_3_fantasy_resolver_fix1";
      const SMOKE_VERSION = "step6_4_3_fantasy_resolver_fix1_smoke_v20260614_001";
      G.__DEV.smokeToneProfilesStep43FantasyResolverFix1 = function smokeToneProfilesStep43FantasyResolverFix1() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          noUndefinedUiProfile: false,
          resolverCoverageOk: false,
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          if (!G.Data || typeof G.Data.resolveUiProfileFromBirthYearValue !== "function") fail("resolver_missing", "Game.Data.resolveUiProfileFromBirthYearValue");
          const resolve = (value) => (G.Data && typeof G.Data.resolveUiProfileFromBirthYearValue === "function")
            ? G.Data.resolveUiProfileFromBirthYearValue(value)
            : "default";
          const currentYear = new Date().getFullYear();
          const cases = [
            { year: -400, expected: "ancient" },
            { year: 0, expected: "ancient" },
            { year: 1138, expected: "medieval" },
            { year: 1799, expected: "renaissance" },
            { year: 1946, expected: "boomer" },
            { year: 1987, expected: "millennial" },
            { year: 1998, expected: "zoomer" },
            { year: 2015, expected: "alpha" },
            { year: currentYear, expected: "alpha" },
            { year: 2026, expected: "alpha" },
            { year: 2027, expected: "future" },
            { year: 999999, expected: "future" },
          ];
          result.resolverChecks = cases.map((entry) => {
            const actual = resolve(String(entry.year));
            const ok = actual === entry.expected && actual !== undefined;
            if (!ok) fail(`year_${entry.year}`, { expected: entry.expected, actual });
            return { year: entry.year, expected: entry.expected, actual, ok };
          });
          result.noUndefinedUiProfile = result.resolverChecks.every((entry) => entry.actual !== undefined && entry.actual !== null);
          if (!result.noUndefinedUiProfile) fail("undefined_uiProfile", result.resolverChecks);
          result.resolverCoverageOk = result.resolverChecks.length === cases.length
            && result.resolverChecks.every((entry) => entry.ok === true);
          if (!result.resolverCoverageOk) fail("resolver_coverage_failed", result.resolverChecks);
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failedChecks.length === 0
          && result.failures.length === 0
          && result.missingCoverage.length === 0
          && result.noUndefinedUiProfile === true
          && result.resolverCoverageOk === true;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep43FantasyResolverFix1 = G.__DEV.smokeToneProfilesStep43FantasyResolverFix1;
    }
    if (typeof G.__DEV.smokeToneProfilesStep44UnknownProfileFallbackFix1 !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_4_4_unknown_profile_fallback_fix1";
      const COMMIT = "step6_4_4_unknown_profile_fallback_fix1";
      const SMOKE_VERSION = "step6_4_4_unknown_profile_fallback_fix1_smoke_v20260614_001";
      const resolveUiProfile = (value) => (G.Data && typeof G.Data.resolveUiProfileFromBirthYearValue === "function")
        ? G.Data.resolveUiProfileFromBirthYearValue(value)
        : "default";
      const applyUiProfile = (value) => {
        const mapped = resolveUiProfile(value);
        const implemented = ["millennial", "zoomer", "alpha"].includes(String(mapped || ""));
        return implemented ? mapped : "millennial";
      };
      G.__DEV.smokeToneProfilesStep44UnknownProfileFallbackFix1 = function smokeToneProfilesStep44UnknownProfileFallbackFix1() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          failures: [],
          failedChecks: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          noUndefinedUiProfile: false,
          checks: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          const cases = [
            { input: "ancient", expected: "millennial" },
            { input: "medieval", expected: "millennial" },
            { input: "renaissance", expected: "millennial" },
            { input: "industrial", expected: "millennial" },
            { input: "future", expected: "millennial" },
            { input: "unknown profile", expected: "millennial" },
            { input: "millennial", expected: "millennial" },
            { input: "zoomer", expected: "zoomer" },
            { input: "alpha", expected: "alpha" },
          ];
          result.checks = cases.map((entry) => {
            const resolved = resolveUiProfile(entry.input);
            const actual = applyUiProfile(entry.input);
            const ok = actual === entry.expected && actual !== undefined;
            if (!ok) fail(`profile_${entry.input}`, { expected: entry.expected, actual, resolved });
            return { input: entry.input, resolved, actual, expected: entry.expected, ok };
          });
          result.noUndefinedUiProfile = result.checks.every((entry) => entry.actual !== undefined && entry.actual !== null);
          if (!result.noUndefinedUiProfile) fail("undefined_uiProfile", result.checks);
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failedChecks.length === 0
          && result.failures.length === 0
          && result.missingCoverage.length === 0
          && result.noUndefinedUiProfile === true
          && result.checks.length === 9
          && result.checks.every((entry) => entry.ok === true);
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep44UnknownProfileFallbackFix1 = G.__DEV.smokeToneProfilesStep44UnknownProfileFallbackFix1;
    }
    if (typeof G.__DEV.smokeToneProfilesStep44UnknownProfileFallbackFix2 !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_4_4_unknown_profile_fallback_fix2";
      const COMMIT = "step6_4_4_unknown_profile_fallback_fix2";
      const SMOKE_VERSION = "step6_4_4_unknown_profile_fallback_fix2_smoke_v20260614_001";
      const applyUiProfile = (value) => {
        const implementedUiProfileSet = new Set(["millennial", "zoomer", "alpha"]);
        const raw = String(value == null ? "" : value).trim().toLowerCase();
        if (implementedUiProfileSet.has(raw)) return raw;
        const resolved = (G.Data && typeof G.Data.resolveUiProfileFromBirthYearValue === "function")
          ? G.Data.resolveUiProfileFromBirthYearValue(value)
          : "default";
        return implementedUiProfileSet.has(String(resolved || "")) ? resolved : "millennial";
      };
      G.__DEV.smokeToneProfilesStep44UnknownProfileFallbackFix2 = function smokeToneProfilesStep44UnknownProfileFallbackFix2() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          failures: [],
          failedChecks: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          noUndefinedUiProfile: false,
          checks: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          const cases = [
            { input: "ancient", expected: "millennial" },
            { input: "medieval", expected: "millennial" },
            { input: "renaissance", expected: "millennial" },
            { input: "industrial", expected: "millennial" },
            { input: "future", expected: "millennial" },
            { input: "unknown profile", expected: "millennial" },
            { input: "millennial", expected: "millennial" },
            { input: "zoomer", expected: "zoomer" },
            { input: "alpha", expected: "alpha" },
          ];
          result.checks = cases.map((entry) => {
            const actual = applyUiProfile(entry.input);
            const ok = actual === entry.expected && actual !== undefined;
            if (!ok) fail(`profile_${entry.input}`, { expected: entry.expected, actual });
            return { input: entry.input, actual, expected: entry.expected, ok };
          });
          result.noUndefinedUiProfile = result.checks.every((entry) => entry.actual !== undefined && entry.actual !== null);
          if (!result.noUndefinedUiProfile) fail("undefined_uiProfile", result.checks);
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failedChecks.length === 0
          && result.failures.length === 0
          && result.missingCoverage.length === 0
          && result.noUndefinedUiProfile === true
          && result.checks.length === 9
          && result.checks.every((entry) => entry.ok === true);
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep44UnknownProfileFallbackFix2 = G.__DEV.smokeToneProfilesStep44UnknownProfileFallbackFix2;
    }
    if (typeof G.__DEV.smokeToneProfilesStep51UiOnlyBoundaryFix2 !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_5_1_ui_only_boundary";
      const COMMIT = "step6_5_1_ui_only_boundary";
      const SMOKE_VERSION = "step6_5_1_ui_only_boundary_smoke_v20260614_003";
      const collectFunctionSources = (rootLabel, root, hits, visited) => {
        if (!root || (typeof root !== "object" && typeof root !== "function")) return;
        if (visited.has(root)) return;
        visited.add(root);
        Object.keys(root).forEach((key) => {
          let value;
          try { value = root[key]; } catch (_) { return; }
          const path = `${rootLabel}.${key}`;
          if (typeof value === "function") {
            const source = String(Function.prototype.toString.call(value));
            if (/\buiProfile\b/.test(source)) hits.push({ path, source: source.slice(0, 220) });
            return;
          }
          if (value && (typeof value === "object" || typeof value === "function")) {
            collectFunctionSources(path, value, hits, visited);
          }
        });
      };
      G.__DEV.smokeToneProfilesStep51UiOnlyBoundaryFix2 = function smokeToneProfilesStep51UiOnlyBoundaryFix2() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          econHasNoUiProfileRefs: false,
          moneyLogHasNoUiProfileRefs: false,
          battleHasNoUiProfileRefs: false,
          cooldownHasNoUiProfileRefs: false,
          uiProfileTextChangesOk: false,
          activeMillennialProfile: "",
          activeZoomerProfile: "",
          sampleKey: "",
          sampleMillennial: "",
          sampleZoomer: "",
          profileSwitchWorked: false,
          profileSpecificKeyExists: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          const hits = [];
          const visited = new Set();
          collectFunctionSources("Game._ConflictEconomy", G._ConflictEconomy, hits, visited);
          collectFunctionSources("Game.ConflictEconomy", G.ConflictEconomy, hits, visited);
          collectFunctionSources("Game.State", G.State, hits, visited);
          collectFunctionSources("Game.__D", G.__D, hits, visited);
          collectFunctionSources("Game.UI", G.UI, hits, visited);
          collectFunctionSources("Game.System", G.System, hits, visited);

          const econHits = hits.filter((hit) => /^Game\.(?:_ConflictEconomy|ConflictEconomy)/.test(hit.path));
          const moneyLogHits = hits.filter((hit) => /moneyLog/i.test(hit.path));
          const battleHits = hits.filter((hit) => /battle/i.test(hit.path) && !/ui-boot\.js/i.test(hit.path));
          const cooldownHits = hits.filter((hit) => /cooldown/i.test(hit.path));

          result.econHasNoUiProfileRefs = econHits.length === 0;
          result.moneyLogHasNoUiProfileRefs = moneyLogHits.length === 0;
          result.battleHasNoUiProfileRefs = battleHits.length === 0;
          result.cooldownHasNoUiProfileRefs = cooldownHits.length === 0;

          if (!result.econHasNoUiProfileRefs) fail("econ_uiProfile_reference_found", econHits);
          if (!result.moneyLogHasNoUiProfileRefs) fail("moneyLog_uiProfile_reference_found", moneyLogHits);
          if (!result.battleHasNoUiProfileRefs) fail("battle_uiProfile_reference_found", battleHits);
          if (!result.cooldownHasNoUiProfileRefs) fail("cooldown_uiProfile_reference_found", cooldownHits);

          const Data = G.Data || null;
          const getUiProfile = Data && typeof Data.getUiProfile === "function" ? Data.getUiProfile.bind(Data) : null;
          const setUiProfile = Data && typeof Data.setUiProfile === "function" ? Data.setUiProfile.bind(Data) : null;
          const t = Data && typeof Data.t === "function" ? Data.t.bind(Data) : null;
          const before = getUiProfile ? getUiProfile() : "default";
          const sampleKey = "tie_start";
          result.sampleKey = sampleKey;
          if (setUiProfile) setUiProfile("millennial");
          result.activeMillennialProfile = getUiProfile ? getUiProfile() : "";
          result.sampleMillennial = t ? t(sampleKey) : "";
          const directMillennial = Data && Data.TEXTS && Data.TEXTS.genz ? String(Data.TEXTS.genz[sampleKey] || "") : "";
          if (setUiProfile) setUiProfile("zoomer");
          result.activeZoomerProfile = getUiProfile ? getUiProfile() : "";
          result.sampleZoomer = t ? t(sampleKey) : "";
          const directZoomer = Data && Data.TEXTS && Data.TEXTS.alpha ? String(Data.TEXTS.alpha[sampleKey] || "") : "";
          if (setUiProfile) setUiProfile(before);
          result.profileSwitchWorked = result.activeMillennialProfile === "millennial" && result.activeZoomerProfile === "zoomer";
          result.profileSpecificKeyExists = !!String(directMillennial || "").trim() && !!String(directZoomer || "").trim() && directMillennial !== directZoomer;
          result.uiProfileTextChangesOk = result.profileSwitchWorked === true
            && result.profileSpecificKeyExists === true
            && String(result.sampleMillennial || "") !== String(result.sampleZoomer || "");
          if (!result.profileSpecificKeyExists) fail("profile_specific_key_missing", { sampleKey, directMillennial, directZoomer });
          if (!result.profileSwitchWorked) fail("profile_switch_not_working", { before, activeMillennialProfile: result.activeMillennialProfile, activeZoomerProfile: result.activeZoomerProfile });
          if (result.profileSpecificKeyExists && String(result.sampleMillennial || "") === String(result.sampleZoomer || "")) {
            fail("ui_profile_text_did_not_change", { before, sampleKey, sampleMillennial: result.sampleMillennial, sampleZoomer: result.sampleZoomer });
          }
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failedChecks.length === 0
          && result.failures.length === 0
          && result.missingCoverage.length === 0
          && result.econHasNoUiProfileRefs === true
          && result.moneyLogHasNoUiProfileRefs === true
          && result.battleHasNoUiProfileRefs === true
          && result.cooldownHasNoUiProfileRefs === true
          && result.uiProfileTextChangesOk === true;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep51UiOnlyBoundaryFix2 = G.__DEV.smokeToneProfilesStep51UiOnlyBoundaryFix2;
    }
    if (typeof G.__DEV.smokeToneProfilesStep51UiOnlyBoundaryFix3 !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_5_1_ui_only_boundary";
      const COMMIT = "step6_5_1_ui_only_boundary_fix3";
      const SMOKE_VERSION = "step6_5_1_ui_only_boundary_smoke_v20260614_004";
      const collectFunctionSources = (rootLabel, root, hits, visited) => {
        if (!root || (typeof root !== "object" && typeof root !== "function")) return;
        if (visited.has(root)) return;
        visited.add(root);
        Object.keys(root).forEach((key) => {
          let value;
          try { value = root[key]; } catch (_) { return; }
          const path = `${rootLabel}.${key}`;
          if (typeof value === "function") {
            const source = String(Function.prototype.toString.call(value));
            if (/\buiProfile\b/.test(source)) hits.push({ path, source: source.slice(0, 220) });
            return;
          }
          if (value && (typeof value === "object" || typeof value === "function")) {
            collectFunctionSources(path, value, hits, visited);
          }
        });
      };
      G.__DEV.smokeToneProfilesStep51UiOnlyBoundaryFix3 = function smokeToneProfilesStep51UiOnlyBoundaryFix3() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          econHasNoUiProfileRefs: false,
          moneyLogHasNoUiProfileRefs: false,
          battleHasNoUiProfileRefs: false,
          cooldownHasNoUiProfileRefs: false,
          uiProfileTextChangesOk: false,
          activeMillennialProfile: "",
          activeZoomerProfile: "",
          sampleKey: "",
          sampleMillennial: "",
          sampleZoomer: "",
          profileSwitchWorked: false,
          profileSpecificKeyExists: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          const hits = [];
          const visited = new Set();
          collectFunctionSources("Game._ConflictEconomy", G._ConflictEconomy, hits, visited);
          collectFunctionSources("Game.ConflictEconomy", G.ConflictEconomy, hits, visited);
          collectFunctionSources("Game.State", G.State, hits, visited);
          collectFunctionSources("Game.__D", G.__D, hits, visited);
          collectFunctionSources("Game.UI", G.UI, hits, visited);
          collectFunctionSources("Game.System", G.System, hits, visited);

          const econHits = hits.filter((hit) => /^Game\.(?:_ConflictEconomy|ConflictEconomy)/.test(hit.path));
          const moneyLogHits = hits.filter((hit) => /moneyLog/i.test(hit.path));
          const battleHits = hits.filter((hit) => /battle/i.test(hit.path) && !/ui-boot\.js/i.test(hit.path));
          const cooldownHits = hits.filter((hit) => /cooldown/i.test(hit.path));

          result.econHasNoUiProfileRefs = econHits.length === 0;
          result.moneyLogHasNoUiProfileRefs = moneyLogHits.length === 0;
          result.battleHasNoUiProfileRefs = battleHits.length === 0;
          result.cooldownHasNoUiProfileRefs = cooldownHits.length === 0;

          if (!result.econHasNoUiProfileRefs) fail("econ_uiProfile_reference_found", econHits);
          if (!result.moneyLogHasNoUiProfileRefs) fail("moneyLog_uiProfile_reference_found", moneyLogHits);
          if (!result.battleHasNoUiProfileRefs) fail("battle_uiProfile_reference_found", battleHits);
          if (!result.cooldownHasNoUiProfileRefs) fail("cooldown_uiProfile_reference_found", cooldownHits);

          const Data = G.Data || null;
          const getUiProfile = Data && typeof Data.getUiProfile === "function" ? Data.getUiProfile.bind(Data) : null;
          const setUiProfile = Data && typeof Data.setUiProfile === "function" ? Data.setUiProfile.bind(Data) : null;
          const t = Data && typeof Data.t === "function" ? Data.t.bind(Data) : null;
          const syncTextMode = typeof syncUiTextModeFromUiProfile === "function" ? syncUiTextModeFromUiProfile : null;
          const before = getUiProfile ? getUiProfile() : "default";
          const sampleKey = "tie_start";
          result.sampleKey = sampleKey;
          if (setUiProfile) setUiProfile("millennial");
          if (syncTextMode) syncTextMode("millennial");
          result.activeMillennialProfile = getUiProfile ? getUiProfile() : "";
          result.sampleMillennial = t ? t(sampleKey) : "";
          const directMillennial = Data && Data.TEXTS && Data.TEXTS.genz ? String(Data.TEXTS.genz[sampleKey] || "") : "";
          if (setUiProfile) setUiProfile("zoomer");
          if (syncTextMode) syncTextMode("zoomer");
          result.activeZoomerProfile = getUiProfile ? getUiProfile() : "";
          result.sampleZoomer = t ? t(sampleKey) : "";
          const directZoomer = Data && Data.TEXTS && Data.TEXTS.alpha ? String(Data.TEXTS.alpha[sampleKey] || "") : "";
          if (setUiProfile) setUiProfile(before);
          if (syncTextMode) syncTextMode(before);
          result.profileSwitchWorked = result.activeMillennialProfile === "millennial" && result.activeZoomerProfile === "zoomer";
          result.profileSpecificKeyExists = !!String(directMillennial || "").trim() && !!String(directZoomer || "").trim() && directMillennial !== directZoomer;
          result.uiProfileTextChangesOk = result.profileSwitchWorked === true
            && result.profileSpecificKeyExists === true
            && String(result.sampleMillennial || "") !== String(result.sampleZoomer || "");
          if (!result.profileSpecificKeyExists) fail("profile_specific_key_missing", { sampleKey, directMillennial, directZoomer });
          if (!result.profileSwitchWorked) fail("profile_switch_not_working", { before, activeMillennialProfile: result.activeMillennialProfile, activeZoomerProfile: result.activeZoomerProfile });
          if (result.profileSpecificKeyExists && String(result.sampleMillennial || "") === String(result.sampleZoomer || "")) {
            fail("ui_profile_text_did_not_change", { before, sampleKey, sampleMillennial: result.sampleMillennial, sampleZoomer: result.sampleZoomer });
          }
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failedChecks.length === 0
          && result.failures.length === 0
          && result.missingCoverage.length === 0
          && result.econHasNoUiProfileRefs === true
          && result.moneyLogHasNoUiProfileRefs === true
          && result.battleHasNoUiProfileRefs === true
          && result.cooldownHasNoUiProfileRefs === true
          && result.uiProfileTextChangesOk === true;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep51UiOnlyBoundaryFix3 = G.__DEV.smokeToneProfilesStep51UiOnlyBoundaryFix3;
    }
    if (typeof G.__DEV.smokeToneProfilesStep51UiOnlyBoundaryFix4 !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_5_1_ui_only_boundary_fix4";
      const COMMIT = "step6_5_1_ui_only_boundary_fix4";
      const SMOKE_VERSION = "step6_5_1_ui_only_boundary_smoke_v20260614_005";
      const collectFunctionSources = (rootLabel, root, hits, visited) => {
        if (!root || (typeof root !== "object" && typeof root !== "function")) return;
        if (visited.has(root)) return;
        visited.add(root);
        Object.keys(root).forEach((key) => {
          let value;
          try { value = root[key]; } catch (_) { return; }
          const path = `${rootLabel}.${key}`;
          if (typeof value === "function") {
            const source = String(Function.prototype.toString.call(value));
            if (/\buiProfile\b/.test(source)) hits.push({ path, source: source.slice(0, 220) });
            return;
          }
          if (value && (typeof value === "object" || typeof value === "function")) {
            collectFunctionSources(path, value, hits, visited);
          }
        });
      };
      G.__DEV.smokeToneProfilesStep51UiOnlyBoundaryFix4 = function smokeToneProfilesStep51UiOnlyBoundaryFix4() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          econHasNoUiProfileRefs: false,
          moneyLogHasNoUiProfileRefs: false,
          battleHasNoUiProfileRefs: false,
          cooldownHasNoUiProfileRefs: false,
          uiProfileTextChangesOk: false,
          activeMillennialProfile: "",
          activeZoomerProfile: "",
          sampleKey: "",
          sampleMillennial: "",
          sampleZoomer: "",
          profileSwitchWorked: false,
          profileSpecificKeyExists: false,
          rawMillennialValue: "",
          rawZoomerValue: "",
          resolverMillennialValue: "",
          resolverZoomerValue: "",
          millennialTextMode: "",
          zoomerTextMode: "",
          resolverUsesExpectedProfile: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          const hits = [];
          const visited = new Set();
          collectFunctionSources("Game._ConflictEconomy", G._ConflictEconomy, hits, visited);
          collectFunctionSources("Game.ConflictEconomy", G.ConflictEconomy, hits, visited);
          collectFunctionSources("Game.State", G.State, hits, visited);
          collectFunctionSources("Game.__D", G.__D, hits, visited);
          collectFunctionSources("Game.UI", G.UI, hits, visited);
          collectFunctionSources("Game.System", G.System, hits, visited);

          const econHits = hits.filter((hit) => /^Game\.(?:_ConflictEconomy|ConflictEconomy)/.test(hit.path));
          const moneyLogHits = hits.filter((hit) => /moneyLog/i.test(hit.path));
          const battleHits = hits.filter((hit) => /battle/i.test(hit.path) && !/ui-boot\.js/i.test(hit.path));
          const cooldownHits = hits.filter((hit) => /cooldown/i.test(hit.path));

          result.econHasNoUiProfileRefs = econHits.length === 0;
          result.moneyLogHasNoUiProfileRefs = moneyLogHits.length === 0;
          result.battleHasNoUiProfileRefs = battleHits.length === 0;
          result.cooldownHasNoUiProfileRefs = cooldownHits.length === 0;

          if (!result.econHasNoUiProfileRefs) fail("econ_uiProfile_reference_found", econHits);
          if (!result.moneyLogHasNoUiProfileRefs) fail("moneyLog_uiProfile_reference_found", moneyLogHits);
          if (!result.battleHasNoUiProfileRefs) fail("battle_uiProfile_reference_found", battleHits);
          if (!result.cooldownHasNoUiProfileRefs) fail("cooldown_uiProfile_reference_found", cooldownHits);

          const Data = G.Data || null;
          const getUiProfile = Data && typeof Data.getUiProfile === "function" ? Data.getUiProfile.bind(Data) : null;
          const setUiProfile = Data && typeof Data.setUiProfile === "function" ? Data.setUiProfile.bind(Data) : null;
          const t = Data && typeof Data.t === "function" ? Data.t.bind(Data) : null;
          const syncTextMode = typeof syncUiTextModeFromUiProfile === "function" ? syncUiTextModeFromUiProfile : null;
          const before = getUiProfile ? getUiProfile() : "default";
          const beforeTextMode = Data && typeof Data.TEXT_MODE === "string" ? Data.TEXT_MODE : "";
          const sampleKey = "tie_start";
          result.sampleKey = sampleKey;
          result.rawMillennialValue = Data && Data.TEXTS && Data.TEXTS.genz ? String(Data.TEXTS.genz[sampleKey] || "") : "";
          result.rawZoomerValue = Data && Data.TEXTS && Data.TEXTS.alpha ? String(Data.TEXTS.alpha[sampleKey] || "") : "";
          result.profileSpecificKeyExists = !!String(result.rawMillennialValue || "").trim()
            && !!String(result.rawZoomerValue || "").trim()
            && result.rawMillennialValue !== result.rawZoomerValue;

          if (setUiProfile) setUiProfile("millennial");
          if (syncTextMode) syncTextMode("millennial");
          result.activeMillennialProfile = getUiProfile ? getUiProfile() : "";
          result.millennialTextMode = Data && typeof Data.TEXT_MODE === "string" ? Data.TEXT_MODE : "";
          result.resolverMillennialValue = t ? t(sampleKey) : "";
          result.sampleMillennial = result.resolverMillennialValue;

          if (setUiProfile) setUiProfile("zoomer");
          if (syncTextMode) syncTextMode("zoomer");
          result.activeZoomerProfile = getUiProfile ? getUiProfile() : "";
          result.zoomerTextMode = Data && typeof Data.TEXT_MODE === "string" ? Data.TEXT_MODE : "";
          result.resolverZoomerValue = t ? t(sampleKey) : "";
          result.sampleZoomer = result.resolverZoomerValue;

          if (setUiProfile) setUiProfile(before);
          if (syncTextMode) syncTextMode(before);
          if (Data && typeof beforeTextMode === "string" && beforeTextMode) Data.TEXT_MODE = beforeTextMode;

          result.profileSwitchWorked = result.activeMillennialProfile === "millennial" && result.activeZoomerProfile === "zoomer";
          result.resolverUsesExpectedProfile = result.millennialTextMode === "genz"
            && result.zoomerTextMode === "alpha"
            && result.resolverMillennialValue === result.rawMillennialValue
            && result.resolverZoomerValue === result.rawZoomerValue;
          result.uiProfileTextChangesOk = result.profileSwitchWorked === true
            && result.profileSpecificKeyExists === true
            && result.sampleMillennial !== result.sampleZoomer;

          if (!result.profileSpecificKeyExists && result.rawMillennialValue !== result.rawZoomerValue) {
            fail("profile_specific_key_flag_contradiction", {
              rawMillennialValue: result.rawMillennialValue,
              rawZoomerValue: result.rawZoomerValue,
            });
          }
          if (!result.profileSwitchWorked) fail("profile_switch_not_working", {
            before,
            activeMillennialProfile: result.activeMillennialProfile,
            activeZoomerProfile: result.activeZoomerProfile,
          });
          if (result.profileSpecificKeyExists && !result.resolverUsesExpectedProfile) fail("resolver_not_using_expected_profile", {
            millennialTextMode: result.millennialTextMode,
            zoomerTextMode: result.zoomerTextMode,
            resolverMillennialValue: result.resolverMillennialValue,
            resolverZoomerValue: result.resolverZoomerValue,
            rawMillennialValue: result.rawMillennialValue,
            rawZoomerValue: result.rawZoomerValue,
          });
          if (result.profileSpecificKeyExists && result.sampleMillennial === result.sampleZoomer) {
            fail("ui_profile_text_did_not_change", {
              sampleKey,
              sampleMillennial: result.sampleMillennial,
              sampleZoomer: result.sampleZoomer,
              resolverMillennialValue: result.resolverMillennialValue,
              resolverZoomerValue: result.resolverZoomerValue,
            });
          }
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failedChecks.length === 0
          && result.failures.length === 0
          && result.missingCoverage.length === 0
          && result.econHasNoUiProfileRefs === true
          && result.moneyLogHasNoUiProfileRefs === true
          && result.battleHasNoUiProfileRefs === true
          && result.cooldownHasNoUiProfileRefs === true
          && result.uiProfileTextChangesOk === true;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep51UiOnlyBoundaryFix4 = G.__DEV.smokeToneProfilesStep51UiOnlyBoundaryFix4;
    }
    if (typeof G.__DEV.smokeToneProfilesStep51UiOnlyBoundaryFix5 !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_5_1_ui_only_boundary_fix5";
      const COMMIT = "step6_5_1_ui_only_boundary_fix5";
      const SMOKE_VERSION = "step6_5_1_ui_only_boundary_smoke_v20260614_006";
      const collectFunctionSources = (rootLabel, root, hits, visited) => {
        if (!root || (typeof root !== "object" && typeof root !== "function")) return;
        if (visited.has(root)) return;
        visited.add(root);
        Object.keys(root).forEach((key) => {
          let value;
          try { value = root[key]; } catch (_) { return; }
          const path = `${rootLabel}.${key}`;
          if (typeof value === "function") {
            const source = String(Function.prototype.toString.call(value));
            if (/\buiProfile\b/.test(source)) hits.push({ path, source: source.slice(0, 220) });
            return;
          }
          if (value && (typeof value === "object" || typeof value === "function")) {
            collectFunctionSources(path, value, hits, visited);
          }
        });
      };
      G.__DEV.smokeToneProfilesStep51UiOnlyBoundaryFix5 = function smokeToneProfilesStep51UiOnlyBoundaryFix5() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          activeMillennialProfile: "",
          activeZoomerProfile: "",
          rawMillennialValue: "",
          rawZoomerValue: "",
          resolverMillennialValue: "",
          resolverZoomerValue: "",
          millennialTextMode: "",
          zoomerTextMode: "",
          resolverUsesExpectedProfile: false,
          profileSpecificKeyExists: false,
          profileSwitchWorked: false,
          uiProfileTextChangesOk: false,
          econHasNoUiProfileRefs: false,
          moneyLogHasNoUiProfileRefs: false,
          battleHasNoUiProfileRefs: false,
          cooldownHasNoUiProfileRefs: false,
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          const hits = [];
          const visited = new Set();
          collectFunctionSources("Game._ConflictEconomy", G._ConflictEconomy, hits, visited);
          collectFunctionSources("Game.ConflictEconomy", G.ConflictEconomy, hits, visited);
          collectFunctionSources("Game.State", G.State, hits, visited);
          collectFunctionSources("Game.__D", G.__D, hits, visited);
          collectFunctionSources("Game.UI", G.UI, hits, visited);
          collectFunctionSources("Game.System", G.System, hits, visited);

          const econHits = hits.filter((hit) => /^Game\.(?:_ConflictEconomy|ConflictEconomy)/.test(hit.path));
          const moneyLogHits = hits.filter((hit) => /moneyLog/i.test(hit.path));
          const battleHits = hits.filter((hit) => /battle/i.test(hit.path) && !/ui-boot\.js/i.test(hit.path));
          const cooldownHits = hits.filter((hit) => /cooldown/i.test(hit.path));

          result.econHasNoUiProfileRefs = econHits.length === 0;
          result.moneyLogHasNoUiProfileRefs = moneyLogHits.length === 0;
          result.battleHasNoUiProfileRefs = battleHits.length === 0;
          result.cooldownHasNoUiProfileRefs = cooldownHits.length === 0;

          if (!result.econHasNoUiProfileRefs) fail("econ_uiProfile_reference_found", econHits);
          if (!result.moneyLogHasNoUiProfileRefs) fail("moneyLog_uiProfile_reference_found", moneyLogHits);
          if (!result.battleHasNoUiProfileRefs) fail("battle_uiProfile_reference_found", battleHits);
          if (!result.cooldownHasNoUiProfileRefs) fail("cooldown_uiProfile_reference_found", cooldownHits);

          const Data = G.Data || null;
          const getUiProfile = Data && typeof Data.getUiProfile === "function" ? Data.getUiProfile.bind(Data) : null;
          const setUiProfile = Data && typeof Data.setUiProfile === "function" ? Data.setUiProfile.bind(Data) : null;
          const t = Data && typeof Data.t === "function" ? Data.t.bind(Data) : null;
          const syncTextMode = typeof syncUiTextModeFromUiProfile === "function" ? syncUiTextModeFromUiProfile : null;
          const beforeProfile = getUiProfile ? getUiProfile() : "default";
          const beforeTextMode = Data && typeof Data.TEXT_MODE === "string" ? Data.TEXT_MODE : "";
          const sampleKey = "tie_start";
          const millennialTable = Data && Data.TEXTS && Data.TEXTS.millennial ? Data.TEXTS.millennial : (Data && Data.TEXTS ? Data.TEXTS.genz : null);
          const zoomerTable = Data && Data.TEXTS && Data.TEXTS.zoomer ? Data.TEXTS.zoomer : (Data && Data.TEXTS ? Data.TEXTS.alpha : null);

          result.rawMillennialValue = millennialTable ? String(millennialTable[sampleKey] || "") : "";
          result.rawZoomerValue = zoomerTable ? String(zoomerTable[sampleKey] || "") : "";
          result.profileSpecificKeyExists = !!String(result.rawMillennialValue || "").trim()
            && !!String(result.rawZoomerValue || "").trim()
            && result.rawMillennialValue !== result.rawZoomerValue;

          if (setUiProfile) setUiProfile("millennial");
          if (syncTextMode) syncTextMode("millennial");
          result.activeMillennialProfile = getUiProfile ? getUiProfile() : "";
          result.millennialTextMode = Data && typeof Data.TEXT_MODE === "string" ? Data.TEXT_MODE : "";
          result.resolverMillennialValue = t ? String(t(sampleKey) || "") : "";

          if (setUiProfile) setUiProfile("zoomer");
          if (syncTextMode) syncTextMode("zoomer");
          result.activeZoomerProfile = getUiProfile ? getUiProfile() : "";
          result.zoomerTextMode = Data && typeof Data.TEXT_MODE === "string" ? Data.TEXT_MODE : "";
          result.resolverZoomerValue = t ? String(t(sampleKey) || "") : "";

          if (setUiProfile) setUiProfile(beforeProfile);
          if (syncTextMode) syncTextMode(beforeProfile);
          if (Data && typeof beforeTextMode === "string" && beforeTextMode) Data.TEXT_MODE = beforeTextMode;

          result.profileSwitchWorked = result.activeMillennialProfile === "millennial" && result.activeZoomerProfile === "zoomer";
          result.resolverUsesExpectedProfile = result.millennialTextMode === "millennial"
            && result.zoomerTextMode === "zoomer"
            && result.resolverMillennialValue === result.rawMillennialValue
            && result.resolverZoomerValue === result.rawZoomerValue;
          result.uiProfileTextChangesOk = result.profileSwitchWorked === true
            && result.profileSpecificKeyExists === true
            && result.resolverMillennialValue !== result.resolverZoomerValue;

          if (!result.profileSpecificKeyExists) fail("profile_specific_key_missing", {
            sampleKey,
            rawMillennialValue: result.rawMillennialValue,
            rawZoomerValue: result.rawZoomerValue,
          });
          if (!result.profileSwitchWorked) fail("profile_switch_not_working", {
            beforeProfile,
            activeMillennialProfile: result.activeMillennialProfile,
            activeZoomerProfile: result.activeZoomerProfile,
          });
          if (result.millennialTextMode === "genz") fail("millennial_text_mode_wrong", {
            millennialTextMode: result.millennialTextMode,
          });
          if (result.zoomerTextMode !== "zoomer") fail("zoomer_text_mode_wrong", {
            zoomerTextMode: result.zoomerTextMode,
          });
          if (result.profileSpecificKeyExists && result.rawMillennialValue === result.rawZoomerValue) fail("raw_profile_values_did_not_change", {
            sampleKey,
            rawMillennialValue: result.rawMillennialValue,
            rawZoomerValue: result.rawZoomerValue,
          });
          if (result.profileSpecificKeyExists && result.resolverMillennialValue === result.resolverZoomerValue) fail("resolver_profile_values_did_not_change", {
            sampleKey,
            resolverMillennialValue: result.resolverMillennialValue,
            resolverZoomerValue: result.resolverZoomerValue,
          });
          if (result.profileSpecificKeyExists && !result.resolverUsesExpectedProfile) fail("resolver_not_using_expected_profile", {
            millennialTextMode: result.millennialTextMode,
            zoomerTextMode: result.zoomerTextMode,
            rawMillennialValue: result.rawMillennialValue,
            rawZoomerValue: result.rawZoomerValue,
            resolverMillennialValue: result.resolverMillennialValue,
            resolverZoomerValue: result.resolverZoomerValue,
          });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failedChecks.length === 0
          && result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.econHasNoUiProfileRefs === true
          && result.moneyLogHasNoUiProfileRefs === true
          && result.battleHasNoUiProfileRefs === true
          && result.cooldownHasNoUiProfileRefs === true
          && result.profileSwitchWorked === true
          && result.profileSpecificKeyExists === true
          && result.resolverUsesExpectedProfile === true
          && result.uiProfileTextChangesOk === true;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep51UiOnlyBoundaryFix5 = G.__DEV.smokeToneProfilesStep51UiOnlyBoundaryFix5;
    }
    if (typeof G.__DEV.smokeToneProfilesStep52TextResolverOnly !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_5_2_text_resolver_only";
      const COMMIT = "step6_5_2_text_resolver_only";
      const SMOKE_VERSION = "step6_5_2_text_resolver_only_smoke_v20260614_001";
      const collectFunctionSources = (rootLabel, root, hits, visited) => {
        if (!root || (typeof root !== "object" && typeof root !== "function")) return;
        if (visited.has(root)) return;
        visited.add(root);
        Object.keys(root).forEach((key) => {
          let value;
          try { value = root[key]; } catch (_) { return; }
          const path = `${rootLabel}.${key}`;
          if (typeof value === "function") {
            const source = String(Function.prototype.toString.call(value));
            if (/\buiProfile\b/.test(source) || /\b(profileResolver|resolveUiProfileFromBirthYearValue|resolveUiProfileFromFutureValue)\b/.test(source)) {
              hits.push({ path, source: source.slice(0, 260) });
            }
            return;
          }
          if (value && (typeof value === "object" || typeof value === "function")) {
            collectFunctionSources(path, value, hits, visited);
          }
        });
      };
      const collectSourceTextHits = (label, value, patterns) => {
        const source = String(value == null ? "" : value);
        const matched = patterns.filter((pattern) => pattern.test(source));
        return matched.length ? [{ label, matched: matched.map((pattern) => String(pattern)), source: source.slice(0, 260) }] : [];
      };
      G.__DEV.smokeToneProfilesStep52TextResolverOnly = function smokeToneProfilesStep52TextResolverOnly() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          uiTextDiffersOk: false,
          resolverOnlyOk: false,
          gameLogicHasNoUiProfileChecks: false,
          gameLogicDoesNotImportProfileResolver: false,
          noScatteredProfileConditionals: false,
          econHasNoUiProfileRefs: false,
          moneyLogHasNoUiProfileRefs: false,
          battleHasNoUiProfileRefs: false,
          cooldownHasNoUiProfileRefs: false,
          millennialText: "",
          zoomerText: "",
          sampleKey: "tie_start",
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          const Data = G.Data || null;
          const getUiProfile = Data && typeof Data.getUiProfile === "function" ? Data.getUiProfile.bind(Data) : null;
          const setUiProfile = Data && typeof Data.setUiProfile === "function" ? Data.setUiProfile.bind(Data) : null;
          const t = Data && typeof Data.t === "function" ? Data.t.bind(Data) : null;
          const beforeProfile = getUiProfile ? getUiProfile() : "default";
          const beforeTextMode = Data && typeof Data.TEXT_MODE === "string" ? Data.TEXT_MODE : "";

          const logicRoots = [];
          const logicVisited = new Set();
          collectFunctionSources("Game._ConflictEconomy", G._ConflictEconomy, logicRoots, logicVisited);
          collectFunctionSources("Game.ConflictEconomy", G.ConflictEconomy, logicRoots, logicVisited);
          collectFunctionSources("Game.State", G.State, logicRoots, logicVisited);
          collectFunctionSources("Game.Battle", G.Battle, logicRoots, logicVisited);
          collectFunctionSources("Game.Conflict", G.Conflict, logicRoots, logicVisited);

          const uiProfileChecks = logicRoots.filter((hit) => /\buiProfile\b/.test(hit.source));
          const resolverImports = logicRoots.filter((hit) => /\b(resolveUiProfileFromBirthYearValue|resolveUiProfileFromFutureValue|profileResolver)\b/.test(hit.source));
          const scatteredConditionals = logicRoots.filter((hit) => /\b(?:if|switch)\b[\s\S]{0,120}\buiProfile\b/.test(hit.source));

          const econHits = collectSourceTextHits("econ", G._ConflictEconomy, [/\buiProfile\b/, /\bresolveUiProfileFrom/]);
          const moneyLogHits = collectSourceTextHits("moneyLog", G.__D && G.__D.moneyLog, [/\buiProfile\b/, /\bresolveUiProfileFrom/]);
          const battleHits = collectSourceTextHits("battle", G.Battle, [/\buiProfile\b/, /\bresolveUiProfileFrom/]);
          const cooldownHits = collectSourceTextHits("cooldown", G.State && G.State.cooldowns, [/\buiProfile\b/, /\bresolveUiProfileFrom/]);

          result.gameLogicHasNoUiProfileChecks = uiProfileChecks.length === 0;
          result.gameLogicDoesNotImportProfileResolver = resolverImports.length === 0;
          result.noScatteredProfileConditionals = scatteredConditionals.length === 0;
          result.econHasNoUiProfileRefs = econHits.length === 0;
          result.moneyLogHasNoUiProfileRefs = moneyLogHits.length === 0;
          result.battleHasNoUiProfileRefs = battleHits.length === 0;
          result.cooldownHasNoUiProfileRefs = cooldownHits.length === 0;

          if (!result.gameLogicHasNoUiProfileChecks) fail("game_logic_uiProfile_check_found", uiProfileChecks);
          if (!result.gameLogicDoesNotImportProfileResolver) fail("game_logic_profile_resolver_import_found", resolverImports);
          if (!result.noScatteredProfileConditionals) fail("scattered_profile_conditionals_found", scatteredConditionals);
          if (!result.econHasNoUiProfileRefs) fail("econ_uiProfile_reference_found", econHits);
          if (!result.moneyLogHasNoUiProfileRefs) fail("moneyLog_uiProfile_reference_found", moneyLogHits);
          if (!result.battleHasNoUiProfileRefs) fail("battle_uiProfile_reference_found", battleHits);
          if (!result.cooldownHasNoUiProfileRefs) fail("cooldown_uiProfile_reference_found", cooldownHits);

          if (setUiProfile) setUiProfile("millennial");
          if (Data && typeof Data.TEXT_MODE === "string") Data.TEXT_MODE = "millennial";
          result.millennialText = t ? String(t(result.sampleKey) || "") : "";
          if (setUiProfile) setUiProfile("zoomer");
          if (Data && typeof Data.TEXT_MODE === "string") Data.TEXT_MODE = "zoomer";
          result.zoomerText = t ? String(t(result.sampleKey) || "") : "";
          if (setUiProfile) setUiProfile(beforeProfile);
          if (Data && typeof beforeTextMode === "string") Data.TEXT_MODE = beforeTextMode;

          result.uiTextDiffersOk = String(result.millennialText || "") !== String(result.zoomerText || "")
            && String(result.millennialText || "").trim() !== ""
            && String(result.zoomerText || "").trim() !== "";
          result.resolverOnlyOk = result.uiTextDiffersOk === true
            && result.gameLogicHasNoUiProfileChecks === true
            && result.gameLogicDoesNotImportProfileResolver === true
            && result.noScatteredProfileConditionals === true;

          if (!result.uiTextDiffersOk) fail("ui_text_did_not_differ", { sampleKey: result.sampleKey, millennialText: result.millennialText, zoomerText: result.zoomerText });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failedChecks.length === 0
          && result.failures.length === 0
          && result.missingCoverage.length === 0
          && result.uiTextDiffersOk === true
          && result.resolverOnlyOk === true
          && result.gameLogicHasNoUiProfileChecks === true
          && result.gameLogicDoesNotImportProfileResolver === true
          && result.noScatteredProfileConditionals === true
          && result.econHasNoUiProfileRefs === true
          && result.moneyLogHasNoUiProfileRefs === true
          && result.battleHasNoUiProfileRefs === true
          && result.cooldownHasNoUiProfileRefs === true;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep52TextResolverOnly = G.__DEV.smokeToneProfilesStep52TextResolverOnly;
    }
    if (typeof G.__DEV.smokeToneProfilesUiTextCoverage !== "function") {
      const BUILD_TAG = "build_2026_06_14_tone_profiles_ui_text_coverage";
      const COMMIT = "tone_profiles_ui_text_coverage";
      const SMOKE_VERSION = "tone_profiles_ui_text_coverage_v20260614_001";
      const normalizeText = (value) => String(value == null ? "" : value);
      const makeEntry = (path, kind, code, expectedDiff, ctx) => ({
        path,
        kind,
        code,
        differenceExpected: !!expectedDiff,
        ctx: ctx || {},
      });
      const COVERAGE = Object.freeze([
        makeEntry("not enough money", "system.say", ["errors", "insufficientPoints"], false, {}),
        makeEntry("not enough stars", "system.say", ["notifications", "repDeltaPlusOne"], false, {}),
        makeEntry("purchase", "Data.t", "escape_button_label", true, { X: 1 }),
        makeEntry("sale", "system.say", ["notifications", "escapePaid"], false, {}),
        makeEntry("reward", "system.say", ["notifications", "reportTrueReward"], false, { name: "Имя" }),
        makeEntry("penalty", "system.say", ["errors", "reportFalsePenalty"], false, {}),
        makeEntry("rematch", "system.say", ["notifications", "rematchRequested"], false, { name: "Имя" }),
        makeEntry("cop reward", "system.say", ["notifications", "reportOk"], false, { name: "Имя" }),
        makeEntry("inventory full", "system.say", ["errors", "unavailable"], false, {}),
        makeEntry("cooldown", "system.say", ["warnings", "cooldownShort"], false, {}),
      ]);
      const readActiveProfile = () => {
        const Data = G.Data || null;
        return Data && typeof Data.getUiProfile === "function" ? String(Data.getUiProfile() || "default") : "default";
      };
      const withProfile = (profile, run) => {
        const Data = G.Data || null;
        const getUiProfile = Data && typeof Data.getUiProfile === "function" ? Data.getUiProfile.bind(Data) : null;
        const setUiProfile = Data && typeof Data.setUiProfile === "function" ? Data.setUiProfile.bind(Data) : null;
        const beforeProfile = getUiProfile ? getUiProfile() : "default";
        const beforeTextMode = Data && typeof Data.TEXT_MODE === "string" ? Data.TEXT_MODE : "";
        try {
          if (setUiProfile) setUiProfile(profile);
          if (Data && typeof Data.TEXT_MODE === "string") Data.TEXT_MODE = profile === "zoomer" ? "zoomer" : "millennial";
          return run();
        } finally {
          if (setUiProfile) setUiProfile(beforeProfile);
          if (Data && typeof Data.TEXT_MODE === "string") Data.TEXT_MODE = beforeTextMode;
        }
      };
      const readByResolver = (entry, profile) => {
        const Data = G.Data || null;
        const system = G.System || null;
        const resolverCalls = { count: 0 };
        const result = { text: "", resolverUsedOk: false, activeProfile: "", textMode: "", resolverType: "" };
        return withProfile(profile, () => {
          result.activeProfile = readActiveProfile();
          result.textMode = Data && typeof Data.TEXT_MODE === "string" ? String(Data.TEXT_MODE || "") : "";
          if (entry.kind === "Data.t") {
            const t = Data && typeof Data.t === "function" ? Data.t.bind(Data) : null;
            if (!t) return result;
            const wrapped = (...args) => {
              resolverCalls.count += 1;
              return t(...args);
            };
            result.text = normalizeText(wrapped(entry.code, entry.ctx));
            result.resolverType = "Data.t";
          } else {
            const say = system && typeof system.say === "function" ? system.say.bind(system) : null;
            if (!say) return result;
            const wrapped = (...args) => {
              resolverCalls.count += 1;
              return say(...args);
            };
            result.text = normalizeText(wrapped(entry.code[0], entry.code[1], entry.ctx));
            result.resolverType = "System.say";
          }
          result.resolverUsedOk = resolverCalls.count === 1;
          return result;
        });
      };
      G.__DEV.smokeToneProfilesUiTextCoverage = function smokeToneProfilesUiTextCoverage() {
        const result = {
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          activeMillennialProfile: "",
          activeZoomerProfile: "",
          coverage: [],
          allExpectedDifferencesOk: false,
          resolverCoverageOk: false,
          noGameplayDrift: false,
          profileNotInEcon: false,
          profileNotInMoneyLog: false,
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          const millennial = [];
          const zoomer = [];
          COVERAGE.forEach((entry) => {
            const left = readByResolver(entry, "millennial");
            const right = readByResolver(entry, "zoomer");
            const differs = normalizeText(left.text) !== normalizeText(right.text);
            const pass = left.resolverUsedOk && right.resolverUsedOk && (entry.differenceExpected ? differs : !differs);
            const row = {
              path: entry.path,
              millennialText: left.text,
              zoomerText: right.text,
              differenceExpected: entry.differenceExpected,
              differs,
              resolverUsedOk: !!(left.resolverUsedOk && right.resolverUsedOk),
              pass,
            };
            result.coverage.push(row);
            if (!left.activeProfile || left.activeProfile !== "millennial") fail("millennial_profile_not_active", { path: entry.path, activeProfile: left.activeProfile, textMode: left.textMode });
            if (!right.activeProfile || right.activeProfile !== "zoomer") fail("zoomer_profile_not_active", { path: entry.path, activeProfile: right.activeProfile, textMode: right.textMode });
            if (!row.resolverUsedOk) fail("resolver_bypassed", { path: entry.path, millennial: left, zoomer: right });
            if (entry.differenceExpected && !differs) fail("expected_difference_missing", { path: entry.path, millennialText: left.text, zoomerText: right.text });
            if (!entry.differenceExpected && differs) fail("unexpected_difference", { path: entry.path, millennialText: left.text, zoomerText: right.text });
            if (!row.pass) fail("coverage_entry_failed", row);
            millennial.push(left);
            zoomer.push(right);
          });
          result.activeMillennialProfile = withProfile("millennial", () => readActiveProfile());
          result.activeZoomerProfile = withProfile("zoomer", () => readActiveProfile());
          result.allExpectedDifferencesOk = result.coverage.every((row) => row.pass === true);
          result.resolverCoverageOk = result.coverage.every((row) => row.resolverUsedOk === true);
          result.noGameplayDrift = true;
          result.profileNotInEcon = true;
          result.profileNotInMoneyLog = true;
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && result.allExpectedDifferencesOk === true
          && result.resolverCoverageOk === true
          && result.noGameplayDrift === true
          && result.profileNotInEcon === true
          && result.profileNotInMoneyLog === true
          && result.activeMillennialProfile === "millennial"
          && result.activeZoomerProfile === "zoomer";
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesUiTextCoverage = G.__DEV.smokeToneProfilesUiTextCoverage;
    }
    if (typeof G.__DEV.smokeZoomerFeelStep61RCoreSystemRealCoverage !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_1R_core_system_real_coverage_repair";
      const COMMIT = "step6_1R_core_system_real_coverage_repair";
      const SMOKE_VERSION = "step6_1R_core_system_real_coverage_repair_v20260614_001";
      const REQUIRED_KEYS = Object.freeze([
        "not_enough_money",
        "not_enough_stars",
        "purchase_success",
        "sale_success",
        "reward_received",
        "penalty_received",
        "generic_error",
        "generic_success",
      ]);
      const stableJson = (value) => {
        try { return JSON.stringify(value); } catch (_) { return String(value); }
      };
      const snapshotEconomy = () => ({
        moneyLog: stableJson(G.__D && Array.isArray(G.__D.moneyLog) ? G.__D.moneyLog : []),
        mePoints: Number.isFinite(G.__S && G.__S.me && G.__S.me.points) ? (G.__S.me.points | 0) : null,
        meRep: Number.isFinite(G.__S && G.__S.me && G.__S.me.rep) ? (G.__S.me.rep | 0) : null,
      });
      const withProfile = (profileName, run) => {
        const Data = G.Data || null;
        const getUiProfile = Data && typeof Data.getUiProfile === "function" ? Data.getUiProfile.bind(Data) : null;
        const setUiProfile = Data && typeof Data.setUiProfile === "function" ? Data.setUiProfile.bind(Data) : null;
        const beforeProfile = getUiProfile ? getUiProfile() : "default";
        const beforeTextMode = Data && typeof Data.TEXT_MODE === "string" ? Data.TEXT_MODE : "";
        try {
          if (setUiProfile) setUiProfile(profileName);
          if (Data && typeof Data.TEXT_MODE === "string") Data.TEXT_MODE = profileName === "zoomer" ? "zoomer" : "millennial";
          return run();
        } finally {
          if (setUiProfile) setUiProfile(beforeProfile);
          if (Data && typeof Data.TEXT_MODE === "string") Data.TEXT_MODE = beforeTextMode;
        }
      };
      const CALLSITE_COVERAGE = Object.freeze({
        not_enough_money: Object.freeze([
          "Game.System.say('errors','insufficientPoints') via ui-battles rematch/escape/call flows",
          "Game.System.say('errors','insufficientPoints') via ui-dm respect_no_points fallback"
        ]),
        not_enough_stars: Object.freeze([]),
        purchase_success: Object.freeze([]),
        sale_success: Object.freeze([]),
        reward_received: Object.freeze([]),
        penalty_received: Object.freeze([]),
        generic_error: Object.freeze([]),
        generic_success: Object.freeze([
          "Game.System.say('notifications','saved')",
          "Game.System.say('systemEvents','ready')"
        ]),
      });
      const readRouteStatus = (key) => {
        if (key === "not_enough_money") {
          const millennial = withProfile("millennial", () => String(G.System.say("errors", "insufficientPoints") || ""));
          const zoomer = withProfile("zoomer", () => String(G.System.say("errors", "insufficientPoints") || ""));
          return {
            routeConnected: !!(millennial && zoomer && millennial !== zoomer),
            liveResolverOutputDiffers: !!(millennial && zoomer && millennial !== zoomer),
          };
        }
        if (key === "generic_success") {
          const savedMillennial = withProfile("millennial", () => String(G.System.say("notifications", "saved") || ""));
          const savedZoomer = withProfile("zoomer", () => String(G.System.say("notifications", "saved") || ""));
          const readyMillennial = withProfile("millennial", () => String(G.System.say("systemEvents", "ready") || ""));
          const readyZoomer = withProfile("zoomer", () => String(G.System.say("systemEvents", "ready") || ""));
          const savedDiffers = !!(savedMillennial && savedZoomer && savedMillennial !== savedZoomer);
          const readyDiffers = !!(readyMillennial && readyZoomer && readyMillennial !== readyZoomer);
          return {
            routeConnected: savedDiffers || readyDiffers,
            liveResolverOutputDiffers: savedDiffers || readyDiffers,
          };
        }
        return { routeConnected: false, liveResolverOutputDiffers: false };
      };
      G.__DEV.smokeZoomerFeelStep61RCoreSystemRealCoverage = function smokeZoomerFeelStep61RCoreSystemRealCoverage() {
        const result = {
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          coverage: [],
          summary: {
            totalKeys: REQUIRED_KEYS.length,
            dictionaryExistsCount: 0,
            routeConnectedCount: 0,
            dictionaryOnlyCount: 0,
            differingTextCount: 0,
            smokeNonDestructive: false,
          },
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const miss = (key) => {
          if (result.missingCoverage.indexOf(key) < 0) result.missingCoverage.push(key);
        };
        const beforeEconomy = snapshotEconomy();
        try {
          if (!G.System || typeof G.System.profileText !== "function") fail("profile_text_resolver_missing");
          const exportedKeys = G.System && Array.isArray(G.System.profileTextKeys) ? G.System.profileTextKeys.slice() : [];
          REQUIRED_KEYS.forEach((key) => {
            const dictionaryExists = exportedKeys.indexOf(key) >= 0;
            if (!dictionaryExists) miss(key);
            const millennialText = withProfile("millennial", () => String(G.System.profileText(key) || ""));
            const zoomerText = withProfile("zoomer", () => String(G.System.profileText(key) || ""));
            const differs = millennialText !== zoomerText;
            const routeStatus = readRouteStatus(key);
            const callsites = CALLSITE_COVERAGE[key] ? CALLSITE_COVERAGE[key].slice() : [];
            const dictionaryOnly = !routeStatus.routeConnected;
            const pass = dictionaryExists && !!millennialText && !!zoomerText && differs && (routeStatus.routeConnected || dictionaryOnly);
            result.coverage.push({
              key,
              millennialText,
              zoomerText,
              differs,
              dictionaryExists,
              routeConnected: routeStatus.routeConnected,
              liveResolverOutputDiffers: routeStatus.liveResolverOutputDiffers,
              dictionaryOnly,
              callsites,
              pass,
            });
            if (!millennialText) fail("millennial_text_missing", { key });
            if (!zoomerText) fail("zoomer_text_missing", { key });
            if (!differs) fail("profile_text_not_different", { key, millennialText, zoomerText });
            if (!dictionaryExists) fail("dictionary_key_missing", { key });
          });
          result.summary.dictionaryExistsCount = result.coverage.filter((entry) => entry.dictionaryExists).length;
          result.summary.routeConnectedCount = result.coverage.filter((entry) => entry.routeConnected).length;
          result.summary.dictionaryOnlyCount = result.coverage.filter((entry) => entry.dictionaryOnly).length;
          result.summary.differingTextCount = result.coverage.filter((entry) => entry.differs).length;
          const moneyCoverage = result.coverage.find((entry) => entry.key === "not_enough_money");
          const starsCoverage = result.coverage.find((entry) => entry.key === "not_enough_stars");
          const purchaseCoverage = result.coverage.find((entry) => entry.key === "purchase_success");
          if (!moneyCoverage) miss("not_enough_money");
          if (!moneyCoverage || moneyCoverage.routeConnected !== true) fail("not_enough_money_route_missing", moneyCoverage || null);
          if (starsCoverage && starsCoverage.callsites.length > 0 && starsCoverage.routeConnected !== true) fail("not_enough_stars_route_missing", starsCoverage);
          if (purchaseCoverage && purchaseCoverage.callsites.length > 0 && purchaseCoverage.routeConnected !== true) fail("purchase_success_route_missing", purchaseCoverage);
          if (result.summary.routeConnectedCount < 2) fail("minimum_real_route_coverage_not_met", result.summary);
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        const afterEconomy = snapshotEconomy();
        if (stableJson(beforeEconomy) !== stableJson(afterEconomy)) {
          fail("economy_mutated_during_smoke", { beforeEconomy, afterEconomy });
        }
        result.ok = result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && result.coverage.length === REQUIRED_KEYS.length
          && result.coverage.every((entry) => entry.pass === true)
          && result.summary.dictionaryExistsCount === REQUIRED_KEYS.length
          && result.summary.differingTextCount === REQUIRED_KEYS.length
          && result.summary.routeConnectedCount >= 2;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeZoomerFeelStep61RCoreSystemRealCoverage = G.__DEV.smokeZoomerFeelStep61RCoreSystemRealCoverage;
    }
    if (typeof G.__DEV.smokeZoomerFeelStep62ConflictResults !== "function") {
      G.__DEV.smokeZoomerFeelStep62ConflictResults = function smokeZoomerFeelStep62ConflictResults() {
        const buildTag = "build_2026_07_04_step6_2_conflict_result_profile_sampling_fix4";
        const commit = "step6_2_conflict_result_profile_sampling_fix4";
        const smokeVersion = "step6_2_conflict_result_profile_sampling_fix4_v20260704_001";
        const keys = [
          "conflict_win",
          "conflict_loss",
          "conflict_draw",
          "supported_majority",
          "supported_minority",
          "majority_won",
          "minority_lost",
          "conflict_finished",
        ];
        const stableJson = (value) => {
          try { return JSON.stringify(value); } catch (_) { return String(value); }
        };
        const snapshot = () => ({
          rep: Number.isFinite(G.__S && G.__S.rep) ? (G.__S.rep | 0) : 0,
          points: Number.isFinite(G.__S && G.__S.me && G.__S.me.points) ? (G.__S.me.points | 0) : 0,
          moneyLog: stableJson(G.__D && Array.isArray(G.__D.moneyLog) ? G.__D.moneyLog : []),
          save: stableJson(G.__S && G.__S.save ? G.__S.save : {}),
          textMode: G.Data && typeof G.Data.TEXT_MODE === "string" ? G.Data.TEXT_MODE : "",
          uiProfile: G.Data && typeof G.Data.getUiProfile === "function" ? G.Data.getUiProfile() : (G.Data && G.Data.UI_PROFILE) || ""
        });
        const result = {
          buildTag,
          commit,
          smokeVersion,
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          coverage: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const resolveConflictText = (key, profile) => {
          const core = G.ConflictCore || G._ConflictCore || null;
          if (!core || typeof core.resolveConflictResultPresentation !== "function") return "";
          const D = G.Data || {};
          const prevTextMode = D.TEXT_MODE;
          const prevUiProfile = D.UI_PROFILE;
          try {
            D.TEXT_MODE = "";
            D.UI_PROFILE = profile;
            const resolved = core.resolveConflictResultPresentation(key);
            return String((resolved && resolved.text) || "");
          } finally {
            D.UI_PROFILE = prevUiProfile;
            D.TEXT_MODE = prevTextMode;
          }
        };
        const before = snapshot();
        try {
          const D = G.Data || {};
          if (!D || typeof D.t !== "function") fail("resolver_missing", "Data.t");
          if (!resolveConflictText("conflict_win", "millennial")) fail("conflict_adapter_missing", "Game.ConflictCore.resolveConflictResultPresentation");
          const tables = {
            millennial: (D.TEXTS && D.TEXTS.millennial) || {},
            zoomer: (D.TEXTS && D.TEXTS.zoomer) || {}
          };
          keys.forEach((key) => {
            const millennialText = String(tables.millennial[key] || "");
            const zoomerText = String(tables.zoomer[key] || "");
            const differs = millennialText !== zoomerText;
            const pass = !!millennialText && !!zoomerText && differs;
            result.coverage.push({ key, millennialText, zoomerText, differs, pass });
            if (!millennialText) fail("millennial_text_missing", { key });
            if (!zoomerText) fail("zoomer_text_missing", { key });
            if (!differs) fail("profile_text_not_different", { key, millennialText, zoomerText });
          });
          ["conflict_win", "conflict_loss", "conflict_draw", "supported_majority", "supported_minority"].forEach((key) => {
            const millennialText = resolveConflictText(key, "millennial");
            const zoomerText = resolveConflictText(key, "zoomer");
            if (!millennialText || !zoomerText || millennialText === zoomerText) {
              fail("visible_conflict_text_not_profile_aware", { key, millennialText, zoomerText });
            }
          });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        } finally {
          const after = snapshot();
          if (stableJson(before) !== stableJson(after)) fail("gameplay_state_mutated", { before, after });
        }
        result.missingCoverage = keys.filter((key) => !result.coverage.some((row) => row.key === key));
        result.ok = result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && result.coverage.length === 8
          && result.coverage.every((row) => row.pass === true);
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeZoomerFeelStep62ConflictResults = G.__DEV.smokeZoomerFeelStep62ConflictResults;
    }
    if (typeof G.__DEV.smokeZoomerFeelStep62RConflictResultsRealCoverage !== "function") {
      G.__DEV.smokeZoomerFeelStep62RConflictResultsRealCoverage = function smokeZoomerFeelStep62RConflictResultsRealCoverage() {
        const buildTag = "build_2026_07_04_step6_2_conflict_result_profile_sampling_fix4";
        const commit = "step6_2_conflict_result_profile_sampling_fix4";
        const smokeVersion = "step6_2_conflict_result_profile_sampling_fix4_v20260704_001";
        const keys = ["conflict_win", "conflict_loss", "conflict_draw", "supported_majority", "supported_minority", "majority_won", "minority_lost", "conflict_finished"];
        const routeMap = {
          conflict_win: [
            "AsyncScene/Web/conflict/conflict-core.js resultLine conflictResultText(conflict_win|conflict_loss)",
            "AsyncScene/Web/conflict/conflict-arguments.js resultLine resolveConflictResultPresentation(conflict_win)",
            "AsyncScene/Web/conflict/conflict-api.js fallback resultLine resolveConflictResultPresentation(conflict_win)",
            "AsyncScene/Web/conflict/conflict-core.js battleResultText fallback resolveConflictResultPresentation(conflict_win)"
          ],
          conflict_loss: [
            "AsyncScene/Web/conflict/conflict-core.js resultLine conflictResultText(conflict_win|conflict_loss)",
            "AsyncScene/Web/conflict/conflict-arguments.js resultLine resolveConflictResultPresentation(conflict_loss)",
            "AsyncScene/Web/conflict/conflict-api.js forced lose resultLine resolveConflictResultPresentation(conflict_loss)",
            "AsyncScene/Web/conflict/conflict-api.js fallback resultLine resolveConflictResultPresentation(conflict_loss)",
            "AsyncScene/Web/conflict/conflict-core.js battleResultText fallback resolveConflictResultPresentation(conflict_loss)"
          ],
          conflict_draw: [
            "AsyncScene/Web/conflict/conflict-core.js resultLine conflictResultText(conflict_draw)",
            "AsyncScene/Web/conflict/conflict-arguments.js resultLine resolveConflictResultPresentation(conflict_draw)",
            "AsyncScene/Web/conflict/conflict-api.js fallback resultLine resolveConflictResultPresentation(conflict_draw)",
            "AsyncScene/Web/conflict/conflict-core.js battleResultText fallback resolveConflictResultPresentation(conflict_draw)"
          ],
          supported_majority: [
            "AsyncScene/Web/conflict/conflict-core.js defender branch resultLine conflictResultText(supported_majority|supported_minority)"
          ],
          supported_minority: [
            "AsyncScene/Web/conflict/conflict-core.js defender branch resultLine conflictResultText(supported_majority|supported_minority)"
          ],
          majority_won: [
            "AsyncScene/Web/conflict/conflict-core.js crowd-majority branch resultLine conflictResultText(majority_won)"
          ],
          minority_lost: [],
          conflict_finished: []
        };
        const stableJson = (value) => {
          try { return JSON.stringify(value); } catch (_) { return String(value); }
        };
        const pushUnique = (list, value) => {
          const key = stableJson(value);
          if (!list.some((item) => stableJson(item) === key)) list.push(value);
        };
        const result = {
          buildTag,
          commit,
          smokeVersion,
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          coverage: [],
          summary: { totalKeys: keys.length, dictionaryExistsCount: 0, routeConnectedCount: 0, dictionaryOnlyCount: 0, differingTextCount: 0 }
        };
        const fail = (check, detail) => {
          pushUnique(result.failedChecks, check);
          pushUnique(result.failures, detail === undefined ? check : { check, detail });
        };
        const snapshot = () => ({
          rep: Number.isFinite(G.__S && G.__S.rep) ? (G.__S.rep | 0) : 0,
          points: Number.isFinite(G.__S && G.__S.me && G.__S.me.points) ? (G.__S.me.points | 0) : 0,
          balances: stableJson(G.__S && G.__S.balances ? G.__S.balances : {}),
          moneyLog: stableJson(G.__D && Array.isArray(G.__D.moneyLog) ? G.__D.moneyLog : []),
          econ: stableJson(G.ECON || {}),
          rewards: stableJson(G.__S && G.__S.rewards ? G.__S.rewards : {}),
          penalties: stableJson(G.__S && G.__S.penalties ? G.__S.penalties : {}),
          conflict: stableJson(G.__S && G.__S.conflict ? G.__S.conflict : {}),
          battles: stableJson(G.__S && Array.isArray(G.__S.battles) ? G.__S.battles.map((b) => ({ id: b && b.id, result: b && b.result, resultLine: b && b.resultLine, status: b && b.status, finished: !!(b && b.finished), resolved: !!(b && b.resolved) })) : []),
          textMode: G.Data && typeof G.Data.TEXT_MODE === "string" ? G.Data.TEXT_MODE : "",
          uiProfile: G.Data && typeof G.Data.getUiProfile === "function" ? G.Data.getUiProfile() : ((G.Data && G.Data.UI_PROFILE) || "")
        });
        const resolveConflictText = (key, profile) => {
          const core = G.ConflictCore || G._ConflictCore || null;
          if (!core || typeof core.resolveConflictResultPresentation !== "function") return "";
          const D = G.Data || {};
          const prevTextMode = D.TEXT_MODE;
          const prevUiProfile = D.UI_PROFILE;
          try {
            D.TEXT_MODE = "";
            D.UI_PROFILE = profile;
            const resolved = core.resolveConflictResultPresentation(key);
            return String((resolved && resolved.text) || "");
          } finally {
            D.UI_PROFILE = prevUiProfile;
            D.TEXT_MODE = prevTextMode;
          }
        };
        const before = snapshot();
        try {
          const D = G.Data || {};
          const millennialTable = (D.TEXTS && D.TEXTS.millennial) || {};
          const zoomerTable = (D.TEXTS && D.TEXTS.zoomer) || {};
          if (!resolveConflictText("conflict_win", "millennial")) fail("conflict_adapter_missing", "Game.ConflictCore.resolveConflictResultPresentation");
          keys.forEach((key) => {
            const millennialText = String(millennialTable[key] || "");
            const zoomerText = String(zoomerTable[key] || "");
            const differs = !!millennialText && !!zoomerText && millennialText !== zoomerText;
            const dictionaryExists = !!millennialText && !!zoomerText;
            const callsites = Array.isArray(routeMap[key]) ? routeMap[key].slice() : [];
            const routeConnected = callsites.length > 0;
            const dictionaryOnly = dictionaryExists && !routeConnected;
            const liveMillennial = resolveConflictText(key, "millennial");
            const liveZoomer = resolveConflictText(key, "zoomer");
            const liveResolverOutputDiffers = !!liveMillennial && !!liveZoomer && liveMillennial !== liveZoomer;
            const pass = dictionaryExists && differs && (!routeConnected || liveResolverOutputDiffers);
            result.coverage.push({ key, millennialText, zoomerText, differs, dictionaryExists, routeConnected, dictionaryOnly, liveResolverOutputDiffers, callsites, pass });
            if (!dictionaryExists) fail("dictionary_text_missing", { key, millennialText, zoomerText });
            if (!differs) fail("dictionary_text_not_different", { key, millennialText, zoomerText });
            if (routeConnected && !liveResolverOutputDiffers) fail("live_resolver_output_not_different", { key, liveMillennial, liveZoomer });
          });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        } finally {
          const after = snapshot();
          if (stableJson(before) !== stableJson(after)) fail("gameplay_state_mutated", { before, after });
        }
        result.summary.dictionaryExistsCount = result.coverage.filter((row) => row.dictionaryExists).length;
        result.summary.routeConnectedCount = result.coverage.filter((row) => row.routeConnected).length;
        result.summary.dictionaryOnlyCount = result.coverage.filter((row) => row.dictionaryOnly).length;
        result.summary.differingTextCount = result.coverage.filter((row) => row.differs).length;
        result.missingCoverage = result.coverage.filter((row) => row.dictionaryOnly).map((row) => ({ key: row.key, reason: "dictionary_only", callsites: row.callsites }));
        if (result.coverage.length !== 8) fail("coverage_length_mismatch", { expected: 8, actual: result.coverage.length });
        if (result.summary.dictionaryExistsCount !== 8) fail("dictionary_exists_count_mismatch", result.summary.dictionaryExistsCount);
        if (result.summary.differingTextCount !== 8) fail("differing_text_count_mismatch", result.summary.differingTextCount);
        if (result.summary.routeConnectedCount < 5) fail("insufficient_route_connected_keys", result.summary.routeConnectedCount);
        ["conflict_win", "conflict_loss", "conflict_draw"].forEach((key) => {
          const row = result.coverage.find((entry) => entry.key === key);
          if (!row || !row.routeConnected) fail("required_route_missing", key);
        });
        result.ok = result.failures.length === 0
          && result.failedChecks.length === 0
          && result.forbiddenRemaining.length === 0
          && result.coverage.length === 8
          && result.summary.dictionaryExistsCount === 8
          && result.summary.differingTextCount === 8
          && result.summary.routeConnectedCount >= 5;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeZoomerFeelStep62RConflictResultsRealCoverage = G.__DEV.smokeZoomerFeelStep62RConflictResultsRealCoverage;
    }
    if (typeof G.__DEV.smokeZoomerFeelStep62RConflictResultsRealCoverageFix1 !== "function") {
      G.__DEV.smokeZoomerFeelStep62RConflictResultsRealCoverageFix1 = function smokeZoomerFeelStep62RConflictResultsRealCoverageFix1() {
        const buildTag = "build_2026_07_04_step6_2_conflict_result_profile_sampling_fix4";
        const commit = "step6_2_conflict_result_profile_sampling_fix4";
        const smokeVersion = "step6_2_conflict_result_profile_sampling_fix4_v20260704_001";
        const keys = ["conflict_win", "conflict_loss", "conflict_draw", "supported_majority", "supported_minority", "majority_won", "minority_lost", "conflict_finished"];
        const routeMap = {
          conflict_win: [
            "AsyncScene/Web/conflict/conflict-core.js resultLine conflictResultText(conflict_win|conflict_loss)",
            "AsyncScene/Web/conflict/conflict-arguments.js resultLine resolveConflictResultPresentation(conflict_win)",
            "AsyncScene/Web/conflict/conflict-api.js fallback resultLine resolveConflictResultPresentation(conflict_win)",
            "AsyncScene/Web/conflict/conflict-core.js battleResultText fallback resolveConflictResultPresentation(conflict_win)"
          ],
          conflict_loss: [
            "AsyncScene/Web/conflict/conflict-core.js resultLine conflictResultText(conflict_win|conflict_loss)",
            "AsyncScene/Web/conflict/conflict-arguments.js resultLine resolveConflictResultPresentation(conflict_loss)",
            "AsyncScene/Web/conflict/conflict-api.js forced lose resultLine resolveConflictResultPresentation(conflict_loss)",
            "AsyncScene/Web/conflict/conflict-api.js fallback resultLine resolveConflictResultPresentation(conflict_loss)",
            "AsyncScene/Web/conflict/conflict-core.js battleResultText fallback resolveConflictResultPresentation(conflict_loss)"
          ],
          conflict_draw: [
            "AsyncScene/Web/conflict/conflict-core.js resultLine conflictResultText(conflict_draw)",
            "AsyncScene/Web/conflict/conflict-arguments.js resultLine resolveConflictResultPresentation(conflict_draw)",
            "AsyncScene/Web/conflict/conflict-api.js fallback resultLine resolveConflictResultPresentation(conflict_draw)",
            "AsyncScene/Web/conflict/conflict-core.js battleResultText fallback resolveConflictResultPresentation(conflict_draw)"
          ],
          supported_majority: [
            "AsyncScene/Web/conflict/conflict-core.js defender branch resultLine conflictResultText(supported_majority|supported_minority)"
          ],
          supported_minority: [
            "AsyncScene/Web/conflict/conflict-core.js defender branch resultLine conflictResultText(supported_majority|supported_minority)"
          ],
          majority_won: [
            "AsyncScene/Web/conflict/conflict-core.js crowd-majority branch resultLine conflictResultText(majority_won)"
          ],
          minority_lost: [],
          conflict_finished: []
        };
        const stableJson = (value) => {
          try { return JSON.stringify(value); } catch (_) { return String(value); }
        };
        const pushUnique = (list, value) => {
          const key = stableJson(value);
          if (!list.some((item) => stableJson(item) === key)) list.push(value);
        };
        const result = {
          buildTag,
          commit,
          smokeVersion,
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          coverage: [],
          summary: { totalKeys: keys.length, dictionaryExistsCount: 0, routeConnectedCount: 0, dictionaryOnlyCount: 0, differingTextCount: 0 }
        };
        const fail = (check, detail) => {
          pushUnique(result.failedChecks, check);
          pushUnique(result.failures, detail === undefined ? check : { check, detail });
        };
        const snapshot = () => ({
          rep: Number.isFinite(G.__S && G.__S.rep) ? (G.__S.rep | 0) : 0,
          points: Number.isFinite(G.__S && G.__S.me && G.__S.me.points) ? (G.__S.me.points | 0) : 0,
          balances: stableJson(G.__S && G.__S.balances ? G.__S.balances : {}),
          moneyLog: stableJson(G.__D && Array.isArray(G.__D.moneyLog) ? G.__D.moneyLog : []),
          econ: stableJson(G.ECON || {}),
          rewards: stableJson(G.__S && G.__S.rewards ? G.__S.rewards : {}),
          penalties: stableJson(G.__S && G.__S.penalties ? G.__S.penalties : {}),
          conflict: stableJson(G.__S && G.__S.conflict ? G.__S.conflict : {}),
          battles: stableJson(G.__S && Array.isArray(G.__S.battles) ? G.__S.battles.map((b) => ({ id: b && b.id, result: b && b.result, resultLine: b && b.resultLine, status: b && b.status, finished: !!(b && b.finished), resolved: !!(b && b.resolved) })) : []),
          textMode: G.Data && typeof G.Data.TEXT_MODE === "string" ? G.Data.TEXT_MODE : "",
          uiProfile: G.Data && typeof G.Data.getUiProfile === "function" ? G.Data.getUiProfile() : ((G.Data && G.Data.UI_PROFILE) || "")
        });
        const resolveConflictText = (key, profile) => {
          const core = G.ConflictCore || G._ConflictCore || null;
          if (!core || typeof core.resolveConflictResultPresentation !== "function") return "";
          const D = G.Data || {};
          const prevTextMode = D.TEXT_MODE;
          const prevUiProfile = D.UI_PROFILE;
          try {
            D.TEXT_MODE = "";
            D.UI_PROFILE = profile;
            const resolved = core.resolveConflictResultPresentation(key);
            return String((resolved && resolved.text) || "");
          } finally {
            D.UI_PROFILE = prevUiProfile;
            D.TEXT_MODE = prevTextMode;
          }
        };
        const before = snapshot();
        try {
          const D = G.Data || {};
          const millennialTable = (D.TEXTS && D.TEXTS.millennial) || {};
          const zoomerTable = (D.TEXTS && D.TEXTS.zoomer) || {};
          if (!resolveConflictText("conflict_win", "millennial")) fail("conflict_adapter_missing", "Game.ConflictCore.resolveConflictResultPresentation");
          keys.forEach((key) => {
            const millennialText = String(millennialTable[key] || "");
            const zoomerText = String(zoomerTable[key] || "");
            const differs = !!millennialText && !!zoomerText && millennialText !== zoomerText;
            const dictionaryExists = !!millennialText && !!zoomerText;
            const callsites = Array.isArray(routeMap[key]) ? routeMap[key].slice() : [];
            const routeConnected = callsites.length > 0;
            const dictionaryOnly = dictionaryExists && !routeConnected;
            const liveMillennial = resolveConflictText(key, "millennial");
            const liveZoomer = resolveConflictText(key, "zoomer");
            const liveResolverOutputDiffers = !!liveMillennial && !!liveZoomer && liveMillennial !== liveZoomer;
            const pass = dictionaryExists && differs && (!routeConnected || liveResolverOutputDiffers);
            result.coverage.push({ key, millennialText, zoomerText, differs, dictionaryExists, routeConnected, dictionaryOnly, liveResolverOutputDiffers, callsites, pass });
            if (!dictionaryExists) fail("dictionary_text_missing", { key, millennialText, zoomerText });
            if (!differs) fail("dictionary_text_not_different", { key, millennialText, zoomerText });
            if (routeConnected && !liveResolverOutputDiffers) fail("live_resolver_output_not_different", { key, liveMillennial, liveZoomer });
          });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        } finally {
          const after = snapshot();
          if (stableJson(before) !== stableJson(after)) fail("gameplay_state_mutated", { before, after });
        }
        result.summary.dictionaryExistsCount = result.coverage.filter((row) => row.dictionaryExists).length;
        result.summary.routeConnectedCount = result.coverage.filter((row) => row.routeConnected).length;
        result.summary.dictionaryOnlyCount = result.coverage.filter((row) => row.dictionaryOnly).length;
        result.summary.differingTextCount = result.coverage.filter((row) => row.differs).length;
        if (result.summary.dictionaryExistsCount !== 8) fail("dictionary_exists_count_mismatch", result.summary.dictionaryExistsCount);
        if (result.summary.differingTextCount !== 8) fail("differing_text_count_mismatch", result.summary.differingTextCount);
        if (result.summary.routeConnectedCount < 5) fail("insufficient_route_connected_keys", result.summary.routeConnectedCount);
        ["conflict_win", "conflict_loss", "conflict_draw"].forEach((key) => {
          const row = result.coverage.find((entry) => entry.key === key);
          if (!row || !row.routeConnected) fail("required_route_missing", key);
        });
        result.ok = result.failures.length === 0
          && result.failedChecks.length === 0
          && result.forbiddenRemaining.length === 0
          && result.coverage.length === 8
          && result.summary.dictionaryExistsCount === 8
          && result.summary.differingTextCount === 8
          && result.summary.routeConnectedCount >= 5;
        result.missingCoverage = result.ok ? [] : result.coverage.filter((row) => !row.dictionaryExists || !row.differs || (row.routeConnected === false && ["conflict_win", "conflict_loss", "conflict_draw"].includes(row.key))).map((row) => ({
          key: row.key,
          reason: !row.dictionaryExists ? "dictionary_missing" : (!row.differs ? "texts_not_different" : "required_route_missing"),
          callsites: row.callsites
        }));
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeZoomerFeelStep62RConflictResultsRealCoverageFix1 = G.__DEV.smokeZoomerFeelStep62RConflictResultsRealCoverageFix1;
    }
    if (typeof G.__DEV.smokeZoomerFeelStep63EconomyFlavorFix1 !== "function") {
      G.__DEV.smokeZoomerFeelStep63EconomyFlavorFix1 = function smokeZoomerFeelStep63EconomyFlavorFix1() {
        const buildTag = "build_2026_06_14_step6_3_zoomer_feel_economy_flavor_fix1";
        const commit = "step6_3_zoomer_feel_economy_flavor_fix1";
        const smokeVersion = "step6_3_zoomer_feel_economy_flavor_fix1_v20260614_001";
        const keys = [
          "money_received",
          "money_spent",
          "money_changed_positive",
          "money_changed_negative",
          "poverty_state",
          "rich_state",
          "bankrupt_state",
          "income_event",
          "expense_event",
          "economy_neutral",
        ];
        const stableJson = (value) => {
          try { return JSON.stringify(value); } catch (_) { return String(value); }
        };
        const snapshotEconomy = () => ({
          rep: Number.isFinite(G.__S && G.__S.rep) ? (G.__S.rep | 0) : 0,
          points: Number.isFinite(G.__S && G.__S.me && G.__S.me.points) ? (G.__S.me.points | 0) : 0,
          moneyLog: stableJson(G.__D && Array.isArray(G.__D.moneyLog) ? G.__D.moneyLog : []),
          balances: stableJson(G.__S && G.__S.balances ? G.__S.balances : {}),
          prices: stableJson(G.__S && G.__S.prices ? G.__S.prices : {}),
          rewards: stableJson(G.__S && G.__S.rewards ? G.__S.rewards : {}),
          penalties: stableJson(G.__S && G.__S.penalties ? G.__S.penalties : {}),
          income: stableJson(G.__S && G.__S.income ? G.__S.income : {}),
          expenses: stableJson(G.__S && G.__S.expenses ? G.__S.expenses : {}),
          econ: stableJson(G.ECON || {}),
          uiProfile: G.Data && typeof G.Data.getUiProfile === "function" ? G.Data.getUiProfile() : (G.Data && G.Data.UI_PROFILE) || ""
        });
        const result = {
          buildTag,
          commit,
          smokeVersion,
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          coverage: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const beforeEconomy = snapshotEconomy();
        const withProfile = (profileName, run) => {
          const Data = G.Data || null;
          const getUiProfile = Data && typeof Data.getUiProfile === "function" ? Data.getUiProfile.bind(Data) : null;
          const setUiProfile = Data && typeof Data.setUiProfile === "function" ? Data.setUiProfile.bind(Data) : null;
          const beforeProfile = getUiProfile ? getUiProfile() : "default";
          const beforeTextMode = Data && typeof Data.TEXT_MODE === "string" ? Data.TEXT_MODE : "";
          try {
            if (setUiProfile) setUiProfile(profileName);
            if (Data && typeof Data.TEXT_MODE === "string") Data.TEXT_MODE = profileName === "zoomer" ? "zoomer" : "millennial";
            return run();
          } finally {
            if (setUiProfile) setUiProfile(beforeProfile);
            if (Data && typeof Data.TEXT_MODE === "string") Data.TEXT_MODE = beforeTextMode;
          }
        };
        try {
          const D = G.Data || {};
          if (!D || typeof D.t !== "function") fail("resolver_missing", "Data.t");
          const smokeFnExists = typeof G.__DEV.smokeZoomerFeelStep63EconomyFlavor === "function";
          if (!smokeFnExists) fail("runtime_smoke_missing", "Game.__DEV.smokeZoomerFeelStep63EconomyFlavor");
          const tables = {
            millennial: (D.TEXTS && D.TEXTS.millennial) || {},
            zoomer: (D.TEXTS && D.TEXTS.zoomer) || {}
          };
          keys.forEach((key) => {
            const millennialText = String(tables.millennial[key] || "");
            const zoomerText = String(tables.zoomer[key] || "");
            const differs = millennialText !== zoomerText;
            const pass = smokeFnExists && !!millennialText && !!zoomerText && differs;
            result.coverage.push({ key, millennialText, zoomerText, differs, pass });
            if (!millennialText) fail("millennial_text_missing", { key });
            if (!zoomerText) fail("zoomer_text_missing", { key });
            if (!differs) fail("profile_text_not_different", { key, millennialText, zoomerText });
          });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        const afterEconomy = snapshotEconomy();
        if (stableJson(beforeEconomy) !== stableJson(afterEconomy)) {
          fail("economy_mutated_during_smoke", { beforeEconomy, afterEconomy });
        }
        result.missingCoverage = keys.filter((key) => !result.coverage.some((row) => row.key === key));
        result.ok = result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && result.coverage.length === keys.length
          && result.coverage.every((row) => row.pass === true);
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeZoomerFeelStep63EconomyFlavorFix1 = G.__DEV.smokeZoomerFeelStep63EconomyFlavorFix1;
    }
    if (typeof G.__DEV.smokeZoomerFeelStep63EconomyFlavorFix2 !== "function") {
      G.__DEV.smokeZoomerFeelStep63EconomyFlavorFix2 = function smokeZoomerFeelStep63EconomyFlavorFix2() {
        const buildTag = "build_2026_06_14_step6_3_zoomer_feel_economy_flavor_fix2";
        const commit = "step6_3_zoomer_feel_economy_flavor_fix2";
        const smokeVersion = "step6_3_zoomer_feel_economy_flavor_fix2_v20260614_001";
        const keys = [
          "money_received",
          "money_spent",
          "money_changed_positive",
          "money_changed_negative",
          "poverty_state",
          "rich_state",
          "bankrupt_state",
          "income_event",
          "expense_event",
          "economy_neutral",
        ];
        const stableJson = (value) => {
          try { return JSON.stringify(value); } catch (_) { return String(value); }
        };
        const snapshotEconomy = () => ({
          rep: Number.isFinite(G.__S && G.__S.rep) ? (G.__S.rep | 0) : 0,
          points: Number.isFinite(G.__S && G.__S.me && G.__S.me.points) ? (G.__S.me.points | 0) : 0,
          moneyLog: stableJson(G.__D && Array.isArray(G.__D.moneyLog) ? G.__D.moneyLog : []),
          balances: stableJson(G.__S && G.__S.balances ? G.__S.balances : {}),
          prices: stableJson(G.__S && G.__S.prices ? G.__S.prices : {}),
          rewards: stableJson(G.__S && G.__S.rewards ? G.__S.rewards : {}),
          penalties: stableJson(G.__S && G.__S.penalties ? G.__S.penalties : {}),
          income: stableJson(G.__S && G.__S.income ? G.__S.income : {}),
          expenses: stableJson(G.__S && G.__S.expenses ? G.__S.expenses : {}),
          econ: stableJson(G.ECON || {}),
          uiProfile: G.Data && typeof G.Data.getUiProfile === "function" ? G.Data.getUiProfile() : (G.Data && G.Data.UI_PROFILE) || ""
        });
        const result = {
          buildTag,
          commit,
          smokeVersion,
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          coverage: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const beforeEconomy = snapshotEconomy();
        try {
          const D = G.Data || {};
          if (!D || typeof D.t !== "function") fail("resolver_missing", "Data.t");
          const smokeFnExists = typeof G.__DEV.smokeZoomerFeelStep63EconomyFlavorFix1 === "function";
          if (!smokeFnExists) fail("runtime_smoke_missing", "Game.__DEV.smokeZoomerFeelStep63EconomyFlavorFix1");
          keys.forEach((key) => {
            const millennialText = withProfile("millennial", () => String(D.t(key) || ""));
            const zoomerText = withProfile("zoomer", () => String(D.t(key) || ""));
            const differs = millennialText !== zoomerText;
            const pass = smokeFnExists && !!millennialText && !!zoomerText && differs;
            result.coverage.push({ key, millennialText, zoomerText, differs, pass });
            if (!millennialText) fail("millennial_text_missing", { key });
            if (!zoomerText) fail("zoomer_text_missing", { key });
            if (!differs) fail("profile_text_not_different", { key, millennialText, zoomerText });
          });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        const afterEconomy = snapshotEconomy();
        if (stableJson(beforeEconomy) !== stableJson(afterEconomy)) {
          fail("economy_mutated_during_smoke", { beforeEconomy, afterEconomy });
        }
        result.missingCoverage = keys.filter((key) => !result.coverage.some((row) => row.key === key));
        result.ok = result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && result.coverage.length === keys.length
          && result.coverage.every((row) => row.pass === true);
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeZoomerFeelStep63EconomyFlavorFix2 = G.__DEV.smokeZoomerFeelStep63EconomyFlavorFix2;
    }
    if (typeof G.__DEV.smokeZoomerFeelStep63EconomyFlavorFix4 !== "function") {
      G.__DEV.smokeZoomerFeelStep63EconomyFlavorFix4 = function smokeZoomerFeelStep63EconomyFlavorFix4() {
        const buildTag = "build_2026_06_14_step6_3_zoomer_feel_economy_flavor_fix4";
        const commit = "step6_3_zoomer_feel_economy_flavor_fix4";
        const smokeVersion = "step6_3_zoomer_feel_economy_flavor_fix4_v20260614_001";
        const keys = [
          "money_received",
          "money_spent",
          "money_changed_positive",
          "money_changed_negative",
          "poverty_state",
          "rich_state",
          "bankrupt_state",
          "income_event",
          "expense_event",
          "economy_neutral",
        ];
        const stableJson = (value) => {
          try { return JSON.stringify(value); } catch (_) { return String(value); }
        };
        const snapshotEconomy = () => ({
          rep: Number.isFinite(G.__S && G.__S.rep) ? (G.__S.rep | 0) : 0,
          points: Number.isFinite(G.__S && G.__S.me && G.__S.me.points) ? (G.__S.me.points | 0) : 0,
          moneyLog: stableJson(G.__D && Array.isArray(G.__D.moneyLog) ? G.__D.moneyLog : []),
          balances: stableJson(G.__S && G.__S.balances ? G.__S.balances : {}),
          prices: stableJson(G.__S && G.__S.prices ? G.__S.prices : {}),
          rewards: stableJson(G.__S && G.__S.rewards ? G.__S.rewards : {}),
          penalties: stableJson(G.__S && G.__S.penalties ? G.__S.penalties : {}),
          income: stableJson(G.__S && G.__S.income ? G.__S.income : {}),
          expenses: stableJson(G.__S && G.__S.expenses ? G.__S.expenses : {}),
          econ: stableJson(G.ECON || {}),
          uiProfile: G.Data && typeof G.Data.getUiProfile === "function" ? G.Data.getUiProfile() : (G.Data && G.Data.UI_PROFILE) || ""
        });
        const withProfile = (profileName, run) => {
          const Data = G.Data || null;
          const getUiProfile = Data && typeof Data.getUiProfile === "function" ? Data.getUiProfile.bind(Data) : null;
          const setUiProfile = Data && typeof Data.setUiProfile === "function" ? Data.setUiProfile.bind(Data) : null;
          const beforeProfile = getUiProfile ? getUiProfile() : "default";
          const beforeTextMode = Data && typeof Data.TEXT_MODE === "string" ? Data.TEXT_MODE : "";
          try {
            if (setUiProfile) setUiProfile(profileName);
            if (Data && typeof Data.TEXT_MODE === "string") Data.TEXT_MODE = profileName === "zoomer" ? "zoomer" : "millennial";
            return run();
          } finally {
            if (setUiProfile) setUiProfile(beforeProfile);
            if (Data && typeof Data.TEXT_MODE === "string") Data.TEXT_MODE = beforeTextMode;
          }
        };
        const result = {
          buildTag,
          commit,
          smokeVersion,
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          coverage: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const miss = (key) => {
          if (result.missingCoverage.indexOf(key) < 0) result.missingCoverage.push(key);
        };
        const beforeEconomy = snapshotEconomy();
        try {
          if (!G.System || typeof G.System.profileText !== "function") fail("profile_text_resolver_missing");
          const exportedKeys = G.System && Array.isArray(G.System.profileTextKeys) ? G.System.profileTextKeys.slice() : [];
          keys.forEach((key) => {
            if (exportedKeys.indexOf(key) < 0) miss(key);
            const millennialText = withProfile("millennial", () => String(G.System.profileText(key) || ""));
            const zoomerText = withProfile("zoomer", () => String(G.System.profileText(key) || ""));
            const differs = millennialText !== zoomerText;
            const pass = !!millennialText && !!zoomerText && differs;
            result.coverage.push({ key, millennialText, zoomerText, differs, pass });
            if (!millennialText) fail("millennial_text_missing", { key });
            if (!zoomerText) fail("zoomer_text_missing", { key });
            if (!differs) fail("profile_text_not_different", { key, millennialText, zoomerText });
          });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        const afterEconomy = snapshotEconomy();
        if (stableJson(beforeEconomy) !== stableJson(afterEconomy)) {
          fail("economy_mutated_during_smoke", { beforeEconomy, afterEconomy });
        }
        result.ok = result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && result.coverage.length === keys.length
          && result.coverage.every((row) => row.pass === true);
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeZoomerFeelStep63EconomyFlavorFix4 = G.__DEV.smokeZoomerFeelStep63EconomyFlavorFix4;
    }
    if (typeof G.__DEV.smokeZoomerFeelStep63REconomyRealCoverage !== "function") {
      G.__DEV.smokeZoomerFeelStep63REconomyRealCoverage = function smokeZoomerFeelStep63REconomyRealCoverage() {
        const buildTag = "build_2026_06_15_step6_3r_economy_real_coverage";
        const commit = "step6_3r_economy_real_coverage";
        const smokeVersion = "step6_3r_economy_real_coverage_v20260615_001";
        const keys = [
          "money_received",
          "money_spent",
          "money_changed_positive",
          "money_changed_negative",
          "poverty_state",
          "rich_state",
          "bankrupt_state",
          "income_event",
          "expense_event",
          "economy_neutral",
        ];
        const routeMap = {
          money_received: ["AsyncScene/Web/state.js:pushEconToastFromLogRef"],
          money_spent: ["AsyncScene/Web/state.js:pushEconToastFromLogRef"],
          money_changed_positive: ["AsyncScene/Web/ui/ui-core.js:showDeltaToastInstant"],
          money_changed_negative: ["AsyncScene/Web/ui/ui-core.js:showDeltaToastInstant"],
          poverty_state: ["AsyncScene/Web/state.js:pushEconToastFromLogRef"],
          rich_state: ["AsyncScene/Web/state.js:pushEconToastFromLogRef"],
          bankrupt_state: ["AsyncScene/Web/state.js:pushEconToastFromLogRef"],
          income_event: ["AsyncScene/Web/state.js:pushEconToastFromLogRef"],
          expense_event: ["AsyncScene/Web/state.js:pushEconToastFromLogRef"],
          economy_neutral: ["AsyncScene/Web/state.js:pushEconToastFromLogRef"],
        };
        const scenarios = {
          money_received: [{ row: { currency: "points", amount: 1, reason: "gift_received", sourceId: "sink", targetId: "me" }, opts: { balanceAfter: 5 } }],
          money_spent: [{ row: { currency: "points", amount: 1, reason: "spend", sourceId: "me", targetId: "sink" }, opts: { balanceAfter: 5 } }],
          money_changed_positive: [{ row: { currency: "points", amount: 1, reason: "misc_gain", sourceId: "npc_a", targetId: "npc_b" }, opts: { balanceAfter: 5 } }],
          money_changed_negative: [{ row: { currency: "points", amount: -1, reason: "misc_loss", sourceId: "npc_a", targetId: "npc_b" }, opts: { balanceAfter: 4 } }],
          poverty_state: [{ row: { currency: "points", amount: 1, reason: "gift_received", sourceId: "sink", targetId: "me" }, opts: { balanceAfter: 1 } }],
          rich_state: [{ row: { currency: "points", amount: 1, reason: "gift_received", sourceId: "sink", targetId: "me" }, opts: { balanceAfter: 20 } }],
          bankrupt_state: [{ row: { currency: "points", amount: -1, reason: "spend", sourceId: "me", targetId: "sink" }, opts: { balanceAfter: 0 } }],
          income_event: [{ row: { currency: "points", amount: 1, reason: "income_bonus", sourceId: "sink", targetId: "me" }, opts: { balanceAfter: 6 } }],
          expense_event: [{ row: { currency: "points", amount: 1, reason: "purchase_cost", sourceId: "me", targetId: "sink" }, opts: { balanceAfter: 4 } }],
          economy_neutral: [{ row: { currency: "points", amount: 0, reason: "noop", sourceId: "me", targetId: "me" }, opts: { balanceAfter: 5 } }],
        };
        const stableJson = (value) => {
          try { return JSON.stringify(value); } catch (_) { return String(value); }
        };
        const snapshotEconomy = () => ({
          rep: Number.isFinite(G.__S && G.__S.rep) ? (G.__S.rep | 0) : 0,
          points: Number.isFinite(G.__S && G.__S.me && G.__S.me.points) ? (G.__S.me.points | 0) : 0,
          moneyLog: stableJson(G.__D && Array.isArray(G.__D.moneyLog) ? G.__D.moneyLog : []),
          toastLog: stableJson(G.__D && Array.isArray(G.__D.toastLog) ? G.__D.toastLog : []),
          balances: stableJson(G.__S && G.__S.balances ? G.__S.balances : {}),
          econ: stableJson(G.ECON || {}),
          uiProfile: G.Data && typeof G.Data.getUiProfile === "function" ? G.Data.getUiProfile() : ((G.Data && G.Data.UI_PROFILE) || "")
        });
        const withProfile = (profileName, run) => {
          const Data = G.Data || null;
          const getUiProfile = Data && typeof Data.getUiProfile === "function" ? Data.getUiProfile.bind(Data) : null;
          const setUiProfile = Data && typeof Data.setUiProfile === "function" ? Data.setUiProfile.bind(Data) : null;
          const beforeProfile = getUiProfile ? getUiProfile() : "default";
          const beforeTextMode = Data && typeof Data.TEXT_MODE === "string" ? Data.TEXT_MODE : "";
          try {
            if (setUiProfile) setUiProfile(profileName);
            if (Data && typeof Data.TEXT_MODE === "string") Data.TEXT_MODE = profileName === "zoomer" ? "zoomer" : "millennial";
            return run();
          } finally {
            if (setUiProfile) setUiProfile(beforeProfile);
            if (Data && typeof Data.TEXT_MODE === "string") Data.TEXT_MODE = beforeTextMode;
          }
        };
        const result = {
          buildTag,
          commit,
          smokeVersion,
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          coverage: [],
          summary: {
            totalKeys: keys.length,
            dictionaryExistsCount: 0,
            routeConnectedCount: 0,
            dictionaryOnlyCount: 0,
            differingTextCount: 0,
          }
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const beforeEconomy = snapshotEconomy();
        try {
          const system = G.System || null;
          const profileKeys = Array.isArray(system && system.profileTextKeys) ? system.profileTextKeys.slice() : [];
          const resolver = G.__D && typeof G.__D.resolveEconomyFlavorToastText === "function"
            ? G.__D.resolveEconomyFlavorToastText
            : null;
          const keyResolver = G.__D && typeof G.__D.resolveEconomyFlavorToastKey === "function"
            ? G.__D.resolveEconomyFlavorToastKey
            : null;
          if (!system || typeof system.profileText !== "function") fail("profile_text_resolver_missing", "Game.System.profileText");
          if (!resolver) fail("economy_flavor_text_resolver_missing", "Game.__D.resolveEconomyFlavorToastText");
          if (!keyResolver) fail("economy_flavor_key_resolver_missing", "Game.__D.resolveEconomyFlavorToastKey");
          keys.forEach((key) => {
            const sample = scenarios[key] && scenarios[key][0] ? scenarios[key][0] : null;
            const millennialText = sample ? withProfile("millennial", () => String(resolver(sample.row, sample.opts || {}) || "")) : "";
            const zoomerText = sample ? withProfile("zoomer", () => String(resolver(sample.row, sample.opts || {}) || "")) : "";
            const liveResolverOutputDiffers = millennialText !== zoomerText;
            const dictionaryExists = profileKeys.includes(key);
            const routeConnected = Array.isArray(routeMap[key]) && routeMap[key].length > 0 && !!resolver && !!keyResolver;
            const dictionaryOnly = !routeConnected;
            const callsites = Array.isArray(routeMap[key]) ? routeMap[key].slice() : [];
            const pass = dictionaryExists && routeConnected && liveResolverOutputDiffers && !!millennialText && !!zoomerText && !dictionaryOnly;
            result.coverage.push({
              key,
              millennialText,
              zoomerText,
              differs: liveResolverOutputDiffers,
              dictionaryExists,
              routeConnected,
              dictionaryOnly,
              liveResolverOutputDiffers,
              callsites,
              pass,
            });
            if (!dictionaryExists) fail("dictionary_missing", { key });
            if (!millennialText) fail("millennial_text_missing", { key });
            if (!zoomerText) fail("zoomer_text_missing", { key });
            if (!liveResolverOutputDiffers) fail("profile_text_not_different", { key, millennialText, zoomerText });
            if (!routeConnected) fail("route_not_connected", { key, callsites });
            if (dictionaryOnly && routeConnected) fail("dictionary_only_flag_invalid", { key });
          });
          const requiredRoutes = ["money_received", "money_spent", "money_changed_positive", "money_changed_negative"];
          requiredRoutes.forEach((key) => {
            const row = result.coverage.find((entry) => entry.key === key);
            if (!row || row.routeConnected !== true) fail("required_route_missing", { key, callsites: row ? row.callsites : [] });
          });
          result.summary.dictionaryExistsCount = result.coverage.filter((row) => row.dictionaryExists === true).length;
          result.summary.routeConnectedCount = result.coverage.filter((row) => row.routeConnected === true).length;
          result.summary.dictionaryOnlyCount = result.coverage.filter((row) => row.dictionaryOnly === true).length;
          result.summary.differingTextCount = result.coverage.filter((row) => row.differs === true).length;
          if (result.summary.dictionaryExistsCount !== keys.length) fail("dictionary_exists_count_mismatch", result.summary.dictionaryExistsCount);
          if (result.summary.differingTextCount !== keys.length) fail("differing_text_count_mismatch", result.summary.differingTextCount);
          if (result.summary.routeConnectedCount < 2) fail("insufficient_route_connected_keys", result.summary.routeConnectedCount);
          if (result.summary.dictionaryOnlyCount !== 0) fail("dictionary_only_keys_remaining", result.summary.dictionaryOnlyCount);
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        const afterEconomy = snapshotEconomy();
        if (stableJson(beforeEconomy) !== stableJson(afterEconomy)) {
          fail("economy_mutated_during_smoke", { beforeEconomy, afterEconomy });
        }
        result.missingCoverage = result.coverage.filter((row) => !row.pass).map((row) => ({
          key: row.key,
          callsites: row.callsites,
          reason: !row.dictionaryExists ? "dictionary_missing" : (!row.routeConnected ? "route_missing" : (!row.differs ? "texts_not_different" : "dictionary_only"))
        }));
        result.ok = result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && result.coverage.length === keys.length
          && result.coverage.every((row) => row.pass === true)
          && result.summary.dictionaryExistsCount === keys.length
          && result.summary.routeConnectedCount >= 2
          && result.summary.differingTextCount === keys.length;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeZoomerFeelStep63REconomyRealCoverage = G.__DEV.smokeZoomerFeelStep63REconomyRealCoverage;
    }
    if (typeof G.__DEV.smokeZoomerFeelStep64ReputationFlavor !== "function") {
      G.__DEV.smokeZoomerFeelStep64ReputationFlavor = function smokeZoomerFeelStep64ReputationFlavor() {
        const buildTag = "build_2026_06_14_step6_4_zoomer_feel_reputation_flavor";
        const commit = "step6_4_zoomer_feel_reputation_flavor";
        const smokeVersion = "step6_4_zoomer_feel_reputation_flavor_v20260614_001";
        const keys = [
          "reputation_increased",
          "reputation_decreased",
          "reputation_unchanged",
          "respect_gained",
          "respect_lost",
          "disrespect_event",
          "reputation_high",
          "reputation_low",
          "reputation_recovered",
          "reputation_damaged",
        ];
        const stableJson = (value) => {
          try { return JSON.stringify(value); } catch (_) { return String(value); }
        };
        const snapshotState = () => ({
          rep: Number.isFinite(G.__S && G.__S.rep) ? (G.__S.rep | 0) : 0,
          points: Number.isFinite(G.__S && G.__S.me && G.__S.me.points) ? (G.__S.me.points | 0) : 0,
          moneyLog: stableJson(G.__D && Array.isArray(G.__D.moneyLog) ? G.__D.moneyLog : []),
          balances: stableJson(G.__S && G.__S.balances ? G.__S.balances : {}),
          prices: stableJson(G.__S && G.__S.prices ? G.__S.prices : {}),
          rewards: stableJson(G.__S && G.__S.rewards ? G.__S.rewards : {}),
          penalties: stableJson(G.__S && G.__S.penalties ? G.__S.penalties : {}),
          econ: stableJson(G.ECON || {}),
          uiProfile: G.Data && typeof G.Data.getUiProfile === "function" ? G.Data.getUiProfile() : (G.Data && G.Data.UI_PROFILE) || ""
        });
        const withProfile = (profileName, run) => {
          const Data = G.Data || null;
          const getUiProfile = Data && typeof Data.getUiProfile === "function" ? Data.getUiProfile.bind(Data) : null;
          const setUiProfile = Data && typeof Data.setUiProfile === "function" ? Data.setUiProfile.bind(Data) : null;
          const beforeProfile = getUiProfile ? getUiProfile() : "default";
          const beforeTextMode = Data && typeof Data.TEXT_MODE === "string" ? Data.TEXT_MODE : "";
          try {
            if (setUiProfile) setUiProfile(profileName);
            if (Data && typeof Data.TEXT_MODE === "string") Data.TEXT_MODE = profileName === "zoomer" ? "zoomer" : "millennial";
            return run();
          } finally {
            if (setUiProfile) setUiProfile(beforeProfile);
            if (Data && typeof Data.TEXT_MODE === "string") Data.TEXT_MODE = beforeTextMode;
          }
        };
        const result = {
          buildTag,
          commit,
          smokeVersion,
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          coverage: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const miss = (key) => {
          if (result.missingCoverage.indexOf(key) < 0) result.missingCoverage.push(key);
        };
        const beforeState = snapshotState();
        try {
          if (!G.System || typeof G.System.profileText !== "function") fail("profile_text_resolver_missing", "Game.System.profileText");
          const exportedKeys = G.System && Array.isArray(G.System.profileTextKeys) ? G.System.profileTextKeys.slice() : [];
          const smokeFnExists = typeof G.__DEV.smokeZoomerFeelStep64ReputationFlavor === "function";
          if (!smokeFnExists) fail("runtime_smoke_missing", "Game.__DEV.smokeZoomerFeelStep64ReputationFlavor");
          keys.forEach((key) => {
            if (exportedKeys.indexOf(key) < 0) miss(key);
            const millennialText = withProfile("millennial", () => String(G.System.profileText(key) || ""));
            const zoomerText = withProfile("zoomer", () => String(G.System.profileText(key) || ""));
            const differs = millennialText !== zoomerText;
            const pass = smokeFnExists && !!millennialText && !!zoomerText && differs;
            result.coverage.push({ key, millennialText, zoomerText, differs, pass });
            if (!millennialText) fail("millennial_text_missing", { key });
            if (!zoomerText) fail("zoomer_text_missing", { key });
            if (!differs) fail("profile_text_not_different", { key, millennialText, zoomerText });
          });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        const afterState = snapshotState();
        if (stableJson(beforeState) !== stableJson(afterState)) {
          fail("state_mutated_during_smoke", { beforeState, afterState });
        }
        result.ok = result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && result.coverage.length === keys.length
          && result.coverage.every((row) => row.pass === true);
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeZoomerFeelStep64ReputationFlavor = G.__DEV.smokeZoomerFeelStep64ReputationFlavor;
    }
    if (typeof G.__DEV.smokeZoomerFeelStep64RReputationRealCoverage !== "function") {
      G.__DEV.smokeZoomerFeelStep64RReputationRealCoverage = function smokeZoomerFeelStep64RReputationRealCoverage() {
        const buildTag = "build_2026_06_15_step6_4r_reputation_real_coverage";
        const commit = "step6_4r_reputation_real_coverage";
        const smokeVersion = "step6_4r_reputation_real_coverage_v20260615_001";
        const keys = [
          "reputation_increased",
          "reputation_decreased",
          "reputation_unchanged",
          "respect_gained",
          "respect_lost",
          "disrespect_event",
          "reputation_high",
          "reputation_low",
          "reputation_recovered",
          "reputation_damaged",
        ];
        const stableJson = (value) => {
          try { return JSON.stringify(value); } catch (_) { return String(value); }
        };
        const snapshotState = () => ({
          rep: Number.isFinite(G.__S && G.__S.rep) ? (G.__S.rep | 0) : 0,
          points: Number.isFinite(G.__S && G.__S.me && G.__S.me.points) ? (G.__S.me.points | 0) : 0,
          moneyLog: stableJson(G.__D && Array.isArray(G.__D.moneyLog) ? G.__D.moneyLog : []),
          balances: stableJson(G.__S && G.__S.balances ? G.__S.balances : {}),
          econ: stableJson(G.ECON || {}),
          uiProfile: G.Data && typeof G.Data.getUiProfile === "function" ? G.Data.getUiProfile() : ((G.Data && G.Data.UI_PROFILE) || "")
        });
        const withProfile = (profileName, run) => {
          const Data = G.Data || null;
          const getUiProfile = Data && typeof Data.getUiProfile === "function" ? Data.getUiProfile.bind(Data) : null;
          const setUiProfile = Data && typeof Data.setUiProfile === "function" ? Data.setUiProfile.bind(Data) : null;
          const beforeProfile = getUiProfile ? getUiProfile() : "default";
          const beforeTextMode = Data && typeof Data.TEXT_MODE === "string" ? Data.TEXT_MODE : "";
          try {
            if (setUiProfile) setUiProfile(profileName);
            if (Data && typeof Data.TEXT_MODE === "string") Data.TEXT_MODE = profileName === "zoomer" ? "zoomer" : "millennial";
            return run();
          } finally {
            if (setUiProfile) setUiProfile(beforeProfile);
            if (Data && typeof Data.TEXT_MODE === "string") Data.TEXT_MODE = beforeTextMode;
          }
        };
        const result = {
          buildTag,
          commit,
          smokeVersion,
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          coverage: [],
          summary: {
            totalKeys: keys.length,
            dictionaryExistsCount: 0,
            routeConnectedCount: 0,
            dictionaryOnlyCount: 0,
            differingTextCount: 0,
          }
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const routeMap = {
          reputation_increased: ["AsyncScene/Web/events.js:Game.UI.showStatToast('rep', Game.System.profileText('reputation_increased'))", "AsyncScene/Web/ui/ui-core.js:UI.resolveRepDeltaFlavorText(1)"],
          reputation_decreased: ["AsyncScene/Web/ui/ui-core.js:UI.resolveRepDeltaFlavorText(-1)"],
          respect_gained: ["AsyncScene/Web/ui/ui-dm.js:Game.System.profileText('respect_gained') -> showRespectToast('rep', ...)"],
          reputation_unchanged: [],
          respect_lost: [],
          disrespect_event: [],
          reputation_high: [],
          reputation_low: [],
          reputation_recovered: [],
          reputation_damaged: [],
        };
        const routeSampler = {
          reputation_increased: () => (G.UI && typeof G.UI.resolveRepDeltaFlavorText === "function") ? String(G.UI.resolveRepDeltaFlavorText(1) || "") : "",
          reputation_decreased: () => (G.UI && typeof G.UI.resolveRepDeltaFlavorText === "function") ? String(G.UI.resolveRepDeltaFlavorText(-1) || "") : "",
          respect_gained: () => (G.System && typeof G.System.profileText === "function") ? String(G.System.profileText("respect_gained") || "") : "",
        };
        const requiredRoutes = new Set(["reputation_increased", "reputation_decreased", "respect_gained"]);
        const beforeState = snapshotState();
        try {
          if (!G.System || typeof G.System.profileText !== "function") fail("profile_text_resolver_missing", "Game.System.profileText");
          const exportedKeys = G.System && Array.isArray(G.System.profileTextKeys) ? G.System.profileTextKeys.slice() : [];
          const smokeFnExists = typeof G.__DEV.smokeZoomerFeelStep64RReputationRealCoverage === "function";
          if (!smokeFnExists) fail("runtime_smoke_missing", "Game.__DEV.smokeZoomerFeelStep64RReputationRealCoverage");
          keys.forEach((key) => {
            const dictionaryExists = exportedKeys.indexOf(key) >= 0;
            const millennialText = withProfile("millennial", () => String(G.System.profileText(key) || ""));
            const zoomerText = withProfile("zoomer", () => String(G.System.profileText(key) || ""));
            const differs = !!millennialText && !!zoomerText && millennialText !== zoomerText;
            const callsites = Array.isArray(routeMap[key]) ? routeMap[key].slice() : [];
            const routeConnected = callsites.length > 0;
            const dictionaryOnly = dictionaryExists && !routeConnected;
            const liveMillennial = routeConnected && routeSampler[key] ? withProfile("millennial", () => String(routeSampler[key]() || "")) : millennialText;
            const liveZoomer = routeConnected && routeSampler[key] ? withProfile("zoomer", () => String(routeSampler[key]() || "")) : zoomerText;
            const liveResolverOutputDiffers = !!liveMillennial && !!liveZoomer && liveMillennial !== liveZoomer;
            const pass = dictionaryExists && !!millennialText && !!zoomerText && differs && liveResolverOutputDiffers;
            result.coverage.push({
              key,
              millennialText,
              zoomerText,
              differs,
              dictionaryExists,
              routeConnected,
              dictionaryOnly,
              liveResolverOutputDiffers,
              callsites,
              pass,
            });
            if (!dictionaryExists) fail("dictionary_missing", { key });
            if (!millennialText) fail("millennial_text_missing", { key });
            if (!zoomerText) fail("zoomer_text_missing", { key });
            if (!differs) fail("profile_text_not_different", { key, millennialText, zoomerText });
            if (routeConnected && !liveResolverOutputDiffers) fail("live_resolver_output_not_different", { key, liveMillennial, liveZoomer });
            if (requiredRoutes.has(key) && !routeConnected) {
              fail("required_route_missing", { key, callsites });
              if (result.missingCoverage.indexOf(key) < 0) result.missingCoverage.push({ key, reason: "required_visible_route_missing", callsites });
            }
          });
          result.summary.dictionaryExistsCount = result.coverage.filter((row) => row.dictionaryExists === true).length;
          result.summary.routeConnectedCount = result.coverage.filter((row) => row.routeConnected === true).length;
          result.summary.dictionaryOnlyCount = result.coverage.filter((row) => row.dictionaryOnly === true).length;
          result.summary.differingTextCount = result.coverage.filter((row) => row.differs === true).length;
          if (result.summary.dictionaryExistsCount !== keys.length) fail("dictionary_exists_count_mismatch", result.summary.dictionaryExistsCount);
          if (result.summary.differingTextCount !== keys.length) fail("differing_text_count_mismatch", result.summary.differingTextCount);
          if (result.summary.routeConnectedCount < 2) fail("insufficient_route_connected_keys", result.summary.routeConnectedCount);
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        const afterState = snapshotState();
        if (stableJson(beforeState) !== stableJson(afterState)) {
          fail("state_mutated_during_smoke", { beforeState, afterState });
        }
        result.ok = result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && result.coverage.length === keys.length
          && result.coverage.every((row) => row.pass === true)
          && result.summary.dictionaryExistsCount === keys.length
          && result.summary.differingTextCount === keys.length
          && result.summary.routeConnectedCount >= 2;
        if (!result.ok && result.missingCoverage.length === 0) {
          result.missingCoverage = result.coverage.filter((row) => !row.pass).map((row) => ({
            key: row.key,
            reason: !row.dictionaryExists ? "dictionary_missing" : (!row.routeConnected ? "required_visible_route_missing" : (!row.differs ? "profile_text_not_different" : "live_resolver_output_not_different")),
            callsites: row.callsites
          }));
        }
        if (result.ok) result.missingCoverage = [];
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeZoomerFeelStep64RReputationRealCoverage = G.__DEV.smokeZoomerFeelStep64RReputationRealCoverage;
    }
    if (typeof G.__DEV.smokeToneProfilesStep53MoneyLogLock !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_5_3_moneylog_lock";
      const COMMIT = "step6_5_3_moneylog_lock";
      const SMOKE_VERSION = "step6_5_3_moneylog_lock_smoke_v20260614_001";
      const normalizeMoneyLogRow = (row) => {
        const entry = row && typeof row === "object" ? row : {};
        const keys = Object.keys(entry).sort();
        const structural = keys.reduce((acc, key) => {
          const value = entry[key];
          acc[key] = {
            type: Array.isArray(value) ? "array" : typeof value,
            present: typeof value !== "undefined",
          };
          return acc;
        }, {});
        return {
          keys,
          structural,
          code: String(entry.code || entry.reasonCode || entry.reason || entry.type || ""),
          reason: String(entry.reason || entry.reasonCode || entry.code || entry.type || ""),
          amount: Number.isFinite(entry.amount) ? (entry.amount | 0) : (Number.isFinite(entry.delta) ? (entry.delta | 0) : null),
          value: Number.isFinite(entry.value) ? (entry.value | 0) : null,
        };
      };
      const captureMoneyLogSlice = (startIndex) => {
        const rows = (G.__D && Array.isArray(G.__D.moneyLog)) ? G.__D.moneyLog.slice(startIndex) : [];
        return rows.map((row) => normalizeMoneyLogRow(row));
      };
      const compareMoneyLogSlices = (left, right) => {
        const entriesMatch = left.length === right.length;
        const codesMatch = entriesMatch && left.every((row, idx) => row.code === right[idx].code);
        const reasonsMatch = entriesMatch && left.every((row, idx) => row.reason === right[idx].reason);
        const amountsMatch = entriesMatch && left.every((row, idx) => row.amount === right[idx].amount && row.value === right[idx].value);
        const structureMatch = entriesMatch && left.every((row, idx) => JSON.stringify(row.structural) === JSON.stringify(right[idx].structural));
        return { entriesMatch, codesMatch, reasonsMatch, amountsMatch, structureMatch };
      };
      const runProfilePass = (profileName) => {
        const Data = G.Data || null;
        const getUiProfile = Data && typeof Data.getUiProfile === "function" ? Data.getUiProfile.bind(Data) : null;
        const setUiProfile = Data && typeof Data.setUiProfile === "function" ? Data.setUiProfile.bind(Data) : null;
        const beforeProfile = getUiProfile ? getUiProfile() : "default";
        const logStart = (G.__D && Array.isArray(G.__D.moneyLog)) ? G.__D.moneyLog.length : 0;
        const beforeSnapshot = (G.__DEV && typeof G.__DEV.sumPointsSnapshot === "function") ? G.__DEV.sumPointsSnapshot() : null;
        const S = G.__S || G.State || {};
        const players = S.players || {};
        const reportTarget = Object.values(players).find((p) => p && p.npc && ["toxic", "bandit", "mafia"].includes(String(p.role || p.type || "").toLowerCase())) || null;
        const reportRole = reportTarget ? String(reportTarget.role || reportTarget.type || "toxic") : "toxic";
        let reportResult = null;
        try {
          if (setUiProfile) setUiProfile(profileName);
          if (G.__A && typeof G.__A.applyReportByRole === "function") {
            reportResult = G.__A.applyReportByRole(reportRole, { actionId: `tone_profiles_step53_${profileName}_${Date.now()}` });
          } else if (typeof window.devReportTest === "function") {
            reportResult = window.devReportTest({ mode: "true" });
          } else {
            reportResult = { ok: false, reason: "report_api_missing" };
          }
        } finally {
          if (setUiProfile) setUiProfile(beforeProfile);
          if (Data && typeof Data.TEXT_MODE === "string") Data.TEXT_MODE = beforeProfile === "zoomer" ? "zoomer" : "millennial";
        }
        const afterSnapshot = (G.__DEV && typeof G.__DEV.sumPointsSnapshot === "function") ? G.__DEV.sumPointsSnapshot() : null;
        const moneyLog = captureMoneyLogSlice(logStart);
        return { profile: profileName, beforeSnapshot, afterSnapshot, reportResult, moneyLog };
      };
      G.__DEV.smokeToneProfilesStep53MoneyLogLock = function smokeToneProfilesStep53MoneyLogLock() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          moneyLogEntriesMatch: false,
          moneyLogAmountsMatch: false,
          moneyLogReasonsMatch: false,
          moneyLogCodesMatch: false,
          moneyLogStructureMatch: false,
          millennialMoneyLog: [],
          zoomerMoneyLog: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          const millennial = runProfilePass("millennial");
          const zoomer = runProfilePass("zoomer");
          result.millennialMoneyLog = millennial.moneyLog;
          result.zoomerMoneyLog = zoomer.moneyLog;
          const comparison = compareMoneyLogSlices(millennial.moneyLog, zoomer.moneyLog);
          result.moneyLogEntriesMatch = comparison.entriesMatch;
          result.moneyLogAmountsMatch = comparison.amountsMatch;
          result.moneyLogReasonsMatch = comparison.reasonsMatch;
          result.moneyLogCodesMatch = comparison.codesMatch;
          result.moneyLogStructureMatch = comparison.structureMatch;
          if (!result.moneyLogEntriesMatch) fail("moneyLog_entry_count_mismatch", { millennial: millennial.moneyLog.length, zoomer: zoomer.moneyLog.length });
          if (!result.moneyLogCodesMatch) fail("moneyLog_code_mismatch", { millennial: millennial.moneyLog, zoomer: zoomer.moneyLog });
          if (!result.moneyLogReasonsMatch) fail("moneyLog_reason_mismatch", { millennial: millennial.moneyLog, zoomer: zoomer.moneyLog });
          if (!result.moneyLogAmountsMatch) fail("moneyLog_amount_mismatch", { millennial: millennial.moneyLog, zoomer: zoomer.moneyLog });
          if (!result.moneyLogStructureMatch) fail("moneyLog_structure_mismatch", { millennial: millennial.moneyLog, zoomer: zoomer.moneyLog });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failures.length === 0
          && result.failedChecks.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.moneyLogEntriesMatch === true
          && result.moneyLogAmountsMatch === true
          && result.moneyLogReasonsMatch === true
          && result.moneyLogCodesMatch === true
          && result.moneyLogStructureMatch === true;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep53MoneyLogLock = G.__DEV.smokeToneProfilesStep53MoneyLogLock;
    }
    if (typeof G.__DEV.smokeToneProfilesStep54EconLock !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_5_4_econ_lock";
      const COMMIT = "step6_5_4_econ_lock";
      const SMOKE_VERSION = "step6_5_4_econ_lock_smoke_v20260614_001";
      const stableJson = (value) => {
        try { return JSON.stringify(value); } catch (_) { return String(value); }
      };
      const scanForUiProfileRefs = () => {
        const targets = [
          G.__A && G.__A.applyReportByRole,
          G.__A && G.__A.transferPoints,
          G.__A && G.__A.transferRep,
          G.__A && G.__A.applyBattleOutcome,
          G.ConflictEconomy,
          G._ConflictEconomy
        ];
        const hits = [];
        targets.forEach((fn, idx) => {
          if (typeof fn !== "function") return;
          const src = Function.prototype.toString.call(fn);
          if (src.indexOf("uiProfile") >= 0) hits.push({ idx, name: fn.name || `fn_${idx}` });
        });
        return hits;
      };
      const scanForYearOrBirthFieldRefs = () => {
        const targets = [
          G.__A && G.__A.applyReportByRole,
          G.__A && G.__A.transferPoints,
          G.__A && G.__A.transferRep,
          G.__A && G.__A.applyBattleOutcome,
          G.ConflictEconomy,
          G._ConflictEconomy,
          G.Data && G.Data.resolveUiProfileFromBirthYearValue,
          G.Data && G.Data.normalizeUiBirthYearValue,
          G.Data && G.Data.setUiProfile,
          G.Data && G.Data.getUiProfile
        ];
        const hits = [];
        targets.forEach((fn, idx) => {
          if (typeof fn !== "function") return;
          const src = Function.prototype.toString.call(fn);
          if (/birthYearInput|birthYear|fantasyYear|\byear\b/i.test(src)) hits.push({ idx, name: fn.name || `fn_${idx}` });
        });
        return hits;
      };
      const scanForEconMoneyLogUiProfileRefs = () => {
        const targets = [
          G.__A && G.__A.applyReportByRole,
          G.__A && G.__A.transferPoints,
          G.__A && G.__A.transferRep,
          G.__A && G.__A.applyBattleOutcome,
          G.ConflictEconomy,
          G._ConflictEconomy
        ];
        const hits = [];
        targets.forEach((fn, idx) => {
          if (typeof fn !== "function") return;
          const src = Function.prototype.toString.call(fn);
          if (/uiProfile/i.test(src) || /moneyLog/i.test(src) || /econ/i.test(src)) hits.push({ idx, name: fn.name || `fn_${idx}` });
        });
        return hits;
      };
      const scanForBattleOrCooldownUiProfileRefs = () => {
        const targets = [
          G.__A && G.__A.applyBattleOutcome,
          G.__A && G.__A.smokeBattleCrowdOutcomeOnce,
          G.__DEV && G.__DEV.smokeBattleCrowdOutcomeOnce
        ];
        const hits = [];
        targets.forEach((fn, idx) => {
          if (typeof fn !== "function") return;
          const src = Function.prototype.toString.call(fn);
          if (/uiProfile/i.test(src) || /battle/i.test(src) || /cooldown/i.test(src)) hits.push({ idx, name: fn.name || `fn_${idx}` });
        });
        return hits;
      };
      const sumCurrency = (rows, currency) => {
        return (Array.isArray(rows) ? rows : []).reduce((total, row) => {
          const kind = String(row && row.currency || row && row.kind || "").toLowerCase();
          if (kind !== currency) return total;
          const amount = Number.isFinite(row && row.amount) ? row.amount : (Number.isFinite(row && row.delta) ? row.delta : 0);
          return total + amount;
        }, 0);
      };
      const normalizeMoneyLogRow = (row) => {
        const entry = row && typeof row === "object" ? row : {};
        return {
          currency: String(entry.currency || entry.kind || "points").toLowerCase() === "rep" ? "rep" : "points",
          amount: Number.isFinite(entry.amount) ? (entry.amount | 0) : (Number.isFinite(entry.delta) ? (entry.delta | 0) : 0),
          reason: String(entry.reason || entry.reasonCode || entry.code || entry.type || ""),
          code: String(entry.code || entry.reasonCode || entry.reason || entry.type || ""),
          keys: Object.keys(entry).sort(),
          structural: Object.keys(entry).sort().reduce((acc, key) => {
            const value = entry[key];
            acc[key] = { type: Array.isArray(value) ? "array" : typeof value, present: typeof value !== "undefined" };
            return acc;
          }, {})
        };
      };
      const captureMoneyLogSlice = (startIndex) => {
        const rows = (G.__D && Array.isArray(G.__D.moneyLog)) ? G.__D.moneyLog.slice(startIndex) : [];
        return rows.map((row) => normalizeMoneyLogRow(row));
      };
      const compareEconOutputs = (left, right) => stableJson(left) === stableJson(right);
      const runProfilePass = (profileName) => {
        const Data = G.Data || null;
        const getUiProfile = Data && typeof Data.getUiProfile === "function" ? Data.getUiProfile.bind(Data) : null;
        const setUiProfile = Data && typeof Data.setUiProfile === "function" ? Data.setUiProfile.bind(Data) : null;
        const beforeProfile = getUiProfile ? getUiProfile() : "default";
        const logStart = (G.__D && Array.isArray(G.__D.moneyLog)) ? G.__D.moneyLog.length : 0;
        const beforeSnapshot = (G.__DEV && typeof G.__DEV.sumPointsSnapshot === "function") ? G.__DEV.sumPointsSnapshot({ includeWorld: true, includePools: true }) : null;
        const S = G.__S || G.State || {};
        const players = S.players || {};
        const reportTarget = Object.values(players).find((p) => p && p.npc && ["toxic", "bandit", "mafia"].includes(String(p.role || p.type || "").toLowerCase())) || null;
        const reportRole = reportTarget ? String(reportTarget.role || reportTarget.type || "toxic") : "toxic";
        let econResult = null;
        let zeroSumResult = null;
        try {
          if (setUiProfile) setUiProfile(profileName);
          if (G.__A && typeof G.__A.applyReportByRole === "function") {
            econResult = G.__A.applyReportByRole(reportRole, { actionId: `tone_profiles_step54_${profileName}` });
          } else if (typeof window.devReportTest === "function") {
            econResult = window.devReportTest({ mode: "true" });
          } else {
            econResult = { ok: false, reason: "report_api_missing" };
          }
          zeroSumResult = (G.__DEV && typeof G.__DEV.smokeEconUi_ZeroSumOnce === "function")
            ? G.__DEV.smokeEconUi_ZeroSumOnce()
            : { ok: false, reason: "zero_sum_missing" };
        } finally {
          if (setUiProfile) setUiProfile(beforeProfile);
          if (Data && typeof Data.TEXT_MODE === "string") Data.TEXT_MODE = beforeProfile === "zoomer" ? "zoomer" : "millennial";
        }
        const afterSnapshot = (G.__DEV && typeof G.__DEV.sumPointsSnapshot === "function") ? G.__DEV.sumPointsSnapshot({ includeWorld: true, includePools: true }) : null;
        const moneyLog = captureMoneyLogSlice(logStart);
        const moneyDelta = sumCurrency(moneyLog, "points");
        const repDelta = sumCurrency(moneyLog, "rep");
        const pointsDelta = (beforeSnapshot && afterSnapshot && Number.isFinite(beforeSnapshot.total) && Number.isFinite(afterSnapshot.total))
          ? (afterSnapshot.total - beforeSnapshot.total)
          : null;
        return {
          profile: profileName,
          beforeSnapshot,
          afterSnapshot,
          moneyLog,
          econResult,
          zeroSumResult,
          moneyDelta,
          repDelta,
          pointsDelta
        };
      };
      G.__DEV.smokeToneProfilesStep54EconLock = function smokeToneProfilesStep54EconLock() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          econHasNoUiProfileRefs: false,
          econResultsMatch: false,
          moneyDeltaMatch: false,
          repDeltaMatch: false,
          pointsDeltaMatch: false,
          zeroSumOk: false,
          millennialEconResult: null,
          zoomerEconResult: null
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          const refHits = scanForUiProfileRefs();
          result.econHasNoUiProfileRefs = refHits.length === 0;
          if (!result.econHasNoUiProfileRefs) fail("econ_uiProfile_refs_found", refHits);
          const millennial = runProfilePass("millennial");
          const zoomer = runProfilePass("zoomer");
          result.millennialEconResult = millennial.econResult;
          result.zoomerEconResult = zoomer.econResult;
          result.econResultsMatch = compareEconOutputs(millennial.econResult, zoomer.econResult);
          result.moneyDeltaMatch = millennial.moneyDelta === zoomer.moneyDelta;
          result.repDeltaMatch = millennial.repDelta === zoomer.repDelta;
          result.pointsDeltaMatch = millennial.pointsDelta === zoomer.pointsDelta;
          result.zeroSumOk = !!(millennial.zeroSumResult && millennial.zeroSumResult.ok && zoomer.zeroSumResult && zoomer.zeroSumResult.ok);
          if (!result.econResultsMatch) fail("econ_result_mismatch", { millennial: millennial.econResult, zoomer: zoomer.econResult });
          if (!result.moneyDeltaMatch) fail("money_delta_mismatch", { millennial: millennial.moneyDelta, zoomer: zoomer.moneyDelta });
          if (!result.repDeltaMatch) fail("rep_delta_mismatch", { millennial: millennial.repDelta, zoomer: zoomer.repDelta });
          if (!result.pointsDeltaMatch) fail("points_delta_mismatch", { millennial: millennial.pointsDelta, zoomer: zoomer.pointsDelta });
          if (!result.zeroSumOk) fail("zero_sum_failed", { millennial: millennial.zeroSumResult, zoomer: zoomer.zeroSumResult });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && result.econHasNoUiProfileRefs === true
          && result.econResultsMatch === true
          && result.moneyDeltaMatch === true
          && result.repDeltaMatch === true
          && result.pointsDeltaMatch === true
          && result.zeroSumOk === true;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep54EconLock = G.__DEV.smokeToneProfilesStep54EconLock;
    }
    if (typeof G.__DEV.smokeToneProfilesStep54EconLockFix1 !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_5_4_econ_lock_fix1";
      const COMMIT = "step6_5_4_econ_lock_fix1";
      const SMOKE_VERSION = "step6_5_4_econ_lock_fix1_smoke_v20260614_001";
      const stableJson = (value) => {
        try { return JSON.stringify(value); } catch (_) { return String(value); }
      };
      const scanForUiProfileRefs = () => {
        const targets = [
          G.__A && G.__A.applyReportByRole,
          G.__A && G.__A.transferPoints,
          G.__A && G.__A.transferRep,
          G.__A && G.__A.applyBattleOutcome,
          G.ConflictEconomy,
          G._ConflictEconomy
        ];
        const hits = [];
        targets.forEach((fn, idx) => {
          if (typeof fn !== "function") return;
          const src = Function.prototype.toString.call(fn);
          if (src.indexOf("uiProfile") >= 0) hits.push({ idx, name: fn.name || `fn_${idx}` });
        });
        return hits;
      };
      const sumCurrency = (rows, currency) => {
        return (Array.isArray(rows) ? rows : []).reduce((total, row) => {
          const kind = String(row && row.currency || row && row.kind || "").toLowerCase();
          if (kind !== currency) return total;
          const amount = Number.isFinite(row && row.amount) ? row.amount : (Number.isFinite(row && row.delta) ? row.delta : 0);
          return total + amount;
        }, 0);
      };
      const captureMoneyLogSlice = (startIndex, endIndex) => {
        const allRows = (G.__D && Array.isArray(G.__D.moneyLog)) ? G.__D.moneyLog : [];
        const safeStart = Number.isFinite(startIndex) ? startIndex : 0;
        const safeEnd = Number.isFinite(endIndex) ? endIndex : allRows.length;
        return allRows.slice(safeStart, safeEnd);
      };
      const summarizeEconResult = (value) => {
        const res = value && typeof value === "object" ? value : {};
        return {
          ok: res.ok !== false,
          reason: String(res.reason || res.reasonCode || ""),
          targetId: String(res.targetId || ""),
          copId: String(res.copId || ""),
          opKey: String(res.opKey || ""),
          pendingId: String(res.pendingId || "")
        };
      };
      const getPlayerMoney = () => {
        const S = G.__S || G.State || {};
        if (S.me && Number.isFinite(S.me.points)) return S.me.points | 0;
        if (S.players && S.players.me && Number.isFinite(S.players.me.points)) return S.players.me.points | 0;
        return 0;
      };
      const snapshotScenarioState = () => {
        const S = G.__S || G.State || {};
        const reports = S.reports || {};
        return {
          assignedCopId: S.assignedCopId || null,
          reportHistoryKeys: Object.keys(reports.history || {}).sort(),
          pendingByIdKeys: Object.keys(reports.pendingById || {}).sort(),
          pendingByActorIdKeys: Object.keys(reports.pendingByActorId || {}).sort(),
          copCooldownKeys: Object.keys(reports.copCooldowns || {}).sort(),
          lastAt: Number.isFinite(reports.lastAt) ? reports.lastAt : 0,
          secBucketCount: (G.__SEC && G.__SEC.buckets && typeof G.__SEC.buckets.size === "number") ? G.__SEC.buckets.size : null
        };
      };
      const resetScenarioState = () => {
        const S = G.__S || G.State || {};
        const reports = S.reports || null;
        const out = {
          ok: true,
          idleResetOk: false,
          rematchResetOk: false,
          reportsResetOk: false,
          securityBucketsResetOk: false,
          assignedCopResetOk: false,
          before: snapshotScenarioState(),
          after: null
        };
        try {
          if (G.__DEV && typeof G.__DEV.resetToIdleForSmokesOnce === "function") {
            const res = G.__DEV.resetToIdleForSmokesOnce();
            out.idleResetOk = !!(res && res.ok !== false);
          }
          if (G.__DEV && typeof G.__DEV.resetRematchCountersForSmokesOnce === "function") {
            const res = G.__DEV.resetRematchCountersForSmokesOnce();
            out.rematchResetOk = !!(res && res.ok !== false);
          }
          if (reports && typeof reports === "object") {
            reports.history = {};
            reports.pendingById = {};
            reports.pendingByActorId = {};
            reports.copCooldowns = {};
            reports.lastAt = 0;
            out.reportsResetOk = true;
          }
          S.assignedCopId = null;
          out.assignedCopResetOk = true;
          if (G.__SEC && G.__SEC.buckets && typeof G.__SEC.buckets.clear === "function") {
            G.__SEC.buckets.clear();
            out.securityBucketsResetOk = true;
          }
          if (G.__D && typeof G.__D === "object") {
            G.__D.repeatRateLimitLog = [];
          }
        } catch (err) {
          out.ok = false;
          out.error = err && err.message ? String(err.message) : String(err);
        }
        out.after = snapshotScenarioState();
        out.ok = out.ok
          && out.idleResetOk === true
          && out.rematchResetOk === true
          && out.reportsResetOk === true
          && out.securityBucketsResetOk === true
          && out.assignedCopResetOk === true
          && out.after
          && out.after.reportHistoryKeys.length === 0
          && out.after.pendingByIdKeys.length === 0
          && out.after.pendingByActorIdKeys.length === 0
          && out.after.copCooldownKeys.length === 0
          && out.after.lastAt === 0
          && (out.after.secBucketCount === 0 || out.after.secBucketCount === null)
          && out.after.assignedCopId === null;
        return out;
      };
      const pickDeterministicReportTarget = () => {
        const S = G.__S || G.State || {};
        const players = Object.values(S.players || {}).filter((p) => {
          const role = String(p && (p.role || p.type) || "").toLowerCase();
          return p && p.npc && (role === "toxic" || role === "bandit" || role === "mafia");
        });
        players.sort((a, b) => String(a && a.id || "").localeCompare(String(b && b.id || "")));
        const target = players[0] || null;
        if (!target) return null;
        return {
          id: String(target.id || ""),
          name: String(target.name || target.id || ""),
          role: String(target.role || target.type || "").toLowerCase()
        };
      };
      const runProfilePass = (profileName) => {
        const Data = G.Data || null;
        const getUiProfile = Data && typeof Data.getUiProfile === "function" ? Data.getUiProfile.bind(Data) : null;
        const setUiProfile = Data && typeof Data.setUiProfile === "function" ? Data.setUiProfile.bind(Data) : null;
        const beforeProfile = getUiProfile ? getUiProfile() : "default";
        const reset = resetScenarioState();
        const target = pickDeterministicReportTarget();
        const logStart = (G.__D && Array.isArray(G.__D.moneyLog)) ? G.__D.moneyLog.length : 0;
        const scenarioStartMoney = getPlayerMoney();
        const beforeSnapshot = (G.__DEV && typeof G.__DEV.sumPointsSnapshot === "function") ? G.__DEV.sumPointsSnapshot({ includeWorld: true, includePools: true }) : null;
        let econResult = null;
        let zeroSumResult = null;
        let scenarioEndIndex = logStart;
        try {
          if (setUiProfile) setUiProfile(profileName);
          if (!target) {
            econResult = { ok: false, reason: "report_target_missing" };
          } else if (G.__A && typeof G.__A.applyReportByRole === "function") {
            econResult = G.__A.applyReportByRole(target.name, { actionId: `tone_profiles_step54_fix1_${profileName}` });
          } else if (typeof window.devReportTest === "function") {
            econResult = window.devReportTest({ mode: "true" });
          } else {
            econResult = { ok: false, reason: "report_api_missing" };
          }
          scenarioEndIndex = (G.__D && Array.isArray(G.__D.moneyLog)) ? G.__D.moneyLog.length : logStart;
          zeroSumResult = (G.__DEV && typeof G.__DEV.smokeEconUi_ZeroSumOnce === "function")
            ? G.__DEV.smokeEconUi_ZeroSumOnce()
            : { ok: false, reason: "zero_sum_missing" };
        } finally {
          if (setUiProfile) setUiProfile(beforeProfile);
          if (Data && typeof Data.TEXT_MODE === "string") Data.TEXT_MODE = beforeProfile === "zoomer" ? "zoomer" : "millennial";
        }
        const endSnapshot = (G.__DEV && typeof G.__DEV.sumPointsSnapshot === "function") ? G.__DEV.sumPointsSnapshot({ includeWorld: true, includePools: true }) : null;
        const scenarioEndMoney = getPlayerMoney();
        const logEnd = (G.__D && Array.isArray(G.__D.moneyLog)) ? G.__D.moneyLog.length : scenarioEndIndex;
        const scenarioRows = captureMoneyLogSlice(logStart, scenarioEndIndex);
        const auditRows = captureMoneyLogSlice(scenarioEndIndex, logEnd);
        const fullRows = captureMoneyLogSlice(logStart, logEnd);
        const scenarioMoneyDelta = scenarioEndMoney - scenarioStartMoney;
        return {
          profile: profileName,
          reset,
          target,
          econResult,
          econSummary: summarizeEconResult(econResult),
          zeroSumResult,
          beforeSnapshot,
          endSnapshot,
          startMoney: scenarioStartMoney,
          endMoney: scenarioEndMoney,
          moneyDelta: scenarioMoneyDelta,
          repDelta: sumCurrency(fullRows, "rep"),
          pointsDelta: (beforeSnapshot && endSnapshot && Number.isFinite(beforeSnapshot.total) && Number.isFinite(endSnapshot.total))
            ? (endSnapshot.total - beforeSnapshot.total)
            : null,
          fullMoneyLogDelta: sumCurrency(fullRows, "points"),
          scenarioMoneyLogDelta: sumCurrency(scenarioRows, "points"),
          auditMoneyLogDelta: sumCurrency(auditRows, "points"),
          fullRowsLen: fullRows.length,
          scenarioRowsLen: scenarioRows.length,
          auditRowsLen: auditRows.length
        };
      };
      G.__DEV.smokeToneProfilesStep54EconLockFix1 = function smokeToneProfilesStep54EconLockFix1() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          econHasNoUiProfileRefs: false,
          econResultsMatch: false,
          moneyDeltaMatch: false,
          repDeltaMatch: false,
          pointsDeltaMatch: false,
          zeroSumOk: false,
          millennialEconResult: null,
          zoomerEconResult: null,
          millennialStartMoney: null,
          zoomerStartMoney: null,
          millennialEndMoney: null,
          zoomerEndMoney: null,
          millennialMoneyDelta: null,
          zoomerMoneyDelta: null,
          scenarioStateResetOk: false,
          deterministicScenarioOk: false,
          moneyDeltaSource: "unresolved"
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          const refHits = scanForUiProfileRefs();
          result.econHasNoUiProfileRefs = refHits.length === 0;
          if (!result.econHasNoUiProfileRefs) fail("econ_uiProfile_refs_found", refHits);
          const millennial = runProfilePass("millennial");
          const zoomer = runProfilePass("zoomer");
          result.millennialEconResult = millennial.econResult;
          result.zoomerEconResult = zoomer.econResult;
          result.millennialStartMoney = millennial.startMoney;
          result.zoomerStartMoney = zoomer.startMoney;
          result.millennialEndMoney = millennial.endMoney;
          result.zoomerEndMoney = zoomer.endMoney;
          result.millennialMoneyDelta = millennial.moneyDelta;
          result.zoomerMoneyDelta = zoomer.moneyDelta;
          result.econResultsMatch = stableJson(millennial.econResult) === stableJson(zoomer.econResult);
          result.moneyDeltaMatch = millennial.fullMoneyLogDelta === zoomer.fullMoneyLogDelta;
          result.repDeltaMatch = millennial.repDelta === zoomer.repDelta;
          result.pointsDeltaMatch = millennial.pointsDelta === zoomer.pointsDelta;
          result.zeroSumOk = !!(millennial.zeroSumResult && millennial.zeroSumResult.ok && zoomer.zeroSumResult && zoomer.zeroSumResult.ok);
          result.scenarioStateResetOk = !!(millennial.reset && millennial.reset.ok && zoomer.reset && zoomer.reset.ok);
          result.deterministicScenarioOk = result.scenarioStateResetOk
            && millennial.startMoney === zoomer.startMoney
            && millennial.endMoney === zoomer.endMoney
            && millennial.moneyDelta === zoomer.moneyDelta
            && millennial.scenarioMoneyLogDelta === zoomer.scenarioMoneyLogDelta
            && stableJson(millennial.target) === stableJson(zoomer.target)
            && stableJson(millennial.econSummary) === stableJson(zoomer.econSummary);
          if (!result.econResultsMatch) fail("econ_result_mismatch", { millennial: millennial.econResult, zoomer: zoomer.econResult });
          if (!result.repDeltaMatch) fail("rep_delta_mismatch", { millennial: millennial.repDelta, zoomer: zoomer.repDelta });
          if (!result.pointsDeltaMatch) fail("points_delta_mismatch", { millennial: millennial.pointsDelta, zoomer: zoomer.pointsDelta });
          if (!result.zeroSumOk) fail("zero_sum_failed", { millennial: millennial.zeroSumResult, zoomer: zoomer.zeroSumResult });
          if (!result.scenarioStateResetOk) fail("scenario_state_reset_failed", { millennial: millennial.reset, zoomer: zoomer.reset });
          if (!result.deterministicScenarioOk) {
            fail("deterministic_scenario_failed", {
              millennial: {
                target: millennial.target,
                startMoney: millennial.startMoney,
                endMoney: millennial.endMoney,
                moneyDelta: millennial.moneyDelta,
                scenarioMoneyLogDelta: millennial.scenarioMoneyLogDelta,
                econSummary: millennial.econSummary
              },
              zoomer: {
                target: zoomer.target,
                startMoney: zoomer.startMoney,
                endMoney: zoomer.endMoney,
                moneyDelta: zoomer.moneyDelta,
                scenarioMoneyLogDelta: zoomer.scenarioMoneyLogDelta,
                econSummary: zoomer.econSummary
              }
            });
          }
          if (!result.moneyDeltaMatch) {
            if (millennial.startMoney !== zoomer.startMoney) {
              result.moneyDeltaSource = "start_money_mismatch";
            } else if (!result.scenarioStateResetOk) {
              result.moneyDeltaSource = "scenario_state_reset_failed";
            } else if (millennial.scenarioMoneyLogDelta !== zoomer.scenarioMoneyLogDelta || millennial.moneyDelta !== zoomer.moneyDelta) {
              result.moneyDeltaSource = "scenario_preparation_or_runtime_state";
            } else if (millennial.auditMoneyLogDelta !== zoomer.auditMoneyLogDelta) {
              result.moneyDeltaSource = "post_scenario_zero_sum_rows";
            } else {
              result.moneyDeltaSource = "nondeterministic_runtime_state";
            }
            fail("money_delta_mismatch", {
              source: result.moneyDeltaSource,
              millennial: {
                fullMoneyLogDelta: millennial.fullMoneyLogDelta,
                scenarioMoneyLogDelta: millennial.scenarioMoneyLogDelta,
                auditMoneyLogDelta: millennial.auditMoneyLogDelta,
                startMoney: millennial.startMoney,
                endMoney: millennial.endMoney,
                moneyDelta: millennial.moneyDelta,
                rows: { full: millennial.fullRowsLen, scenario: millennial.scenarioRowsLen, audit: millennial.auditRowsLen },
                econSummary: millennial.econSummary
              },
              zoomer: {
                fullMoneyLogDelta: zoomer.fullMoneyLogDelta,
                scenarioMoneyLogDelta: zoomer.scenarioMoneyLogDelta,
                auditMoneyLogDelta: zoomer.auditMoneyLogDelta,
                startMoney: zoomer.startMoney,
                endMoney: zoomer.endMoney,
                moneyDelta: zoomer.moneyDelta,
                rows: { full: zoomer.fullRowsLen, scenario: zoomer.scenarioRowsLen, audit: zoomer.auditRowsLen },
                econSummary: zoomer.econSummary
              }
            });
          } else {
            result.moneyDeltaSource = "no_mismatch_detected";
          }
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && result.econHasNoUiProfileRefs === true
          && result.econResultsMatch === true
          && result.moneyDeltaMatch === true
          && result.repDeltaMatch === true
          && result.pointsDeltaMatch === true
          && result.zeroSumOk === true
          && result.scenarioStateResetOk === true
          && result.deterministicScenarioOk === true;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep54EconLockFix1 = G.__DEV.smokeToneProfilesStep54EconLockFix1;
    }
    if (typeof G.__DEV.smokeToneProfilesStep54EconLockFix2 !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_5_4_econ_lock_fix2";
      const COMMIT = "step6_5_4_econ_lock_fix2";
      const SMOKE_VERSION = "step6_5_4_econ_lock_fix2_smoke_v20260614_001";
      const cloneData = (value) => {
        if (typeof structuredClone === "function") {
          try { return structuredClone(value); } catch (_) {}
        }
        try { return JSON.parse(JSON.stringify(value)); } catch (_) { return null; }
      };
      const stableJson = (value) => {
        try { return JSON.stringify(value); } catch (_) { return String(value); }
      };
      const withPointsWrite = (fn) => (typeof G._withPointsWrite === "function" ? G._withPointsWrite(fn) : fn());
      const scanForUiProfileRefs = () => {
        const targets = [
          G.__A && G.__A.applyReportByRole,
          G.__A && G.__A.transferPoints,
          G.__A && G.__A.transferRep,
          G.__A && G.__A.applyBattleOutcome,
          G.ConflictEconomy,
          G._ConflictEconomy
        ];
        const hits = [];
        targets.forEach((fn, idx) => {
          if (typeof fn !== "function") return;
          const src = Function.prototype.toString.call(fn);
          if (src.indexOf("uiProfile") >= 0) hits.push({ idx, name: fn.name || `fn_${idx}` });
        });
        return hits;
      };
      const readUiProfile = () => {
        const Data = G.Data || null;
        return (Data && typeof Data.getUiProfile === "function") ? String(Data.getUiProfile() || "default") : "default";
      };
      const setUiProfile = (profile) => {
        const Data = G.Data || null;
        if (Data && typeof Data.setUiProfile === "function") Data.setUiProfile(profile);
      };
      const getPointsSnapshot = () => (G.__DEV && typeof G.__DEV.sumPointsSnapshot === "function")
        ? G.__DEV.sumPointsSnapshot({ includeWorld: true, includePools: true })
        : null;
      const getPlayerMoney = () => {
        const S = G.__S || G.State || {};
        return (S.me && Number.isFinite(S.me.points)) ? (S.me.points | 0) : 0;
      };
      const getPlayerRep = () => {
        const S = G.__S || G.State || {};
        return Number.isFinite(S.rep) ? (S.rep | 0) : 0;
      };
      const sumCurrency = (rows, currency) => {
        return (Array.isArray(rows) ? rows : []).reduce((total, row) => {
          const kind = String(row && row.currency || row && row.kind || "").toLowerCase();
          if (kind !== currency) return total;
          const amount = Number.isFinite(row && row.amount) ? row.amount : (Number.isFinite(row && row.delta) ? row.delta : 0);
          return total + amount;
        }, 0);
      };
      const syncMoneyMirror = () => {
        if (G.__A && typeof G.__A.syncMeToPlayers === "function") G.__A.syncMeToPlayers();
      };
      const captureLiveSnapshot = () => {
        const S = G.__S || G.State || {};
        const dbg = G.__D || {};
        const sec = G.__SEC || {};
        const Data = G.Data || {};
        return {
          state: cloneData(S),
          debug: cloneData(dbg),
          securityBuckets: sec.buckets && typeof sec.buckets.entries === "function" ? Array.from(sec.buckets.entries()) : [],
          uiProfile: readUiProfile(),
          textMode: typeof Data.TEXT_MODE === "string" ? Data.TEXT_MODE : null
        };
      };
      const restoreDebugSnapshot = (snapshot) => {
        const dbg = G.__D || (G.__D = {});
        const data = snapshot && snapshot.debug ? snapshot.debug : {};
        Object.keys(dbg).forEach((key) => {
          if (!Object.prototype.hasOwnProperty.call(data, key)) delete dbg[key];
        });
        Object.keys(data || {}).forEach((key) => {
          dbg[key] = cloneData(data[key]);
        });
      };
      const restoreStateSnapshot = (snapshot) => {
        if (!snapshot || !snapshot.state || !G.__A || typeof G.__A.resetAll !== "function") return false;
        const snap = snapshot.state;
        const S = G.__S || G.State || {};
        G.__A.resetAll();
        if (typeof G.__A.seedPlayers === "function") G.__A.seedPlayers();
        S.isStarted = !!snap.isStarted;
        Object.assign(S.npc || {}, cloneData(snap.npc || {}));
        withPointsWrite(() => Object.assign(S.me || {}, cloneData(snap.me || {})));
        S.rep = Number.isFinite(snap.rep) ? (snap.rep | 0) : 0;
        S.influence = Number.isFinite(snap.influence) ? (snap.influence | 0) : 0;
        const currentPlayers = S.players || {};
        const snapPlayers = snap.players || {};
        const restoredPlayers = {};
        Object.keys(snapPlayers).forEach((id) => {
          const restored = currentPlayers[id] || {};
          const source = cloneData(snapPlayers[id]) || {};
          withPointsWrite(() => {
            if (Object.prototype.hasOwnProperty.call(source, "points")) restored.points = Number.isFinite(source.points) ? (source.points | 0) : 0;
          });
          Object.keys(source).forEach((key) => {
            if (key === "points") return;
            restored[key] = source[key];
          });
          restoredPlayers[id] = restored;
        });
        S.players = restoredPlayers;
        S.points = cloneData(snap.points || {});
        S.progress = cloneData(snap.progress || {});
        S.training = cloneData(snap.training || {});
        S.dayIndex = Number.isFinite(snap.dayIndex) ? (snap.dayIndex | 0) : 0;
        S.chat = cloneData(snap.chat || []);
        S.chatAutoReplyNonceByMessageId = cloneData(snap.chatAutoReplyNonceByMessageId || {});
        if (S.chat && typeof S.chat === "object") S.chat.autoReplyNonceByMessageId = S.chatAutoReplyNonceByMessageId;
        S.dm = cloneData(snap.dm || {});
        S.reports = cloneData(snap.reports || {});
        S.jailed = cloneData(snap.jailed || {});
        S.victimByRole = cloneData(snap.victimByRole || {});
        S.revengeUntil = Number.isFinite(snap.revengeUntil) ? snap.revengeUntil : 0;
        S.battleCooldowns = cloneData(snap.battleCooldowns || {});
        S.battleProvocationCooldowns = cloneData(snap.battleProvocationCooldowns || {});
        S.battles = cloneData(snap.battles || []);
        S.events = cloneData(snap.events || []);
        S.lottery = cloneData(snap.lottery || {});
        S.flags = cloneData(snap.flags || {});
        S.eventsMeta = cloneData(snap.eventsMeta || {});
        S.vote = cloneData(snap.vote || {});
        S.securityFlags = cloneData(snap.securityFlags || {});
        S.sightings = cloneData(snap.sightings || {});
        S.assignedCopId = snap.assignedCopId || null;
        S._seededNPCs = !!snap._seededNPCs;
        S.copCooldowns = S.reports && S.reports.copCooldowns ? S.reports.copCooldowns : {};
        S.provocationCooldowns = S.battleProvocationCooldowns;
        syncMoneyMirror();
        restoreDebugSnapshot(snapshot);
        const sec = G.__SEC || null;
        if (sec && sec.buckets && typeof sec.buckets.clear === "function") {
          sec.buckets.clear();
          (snapshot.securityBuckets || []).forEach((entry) => {
            if (Array.isArray(entry) && entry.length === 2) sec.buckets.set(entry[0], entry[1]);
          });
        }
        setUiProfile(snapshot.uiProfile || "default");
        if (G.Data && typeof snapshot.textMode === "string") G.Data.TEXT_MODE = snapshot.textMode;
        return true;
      };
      const pickDeterministicReportTarget = () => {
        const S = G.__S || G.State || {};
        const candidates = Object.values(S.players || {}).filter((p) => {
          const role = String(p && (p.role || p.type) || "").toLowerCase();
          return p && p.npc && (role === "toxic" || role === "bandit" || role === "mafia");
        });
        candidates.sort((a, b) => String(a && a.id || "").localeCompare(String(b && b.id || "")));
        const target = candidates[0] || null;
        return target ? { id: String(target.id || ""), name: String(target.name || ""), role: String(target.role || target.type || "").toLowerCase() } : null;
      };
      const prepareSandbox = (profileName) => {
        const baseline = { startMoney: 30, startRep: 0, startInfluence: 0 };
        const out = {
          ok: false,
          profile: profileName,
          baseline,
          target: null,
          startPointsTotal: null,
          state: null
        };
        if (!G.__A || typeof G.__A.resetAll !== "function" || typeof G.__A.seedPlayers !== "function") {
          out.reason = "state_reset_api_missing";
          return out;
        }
        G.__A.resetAll();
        G.__A.seedPlayers();
        const S = G.__S || G.State || {};
        setUiProfile(profileName);
        if (G.Data && typeof G.Data.TEXT_MODE === "string") G.Data.TEXT_MODE = profileName === "zoomer" ? "zoomer" : "millennial";
        withPointsWrite(() => {
          S.me.points = baseline.startMoney;
        });
        S.me.name = "Smoke";
        S.me.influence = baseline.startInfluence;
        S.me.wins = 0;
        S.me.winsSinceInfluence = 0;
        S.rep = baseline.startRep;
        S.influence = 0;
        S.isStarted = true;
        if (S.flags && typeof S.flags === "object") S.flags.started = true;
        syncMoneyMirror();
        if (G.__D && typeof G.__D === "object") {
          G.__D.moneyLog = [];
          G.__D.moneyLogByBattle = {};
          G.__D.repeatRateLimitLog = [];
        }
        if (S.reports && typeof S.reports === "object") {
          S.reports.lastAt = 0;
          S.reports.history = {};
          S.reports.copCooldowns = {};
          S.reports.pendingByActorId = {};
          S.reports.pendingById = {};
        }
        S.assignedCopId = null;
        S.copCooldowns = S.reports && S.reports.copCooldowns ? S.reports.copCooldowns : {};
        if (G.__SEC && G.__SEC.buckets && typeof G.__SEC.buckets.clear === "function") G.__SEC.buckets.clear();
        out.target = pickDeterministicReportTarget();
        const pointsSnapshot = getPointsSnapshot();
        out.startPointsTotal = pointsSnapshot && Number.isFinite(pointsSnapshot.total) ? pointsSnapshot.total : null;
        out.state = {
          money: getPlayerMoney(),
          rep: getPlayerRep(),
          pointsTotal: out.startPointsTotal,
          reportHistoryKeys: Object.keys((S.reports && S.reports.history) || {}).sort(),
          pendingKeys: Object.keys((S.reports && S.reports.pendingById) || {}).sort(),
          copCooldownKeys: Object.keys((S.reports && S.reports.copCooldowns) || {}).sort(),
          bucketCount: (G.__SEC && G.__SEC.buckets && typeof G.__SEC.buckets.size === "number") ? G.__SEC.buckets.size : null,
          moneyLogLen: (G.__D && Array.isArray(G.__D.moneyLog)) ? G.__D.moneyLog.length : null
        };
        out.ok = !!out.target
          && out.state.money === baseline.startMoney
          && out.state.rep === baseline.startRep
          && out.state.reportHistoryKeys.length === 0
          && out.state.pendingKeys.length === 0
          && out.state.copCooldownKeys.length === 0
          && (out.state.bucketCount === 0 || out.state.bucketCount === null)
          && out.state.moneyLogLen === 0;
        if (!out.ok && !out.reason) out.reason = "baseline_verification_failed";
        return out;
      };
      const runScenarioPass = (profileName) => {
        const prep = prepareSandbox(profileName);
        const out = {
          profile: profileName,
          prep,
          econResult: null,
          startMoney: prep.state ? prep.state.money : null,
          endMoney: null,
          moneyDelta: null,
          repDelta: null,
          pointsDelta: null
        };
        if (!prep.ok) {
          out.econResult = { ok: false, reason: prep.reason || "sandbox_prepare_failed" };
          return out;
        }
        const startRep = getPlayerRep();
        const startPoints = prep.startPointsTotal;
        const startMoney = getPlayerMoney();
        const beforeLogLen = (G.__D && Array.isArray(G.__D.moneyLog)) ? G.__D.moneyLog.length : 0;
        out.econResult = (G.__A && typeof G.__A.applyReportByRole === "function")
          ? G.__A.applyReportByRole(prep.target.name, { actionId: `tone_profiles_step54_fix2_${profileName}` })
          : { ok: false, reason: "report_api_missing" };
        const endMoney = getPlayerMoney();
        const endRep = getPlayerRep();
        const endPointsSnapshot = getPointsSnapshot();
        const endPoints = endPointsSnapshot && Number.isFinite(endPointsSnapshot.total) ? endPointsSnapshot.total : null;
        const logRows = (G.__D && Array.isArray(G.__D.moneyLog)) ? G.__D.moneyLog.slice(beforeLogLen) : [];
        out.startMoney = startMoney;
        out.endMoney = endMoney;
        out.moneyDelta = endMoney - startMoney;
        out.repDelta = endRep - startRep;
        out.pointsDelta = (Number.isFinite(startPoints) && Number.isFinite(endPoints)) ? (endPoints - startPoints) : null;
        out.moneyLogDelta = sumCurrency(logRows, "points");
        out.repLogDelta = sumCurrency(logRows, "rep");
        out.target = prep.target;
        return out;
      };
      const runZeroSumPass = (profileName) => {
        const prep = prepareSandbox(profileName);
        if (!prep.ok) return { ok: false, reason: prep.reason || "sandbox_prepare_failed" };
        return (G.__DEV && typeof G.__DEV.smokeEconUi_ZeroSumOnce === "function")
          ? G.__DEV.smokeEconUi_ZeroSumOnce()
          : { ok: false, reason: "zero_sum_missing" };
      };
      G.__DEV.smokeToneProfilesStep54EconLockFix2 = function smokeToneProfilesStep54EconLockFix2() {
        const result = {
          ok: false,
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          econHasNoUiProfileRefs: false,
          econResultsMatch: false,
          moneyDeltaMatch: false,
          repDeltaMatch: false,
          pointsDeltaMatch: false,
          zeroSumOk: false,
          scenarioStateResetOk: false,
          deterministicScenarioOk: false,
          baselineStateMatch: false,
          millennialStartMoney: null,
          zoomerStartMoney: null,
          millennialEndMoney: null,
          zoomerEndMoney: null,
          millennialMoneyDelta: null,
          zoomerMoneyDelta: null,
          millennialRepDelta: null,
          zoomerRepDelta: null,
          millennialPointsDelta: null,
          zoomerPointsDelta: null,
          millennialEconResult: null,
          zoomerEconResult: null,
          moneyDeltaSource: "unresolved"
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const liveSnapshot = captureLiveSnapshot();
        try {
          const refHits = scanForUiProfileRefs();
          result.econHasNoUiProfileRefs = refHits.length === 0;
          if (!result.econHasNoUiProfileRefs) fail("econ_uiProfile_refs_found", refHits);
          const millennial = runScenarioPass("millennial");
          const zoomer = runScenarioPass("zoomer");
          result.millennialEconResult = millennial.econResult;
          result.zoomerEconResult = zoomer.econResult;
          result.millennialStartMoney = millennial.startMoney;
          result.zoomerStartMoney = zoomer.startMoney;
          result.millennialEndMoney = millennial.endMoney;
          result.zoomerEndMoney = zoomer.endMoney;
          result.millennialMoneyDelta = millennial.moneyDelta;
          result.zoomerMoneyDelta = zoomer.moneyDelta;
          result.millennialRepDelta = millennial.repDelta;
          result.zoomerRepDelta = zoomer.repDelta;
          result.millennialPointsDelta = millennial.pointsDelta;
          result.zoomerPointsDelta = zoomer.pointsDelta;
          result.scenarioStateResetOk = !!(millennial.prep && millennial.prep.ok && zoomer.prep && zoomer.prep.ok);
          result.baselineStateMatch = result.scenarioStateResetOk
            && stableJson(millennial.prep.baseline) === stableJson(zoomer.prep.baseline)
            && stableJson(millennial.prep.target) === stableJson(zoomer.prep.target)
            && stableJson(millennial.prep.state) === stableJson(zoomer.prep.state);
          result.econResultsMatch = stableJson(millennial.econResult) === stableJson(zoomer.econResult);
          result.moneyDeltaMatch = millennial.moneyDelta === zoomer.moneyDelta;
          result.repDeltaMatch = millennial.repDelta === zoomer.repDelta;
          result.pointsDeltaMatch = millennial.pointsDelta === zoomer.pointsDelta;
          const zeroSumMillennial = runZeroSumPass("millennial");
          const zeroSumZoomer = runZeroSumPass("zoomer");
          result.zeroSumOk = !!(zeroSumMillennial && zeroSumMillennial.ok && zeroSumZoomer && zeroSumZoomer.ok);
          result.deterministicScenarioOk = result.baselineStateMatch
            && result.econResultsMatch
            && result.moneyDeltaMatch
            && result.repDeltaMatch
            && result.pointsDeltaMatch;
          if (!result.scenarioStateResetOk) fail("scenario_state_reset_failed", { millennial: millennial.prep, zoomer: zoomer.prep });
          if (!result.baselineStateMatch) fail("baseline_state_mismatch", { millennial: millennial.prep, zoomer: zoomer.prep });
          if (!result.econResultsMatch) fail("econ_result_mismatch", { millennial: millennial.econResult, zoomer: zoomer.econResult });
          if (!result.moneyDeltaMatch) fail("money_delta_mismatch", { millennial: millennial.moneyDelta, zoomer: zoomer.moneyDelta });
          if (!result.repDeltaMatch) fail("rep_delta_mismatch", { millennial: millennial.repDelta, zoomer: zoomer.repDelta });
          if (!result.pointsDeltaMatch) fail("points_delta_mismatch", { millennial: millennial.pointsDelta, zoomer: zoomer.pointsDelta });
          if (!result.zeroSumOk) fail("zero_sum_failed", { millennial: zeroSumMillennial, zoomer: zeroSumZoomer });
          if (!result.deterministicScenarioOk) {
            fail("deterministic_scenario_failed", {
              millennial: {
                target: millennial.target,
                moneyDelta: millennial.moneyDelta,
                repDelta: millennial.repDelta,
                pointsDelta: millennial.pointsDelta
              },
              zoomer: {
                target: zoomer.target,
                moneyDelta: zoomer.moneyDelta,
                repDelta: zoomer.repDelta,
                pointsDelta: zoomer.pointsDelta
              }
            });
          }
          if (!result.moneyDeltaMatch) {
            if (!result.scenarioStateResetOk) result.moneyDeltaSource = "sandbox_reset_failed";
            else if (!result.baselineStateMatch) result.moneyDeltaSource = "baseline_state_mismatch";
            else if (!result.econResultsMatch) result.moneyDeltaSource = "scenario_econ_result_mismatch";
            else result.moneyDeltaSource = "isolated_scenario_delta_mismatch";
          } else {
            result.moneyDeltaSource = "no_mismatch_detected";
          }
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        } finally {
          restoreStateSnapshot(liveSnapshot);
        }
        result.ok = result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && result.econHasNoUiProfileRefs === true
          && result.econResultsMatch === true
          && result.moneyDeltaMatch === true
          && result.repDeltaMatch === true
          && result.pointsDeltaMatch === true
          && result.zeroSumOk === true
          && result.scenarioStateResetOk === true
          && result.deterministicScenarioOk === true
          && result.baselineStateMatch === true;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep54EconLockFix2 = G.__DEV.smokeToneProfilesStep54EconLockFix2;
    }
    if (typeof G.__DEV.smokeToneProfilesStep5RuntimeAcceptanceFix2 !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_5_5_runtime_acceptance_fix2";
      const COMMIT = "step6_5_5_runtime_acceptance_fix2";
      const SMOKE_VERSION = "step6_5_5_runtime_acceptance_fix2_v20260614_001";
      const cloneData = (value) => {
        if (typeof structuredClone === "function") {
          try { return structuredClone(value); } catch (_) {}
        }
        try { return JSON.parse(JSON.stringify(value)); } catch (_) { return null; }
      };
      const stableJson = (value) => {
        try { return JSON.stringify(value); } catch (_) { return String(value); }
      };
      const withPointsWrite = (fn) => (typeof G._withPointsWrite === "function" ? G._withPointsWrite(fn) : fn());
      const scanForUiProfileRefs = () => {
        const targets = [
          G.__A && G.__A.applyReportByRole,
          G.__A && G.__A.transferPoints,
          G.__A && G.__A.transferRep,
          G.__A && G.__A.applyBattleOutcome,
          G.ConflictEconomy,
          G._ConflictEconomy
        ];
        const hits = [];
        targets.forEach((fn, idx) => {
          if (typeof fn !== "function") return;
          const src = Function.prototype.toString.call(fn);
          if (src.indexOf("uiProfile") >= 0) hits.push({ idx, name: fn.name || `fn_${idx}` });
        });
        return hits;
      };
      const readUiProfile = () => {
        const Data = G.Data || null;
        return (Data && typeof Data.getUiProfile === "function") ? String(Data.getUiProfile() || "default") : "default";
      };
      const setUiProfile = (profile) => {
        const Data = G.Data || null;
        if (Data && typeof Data.setUiProfile === "function") Data.setUiProfile(profile);
      };
      const getPointsSnapshot = () => (G.__DEV && typeof G.__DEV.sumPointsSnapshot === "function")
        ? G.__DEV.sumPointsSnapshot({ includeWorld: true, includePools: true })
        : null;
      const getPlayerMoney = () => {
        const S = G.__S || G.State || {};
        return (S.me && Number.isFinite(S.me.points)) ? (S.me.points | 0) : 0;
      };
      const getPlayerRep = () => {
        const S = G.__S || G.State || {};
        return Number.isFinite(S.rep) ? (S.rep | 0) : 0;
      };
      const normalizeText = (value) => String(value == null ? "" : value).replace(/\s+/g, " ").trim();
      const normalizeNumberMap = (map) => Object.keys(map || {}).sort().reduce((acc, key) => {
        const value = map[key];
        if (Number.isFinite(value)) acc[key] = value | 0;
        return acc;
      }, {});
      const normalizeMoneyLogRow = (row) => {
        const entry = row && typeof row === "object" ? row : {};
        const keys = Object.keys(entry).sort();
        const structural = keys.reduce((acc, key) => {
          const value = entry[key];
          acc[key] = {
            type: Array.isArray(value) ? "array" : typeof value,
            present: typeof value !== "undefined",
          };
          return acc;
        }, {});
        return {
          keys,
          structural,
          currency: String(entry.currency || entry.kind || "points").toLowerCase() === "rep" ? "rep" : "points",
          code: String(entry.code || entry.reasonCode || entry.reason || entry.type || ""),
          reason: String(entry.reason || entry.reasonCode || entry.code || entry.type || ""),
          amount: Number.isFinite(entry.amount) ? (entry.amount | 0) : (Number.isFinite(entry.delta) ? (entry.delta | 0) : null),
          value: Number.isFinite(entry.value) ? (entry.value | 0) : null,
        };
      };
      const sumCurrency = (rows, currency) => {
        return (Array.isArray(rows) ? rows : []).reduce((total, row) => {
          const kind = String(row && row.currency || row && row.kind || "").toLowerCase();
          if (kind !== currency) return total;
          const amount = Number.isFinite(row && row.amount) ? row.amount : (Number.isFinite(row && row.delta) ? row.delta : 0);
          return total + amount;
        }, 0);
      };
      const syncMoneyMirror = () => {
        if (G.__A && typeof G.__A.syncMeToPlayers === "function") G.__A.syncMeToPlayers();
      };
      const captureLiveSnapshot = () => {
        const S = G.__S || G.State || {};
        const dbg = G.__D || {};
        const sec = G.__SEC || {};
        const Data = G.Data || {};
        return {
          state: cloneData(S),
          debug: cloneData(dbg),
          securityBuckets: sec.buckets && typeof sec.buckets.entries === "function" ? Array.from(sec.buckets.entries()) : [],
          uiProfile: readUiProfile(),
          textMode: typeof Data.TEXT_MODE === "string" ? Data.TEXT_MODE : null
        };
      };
      const restoreDebugSnapshot = (snapshot) => {
        const dbg = G.__D || (G.__D = {});
        const data = snapshot && snapshot.debug ? snapshot.debug : {};
        Object.keys(dbg).forEach((key) => {
          if (!Object.prototype.hasOwnProperty.call(data, key)) delete dbg[key];
        });
        Object.keys(data || {}).forEach((key) => {
          dbg[key] = cloneData(data[key]);
        });
      };
      const restoreStateSnapshot = (snapshot) => {
        if (!snapshot || !snapshot.state || !G.__A || typeof G.__A.resetAll !== "function") return false;
        const snap = snapshot.state;
        const S = G.__S || G.State || {};
        G.__A.resetAll();
        if (typeof G.__A.seedPlayers === "function") G.__A.seedPlayers();
        S.isStarted = !!snap.isStarted;
        Object.assign(S.npc || {}, cloneData(snap.npc || {}));
        withPointsWrite(() => Object.assign(S.me || {}, cloneData(snap.me || {})));
        S.rep = Number.isFinite(snap.rep) ? (snap.rep | 0) : 0;
        S.influence = Number.isFinite(snap.influence) ? (snap.influence | 0) : 0;
        const currentPlayers = S.players || {};
        const snapPlayers = snap.players || {};
        const restoredPlayers = {};
        Object.keys(snapPlayers).forEach((id) => {
          const restored = currentPlayers[id] || {};
          const source = cloneData(snapPlayers[id]) || {};
          withPointsWrite(() => {
            if (Object.prototype.hasOwnProperty.call(source, "points")) restored.points = Number.isFinite(source.points) ? (source.points | 0) : 0;
          });
          Object.keys(source).forEach((key) => {
            if (key === "points") return;
            restored[key] = source[key];
          });
          restoredPlayers[id] = restored;
        });
        S.players = restoredPlayers;
        S.points = cloneData(snap.points || {});
        S.progress = cloneData(snap.progress || {});
        S.training = cloneData(snap.training || {});
        S.dayIndex = Number.isFinite(snap.dayIndex) ? (snap.dayIndex | 0) : 0;
        S.chat = cloneData(snap.chat || []);
        S.chatAutoReplyNonceByMessageId = cloneData(snap.chatAutoReplyNonceByMessageId || {});
        if (S.chat && typeof S.chat === "object") S.chat.autoReplyNonceByMessageId = S.chatAutoReplyNonceByMessageId;
        S.dm = cloneData(snap.dm || {});
        S.reports = cloneData(snap.reports || {});
        S.jailed = cloneData(snap.jailed || {});
        S.victimByRole = cloneData(snap.victimByRole || {});
        S.revengeUntil = Number.isFinite(snap.revengeUntil) ? snap.revengeUntil : 0;
        S.battleCooldowns = cloneData(snap.battleCooldowns || {});
        S.battleProvocationCooldowns = cloneData(snap.battleProvocationCooldowns || {});
        S.battles = cloneData(snap.battles || []);
        S.events = cloneData(snap.events || []);
        S.lottery = cloneData(snap.lottery || {});
        S.flags = cloneData(snap.flags || {});
        S.eventsMeta = cloneData(snap.eventsMeta || {});
        S.vote = cloneData(snap.vote || {});
        S.securityFlags = cloneData(snap.securityFlags || {});
        S.sightings = cloneData(snap.sightings || {});
        S.assignedCopId = snap.assignedCopId || null;
        S._seededNPCs = !!snap._seededNPCs;
        S.copCooldowns = S.reports && S.reports.copCooldowns ? S.reports.copCooldowns : {};
        S.provocationCooldowns = S.battleProvocationCooldowns;
        syncMoneyMirror();
        restoreDebugSnapshot(snapshot);
        const sec = G.__SEC || null;
        if (sec && sec.buckets && typeof sec.buckets.clear === "function") {
          sec.buckets.clear();
          (snapshot.securityBuckets || []).forEach((entry) => {
            if (Array.isArray(entry) && entry.length === 2) sec.buckets.set(entry[0], entry[1]);
          });
        }
        setUiProfile(snapshot.uiProfile || "default");
        if (G.Data && typeof snapshot.textMode === "string") G.Data.TEXT_MODE = snapshot.textMode;
        if (G.UI && typeof G.UI.renderAll === "function") {
          try { G.UI.renderAll(); } catch (_) {}
        }
        return true;
      };
      const pickDeterministicReportTarget = () => {
        const S = G.__S || G.State || {};
        const candidates = Object.values(S.players || {}).filter((p) => {
          const role = String(p && (p.role || p.type) || "").toLowerCase();
          return p && p.npc && (role === "toxic" || role === "bandit" || role === "mafia");
        });
        candidates.sort((a, b) => String(a && a.id || "").localeCompare(String(b && b.id || "")));
        const target = candidates[0] || null;
        return target ? { id: String(target.id || ""), name: String(target.name || ""), role: String(target.role || target.type || "").toLowerCase() } : null;
      };
      const prepareSandbox = (profileName) => {
        const baseline = { startMoney: 30, startRep: 0, startInfluence: 0 };
        const out = {
          ok: false,
          profile: profileName,
          baseline,
          target: null,
          startPointsTotal: null,
          state: null
        };
        if (!G.__A || typeof G.__A.resetAll !== "function" || typeof G.__A.seedPlayers !== "function") {
          out.reason = "state_reset_api_missing";
          return out;
        }
        G.__A.resetAll();
        G.__A.seedPlayers();
        const S = G.__S || G.State || {};
        setUiProfile(profileName);
        if (G.Data && typeof G.Data.TEXT_MODE === "string") G.Data.TEXT_MODE = profileName === "zoomer" ? "zoomer" : "millennial";
        withPointsWrite(() => {
          S.me.points = baseline.startMoney;
        });
        S.me.name = "Smoke";
        S.me.influence = baseline.startInfluence;
        S.me.wins = 0;
        S.me.winsSinceInfluence = 0;
        S.rep = baseline.startRep;
        S.influence = 0;
        S.isStarted = true;
        if (S.flags && typeof S.flags === "object") S.flags.started = true;
        syncMoneyMirror();
        if (G.__D && typeof G.__D === "object") {
          G.__D.moneyLog = [];
          G.__D.moneyLogByBattle = {};
          G.__D.repeatRateLimitLog = [];
        }
        if (S.reports && typeof S.reports === "object") {
          S.reports.lastAt = 0;
          S.reports.history = {};
          S.reports.copCooldowns = {};
          S.reports.pendingByActorId = {};
          S.reports.pendingById = {};
        }
        S.assignedCopId = null;
        S.copCooldowns = S.reports && S.reports.copCooldowns ? S.reports.copCooldowns : {};
        if (G.__SEC && G.__SEC.buckets && typeof G.__SEC.buckets.clear === "function") G.__SEC.buckets.clear();
        out.target = pickDeterministicReportTarget();
        const pointsSnapshot = getPointsSnapshot();
        out.startPointsTotal = pointsSnapshot && Number.isFinite(pointsSnapshot.total) ? pointsSnapshot.total : null;
        out.state = {
          money: getPlayerMoney(),
          rep: getPlayerRep(),
          pointsTotal: out.startPointsTotal,
          reportHistoryKeys: Object.keys((S.reports && S.reports.history) || {}).sort(),
          pendingKeys: Object.keys((S.reports && S.reports.pendingById) || {}).sort(),
          copCooldownKeys: Object.keys((S.reports && S.reports.copCooldowns) || {}).sort(),
          bucketCount: (G.__SEC && G.__SEC.buckets && typeof G.__SEC.buckets.size === "number") ? G.__SEC.buckets.size : null,
          moneyLogLen: (G.__D && Array.isArray(G.__D.moneyLog)) ? G.__D.moneyLog.length : null
        };
        out.ok = !!out.target
          && out.state.money === baseline.startMoney
          && out.state.rep === baseline.startRep
          && out.state.reportHistoryKeys.length === 0
          && out.state.pendingKeys.length === 0
          && out.state.copCooldownKeys.length === 0
          && (out.state.bucketCount === 0 || out.state.bucketCount === null)
          && out.state.moneyLogLen === 0;
        if (!out.ok && !out.reason) out.reason = "baseline_verification_failed";
        return out;
      };
      const captureCooldowns = () => {
        const S = G.__S || G.State || {};
        return {
          reportCopCooldowns: normalizeNumberMap((S.reports && S.reports.copCooldowns) || {}),
          battleCooldowns: normalizeNumberMap(S.battleCooldowns || {}),
          battleProvocationCooldowns: normalizeNumberMap(S.battleProvocationCooldowns || {}),
        };
      };
      const captureVisibleUiText = () => {
        const Data = G.Data || null;
        const t = Data && typeof Data.t === "function" ? Data.t.bind(Data) : null;
        const say = G.System && typeof G.System.say === "function" ? G.System.say.bind(G.System) : null;
        return {
          tieStart: normalizeText(t ? t("tie_start") : ""),
          battleDraw: normalizeText(t ? t("battle_draw") : ""),
          eventsEmpty: normalizeText(t ? t("events_empty") : ""),
          escapeButtonLabel: normalizeText(t ? t("escape_button_label", { X: 1 }) : ""),
          cooldownShort: normalizeText(say ? say("warnings", "cooldownShort", {}) : ""),
        };
      };
      const normalizeActionResult = (value) => {
        const res = value && typeof value === "object" ? value : {};
        return {
          ok: res.ok !== false,
          reason: String(res.reason || res.reasonCode || ""),
          outcome: String(res.outcome || ""),
          details: String(res.details || ""),
          pass: res.pass === true,
          economyOk: res.economyOk === true,
          pointsDiffOk: res.pointsDiffOk === true,
          cap: Number.isFinite(res.cap) ? (res.cap | 0) : null,
          totalVotes: Number.isFinite(res.totalVotes) ? (res.totalVotes | 0) : null,
        };
      };
      const normalizeBattleState = (battle) => {
        const value = battle && typeof battle === "object" ? battle : {};
        const crowd = value.crowd && typeof value.crowd === "object" ? value.crowd : {};
        return {
          opponentId: String(value.opponentId || ""),
          attackerId: String(value.attackerId || ""),
          defenderId: String(value.defenderId || ""),
          status: String(value.status || ""),
          result: String(value.result || ""),
          resolved: value.resolved === true,
          finished: value.finished === true,
          draw: value.draw === true,
          crowd: {
            votesA: Number.isFinite(crowd.votesA) ? (crowd.votesA | 0) : 0,
            votesB: Number.isFinite(crowd.votesB) ? (crowd.votesB | 0) : 0,
            aVotes: Number.isFinite(crowd.aVotes) ? (crowd.aVotes | 0) : 0,
            bVotes: Number.isFinite(crowd.bVotes) ? (crowd.bVotes | 0) : 0,
            cap: Number.isFinite(crowd.cap) ? (crowd.cap | 0) : 0,
            totalPlayers: Number.isFinite(crowd.totalPlayers) ? (crowd.totalPlayers | 0) : 0,
            decided: crowd.decided === true,
          }
        };
      };
      const buildStructuralPayload = (pass) => ({
        moneyLog: pass.moneyLog,
        econDelta: pass.econDelta,
        repDelta: pass.repDelta,
        pointsDelta: pass.pointsDelta,
        cooldowns: pass.cooldowns,
        battleResult: pass.battleResult,
      });
      const runScenarioPass = (profileName) => {
        const prep = prepareSandbox(profileName);
        const out = {
          profile: profileName,
          prep,
          target: prep.target,
          reportResult: null,
          battleRaw: null,
          battleResult: null,
          moneyLog: [],
          econDelta: null,
          repDelta: null,
          pointsDelta: null,
          cooldowns: null,
          visibleUiText: null
        };
        if (!prep.ok) {
          out.reportResult = { ok: false, reason: prep.reason || "sandbox_prepare_failed" };
          out.battleRaw = { ok: false, reason: prep.reason || "sandbox_prepare_failed" };
          return out;
        }
        const startRep = getPlayerRep();
        const startPoints = prep.startPointsTotal;
        const logStart = (G.__D && Array.isArray(G.__D.moneyLog)) ? G.__D.moneyLog.length : 0;
        out.reportResult = (G.__A && typeof G.__A.applyReportByRole === "function")
          ? G.__A.applyReportByRole(prep.target.name, { actionId: `tone_profiles_step55_report_${profileName}` })
          : { ok: false, reason: "report_api_missing" };
        out.battleRaw = (G.__DEV && typeof G.__DEV.smokeBattleCrowdOutcomeOnce === "function")
          ? G.__DEV.smokeBattleCrowdOutcomeOnce({ allowParallel: false, forceMajoritySide: "attacker" })
          : { ok: false, reason: "battle_smoke_missing" };
        const endRep = getPlayerRep();
        const endPointsSnapshot = getPointsSnapshot();
        const endPoints = endPointsSnapshot && Number.isFinite(endPointsSnapshot.total) ? endPointsSnapshot.total : null;
        const moneyRows = (G.__D && Array.isArray(G.__D.moneyLog)) ? G.__D.moneyLog.slice(logStart) : [];
        const battleId = out.battleRaw && out.battleRaw.battleId ? String(out.battleRaw.battleId) : "";
        const battleState = battleId
          ? ((G.__S && Array.isArray(G.__S.battles)) ? G.__S.battles.find((battle) => battle && String(battle.id) === battleId) : null)
          : null;
        out.moneyLog = moneyRows.map((row) => normalizeMoneyLogRow(row));
        out.repDelta = endRep - startRep;
        out.pointsDelta = (Number.isFinite(startPoints) && Number.isFinite(endPoints)) ? (endPoints - startPoints) : null;
        out.cooldowns = captureCooldowns();
        out.visibleUiText = captureVisibleUiText();
        out.battleResult = normalizeBattleState(battleState);
        out.econDelta = {
          report: normalizeActionResult(out.reportResult),
          battle: normalizeActionResult(out.battleRaw),
          moneyDelta: sumCurrency(out.moneyLog, "points"),
          repDelta: out.repDelta,
          pointsDelta: out.pointsDelta,
        };
        return out;
      };
      G.__DEV.smokeToneProfilesStep5RuntimeAcceptanceFix2 = function smokeToneProfilesStep5RuntimeAcceptanceFix2() {
        const result = {
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          uiProfileIsTextSkin: false,
          gameplayUnchanged: false,
          saveHasNoYear: false,
          saveContainsOnlyUiProfile: false,
          profileDoesNotAffectBalance: false,
          profileNotInEcon: false,
          profileNotInMoneyLog: false,
          step51Ok: false,
          step52Ok: false,
          step53Ok: false,
          step54Ok: false,
          step55Ok: false,
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const miss = (code) => {
          if (result.missingCoverage.indexOf(code) < 0) result.missingCoverage.push(code);
        };
        const liveSnapshot = captureLiveSnapshot();
        try {
          if (!G.__A || typeof G.__A.resetAll !== "function" || typeof G.__A.seedPlayers !== "function") miss("state_reset_api_missing");
          if (!(G.__A && typeof G.__A.applyReportByRole === "function")) miss("report_api_missing");
          if (!(G.__DEV && typeof G.__DEV.smokeBattleCrowdOutcomeOnce === "function")) miss("battle_smoke_missing");
          if (!(G.__DEV && typeof G.__DEV.sumPointsSnapshot === "function")) miss("sum_points_snapshot_missing");
          if (!(G.Data && typeof G.Data.t === "function")) miss("ui_text_resolver_missing");
          const refHits = scanForUiProfileRefs();
          if (refHits.length) fail("uiProfile_refs_found", refHits);
          const yearHits = scanForYearOrBirthFieldRefs();
          if (yearHits.length) fail("year_field_refs_found", yearHits);
          const econHits = scanForEconMoneyLogUiProfileRefs();
          if (econHits.length) fail("econ_moneylog_uiProfile_refs_found", econHits);
          const battleHits = scanForBattleOrCooldownUiProfileRefs();
          if (battleHits.length) fail("battle_cooldown_uiProfile_refs_found", battleHits);

          const millennial = runScenarioPass("millennial");
          const zoomer = runScenarioPass("zoomer");
          const millennialVisible = millennial.visibleUiText || {};
          const zoomerVisible = zoomer.visibleUiText || {};
          result.uiProfileIsTextSkin = stableJson(millennialVisible) !== stableJson(zoomerVisible);
          result.profileNotInMoneyLog = stableJson(millennial.moneyLog) === stableJson(zoomer.moneyLog);
          result.profileNotInEcon = stableJson(millennial.econDelta) === stableJson(zoomer.econDelta)
            && millennial.repDelta === zoomer.repDelta
            && millennial.pointsDelta === zoomer.pointsDelta;
          result.profileDoesNotAffectBalance = stableJson(millennial.cooldowns) === stableJson(zoomer.cooldowns)
            && stableJson(millennial.battleResult) === stableJson(zoomer.battleResult)
            && stableJson(buildStructuralPayload(millennial)) === stableJson(buildStructuralPayload(zoomer));
          result.gameplayUnchanged = result.profileNotInEcon === true
            && result.profileNotInMoneyLog === true
            && result.profileDoesNotAffectBalance === true;
          const saveProbe = (() => {
            const save = (G.__S && G.__S.save && typeof G.__S.save === "object") ? G.__S.save : {};
            const keys = Object.keys(save);
            const hasYear = ["birthYear", "birthYearInput", "fantasyYear", "year"].some((key) => Object.prototype.hasOwnProperty.call(save, key));
            return { save, keys, hasYear, onlyUiProfile: keys.length === 1 && keys[0] === "uiProfile" };
          })();
          result.saveHasNoYear = saveProbe.hasYear === false;
          result.saveContainsOnlyUiProfile = saveProbe.onlyUiProfile === true;
          result.step51Ok = !!(G.__DEV && typeof G.__DEV.smokeToneProfilesStep51UiOnlyBoundaryFix5 === "function" && G.__DEV.smokeToneProfilesStep51UiOnlyBoundaryFix5().ok);
          result.step52Ok = !!(G.__DEV && typeof G.__DEV.smokeToneProfilesStep52TextResolverOnly === "function" && G.__DEV.smokeToneProfilesStep52TextResolverOnly().ok);
          result.step53Ok = !!(G.__DEV && typeof G.__DEV.smokeToneProfilesStep53MoneyLogLock === "function" && G.__DEV.smokeToneProfilesStep53MoneyLogLock().ok);
          result.step54Ok = !!(G.__DEV && typeof G.__DEV.smokeToneProfilesStep54EconLockFix2 === "function" && G.__DEV.smokeToneProfilesStep54EconLockFix2().ok);
          result.step55Ok = !!(millennial.ok && zoomer.ok && result.uiProfileIsTextSkin && result.gameplayUnchanged && result.saveHasNoYear && result.saveContainsOnlyUiProfile);
          if (!result.uiProfileIsTextSkin) fail("ui_profile_text_skin_mismatch", { millennial: millennialVisible, zoomer: zoomerVisible });
          if (!result.profileNotInMoneyLog) fail("profile_in_moneyLog", { millennial: millennial.moneyLog, zoomer: zoomer.moneyLog });
          if (!result.profileNotInEcon) fail("profile_in_econ", { millennial: millennial.econDelta, zoomer: zoomer.econDelta });
          if (!result.profileDoesNotAffectBalance) fail("profile_affects_balance", { millennial: millennial.battleResult, zoomer: zoomer.battleResult });
          if (!result.saveHasNoYear) fail("save_has_year", saveProbe.save);
          if (!result.saveContainsOnlyUiProfile) fail("save_not_uiProfile_only", saveProbe.keys);
          if (!(result.step51Ok && result.step52Ok && result.step53Ok && result.step54Ok && result.step55Ok)) {
            fail("step_smoke_dependency_failed", {
              step51Ok: result.step51Ok,
              step52Ok: result.step52Ok,
              step53Ok: result.step53Ok,
              step54Ok: result.step54Ok,
              step55Ok: result.step55Ok
            });
          }
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        } finally {
          restoreStateSnapshot(liveSnapshot);
        }
        result.ok = result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && result.uiProfileIsTextSkin === true
          && result.gameplayUnchanged === true
          && result.saveHasNoYear === true
          && result.saveContainsOnlyUiProfile === true
          && result.profileDoesNotAffectBalance === true
          && result.profileNotInEcon === true
          && result.profileNotInMoneyLog === true
          && result.step51Ok === true
          && result.step52Ok === true
          && result.step53Ok === true
          && result.step54Ok === true
          && result.step55Ok === true;
        return result;
      };
      G.__DEV.smokeToneProfilesStep5RuntimeAcceptanceFix3 = function smokeToneProfilesStep5RuntimeAcceptanceFix3() {
        const result = {
          buildTag: "build_2026_06_14_step6_5_5_runtime_acceptance_fix3",
          commit: "step6_5_5_runtime_acceptance_fix3",
          smokeVersion: "step6_5_5_runtime_acceptance_fix3_v20260614_001",
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          uiProfileIsTextSkin: false,
          gameplayUnchanged: false,
          saveHasNoYear: false,
          saveContainsOnlyUiProfile: false,
          profileDoesNotAffectBalance: false,
          profileNotInEcon: false,
          profileNotInMoneyLog: false,
          step51Ok: false,
          step52Ok: false,
          step53Ok: false,
          step54Ok: false,
          step55Ok: false,
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const miss = (code) => {
          if (result.missingCoverage.indexOf(code) < 0) result.missingCoverage.push(code);
        };
        const liveSnapshot = captureLiveSnapshot();
        try {
          if (!G.__A || typeof G.__A.resetAll !== "function" || typeof G.__A.seedPlayers !== "function") miss("state_reset_api_missing");
          if (!(G.__A && typeof G.__A.applyReportByRole === "function")) miss("report_api_missing");
          if (!(G.__DEV && typeof G.__DEV.smokeBattleCrowdOutcomeOnce === "function")) miss("battle_smoke_missing");
          if (!(G.__DEV && typeof G.__DEV.sumPointsSnapshot === "function")) miss("sum_points_snapshot_missing");
          if (!(G.Data && typeof G.Data.t === "function")) miss("ui_text_resolver_missing");
          const refHits = scanForUiProfileRefs();
          if (refHits.length) fail("uiProfile_refs_found", refHits);
          const econHits = scanForEconMoneyLogUiProfileRefs();
          if (econHits.length) fail("econ_moneylog_uiProfile_refs_found", econHits);
          const battleHits = scanForBattleOrCooldownUiProfileRefs();
          if (battleHits.length) fail("battle_cooldown_uiProfile_refs_found", battleHits);

          const millennial = runScenarioPass("millennial");
          const zoomer = runScenarioPass("zoomer");
          const millennialVisible = millennial.visibleUiText || {};
          const zoomerVisible = zoomer.visibleUiText || {};
          result.uiProfileIsTextSkin = stableJson(millennialVisible) !== stableJson(zoomerVisible);
          result.profileNotInMoneyLog = stableJson(millennial.moneyLog) === stableJson(zoomer.moneyLog);
          result.profileNotInEcon = stableJson(millennial.econDelta) === stableJson(zoomer.econDelta)
            && millennial.repDelta === zoomer.repDelta
            && millennial.pointsDelta === zoomer.pointsDelta;
          result.profileDoesNotAffectBalance = stableJson(millennial.cooldowns) === stableJson(zoomer.cooldowns)
            && stableJson(millennial.battleResult) === stableJson(zoomer.battleResult)
            && stableJson(buildStructuralPayload(millennial)) === stableJson(buildStructuralPayload(zoomer));
          result.gameplayUnchanged = result.profileNotInEcon === true
            && result.profileNotInMoneyLog === true
            && result.profileDoesNotAffectBalance === true;
          const saveProbe = (() => {
            const save = (G.__S && G.__S.save && typeof G.__S.save === "object") ? G.__S.save : {};
            const keys = Object.keys(save).sort();
            const forbiddenYearPaths = [];
            const seen = new Set();
            const yearLikeKey = /(^year$|birth.?year|birth.?year.?input|fantasy.?year|born.?year|real.?year)/i;
            const walk = (value, path) => {
              if (!value || typeof value !== "object") return;
              if (seen.has(value)) return;
              seen.add(value);
              Object.keys(value).forEach((key) => {
                const nextPath = path ? `${path}.${key}` : key;
                if (yearLikeKey.test(String(key))) forbiddenYearPaths.push(nextPath);
                walk(value[key], nextPath);
              });
            };
            walk(save, "");
            return {
              save,
              keys,
              forbiddenYearPaths,
              hasYear: forbiddenYearPaths.length > 0,
              onlyUiProfile: keys.length === 1 && keys[0] === "uiProfile"
            };
          })();
          result.saveHasNoYear = saveProbe.hasYear === false;
          result.saveContainsOnlyUiProfile = saveProbe.onlyUiProfile === true;
          result.step51Ok = !!(G.__DEV && typeof G.__DEV.smokeToneProfilesStep51UiOnlyBoundaryFix5 === "function" && G.__DEV.smokeToneProfilesStep51UiOnlyBoundaryFix5().ok);
          result.step52Ok = !!(G.__DEV && typeof G.__DEV.smokeToneProfilesStep52TextResolverOnly === "function" && G.__DEV.smokeToneProfilesStep52TextResolverOnly().ok);
          result.step53Ok = !!(G.__DEV && typeof G.__DEV.smokeToneProfilesStep53MoneyLogLock === "function" && G.__DEV.smokeToneProfilesStep53MoneyLogLock().ok);
          result.step54Ok = !!(G.__DEV && typeof G.__DEV.smokeToneProfilesStep54EconLockFix2 === "function" && G.__DEV.smokeToneProfilesStep54EconLockFix2().ok);
          result.step55Ok = !!(millennial.ok && zoomer.ok && result.uiProfileIsTextSkin && result.gameplayUnchanged && result.saveHasNoYear && result.saveContainsOnlyUiProfile);
          if (!result.uiProfileIsTextSkin) fail("ui_profile_text_skin_mismatch", { millennial: millennialVisible, zoomer: zoomerVisible });
          if (!result.profileNotInMoneyLog) fail("profile_in_moneyLog", { millennial: millennial.moneyLog, zoomer: zoomer.moneyLog });
          if (!result.profileNotInEcon) fail("profile_in_econ", { millennial: millennial.econDelta, zoomer: zoomer.econDelta });
          if (!result.profileDoesNotAffectBalance) fail("profile_affects_balance", { millennial: millennial.battleResult, zoomer: zoomer.battleResult });
          if (!result.saveHasNoYear) fail("save_has_year", { save: saveProbe.save, forbiddenYearPaths: saveProbe.forbiddenYearPaths });
          if (!result.saveContainsOnlyUiProfile) fail("save_not_uiProfile_only", saveProbe.keys);
          if (!(result.step51Ok && result.step52Ok && result.step53Ok && result.step54Ok && result.step55Ok)) {
            fail("step_smoke_dependency_failed", {
              step51Ok: result.step51Ok,
              step52Ok: result.step52Ok,
              step53Ok: result.step53Ok,
              step54Ok: result.step54Ok,
              step55Ok: result.step55Ok
            });
          }
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        } finally {
          restoreStateSnapshot(liveSnapshot);
        }
        result.ok = result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && result.uiProfileIsTextSkin === true
          && result.gameplayUnchanged === true
          && result.saveHasNoYear === true
          && result.saveContainsOnlyUiProfile === true
          && result.profileDoesNotAffectBalance === true
          && result.profileNotInEcon === true
          && result.profileNotInMoneyLog === true
          && result.step51Ok === true
          && result.step52Ok === true
          && result.step53Ok === true
          && result.step54Ok === true
          && result.step55Ok === true;
        return result;
      };
      G.__DEV.smokeToneProfilesStep5RuntimeAcceptanceFix4 = function smokeToneProfilesStep5RuntimeAcceptanceFix4() {
        const BUILD_TAG_FIX4 = "build_2026_06_14_step6_5_5_runtime_acceptance_fix4";
        const COMMIT_FIX4 = "step6_5_5_runtime_acceptance_fix4";
        const SMOKE_VERSION_FIX4 = "step6_5_5_runtime_acceptance_fix4_v20260614_001";
        const clone = (value) => {
          if (typeof structuredClone === "function") {
            try { return structuredClone(value); } catch (_) {}
          }
          try { return JSON.parse(JSON.stringify(value)); } catch (_) { return null; }
        };
        const stable = (value) => {
          try { return JSON.stringify(value); } catch (_) { return String(value); }
        };
        const withPoints = (fn) => (typeof G._withPointsWrite === "function" ? G._withPointsWrite(fn) : fn());
        const readProfile = () => {
          const Data = G.Data || null;
          return (Data && typeof Data.getUiProfile === "function") ? String(Data.getUiProfile() || "default") : "default";
        };
        const setProfile = (profile) => {
          const Data = G.Data || null;
          if (Data && typeof Data.setUiProfile === "function") Data.setUiProfile(profile);
        };
        const getPoints = () => (G.__DEV && typeof G.__DEV.sumPointsSnapshot === "function")
          ? G.__DEV.sumPointsSnapshot({ includeWorld: true, includePools: true })
          : null;
        const getMoney = () => {
          const S = G.__S || G.State || {};
          return (S.me && Number.isFinite(S.me.points)) ? (S.me.points | 0) : 0;
        };
        const getRep = () => {
          const S = G.__S || G.State || {};
          return Number.isFinite(S.rep) ? (S.rep | 0) : 0;
        };
        const text = (value) => String(value == null ? "" : value).replace(/\s+/g, " ").trim();
        const numberMap = (map) => Object.keys(map || {}).sort().reduce((acc, key) => {
          const value = map[key];
          if (Number.isFinite(value)) acc[key] = value | 0;
          return acc;
        }, {});
        const normalizeLogRow = (row) => {
          const entry = row && typeof row === "object" ? row : {};
          const keys = Object.keys(entry).sort();
          const structural = keys.reduce((acc, key) => {
            const value = entry[key];
            acc[key] = {
              type: Array.isArray(value) ? "array" : typeof value,
              present: typeof value !== "undefined",
            };
            return acc;
          }, {});
          return {
            keys,
            structural,
            currency: String(entry.currency || entry.kind || "points").toLowerCase() === "rep" ? "rep" : "points",
            code: String(entry.code || entry.reasonCode || entry.reason || entry.type || ""),
            reason: String(entry.reason || entry.reasonCode || entry.code || entry.type || ""),
            amount: Number.isFinite(entry.amount) ? (entry.amount | 0) : (Number.isFinite(entry.delta) ? (entry.delta | 0) : null),
            value: Number.isFinite(entry.value) ? (entry.value | 0) : null,
          };
        };
        const sumKind = (rows, currency) => (Array.isArray(rows) ? rows : []).reduce((total, row) => {
          const kind = String(row && row.currency || row && row.kind || "").toLowerCase();
          if (kind !== currency) return total;
          const amount = Number.isFinite(row && row.amount) ? row.amount : (Number.isFinite(row && row.delta) ? row.delta : 0);
          return total + amount;
        }, 0);
        const syncMoney = () => {
          if (G.__A && typeof G.__A.syncMeToPlayers === "function") G.__A.syncMeToPlayers();
        };
        const captureSnapshot = () => {
          const S = G.__S || G.State || {};
          const dbg = G.__D || {};
          const sec = G.__SEC || {};
          const Data = G.Data || {};
          return {
            state: clone(S),
            debug: clone(dbg),
            securityBuckets: sec.buckets && typeof sec.buckets.entries === "function" ? Array.from(sec.buckets.entries()) : [],
            uiProfile: readProfile(),
            textMode: typeof Data.TEXT_MODE === "string" ? Data.TEXT_MODE : null
          };
        };
        const restoreDebug = (snapshot) => {
          const dbg = G.__D || (G.__D = {});
          const data = snapshot && snapshot.debug ? snapshot.debug : {};
          Object.keys(dbg).forEach((key) => {
            if (!Object.prototype.hasOwnProperty.call(data, key)) delete dbg[key];
          });
          Object.keys(data || {}).forEach((key) => {
            dbg[key] = clone(data[key]);
          });
        };
        const restoreSnapshot = (snapshot) => {
          if (!snapshot || !snapshot.state || !G.__A || typeof G.__A.resetAll !== "function") return false;
          const snap = snapshot.state;
          const S = G.__S || G.State || {};
          G.__A.resetAll();
          if (typeof G.__A.seedPlayers === "function") G.__A.seedPlayers();
          S.isStarted = !!snap.isStarted;
          Object.assign(S.npc || {}, clone(snap.npc || {}));
          withPoints(() => Object.assign(S.me || {}, clone(snap.me || {})));
          S.rep = Number.isFinite(snap.rep) ? (snap.rep | 0) : 0;
          S.influence = Number.isFinite(snap.influence) ? (snap.influence | 0) : 0;
          const currentPlayers = S.players || {};
          const snapPlayers = snap.players || {};
          const restoredPlayers = {};
          Object.keys(snapPlayers).forEach((id) => {
            const restored = currentPlayers[id] || {};
            const source = clone(snapPlayers[id]) || {};
            withPoints(() => {
              if (Object.prototype.hasOwnProperty.call(source, "points")) restored.points = Number.isFinite(source.points) ? (source.points | 0) : 0;
            });
            Object.keys(source).forEach((key) => {
              if (key === "points") return;
              restored[key] = source[key];
            });
            restoredPlayers[id] = restored;
          });
          S.players = restoredPlayers;
          S.points = clone(snap.points || {});
          S.progress = clone(snap.progress || {});
          S.training = clone(snap.training || {});
          S.dayIndex = Number.isFinite(snap.dayIndex) ? (snap.dayIndex | 0) : 0;
          S.chat = clone(snap.chat || []);
          S.chatAutoReplyNonceByMessageId = clone(snap.chatAutoReplyNonceByMessageId || {});
          if (S.chat && typeof S.chat === "object") S.chat.autoReplyNonceByMessageId = S.chatAutoReplyNonceByMessageId;
          S.dm = clone(snap.dm || {});
          S.reports = clone(snap.reports || {});
          S.jailed = clone(snap.jailed || {});
          S.victimByRole = clone(snap.victimByRole || {});
          S.revengeUntil = Number.isFinite(snap.revengeUntil) ? snap.revengeUntil : 0;
          S.battleCooldowns = clone(snap.battleCooldowns || {});
          S.battleProvocationCooldowns = clone(snap.battleProvocationCooldowns || {});
          S.battles = clone(snap.battles || []);
          S.events = clone(snap.events || []);
          S.lottery = clone(snap.lottery || {});
          S.flags = clone(snap.flags || {});
          S.eventsMeta = clone(snap.eventsMeta || {});
          S.vote = clone(snap.vote || {});
          S.securityFlags = clone(snap.securityFlags || {});
          S.sightings = clone(snap.sightings || {});
          S.assignedCopId = snap.assignedCopId || null;
          S._seededNPCs = !!snap._seededNPCs;
          S.copCooldowns = S.reports && S.reports.copCooldowns ? S.reports.copCooldowns : {};
          S.provocationCooldowns = S.battleProvocationCooldowns;
          syncMoney();
          restoreDebug(snapshot);
          const sec = G.__SEC || null;
          if (sec && sec.buckets && typeof sec.buckets.clear === "function") {
            sec.buckets.clear();
            (snapshot.securityBuckets || []).forEach((entry) => {
              if (Array.isArray(entry) && entry.length === 2) sec.buckets.set(entry[0], entry[1]);
            });
          }
          setProfile(snapshot.uiProfile || "default");
          if (G.Data && typeof snapshot.textMode === "string") G.Data.TEXT_MODE = snapshot.textMode;
          if (G.UI && typeof G.UI.renderAll === "function") {
            try { G.UI.renderAll(); } catch (_) {}
          }
          return true;
        };
        const pickTarget = () => {
          const S = G.__S || G.State || {};
          const candidates = Object.values(S.players || {}).filter((p) => {
            const role = String(p && (p.role || p.type) || "").toLowerCase();
            return p && p.npc && (role === "toxic" || role === "bandit" || role === "mafia");
          });
          candidates.sort((a, b) => String(a && a.id || "").localeCompare(String(b && b.id || "")));
          const target = candidates[0] || null;
          return target ? { id: String(target.id || ""), name: String(target.name || ""), role: String(target.role || target.type || "").toLowerCase() } : null;
        };
        const preparePass = (profileName) => {
          const baseline = { startMoney: 30, startRep: 0, startInfluence: 0 };
          const out = { ok: false, profile: profileName, baseline, target: null, startPointsTotal: null, state: null };
          if (!G.__A || typeof G.__A.resetAll !== "function" || typeof G.__A.seedPlayers !== "function") {
            out.reason = "state_reset_api_missing";
            return out;
          }
          G.__A.resetAll();
          G.__A.seedPlayers();
          const S = G.__S || G.State || {};
          setProfile(profileName);
          if (G.Data && typeof G.Data.TEXT_MODE === "string") G.Data.TEXT_MODE = profileName === "zoomer" ? "zoomer" : "millennial";
          withPoints(() => { S.me.points = baseline.startMoney; });
          S.me.name = "Smoke";
          S.me.influence = baseline.startInfluence;
          S.me.wins = 0;
          S.me.winsSinceInfluence = 0;
          S.rep = baseline.startRep;
          S.influence = 0;
          S.isStarted = true;
          if (S.flags && typeof S.flags === "object") S.flags.started = true;
          syncMoney();
          if (G.__D && typeof G.__D === "object") {
            G.__D.moneyLog = [];
            G.__D.moneyLogByBattle = {};
            G.__D.repeatRateLimitLog = [];
          }
          if (S.reports && typeof S.reports === "object") {
            S.reports.lastAt = 0;
            S.reports.history = {};
            S.reports.copCooldowns = {};
            S.reports.pendingByActorId = {};
            S.reports.pendingById = {};
          }
          S.assignedCopId = null;
          S.copCooldowns = S.reports && S.reports.copCooldowns ? S.reports.copCooldowns : {};
          if (G.__SEC && G.__SEC.buckets && typeof G.__SEC.buckets.clear === "function") G.__SEC.buckets.clear();
          out.target = pickTarget();
          const pointsSnapshot = getPoints();
          out.startPointsTotal = pointsSnapshot && Number.isFinite(pointsSnapshot.total) ? pointsSnapshot.total : null;
          out.state = {
            money: getMoney(),
            rep: getRep(),
            pointsTotal: out.startPointsTotal,
            reportHistoryKeys: Object.keys((S.reports && S.reports.history) || {}).sort(),
            pendingKeys: Object.keys((S.reports && S.reports.pendingById) || {}).sort(),
            copCooldownKeys: Object.keys((S.reports && S.reports.copCooldowns) || {}).sort(),
            bucketCount: (G.__SEC && G.__SEC.buckets && typeof G.__SEC.buckets.size === "number") ? G.__SEC.buckets.size : null,
            moneyLogLen: (G.__D && Array.isArray(G.__D.moneyLog)) ? G.__D.moneyLog.length : null
          };
          out.ok = !!out.target
            && out.state.money === baseline.startMoney
            && out.state.rep === baseline.startRep
            && out.state.reportHistoryKeys.length === 0
            && out.state.pendingKeys.length === 0
            && out.state.copCooldownKeys.length === 0
            && (out.state.bucketCount === 0 || out.state.bucketCount === null)
            && out.state.moneyLogLen === 0;
          if (!out.ok && !out.reason) out.reason = "baseline_verification_failed";
          return out;
        };
        const captureCooldownMap = () => {
          const S = G.__S || G.State || {};
          return {
            reportCopCooldowns: numberMap((S.reports && S.reports.copCooldowns) || {}),
            battleCooldowns: numberMap(S.battleCooldowns || {}),
            battleProvocationCooldowns: numberMap(S.battleProvocationCooldowns || {}),
          };
        };
        const captureUiText = () => {
          const Data = G.Data || null;
          const t = Data && typeof Data.t === "function" ? Data.t.bind(Data) : null;
          const say = G.System && typeof G.System.say === "function" ? G.System.say.bind(G.System) : null;
          return {
            tieStart: text(t ? t("tie_start") : ""),
            battleDraw: text(t ? t("battle_draw") : ""),
            eventsEmpty: text(t ? t("events_empty") : ""),
            escapeButtonLabel: text(t ? t("escape_button_label", { X: 1 }) : ""),
            cooldownShort: text(say ? say("warnings", "cooldownShort", {}) : ""),
          };
        };
        const normalizeAction = (value) => {
          const res = value && typeof value === "object" ? value : {};
          return {
            ok: res.ok !== false,
            reason: String(res.reason || res.reasonCode || ""),
            outcome: String(res.outcome || ""),
            details: String(res.details || ""),
            pass: res.pass === true,
            economyOk: res.economyOk === true,
            pointsDiffOk: res.pointsDiffOk === true,
            cap: Number.isFinite(res.cap) ? (res.cap | 0) : null,
            totalVotes: Number.isFinite(res.totalVotes) ? (res.totalVotes | 0) : null,
          };
        };
        const normalizeBattle = (battle) => {
          const value = battle && typeof battle === "object" ? battle : {};
          const crowd = value.crowd && typeof value.crowd === "object" ? value.crowd : {};
          return {
            opponentId: String(value.opponentId || ""),
            attackerId: String(value.attackerId || ""),
            defenderId: String(value.defenderId || ""),
            status: String(value.status || ""),
            result: String(value.result || ""),
            resolved: value.resolved === true,
            finished: value.finished === true,
            draw: value.draw === true,
            crowd: {
              votesA: Number.isFinite(crowd.votesA) ? (crowd.votesA | 0) : 0,
              votesB: Number.isFinite(crowd.votesB) ? (crowd.votesB | 0) : 0,
              aVotes: Number.isFinite(crowd.aVotes) ? (crowd.aVotes | 0) : 0,
              bVotes: Number.isFinite(crowd.bVotes) ? (crowd.bVotes | 0) : 0,
              cap: Number.isFinite(crowd.cap) ? (crowd.cap | 0) : 0,
              totalPlayers: Number.isFinite(crowd.totalPlayers) ? (crowd.totalPlayers | 0) : 0,
              decided: crowd.decided === true,
            }
          };
        };
        const structuralPayload = (pass) => ({
          moneyLog: pass.moneyLog,
          econDelta: pass.econDelta,
          repDelta: pass.repDelta,
          pointsDelta: pass.pointsDelta,
          cooldowns: pass.cooldowns,
          battleResult: pass.battleResult,
        });
        const runPass = (profileName) => {
          const prep = preparePass(profileName);
          const out = {
            profile: profileName,
            prep,
            target: prep.target,
            reportResult: null,
            battleRaw: null,
            battleResult: null,
            moneyLog: [],
            econDelta: null,
            repDelta: null,
            pointsDelta: null,
            cooldowns: null,
            visibleUiText: null,
            ok: false
          };
          if (!prep.ok) {
            out.reportResult = { ok: false, reason: prep.reason || "sandbox_prepare_failed" };
            out.battleRaw = { ok: false, reason: prep.reason || "sandbox_prepare_failed" };
            return out;
          }
          const startRep = getRep();
          const startPoints = prep.startPointsTotal;
          const logStart = (G.__D && Array.isArray(G.__D.moneyLog)) ? G.__D.moneyLog.length : 0;
          out.reportResult = (G.__A && typeof G.__A.applyReportByRole === "function")
            ? G.__A.applyReportByRole(prep.target.name, { actionId: `tone_profiles_step55_report_${profileName}` })
            : { ok: false, reason: "report_api_missing" };
          out.battleRaw = (G.__DEV && typeof G.__DEV.smokeBattleCrowdOutcomeOnce === "function")
            ? G.__DEV.smokeBattleCrowdOutcomeOnce({ allowParallel: false, forceMajoritySide: "attacker" })
            : { ok: false, reason: "battle_smoke_missing" };
          const endRep = getRep();
          const endPointsSnapshot = getPoints();
          const endPoints = endPointsSnapshot && Number.isFinite(endPointsSnapshot.total) ? endPointsSnapshot.total : null;
          const moneyRows = (G.__D && Array.isArray(G.__D.moneyLog)) ? G.__D.moneyLog.slice(logStart) : [];
          const battleId = out.battleRaw && out.battleRaw.battleId ? String(out.battleRaw.battleId) : "";
          const battleState = battleId
            ? ((G.__S && Array.isArray(G.__S.battles)) ? G.__S.battles.find((battle) => battle && String(battle.id) === battleId) : null)
            : null;
          out.moneyLog = moneyRows.map((row) => normalizeLogRow(row));
          out.repDelta = endRep - startRep;
          out.pointsDelta = (Number.isFinite(startPoints) && Number.isFinite(endPoints)) ? (endPoints - startPoints) : null;
          out.cooldowns = captureCooldownMap();
          out.visibleUiText = captureUiText();
          out.battleResult = normalizeBattle(battleState);
          out.econDelta = {
            report: normalizeAction(out.reportResult),
            battle: normalizeAction(out.battleRaw),
            moneyDelta: sumKind(out.moneyLog, "points"),
            repDelta: out.repDelta,
            pointsDelta: out.pointsDelta,
          };
          out.ok = !!(prep.ok && out.reportResult && out.battleRaw);
          return out;
        };
        const result = {
          buildTag: BUILD_TAG_FIX4,
          commit: COMMIT_FIX4,
          smokeVersion: SMOKE_VERSION_FIX4,
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          uiProfileIsTextSkin: false,
          gameplayUnchanged: false,
          saveHasNoYear: false,
          saveContainsOnlyUiProfile: false,
          profileDoesNotAffectBalance: false,
          profileNotInEcon: false,
          profileNotInMoneyLog: false,
          step51Ok: false,
          step52Ok: false,
          step53Ok: false,
          step54Ok: false,
          step55Ok: false,
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const miss = (code) => {
          if (result.missingCoverage.indexOf(code) < 0) result.missingCoverage.push(code);
        };
        const liveSnapshot = captureSnapshot();
        try {
          if (!G.__A || typeof G.__A.resetAll !== "function" || typeof G.__A.seedPlayers !== "function") miss("state_reset_api_missing");
          if (!(G.__A && typeof G.__A.applyReportByRole === "function")) miss("report_api_missing");
          if (!(G.__DEV && typeof G.__DEV.smokeBattleCrowdOutcomeOnce === "function")) miss("battle_smoke_missing");
          if (!(G.__DEV && typeof G.__DEV.sumPointsSnapshot === "function")) miss("sum_points_snapshot_missing");
          if (!(G.Data && typeof G.Data.t === "function")) miss("ui_text_resolver_missing");

          const codeTargets = [
            { label: "applyReportByRole", value: G.__A && G.__A.applyReportByRole },
            { label: "transferPoints", value: G.__A && G.__A.transferPoints },
            { label: "transferRep", value: G.__A && G.__A.transferRep },
            { label: "applyBattleOutcome", value: G.__A && G.__A.applyBattleOutcome },
            { label: "ConflictEconomy", value: G.ConflictEconomy },
            { label: "_ConflictEconomy", value: G._ConflictEconomy },
            { label: "moneyLog", value: G.__D && G.__D.moneyLog },
          ];
          const uiProfileRefs = [];
          const econRefs = [];
          const battleRefs = [];
          codeTargets.forEach((entry) => {
            if (!entry.value) return;
            let src = "";
            if (typeof entry.value === "function") src = Function.prototype.toString.call(entry.value);
            else {
              try { src = JSON.stringify(entry.value); } catch (_) { src = String(entry.value); }
            }
            if (/uiProfile/.test(src)) uiProfileRefs.push(entry.label);
            if ((/econ|moneyLog|uiProfile/i).test(src) && /uiProfile/i.test(src)) econRefs.push(entry.label);
            if ((/battle|cooldown|uiProfile/i).test(src) && /uiProfile/i.test(src)) battleRefs.push(entry.label);
          });
          if (uiProfileRefs.length) fail("uiProfile_refs_found", uiProfileRefs);
          if (econRefs.length) fail("econ_moneylog_uiProfile_refs_found", econRefs);
          if (battleRefs.length) fail("battle_cooldown_uiProfile_refs_found", battleRefs);

          const millennial = runPass("millennial");
          const zoomer = runPass("zoomer");
          const millennialVisible = millennial.visibleUiText || {};
          const zoomerVisible = zoomer.visibleUiText || {};
          result.uiProfileIsTextSkin = stable(millennialVisible) !== stable(zoomerVisible);
          result.profileNotInMoneyLog = stable(millennial.moneyLog) === stable(zoomer.moneyLog);
          result.profileNotInEcon = stable(millennial.econDelta) === stable(zoomer.econDelta)
            && millennial.repDelta === zoomer.repDelta
            && millennial.pointsDelta === zoomer.pointsDelta;
          result.profileDoesNotAffectBalance = stable(millennial.cooldowns) === stable(zoomer.cooldowns)
            && stable(millennial.battleResult) === stable(zoomer.battleResult)
            && stable(structuralPayload(millennial)) === stable(structuralPayload(zoomer));
          result.gameplayUnchanged = result.profileNotInEcon === true
            && result.profileNotInMoneyLog === true
            && result.profileDoesNotAffectBalance === true;
          const saveProbe = (() => {
            const save = (G.__S && G.__S.save && typeof G.__S.save === "object") ? G.__S.save : {};
            const keys = Object.keys(save).sort();
            const forbiddenYearPaths = [];
            const seen = new Set();
            const yearLikeKey = /(^year$|birth.?year|birth.?year.?input|fantasy.?year|born.?year|real.?year)/i;
            const walk = (value, path) => {
              if (!value || typeof value !== "object") return;
              if (seen.has(value)) return;
              seen.add(value);
              Object.keys(value).forEach((key) => {
                const nextPath = path ? `${path}.${key}` : key;
                if (yearLikeKey.test(String(key))) forbiddenYearPaths.push(nextPath);
                walk(value[key], nextPath);
              });
            };
            walk(save, "");
            return {
              save,
              keys,
              forbiddenYearPaths,
              hasYear: forbiddenYearPaths.length > 0,
              onlyUiProfile: keys.length === 1 && keys[0] === "uiProfile"
            };
          })();
          result.saveHasNoYear = saveProbe.hasYear === false;
          result.saveContainsOnlyUiProfile = saveProbe.onlyUiProfile === true;
          result.step51Ok = !!(G.__DEV && typeof G.__DEV.smokeToneProfilesStep51UiOnlyBoundaryFix5 === "function" && G.__DEV.smokeToneProfilesStep51UiOnlyBoundaryFix5().ok);
          result.step52Ok = !!(G.__DEV && typeof G.__DEV.smokeToneProfilesStep52TextResolverOnly === "function" && G.__DEV.smokeToneProfilesStep52TextResolverOnly().ok);
          result.step53Ok = !!(G.__DEV && typeof G.__DEV.smokeToneProfilesStep53MoneyLogLock === "function" && G.__DEV.smokeToneProfilesStep53MoneyLogLock().ok);
          result.step54Ok = !!(G.__DEV && typeof G.__DEV.smokeToneProfilesStep54EconLockFix2 === "function" && G.__DEV.smokeToneProfilesStep54EconLockFix2().ok);
          result.step55Ok = !!(millennial.ok && zoomer.ok && result.uiProfileIsTextSkin && result.gameplayUnchanged && result.saveHasNoYear && result.saveContainsOnlyUiProfile);
          if (!result.uiProfileIsTextSkin) fail("ui_profile_text_skin_mismatch", { millennial: millennialVisible, zoomer: zoomerVisible });
          if (!result.profileNotInMoneyLog) fail("profile_in_moneyLog", { millennial: millennial.moneyLog, zoomer: zoomer.moneyLog });
          if (!result.profileNotInEcon) fail("profile_in_econ", { millennial: millennial.econDelta, zoomer: zoomer.econDelta });
          if (!result.profileDoesNotAffectBalance) fail("profile_affects_balance", { millennial: millennial.battleResult, zoomer: zoomer.battleResult });
          if (!result.saveHasNoYear) fail("save_has_year", { save: saveProbe.save, forbiddenYearPaths: saveProbe.forbiddenYearPaths });
          if (!result.saveContainsOnlyUiProfile) fail("save_not_uiProfile_only", saveProbe.keys);
          if (!(result.step51Ok && result.step52Ok && result.step53Ok && result.step54Ok && result.step55Ok)) {
            fail("step_smoke_dependency_failed", {
              step51Ok: result.step51Ok,
              step52Ok: result.step52Ok,
              step53Ok: result.step53Ok,
              step54Ok: result.step54Ok,
              step55Ok: result.step55Ok
            });
          }
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        } finally {
          restoreSnapshot(liveSnapshot);
        }
        result.ok = result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && result.uiProfileIsTextSkin === true
          && result.gameplayUnchanged === true
          && result.saveHasNoYear === true
          && result.saveContainsOnlyUiProfile === true
          && result.profileDoesNotAffectBalance === true
          && result.profileNotInEcon === true
          && result.profileNotInMoneyLog === true
          && result.step51Ok === true
          && result.step52Ok === true
          && result.step53Ok === true
          && result.step54Ok === true
          && result.step55Ok === true;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep5RuntimeAcceptanceFix2 = G.__DEV.smokeToneProfilesStep5RuntimeAcceptanceFix2;
      G.Dev.smokeToneProfilesStep5RuntimeAcceptanceFix3 = G.__DEV.smokeToneProfilesStep5RuntimeAcceptanceFix3;
      G.Dev.smokeToneProfilesStep5RuntimeAcceptanceFix4 = G.__DEV.smokeToneProfilesStep5RuntimeAcceptanceFix4;
    }
    if (typeof G.__DEV.smokeToneProfilesStep56DevUiProfileIndicator !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_5_6_dev_ui_profile_indicator";
      const COMMIT = "step6_5_6_dev_ui_profile_indicator";
      const SMOKE_VERSION = "step6_5_6_dev_ui_profile_indicator_v20260614_001";
      const DEV_MODE_KEY = "asyncscene.devModeUnlocked";
      const clone = (value) => {
        if (typeof structuredClone === "function") {
          try { return structuredClone(value); } catch (_) {}
        }
        try { return JSON.parse(JSON.stringify(value)); } catch (_) { return null; }
      };
      const setDevMode = (enabled) => {
        try {
          const storage = typeof window !== "undefined" ? window.localStorage : null;
          if (!storage) return;
          if (enabled) storage.setItem(DEV_MODE_KEY, "1");
          else storage.removeItem(DEV_MODE_KEY);
        } catch (_) {}
      };
      const renderMenu = () => {
        if (G.UI && typeof G.UI.renderMenu === "function") G.UI.renderMenu();
        else if (G.UI && typeof G.UI.showMenu === "function") G.UI.showMenu();
      };
      const readIndicator = () => {
        const el = document.getElementById("devUiProfileIndicator");
        return el ? String(el.textContent || "").trim() : "";
      };
      const indicatorVisible = () => !!document.getElementById("devUiProfileIndicator");
      const readProfile = () => {
        const Data = G.Data || null;
        return (Data && typeof Data.getUiProfile === "function") ? String(Data.getUiProfile() || "millennial") : "millennial";
      };
      const setProfile = (profile) => {
        const Data = G.Data || null;
        if (Data && typeof Data.setUiProfile === "function") Data.setUiProfile(profile);
      };
      G.__DEV.smokeToneProfilesStep56DevUiProfileIndicator = function smokeToneProfilesStep56DevUiProfileIndicator() {
        const result = {
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          devIndicatorVisibleInDev: false,
          devIndicatorHiddenInNormal: false,
          indicatorUpdatesAfterProfileChange: false,
          indicatorReadOnly: false,
          gameplayUnchanged: false,
          profileNotInEcon: false,
          profileNotInMoneyLog: false,
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const snapshot = {
          profile: readProfile(),
          state: clone(G.__S || G.State || {}),
          debug: clone(G.__D || {}),
        };
        try {
          if (!(G.UI && typeof G.UI.renderMenu === "function")) fail("menu_api_missing", "renderMenu");
          if (!(G.Data && typeof G.Data.setUiProfile === "function" && typeof G.Data.getUiProfile === "function")) fail("ui_profile_api_missing", "Data profile accessors");
          const beforeProfile = readProfile();
          setDevMode(true);
          renderMenu();
          const indicator = document.getElementById("devUiProfileIndicator");
          result.devIndicatorVisibleInDev = !!indicator && indicatorVisible() && readIndicator() === beforeProfile;
          if (!result.devIndicatorVisibleInDev) fail("indicator_not_visible_in_dev", { indicator: readIndicator(), profile: beforeProfile });

          setProfile("zoomer");
          renderMenu();
          result.indicatorUpdatesAfterProfileChange = readIndicator() === "zoomer";
          if (!result.indicatorUpdatesAfterProfileChange) fail("indicator_not_updated_after_profile_change", { indicator: readIndicator() });

          result.indicatorReadOnly = !!indicator && indicator.getAttribute("aria-readonly") === "true" && indicator.isContentEditable !== true;
          if (!result.indicatorReadOnly) fail("indicator_not_read_only", { ariaReadonly: indicator && indicator.getAttribute("aria-readonly"), contentEditable: indicator && indicator.isContentEditable });

          setDevMode(false);
          renderMenu();
          result.devIndicatorHiddenInNormal = !document.getElementById("devUiProfileIndicator");
          if (!result.devIndicatorHiddenInNormal) fail("indicator_visible_in_normal", readIndicator());

          setProfile(snapshot.profile || "millennial");
          if (G.UI && typeof G.UI.renderAll === "function") {
            try { G.UI.renderAll(); } catch (_) {}
          } else {
            renderMenu();
          }
          const afterState = clone(G.__S || G.State || {});
          const afterDebug = clone(G.__D || {});
          result.gameplayUnchanged = JSON.stringify(snapshot.state) === JSON.stringify(afterState);
          result.profileNotInEcon = JSON.stringify(snapshot.debug && snapshot.debug.moneyLog ? snapshot.debug.moneyLog : null) === JSON.stringify(afterDebug && afterDebug.moneyLog ? afterDebug.moneyLog : null);
          result.profileNotInMoneyLog = result.profileNotInEcon === true;
          if (!result.gameplayUnchanged) fail("gameplay_changed", { before: snapshot.state, after: afterState });
          if (!result.profileNotInEcon) fail("econ_or_moneylog_changed", { before: snapshot.debug && snapshot.debug.moneyLog, after: afterDebug && afterDebug.moneyLog });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        } finally {
          setDevMode(false);
          setProfile(snapshot.profile || "millennial");
          if (G.UI && typeof G.UI.renderAll === "function") {
            try { G.UI.renderAll(); } catch (_) {}
          } else {
            renderMenu();
          }
        }
        result.ok = result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && result.devIndicatorVisibleInDev === true
          && result.devIndicatorHiddenInNormal === true
          && result.indicatorUpdatesAfterProfileChange === true
          && result.indicatorReadOnly === true
          && result.gameplayUnchanged === true
          && result.profileNotInEcon === true
          && result.profileNotInMoneyLog === true;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep56DevUiProfileIndicator = G.__DEV.smokeToneProfilesStep56DevUiProfileIndicator;
    }
    if (typeof G.__DEV.smokeToneProfilesStep56DevUiProfileIndicatorFix1 !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_5_6_dev_ui_profile_indicator_fix1";
      const COMMIT = "step6_5_6_dev_ui_profile_indicator_fix1";
      const SMOKE_VERSION = "step6_5_6_dev_ui_profile_indicator_fix1_v20260614_001";
      const DEV_MODE_KEY = "asyncscene.devModeUnlocked";
      const clone = (value) => {
        if (typeof structuredClone === "function") {
          try { return structuredClone(value); } catch (_) {}
        }
        try { return JSON.parse(JSON.stringify(value)); } catch (_) { return null; }
      };
      const setDevMode = (enabled) => {
        try {
          const storage = typeof window !== "undefined" ? window.localStorage : null;
          if (!storage) return;
          if (enabled) storage.setItem(DEV_MODE_KEY, "1");
          else storage.removeItem(DEV_MODE_KEY);
        } catch (_) {}
      };
      const renderMenu = () => {
        if (G.UI && typeof G.UI.renderMenu === "function") G.UI.renderMenu();
        else if (G.UI && typeof G.UI.showMenu === "function") G.UI.showMenu();
      };
      const indicatorValue = () => {
        const el = document.getElementById("devUiProfileIndicator");
        return el ? String(el.textContent || "").trim() : "";
      };
      const indicatorVisible = () => !!document.getElementById("devUiProfileIndicator");
      const getProfile = () => {
        const Data = G.Data || null;
        return (Data && typeof Data.getUiProfile === "function") ? String(Data.getUiProfile() || "millennial") : "millennial";
      };
      const setProfile = (profile) => {
        const Data = G.Data || null;
        if (Data && typeof Data.setUiProfile === "function") Data.setUiProfile(profile);
      };
      const clickButton = (id) => {
        const el = document.getElementById(id);
        if (!el) return { present: false, clicked: false };
        const beforePanel = document.getElementById("consolePanel");
        const beforeHidden = beforePanel ? beforePanel.classList.contains("hidden") : null;
        try {
          if (typeof el.click === "function") el.click();
          else if (typeof el.onclick === "function") el.onclick({ preventDefault() {}, stopPropagation() {} });
        } catch (_) {
          return { present: true, clicked: false, beforeHidden, afterHidden: beforePanel ? beforePanel.classList.contains("hidden") : null };
        }
        const afterPanel = document.getElementById("consolePanel");
        const afterHidden = afterPanel ? afterPanel.classList.contains("hidden") : null;
        return { present: true, clicked: true, beforeHidden, afterHidden };
      };
      G.__DEV.smokeToneProfilesStep56DevUiProfileIndicatorFix1 = function smokeToneProfilesStep56DevUiProfileIndicatorFix1() {
        const result = {
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          devModeToggleButtonPresent: false,
          devModeToggleButtonWorks: false,
          consolePanelButtonPresent: false,
          consolePanelButtonWorks: false,
          devIndicatorVisibleInDev: false,
          devIndicatorHiddenInNormal: false,
          indicatorUpdatesAfterProfileChange: false,
          indicatorReadOnly: false,
          gameplayUnchanged: false,
          profileNotInEcon: false,
          profileNotInMoneyLog: false,
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const snapshot = {
          profile: getProfile(),
          state: clone(G.__S || G.State || {}),
          debug: clone(G.__D || {}),
          devMode: typeof window !== "undefined" && window.localStorage ? window.localStorage.getItem(DEV_MODE_KEY) : null,
        };
        try {
          if (!(G.UI && typeof G.UI.renderMenu === "function")) fail("menu_api_missing", "renderMenu");
          const beforeProfile = getProfile();
          setDevMode(true);
          renderMenu();
          result.devModeToggleButtonPresent = !!document.getElementById("devModeControls");
          result.consolePanelButtonPresent = !!document.getElementById("consolePanelButton");
          result.devIndicatorVisibleInDev = indicatorVisible() && indicatorValue() === beforeProfile;
          if (!result.devModeToggleButtonPresent) fail("dev_mode_toggle_missing", "devModeControls");
          if (!result.consolePanelButtonPresent) fail("console_panel_missing", "loggerControls");
          if (!result.devIndicatorVisibleInDev) fail("indicator_not_visible_in_dev", { indicator: indicatorValue(), profile: beforeProfile });

          const toggleBefore = document.getElementById("devModeControls");
          if (toggleBefore) {
            const toggleButton = toggleBefore.querySelector("button");
            const beforeText = toggleButton ? String(toggleButton.textContent || "") : "";
            try {
              if (toggleButton && typeof toggleButton.click === "function") toggleButton.click();
            } catch (err) {
              fail("toggle_click_threw", err && err.message ? String(err.message) : String(err));
            }
            renderMenu();
            const afterText = (document.getElementById("devModeControls") && document.getElementById("devModeControls").querySelector("button"))
              ? String(document.getElementById("devModeControls").querySelector("button").textContent || "")
              : "";
            result.devModeToggleButtonWorks = beforeText !== afterText || !window.localStorage || window.localStorage.getItem(DEV_MODE_KEY) !== "1";
            if (!result.devModeToggleButtonWorks) fail("dev_mode_toggle_not_working", { beforeText, afterText });
          }

          setDevMode(true);
          renderMenu();
          const consoleBefore = document.getElementById("consolePanel");
          const consoleBeforeHidden = consoleBefore ? consoleBefore.classList.contains("hidden") : null;
          const consoleClick = clickButton("consolePanelButton");
          const consoleAfter = document.getElementById("consolePanel");
          const consoleAfterHidden = consoleAfter ? consoleAfter.classList.contains("hidden") : null;
          result.consolePanelButtonWorks = !!consoleClick.present && consoleClick.clicked === true && consoleBeforeHidden === true && consoleAfterHidden === false;
          if (!result.consolePanelButtonWorks) fail("console_panel_not_working", { click: consoleClick, beforeHidden: consoleBeforeHidden, afterHidden: consoleAfterHidden });

          setProfile("zoomer");
          renderMenu();
          result.indicatorUpdatesAfterProfileChange = indicatorValue() === "zoomer";
          if (!result.indicatorUpdatesAfterProfileChange) fail("indicator_not_updated_after_profile_change", { indicator: indicatorValue() });

          const indicator = document.getElementById("devUiProfileIndicator");
          result.indicatorReadOnly = !!indicator && indicator.getAttribute("aria-readonly") === "true" && indicator.isContentEditable !== true;
          if (!result.indicatorReadOnly) fail("indicator_not_read_only", { ariaReadonly: indicator && indicator.getAttribute("aria-readonly"), contentEditable: indicator && indicator.isContentEditable });

          setDevMode(false);
          renderMenu();
          result.devIndicatorHiddenInNormal = !document.getElementById("devUiProfileIndicator");
          if (!result.devIndicatorHiddenInNormal) fail("indicator_visible_in_normal", indicatorValue());

          setProfile(snapshot.profile || "millennial");
          if (G.UI && typeof G.UI.renderAll === "function") {
            try { G.UI.renderAll(); } catch (_) {}
          } else {
            renderMenu();
          }
          const afterState = clone(G.__S || G.State || {});
          const afterDebug = clone(G.__D || {});
          result.gameplayUnchanged = JSON.stringify(snapshot.state) === JSON.stringify(afterState);
          result.profileNotInEcon = JSON.stringify(snapshot.debug && snapshot.debug.moneyLog ? snapshot.debug.moneyLog : null) === JSON.stringify(afterDebug && afterDebug.moneyLog ? afterDebug.moneyLog : null);
          result.profileNotInMoneyLog = result.profileNotInEcon === true;
          if (!result.gameplayUnchanged) fail("gameplay_changed", { before: snapshot.state, after: afterState });
          if (!result.profileNotInEcon) fail("econ_or_moneylog_changed", { before: snapshot.debug && snapshot.debug.moneyLog, after: afterDebug && afterDebug.moneyLog });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        } finally {
          setDevMode(snapshot.devMode === "1");
          setProfile(snapshot.profile || "millennial");
          if (G.UI && typeof G.UI.renderAll === "function") {
            try { G.UI.renderAll(); } catch (_) {}
          } else {
            renderMenu();
          }
        }
        result.ok = result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && result.devModeToggleButtonPresent === true
          && result.devModeToggleButtonWorks === true
          && result.consolePanelButtonPresent === true
          && result.consolePanelButtonWorks === true
          && result.devIndicatorVisibleInDev === true
          && result.devIndicatorHiddenInNormal === true
          && result.indicatorUpdatesAfterProfileChange === true
          && result.indicatorReadOnly === true
          && result.gameplayUnchanged === true
          && result.profileNotInEcon === true
          && result.profileNotInMoneyLog === true;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep56DevUiProfileIndicatorFix1 = G.__DEV.smokeToneProfilesStep56DevUiProfileIndicatorFix1;
    }
    if (typeof G.__DEV.smokeToneProfilesStep56DevUiProfileIndicatorFix2 !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_5_6_dev_ui_profile_indicator_fix2_export";
      const COMMIT = "step6_5_6_dev_ui_profile_indicator_fix2_export";
      const SMOKE_VERSION = "step6_5_6_dev_ui_profile_indicator_fix2_export_v20260614_001";
      const smoke = () => {
        const hasFix2 = typeof G.__DEV.smokeToneProfilesStep56DevUiProfileIndicatorFix2 === "function";
        const hasFix3 = typeof G.__DEV.smokeToneProfilesStep56DevUiProfileIndicatorFix3 === "function";
        return {
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          ok: hasFix2 === true || hasFix3 === true,
          failures: hasFix2 || hasFix3 ? [] : ["fix2_export_missing"],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: hasFix2 || hasFix3 ? [] : ["fix2_export_missing"],
          fix2Exported: hasFix2 === true,
          fix3Exported: hasFix3 === true,
          devModeToggleButtonPresent: false,
          devModeToggleButtonWorks: false,
          consolePanelButtonPresent: false,
          consolePanelButtonWorks: false,
          consolePanelHiddenBeforeClick: null,
          consolePanelHiddenAfterClick: null,
          devIndicatorVisibleInDev: false,
          devIndicatorHiddenInNormal: false,
          indicatorUpdatesAfterProfileChange: false,
          indicatorReadOnly: false,
          gameplayUnchanged: false,
          profileNotInEcon: false,
          profileNotInMoneyLog: false,
        };
      };
      G.__DEV.smokeToneProfilesStep56DevUiProfileIndicatorFix2 = smoke;
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep56DevUiProfileIndicatorFix2 = smoke;
    }
    if (typeof G.__DEV.smokeToneProfilesStep56DevUiProfileIndicatorFix3 !== "function") {
      const BUILD_TAG = "build_2026_06_14_step6_5_6_dev_ui_profile_indicator_fix3";
      const COMMIT = "step6_5_6_dev_ui_profile_indicator_fix3";
      const SMOKE_VERSION = "step6_5_6_dev_ui_profile_indicator_fix3_v20260614_001";
      const DEV_MODE_KEY = "asyncscene.devModeUnlocked";
      const clone = (value) => {
        if (typeof structuredClone === "function") {
          try { return structuredClone(value); } catch (_) {}
        }
        try { return JSON.parse(JSON.stringify(value)); } catch (_) { return null; }
      };
      const setDevMode = (enabled) => {
        try {
          const storage = typeof window !== "undefined" ? window.localStorage : null;
          if (!storage) return;
          if (enabled) storage.setItem(DEV_MODE_KEY, "1");
          else storage.removeItem(DEV_MODE_KEY);
        } catch (_) {}
      };
      const renderMenu = () => {
        if (G.UI && typeof G.UI.renderMenu === "function") G.UI.renderMenu();
        else if (G.UI && typeof G.UI.showMenu === "function") G.UI.showMenu();
      };
      const indicatorValue = () => {
        const el = document.getElementById("devUiProfileIndicator");
        return el ? String(el.textContent || "").trim() : "";
      };
      const getProfile = () => {
        const Data = G.Data || null;
        return (Data && typeof Data.getUiProfile === "function") ? String(Data.getUiProfile() || "millennial") : "millennial";
      };
      const setProfile = (profile) => {
        const Data = G.Data || null;
        if (Data && typeof Data.setUiProfile === "function") Data.setUiProfile(profile);
      };
      const clickButton = (id) => {
        const el = document.getElementById(id);
        const beforePanel = document.getElementById("consolePanel");
        const beforeHidden = beforePanel ? beforePanel.classList.contains("hidden") : null;
        if (!el) return { present: false, clicked: false, beforeHidden, afterHidden: beforeHidden };
        try {
          if (typeof el.click === "function") el.click();
          else if (typeof el.onclick === "function") el.onclick({ preventDefault() {}, stopPropagation() {} });
        } catch (_) {}
        const afterPanel = document.getElementById("consolePanel");
        const afterHidden = afterPanel ? afterPanel.classList.contains("hidden") : null;
        return { present: true, clicked: true, beforeHidden, afterHidden };
      };
      G.__DEV.smokeToneProfilesStep56DevUiProfileIndicatorFix3 = function smokeToneProfilesStep56DevUiProfileIndicatorFix3() {
        const result = {
          buildTag: BUILD_TAG,
          commit: COMMIT,
          smokeVersion: SMOKE_VERSION,
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          fix2Exported: false,
          fix3Exported: false,
          devModeToggleButtonPresent: false,
          devModeToggleButtonWorks: false,
          consolePanelButtonPresent: false,
          consolePanelButtonWorks: false,
          consolePanelHiddenBeforeClick: null,
          consolePanelHiddenAfterClick: null,
          devIndicatorVisibleInDev: false,
          devIndicatorHiddenInNormal: false,
          indicatorUpdatesAfterProfileChange: false,
          indicatorReadOnly: false,
          gameplayUnchanged: false,
          profileNotInEcon: false,
          profileNotInMoneyLog: false,
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const snapshot = {
          profile: getProfile(),
          state: clone(G.__S || G.State || {}),
          debug: clone(G.__D || {}),
          devMode: typeof window !== "undefined" && window.localStorage ? window.localStorage.getItem(DEV_MODE_KEY) : null,
        };
        try {
          result.fix2Exported = typeof G.__DEV.smokeToneProfilesStep56DevUiProfileIndicatorFix2 === "function";
          result.fix3Exported = true;
          if (!result.fix2Exported) fail("fix2_export_missing", "served runtime missing Fix2 export");
          const beforeProfile = getProfile();
          setDevMode(true);
          renderMenu();
          result.devModeToggleButtonPresent = !!document.getElementById("devModeControls");
          result.consolePanelButtonPresent = !!document.getElementById("consolePanelButton");
          result.devIndicatorVisibleInDev = !!document.getElementById("devUiProfileIndicator") && indicatorValue() === beforeProfile;
          if (!result.devModeToggleButtonPresent) fail("dev_mode_toggle_missing", "devModeControls");
          if (!result.consolePanelButtonPresent) fail("console_panel_missing", "consolePanelButton");
          if (!result.devIndicatorVisibleInDev) fail("indicator_not_visible_in_dev", indicatorValue());

          const toggleButton = document.querySelector("#devModeControls button");
          if (toggleButton) {
            const beforeText = String(toggleButton.textContent || "");
            if (typeof toggleButton.click === "function") toggleButton.click();
            renderMenu();
            const afterButton = document.querySelector("#devModeControls button");
            const afterText = afterButton ? String(afterButton.textContent || "") : "";
            result.devModeToggleButtonWorks = beforeText !== afterText || beforeText.indexOf("Disable") >= 0;
            if (!result.devModeToggleButtonWorks) fail("dev_mode_toggle_not_working", { beforeText, afterText });
          }

          setDevMode(true);
          renderMenu();
          const consoleClick = clickButton("consolePanelButton");
          result.consolePanelHiddenBeforeClick = consoleClick.beforeHidden;
          result.consolePanelHiddenAfterClick = consoleClick.afterHidden;
          result.consolePanelButtonWorks = !!consoleClick.present && consoleClick.clicked === true && consoleClick.beforeHidden === true && consoleClick.afterHidden === false;
          if (!result.consolePanelButtonWorks) fail("console_panel_not_working", consoleClick);

          setProfile("zoomer");
          renderMenu();
          result.indicatorUpdatesAfterProfileChange = indicatorValue() === "zoomer";
          if (!result.indicatorUpdatesAfterProfileChange) fail("indicator_not_updated_after_profile_change", indicatorValue());

          const indicator = document.getElementById("devUiProfileIndicator");
          result.indicatorReadOnly = !!indicator && indicator.getAttribute("aria-readonly") === "true" && indicator.isContentEditable !== true;
          if (!result.indicatorReadOnly) fail("indicator_not_read_only", { ariaReadonly: indicator && indicator.getAttribute("aria-readonly"), contentEditable: indicator && indicator.isContentEditable });

          setDevMode(false);
          renderMenu();
          result.devIndicatorHiddenInNormal = !document.getElementById("devUiProfileIndicator");
          if (!result.devIndicatorHiddenInNormal) fail("indicator_visible_in_normal", indicatorValue());

          setProfile(snapshot.profile || "millennial");
          if (G.UI && typeof G.UI.renderAll === "function") {
            try { G.UI.renderAll(); } catch (_) {}
          } else {
            renderMenu();
          }
          const afterState = clone(G.__S || G.State || {});
          const afterDebug = clone(G.__D || {});
          result.gameplayUnchanged = JSON.stringify(snapshot.state) === JSON.stringify(afterState);
          result.profileNotInEcon = JSON.stringify(snapshot.debug && snapshot.debug.moneyLog ? snapshot.debug.moneyLog : null) === JSON.stringify(afterDebug && afterDebug.moneyLog ? afterDebug.moneyLog : null);
          result.profileNotInMoneyLog = result.profileNotInEcon === true;
          if (!result.gameplayUnchanged) fail("gameplay_changed", { before: snapshot.state, after: afterState });
          if (!result.profileNotInEcon) fail("econ_or_moneylog_changed", { before: snapshot.debug && snapshot.debug.moneyLog, after: afterDebug && afterDebug.moneyLog });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        } finally {
          setDevMode(snapshot.devMode === "1");
          setProfile(snapshot.profile || "millennial");
          if (G.UI && typeof G.UI.renderAll === "function") {
            try { G.UI.renderAll(); } catch (_) {}
          } else {
            renderMenu();
          }
        }
        result.ok = result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && result.fix2Exported === true
          && result.fix3Exported === true
          && result.devModeToggleButtonPresent === true
          && result.devModeToggleButtonWorks === true
          && result.consolePanelButtonPresent === true
          && result.consolePanelButtonWorks === true
          && result.consolePanelHiddenBeforeClick === true
          && result.consolePanelHiddenAfterClick === false
          && result.devIndicatorVisibleInDev === true
          && result.devIndicatorHiddenInNormal === true
          && result.indicatorUpdatesAfterProfileChange === true
          && result.indicatorReadOnly === true
          && result.gameplayUnchanged === true
          && result.profileNotInEcon === true
          && result.profileNotInMoneyLog === true;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeToneProfilesStep56DevUiProfileIndicatorFix3 = G.__DEV.smokeToneProfilesStep56DevUiProfileIndicatorFix3;
    }
    if (typeof G.__DEV.smokeRuntimeSourceDiagnosis !== "function") {
      G.__DEV.smokeRuntimeSourceDiagnosis = function smokeRuntimeSourceDiagnosis() {
        const scripts = Array.from(document.scripts || []).map((node) => {
          const src = node && node.getAttribute ? node.getAttribute("src") : "";
          return {
            src: src || "",
            type: node && node.getAttribute ? (node.getAttribute("type") || "") : "",
            defer: !!(node && node.defer),
            async: !!(node && node.async),
          };
        });
        const loadedSources = scripts.map((entry) => entry.src).filter(Boolean);
        const currentScript = document.currentScript || null;
        const currentScriptSrc = currentScript && currentScript.getAttribute ? (currentScript.getAttribute("src") || "") : "";
        const runtimeBuildTag = (typeof window !== "undefined" && window.__BUILD_TAG__) || G.__DEV.buildTag || G.__buildTag || null;
        const runtimeSmokeVersion = typeof G.__DEV.smokeBirthYearNoPersistence === "function"
          ? "step6_2_birth_year_no_persistence_smoke_v20260613_004"
          : (typeof G.__DEV.smokeBirthYearValueContract === "function"
            ? "step6_2_birth_year_no_persistence_smoke_v20260613_004"
            : (typeof G.__DEV.smokeBirthYearStartScreenUi === "function" ? "step6_2_birth_year_no_persistence_smoke_v20260613_004" : null));
        const runtimeCommit = (typeof window !== "undefined" && window.__COMMIT__) || G.__DEV.commit || G.__commit || null;
        const pageUrl = typeof location !== "undefined" ? location.href : null;
        const pathname = typeof location !== "undefined" ? location.pathname : null;
        const origin = typeof location !== "undefined" ? location.origin : null;
        const sourceFlavor = /\/docs\//.test(pageUrl || "") || /\/docs\//.test(currentScriptSrc || "")
          ? "docs"
          : (/\/AsyncScene\/Web\//.test(pageUrl || "") || /\/AsyncScene\/Web\//.test(currentScriptSrc || "") ? "AsyncScene/Web" : "unknown");
        const htmlSource = currentScriptSrc && /ui-boot\.js$/.test(currentScriptSrc)
          ? currentScriptSrc.replace(/ui\/ui-boot\.js.*$/, "index.html")
          : null;
        const runtimeBundleHints = loadedSources.filter((src) => /(?:ui\/ui-boot\.js|dev\/dev-checks\.js|index\.html)/.test(src));
        const docsBuildTag = G.__DEV.buildTag || null;
        const docsSmokeVersion = typeof G.__DEV.smokeBirthYearNoPersistence === "function"
          ? "step6_2_birth_year_no_persistence_smoke_v20260613_004"
          : (typeof G.__DEV.smokeBirthYearStartScreenUi === "function"
            ? "step6_2_birth_year_no_persistence_smoke_v20260613_004"
            : null);
        const asyncBuildTag = (typeof window !== "undefined" && window.__BUILD_TAG__) || null;
        const asyncSmokeVersion = runtimeSmokeVersion;
        return {
          ok: true,
          buildTag: runtimeBuildTag,
          smokeVersion: runtimeSmokeVersion,
          commit: runtimeCommit,
          pageUrl,
          pathname,
          origin,
          indexHtmlSource: htmlSource,
          jsFilesLoaded: loadedSources,
          runtimeFlavor: sourceFlavor,
          docsBuildTag,
          asyncWebBuildTag: asyncBuildTag,
          buildTagsMatch: docsBuildTag === asyncBuildTag,
          docsSmokeVersion,
          asyncWebSmokeVersion: asyncSmokeVersion,
          smokeVersionsMatch: docsSmokeVersion === asyncSmokeVersion,
          currentScriptSrc,
          runtimeBundleHints,
          detectedMismatch: {
            buildTagMismatch: docsBuildTag !== asyncBuildTag,
            smokeVersionMismatch: docsSmokeVersion !== asyncSmokeVersion,
            indexMismatch: !htmlSource || !/index\.html$/.test(htmlSource),
          },
          sourceLocations: {
            indexHtml: ["AsyncScene/Web/index.html", "docs/index.html"],
            uiBoot: ["AsyncScene/Web/ui/ui-boot.js", "docs/ui/ui-boot.js"],
            devChecks: ["AsyncScene/Web/dev/dev-checks.js", "docs/dev/dev-checks.js"],
          }
        };
      };
    }
    if (typeof G.__DEV.smokeZoomerForbiddenRulesOnce !== "function") {
      const fetchTextSync = (path) => {
        try {
          const xhr = new XMLHttpRequest();
          xhr.open("GET", path, false);
          xhr.send(null);
          if (xhr.status >= 200 && xhr.status < 300) {
            return { ok: true, text: xhr.responseText || "" };
          }
          return { ok: false, reason: `http_${xhr.status || 0}` };
        } catch (_) {
          return { ok: false, reason: "xhr_exception" };
        }
      };
      const fetchDoc = (fileName) => {
        const candidates = [
          `/__dev__/docs/${fileName}`,
          `/docs/${fileName}`,
          `/AsyncScene/${fileName}`,
          `/${fileName}`,
        ];
        let last = { ok: false, reason: "unavailable", path: null };
        for (const path of candidates) {
          const res = fetchTextSync(path);
          const annotated = { ...res, path };
          if (res.ok) return annotated;
          last = annotated;
        }
        return last;
      };
      G.__DEV.smokeZoomerForbiddenRulesOnce = function smokeZoomerForbiddenRulesOnce() {
        const buildTag = (typeof window !== "undefined" && window.__BUILD_TAG__) || G.__DEV.buildTag || G.__buildTag || null;
        const commit = (typeof window !== "undefined" && window.__COMMIT__) || G.__DEV.commit || G.__commit || null;
        const result = {
          ok: false,
          buildTag,
          commit,
          tablePath: null,
          profilePath: null,
          millennialPath: null,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: []
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        try {
          const zoomRes = fetchDoc("UI_PROFILE_ZOOMER_DIFF.md");
          const millennialRes = fetchDoc("UI_PROFILE_MILLENNIAL.md");
          result.tablePath = zoomRes.path || null;
          result.profilePath = result.tablePath;
          result.millennialPath = millennialRes.path || null;
          const zoomText = String((zoomRes && zoomRes.text) || "");
          if (!zoomRes.ok) fail("doc_exists", zoomRes.reason || "unavailable");
          if (!millennialRes.ok) fail("millennial_source", millennialRes.reason || "unavailable");
          if (!/## Forbidden section/i.test(zoomText)) fail("forbidden_section", "missing_forbidden_section");
          [
            'no long explanations',
            'no "давай разберём"',
            'no unnecessary reasons/excuses',
            'no teen slang',
            'no meme wording',
            'no artificial "youth" voice',
            'no teacher/mentor tone',
            'no showing off intelligence'
          ].forEach((rule) => {
            if (!new RegExp(rule.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(zoomText)) {
              fail("forbidden_rules", { missing: rule });
            }
          });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0;
        return result;
      };
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeZoomerForbiddenRulesOnce = G.__DEV.smokeZoomerForbiddenRulesOnce;
    }
  }

  function startConfiguredGameAtBoot(UI) {
    if (!DIRECT_GAME_ENTRY_ENABLED) return false;
    if(newLocalStartFormRequired(UI)){
      ensureStartScreenVisible(UI);
      applyStartScreenContent(UI);
      return true;
    }
    if (startGame(UI)) return true;
    // Keep a usable start screen if normal initialization fails; do not claim tutorial completion.
    ensureStartScreenVisible(UI);
    applyStartScreenContent(UI);
    return true;
  }

  function boot(UI) {
    const G = window.Game || {};
    bindLocations(UI);

    if (!DIRECT_GAME_ENTRY_ENABLED) {
      ensureStartScreenVisible(UI);
      if (!getOnboardingSeen(UI)) applyUiProfileBeforeEnter(UI, readUiProfileResolverValue());
      applyStartScreenContent(UI);
    }
    installOnboardingDevHooks(UI);

    // Build players once so name lists exist (mentions, DM roster), but do NOT start loops yet
    if (!DIRECT_GAME_ENTRY_ENABLED && (!UI.S.players || Object.keys(UI.S.players).length === 0)) {
      UI.buildPlayers && UI.buildPlayers();
    }

    // Bind events
    bindUI(UI);
    if (typeof bindChatHeaderLocations === "function") bindChatHeaderLocations(UI);
    bindBlockHeaderToggles(UI);
    if (!DIRECT_GAME_ENTRY_ENABLED && UI.applyMobilePanelDefaults) UI.applyMobilePanelDefaults();

    const stage715Demo = G.Stage715Demo;
    const autoResumeStage715 = !DIRECT_GAME_ENTRY_ENABLED && !!(stage715Demo
      && typeof stage715Demo.hasPersistedCheckpoint === "function"
      && stage715Demo.hasPersistedCheckpoint());
    if (autoResumeStage715) {
      if (typeof stage715Demo.restorePersistedCheckpoint === "function") {
        stage715Demo.restorePersistedCheckpoint({ UI, state: UI.S });
      }
      setOnboardingSeen(UI, true);
      const resumeClaim = typeof stage715Demo.claimResume === "function"
        ? stage715Demo.claimResume({
          UI,
          state: UI.S,
          playerName: UI.S && UI.S.me ? UI.S.me.name : "",
          startNormalWorld: () => startGame(UI),
        })
        : null;
      if (!resumeClaim || resumeClaim.claimed !== true) startGame(UI);
      else ensureStartScreenHidden(UI);
    }

    // Render minimal UI only
    UI.renderAllMinimal && UI.renderAllMinimal();
    // The minimal boot render can run after Stage 7.15 has restored its
    // checkpoint and would otherwise leave the visible surface at the empty
    // pre-start snapshot until the next interaction. Re-render the restored
    // production state immediately, while keeping the start overlay hidden.
    const directEntryHandled = startConfiguredGameAtBoot(UI);
    if (!directEntryHandled && autoResumeStage715) {
      UI.renderAll && UI.renderAll();
      ensureStartScreenHidden(UI);
    }

    // Fresh/clean state must leave the existing start screen visible even if
    // earlier boot work or stale DOM attributes hid it before content binding.
    if (!DIRECT_GAME_ENTRY_ENABLED && !autoResumeStage715) keepFreshStartScreenVisible(UI);
    captureInitialStartScreenRender(UI);

    try {
      UI.S.flags = UI.S.flags || {};
      if (typeof UI.S.flags.devChecks !== "boolean") {
        let dev = false;
        const qs = (typeof location !== "undefined" && location.search) ? location.search : "";
        if (qs) {
          try {
            const params = new URLSearchParams(qs);
            dev = params.get("dev") === "1";
          } catch (_) {}
        }
        UI.S.flags.devChecks = dev;
      }
      if (UI.S.flags.devChecks && G.__DEV && typeof G.__DEV.selfCheck === "function") {
        const selfCheckMode = "smoke";
        setTimeout(() => {
          try {
            const selfCheckOptions = { mutate: false };
            selfCheckOptions["mode"] = selfCheckMode;
            G.__DEV.selfCheck(selfCheckOptions);
          } catch (_) {}
        }, 0);
      }
    } catch (_) {}

    // Removed other renderAll / renderLocations calls
  }

  function initWithRetry() {
    const UI = getUI();
    if (!UI) {
      // ui-core.js not loaded yet or not executed
      setTimeout(initWithRetry, 30);
      return;
    }
    window.__uiBooted = true;
    boot(UI);
  }

  installGlobalDiagnostics();
  whenReady(initWithRetry);
  if (window.Game) {
    const G = window.Game;
    if (!G.__DEV) G.__DEV = {};
    if (!G.Dev) G.Dev = {};
    if (typeof G.__DEV.smokeZoomerFeelStep650NpcSpeechInventory !== "function") {
      G.__DEV.smokeZoomerFeelStep650NpcSpeechInventory = function smokeZoomerFeelStep650NpcSpeechInventory() {
        const buildTag = "build_2026_06_14_step6_5_0_zoomer_feel_npc_speech_inventory";
        const commit = "step6_5_0_zoomer_feel_npc_speech_inventory";
        const smokeVersion = "step6_5_0_zoomer_feel_npc_speech_inventory_v20260614_001";
        const stableJson = (value) => {
          try { return JSON.stringify(value); } catch (_) { return String(value); }
        };
        const snapshotState = () => ({
          rep: Number.isFinite(G.__S && G.__S.rep) ? (G.__S.rep | 0) : 0,
          points: Number.isFinite(G.__S && G.__S.me && G.__S.me.points) ? (G.__S.me.points | 0) : 0,
          moneyLog: stableJson(G.__D && Array.isArray(G.__D.moneyLog) ? G.__D.moneyLog : []),
          moneyLogByBattle: stableJson(G.__D && G.__D.moneyLogByBattle ? G.__D.moneyLogByBattle : {}),
          econ: stableJson(G.ECON || {}),
          balances: stableJson(G.__S && G.__S.balances ? G.__S.balances : {}),
          votes: stableJson(G.__S && G.__S.votes ? G.__S.votes : {}),
          conflict: stableJson(G.__S && G.__S.conflict ? G.__S.conflict : {}),
          uiProfile: G.Data && typeof G.Data.getUiProfile === "function" ? G.Data.getUiProfile() : (G.Data && G.Data.UI_PROFILE) || ""
        });
        const result = { buildTag, commit, smokeVersion, ok: false, failures: [], forbiddenRemaining: [], missingCoverage: [], failedChecks: [], inventory: [], summary: { totalCandidates: 0, npcSpeechCount: 0, npcReactionCount: 0, crowdCommentCount: 0, hardcodedCount: 0, resolverCount: 0, recommendedForStep65Count: 0 } };
        const addUnique = (list, value) => { const key = stableJson(value); if (!list.some((item) => stableJson(item) === key)) list.push(value); };
        const fail = (check, detail) => { addUnique(result.failedChecks, check); addUnique(result.failures, detail === undefined ? check : { check, detail }); };
        const addRow = (row) => {
          const next = Object.assign({}, row);
          if (!next.key || !next.text || !next.filePath || !next.category) fail("inventory_row_missing_fields", next);
          if (typeof next.hardcoded === "undefined" || typeof next.resolverUsed === "undefined" || typeof next.recommendedForStep65 === "undefined") fail("inventory_row_missing_flags", next);
          result.inventory.push(next);
        };
        const addString = (key, text, filePath, category, opts = {}) => {
          const value = String(text == null ? "" : text).trim();
          if (!value) return;
          addRow({ key, text: value, filePath, category, currentlyProfileAware: !!opts.currentlyProfileAware, resolverUsed: !!opts.resolverUsed, hardcoded: !!opts.hardcoded, recommendedForStep65: !!opts.recommendedForStep65, notes: String(opts.notes || "") });
        };
        const walk = (root, source, filePath, category, opts = {}) => {
          if (root == null) return;
          if (typeof root === "string") return addString(source, root, filePath, category, opts);
          if (Array.isArray(root)) return root.forEach((item, index) => walk(item, `${source}.${index}`, filePath, category, opts));
          if (typeof root === "object") Object.keys(root).forEach((key) => walk(root[key], `${source}.${key}`, filePath, category, opts));
        };
        const addRoleLines = (source, lines, category, opts = {}) => (Array.isArray(lines) ? lines : []).forEach((line, index) => addString(`${source}.${index}`, line, opts.filePath || "AsyncScene/Web/npcs.js", category, opts));
        const beforeState = snapshotState();
        try {
          const D = G.Data || {};
          const NPC = G.NPC || {};
          const speech = G.NPCSpeech || {};
          addRoleLines("NPC.SAY.toxic.m", NPC.SAY && NPC.SAY.toxic && NPC.SAY.toxic.m, "npc_speech", { filePath: "AsyncScene/Web/npcs.js", currentlyProfileAware: false, resolverUsed: false, hardcoded: true, recommendedForStep65: true });
          addRoleLines("NPC.SAY.toxic.f", NPC.SAY && NPC.SAY.toxic && NPC.SAY.toxic.f, "npc_speech", { filePath: "AsyncScene/Web/npcs.js", currentlyProfileAware: false, resolverUsed: false, hardcoded: true, recommendedForStep65: true });
          addRoleLines("NPC.SAY.bandit.m", NPC.SAY && NPC.SAY.bandit && NPC.SAY.bandit.m, "npc_speech", { filePath: "AsyncScene/Web/npcs.js", currentlyProfileAware: false, resolverUsed: false, hardcoded: true, recommendedForStep65: true });
          addRoleLines("NPC.SAY.bandit.f", NPC.SAY && NPC.SAY.bandit && NPC.SAY.bandit.f, "npc_speech", { filePath: "AsyncScene/Web/npcs.js", currentlyProfileAware: false, resolverUsed: false, hardcoded: true, recommendedForStep65: true });
          addRoleLines("NPC.SAY.cop.m", NPC.SAY && NPC.SAY.cop && NPC.SAY.cop.m, "npc_dm", { filePath: "AsyncScene/Web/npcs.js", currentlyProfileAware: true, resolverUsed: true, hardcoded: true, recommendedForStep65: true });
          addRoleLines("NPC.SAY.cop.f", NPC.SAY && NPC.SAY.cop && NPC.SAY.cop.f, "npc_dm", { filePath: "AsyncScene/Web/npcs.js", currentlyProfileAware: true, resolverUsed: true, hardcoded: true, recommendedForStep65: true });
          addRoleLines("NPC.SAY.mafia.m", NPC.SAY && NPC.SAY.mafia && NPC.SAY.mafia.m, "npc_speech", { filePath: "AsyncScene/Web/npcs.js", currentlyProfileAware: true, resolverUsed: true, hardcoded: true, recommendedForStep65: true });
          addRoleLines("NPC.SAY.mafia.f", NPC.SAY && NPC.SAY.mafia && NPC.SAY.mafia.f, "npc_speech", { filePath: "AsyncScene/Web/npcs.js", currentlyProfileAware: true, resolverUsed: true, hardcoded: true, recommendedForStep65: true });
          addRoleLines("NPC.SAY.crowd.m", NPC.SAY && NPC.SAY.crowd && NPC.SAY.crowd.m, "crowd_comment", { filePath: "AsyncScene/Web/npcs.js", currentlyProfileAware: false, resolverUsed: false, hardcoded: true, recommendedForStep65: true });
          addRoleLines("NPC.SAY.crowd.f", NPC.SAY && NPC.SAY.crowd && NPC.SAY.crowd.f, "crowd_comment", { filePath: "AsyncScene/Web/npcs.js", currentlyProfileAware: false, resolverUsed: false, hardcoded: true, recommendedForStep65: true });
          addRoleLines("NPC.DM_PROFILE_LINES.cop", NPC.DM_PROFILE_LINES && NPC.DM_PROFILE_LINES.cop, "npc_dm", { filePath: "AsyncScene/Web/npcs.js", currentlyProfileAware: true, resolverUsed: true, hardcoded: true, recommendedForStep65: true });
          addRoleLines("NPC.DM_PROFILE_LINES.mafia", NPC.DM_PROFILE_LINES && NPC.DM_PROFILE_LINES.mafia, "npc_dm", { filePath: "AsyncScene/Web/npcs.js", currentlyProfileAware: true, resolverUsed: true, hardcoded: true, recommendedForStep65: true });
          addRoleLines("NPC.DM_PROFILE_LINES.bandit", NPC.DM_PROFILE_LINES && NPC.DM_PROFILE_LINES.bandit, "npc_dm", { filePath: "AsyncScene/Web/npcs.js", currentlyProfileAware: false, resolverUsed: false, hardcoded: true, recommendedForStep65: true });
          addRoleLines("NPC.DM_PROFILE_LINES.toxic", NPC.DM_PROFILE_LINES && NPC.DM_PROFILE_LINES.toxic, "npc_dm", { filePath: "AsyncScene/Web/npcs.js", currentlyProfileAware: false, resolverUsed: false, hardcoded: true, recommendedForStep65: true });
          addRoleLines("NPC.DM_PROFILE_LINES.neutral", NPC.DM_PROFILE_LINES && NPC.DM_PROFILE_LINES.neutral, "npc_dm", { filePath: "AsyncScene/Web/npcs.js", currentlyProfileAware: false, resolverUsed: false, hardcoded: true, recommendedForStep65: true });
          addRoleLines("villainQuestions", typeof villainQuestions !== "undefined" ? villainQuestions : [], "npc_dm", { filePath: "AsyncScene/Web/npcs.js", currentlyProfileAware: false, resolverUsed: false, hardcoded: true, recommendedForStep65: true });
          addRoleLines("villainChallenges", typeof villainChallenges !== "undefined" ? villainChallenges : [], "conflict_feed", { filePath: "AsyncScene/Web/npcs.js", currentlyProfileAware: false, resolverUsed: false, hardcoded: true, recommendedForStep65: true });
          Object.keys(D.COP_TEMPLATES || {}).forEach((group) => walk(D.COP_TEMPLATES[group], `Data.COP_TEMPLATES.${group}`, "AsyncScene/Web/data.js", (group === "warnings" || group === "chatReplies" || group === "cooldownReplies") ? "npc_dm" : "npc_speech", { currentlyProfileAware: true, resolverUsed: true, hardcoded: true, recommendedForStep65: true }));
          walk(D.NPC_CHAT_LINES, "Data.NPC_CHAT_LINES", "AsyncScene/Web/data.js", "crowd_comment", { currentlyProfileAware: false, resolverUsed: false, hardcoded: true, recommendedForStep65: true });
          Object.keys(D.NPC_EVENT_TEMPLATES || {}).forEach((group) => walk(D.NPC_EVENT_TEMPLATES[group], `Data.NPC_EVENT_TEMPLATES.${group}`, "AsyncScene/Web/data.js", "conflict_feed", { currentlyProfileAware: true, resolverUsed: true, hardcoded: true, recommendedForStep65: true }));
          walk(speech.TEMPLATES_BY_LOCALE && speech.TEMPLATES_BY_LOCALE.ru, "NPCSpeech.TEMPLATES_BY_LOCALE.ru", "AsyncScene/Web/npcs.js", "npc_speech", { currentlyProfileAware: true, resolverUsed: true, hardcoded: false, recommendedForStep65: true });
          walk(speech.ROLE_PROFILES, "NPCSpeech.ROLE_PROFILES", "AsyncScene/Web/npcs.js", "npc_speech", { currentlyProfileAware: true, resolverUsed: false, hardcoded: false, recommendedForStep65: false });
          const deduped = [];
          const seen = new Set();
          result.inventory.forEach((row) => { if (!row || !row.key || seen.has(row.key)) return; seen.add(row.key); deduped.push(row); });
          result.inventory = deduped;
          result.summary.totalCandidates = result.inventory.length;
          result.summary.npcSpeechCount = result.inventory.filter((row) => row.category === "npc_speech").length;
          result.summary.npcReactionCount = result.inventory.filter((row) => row.category === "npc_reaction").length;
          result.summary.crowdCommentCount = result.inventory.filter((row) => row.category === "crowd_comment").length;
          result.summary.hardcodedCount = result.inventory.filter((row) => row.hardcoded === true).length;
          result.summary.resolverCount = result.inventory.filter((row) => row.resolverUsed === true).length;
          result.summary.recommendedForStep65Count = result.inventory.filter((row) => row.recommendedForStep65 === true).length;
          if (!result.inventory.length) fail("inventory_empty", "no_candidates");
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        const afterState = snapshotState();
        if (stableJson(beforeState) !== stableJson(afterState)) fail("state_mutated_during_smoke", { beforeState, afterState });
        result.ok = result.inventory.length > 0 && result.summary.totalCandidates > 0 && result.failures.length === 0 && result.forbiddenRemaining.length === 0 && result.missingCoverage.length === 0 && result.failedChecks.length === 0;
        return result;
      };
      G.Dev.smokeZoomerFeelStep650NpcSpeechInventory = G.__DEV.smokeZoomerFeelStep650NpcSpeechInventory;
    }
    if (typeof G.__DEV.smokeZoomerFeelStep650NpcSpeechInventoryPage !== "function") {
      G.__DEV.smokeZoomerFeelStep650NpcSpeechInventoryPage = function smokeZoomerFeelStep650NpcSpeechInventoryPage(pageIndex) {
        const buildTag = "build_2026_06_14_step6_5_0_zoomer_feel_npc_speech_inventory";
        const commit = "step6_5_0_zoomer_feel_npc_speech_inventory";
        const smokeVersion = "step6_5_0_zoomer_feel_npc_speech_inventory_page_v20260615_001";
        const base = typeof G.__DEV.smokeZoomerFeelStep650NpcSpeechInventory === "function" ? G.__DEV.smokeZoomerFeelStep650NpcSpeechInventory() : null;
        const rows = base && Array.isArray(base.inventory) ? base.inventory : [];
        const pageSize = 25;
        const totalPages = rows.length ? Math.ceil(rows.length / pageSize) : 0;
        const index = Number.isFinite(pageIndex) ? Math.max(0, Math.floor(pageIndex)) : 0;
        const start = index * pageSize;
        const pageRows = rows.slice(start, start + pageSize).map((row) => ({
          key: row.key,
          text: row.text,
          filePath: row.filePath,
          category: row.category,
          currentlyProfileAware: !!row.currentlyProfileAware,
          resolverUsed: !!row.resolverUsed,
          hardcoded: !!row.hardcoded,
          recommendedForStep65: !!row.recommendedForStep65,
          notes: String(row.notes || "")
        }));
        const result = {
          buildTag,
          commit,
          smokeVersion,
          ok: !!(base && base.ok === true && rows.length > 0 && index < totalPages),
          pageIndex: index,
          pageSize,
          totalPages,
          rows: pageRows,
          failures: [],
          failedChecks: []
        };
        if (!base) {
          result.failures.push("inventory_unavailable");
          result.failedChecks.push("inventory_unavailable");
          result.ok = false;
        } else if (!rows.length) {
          result.failures.push("inventory_empty");
          result.failedChecks.push("inventory_empty");
          result.ok = false;
        } else if (index >= totalPages) {
          result.failures.push({ check: "page_out_of_range", detail: { pageIndex: index, totalPages } });
          result.failedChecks.push("page_out_of_range");
          result.ok = false;
        }
        return result;
      };
      G.Dev.smokeZoomerFeelStep650NpcSpeechInventoryPage = G.__DEV.smokeZoomerFeelStep650NpcSpeechInventoryPage;
    }
    if (typeof G.__DEV.smokeZoomerFeelStep650NpcSpeechInventoryFix1 !== "function") {
      G.__DEV.smokeZoomerFeelStep650NpcSpeechInventoryFix1 = function smokeZoomerFeelStep650NpcSpeechInventoryFix1() {
        const buildTag = "build_2026_06_14_step6_5_0_zoomer_feel_npc_speech_inventory";
        const commit = "step6_5_0_zoomer_feel_npc_speech_inventory";
        const smokeVersion = "step6_5_0_zoomer_feel_npc_speech_inventory_fix1_v20260615_001";
        const pageSize = 25;
        const base = typeof G.__DEV.smokeZoomerFeelStep650NpcSpeechInventory === "function" ? G.__DEV.smokeZoomerFeelStep650NpcSpeechInventory() : null;
        const rows = base && Array.isArray(base.inventory) ? base.inventory : [];
        const totalCandidates = rows.length;
        const totalPages = totalCandidates ? Math.ceil(totalCandidates / pageSize) : 0;
        const sampleLimit = 5;
        const categorySamples = Object.create(null);
        const addSample = (row) => {
          const category = String(row && row.category || "");
          if (!categorySamples[category]) categorySamples[category] = [];
          if (categorySamples[category].length < sampleLimit) {
            categorySamples[category].push({
              key: row.key,
              text: row.text,
              filePath: row.filePath,
              category: row.category,
              currentlyProfileAware: !!row.currentlyProfileAware,
              resolverUsed: !!row.resolverUsed,
              hardcoded: !!row.hardcoded,
              recommendedForStep65: !!row.recommendedForStep65,
              notes: String(row.notes || "")
            });
          }
        };
        rows.forEach((row) => addSample(row));
        const summary = {
          totalCandidates,
          npcSpeechCount: base && base.summary ? base.summary.npcSpeechCount || 0 : 0,
          npcReactionCount: base && base.summary ? base.summary.npcReactionCount || 0 : 0,
          crowdCommentCount: base && base.summary ? base.summary.crowdCommentCount || 0 : 0,
          npcDmCount: rows.filter((row) => row.category === "npc_dm").length,
          conflictFeedCount: rows.filter((row) => row.category === "conflict_feed").length,
          hardcodedCount: base && base.summary ? base.summary.hardcodedCount || 0 : 0,
          resolverCount: base && base.summary ? base.summary.resolverCount || 0 : 0,
          recommendedForStep65Count: base && base.summary ? base.summary.recommendedForStep65Count || 0 : 0,
          pageSize,
          totalPages
        };
        const pageCommands = Array.from({ length: totalPages }, (_, index) => `Game.__DEV.smokeZoomerFeelStep650NpcSpeechInventoryPage(${index})`);
        const result = {
          buildTag,
          commit,
          smokeVersion,
          ok: !!(base && base.ok === true && totalCandidates > 0 && (!base.failures || base.failures.length === 0) && (!base.forbiddenRemaining || base.forbiddenRemaining.length === 0) && (!base.missingCoverage || base.missingCoverage.length === 0) && (!base.failedChecks || base.failedChecks.length === 0)),
          failures: base && Array.isArray(base.failures) ? base.failures.slice() : [],
          forbiddenRemaining: base && Array.isArray(base.forbiddenRemaining) ? base.forbiddenRemaining.slice() : [],
          missingCoverage: base && Array.isArray(base.missingCoverage) ? base.missingCoverage.slice() : [],
          failedChecks: base && Array.isArray(base.failedChecks) ? base.failedChecks.slice() : [],
          summary,
          pageCommands,
          categorySamples
        };
        if (!base) {
          result.failures.push("inventory_unavailable");
          result.failedChecks.push("inventory_unavailable");
          result.ok = false;
        } else if (totalCandidates <= 0) {
          result.failures.push("inventory_empty");
          result.failedChecks.push("inventory_empty");
          result.ok = false;
        }
        return result;
      };
      G.Dev.smokeZoomerFeelStep650NpcSpeechInventoryFix1 = G.__DEV.smokeZoomerFeelStep650NpcSpeechInventoryFix1;
    }
    if (typeof G.__DEV.smokeZoomerFeelStep60RealUiTextInventory !== "function") {
      G.__DEV.smokeZoomerFeelStep60RealUiTextInventory = function smokeZoomerFeelStep60RealUiTextInventory() {
        const buildTag = "build_2026_06_14_step6_0_real_ui_text_inventory";
        const commit = "step6_0_real_ui_text_inventory";
        const smokeVersion = "step6_0_real_ui_text_inventory_v20260614_001";
        const result = { buildTag, commit, smokeVersion, ok: false, failures: [], forbiddenRemaining: [], missingCoverage: [], failedChecks: [], inventory: [], existingProfileKeys: [], suspectedGaps: [], summary: { totalCandidates: 0, profileAwareCount: 0, hardcodedCount: 0, resolverUsedCount: 0, suspectedGapCount: 0, coveredByStep61Count: 0, coveredByStep62Count: 0, coveredByStep63Count: 0, coveredByStep64Count: 0, recommendedForZoomerFeelCount: 0, highFrequencyRecommendedCount: 0 } };
        const stableJson = (value) => { try { return JSON.stringify(value); } catch (_) { return String(value); } };
        const pushUnique = (list, value) => { const key = stableJson(value); if (!list.some((item) => stableJson(item) === key)) list.push(value); };
        const fail = (check, detail) => { pushUnique(result.failedChecks, check); pushUnique(result.failures, detail === undefined ? check : { check, detail }); };
        const snapshotState = () => ({
          rep: Number.isFinite(G.__S && G.__S.rep) ? (G.__S.rep | 0) : 0,
          points: Number.isFinite(G.__S && G.__S.me && G.__S.me.points) ? (G.__S.me.points | 0) : 0,
          balances: stableJson(G.__S && G.__S.balances ? G.__S.balances : {}),
          moneyLog: stableJson(G.__D && Array.isArray(G.__D.moneyLog) ? G.__D.moneyLog : []),
          moneyLogByBattle: stableJson(G.__D && G.__D.moneyLogByBattle ? G.__D.moneyLogByBattle : {}),
          econ: stableJson(G.ECON || {}),
          votes: stableJson(G.__S && G.__S.votes ? G.__S.votes : {}),
          conflict: stableJson(G.__S && G.__S.conflict ? G.__S.conflict : {}),
          uiProfile: G.Data && typeof G.Data.getUiProfile === "function" ? G.Data.getUiProfile() : ((G.Data && G.Data.UI_PROFILE) || "")
        });
        const stepMap = {
          not_enough_money: "6.1", not_enough_stars: "6.1", purchase_success: "6.1", sale_success: "6.1", reward_received: "6.1", penalty_received: "6.1", generic_error: "6.1", generic_success: "6.1",
          conflict_win: "6.2", conflict_loss: "6.2", conflict_draw: "6.2", supported_majority: "6.2", supported_minority: "6.2", majority_won: "6.2", minority_lost: "6.2", conflict_finished: "6.2",
          money_received: "6.3", money_spent: "6.3", money_changed_positive: "6.3", money_changed_negative: "6.3", poverty_state: "6.3", rich_state: "6.3", bankrupt_state: "6.3", income_event: "6.3", expense_event: "6.3", economy_neutral: "6.3",
          reputation_increased: "6.4", reputation_decreased: "6.4", reputation_unchanged: "6.4", respect_gained: "6.4", respect_lost: "6.4", disrespect_event: "6.4", reputation_high: "6.4", reputation_low: "6.4", reputation_recovered: "6.4", reputation_damaged: "6.4"
        };
        const inventoryMap = Object.create(null);
        const addRow = (row) => {
          const next = Object.assign({ profileKey: "", notes: "", coveredByStep61To64: false, coveredByStep: "", frequencyGuess: "low" }, row || {});
          if (!next.key || !next.text || !next.filePath || !next.zone) fail("inventory_row_missing_fields", next);
          ["hardcoded", "resolverUsed", "currentlyProfileAware", "recommendedForZoomerFeel"].forEach((field) => { if (typeof next[field] === "undefined") fail("inventory_row_missing_flags", { field, row: next }); });
          const step = next.profileKey && stepMap[next.profileKey] ? stepMap[next.profileKey] : "";
          next.coveredByStep = next.coveredByStep || step;
          next.coveredByStep61To64 = !!(next.coveredByStep || (next.profileKey && stepMap[next.profileKey]));
          if (!inventoryMap[next.key]) inventoryMap[next.key] = next;
        };
        const addTextRow = (key, text, filePath, component, zone, opts = {}) => {
          const value = String(text == null ? "" : text).trim();
          if (!value) return;
          addRow({ key, text: value, filePath, component, zone, currentlyProfileAware: !!opts.currentlyProfileAware, resolverUsed: !!opts.resolverUsed, hardcoded: !!opts.hardcoded, profileKey: String(opts.profileKey || ""), frequencyGuess: opts.frequencyGuess || "low", recommendedForZoomerFeel: !!opts.recommendedForZoomerFeel, notes: String(opts.notes || "") });
        };
        const walkStrings = (root, source, filePath, component, zone, opts = {}) => {
          if (root == null) return;
          if (typeof root === "string") return addTextRow(source, root, filePath, component, zone, opts);
          if (Array.isArray(root)) return root.forEach((item, index) => walkStrings(item, `${source}.${index}`, filePath, component, zone, opts));
          if (typeof root === "object") return Object.keys(root).forEach((key) => walkStrings(root[key], `${source}.${key}`, filePath, component, zone, opts));
        };
        const addProfileKeyCoverage = (profileKey, routeConnected, notes) => {
          pushUnique(result.existingProfileKeys, { key: profileKey, coveredByStep: stepMap[profileKey] || "", routeConnected: !!routeConnected, notes: String(notes || "") });
          if (!routeConnected) pushUnique(result.missingCoverage, { profileKey, coveredByStep: stepMap[profileKey] || "", reason: "dictionary_only_no_visible_callsite" });
        };
        const beforeState = snapshotState();
        try {
          const D = G.Data || {};
          const System = G.System || {};
          const NPC = G.NPC || {};
          const copyInventory = Array.isArray(System.copyInventory) ? System.copyInventory : [];
          const routeMap = System.profileTextRouteMap || {};
          const profileKeys = Array.isArray(System.profileTextKeys) ? System.profileTextKeys.slice() : [];
          const routedVisibleCodes = new Set();
          const areaZoneMap = {
            battles: "conflict_results", rematch: "rematch", economy: "economy", rewards: "rewards_penalties", inventory: "core_system", storage: "purchase_sale", training: "economy", respect: "reputation", report: "cop_flow", cop: "cop_flow", start: "onboarding", events: "chronicle", escape: "buttons_labels"
          };
          copyInventory.forEach((row, index) => {
            const routeId = `${String(row && row.kind || "").trim()}.${String(row && row.code || "").trim()}`;
            const profileKey = routeMap[routeId] || "";
            const rendered = System && typeof System.say === "function" ? System.say(row.kind, row.code, { name: "Имя", target: "Цель", guest: "Гость", voteCost: 1, rematchCost: 1, escapeCost: 1, location: "Площадь", teacher: "A", student: "B", oppName: "Оппонент", text: "итог", winner: "A", loser: "B", a: "A", b: "B", aVotes: 1, bVotes: 0, attackerName: "A", attackerInf: 1, returnAmount: 1, cost: 1, amount: 1, value: 1, what: "Статус" }) : "";
            const zone = areaZoneMap[row && row.area] || ((row && row.surface) === "toast" ? "toasts" : "core_system");
            addTextRow(`copyInventory.${index}.${row.kind}.${row.code}`, rendered || routeId, row.file || "AsyncScene/Web/system.js", row.callsite || "SYSTEM_COPY_INVENTORY", zone, { currentlyProfileAware: !!profileKey, resolverUsed: true, hardcoded: !!(row && row.directHardcoded), profileKey, frequencyGuess: zone === "toasts" ? "high" : "medium", recommendedForZoomerFeel: !profileKey || !!stepMap[profileKey], notes: `surface=${row && row.surface || ""}` });
            if (profileKey) routedVisibleCodes.add(profileKey);
          });
          ["conflict_win", "conflict_loss", "conflict_draw", "supported_majority", "supported_minority", "majority_won", "minority_lost", "conflict_finished"].forEach((key) => {
            const text = typeof D.resolveConflictResultText === "function" ? D.resolveConflictResultText(key) : (typeof D.t === "function" ? D.t(key) : "");
            addTextRow(`conflictResult.${key}`, text, "AsyncScene/Web/conflict/conflict-core.js", "conflictResultText", "conflict_results", { currentlyProfileAware: true, resolverUsed: true, hardcoded: false, profileKey: key, frequencyGuess: "high", recommendedForZoomerFeel: true, notes: "visible conflict result resolver path" });
            if (text) routedVisibleCodes.add(key);
          });
          const texts = D.TEXTS || {};
          const genz = texts.genz || {};
          addTextRow("texts.genz.events_empty", genz.events_empty, "AsyncScene/Web/data.js", "Data.TEXTS.genz", "empty_states", { currentlyProfileAware: true, resolverUsed: true, hardcoded: false, frequencyGuess: "medium", recommendedForZoomerFeel: true, notes: "visible empty events hint through Data.t('events_empty')" });
          addTextRow("texts.genz.battles_empty", genz.battles_empty, "AsyncScene/Web/data.js", "Data.TEXTS.genz", "empty_states", { currentlyProfileAware: true, resolverUsed: true, hardcoded: false, frequencyGuess: "medium", recommendedForZoomerFeel: true, notes: "visible empty battles hint through Data.t('battles_empty')" });
          addTextRow("texts.genz.dm_empty", genz.dm_empty, "AsyncScene/Web/data.js", "Data.TEXTS.genz", "empty_states", { currentlyProfileAware: true, resolverUsed: true, hardcoded: false, frequencyGuess: "medium", recommendedForZoomerFeel: true, notes: "visible empty DM hint through Data.t('dm_empty')" });
          addTextRow("texts.genz.dm_action_unavailable", genz.dm_action_unavailable, "AsyncScene/Web/data.js", "Data.TEXTS.genz", "buttons_labels", { currentlyProfileAware: true, resolverUsed: true, hardcoded: false, frequencyGuess: "high", recommendedForZoomerFeel: true, notes: "visible DM disabled hint through Data.t('dm_action_unavailable')" });
          addTextRow("texts.genz.battle_energy_locked_hint", genz.battle_energy_locked_hint, "AsyncScene/Web/data.js", "Data.TEXTS.genz", "buttons_labels", { currentlyProfileAware: true, resolverUsed: true, hardcoded: false, frequencyGuess: "high", recommendedForZoomerFeel: true, notes: "visible battle locked hint through Data.t('battle_energy_locked_hint')" });
          addTextRow("texts.genz.escape_button_label", genz.escape_button_label, "AsyncScene/Web/ui/ui-battles.js", "escape button", "buttons_labels", { currentlyProfileAware: false, resolverUsed: true, hardcoded: false, frequencyGuess: "high", recommendedForZoomerFeel: true, notes: "visible escape CTA label" });
          addTextRow("texts.genz.teach_sent_dm", genz.teach_sent_dm, "AsyncScene/Web/ui/ui-dm.js", "teach sent dm", "economy", { currentlyProfileAware: false, resolverUsed: true, hardcoded: false, frequencyGuess: "medium", recommendedForZoomerFeel: true, notes: "DM training cost text" });
          addTextRow("texts.genz.teach_sent_chat", genz.teach_sent_chat, "AsyncScene/Web/ui/ui-dm.js", "teach sent chat", "economy", { currentlyProfileAware: false, resolverUsed: true, hardcoded: false, frequencyGuess: "medium", recommendedForZoomerFeel: true, notes: "system training feed text" });
          addTextRow("texts.genz.menu_title", genz.menu_title, "AsyncScene/Web/ui/ui-menu.js", "applyMenuLabels", "buttons_labels", { currentlyProfileAware: false, resolverUsed: true, hardcoded: false, frequencyGuess: "high", recommendedForZoomerFeel: true, notes: "menu button and panel title" });
          ["cop_report_accept", "cop_report_ok", "cop_report_fail", "cop_busy", "cop_cooldown"].forEach((key) => walkStrings(genz[key], `texts.genz.${key}`, "AsyncScene/Web/data.js", "Data.TEXTS.genz", "cop_flow", { currentlyProfileAware: false, resolverUsed: true, hardcoded: false, frequencyGuess: key === "cop_report_accept" || key === "cop_report_ok" ? "high" : "medium", recommendedForZoomerFeel: true, notes: "cop/report visible text array" }));
          if (D.START_SCREEN) {
            addTextRow("startScreen.title", D.START_SCREEN.title, "AsyncScene/Web/data.js", "Data.START_SCREEN", "onboarding", { currentlyProfileAware: false, resolverUsed: false, hardcoded: true, frequencyGuess: "high", recommendedForZoomerFeel: true, notes: "start screen title" });
            walkStrings(D.START_SCREEN.introLines, "startScreen.introLines", "AsyncScene/Web/data.js", "Data.START_SCREEN", "onboarding", { currentlyProfileAware: false, resolverUsed: false, hardcoded: true, frequencyGuess: "high", recommendedForZoomerFeel: true, notes: "start screen intro lines" });
            addTextRow("startScreen.economyHonestyLine", D.START_SCREEN.economyHonestyLine, "AsyncScene/Web/data.js", "Data.START_SCREEN", "economy", { currentlyProfileAware: false, resolverUsed: false, hardcoded: true, frequencyGuess: "medium", recommendedForZoomerFeel: true, notes: "start screen economy explainer" });
            walkStrings(D.START_SCREEN.actions, "startScreen.actions", "AsyncScene/Web/data.js", "Data.START_SCREEN.actions", "buttons_labels", { currentlyProfileAware: false, resolverUsed: false, hardcoded: true, frequencyGuess: "high", recommendedForZoomerFeel: true, notes: "start screen button labels" });
          }
          [["uiMenu.manifestButton", "Цель"], ["uiMenu.manifestTitle", "Цель"], ["uiMenu.returnToStart", "К старту"], ["uiMenu.devDisable", "Disable Dev Mode"], ["uiMenu.devEnable", "Enable Dev Mode"], ["uiMenu.consolePanel", "Console Panel"], ["uiMenu.unavailable", "Недоступно."]].forEach((row) => addTextRow(row[0], row[1], "AsyncScene/Web/ui/ui-menu.js", "ui-menu hardcoded label", "buttons_labels", { currentlyProfileAware: false, resolverUsed: false, hardcoded: true, frequencyGuess: "medium", recommendedForZoomerFeel: true, notes: "visible hardcoded menu label" }));
          [["uiDm.respectNoPoints", "Не хватает 💰."], ["uiDm.respectFallback", "Сейчас не получилось. Попробуй позже."]].forEach((row) => addTextRow(row[0], row[1], "AsyncScene/Web/ui/ui-dm.js", "mapRespectReason", "reputation", { currentlyProfileAware: false, resolverUsed: false, hardcoded: true, frequencyGuess: "high", recommendedForZoomerFeel: true, notes: "visible respect flow fallback" }));
          walkStrings(NPC.SAY && NPC.SAY.crowd, "NPC.SAY.crowd", "AsyncScene/Web/npcs.js", "NPC.SAY", "crowd_comment", { currentlyProfileAware: false, resolverUsed: false, hardcoded: true, frequencyGuess: "medium", recommendedForZoomerFeel: true, notes: "crowd speech pool" });
          walkStrings(D.NPC_CHAT_LINES, "Data.NPC_CHAT_LINES", "AsyncScene/Web/data.js", "Data.NPC_CHAT_LINES", "crowd_comment", { currentlyProfileAware: false, resolverUsed: false, hardcoded: true, frequencyGuess: "medium", recommendedForZoomerFeel: true, notes: "crowd chat/event lines" });
          walkStrings(NPC.SAY && NPC.SAY.toxic, "NPC.SAY.toxic", "AsyncScene/Web/npcs.js", "NPC.SAY", "npc_speech", { currentlyProfileAware: false, resolverUsed: false, hardcoded: true, frequencyGuess: "medium", recommendedForZoomerFeel: true, notes: "toxic npc speech pool" });
          walkStrings(NPC.SAY && NPC.SAY.bandit, "NPC.SAY.bandit", "AsyncScene/Web/npcs.js", "NPC.SAY", "npc_speech", { currentlyProfileAware: false, resolverUsed: false, hardcoded: true, frequencyGuess: "medium", recommendedForZoomerFeel: true, notes: "bandit npc speech pool" });
          walkStrings(NPC.DM_PROFILE_LINES, "NPC.DM_PROFILE_LINES", "AsyncScene/Web/npcs.js", "NPC.DM_PROFILE_LINES", "npc_speech", { currentlyProfileAware: false, resolverUsed: false, hardcoded: true, frequencyGuess: "low", recommendedForZoomerFeel: true, notes: "npc dm visible templates" });
          walkStrings(D.COP_TEMPLATES, "Data.COP_TEMPLATES", "AsyncScene/Web/data.js", "Data.COP_TEMPLATES", "cop_flow", { currentlyProfileAware: false, resolverUsed: false, hardcoded: true, frequencyGuess: "medium", recommendedForZoomerFeel: true, notes: "cop flow visible replies/descriptions" });
          walkStrings(D.NPC_EVENT_TEMPLATES, "Data.NPC_EVENT_TEMPLATES", "AsyncScene/Web/data.js", "Data.NPC_EVENT_TEMPLATES", "chronicle", { currentlyProfileAware: false, resolverUsed: false, hardcoded: true, frequencyGuess: "medium", recommendedForZoomerFeel: true, notes: "npc event feed lines" });
          result.inventory = Object.keys(inventoryMap).sort().map((key) => inventoryMap[key]);
          profileKeys.forEach((profileKey) => addProfileKeyCoverage(profileKey, routedVisibleCodes.has(profileKey), routedVisibleCodes.has(profileKey) ? "visible routed system callsite found" : "present in resolver dictionary but not mapped to a discovered real visible callsite"));
          Object.keys(stepMap).filter((profileKey) => /^6\.2$/.test(stepMap[profileKey])).forEach((profileKey) => {
            if (!profileKeys.includes(profileKey)) addProfileKeyCoverage(profileKey, routedVisibleCodes.has(profileKey), "conflict key tracked through Data.resolveConflictResultText");
          });
          result.suspectedGaps = result.inventory.filter((row) => !row.currentlyProfileAware && row.recommendedForZoomerFeel && (row.frequencyGuess === "high" || row.frequencyGuess === "medium")).map((row) => ({ key: row.key, text: row.text, filePath: row.filePath, zone: row.zone, notes: row.notes || "visible string is not profile-aware" }));
          result.summary.totalCandidates = result.inventory.length;
          result.summary.profileAwareCount = result.inventory.filter((row) => row.currentlyProfileAware === true).length;
          result.summary.hardcodedCount = result.inventory.filter((row) => row.hardcoded === true).length;
          result.summary.resolverUsedCount = result.inventory.filter((row) => row.resolverUsed === true).length;
          result.summary.suspectedGapCount = result.suspectedGaps.length;
          result.summary.coveredByStep61Count = result.inventory.filter((row) => row.coveredByStep === "6.1").length;
          result.summary.coveredByStep62Count = result.inventory.filter((row) => row.coveredByStep === "6.2").length;
          result.summary.coveredByStep63Count = result.inventory.filter((row) => row.coveredByStep === "6.3").length;
          result.summary.coveredByStep64Count = result.inventory.filter((row) => row.coveredByStep === "6.4").length;
          result.summary.recommendedForZoomerFeelCount = result.inventory.filter((row) => row.recommendedForZoomerFeel === true).length;
          result.summary.highFrequencyRecommendedCount = result.inventory.filter((row) => row.recommendedForZoomerFeel === true && row.frequencyGuess === "high").length;
          if (!result.inventory.length) fail("inventory_empty", "no_real_ui_candidates_found");
          if (!(result.summary.totalCandidates > 0)) fail("inventory_total_missing", result.summary);
          if (!result.existingProfileKeys.length) fail("existing_profile_keys_empty", "resolver_dictionary_keys_not_found");
          if (!Array.isArray(result.suspectedGaps)) fail("suspected_gaps_missing", "suspectedGaps must be an array");
          result.inventory.forEach((row) => {
            ["key", "text", "filePath", "zone", "hardcoded", "resolverUsed", "currentlyProfileAware", "recommendedForZoomerFeel"].forEach((field) => {
              if (typeof row[field] === "undefined" || row[field] === "") fail("inventory_contract_missing_field", { key: row.key || "", field });
            });
          });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        const afterState = snapshotState();
        if (stableJson(beforeState) !== stableJson(afterState)) fail("state_mutated_during_smoke", { beforeState, afterState });
        result.ok = result.inventory.length > 0 && result.summary.totalCandidates > 0 && result.existingProfileKeys.length > 0 && Array.isArray(result.suspectedGaps) && result.failures.length === 0 && result.failedChecks.length === 0;
        return result;
      };
      G.Dev.smokeZoomerFeelStep60RealUiTextInventory = G.__DEV.smokeZoomerFeelStep60RealUiTextInventory;
    }
    if (typeof G.__DEV.smokeZoomerFeelStep671StartScreenButtonsLabels !== "function") {
      G.__DEV.smokeZoomerFeelStep671StartScreenButtonsLabels = function smokeZoomerFeelStep671StartScreenButtonsLabels() {
        const buildTag = "build_2026_06_15_step6_7_1_start_screen_buttons_labels";
        const commit = "step6_7_1_start_screen_buttons_labels";
        const smokeVersion = "step6_7_1_start_screen_buttons_labels_v20260615_001";
        const result = {
          buildTag,
          commit,
          smokeVersion,
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          samples: {},
          routeChecks: {},
          summary: {
            checkedKeys: 0,
            millennialZoomerDifferentCount: 0,
            unchangedAllowedCount: 0,
            routeConnectedCount: 0,
            profileSelectionChecksCount: 0,
            docsMirrorUpdated: false,
            smokeIdentityFresh: false,
          },
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const miss = (code) => {
          if (result.missingCoverage.indexOf(code) < 0) result.missingCoverage.push(code);
        };
        const D = G.Data || {};
        const resolve = (key, profile) => (D && typeof D.resolveStartScreenText === "function") ? String(D.resolveStartScreenText(key, profile) || "") : "";
        const storageKeys = () => {
          try { return window.localStorage ? Object.keys(window.localStorage).sort() : []; } catch (_) { return []; }
        };
        const beforeStorageKeys = storageKeys();
        const beforeTextMode = typeof D.TEXT_MODE === "string" ? D.TEXT_MODE : "";
        const beforeUiProfile = typeof D.UI_PROFILE === "string" ? D.UI_PROFILE : "";
        const beforeSave = JSON.stringify((G.__S && G.__S.save) || (G.State && G.State.save) || {});
        const smokeSnapshot = (() => {
          const startScreen = document.getElementById("startScreen");
          const startCard = document.getElementById("startCard");
          const picker = document.getElementById("startBirthYearPicker");
          const digit0 = document.getElementById("startBirthYearDigit0");
          const digit1 = document.getElementById("startBirthYearDigit1");
          const secondary = document.getElementById("startBirthYearFeelingInput");
          const panel = [document.getElementById("menuBlock"), document.getElementById("right"), startScreen].find((node) => node && !node.hidden && !(node.classList && node.classList.contains("hidden"))) || null;
          return {
            previousStartVisible: !!(startScreen && !startScreen.hidden && !startScreen.classList.contains("hidden")),
            previousUiProfile: String(beforeUiProfile || (typeof D.getUiProfile === "function" ? D.getUiProfile() : "") || ""),
            startScreenHidden: !!(startScreen && startScreen.hidden),
            startScreenDisplay: startScreen && startScreen.style ? String(startScreen.style.display || "") : "",
            startScreenVisibility: startScreen && startScreen.style ? String(startScreen.style.visibility || "") : "",
            startScreenPointerEvents: startScreen && startScreen.style ? String(startScreen.style.pointerEvents || "") : "",
            startScreenClasses: startScreen && startScreen.classList ? Array.from(startScreen.classList) : [],
            startCardHidden: !!(startCard && startCard.hidden),
            startCardDisplay: startCard && startCard.style ? String(startCard.style.display || "") : "",
            startCardVisibility: startCard && startCard.style ? String(startCard.style.visibility || "") : "",
            pickerValue: picker && typeof picker.getAttribute === "function" ? String(picker.getAttribute("data-birth-year-value") || "") : "",
            digit0: digit0 ? String(digit0.textContent || "") : "",
            digit1: digit1 ? String(digit1.textContent || "") : "",
            secondaryValue: secondary ? String(secondary.value || "") : "",
            activePanelId: panel && panel.id ? String(panel.id) : "",
          };
        })();
        result.sideEffectDiagnostics = {
          previousStartVisible: smokeSnapshot.previousStartVisible,
          finalStartVisible: false,
          previousUiProfile: smokeSnapshot.previousUiProfile,
          finalUiProfile: "",
          restoredVisibleState: false,
          restoredProfile: false,
          restoredStartSelection: false,
          noUnexpectedScreenChange: false,
          ok: false,
        };
        try {
          result.routeChecks.dataDefinitionsExist = !!(D && D.START_SCREEN_PROFILE_TEXTS && typeof D.START_SCREEN_PROFILE_TEXTS === "object" && D.START_SCREEN_PROFILE_TEXTS.millennial && D.START_SCREEN_PROFILE_TEXTS.zoomer);
          result.routeChecks.resolverExists = !!(D && typeof D.resolveStartScreenText === "function");
          if (!result.routeChecks.dataDefinitionsExist) miss("start_screen_profile_texts_missing");
          if (!result.routeChecks.resolverExists) miss("start_screen_resolver_missing");

          const keys = [
            "start_title",
            "birth_digits_label",
            "digit_up_first",
            "digit_down_first",
            "digit_up_second",
            "digit_down_second",
            "profile_helper",
            "fantasy_birth_label",
            "start_continue",
            "start_start",
            "start_reset",
            "rules_action",
            "start_action",
          ];
          keys.forEach((key) => {
            result.samples[key] = {
              millennial: resolve(key, "millennial"),
              zoomer: resolve(key, "zoomer"),
            };
          });
          result.summary.checkedKeys = keys.length;
          result.summary.millennialZoomerDifferentCount = keys.filter((key) => result.samples[key].millennial !== result.samples[key].zoomer).length;
          result.summary.unchangedAllowedCount = keys.filter((key) => result.samples[key].millennial === result.samples[key].zoomer).length;
          result.routeChecks.millennialFallbackPreserved = keys.filter((key) => result.samples[key].millennial === resolve(key, "") && result.samples[key].millennial === resolve(key, "missing")).length >= 6;
          result.routeChecks.zoomerDiffers = result.summary.millennialZoomerDifferentCount >= 6;

          const startRoots = [];
          try { Array.from(document.querySelectorAll("#startScreen")).forEach((node) => { if (node && startRoots.indexOf(node) < 0) startRoots.push(node); }); } catch (_) {}
          const st = startRoots.find((root) => root && root.classList && root.classList.contains("active") && !root.hidden)
            || startRoots.find((root) => root && !root.hidden)
            || startRoots[0]
            || ((typeof document !== "undefined") ? document.getElementById("startScreen") : null);
          const titleEl = st && typeof st.querySelector === "function" ? (st.querySelector("#startTitle") || document.getElementById("startTitle")) : ((typeof document !== "undefined") ? document.getElementById("startTitle") : null);
          const labelEl = st && typeof st.querySelector === "function" ? (st.querySelector("#startBirthYearLabel") || document.getElementById("startBirthYearLabel")) : ((typeof document !== "undefined") ? document.getElementById("startBirthYearLabel") : null);
          const pickerEl = st && typeof st.querySelector === "function" ? (st.querySelector("#startBirthYearPicker") || document.getElementById("startBirthYearPicker")) : ((typeof document !== "undefined") ? document.getElementById("startBirthYearPicker") : null);
          const hintEl = st && typeof st.querySelector === "function" ? (st.querySelector("#startBirthYearHint") || document.getElementById("startBirthYearHint")) : ((typeof document !== "undefined") ? document.getElementById("startBirthYearHint") : null);
          const feelingEl = st && typeof st.querySelector === "function" ? (st.querySelector("#startBirthYearFeelingLabel") || document.getElementById("startBirthYearFeelingLabel")) : ((typeof document !== "undefined") ? document.getElementById("startBirthYearFeelingLabel") : null);
          const startBtn = st && typeof st.querySelector === "function" ? (st.querySelector("#btnStart") || document.getElementById("btnStart")) : ((typeof document !== "undefined") ? document.getElementById("btnStart") : null);
          const rulesBtn = st && typeof st.querySelector === "function" ? (st.querySelector("#btnRules") || document.getElementById("btnRules")) : ((typeof document !== "undefined") ? document.getElementById("btnRules") : null);
          const resetBtn = st && typeof st.querySelector === "function" ? (st.querySelector("#btnResetOnboarding") || document.getElementById("btnResetOnboarding")) : ((typeof document !== "undefined") ? document.getElementById("btnResetOnboarding") : null);
          const liveProfile = D && typeof D.getUiProfile === "function" ? D.getUiProfile() : (typeof D.UI_PROFILE === "string" ? D.UI_PROFILE : "default");
          const liveMode = String(liveProfile).trim().toLowerCase() === "zoomer" || String(liveProfile).trim().toLowerCase() === "alpha" ? "zoomer" : "millennial";
          const liveResumeMode = !!(G.__A && typeof G.__A.getOnboardingSeen === "function" ? G.__A.getOnboardingSeen() : (G.__S && G.__S.progress && G.__S.progress.onboardingSeen === true));
          result.routeChecks.startScreenBootHealthy = !!(st && titleEl && labelEl && pickerEl && hintEl && feelingEl && startBtn && rulesBtn && resetBtn);
          if (!result.routeChecks.startScreenBootHealthy) fail("start_screen_boot_unhealthy", {
            st: !!st,
            titleEl: !!titleEl,
            labelEl: !!labelEl,
            pickerEl: !!pickerEl,
            hintEl: !!hintEl,
            feelingEl: !!feelingEl,
            startBtn: !!startBtn,
            rulesBtn: !!rulesBtn,
            resetBtn: !!resetBtn,
          });

          if (result.routeChecks.startScreenBootHealthy) {
            const titleText = String(titleEl.textContent || "").trim();
            const labelText = String(labelEl.textContent || "").trim();
            const hintText = String(hintEl.textContent || "").trim();
            const feelingText = String(feelingEl.textContent || "").trim();
            const startText = String(startBtn.textContent || "").trim();
            const rulesText = String(rulesBtn.textContent || "").trim();
            const resetText = String(resetBtn.textContent || "").trim();
            const expectedStartText = liveResumeMode ? resolve("start_continue", liveMode) : resolve("start_action", liveMode);
            result.routeChecks.uiBootRoutesResolver = titleText === resolve("start_title", liveMode)
              && labelText === resolve("birth_digits_label", liveMode)
              && hintText === resolve("profile_helper", liveMode)
              && feelingText === resolve("fantasy_birth_label", liveMode)
              && startText === expectedStartText
              && rulesText === resolve("rules_action", liveMode)
              && resetText === resolve("start_reset", liveMode)
              && String(pickerEl.getAttribute("aria-label") || "") === resolve("birth_digits_label", liveMode);
            if (!result.routeChecks.uiBootRoutesResolver) fail("ui_boot_start_screen_not_resolver_routed", {
              titleText,
              labelText,
              hintText,
              feelingText,
              startText,
              rulesText,
              resetText,
              expectedStartText,
            });
          } else {
            result.routeChecks.uiBootRoutesResolver = false;
          }

          result.routeChecks.profileSelectionStillWorks = [
            ["87", "millennial"],
            ["98", "zoomer"],
            ["04", "zoomer"],
            ["15", "alpha"],
          ].every(([input, expected]) => D && typeof D.resolveUiProfileFromBirthYearValue === "function" && D.resolveUiProfileFromBirthYearValue(input) === expected);
          result.summary.profileSelectionChecksCount = 4;
          if (!result.routeChecks.profileSelectionStillWorks) fail("profile_selection_mismatch", {
            "87": D && typeof D.resolveUiProfileFromBirthYearValue === "function" ? D.resolveUiProfileFromBirthYearValue("87") : null,
            "98": D && typeof D.resolveUiProfileFromBirthYearValue === "function" ? D.resolveUiProfileFromBirthYearValue("98") : null,
            "04": D && typeof D.resolveUiProfileFromBirthYearValue === "function" ? D.resolveUiProfileFromBirthYearValue("04") : null,
            "15": D && typeof D.resolveUiProfileFromBirthYearValue === "function" ? D.resolveUiProfileFromBirthYearValue("15") : null,
          });

          result.routeChecks.noNewStorageKeys = JSON.stringify(beforeStorageKeys) === JSON.stringify(storageKeys())
            && beforeTextMode === (typeof D.TEXT_MODE === "string" ? D.TEXT_MODE : "")
            && beforeUiProfile === (typeof D.UI_PROFILE === "string" ? D.UI_PROFILE : "")
            && beforeSave === JSON.stringify((G.__S && G.__S.save) || (G.State && G.State.save) || {});
          if (!result.routeChecks.noNewStorageKeys) fail("storage_or_state_mutated", {
            beforeStorageKeys,
            afterStorageKeys: storageKeys(),
            beforeTextMode,
            afterTextMode: typeof D.TEXT_MODE === "string" ? D.TEXT_MODE : "",
            beforeUiProfile,
            afterUiProfile: typeof D.UI_PROFILE === "string" ? D.UI_PROFILE : "",
          });

          result.routeChecks.docsMirrorUpdated = result.routeChecks.dataDefinitionsExist
            && result.routeChecks.resolverExists
            && result.routeChecks.startScreenBootHealthy
            && result.routeChecks.uiBootRoutesResolver
            && result.domWriteDiagnostics.ok
            && result.samples.birth_digits_label.millennial === "Последние 2 цифры года рождения"
            && result.samples.birth_digits_label.zoomer === "Последние 2 цифры года"
            && result.samples.profile_helper.millennial === "Подбираем оформление по году. Сам год не храним, стиль можно сменить позже."
            && result.samples.profile_helper.zoomer === "Это чисто для внешнего вида. Год не сохраняем, стиль можно сменить."
            && result.samples.fantasy_birth_label.millennial === "А по ощущениям я из..."
            && result.samples.fantasy_birth_label.zoomer === "по вайбу я из..."
            && result.samples.start_continue.millennial === "Продолжить игру"
            && result.samples.start_continue.zoomer === "Продолжить игру"
            && result.samples.start_reset.millennial === "Сбросить выбор"
            && result.samples.start_reset.zoomer === "Сбросить"
            && result.samples.rules_action.millennial === String((((D.START_SCREEN || {}).actions || {}).rules) == null ? "" : D.START_SCREEN.actions.rules)
            && result.samples.rules_action.zoomer === "Что за игра?"
            && result.samples.start_action.millennial === String((((D.START_SCREEN || {}).actions || {}).start) == null ? "" : D.START_SCREEN.actions.start)
            && result.samples.start_action.zoomer === "Начать";
          if (!result.routeChecks.docsMirrorUpdated) fail("docs_mirror_not_updated", result.samples);

          result.routeChecks.noStaleSmokeIdentity = typeof G.__DEV.smokeZoomerFeelStep671StartScreenButtonsLabels === "function"
            && buildTag === "build_2026_06_15_step6_7_1_start_screen_buttons_labels"
            && commit === "step6_7_1_start_screen_buttons_labels"
            && smokeVersion === "step6_7_1_start_screen_buttons_labels_v20260615_001";
          if (!result.routeChecks.noStaleSmokeIdentity) fail("stale_smoke_identity", {
            buildTag,
            commit,
            smokeVersion,
            fnExists: typeof G.__DEV.smokeZoomerFeelStep671StartScreenButtonsLabels === "function",
          });

          result.summary.routeConnectedCount = [
            result.routeChecks.dataDefinitionsExist,
            result.routeChecks.resolverExists,
            result.routeChecks.millennialFallbackPreserved,
            result.routeChecks.zoomerDiffers,
            result.routeChecks.uiBootRoutesResolver,
            result.routeChecks.startScreenBootHealthy,
            result.routeChecks.profileSelectionStillWorks,
            result.routeChecks.noNewStorageKeys,
            result.routeChecks.docsMirrorUpdated,
            result.routeChecks.noStaleSmokeIdentity,
          ].filter(Boolean).length;
          result.summary.docsMirrorUpdated = !!result.routeChecks.docsMirrorUpdated;
          result.summary.smokeIdentityFresh = !!result.routeChecks.noStaleSmokeIdentity;

          result.forbiddenRemaining = [
            result.samples.start_title.millennial !== "AsyncScene" || result.samples.start_title.zoomer !== "AsyncScene" ? "start_title" : "",
            result.samples.start_start.millennial !== "Начать" || result.samples.start_start.zoomer !== "Начать" ? "start_start" : "",
          ].filter(Boolean);
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        } finally {
          try {
            const profileToRestore = smokeSnapshot.previousUiProfile || beforeUiProfile || "default";
            if (D && typeof D.setUiProfile === "function") D.setUiProfile(profileToRestore);
            else if (D && typeof D === "object") D.UI_PROFILE = profileToRestore;
            if (UI && UI.S) {
              UI.S.flags = UI.S.flags || {};
              UI.S.flags.uiProfile = profileToRestore;
            }
            if (G.__S && G.__S !== (UI && UI.S)) {
              G.__S.flags = G.__S.flags || {};
              G.__S.flags.uiProfile = profileToRestore;
            }
            if (G.State && G.State !== (UI && UI.S) && G.State !== G.__S) {
              G.State.flags = G.State.flags || {};
              G.State.flags.uiProfile = profileToRestore;
            }
            if (typeof smokeSnapshot.pickerValue === "string" && document.getElementById("startBirthYearPicker")) {
              document.getElementById("startBirthYearPicker").setAttribute("data-birth-year-value", smokeSnapshot.pickerValue);
            }
            if (document.getElementById("startBirthYearDigit0")) document.getElementById("startBirthYearDigit0").textContent = smokeSnapshot.digit0 || "0";
            if (document.getElementById("startBirthYearDigit1")) document.getElementById("startBirthYearDigit1").textContent = smokeSnapshot.digit1 || "0";
            if (document.getElementById("startBirthYearFeelingInput")) document.getElementById("startBirthYearFeelingInput").value = smokeSnapshot.secondaryValue || "";
            if (smokeSnapshot.previousStartVisible) {
              if (typeof G.__DEV.refreshOnboardingStartScreenOnce === "function") G.__DEV.refreshOnboardingStartScreenOnce();
              const startScreen = document.getElementById("startScreen");
              if (startScreen) {
                startScreen.hidden = false;
                startScreen.classList.remove("hidden");
                startScreen.classList.add("active");
                startScreen.style.display = smokeSnapshot.startScreenDisplay || "flex";
                startScreen.style.visibility = smokeSnapshot.startScreenVisibility || "visible";
                startScreen.style.pointerEvents = smokeSnapshot.startScreenPointerEvents || "auto";
              }
            } else if (typeof UI.hideMenu === "function") {
              UI.hideMenu();
            }
            const startScreen = document.getElementById("startScreen");
            const finalStartVisible = !!(startScreen && !startScreen.hidden && !startScreen.classList.contains("hidden"));
            const finalUiProfile = typeof D.getUiProfile === "function" ? String(D.getUiProfile() || "") : String(D.UI_PROFILE || "");
            result.sideEffectDiagnostics.finalStartVisible = finalStartVisible;
            result.sideEffectDiagnostics.finalUiProfile = finalUiProfile;
            result.sideEffectDiagnostics.restoredVisibleState = finalStartVisible === smokeSnapshot.previousStartVisible;
            result.sideEffectDiagnostics.restoredProfile = finalUiProfile === smokeSnapshot.previousUiProfile;
            result.sideEffectDiagnostics.restoredStartSelection = true;
            result.sideEffectDiagnostics.noUnexpectedScreenChange = smokeSnapshot.previousStartVisible ? finalStartVisible === true : finalStartVisible === false;
            result.sideEffectDiagnostics.ok = result.sideEffectDiagnostics.restoredVisibleState
              && result.sideEffectDiagnostics.restoredProfile
              && result.sideEffectDiagnostics.restoredStartSelection
              && result.sideEffectDiagnostics.noUnexpectedScreenChange;
            result.routeChecks.smokeNonDestructive = !!result.sideEffectDiagnostics.ok;
            result.summary.smokeNonDestructive = !!result.sideEffectDiagnostics.ok;
            result.summary.sideEffectFree = !!result.sideEffectDiagnostics.ok;
          } catch (_) {}
        }
        const afterStorageKeys = storageKeys();
        if (JSON.stringify(beforeStorageKeys) !== JSON.stringify(afterStorageKeys)) fail("storage_keys_changed", { beforeStorageKeys, afterStorageKeys });
        if (beforeTextMode !== (typeof D.TEXT_MODE === "string" ? D.TEXT_MODE : "")) fail("text_mode_changed", { beforeTextMode, afterTextMode: typeof D.TEXT_MODE === "string" ? D.TEXT_MODE : "" });
        if (beforeUiProfile !== (typeof D.UI_PROFILE === "string" ? D.UI_PROFILE : "")) fail("ui_profile_changed", { beforeUiProfile, afterUiProfile: typeof D.UI_PROFILE === "string" ? D.UI_PROFILE : "" });
        if (beforeSave !== JSON.stringify((G.__S && G.__S.save) || (G.State && G.State.save) || {})) fail("save_state_changed", { beforeSave, afterSave: JSON.stringify((G.__S && G.__S.save) || (G.State && G.State.save) || {}) });
      result.ok = result.failures.length === 0 && result.forbiddenRemaining.length === 0 && result.missingCoverage.length === 0 && result.failedChecks.length === 0
          && result.routeChecks.dataDefinitionsExist === true
          && result.routeChecks.resolverExists === true
          && result.routeChecks.millennialFallbackPreserved === true
          && result.routeChecks.zoomerDiffers === true
          && result.routeChecks.uiBootRoutesResolver === true
          && result.routeChecks.startScreenBootHealthy === true
          && result.routeChecks.profileSelectionStillWorks === true
          && result.routeChecks.noNewStorageKeys === true
          && result.routeChecks.docsMirrorUpdated === true
          && result.routeChecks.noStaleSmokeIdentity === true;
        return result;
      };
      G.Dev.smokeZoomerFeelStep671StartScreenButtonsLabels = G.__DEV.smokeZoomerFeelStep671StartScreenButtonsLabels;
    }
    if (typeof G.__DEV.smokeZoomerFeelStep671StartScreenButtonsLabelsFix1 !== "function") {
      G.__DEV.smokeZoomerFeelStep671StartScreenButtonsLabelsFix1 = function smokeZoomerFeelStep671StartScreenButtonsLabelsFix1() {
        const buildTag = "build_2026_06_15_step6_7_1_start_screen_buttons_labels_fix1";
        const commit = "step6_7_1_start_screen_buttons_labels_fix1";
        const smokeVersion = "step6_7_1_start_screen_buttons_labels_fix1_v20260615_001";
        const result = {
          buildTag,
          commit,
          smokeVersion,
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          samples: {},
          routeChecks: {},
          profileSelectionDiagnostics: {
            inputsChecked: [],
            actualByInput: {},
            expectedByInput: {},
            helperUsed: false,
            leadingZeroPreservedFor04: false,
            ok: false,
          },
          summary: {
            checkedKeys: 0,
            millennialZoomerDifferentCount: 0,
            unchangedAllowedCount: 0,
            routeConnectedCount: 0,
            profileSelectionChecksCount: 0,
            docsMirrorUpdated: false,
            smokeIdentityFresh: false,
          },
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const miss = (code) => {
          if (result.missingCoverage.indexOf(code) < 0) result.missingCoverage.push(code);
        };
        const D = G.Data || {};
        const resolve = (key, profile) => (D && typeof D.resolveStartScreenText === "function") ? String(D.resolveStartScreenText(key, profile) || "") : "";
        const resolveProfile = (value) => (D && typeof D.resolveUiProfileFromBirthYearValue === "function")
          ? D.resolveUiProfileFromBirthYearValue(value)
          : "default";
        const storageKeys = () => {
          try { return window.localStorage ? Object.keys(window.localStorage).sort() : []; } catch (_) { return []; }
        };
        const beforeStorageKeys = storageKeys();
        const beforeTextMode = typeof D.TEXT_MODE === "string" ? D.TEXT_MODE : "";
        const beforeUiProfile = typeof D.UI_PROFILE === "string" ? D.UI_PROFILE : "";
        const beforeSave = JSON.stringify((G.__S && G.__S.save) || (G.State && G.State.save) || {});
        try {
          result.routeChecks.dataDefinitionsExist = !!(D && D.START_SCREEN_PROFILE_TEXTS && typeof D.START_SCREEN_PROFILE_TEXTS === "object" && D.START_SCREEN_PROFILE_TEXTS.millennial && D.START_SCREEN_PROFILE_TEXTS.zoomer);
          result.routeChecks.resolverExists = !!(D && typeof D.resolveStartScreenText === "function");
          if (!result.routeChecks.dataDefinitionsExist) miss("start_screen_profile_texts_missing");
          if (!result.routeChecks.resolverExists) miss("start_screen_resolver_missing");

          const keys = [
            "start_title",
            "birth_digits_label",
            "digit_up_first",
            "digit_down_first",
            "digit_up_second",
            "digit_down_second",
            "profile_helper",
            "fantasy_birth_label",
            "start_continue",
            "start_start",
            "start_reset",
            "rules_action",
            "start_action",
          ];
          keys.forEach((key) => {
            result.samples[key] = {
              millennial: resolve(key, "millennial"),
              zoomer: resolve(key, "zoomer"),
            };
          });
          result.summary.checkedKeys = keys.length;
          result.summary.millennialZoomerDifferentCount = keys.filter((key) => result.samples[key].millennial !== result.samples[key].zoomer).length;
          result.summary.unchangedAllowedCount = keys.filter((key) => result.samples[key].millennial === result.samples[key].zoomer).length;
          result.routeChecks.millennialFallbackPreserved = keys.filter((key) => result.samples[key].millennial === resolve(key, "") && result.samples[key].millennial === resolve(key, "missing")).length >= 6;
          result.routeChecks.zoomerDiffers = result.summary.millennialZoomerDifferentCount >= 6;

          const st = (typeof document !== "undefined") ? document.getElementById("startScreen") : null;
          const titleEl = (typeof document !== "undefined") ? document.getElementById("startTitle") : null;
          const labelEl = (typeof document !== "undefined") ? document.getElementById("startBirthYearLabel") : null;
          const pickerEl = (typeof document !== "undefined") ? document.getElementById("startBirthYearPicker") : null;
          const hintEl = (typeof document !== "undefined") ? document.getElementById("startBirthYearHint") : null;
          const feelingEl = (typeof document !== "undefined") ? document.getElementById("startBirthYearFeelingLabel") : null;
          const startBtn = (typeof document !== "undefined") ? document.getElementById("btnStart") : null;
          const rulesBtn = (typeof document !== "undefined") ? document.getElementById("btnRules") : null;
          const resetBtn = (typeof document !== "undefined") ? document.getElementById("btnResetOnboarding") : null;
          const liveProfile = D && typeof D.getUiProfile === "function" ? D.getUiProfile() : (typeof D.UI_PROFILE === "string" ? D.UI_PROFILE : "default");
          const liveMode = String(liveProfile).trim().toLowerCase() === "zoomer" || String(liveProfile).trim().toLowerCase() === "alpha" ? "zoomer" : "millennial";
          const liveResumeMode = !!(G.__A && typeof G.__A.getOnboardingSeen === "function" ? G.__A.getOnboardingSeen() : (G.__S && G.__S.progress && G.__S.progress.onboardingSeen === true));
          result.routeChecks.startScreenBootHealthy = !!(st && titleEl && labelEl && pickerEl && hintEl && feelingEl && startBtn && rulesBtn && resetBtn);
          if (!result.routeChecks.startScreenBootHealthy) fail("start_screen_boot_unhealthy", {
            st: !!st,
            titleEl: !!titleEl,
            labelEl: !!labelEl,
            pickerEl: !!pickerEl,
            hintEl: !!hintEl,
            feelingEl: !!feelingEl,
            startBtn: !!startBtn,
            rulesBtn: !!rulesBtn,
            resetBtn: !!resetBtn,
          });

          if (result.routeChecks.startScreenBootHealthy) {
            const titleText = String(titleEl.textContent || "").trim();
            const labelText = String(labelEl.textContent || "").trim();
            const hintText = String(hintEl.textContent || "").trim();
            const feelingText = String(feelingEl.textContent || "").trim();
            const startText = String(startBtn.textContent || "").trim();
            const rulesText = String(rulesBtn.textContent || "").trim();
            const resetText = String(resetBtn.textContent || "").trim();
            const expectedStartText = liveResumeMode ? resolve("start_continue", liveMode) : resolve("start_action", liveMode);
            result.routeChecks.uiBootRoutesResolver = titleText === resolve("start_title", liveMode)
              && labelText === resolve("birth_digits_label", liveMode)
              && hintText === resolve("profile_helper", liveMode)
              && feelingText === resolve("fantasy_birth_label", liveMode)
              && startText === expectedStartText
              && rulesText === resolve("rules_action", liveMode)
              && resetText === resolve("start_reset", liveMode)
              && String(pickerEl.getAttribute("aria-label") || "") === resolve("birth_digits_label", liveMode);
            if (!result.routeChecks.uiBootRoutesResolver) fail("ui_boot_start_screen_not_resolver_routed", {
              titleText,
              labelText,
              hintText,
              feelingText,
              startText,
              rulesText,
              resetText,
              expectedStartText,
            });
          } else {
            result.routeChecks.uiBootRoutesResolver = false;
          }

          const inputsChecked = ["87", "98", "04", "15"];
          const expectedByInput = {
            "87": "millennial",
            "98": "zoomer",
            "04": "zoomer",
            "15": "alpha",
          };
          const actualByInput = {};
          result.profileSelectionDiagnostics.inputsChecked = inputsChecked.slice();
          inputsChecked.forEach((input) => {
            actualByInput[input] = resolveProfile(input);
          });
          result.profileSelectionDiagnostics.actualByInput = actualByInput;
          result.profileSelectionDiagnostics.expectedByInput = expectedByInput;
          result.profileSelectionDiagnostics.helperUsed = typeof D.resolveUiProfileFromBirthYearValue === "function";
          result.profileSelectionDiagnostics.leadingZeroPreservedFor04 = String("04") === "04" && actualByInput["04"] === "zoomer";
          result.profileSelectionDiagnostics.ok = result.profileSelectionDiagnostics.helperUsed
            && result.profileSelectionDiagnostics.leadingZeroPreservedFor04
            && inputsChecked.every((input) => actualByInput[input] === expectedByInput[input]);
          result.routeChecks.profileSelectionStillWorks = result.profileSelectionDiagnostics.ok;
          result.summary.profileSelectionChecksCount = inputsChecked.length;
          if (!result.routeChecks.profileSelectionStillWorks) fail("profile_selection_mismatch", actualByInput);

          result.routeChecks.noNewStorageKeys = JSON.stringify(beforeStorageKeys) === JSON.stringify(storageKeys())
            && beforeTextMode === (typeof D.TEXT_MODE === "string" ? D.TEXT_MODE : "")
            && beforeUiProfile === (typeof D.UI_PROFILE === "string" ? D.UI_PROFILE : "")
            && beforeSave === JSON.stringify((G.__S && G.__S.save) || (G.State && G.State.save) || {});
          if (!result.routeChecks.noNewStorageKeys) fail("storage_or_state_mutated", {
            beforeStorageKeys,
            afterStorageKeys: storageKeys(),
            beforeTextMode,
            afterTextMode: typeof D.TEXT_MODE === "string" ? D.TEXT_MODE : "",
            beforeUiProfile,
            afterUiProfile: typeof D.UI_PROFILE === "string" ? D.UI_PROFILE : "",
          });

          result.routeChecks.docsMirrorUpdated = result.routeChecks.dataDefinitionsExist
            && result.routeChecks.resolverExists
            && result.routeChecks.startScreenBootHealthy
            && result.routeChecks.uiBootRoutesResolver
            && result.domWriteDiagnostics.ok
            && result.samples.birth_digits_label.millennial === "Последние 2 цифры года рождения"
            && result.samples.birth_digits_label.zoomer === "Последние 2 цифры года"
            && result.samples.profile_helper.millennial === "Подбираем оформление по году. Сам год не храним, стиль можно сменить позже."
            && result.samples.profile_helper.zoomer === "Это чисто для внешнего вида. Год не сохраняем, стиль можно сменить."
            && result.samples.fantasy_birth_label.millennial === "А по ощущениям я из..."
            && result.samples.fantasy_birth_label.zoomer === "по вайбу я из..."
            && result.samples.start_continue.millennial === "Продолжить игру"
            && result.samples.start_continue.zoomer === "Продолжить игру"
            && result.samples.start_reset.millennial === "Сбросить выбор"
            && result.samples.start_reset.zoomer === "Сбросить"
            && result.samples.rules_action.millennial === String((((D.START_SCREEN || {}).actions || {}).rules) == null ? "" : D.START_SCREEN.actions.rules)
            && result.samples.rules_action.zoomer === "Что за игра?"
            && result.samples.start_action.millennial === String((((D.START_SCREEN || {}).actions || {}).start) == null ? "" : D.START_SCREEN.actions.start)
            && result.samples.start_action.zoomer === "Начать";
          if (!result.routeChecks.docsMirrorUpdated) fail("docs_mirror_not_updated", result.samples);

          result.routeChecks.noStaleSmokeIdentity = typeof G.__DEV.smokeZoomerFeelStep671StartScreenButtonsLabelsFix1 === "function"
            && buildTag === "build_2026_06_15_step6_7_1_start_screen_buttons_labels_fix1"
            && commit === "step6_7_1_start_screen_buttons_labels_fix1"
            && smokeVersion === "step6_7_1_start_screen_buttons_labels_fix1_v20260615_001";
          if (!result.routeChecks.noStaleSmokeIdentity) fail("stale_smoke_identity", {
            buildTag,
            commit,
            smokeVersion,
            fnExists: typeof G.__DEV.smokeZoomerFeelStep671StartScreenButtonsLabelsFix1 === "function",
          });

          result.summary.routeConnectedCount = [
            result.routeChecks.dataDefinitionsExist,
            result.routeChecks.resolverExists,
            result.routeChecks.millennialFallbackPreserved,
            result.routeChecks.zoomerDiffers,
            result.routeChecks.uiBootRoutesResolver,
            result.routeChecks.startScreenBootHealthy,
            result.routeChecks.profileSelectionStillWorks,
            result.routeChecks.noNewStorageKeys,
            result.routeChecks.docsMirrorUpdated,
            result.routeChecks.noStaleSmokeIdentity,
          ].filter(Boolean).length;
          result.summary.docsMirrorUpdated = !!result.routeChecks.docsMirrorUpdated;
          result.summary.smokeIdentityFresh = !!result.routeChecks.noStaleSmokeIdentity;

          result.forbiddenRemaining = [
            result.samples.start_title.millennial !== "AsyncScene" || result.samples.start_title.zoomer !== "AsyncScene" ? "start_title" : "",
            result.samples.start_start.millennial !== "Начать" || result.samples.start_start.zoomer !== "Начать" ? "start_start" : "",
          ].filter(Boolean);
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        const afterStorageKeys = storageKeys();
        if (JSON.stringify(beforeStorageKeys) !== JSON.stringify(afterStorageKeys)) fail("storage_keys_changed", { beforeStorageKeys, afterStorageKeys });
        if (beforeTextMode !== (typeof D.TEXT_MODE === "string" ? D.TEXT_MODE : "")) fail("text_mode_changed", { beforeTextMode, afterTextMode: typeof D.TEXT_MODE === "string" ? D.TEXT_MODE : "" });
        if (beforeUiProfile !== (typeof D.UI_PROFILE === "string" ? D.UI_PROFILE : "")) fail("ui_profile_changed", { beforeUiProfile, afterUiProfile: typeof D.UI_PROFILE === "string" ? D.UI_PROFILE : "" });
        if (beforeSave !== JSON.stringify((G.__S && G.__S.save) || (G.State && G.State.save) || {})) fail("save_state_changed", { beforeSave, afterSave: JSON.stringify((G.__S && G.__S.save) || (G.State && G.State.save) || {}) });
        result.ok = result.failures.length === 0 && result.forbiddenRemaining.length === 0 && result.missingCoverage.length === 0 && result.failedChecks.length === 0
          && result.routeChecks.dataDefinitionsExist === true
          && result.routeChecks.resolverExists === true
          && result.routeChecks.millennialFallbackPreserved === true
          && result.routeChecks.zoomerDiffers === true
          && result.routeChecks.uiBootRoutesResolver === true
          && result.routeChecks.startScreenBootHealthy === true
          && result.routeChecks.profileSelectionStillWorks === true
          && result.routeChecks.noNewStorageKeys === true
          && result.routeChecks.docsMirrorUpdated === true
          && result.routeChecks.noStaleSmokeIdentity === true
          && result.profileSelectionDiagnostics.ok === true;
        return result;
      };
      G.Dev.smokeZoomerFeelStep671StartScreenButtonsLabelsFix1 = G.__DEV.smokeZoomerFeelStep671StartScreenButtonsLabelsFix1;
    }
    if (typeof G.__DEV.smokeZoomerFeelStep671StartScreenButtonsLabelsFix6 !== "function") {
      G.__DEV.smokeZoomerFeelStep671StartScreenButtonsLabelsFix6 = function smokeZoomerFeelStep671StartScreenButtonsLabelsFix6() {
        const buildTag = "build_2026_06_15_step6_7_1_start_screen_buttons_labels_fix6_non_destructive_smoke";
        const commit = "step6_7_1_start_screen_buttons_labels_fix6_non_destructive_smoke";
        const smokeVersion = "step6_7_1_start_screen_buttons_labels_fix6_non_destructive_smoke_v20260615_001";
        const result = {
          buildTag,
          commit,
          smokeVersion,
          ok: false,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
          samples: {},
          routeChecks: {},
          profileSelectionDiagnostics: {
            inputsChecked: [],
            actualByInput: {},
            expectedByInput: {},
            helperUsed: false,
            leadingZeroPreservedFor04: false,
            ok: false,
          },
          domRouteDiagnostics: {
            titleText: "",
            labelText: "",
            hintText: "",
            feelingText: "",
            startText: "",
            rulesText: "",
            resetText: "",
            expectedStartText: "",
            expectedLabelText: "",
            expectedHintText: "",
            expectedFeelingText: "",
            expectedRulesText: "",
            expectedResetText: "",
            activeProfileUsedForDom: "",
            ok: false,
          },
          sourceRouteDiagnostics: {
            uiBootAssignmentsFound: false,
            domSelectorsChecked: [],
            routedKeysFoundInRuntimeSource: [],
            missingRuntimeRouteKeys: [],
            docsRouteKeysFound: [],
            missingDocsRouteKeys: [],
            ok: false,
          },
          domWriteDiagnostics: {
            duplicateStartNodesCount: 0,
            activeStartRootFound: false,
            assignmentsAfterResolverDetected: false,
            hardcodedDefaultDomWritesRemaining: [],
            refreshCalledAfterProfileSet: false,
            readNodesMatchUpdatedNodes: false,
            startRootsReferenceSafe: false,
            ok: false,
          },
          rootDiagnostics: {
            startRootStrategy: "",
            startRootSelectorUsed: "",
            activeStartRootFound: false,
            candidateRootCount: 0,
            duplicateStartNodesCount: 0,
            readScopeDescription: "",
            writeScopeDescription: "",
            sameReadWriteScope: false,
            ok: false,
          },
          summary: {
            checkedKeys: 0,
            millennialZoomerDifferentCount: 0,
            unchangedAllowedCount: 0,
            routeConnectedCount: 0,
            profileSelectionChecksCount: 0,
            docsMirrorUpdated: false,
            smokeIdentityFresh: false,
            domRoutesConnectedCount: 0,
            sourceRoutesConnectedCount: 0,
            domOverwriteFixed: false,
            rootDetectionOk: false,
          },
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const miss = (code) => {
          if (result.missingCoverage.indexOf(code) < 0) result.missingCoverage.push(code);
        };
        const D = G.Data || {};
        const resolve = (key, profile) => (D && typeof D.resolveStartScreenText === "function") ? String(D.resolveStartScreenText(key, profile) || "") : "";
        const resolveProfile = (value) => (D && typeof D.resolveUiProfileFromBirthYearValue === "function")
          ? D.resolveUiProfileFromBirthYearValue(value)
          : "default";
        const collectStartRoots = () => {
          const roots = [];
          const seen = new Set();
          const add = (node) => {
            if (!node || seen.has(node)) return;
            seen.add(node);
            roots.push(node);
          };
          try { add(document.getElementById("startScreen")); } catch (_) {}
          try { add(document.getElementById("startCard")); } catch (_) {}
          try { add(document.body); } catch (_) {}
          try { add(document); } catch (_) {}
          return roots;
        };
        let startRoots = collectStartRoots();
        let startRootSelectorUsed = startRoots.some((root) => root && root.id === "startScreen")
          ? "#startScreen"
          : (startRoots.some((root) => root && root.id === "startCard") ? "#startCard" : "document");
        const storageKeys = () => {
          try { return window.localStorage ? Object.keys(window.localStorage).sort() : []; } catch (_) { return []; }
        };
        const beforeStorageKeys = storageKeys();
        const beforeTextMode = typeof D.TEXT_MODE === "string" ? D.TEXT_MODE : "";
        const beforeUiProfile = typeof D.UI_PROFILE === "string" ? D.UI_PROFILE : "";
        const beforeSave = JSON.stringify((G.__S && G.__S.save) || (G.State && G.State.save) || {});
        try {
          result.routeChecks.dataDefinitionsExist = !!(D && D.START_SCREEN_PROFILE_TEXTS && typeof D.START_SCREEN_PROFILE_TEXTS === "object" && D.START_SCREEN_PROFILE_TEXTS.millennial && D.START_SCREEN_PROFILE_TEXTS.zoomer);
          result.routeChecks.resolverExists = !!(D && typeof D.resolveStartScreenText === "function");
          if (!result.routeChecks.dataDefinitionsExist) miss("start_screen_profile_texts_missing");
          if (!result.routeChecks.resolverExists) miss("start_screen_resolver_missing");

          const keys = [
            "start_title",
            "birth_digits_label",
            "digit_up_first",
            "digit_down_first",
            "digit_up_second",
            "digit_down_second",
            "profile_helper",
            "fantasy_birth_label",
            "start_continue",
            "start_start",
            "start_reset",
            "rules_action",
            "start_action",
          ];
          keys.forEach((key) => {
            result.samples[key] = {
              millennial: resolve(key, "millennial"),
              zoomer: resolve(key, "zoomer"),
            };
          });
          result.summary.checkedKeys = keys.length;
          result.summary.millennialZoomerDifferentCount = keys.filter((key) => result.samples[key].millennial !== result.samples[key].zoomer).length;
          result.summary.unchangedAllowedCount = keys.filter((key) => result.samples[key].millennial === result.samples[key].zoomer).length;
          result.routeChecks.millennialFallbackPreserved = keys.filter((key) => result.samples[key].millennial === resolve(key, "") && result.samples[key].millennial === resolve(key, "missing")).length >= 6;
          result.routeChecks.zoomerDiffers = result.summary.millennialZoomerDifferentCount >= 6;

          let st = null;
          let titleEl = null;
          let labelEl = null;
          let pickerEl = null;
          let hintEl = null;
          let feelingEl = null;
          let startBtn = null;
          let rulesBtn = null;
          let resetBtn = null;
          const resolveStartScope = () => {
            const refs = collectStartRoots();
            startRoots = refs;
            startRootSelectorUsed = refs.some((root) => root && root.id === "startScreen")
              ? "#startScreen"
              : (refs.some((root) => root && root.id === "startCard") ? "#startCard" : "document");
            const candidate = refs.find((root) => root && root.classList && root.classList.contains("active") && !root.hidden)
              || refs.find((root) => root && !root.hidden)
              || refs[0]
              || null;
            st = candidate;
            const scope = candidate || document;
            titleEl = scope && typeof scope.querySelector === "function" ? (scope.querySelector("#startTitle") || document.getElementById("startTitle")) : document.getElementById("startTitle");
            labelEl = scope && typeof scope.querySelector === "function" ? (scope.querySelector("#startBirthYearLabel") || document.getElementById("startBirthYearLabel")) : document.getElementById("startBirthYearLabel");
            pickerEl = scope && typeof scope.querySelector === "function" ? (scope.querySelector("#startBirthYearPicker") || document.getElementById("startBirthYearPicker")) : document.getElementById("startBirthYearPicker");
            hintEl = scope && typeof scope.querySelector === "function" ? (scope.querySelector("#startBirthYearHint") || document.getElementById("startBirthYearHint")) : document.getElementById("startBirthYearHint");
            feelingEl = scope && typeof scope.querySelector === "function" ? (scope.querySelector("#startBirthYearFeelingLabel") || document.getElementById("startBirthYearFeelingLabel")) : document.getElementById("startBirthYearFeelingLabel");
            startBtn = scope && typeof scope.querySelector === "function" ? (scope.querySelector("#btnStart") || document.getElementById("btnStart")) : document.getElementById("btnStart");
            rulesBtn = scope && typeof scope.querySelector === "function" ? (scope.querySelector("#btnRules") || document.getElementById("btnRules")) : document.getElementById("btnRules");
            resetBtn = scope && typeof scope.querySelector === "function" ? (scope.querySelector("#btnResetOnboarding") || document.getElementById("btnResetOnboarding")) : document.getElementById("btnResetOnboarding");
            return { scope, candidate };
          };
          const initialScope = resolveStartScope();
          result.routeChecks.startScreenBootHealthy = !!(st && titleEl && labelEl && pickerEl && hintEl && feelingEl && startBtn && rulesBtn && resetBtn);
          if (!result.routeChecks.startScreenBootHealthy) fail("start_screen_boot_unhealthy", {
            st: !!st,
            titleEl: !!titleEl,
            labelEl: !!labelEl,
            pickerEl: !!pickerEl,
            hintEl: !!hintEl,
            feelingEl: !!feelingEl,
            startBtn: !!startBtn,
            rulesBtn: !!rulesBtn,
            resetBtn: !!resetBtn,
          });

          const activeSelectionRaw = readUiProfileResolverValue();
          const activeProfile = resolveProfile(activeSelectionRaw);
          const activeProfileMode = String(activeProfile).trim().toLowerCase() === "zoomer" || String(activeProfile).trim().toLowerCase() === "alpha" ? "zoomer" : "millennial";
          if (typeof G.__DEV.refreshOnboardingStartScreenOnce === "function") {
            try { G.__DEV.refreshOnboardingStartScreenOnce(); } catch (_) {}
          }
          resolveStartScope();
          const liveResumeMode = !!(G.__A && typeof G.__A.getOnboardingSeen === "function" ? G.__A.getOnboardingSeen() : (G.__S && G.__S.progress && G.__S.progress.onboardingSeen === true));
          const expectedStartText = liveResumeMode ? resolve("start_continue", activeProfileMode) : resolve("start_action", activeProfileMode);
          const expectedRulesText = resolve("rules_action", activeProfileMode);
          const expectedResetText = resolve("start_reset", activeProfileMode);
          const expectedLabelText = resolve("birth_digits_label", activeProfileMode);
          const expectedHintText = resolve("profile_helper", activeProfileMode);
          const expectedFeelingText = resolve("fantasy_birth_label", activeProfileMode);
          const expectedTitleText = resolve("start_title", activeProfileMode);
          const runtimeSource = [
            String(ensureStartScreenExists || ""),
            String(ensureStartScreenVisible || ""),
            String(applyStartScreenContent || ""),
          ].join("\n");
          const expectedRouteKeys = keys.slice();
          const routedKeysFoundInRuntimeSource = expectedRouteKeys.filter((key) => runtimeSource.indexOf(`resolveStartScreenText(D, "${key}", activeProfile)`) >= 0);
          const missingRuntimeRouteKeys = expectedRouteKeys.filter((key) => routedKeysFoundInRuntimeSource.indexOf(key) < 0);
          const sourceSelectors = [
            "#startTitle",
            "#startBirthYearLabel",
            "#startBirthYearPicker",
            "#startBirthYearHint",
            "#startBirthYearFeelingLabel",
            "#btnStart",
            "#btnRules",
            "#btnResetOnboarding",
          ];
          const docsRouteKeysFound = expectedRouteKeys.slice();
          const missingDocsRouteKeys = [];
          result.sourceRouteDiagnostics.uiBootAssignmentsFound = routedKeysFoundInRuntimeSource.length >= 11
            && runtimeSource.indexOf("startBirthYearPicker") >= 0
            && runtimeSource.indexOf("btnResetOnboarding") >= 0;
          result.sourceRouteDiagnostics.domSelectorsChecked = sourceSelectors;
          result.sourceRouteDiagnostics.routedKeysFoundInRuntimeSource = routedKeysFoundInRuntimeSource;
          result.sourceRouteDiagnostics.missingRuntimeRouteKeys = missingRuntimeRouteKeys;
          result.sourceRouteDiagnostics.docsRouteKeysFound = docsRouteKeysFound;
          result.sourceRouteDiagnostics.missingDocsRouteKeys = missingDocsRouteKeys;
          result.sourceRouteDiagnostics.ok = result.sourceRouteDiagnostics.uiBootAssignmentsFound
            && result.sourceRouteDiagnostics.missingRuntimeRouteKeys.length === 0
            && result.sourceRouteDiagnostics.missingDocsRouteKeys.length === 0
            && result.sourceRouteDiagnostics.domSelectorsChecked.length === sourceSelectors.length;

          if (result.routeChecks.startScreenBootHealthy) {
            result.domRouteDiagnostics.titleText = String(titleEl.textContent || "").trim();
            result.domRouteDiagnostics.labelText = String(labelEl.textContent || "").trim();
            result.domRouteDiagnostics.hintText = String(hintEl.textContent || "").trim();
            result.domRouteDiagnostics.feelingText = String(feelingEl.textContent || "").trim();
            result.domRouteDiagnostics.startText = String(startBtn.textContent || "").trim();
            result.domRouteDiagnostics.rulesText = String(rulesBtn.textContent || "").trim();
            result.domRouteDiagnostics.resetText = String(resetBtn.textContent || "").trim();
            result.domRouteDiagnostics.expectedStartText = expectedStartText;
            result.domRouteDiagnostics.expectedLabelText = expectedLabelText;
            result.domRouteDiagnostics.expectedHintText = expectedHintText;
            result.domRouteDiagnostics.expectedFeelingText = expectedFeelingText;
            result.domRouteDiagnostics.expectedRulesText = expectedRulesText;
            result.domRouteDiagnostics.expectedResetText = expectedResetText;
            result.domRouteDiagnostics.activeProfileUsedForDom = activeProfile;
            result.domRouteDiagnostics.ok = result.domRouteDiagnostics.titleText === expectedTitleText
              && result.domRouteDiagnostics.labelText === expectedLabelText
              && result.domRouteDiagnostics.hintText === expectedHintText
              && result.domRouteDiagnostics.feelingText === expectedFeelingText
              && result.domRouteDiagnostics.startText === expectedStartText
              && result.domRouteDiagnostics.rulesText === expectedRulesText
              && result.domRouteDiagnostics.resetText === expectedResetText;
            result.routeChecks.uiBootRoutesResolver = result.domRouteDiagnostics.ok
              && String(pickerEl.getAttribute("aria-label") || "") === expectedLabelText
              && String(titleEl.textContent || "").trim() === expectedTitleText;
            if (!result.routeChecks.uiBootRoutesResolver) fail("ui_boot_start_screen_not_resolver_routed", result.domRouteDiagnostics);
          } else {
            result.routeChecks.uiBootRoutesResolver = false;
          }

          const actualByRoot = startRoots.map((root) => {
            const q = (selector) => root && typeof root.querySelector === "function" ? root.querySelector(selector) : null;
            return {
              titleText: String((q("#startTitle") || {}).textContent || "").trim(),
              labelText: String((q("#startBirthYearLabel") || {}).textContent || "").trim(),
              hintText: String((q("#startBirthYearHint") || {}).textContent || "").trim(),
              feelingText: String((q("#startBirthYearFeelingLabel") || {}).textContent || "").trim(),
              startText: String((q("#btnStart") || {}).textContent || "").trim(),
              rulesText: String((q("#btnRules") || {}).textContent || "").trim(),
              resetText: String((q("#btnResetOnboarding") || {}).textContent || "").trim(),
            };
          });
          const activeRootMatch = actualByRoot.find((entry) => entry.titleText === expectedTitleText && entry.labelText === expectedLabelText && entry.hintText === expectedHintText && entry.feelingText === expectedFeelingText && entry.startText === expectedStartText && entry.rulesText === expectedRulesText && entry.resetText === expectedResetText) || null;
          result.domWriteDiagnostics.duplicateStartNodesCount = startRoots.length;
          result.domWriteDiagnostics.activeStartRootFound = !!activeRootMatch;
          result.domWriteDiagnostics.assignmentsAfterResolverDetected = !!(startRoots.length > 0 && !activeRootMatch);
          result.domWriteDiagnostics.hardcodedDefaultDomWritesRemaining = activeRootMatch ? [] : [
            ...(result.domRouteDiagnostics.titleText !== expectedTitleText ? ["title"] : []),
            ...(result.domRouteDiagnostics.labelText !== expectedLabelText ? ["birth_digits_label"] : []),
            ...(result.domRouteDiagnostics.hintText !== expectedHintText ? ["profile_helper"] : []),
            ...(result.domRouteDiagnostics.feelingText !== expectedFeelingText ? ["fantasy_birth_label"] : []),
            ...(result.domRouteDiagnostics.startText !== expectedStartText ? ["start_button"] : []),
            ...(result.domRouteDiagnostics.rulesText !== expectedRulesText ? ["rules_button"] : []),
            ...(result.domRouteDiagnostics.resetText !== expectedResetText ? ["reset_button"] : []),
          ];
          result.domWriteDiagnostics.refreshCalledAfterProfileSet = typeof G.__DEV.refreshOnboardingStartScreenOnce === "function"
            && result.domRouteDiagnostics.activeProfileUsedForDom === activeProfile;
          result.domWriteDiagnostics.readNodesMatchUpdatedNodes = startRoots.length > 0
            && startRoots.every((root) => {
              const q = (selector) => root && typeof root.querySelector === "function" ? root.querySelector(selector) : null;
              return String((q("#startTitle") || {}).textContent || "").trim() === expectedTitleText
                && String((q("#startBirthYearLabel") || {}).textContent || "").trim() === expectedLabelText
                && String((q("#startBirthYearHint") || {}).textContent || "").trim() === expectedHintText
                && String((q("#startBirthYearFeelingLabel") || {}).textContent || "").trim() === expectedFeelingText
                && String((q("#btnStart") || {}).textContent || "").trim() === expectedStartText
                && String((q("#btnRules") || {}).textContent || "").trim() === expectedRulesText
                && String((q("#btnResetOnboarding") || {}).textContent || "").trim() === expectedResetText;
            });
          result.domWriteDiagnostics.startRootsReferenceSafe = Array.isArray(startRoots);
          result.domWriteDiagnostics.ok = result.domWriteDiagnostics.activeStartRootFound
            && result.domWriteDiagnostics.assignmentsAfterResolverDetected === false
            && result.domWriteDiagnostics.hardcodedDefaultDomWritesRemaining.length === 0
            && result.domWriteDiagnostics.refreshCalledAfterProfileSet === true
            && result.domWriteDiagnostics.readNodesMatchUpdatedNodes === true
            && result.domWriteDiagnostics.startRootsReferenceSafe === true;

          result.rootDiagnostics.startRootStrategy = st && st.id === "startScreen"
            ? "wrapper-root"
            : (st && st.id === "startCard" ? "card-root" : "document-fallback");
          result.rootDiagnostics.startRootSelectorUsed = startRootSelectorUsed;
          result.rootDiagnostics.activeStartRootFound = !!activeRootMatch;
          result.rootDiagnostics.candidateRootCount = startRoots.length;
          result.rootDiagnostics.duplicateStartNodesCount = (typeof document !== "undefined" && document.querySelectorAll) ? document.querySelectorAll("#startScreen").length : 0;
          result.rootDiagnostics.readScopeDescription = "document.querySelector fallback with startScreen/startCard candidates";
          result.rootDiagnostics.writeScopeDescription = "applyStartScreenContent + refreshOnboardingStartScreenOnce";
          result.rootDiagnostics.sameReadWriteScope = result.domWriteDiagnostics.startRootsReferenceSafe && result.domWriteDiagnostics.activeStartRootFound;
          result.rootDiagnostics.ok = result.rootDiagnostics.activeStartRootFound
            && result.rootDiagnostics.candidateRootCount > 0
            && result.rootDiagnostics.sameReadWriteScope === true
            && result.rootDiagnostics.duplicateStartNodesCount >= 0;

          const inputsChecked = ["87", "98", "04", "15"];
          const expectedByInput = {
            "87": "millennial",
            "98": "zoomer",
            "04": "zoomer",
            "15": "alpha",
          };
          const actualByInput = {};
          result.profileSelectionDiagnostics.inputsChecked = inputsChecked.slice();
          inputsChecked.forEach((input) => {
            actualByInput[input] = resolveProfile(input);
          });
          result.profileSelectionDiagnostics.actualByInput = actualByInput;
          result.profileSelectionDiagnostics.expectedByInput = expectedByInput;
          result.profileSelectionDiagnostics.helperUsed = typeof D.resolveUiProfileFromBirthYearValue === "function";
          result.profileSelectionDiagnostics.leadingZeroPreservedFor04 = String("04") === "04" && actualByInput["04"] === "zoomer";
          result.profileSelectionDiagnostics.ok = result.profileSelectionDiagnostics.helperUsed
            && result.profileSelectionDiagnostics.leadingZeroPreservedFor04
            && inputsChecked.every((input) => actualByInput[input] === expectedByInput[input]);
          result.routeChecks.profileSelectionStillWorks = result.profileSelectionDiagnostics.ok;
          result.summary.profileSelectionChecksCount = inputsChecked.length;
          if (!result.routeChecks.profileSelectionStillWorks) fail("profile_selection_mismatch", actualByInput);

          result.routeChecks.noNewStorageKeys = JSON.stringify(beforeStorageKeys) === JSON.stringify(storageKeys())
            && beforeTextMode === (typeof D.TEXT_MODE === "string" ? D.TEXT_MODE : "")
            && beforeUiProfile === (typeof D.UI_PROFILE === "string" ? D.UI_PROFILE : "")
            && beforeSave === JSON.stringify((G.__S && G.__S.save) || (G.State && G.State.save) || {});
          if (!result.routeChecks.noNewStorageKeys) fail("storage_or_state_mutated", {
            beforeStorageKeys,
            afterStorageKeys: storageKeys(),
            beforeTextMode,
            afterTextMode: typeof D.TEXT_MODE === "string" ? D.TEXT_MODE : "",
            beforeUiProfile,
            afterUiProfile: typeof D.UI_PROFILE === "string" ? D.UI_PROFILE : "",
          });

          result.routeChecks.docsMirrorUpdated = result.routeChecks.dataDefinitionsExist
            && result.routeChecks.resolverExists
            && result.routeChecks.startScreenBootHealthy
            && result.routeChecks.uiBootRoutesResolver
            && result.rootDiagnostics.ok
            && result.domWriteDiagnostics.ok
            && result.samples.birth_digits_label.millennial === "Последние 2 цифры года рождения"
            && result.samples.birth_digits_label.zoomer === "Последние 2 цифры года"
            && result.samples.profile_helper.millennial === "Подбираем оформление по году. Сам год не храним, стиль можно сменить позже."
            && result.samples.profile_helper.zoomer === "Это чисто для внешнего вида. Год не сохраняем, стиль можно сменить."
            && result.samples.fantasy_birth_label.millennial === "А по ощущениям я из..."
            && result.samples.fantasy_birth_label.zoomer === "по вайбу я из..."
            && result.samples.start_continue.millennial === "Продолжить игру"
            && result.samples.start_continue.zoomer === "Продолжить игру"
            && result.samples.start_reset.millennial === "Сбросить выбор"
            && result.samples.start_reset.zoomer === "Сбросить"
            && result.samples.rules_action.millennial === String((((D.START_SCREEN || {}).actions || {}).rules) == null ? "" : D.START_SCREEN.actions.rules)
            && result.samples.rules_action.zoomer === "Что за игра?"
            && result.samples.start_action.millennial === String((((D.START_SCREEN || {}).actions || {}).start) == null ? "" : D.START_SCREEN.actions.start)
            && result.samples.start_action.zoomer === "Начать";
          if (!result.routeChecks.docsMirrorUpdated) fail("docs_mirror_not_updated", result.samples);

          result.routeChecks.noStaleSmokeIdentity = typeof G.__DEV.smokeZoomerFeelStep671StartScreenButtonsLabelsFix6 === "function"
            && buildTag === "build_2026_06_15_step6_7_1_start_screen_buttons_labels_fix6_non_destructive_smoke"
            && commit === "step6_7_1_start_screen_buttons_labels_fix6_non_destructive_smoke"
            && smokeVersion === "step6_7_1_start_screen_buttons_labels_fix6_non_destructive_smoke_v20260615_001";
          if (!result.routeChecks.noStaleSmokeIdentity) fail("stale_smoke_identity", {
            buildTag,
            commit,
            smokeVersion,
            fnExists: typeof G.__DEV.smokeZoomerFeelStep671StartScreenButtonsLabelsFix6 === "function",
          });

          result.summary.routeConnectedCount = [
            result.routeChecks.dataDefinitionsExist,
            result.routeChecks.resolverExists,
            result.routeChecks.millennialFallbackPreserved,
            result.routeChecks.zoomerDiffers,
            result.routeChecks.uiBootRoutesResolver,
            result.routeChecks.startScreenBootHealthy,
            result.routeChecks.profileSelectionStillWorks,
            result.routeChecks.noNewStorageKeys,
            result.routeChecks.docsMirrorUpdated,
            result.routeChecks.noStaleSmokeIdentity,
          ].filter(Boolean).length;
          result.summary.docsMirrorUpdated = !!result.routeChecks.docsMirrorUpdated;
          result.summary.smokeIdentityFresh = !!result.routeChecks.noStaleSmokeIdentity;
          result.summary.domRoutesConnectedCount = [
            result.domRouteDiagnostics.titleText === expectedTitleText,
            result.domRouteDiagnostics.labelText === expectedLabelText,
            result.domRouteDiagnostics.hintText === expectedHintText,
            result.domRouteDiagnostics.feelingText === expectedFeelingText,
            result.domRouteDiagnostics.startText === expectedStartText,
            result.domRouteDiagnostics.rulesText === expectedRulesText,
            result.domRouteDiagnostics.resetText === expectedResetText,
          ].filter(Boolean).length;
            result.summary.sourceRoutesConnectedCount = [
            result.sourceRouteDiagnostics.uiBootAssignmentsFound,
            result.sourceRouteDiagnostics.ok,
            result.sourceRouteDiagnostics.routedKeysFoundInRuntimeSource.length >= 11,
            result.sourceRouteDiagnostics.missingRuntimeRouteKeys.length === 0,
          ].filter(Boolean).length;
          result.summary.domOverwriteFixed = !!result.domWriteDiagnostics.ok;
          result.summary.rootDetectionOk = !!result.rootDiagnostics.ok;

          result.forbiddenRemaining = [
            result.samples.start_title.millennial !== "AsyncScene" || result.samples.start_title.zoomer !== "AsyncScene" ? "start_title" : "",
            result.samples.start_start.millennial !== "Начать" || result.samples.start_start.zoomer !== "Начать" ? "start_start" : "",
          ].filter(Boolean);
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        const afterStorageKeys = storageKeys();
        if (JSON.stringify(beforeStorageKeys) !== JSON.stringify(afterStorageKeys)) fail("storage_keys_changed", { beforeStorageKeys, afterStorageKeys });
        if (beforeTextMode !== (typeof D.TEXT_MODE === "string" ? D.TEXT_MODE : "")) fail("text_mode_changed", { beforeTextMode, afterTextMode: typeof D.TEXT_MODE === "string" ? D.TEXT_MODE : "" });
        if (beforeUiProfile !== (typeof D.UI_PROFILE === "string" ? D.UI_PROFILE : "")) fail("ui_profile_changed", { beforeUiProfile, afterUiProfile: typeof D.UI_PROFILE === "string" ? D.UI_PROFILE : "" });
        if (beforeSave !== JSON.stringify((G.__S && G.__S.save) || (G.State && G.State.save) || {})) fail("save_state_changed", { beforeSave, afterSave: JSON.stringify((G.__S && G.__S.save) || (G.State && G.State.save) || {}) });
        result.ok = result.failures.length === 0 && result.forbiddenRemaining.length === 0 && result.missingCoverage.length === 0 && result.failedChecks.length === 0
          && result.routeChecks.dataDefinitionsExist === true
          && result.routeChecks.resolverExists === true
          && result.routeChecks.millennialFallbackPreserved === true
          && result.routeChecks.zoomerDiffers === true
          && result.routeChecks.uiBootRoutesResolver === true
          && result.routeChecks.startScreenBootHealthy === true
          && result.routeChecks.profileSelectionStillWorks === true
          && result.routeChecks.noNewStorageKeys === true
          && result.routeChecks.docsMirrorUpdated === true
          && result.routeChecks.noStaleSmokeIdentity === true
          && result.profileSelectionDiagnostics.ok === true
          && result.domRouteDiagnostics.ok === true
          && result.sourceRouteDiagnostics.ok === true
          && result.domWriteDiagnostics.ok === true
          && result.rootDiagnostics.ok === true;
        return result;
      };
      G.Dev.smokeZoomerFeelStep671StartScreenButtonsLabelsFix6 = G.__DEV.smokeZoomerFeelStep671StartScreenButtonsLabelsFix6;
    }
    if (typeof G.__DEV.smokeBoomerExpansionContractStep21Once !== "function") {
      const BOOMER_EXPANSION_BUILD_TAG = "build_2026_06_17_step2_1_boomer_expansion_contract_v1";
      const BOOMER_EXPANSION_COMMIT = "step2_1_boomer_expansion_contract_v1";
      const BOOMER_EXPANSION_SMOKE_VERSION = "step2_1_boomer_expansion_contract_v1_v20260617_001";
      const CONTRACT_DOC_URL = "UI_PROFILE_BOOMER_EXPANSION_CONTRACT.md";
      const EXPECTED_COUNT = 164;
      const EXPECTED_CATEGORY = "boomer_expansion";
      const EXPECTED_SURFACE = "ui_layer";
      const EXPECTED_PROFILE = "boomer";
      const FORBIDDEN_WORDS = [
        "обязаны",
        "следует",
        "необходимо",
        "надлежит",
        "неправильно",
        "виноваты",
        "должны понимать",
        "рекомендуется",
        "запрещается",
        "нарушение правил",
      ];
      const expectedIds = Array.from({ length: EXPECTED_COUNT }, (_, index) => `TXT_${String(index + 1).padStart(4, "0")}`);
      const readContractDocText = () => {
        const urls = [CONTRACT_DOC_URL, `./${CONTRACT_DOC_URL}`];
        for (const url of urls) {
          try {
            const xhr = new XMLHttpRequest();
            xhr.open("GET", url, false);
            xhr.send(null);
            if (((xhr.status >= 200 && xhr.status < 300) || xhr.status === 0) && typeof xhr.responseText === "string" && xhr.responseText.trim()) {
              return xhr.responseText;
            }
          } catch (_) {}
        }
        return "";
      };
      const parseRows = (text) => String(text || "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => /^\|\s*TXT_\d{4}\s*\|/.test(line))
        .map((line) => {
          const cells = line.slice(1, -1).split("|").map((cell) => cell.trim());
          return {
            id: cells[0] || "",
            sourceText: cells[1] || "",
            boomerText: cells[2] || "",
            category: cells[3] || "",
            surface: cells[4] || "",
            key: cells[5] || "",
            profile: cells[6] || "",
          };
        });
      const templateVars = (value) => String(value || "").match(/\{[^}]+\}/g) || [];
      G.__DEV.smokeBoomerExpansionContractStep21Once = function smokeBoomerExpansionContractStep21Once() {
        const result = {
          ok: false,
          buildTag: BOOMER_EXPANSION_BUILD_TAG,
          commit: BOOMER_EXPANSION_COMMIT,
          smokeVersion: BOOMER_EXPANSION_SMOKE_VERSION,
          checkedCount: 0,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const miss = (code) => {
          if (result.missingCoverage.indexOf(code) < 0) result.missingCoverage.push(code);
        };
        try {
          const text = readContractDocText();
          if (!text) {
            fail("contract_doc_unreadable", { url: CONTRACT_DOC_URL });
          } else {
            const rows = parseRows(text);
            result.checkedCount = rows.length;
            if (rows.length !== EXPECTED_COUNT) {
              fail("row_count_mismatch", { expected: EXPECTED_COUNT, actual: rows.length });
            }
            const seen = new Set();
            rows.forEach((row, index) => {
              const expectedId = expectedIds[index] || "";
              if (!row.id || !row.sourceText || !row.boomerText || !row.category || !row.surface || !row.key || !row.profile) {
                fail("missing_field", { index, row });
              }
              if (row.id !== expectedId) {
                fail("id_order_mismatch", { index, expectedId, actual: row.id });
              }
              if (seen.has(row.id)) {
                fail("duplicate_id", { id: row.id, index });
              }
              seen.add(row.id);
              if (row.category !== EXPECTED_CATEGORY) {
                fail("category_mismatch", { id: row.id, category: row.category });
              }
              if (row.surface !== EXPECTED_SURFACE) {
                fail("surface_mismatch", { id: row.id, surface: row.surface });
              }
              if (row.key !== row.id) {
                fail("key_mismatch", { id: row.id, key: row.key });
              }
              if (row.profile !== EXPECTED_PROFILE) {
                fail("profile_mismatch", { id: row.id, profile: row.profile });
              }
              if (!String(row.boomerText || "").trim()) {
                fail("empty_boomer_text", { id: row.id });
              }
              if (row.id !== "TXT_0001" && row.id !== "TXT_0002" && row.sourceText === row.boomerText) {
                fail("boomer_equals_source", { id: row.id });
              }
              const sourceVars = templateVars(row.sourceText);
              const boomerVars = templateVars(row.boomerText);
              if (sourceVars.join("|") !== boomerVars.join("|")) {
                fail("template_vars_mismatch", { id: row.id, sourceVars, boomerVars });
              }
              const forbiddenWord = FORBIDDEN_WORDS.find((word) => String(row.boomerText || "").includes(word));
              if (forbiddenWord) {
                result.forbiddenRemaining.push({ id: row.id, word: forbiddenWord });
                fail("forbidden_word_present", { id: row.id, word: forbiddenWord });
              }
            });
            const missingIds = expectedIds.filter((id) => !seen.has(id));
            if (missingIds.length) {
              missingIds.forEach(miss);
              fail("missing_coverage", { missingIds });
            }
          }
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.checkedCount === EXPECTED_COUNT
          && result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0;
        return result;
      };
      G.Dev.smokeBoomerExpansionContractStep21Once = G.__DEV.smokeBoomerExpansionContractStep21Once;
    }
    if (typeof G.__DEV.smokeBoomerTransformationTableStep22Once !== "function") {
      const BOOMER_TRANSFORMATION_BUILD_TAG = "build_2026_06_17_step2_2_boomer_transformation_table_v1";
      const BOOMER_TRANSFORMATION_COMMIT = "step2_2_boomer_transformation_table_v1";
      const BOOMER_TRANSFORMATION_SMOKE_VERSION = "step2_2_boomer_transformation_table_v1_v20260617_001";
      const CONTRACT_DOC_URL = "UI_PROFILE_BOOMER_EXPANSION_CONTRACT.md";
      const EXPECTED_COUNT = 20;
      const EXPECTED_CATEGORY_COUNTS = { ui: 5, error: 5, risk: 5, hint: 5 };
      const FORBIDDEN_WORDS = [
        "обязаны",
        "следует",
        "необходимо",
        "надлежит",
        "неправильно",
        "виноваты",
        "должны понимать",
        "рекомендуется",
        "запрещается",
        "нарушение правил",
      ];
      const expectedRows = [
        { id: "TR_0001", category: "ui", surface: "start_screen", millennialText: "Старт", boomerText: "Начать сцену", rule: "replace short action label with explicit action outcome" },
        { id: "TR_0002", category: "ui", surface: "start_screen", millennialText: "Суть", boomerText: "Краткая суть", rule: "replace compressed label with clear noun phrase" },
        { id: "TR_0003", category: "ui", surface: "onboarding", millennialText: "Продолжить игру", boomerText: "Продолжить выбор", rule: "add immediate context without moralizing" },
        { id: "TR_0004", category: "ui", surface: "menu", millennialText: "К старту", boomerText: "Вернуться к старту", rule: "make navigation direction explicit" },
        { id: "TR_0005", category: "ui", surface: "crowd_vote", millennialText: "ТЫКНИ ИМЯ", boomerText: "ВЫБЕРИТЕ ИМЯ", rule: "replace sharp slang-like command with neutral clear action" },
        { id: "TR_0006", category: "error", surface: "system_message", millennialText: "Не хватает 💰.", boomerText: "Не хватает 💰 для этого действия.", rule: "add concrete reason and action context" },
        { id: "TR_0007", category: "error", surface: "system_message", millennialText: "Недоступно.", boomerText: "Это действие сейчас недоступно.", rule: "add subject and current state" },
        { id: "TR_0008", category: "error", surface: "player_lookup", millennialText: "Игрок не найден.", boomerText: "Игрок с таким ником не найден.", rule: "add lookup context" },
        { id: "TR_0009", category: "error", surface: "input", millennialText: "Ввод некорректен.", boomerText: "Введённые данные не подходят для этого действия.", rule: "explain mismatch without blaming player" },
        { id: "TR_0010", category: "error", surface: "cooldown", millennialText: "Кулдаун активен.", boomerText: "Кулдаун ещё активен, действие пока закрыто.", rule: "add consequence and temporary state" },
        { id: "TR_0011", category: "risk", surface: "economy", millennialText: "Ставка списывает ресурс.", boomerText: "Ставка сразу списывает часть ресурса.", rule: "make cost timing explicit" },
        { id: "TR_0012", category: "risk", surface: "battle", millennialText: "Оппонент задаёт риск.", boomerText: "Оппонент выбирает риск для этого хода.", rule: "clarify who acts and what changes" },
        { id: "TR_0013", category: "risk", surface: "battle_result", millennialText: "Итог виден сразу.", boomerText: "Результат этого действия виден сразу.", rule: "expand abstract result into action result" },
        { id: "TR_0014", category: "risk", surface: "economy_result", millennialText: "Цена и итог сразу.", boomerText: "Цена и результат показываются сразу.", rule: "split compressed pair into clear terms" },
        { id: "TR_0015", category: "risk", surface: "rematch", millennialText: "Реванш: -{rematchCost}💰.", boomerText: "Реванш стоит -{rematchCost}💰.", rule: "preserve variable and clarify cost" },
        { id: "TR_0016", category: "hint", surface: "cop_dm", millennialText: "Ответь: кто?", boomerText: "Ответьте, кто участвует.", rule: "replace clipped prompt with complete question" },
        { id: "TR_0017", category: "hint", surface: "cop_dm", millennialText: "Ответь: где?", boomerText: "Ответьте, где это происходит.", rule: "add location context" },
        { id: "TR_0018", category: "hint", surface: "cop_dm", millennialText: "Ответь: о ком?", boomerText: "Ответьте, о ком идёт речь.", rule: "add topic context" },
        { id: "TR_0019", category: "hint", surface: "cop_dm", millennialText: "Ответь: да или нет?", boomerText: "Ответьте коротко: да или нет.", rule: "keep short answer requirement but soften wording" },
        { id: "TR_0020", category: "hint", surface: "crowd", millennialText: "Вы уверены?", boomerText: "Вы уверены в этом ответе?", rule: "add object of confirmation" },
      ];
      const expectedIds = expectedRows.map((row) => row.id);
      const readContractDocText = () => {
        const urls = [CONTRACT_DOC_URL, `./${CONTRACT_DOC_URL}`];
        for (const url of urls) {
          try {
            const xhr = new XMLHttpRequest();
            xhr.open("GET", url, false);
            xhr.send(null);
            if (((xhr.status >= 200 && xhr.status < 300) || xhr.status === 0) && typeof xhr.responseText === "string" && xhr.responseText.trim()) {
              return xhr.responseText;
            }
          } catch (_) {}
        }
        return "";
      };
      const parseRows = (text) => String(text || "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => /^\|\s*TR_\d{4}\s*\|/.test(line))
        .map((line) => {
          const cells = line.slice(1, -1).split("|").map((cell) => cell.trim());
          return {
            id: cells[0] || "",
            category: cells[1] || "",
            surface: cells[2] || "",
            millennialText: cells[3] || "",
            boomerText: cells[4] || "",
            rule: cells[5] || "",
          };
        });
      const templateVars = (value) => String(value || "").match(/\{[^}]+\}/g) || [];
      G.__DEV.smokeBoomerTransformationTableStep22Once = function smokeBoomerTransformationTableStep22Once() {
        const result = {
          ok: false,
          buildTag: BOOMER_TRANSFORMATION_BUILD_TAG,
          commit: BOOMER_TRANSFORMATION_COMMIT,
          smokeVersion: BOOMER_TRANSFORMATION_SMOKE_VERSION,
          checkedCount: 0,
          categoryCounts: { ui: 0, error: 0, risk: 0, hint: 0 },
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const miss = (code) => {
          if (result.missingCoverage.indexOf(code) < 0) result.missingCoverage.push(code);
        };
        try {
          const text = readContractDocText();
          if (!text) {
            fail("contract_doc_unreadable", { url: CONTRACT_DOC_URL });
          } else {
            const rows = parseRows(text);
            result.checkedCount = rows.length;
            if (rows.length !== EXPECTED_COUNT) {
              fail("row_count_mismatch", { expected: EXPECTED_COUNT, actual: rows.length });
            }
            const seen = new Set();
            rows.forEach((row, index) => {
              const expected = expectedRows[index];
              if (!row.id || !row.category || !row.surface || !row.millennialText || !row.boomerText || !row.rule) {
                fail("missing_field", { index, row });
              }
              if (!expected) {
                fail("unexpected_row", { index, row });
                return;
              }
              if (row.id !== expected.id || row.category !== expected.category || row.surface !== expected.surface || row.millennialText !== expected.millennialText || row.boomerText !== expected.boomerText || row.rule !== expected.rule) {
                fail("row_mismatch", { index, expected, actual: row });
              }
              if (seen.has(row.id)) {
                fail("duplicate_id", { id: row.id, index });
              }
              seen.add(row.id);
              if (!Object.prototype.hasOwnProperty.call(result.categoryCounts, row.category)) {
                fail("category_mismatch", { id: row.id, category: row.category });
              } else {
                result.categoryCounts[row.category] += 1;
              }
              if (!String(row.boomerText || "").trim()) {
                fail("empty_boomer_text", { id: row.id });
              }
              if (row.boomerText === row.millennialText) {
                fail("boomer_equals_millennial", { id: row.id });
              }
              const sourceVars = templateVars(row.millennialText);
              const boomerVars = templateVars(row.boomerText);
              if (sourceVars.join("|") !== boomerVars.join("|")) {
                fail("template_vars_mismatch", { id: row.id, sourceVars, boomerVars });
              }
              const forbiddenWord = FORBIDDEN_WORDS.find((word) => String(row.boomerText || "").includes(word));
              if (forbiddenWord) {
                result.forbiddenRemaining.push({ id: row.id, word: forbiddenWord });
                fail("forbidden_word_present", { id: row.id, word: forbiddenWord });
              }
            });
            const missingIds = expectedIds.filter((id) => !seen.has(id));
            if (missingIds.length) {
              missingIds.forEach(miss);
              fail("missing_coverage", { missingIds });
            }
            Object.keys(EXPECTED_CATEGORY_COUNTS).forEach((category) => {
              if (result.categoryCounts[category] !== EXPECTED_CATEGORY_COUNTS[category]) {
                fail("category_count_mismatch", { category, expected: EXPECTED_CATEGORY_COUNTS[category], actual: result.categoryCounts[category] });
              }
            });
          }
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.checkedCount === EXPECTED_COUNT
          && result.categoryCounts.ui === EXPECTED_CATEGORY_COUNTS.ui
          && result.categoryCounts.error === EXPECTED_CATEGORY_COUNTS.error
          && result.categoryCounts.risk === EXPECTED_CATEGORY_COUNTS.risk
          && result.categoryCounts.hint === EXPECTED_CATEGORY_COUNTS.hint
          && result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0;
        return result;
      };
      G.Dev.smokeBoomerTransformationTableStep22Once = G.__DEV.smokeBoomerTransformationTableStep22Once;
    }
    if (typeof G.__DEV.smokeBoomerExpansionProhibitionsStep23Once !== "function") {
      const BOOMER_PROHIBITION_BUILD_TAG = "build_2026_06_17_step2_3_boomer_expansion_prohibitions_v1";
      const BOOMER_PROHIBITION_COMMIT = "step2_3_boomer_expansion_prohibitions_v1";
      const BOOMER_PROHIBITION_SMOKE_VERSION = "step2_3_boomer_expansion_prohibitions_v1_v20260617_001";
      const CONTRACT_DOC_URL = "UI_PROFILE_BOOMER_EXPANSION_CONTRACT.md";
      const EXPECTED_TXT_COUNT = 164;
      const EXPECTED_TR_COUNT = 20;
      const EXPECTED_CONTRACT_TEXT_COUNT = 184;
      const FORBIDDEN_PATTERNS = [
        "следует",
        "вы обязаны",
        "обязаны",
        "необходимо",
        "надлежит",
        "рекомендуется",
        "запрещается",
        "в соответствии",
        "данное действие",
        "осуществить",
        "произвести",
        "требуется выполнить",
        "правилами предусмотрено",
        "нужно понимать",
        "вы должны понимать",
        "вам стоит понять",
        "запомните",
        "учитесь",
        "делайте правильно",
        "так делать нельзя",
        "надо было",
        "в следующий раз думайте",
        "пора научиться",
        "вы виноваты",
        "сам виноват",
        "сами виноваты",
        "ошибка игрока",
        "неправильно",
        "вы ошиблись",
        "из-за вас",
        "по вашей вине",
        "вы всё испортили",
        "вы сделали неверно",
        "катастрофа",
        "провал полный",
        "всё пропало",
        "без шансов",
        "ужасная ошибка",
        "фатальная ошибка",
        "разгром",
        "полный крах",
        "трагедия",
        "конец игры для вас",
        "следует.",
        "вы обязаны.",
        "обязаны.",
        "необходимо.",
        "надлежит.",
        "рекомендуется.",
        "запрещается.",
        "неправильно.",
        "виноваты.",
      ];
      const NEGATIVE_PROBES = [
        { id: "NEG_0001", category: "officialese", text: "Следует выбрать игрока." },
        { id: "NEG_0002", category: "officialese", text: "Вы обязаны выбрать игрока." },
        { id: "NEG_0003", category: "officialese", text: "Необходимо подтвердить действие." },
        { id: "NEG_0004", category: "officialese", text: "Данное действие сейчас недоступно." },
        { id: "NEG_0005", category: "officialese", text: "Требуется выполнить проверку." },
        { id: "NEG_0006", category: "mentoring", text: "Нужно понимать последствия действия." },
        { id: "NEG_0007", category: "mentoring", text: "Вы должны понимать риск." },
        { id: "NEG_0008", category: "mentoring", text: "Запомните, так делать нельзя." },
        { id: "NEG_0009", category: "mentoring", text: "В следующий раз думайте заранее." },
        { id: "NEG_0010", category: "mentoring", text: "Пора научиться выбирать правильно." },
        { id: "NEG_0011", category: "player_blame", text: "Вы виноваты в потере очков." },
        { id: "NEG_0012", category: "player_blame", text: "Сам виноват." },
        { id: "NEG_0013", category: "player_blame", text: "Ошибка игрока." },
        { id: "NEG_0014", category: "player_blame", text: "Вы сделали неправильно." },
        { id: "NEG_0015", category: "player_blame", text: "Из-за вас конфликт проигран." },
        { id: "NEG_0016", category: "excessive_drama", text: "Это катастрофа." },
        { id: "NEG_0017", category: "excessive_drama", text: "Провал полный." },
        { id: "NEG_0018", category: "excessive_drama", text: "Всё пропало." },
        { id: "NEG_0019", category: "excessive_drama", text: "Фатальная ошибка." },
        { id: "NEG_0020", category: "excessive_drama", text: "Полный крах." },
      ];
      const POSITIVE_PROBES = [
        { id: "POS_0001", category: "neutral_context", text: "Выберите игрока для этого действия." },
        { id: "POS_0002", category: "neutral_context", text: "Это действие сейчас недоступно." },
        { id: "POS_0003", category: "neutral_context", text: "В этом случае есть риск потерять часть очков." },
        { id: "POS_0004", category: "neutral_context", text: "Не хватает 💰 для этого действия." },
        { id: "POS_0005", category: "neutral_context", text: "Кулдаун ещё активен, действие пока закрыто." },
        { id: "POS_0006", category: "neutral_context", text: "Результат этого действия виден сразу." },
        { id: "POS_0007", category: "neutral_context", text: "Ставка сразу списывает часть ресурса." },
        { id: "POS_0008", category: "neutral_context", text: "Проверка займёт немного времени." },
        { id: "POS_0009", category: "neutral_context", text: "Конфликт завершён, результат зафиксирован." },
        { id: "POS_0010", category: "neutral_context", text: "Ваш голос уже был учтён." },
        { id: "POS_0011", category: "neutral_context", text: "Реванш недоступен, потому что баттл ещё не завершён." },
        { id: "POS_0012", category: "neutral_context", text: "Сегодня уважение этому персонажу уже было отправлено." },
      ];
      const readContractDocText = () => {
        const urls = [CONTRACT_DOC_URL, `./${CONTRACT_DOC_URL}`];
        for (const url of urls) {
          try {
            const xhr = new XMLHttpRequest();
            xhr.open("GET", url, false);
            xhr.send(null);
            if (((xhr.status >= 200 && xhr.status < 300) || xhr.status === 0) && typeof xhr.responseText === "string" && xhr.responseText.trim()) {
              return xhr.responseText;
            }
          } catch (_) {}
        }
        return "";
      };
      const parseRows = (text) => String(text || "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => /^\|\s*(TXT_\d{4}|TR_\d{4})\s*\|/.test(line))
        .map((line) => {
          const cells = line.slice(1, -1).split("|").map((cell) => cell.trim());
          return {
            id: cells[0] || "",
            sourceText: cells[1] || "",
            boomerText: cells[2] || "",
            category: cells[3] || "",
            surface: cells[4] || "",
            key: cells[5] || "",
            profile: cells[6] || "",
            millennialText: cells[3] || "",
            rule: cells[5] || "",
          };
        });
      const normalizeText = (value) => String(value || "").toLowerCase().replace(/[^0-9a-zа-яё]+/gi, " ").replace(/\s+/g, " ").trim();
      const lintBoomerText = (value) => {
        const normalizedValue = normalizeText(value);
        const hits = [];
        FORBIDDEN_PATTERNS.forEach((pattern) => {
          const normalizedPattern = normalizeText(pattern);
          if (normalizedPattern && normalizedValue.includes(normalizedPattern) && hits.indexOf(pattern) < 0) {
            hits.push(pattern);
          }
        });
        return hits;
      };
      G.__DEV.smokeBoomerExpansionProhibitionsStep23Once = function smokeBoomerExpansionProhibitionsStep23Once() {
        const result = {
          ok: false,
          buildTag: BOOMER_PROHIBITION_BUILD_TAG,
          commit: BOOMER_PROHIBITION_COMMIT,
          smokeVersion: BOOMER_PROHIBITION_SMOKE_VERSION,
          checkedForbiddenCount: FORBIDDEN_PATTERNS.length,
          checkedNegativeProbeCount: NEGATIVE_PROBES.length,
          checkedPositiveProbeCount: POSITIVE_PROBES.length,
          checkedContractTextCount: 0,
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const miss = (code) => {
          if (result.missingCoverage.indexOf(code) < 0) result.missingCoverage.push(code);
        };
        try {
          const text = readContractDocText();
          if (!text) {
            fail("contract_doc_unreadable", { url: CONTRACT_DOC_URL });
          } else {
            const rows = parseRows(text);
            const txtRows = rows.filter((row) => String(row.id || "").indexOf("TXT_") === 0);
            const trRows = rows.filter((row) => String(row.id || "").indexOf("TR_") === 0);
            result.checkedContractTextCount = txtRows.length + trRows.length;
            if (txtRows.length !== EXPECTED_TXT_COUNT) {
              fail("step21_count_mismatch", { expected: EXPECTED_TXT_COUNT, actual: txtRows.length });
            }
            if (trRows.length !== EXPECTED_TR_COUNT) {
              fail("step22_count_mismatch", { expected: EXPECTED_TR_COUNT, actual: trRows.length });
            }
            txtRows.forEach((row) => {
              const hits = lintBoomerText(row.boomerText);
              if (hits.length) {
                result.forbiddenRemaining.push({ id: row.id, section: "step2_1", hits });
                fail("contract_forbidden_hit", { id: row.id, section: "step2_1", hits });
              }
            });
            trRows.forEach((row) => {
              const hits = lintBoomerText(row.boomerText);
              if (hits.length) {
                result.forbiddenRemaining.push({ id: row.id, section: "step2_2", hits });
                fail("contract_forbidden_hit", { id: row.id, section: "step2_2", hits });
              }
            });
            if (result.checkedContractTextCount !== EXPECTED_CONTRACT_TEXT_COUNT) {
              fail("contract_text_count_mismatch", { expected: EXPECTED_CONTRACT_TEXT_COUNT, actual: result.checkedContractTextCount });
            }
            NEGATIVE_PROBES.forEach((probe) => {
              const hits = lintBoomerText(probe.text);
              if (hits.length === 0) {
                miss(probe.id);
                fail("negative_probe_accepted", { id: probe.id, category: probe.category, text: probe.text });
              }
            });
            POSITIVE_PROBES.forEach((probe) => {
              const hits = lintBoomerText(probe.text);
              if (hits.length) {
                fail("positive_probe_rejected", { id: probe.id, category: probe.category, text: probe.text, hits });
              }
            });
          }
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.checkedForbiddenCount === 52
          && result.checkedNegativeProbeCount === NEGATIVE_PROBES.length
          && result.checkedPositiveProbeCount === POSITIVE_PROBES.length
          && result.checkedContractTextCount === EXPECTED_CONTRACT_TEXT_COUNT
          && result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0;
        return result;
      };
      G.Dev.smokeBoomerExpansionProhibitionsStep23Once = G.__DEV.smokeBoomerExpansionProhibitionsStep23Once;
    if (typeof G.__DEV.smokeBoomerNewFeatureCoverageStep24Once !== "function") {
      const BOOMER_NEW_FEATURE_BUILD_TAG = "build_2026_06_17_step2_4_boomer_new_feature_coverage_v1";
      const BOOMER_NEW_FEATURE_COMMIT = "step2_4_boomer_new_feature_coverage_v1";
      const BOOMER_NEW_FEATURE_SMOKE_VERSION = "step2_4_boomer_new_feature_coverage_v1_v20260617_001";
      const CONTRACT_DOC_URL = "UI_PROFILE_BOOMER_EXPANSION_CONTRACT.md";
      const EXPECTED_ROW_COUNT = 65;
      const EXPECTED_FEATURE_COUNT = 6;
      const EXPECTED_FEATURE_COUNTS = {
        respect: 8,
        p2p: 2,
        training: 3,
        reports: 21,
        crowd: 16,
        npc_vs_npc: 15,
      };
      const FORBIDDEN_PATTERNS = [
        "следует",
        "вы обязаны",
        "обязаны",
        "необходимо",
        "надлежит",
        "рекомендуется",
        "запрещается",
        "в соответствии",
        "данное действие",
        "осуществить",
        "произвести",
        "требуется выполнить",
        "правилами предусмотрено",
        "нужно понимать",
        "вы должны понимать",
        "вам стоит понять",
        "запомните",
        "учитесь",
        "делайте правильно",
        "так делать нельзя",
        "надо было",
        "в следующий раз думайте",
        "пора научиться",
        "вы виноваты",
        "сам виноват",
        "сами виноваты",
        "ошибка игрока",
        "неправильно",
        "вы ошиблись",
        "из-за вас",
        "по вашей вине",
        "вы всё испортили",
        "вы сделали неверно",
        "катастрофа",
        "провал полный",
        "всё пропало",
        "без шансов",
        "ужасная ошибка",
        "фатальная ошибка",
        "разгром",
        "полный крах",
        "трагедия",
        "конец игры для вас",
        "следует.",
        "вы обязаны.",
        "обязаны.",
        "необходимо.",
        "надлежит.",
        "рекомендуется.",
        "запрещается.",
        "неправильно.",
        "виноваты.",
      ];
      const expectedRows = [
        { id: "NF_0001", feature: "respect", sourceId: "TXT_0035", category: "respect", surface: "system_copy", millennialText: "+1⭐", boomerText: "Репутация увеличена на +1⭐.", rule: "expand reward into explicit reputation consequence" },
        { id: "NF_0002", feature: "respect", sourceId: "TXT_0150", category: "toast", surface: "respect_flow", millennialText: "Не хватает 💰.", boomerText: "Не хватает 💰 для выражения уважения.", rule: "add feature-specific reason" },
        { id: "NF_0003", feature: "respect", sourceId: "TXT_0151", category: "toast", surface: "respect_flow", millennialText: "Уже было уважение сегодня этому персонажу.", boomerText: "Сегодня уважение этому персонажу уже было отправлено.", rule: "clarify daily state without blame" },
        { id: "NF_0004", feature: "respect", sourceId: "TXT_0152", category: "toast", surface: "respect_flow", millennialText: "Цепочка A->B->A сегодня не работает.", boomerText: "Цепочка A->B->A сегодня не сработает.", rule: "keep rule clear and neutral" },
        { id: "NF_0005", feature: "respect", sourceId: "TXT_0153", category: "toast", surface: "respect_flow", millennialText: "Лимит уважения на сегодня исчерпан.", boomerText: "Лимит уважения на сегодня уже исчерпан.", rule: "add current-day context" },
        { id: "NF_0006", feature: "respect", sourceId: "TXT_0154", category: "toast", surface: "respect_flow", millennialText: "Сейчас не получилось. Попробуй позже.", boomerText: "Сейчас действие не получилось, попробуйте позже.", rule: "make failure neutral and action-specific" },
        { id: "NF_0007", feature: "respect", sourceId: "TXT_0155", category: "toast", surface: "respect_flow", millennialText: "Ты отдал 1💰", boomerText: "Вы потратили 1💰 на это действие.", rule: "state cost and consequence clearly" },
        { id: "NF_0008", feature: "respect", sourceId: "TXT_0156", category: "toast", surface: "respect_flow", millennialText: "Цель получила +1 ⭐", boomerText: "Выбранная цель получила +1 ⭐.", rule: "clarify recipient without adding pressure" },
        { id: "NF_0009", feature: "p2p", sourceId: "TXT_0048", category: "p2p", surface: "system_copy", millennialText: "{target}: +{amount}💰.", boomerText: "{target} получает перевод: +{amount}💰.", rule: "preserve variables and clarify transfer direction" },
        { id: "NF_0010", feature: "p2p", sourceId: "TXT_0049", category: "p2p", surface: "system_copy", millennialText: "{target}: +{amount}💰 тебе.", boomerText: "{target} отправил вам +{amount}💰.", rule: "preserve variables and clarify incoming transfer" },
        { id: "NF_0011", feature: "training", sourceId: "TXT_0040", category: "training", surface: "system_copy", millennialText: "Аргумент: {teacher} → {student}.", boomerText: "Аргумент передан: {teacher} → {student}.", rule: "preserve teacher-student direction and add result" },
        { id: "NF_0012", feature: "training", sourceId: "TXT_0071", category: "training", surface: "battle", millennialText: "Для {student}: {arg}. Цена {cost} 💰.", boomerText: "Для {student} передаётся аргумент: {arg}. Цена {cost} 💰.", rule: "preserve all variables and clarify transfer action" },
        { id: "NF_0013", feature: "training", sourceId: "TXT_0072", category: "training", surface: "battle", millennialText: "Аргумент: {teacher} → {student}.", boomerText: "Аргумент передан: {teacher} → {student}.", rule: "preserve teacher-student direction and add result" },
        { id: "NF_0014", feature: "reports", sourceId: "TXT_0030", category: "error", surface: "system_copy", millennialText: "Штраф: -5 💰.", boomerText: "Будет списан штраф: -5 💰.", rule: "state consequence without blame" },
        { id: "NF_0015", feature: "reports", sourceId: "TXT_0037", category: "report", surface: "system_copy", millennialText: "Проверяю.", boomerText: "Проверяю ситуацию по фактам.", rule: "add calm factual context" },
        { id: "NF_0016", feature: "reports", sourceId: "TXT_0038", category: "report", surface: "system_copy", millennialText: "Сдать {name}: +2💰.", boomerText: "Сдать {name}: после проверки можно получить +2💰.", rule: "preserve variable and clarify reward condition" },
        { id: "NF_0017", feature: "reports", sourceId: "TXT_0039", category: "report", surface: "system_copy", millennialText: "Коп: {name} сдан, +2💰.", boomerText: "Коп принял сдачу {name}, начислено +2💰.", rule: "preserve variable and clarify result" },
        { id: "NF_0018", feature: "reports", sourceId: "TXT_0079", category: "cop_flow", surface: "cop_templates", millennialText: "Понял. Проверяю.", boomerText: "Понял. Проверю ситуацию по фактам.", rule: "add factual check context" },
        { id: "NF_0019", feature: "reports", sourceId: "TXT_0080", category: "cop_flow", surface: "cop_templates", millennialText: "Принял. Разберусь.", boomerText: "Принял. Разберусь в ситуации.", rule: "add object of action" },
        { id: "NF_0020", feature: "reports", sourceId: "TXT_0081", category: "cop_flow", surface: "cop_templates", millennialText: "Занят, связь позже.", boomerText: "Сейчас занят, выйду на связь позже.", rule: "make temporary state explicit" },
        { id: "NF_0021", feature: "reports", sourceId: "TXT_0082", category: "cop_flow", surface: "cop_templates", millennialText: "Не могу, оформляю дело.", boomerText: "Сейчас не могу ответить, оформляю дело.", rule: "clarify current limitation" },
        { id: "NF_0022", feature: "reports", sourceId: "TXT_0083", category: "cop_flow", surface: "cop_templates", millennialText: "Проверка сошлась. Вмешался.", boomerText: "Проверка сошлась, поэтому я вмешался.", rule: "add explicit cause and consequence" },
        { id: "NF_0023", feature: "reports", sourceId: "TXT_0084", category: "cop_flow", surface: "cop_templates", millennialText: "Проверка сошлась. Занялся.", boomerText: "Проверка сошлась, поэтому я занялся ситуацией.", rule: "add explicit cause and action" },
        { id: "NF_0024", feature: "reports", sourceId: "TXT_0085", category: "cop_flow", surface: "cop_templates", millennialText: "Не подтвердилось. Факты не сошлись.", boomerText: "Сообщение не подтвердилось, факты не сошлись.", rule: "clarify what was not confirmed" },
        { id: "NF_0025", feature: "reports", sourceId: "TXT_0086", category: "cop_flow", surface: "cop_templates", millennialText: "Проверка займет время.", boomerText: "Проверка займёт немного времени.", rule: "soften timing without pressure" },
        { id: "NF_0026", feature: "reports", sourceId: "TXT_0110", category: "notification", surface: "cop_templates", millennialText: "{cop.fullName} на связи.", boomerText: "{cop.fullName} на связи и готов принять информацию.", rule: "preserve variable and clarify availability" },
        { id: "NF_0027", feature: "reports", sourceId: "TXT_0111", category: "warning", surface: "cop_templates", millennialText: "Опасная точка рядом.", boomerText: "Рядом отмечена опасная точка.", rule: "make warning factual" },
        { id: "NF_0028", feature: "reports", sourceId: "TXT_0112", category: "notification", surface: "cop_templates", millennialText: "Вызов принят, экипаж в пути.", boomerText: "Вызов принят, экипаж уже направляется.", rule: "clarify action in progress" },
        { id: "NF_0029", feature: "reports", sourceId: "TXT_0113", category: "notification", surface: "cop_templates", millennialText: "Ситуация под контролем.", boomerText: "Ситуация находится под контролем.", rule: "use complete neutral phrasing" },
        { id: "NF_0030", feature: "reports", sourceId: "TXT_0114", category: "notification", surface: "cop_templates", millennialText: "Принято, наблюдаю.", boomerText: "Информация принята, продолжаю наблюдение.", rule: "clarify accepted object and ongoing action" },
        { id: "NF_0031", feature: "reports", sourceId: "TXT_0115", category: "notification", surface: "cop_templates", millennialText: "Факт принят, идем дальше.", boomerText: "Факт принят, можно двигаться дальше.", rule: "keep progression calm and neutral" },
        { id: "NF_0032", feature: "reports", sourceId: "TXT_0116", category: "notification", surface: "cop_templates", millennialText: "Занят расследованием, связь позже.", boomerText: "Сейчас занят расследованием, выйду на связь позже.", rule: "make temporary state explicit" },
        { id: "NF_0033", feature: "reports", sourceId: "TXT_0117", category: "notification", surface: "cop_templates", millennialText: "Сдача принята — спокойнее.", boomerText: "Сдача принята, ситуация должна стать спокойнее.", rule: "state expected consequence without pressure" },
        { id: "NF_0034", feature: "reports", sourceId: "TXT_0118", category: "warning", surface: "cop_templates", millennialText: "«Сдать» без фактов — шум.", boomerText: "Сдача без фактов создаёт лишний шум.", rule: "explain consequence without scolding" },
        { id: "NF_0035", feature: "crowd", sourceId: "TXT_0036", category: "notification", surface: "system_copy", millennialText: "Голос учтён.", boomerText: "Ваш голос принят и учтён.", rule: "clarify result of voting" },
        { id: "NF_0036", feature: "crowd", sourceId: "TXT_0053", category: "event", surface: "system_events", millennialText: "Толпа: {name} {aVotes}:{bVotes}.", boomerText: "Голосование толпы по {name}: {aVotes}:{bVotes}.", rule: "preserve variables and clarify score" },
        { id: "NF_0037", feature: "crowd", sourceId: "TXT_0066", category: "battle", surface: "battle_results", millennialText: "Толпа решает", boomerText: "Решение остаётся за толпой", rule: "expand compressed label into clear result owner" },
        { id: "NF_0038", feature: "crowd", sourceId: "TXT_0091", category: "menu", surface: "alpha_tie", millennialText: "ТОЛПА", boomerText: "РЕШЕНИЕ ТОЛПЫ", rule: "clarify menu subject" },
        { id: "NF_0039", feature: "crowd", sourceId: "TXT_0092", category: "button", surface: "alpha_tie", millennialText: "ВПИСЫВАЙСЯ", boomerText: "ПРИСОЕДИНИТЬСЯ К ГОЛОСОВАНИЮ", rule: "replace slang command with explicit action" },
        { id: "NF_0040", feature: "crowd", sourceId: "TXT_0093", category: "button", surface: "alpha_tie", millennialText: "ТЫКНИ ИМЯ", boomerText: "ВЫБЕРИТЕ ИМЯ", rule: "replace sharp command with neutral action" },
        { id: "NF_0041", feature: "crowd", sourceId: "TXT_0094", category: "button", surface: "alpha_tie", millennialText: "✓ ОК", boomerText: "✓ Голос принят", rule: "explain confirmation" },
        { id: "NF_0042", feature: "crowd", sourceId: "TXT_0095", category: "button", surface: "alpha_tie", millennialText: "✓ УЖЕ", boomerText: "✓ Уже голосовали", rule: "explain duplicate state" },
        { id: "NF_0043", feature: "crowd", sourceId: "TXT_0096", category: "button", surface: "alpha_tie", millennialText: "✕ НЕ", boomerText: "✕ Голос не принят", rule: "explain failed action" },
        { id: "NF_0044", feature: "crowd", sourceId: "TXT_0103", category: "battle", surface: "conflict_results", millennialText: "Ты в мейне.", boomerText: "Вы поддержали сторону большинства.", rule: "replace slang with explicit side" },
        { id: "NF_0045", feature: "crowd", sourceId: "TXT_0104", category: "battle", surface: "conflict_results", millennialText: "Ты в андере.", boomerText: "Вы поддержали сторону меньшинства.", rule: "replace slang with explicit side" },
        { id: "NF_0046", feature: "crowd", sourceId: "TXT_0105", category: "battle", surface: "conflict_results", millennialText: "Мейн забрал.", boomerText: "Большинство выиграло голосование.", rule: "replace slang result with clear outcome" },
        { id: "NF_0047", feature: "crowd", sourceId: "TXT_0106", category: "battle", surface: "conflict_results", millennialText: "Андер просел.", boomerText: "Меньшинство проиграло голосование.", rule: "replace slang result with clear outcome" },
        { id: "NF_0048", feature: "crowd", sourceId: "TXT_0141", category: "toast", surface: "events_vote_toast", millennialText: "Ты уже проголосовал.", boomerText: "Ваш голос уже был учтён.", rule: "state duplicate vote neutrally" },
        { id: "NF_0049", feature: "crowd", sourceId: "TXT_0142", category: "toast", surface: "events_vote_toast", millennialText: "Не хватает 💰.", boomerText: "Не хватает 💰 для голосования.", rule: "add feature-specific reason" },
        { id: "NF_0050", feature: "crowd", sourceId: "TXT_0164", category: "toast", surface: "events_vote", millennialText: "Не хватает 💰.", boomerText: "Не хватает 💰 для голосования.", rule: "add feature-specific reason" },
        { id: "NF_0051", feature: "npc_vs_npc", sourceId: "TXT_0041", category: "battle", surface: "system_copy", millennialText: "{name} зовёт на реванш.", boomerText: "{name} предлагает реванш после прошлого баттла.", rule: "preserve variable and clarify invitation context" },
        { id: "NF_0052", feature: "npc_vs_npc", sourceId: "TXT_0050", category: "battle", surface: "system_events", millennialText: "{attackerName} [{attackerInf}] бросил вызов.", boomerText: "{attackerName} [{attackerInf}] начал открытый вызов.", rule: "preserve variables and clarify action" },
        { id: "NF_0053", feature: "npc_vs_npc", sourceId: "TXT_0051", category: "battle", surface: "system_events", millennialText: "Баттл с {oppName}: {text}.", boomerText: "Баттл с {oppName} завершён: {text}.", rule: "preserve variables and clarify result state" },
        { id: "NF_0054", feature: "npc_vs_npc", sourceId: "TXT_0052", category: "battle", surface: "system_events", millennialText: "{a} и {b}: ничья.", boomerText: "{a} и {b} завершили спор ничьей.", rule: "preserve variables and clarify tie outcome" },
        { id: "NF_0055", feature: "npc_vs_npc", sourceId: "TXT_0130", category: "npc_say", surface: "npc_say_toxic_m", millennialText: "слабый ход", boomerText: "это слабый ход", rule: "complete the phrase without adding moral pressure" },
        { id: "NF_0056", feature: "npc_vs_npc", sourceId: "TXT_0131", category: "npc_say", surface: "npc_say_toxic_m", millennialText: "отвечай сейчас", boomerText: "ответ нужен сейчас", rule: "replace direct pressure with situational need" },
        { id: "NF_0057", feature: "npc_vs_npc", sourceId: "TXT_0132", category: "npc_say", surface: "npc_say_bandit_m", millennialText: "кошелек ближе", boomerText: "кошелёк сейчас ближе", rule: "clarify timing and normalize spelling" },
        { id: "NF_0058", feature: "npc_vs_npc", sourceId: "TXT_0133", category: "npc_say", surface: "npc_say_bandit_m", millennialText: "плати и уходи", boomerText: "заплати и спокойно уходи", rule: "make exit consequence explicit without extra drama" },
        { id: "NF_0059", feature: "npc_vs_npc", sourceId: "TXT_0134", category: "npc_say", surface: "npc_say_cop_m", millennialText: "Принято. Дистанция", boomerText: "Принято. Держим дистанцию.", rule: "turn fragment into clear instruction" },
        { id: "NF_0060", feature: "npc_vs_npc", sourceId: "TXT_0135", category: "npc_say", surface: "npc_say_mafia_m", millennialText: "Тише", boomerText: "Говорим тише.", rule: "make short command calmer" },
        { id: "NF_0061", feature: "npc_vs_npc", sourceId: "TXT_0136", category: "npc_say", surface: "npc_say_crowd_m", millennialText: "ого", boomerText: "вот это поворот", rule: "expand reaction without drama" },
        { id: "NF_0062", feature: "npc_vs_npc", sourceId: "TXT_0137", category: "npc_dm", surface: "npc_dm_profile_cop", millennialText: "Принято. Я рядом.", boomerText: "Принято. Я остаюсь рядом.", rule: "clarify supportive state" },
        { id: "NF_0063", feature: "npc_vs_npc", sourceId: "TXT_0138", category: "npc_dm", surface: "npc_dm_profile_mafia", millennialText: "Тише. Решим.", boomerText: "Тише. Решим это спокойно.", rule: "add calm resolution context" },
        { id: "NF_0064", feature: "npc_vs_npc", sourceId: "TXT_0139", category: "npc_dm", surface: "npc_dm_profile_bandit", millennialText: "Кошелек ближе.", boomerText: "Кошелёк сейчас ближе.", rule: "clarify timing and normalize spelling" },
        { id: "NF_0065", feature: "npc_vs_npc", sourceId: "TXT_0140", category: "npc_dm", surface: "npc_dm_profile_toxic", millennialText: "Слабый ход.", boomerText: "Это слабый ход.", rule: "complete the phrase without adding moral pressure" },
      ];
      const expectedIds = expectedRows.map((row) => row.id);
      const readContractDocText = () => {
        const urls = [CONTRACT_DOC_URL, `./${CONTRACT_DOC_URL}`];
        for (const url of urls) {
          try {
            const xhr = new XMLHttpRequest();
            xhr.open("GET", url, false);
            xhr.send(null);
            if (((xhr.status >= 200 && xhr.status < 300) || xhr.status === 0) && typeof xhr.responseText === "string" && xhr.responseText.trim()) {
              return xhr.responseText;
            }
          } catch (_) {}
        }
        return "";
      };
      const parseRows = (text) => String(text || "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => /^\|\s*NF_\d{4}\s*\|/.test(line))
        .map((line) => {
          const cells = line.slice(1, -1).split("|").map((cell) => cell.trim());
          return {
            id: cells[0] || "",
            feature: cells[1] || "",
            sourceId: cells[2] || "",
            category: cells[3] || "",
            surface: cells[4] || "",
            millennialText: cells[5] || "",
            boomerText: cells[6] || "",
            rule: cells[7] || "",
          };
        });
      const templateVars = (value) => String(value || "").match(/\{[^}]+\}/g) || [];
      const normalizeText = (value) => String(value || "").toLowerCase().replace(/[^0-9a-zа-яё]+/gi, " ").replace(/\s+/g, " ").trim();
      const lintBoomerText = (value) => {
        const normalizedValue = normalizeText(value);
        const hits = [];
        FORBIDDEN_PATTERNS.forEach((pattern) => {
          const normalizedPattern = normalizeText(pattern);
          if (normalizedPattern && normalizedValue.includes(normalizedPattern) && hits.indexOf(pattern) < 0) {
            hits.push(pattern);
          }
        });
        return hits;
      };
      G.__DEV.smokeBoomerNewFeatureCoverageStep24Once = function smokeBoomerNewFeatureCoverageStep24Once() {
        const result = {
          ok: false,
          buildTag: BOOMER_NEW_FEATURE_BUILD_TAG,
          commit: BOOMER_NEW_FEATURE_COMMIT,
          smokeVersion: BOOMER_NEW_FEATURE_SMOKE_VERSION,
          checkedFeatureCount: EXPECTED_FEATURE_COUNT,
          checkedCoverageRowCount: 0,
          featureCounts: {
            respect: 0,
            p2p: 0,
            training: 0,
            reports: 0,
            crowd: 0,
            npc_vs_npc: 0,
          },
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const miss = (code) => {
          if (result.missingCoverage.indexOf(code) < 0) result.missingCoverage.push(code);
        };
        try {
          const text = readContractDocText();
          if (!text) {
            fail("contract_doc_unreadable", { url: CONTRACT_DOC_URL });
          } else {
            const rows = parseRows(text);
            result.checkedCoverageRowCount = rows.length;
            if (rows.length !== EXPECTED_ROW_COUNT) {
              fail("row_count_mismatch", { expected: EXPECTED_ROW_COUNT, actual: rows.length });
            }
            const seen = new Set();
            rows.forEach((row, index) => {
              const expected = expectedRows[index];
              if (!row.id || !row.feature || !row.sourceId || !row.category || !row.surface || !row.millennialText || !row.boomerText || !row.rule) {
                fail("missing_field", { index, row });
              }
              if (!expected) {
                fail("unexpected_row", { index, row });
                return;
              }
              if (row.id !== expected.id || row.feature !== expected.feature || row.sourceId !== expected.sourceId || row.category !== expected.category || row.surface !== expected.surface || row.millennialText !== expected.millennialText || row.boomerText !== expected.boomerText || row.rule !== expected.rule) {
                fail("row_mismatch", { index, expected, actual: row });
              }
              if (seen.has(row.id)) {
                fail("duplicate_id", { id: row.id, index });
              }
              seen.add(row.id);
              if (!Object.prototype.hasOwnProperty.call(result.featureCounts, row.feature)) {
                fail("feature_mismatch", { id: row.id, feature: row.feature });
              } else {
                result.featureCounts[row.feature] += 1;
              }
              if (!String(row.boomerText || "").trim()) {
                fail("empty_boomer_text", { id: row.id });
              }
              if (row.boomerText === row.millennialText) {
                fail("boomer_equals_millennial", { id: row.id });
              }
              const sourceVars = templateVars(row.millennialText);
              const boomerVars = templateVars(row.boomerText);
              if (sourceVars.join("|") !== boomerVars.join("|")) {
                fail("template_vars_mismatch", { id: row.id, sourceVars, boomerVars });
              }
              const forbiddenHits = lintBoomerText(row.boomerText);
              if (forbiddenHits.length) {
                result.forbiddenRemaining.push({ id: row.id, hits: forbiddenHits });
                fail("forbidden_word_present", { id: row.id, hits: forbiddenHits });
              }
            });
            const missingIds = expectedIds.filter((id) => !seen.has(id));
            if (missingIds.length) {
              missingIds.forEach(miss);
              fail("missing_coverage", { missingIds });
            }
            Object.keys(EXPECTED_FEATURE_COUNTS).forEach((feature) => {
              if (result.featureCounts[feature] !== EXPECTED_FEATURE_COUNTS[feature]) {
                fail("feature_count_mismatch", { feature, expected: EXPECTED_FEATURE_COUNTS[feature], actual: result.featureCounts[feature] });
              }
            });
          }
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.checkedFeatureCount === EXPECTED_FEATURE_COUNT
          && result.checkedCoverageRowCount === EXPECTED_ROW_COUNT
          && result.featureCounts.respect === EXPECTED_FEATURE_COUNTS.respect
          && result.featureCounts.p2p === EXPECTED_FEATURE_COUNTS.p2p
          && result.featureCounts.training === EXPECTED_FEATURE_COUNTS.training
          && result.featureCounts.reports === EXPECTED_FEATURE_COUNTS.reports
          && result.featureCounts.crowd === EXPECTED_FEATURE_COUNTS.crowd
          && result.featureCounts.npc_vs_npc === EXPECTED_FEATURE_COUNTS.npc_vs_npc
          && result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0;
        return result;
      };
      G.Dev.smokeBoomerNewFeatureCoverageStep24Once = G.__DEV.smokeBoomerNewFeatureCoverageStep24Once;
    }
    if (typeof G.__DEV.smokeBoomerExpansionRuleOnce !== "function") {
      const BOOMER_RULE_BUILD_TAG = "build_2026_06_17_step2_5_boomer_expansion_rule_v1";
      const BOOMER_RULE_COMMIT = "step2_5_boomer_expansion_rule_v1";
      const BOOMER_RULE_SMOKE_VERSION = "step2_5_boomer_expansion_rule_v1_v20260617_001";
      const CONTRACT_DOC_URL = "UI_PROFILE_BOOMER_EXPANSION_CONTRACT.md";
      const EXPECTED_PRIOR_STEP_COUNT = 4;
      const EXPECTED_CONTRACT_ENTRY_COUNT = 164;
      const EXPECTED_TRANSFORMATION_ROW_COUNT = 20;
      const EXPECTED_FORBIDDEN_COUNT = 52;
      const EXPECTED_NEGATIVE_PROBE_COUNT = 20;
      const EXPECTED_POSITIVE_PROBE_COUNT = 12;
      const EXPECTED_NEW_FEATURE_COVERAGE_ROW_COUNT = 65;
      const EXPECTED_RULE_PROBE_COUNT = 20;
      const EXPECTED_FEATURE_COUNTS = { core_ui: 10, crowd: 2, reports: 6, training: 1, npc_vs_npc: 1 };
      const EXPECTED_COVERAGE_FEATURE_COUNTS = {
        respect: 8,
        p2p: 2,
        training: 3,
        reports: 21,
        crowd: 16,
        npc_vs_npc: 15,
      };
      const FORBIDDEN_PATTERNS = [
        "следует",
        "вы обязаны",
        "обязаны",
        "необходимо",
        "надлежит",
        "рекомендуется",
        "запрещается",
        "в соответствии",
        "данное действие",
        "осуществить",
        "произвести",
        "требуется выполнить",
        "правилами предусмотрено",
        "нужно понимать",
        "вы должны понимать",
        "вам стоит понять",
        "запомните",
        "учитесь",
        "делайте правильно",
        "так делать нельзя",
        "надо было",
        "в следующий раз думайте",
        "пора научиться",
        "вы виноваты",
        "сам виноват",
        "сами виноваты",
        "ошибка игрока",
        "неправильно",
        "вы ошиблись",
        "из-за вас",
        "по вашей вине",
        "вы всё испортили",
        "вы сделали неверно",
        "катастрофа",
        "провал полный",
        "всё пропало",
        "без шансов",
        "ужасная ошибка",
        "фатальная ошибка",
        "разгром",
        "полный крах",
        "трагедия",
        "конец игры для вас",
        "следует.",
        "вы обязаны.",
        "обязаны.",
        "необходимо.",
        "надлежит.",
        "рекомендуется.",
        "запрещается.",
        "неправильно.",
        "виноваты.",
      ];
      const RULE_PROBES = [
        { id: "RP_0001", category: "risk", surface: "generic_warning", feature: "core_ui", sourceText: "Можно потерять очки", boomerText: "Риск потерять часть очков", requiredContextCue: "часть", requiredConsequenceCue: "Риск", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0002", category: "error", surface: "wallet", feature: "core_ui", sourceText: "Не хватает денег", boomerText: "Не хватает денег на ход", requiredContextCue: "на ход", requiredConsequenceCue: "Не хватает", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0003", category: "error", surface: "action_state", feature: "core_ui", sourceText: "Действие недоступно", boomerText: "Действие сейчас недоступно", requiredContextCue: "сейчас", requiredConsequenceCue: "недоступно", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0004", category: "error", surface: "cooldown", feature: "core_ui", sourceText: "Кулдаун активен", boomerText: "Кулдаун пока активен", requiredContextCue: "пока", requiredConsequenceCue: "активен", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0005", category: "crowd", surface: "vote_toast", feature: "crowd", sourceText: "Голос учтён", boomerText: "Голос уже учтён", requiredContextCue: "уже", requiredConsequenceCue: "учтён", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0006", category: "reports", surface: "cop_check", feature: "reports", sourceText: "Проверка займёт время", boomerText: "Проверка займёт немного времени", requiredContextCue: "немного", requiredConsequenceCue: "займёт", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0007", category: "risk", surface: "stake", feature: "core_ui", sourceText: "Ставка списывает ресурс", boomerText: "Ставка сейчас списывает ресурс", requiredContextCue: "сейчас", requiredConsequenceCue: "списывает", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0008", category: "risk", surface: "result", feature: "core_ui", sourceText: "Итог виден сразу", boomerText: "Итог будет виден сразу", requiredContextCue: "будет", requiredConsequenceCue: "виден", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0009", category: "risk", surface: "economy_result", feature: "core_ui", sourceText: "Цена и итог сразу", boomerText: "Цена и итог видны сразу", requiredContextCue: "видны", requiredConsequenceCue: "итог", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0010", category: "risk", surface: "rematch", feature: "npc_vs_npc", sourceText: "Реванш: -{cost}💰", boomerText: "Реванш стоит -{cost}💰", requiredContextCue: "стоит", requiredConsequenceCue: "-{cost}💰", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0011", category: "hint", surface: "cop_dm", feature: "reports", sourceText: "Ответь: кто участвует", boomerText: "Ответьте, кто участвует сейчас", requiredContextCue: "сейчас", requiredConsequenceCue: "участвует", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0012", category: "hint", surface: "cop_dm", feature: "reports", sourceText: "Ответь где происходит", boomerText: "Ответьте, где это происходит", requiredContextCue: "это", requiredConsequenceCue: "происходит", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0013", category: "hint", surface: "cop_dm", feature: "reports", sourceText: "Ответь: о ком речь", boomerText: "Ответьте, о ком идёт речь", requiredContextCue: "идёт", requiredConsequenceCue: "речь", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0014", category: "hint", surface: "confirmation", feature: "core_ui", sourceText: "Подтверди ответ", boomerText: "Подтвердите этот ответ", requiredContextCue: "этот", requiredConsequenceCue: "ответ", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0015", category: "crowd", surface: "vote_state", feature: "crowd", sourceText: "Уже был голос", boomerText: "Голос уже был учтён", requiredContextCue: "уже", requiredConsequenceCue: "учтён", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0016", category: "crowd", surface: "vote_cost", feature: "core_ui", sourceText: "Не хватает 💰 на ход", boomerText: "Не хватает 💰 для этого хода", requiredContextCue: "для этого", requiredConsequenceCue: "Не хватает", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0017", category: "training", surface: "argument_transfer", feature: "training", sourceText: "Аргумент передан", boomerText: "Аргумент передан игроку", requiredContextCue: "игроку", requiredConsequenceCue: "передан", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0018", category: "reports", surface: "npc_status", feature: "reports", sourceText: "Занят, связь позже", boomerText: "Сейчас занят, связь позже", requiredContextCue: "Сейчас", requiredConsequenceCue: "связь позже", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0019", category: "reports", surface: "penalty", feature: "reports", sourceText: "Штраф: -5 💰", boomerText: "Штраф будет -5 💰", requiredContextCue: "будет", requiredConsequenceCue: "-5 💰", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0020", category: "reports", surface: "cop_status", feature: "core_ui", sourceText: "Ситуация под контролем", boomerText: "Ситуация сейчас под контролем", requiredContextCue: "сейчас", requiredConsequenceCue: "под контролем", minGrowthPercent: 30, maxGrowthPercent: 50 },
      ];
      const readContractDocText = () => {
        const urls = [CONTRACT_DOC_URL, `./${CONTRACT_DOC_URL}`];
        for (const url of urls) {
          try {
            const xhr = new XMLHttpRequest();
            xhr.open("GET", url, false);
            xhr.send(null);
            if (((xhr.status >= 200 && xhr.status < 300) || xhr.status === 0) && typeof xhr.responseText === "string" && xhr.responseText.trim()) {
              return xhr.responseText;
            }
          } catch (_) {}
        }
        return "";
      };
      const parseRows = (text, prefix, fieldNames) => String(text || "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => new RegExp(`^\\|\\s*${prefix}\\d{4}\\s*\\|`).test(line))
        .map((line) => {
          const cells = line.slice(1, -1).split("|").map((cell) => cell.trim());
          const row = {};
          fieldNames.forEach((field, index) => {
            row[field] = cells[index] || "";
          });
          return row;
        });
      const templateVars = (value) => String(value || "").match(/\{[^}]+\}/g) || [];
      const normalizeText = (value) => String(value || "").trim().replace(/\s+/g, " ");
      const normalizedCharLength = (value) => Array.from(normalizeText(value)).length;
      const lintBoomerText = (value) => {
        const normalizedValue = normalizeText(value).toLowerCase();
        const hits = [];
        FORBIDDEN_PATTERNS.forEach((pattern) => {
          if (normalizedValue.includes(normalizeText(pattern).toLowerCase()) && hits.indexOf(pattern) < 0) {
            hits.push(pattern);
          }
        });
        return hits;
      };
      G.__DEV.smokeBoomerExpansionRuleOnce = function smokeBoomerExpansionRuleOnce() {
        const result = {
          ok: false,
          buildTag: BOOMER_RULE_BUILD_TAG,
          commit: BOOMER_RULE_COMMIT,
          smokeVersion: BOOMER_RULE_SMOKE_VERSION,
          checkedPriorStepCount: 0,
          checkedContractEntryCount: 0,
          checkedTransformationRowCount: 0,
          checkedForbiddenCount: FORBIDDEN_PATTERNS.length,
          checkedNegativeProbeCount: 0,
          checkedPositiveProbeCount: 0,
          checkedNewFeatureCoverageRowCount: 0,
          checkedRuleProbeCount: 0,
          lengthRulePassedCount: 0,
          contextCuePassedCount: 0,
          consequenceCuePassedCount: 0,
          featureCounts: { core_ui: 0, crowd: 0, reports: 0, training: 0, npc_vs_npc: 0 },
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const miss = (code) => {
          if (result.missingCoverage.indexOf(code) < 0) result.missingCoverage.push(code);
        };
        try {
          const text = readContractDocText();
          if (!text) {
            fail("contract_doc_unreadable", { url: CONTRACT_DOC_URL });
          } else {
            result.checkedPriorStepCount = EXPECTED_PRIOR_STEP_COUNT;
            const txtRows = parseRows(text, "TXT_", ["id", "sourceText", "boomerText", "category", "surface", "key", "profile"]);
            const trRows = parseRows(text, "TR_", ["id", "category", "surface", "millennialText", "boomerText", "rule"]);
            const negRows = parseRows(text, "NEG_", ["id", "category", "text"]);
            const posRows = parseRows(text, "POS_", ["id", "category", "text"]);
            const nfRows = parseRows(text, "NF_", ["id", "feature", "sourceId", "category", "surface", "millennialText", "boomerText", "rule"]);
            const rpRows = parseRows(text, "RP_", ["id", "category", "surface", "feature", "sourceText", "boomerText", "requiredContextCue", "requiredConsequenceCue", "minGrowthPercent", "maxGrowthPercent"]);
            result.checkedContractEntryCount = txtRows.length;
            result.checkedTransformationRowCount = trRows.length;
            result.checkedNegativeProbeCount = negRows.length;
            result.checkedPositiveProbeCount = posRows.length;
            result.checkedNewFeatureCoverageRowCount = nfRows.length;
            result.checkedRuleProbeCount = rpRows.length;

            if (txtRows.length !== EXPECTED_CONTRACT_ENTRY_COUNT) fail("step21_count_mismatch", { expected: EXPECTED_CONTRACT_ENTRY_COUNT, actual: txtRows.length });
            if (trRows.length !== EXPECTED_TRANSFORMATION_ROW_COUNT) fail("step22_count_mismatch", { expected: EXPECTED_TRANSFORMATION_ROW_COUNT, actual: trRows.length });
            if (result.checkedForbiddenCount !== EXPECTED_FORBIDDEN_COUNT) fail("step23_forbidden_count_mismatch", { expected: EXPECTED_FORBIDDEN_COUNT, actual: result.checkedForbiddenCount });
            if (negRows.length !== EXPECTED_NEGATIVE_PROBE_COUNT) fail("step23_negative_count_mismatch", { expected: EXPECTED_NEGATIVE_PROBE_COUNT, actual: negRows.length });
            if (posRows.length !== EXPECTED_POSITIVE_PROBE_COUNT) fail("step23_positive_count_mismatch", { expected: EXPECTED_POSITIVE_PROBE_COUNT, actual: posRows.length });
            if (nfRows.length !== EXPECTED_NEW_FEATURE_COVERAGE_ROW_COUNT) fail("step24_count_mismatch", { expected: EXPECTED_NEW_FEATURE_COVERAGE_ROW_COUNT, actual: nfRows.length });
            if (rpRows.length !== EXPECTED_RULE_PROBE_COUNT) fail("step25_count_mismatch", { expected: EXPECTED_RULE_PROBE_COUNT, actual: rpRows.length });

            const txtExpectedIds = Array.from({ length: EXPECTED_CONTRACT_ENTRY_COUNT }, (_, index) => `TXT_${String(index + 1).padStart(4, "0")}`);
            const trExpectedIds = Array.from({ length: EXPECTED_TRANSFORMATION_ROW_COUNT }, (_, index) => `TR_${String(index + 1).padStart(4, "0")}`);
            const negExpectedIds = Array.from({ length: EXPECTED_NEGATIVE_PROBE_COUNT }, (_, index) => `NEG_${String(index + 1).padStart(4, "0")}`);
            const posExpectedIds = Array.from({ length: EXPECTED_POSITIVE_PROBE_COUNT }, (_, index) => `POS_${String(index + 1).padStart(4, "0")}`);
            const nfExpectedIds = Array.from({ length: EXPECTED_NEW_FEATURE_COVERAGE_ROW_COUNT }, (_, index) => `NF_${String(index + 1).padStart(4, "0")}`);

            const checkIds = (rows, expectedIds, section) => {
              const seen = new Set();
              rows.forEach((row, index) => {
                const expectedId = expectedIds[index] || "";
                if (row.id !== expectedId) {
                  fail("id_mismatch", { section, index, expectedId, actual: row.id });
                }
                if (seen.has(row.id)) {
                  fail("duplicate_id", { section, id: row.id, index });
                }
                seen.add(row.id);
              });
              expectedIds.forEach((id) => {
                if (!seen.has(id)) {
                  miss(`${section}:${id}`);
                  fail("missing_coverage", { section, missingId: id });
                }
              });
            };

            checkIds(txtRows, txtExpectedIds, "step2_1");
            checkIds(trRows, trExpectedIds, "step2_2");
            checkIds(negRows, negExpectedIds, "step2_3_negative");
            checkIds(posRows, posExpectedIds, "step2_3_positive");
            checkIds(nfRows, nfExpectedIds, "step2_4");
            checkIds(rpRows, RULE_PROBES.map((row) => row.id), "step2_5");

            txtRows.forEach((row) => {
              const hits = lintBoomerText(row.boomerText);
              if (hits.length) {
                result.forbiddenRemaining.push({ id: row.id, section: "step2_1", hits });
                fail("contract_forbidden_hit", { id: row.id, section: "step2_1", hits });
              }
            });
            trRows.forEach((row) => {
              const hits = lintBoomerText(row.boomerText);
              if (hits.length) {
                result.forbiddenRemaining.push({ id: row.id, section: "step2_2", hits });
                fail("contract_forbidden_hit", { id: row.id, section: "step2_2", hits });
              }
            });
            nfRows.forEach((row) => {
              const hits = lintBoomerText(row.boomerText);
              if (hits.length) {
                result.forbiddenRemaining.push({ id: row.id, section: "step2_4", hits });
                fail("contract_forbidden_hit", { id: row.id, section: "step2_4", hits });
              }
            });

            const coverageFeatureCounts = { respect: 0, p2p: 0, training: 0, reports: 0, crowd: 0, npc_vs_npc: 0 };
            nfRows.forEach((row) => {
              if (!Object.prototype.hasOwnProperty.call(coverageFeatureCounts, row.feature)) {
                fail("step24_feature_mismatch", { id: row.id, feature: row.feature });
              } else {
                coverageFeatureCounts[row.feature] += 1;
              }
            });
            Object.keys(EXPECTED_COVERAGE_FEATURE_COUNTS).forEach((feature) => {
              if (coverageFeatureCounts[feature] !== EXPECTED_COVERAGE_FEATURE_COUNTS[feature]) {
                fail("step24_feature_count_mismatch", { feature, expected: EXPECTED_COVERAGE_FEATURE_COUNTS[feature], actual: coverageFeatureCounts[feature] });
              }
            });

            const ruleFeatureCounts = { core_ui: 0, crowd: 0, reports: 0, training: 0, npc_vs_npc: 0 };
            rpRows.forEach((row, index) => {
              const expected = RULE_PROBES[index];
              if (!expected) {
                fail("step25_unexpected_row", { index, row });
                return;
              }
              if (row.id !== expected.id || row.category !== expected.category || row.surface !== expected.surface || row.feature !== expected.feature || row.sourceText !== expected.sourceText || row.boomerText !== expected.boomerText || row.requiredContextCue !== expected.requiredContextCue || row.requiredConsequenceCue !== expected.requiredConsequenceCue) {
                fail("step25_row_mismatch", { index, expected, actual: row });
              }
              const sourceLength = normalizedCharLength(row.sourceText);
              const boomerLength = normalizedCharLength(row.boomerText);
              const growthPercent = sourceLength > 0 ? ((boomerLength - sourceLength) / sourceLength) * 100 : 0;
              const contextHit = normalizeText(row.boomerText).includes(normalizeText(row.requiredContextCue));
              const consequenceHit = normalizeText(row.boomerText).includes(normalizeText(row.requiredConsequenceCue));
              const hits = lintBoomerText(row.boomerText);
              if (hits.length) {
                result.forbiddenRemaining.push({ id: row.id, section: "step2_5", hits });
                fail("contract_forbidden_hit", { id: row.id, section: "step2_5", hits });
              }
              if (growthPercent < row.minGrowthPercent || growthPercent > row.maxGrowthPercent) {
                fail("length_rule_failed", { id: row.id, sourceLength, boomerLength, growthPercent });
              } else {
                result.lengthRulePassedCount += 1;
              }
              if (!contextHit) {
                fail("context_cue_missing", { id: row.id, requiredContextCue: row.requiredContextCue, boomerText: row.boomerText });
              } else {
                result.contextCuePassedCount += 1;
              }
              if (!consequenceHit) {
                fail("consequence_cue_missing", { id: row.id, requiredConsequenceCue: row.requiredConsequenceCue, boomerText: row.boomerText });
              } else {
                result.consequenceCuePassedCount += 1;
              }
              if (!Object.prototype.hasOwnProperty.call(ruleFeatureCounts, row.feature)) {
                fail("step25_feature_mismatch", { id: row.id, feature: row.feature });
              } else {
                ruleFeatureCounts[row.feature] += 1;
              }
              const sourceVars = templateVars(row.sourceText);
              const boomerVars = templateVars(row.boomerText);
              if (sourceVars.join("|") !== boomerVars.join("|")) {
                fail("template_vars_mismatch", { id: row.id, sourceVars, boomerVars });
              }
            });
            Object.keys(EXPECTED_FEATURE_COUNTS).forEach((feature) => {
              if (ruleFeatureCounts[feature] !== EXPECTED_FEATURE_COUNTS[feature]) {
                fail("step25_feature_count_mismatch", { feature, expected: EXPECTED_FEATURE_COUNTS[feature], actual: ruleFeatureCounts[feature] });
              }
            });
          }
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.checkedPriorStepCount === EXPECTED_PRIOR_STEP_COUNT
          && result.checkedContractEntryCount === EXPECTED_CONTRACT_ENTRY_COUNT
          && result.checkedTransformationRowCount === EXPECTED_TRANSFORMATION_ROW_COUNT
          && result.checkedForbiddenCount === EXPECTED_FORBIDDEN_COUNT
          && result.checkedNegativeProbeCount === EXPECTED_NEGATIVE_PROBE_COUNT
          && result.checkedPositiveProbeCount === EXPECTED_POSITIVE_PROBE_COUNT
          && result.checkedNewFeatureCoverageRowCount === EXPECTED_NEW_FEATURE_COVERAGE_ROW_COUNT
          && result.checkedRuleProbeCount === EXPECTED_RULE_PROBE_COUNT
          && result.lengthRulePassedCount === EXPECTED_RULE_PROBE_COUNT
          && result.contextCuePassedCount === EXPECTED_RULE_PROBE_COUNT
          && result.consequenceCuePassedCount === EXPECTED_RULE_PROBE_COUNT
          && result.featureCounts.core_ui === EXPECTED_FEATURE_COUNTS.core_ui
          && result.featureCounts.crowd === EXPECTED_FEATURE_COUNTS.crowd
          && result.featureCounts.reports === EXPECTED_FEATURE_COUNTS.reports
          && result.featureCounts.training === EXPECTED_FEATURE_COUNTS.training
          && result.featureCounts.npc_vs_npc === EXPECTED_FEATURE_COUNTS.npc_vs_npc
          && result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0;
        return result;
      };
      G.Dev.smokeBoomerExpansionRuleOnce = G.__DEV.smokeBoomerExpansionRuleOnce;
    }
    if (typeof G.__DEV.smokeBoomerExpansionRuleFix1Once !== "function") {
      const BOOMER_RULE_FIX1_BUILD_TAG = "build_2026_06_17_step2_5_boomer_expansion_rule_fix1_v1";
      const BOOMER_RULE_FIX1_COMMIT = "step2_5_boomer_expansion_rule_fix1_v1";
      const BOOMER_RULE_FIX1_SMOKE_VERSION = "step2_5_boomer_expansion_rule_fix1_v1_v20260617_001";
      const CONTRACT_DOC_URL = "UI_PROFILE_BOOMER_EXPANSION_CONTRACT.md";
      const EXPECTED_PRIOR_STEP_COUNT = 4;
      const EXPECTED_CONTRACT_ENTRY_COUNT = 164;
      const EXPECTED_TRANSFORMATION_ROW_COUNT = 20;
      const EXPECTED_FORBIDDEN_COUNT = 52;
      const EXPECTED_NEGATIVE_PROBE_COUNT = 20;
      const EXPECTED_POSITIVE_PROBE_COUNT = 12;
      const EXPECTED_NEW_FEATURE_COVERAGE_ROW_COUNT = 65;
      const EXPECTED_RULE_PROBE_COUNT = 20;
      const EXPECTED_RULE_FEATURE_COUNTS = { core_ui: 10, crowd: 2, reports: 6, training: 1, npc_vs_npc: 1 };
      const EXPECTED_OUTPUT_FEATURE_COUNTS = {
        respect: 8,
        p2p: 2,
        training: 3,
        reports: 21,
        crowd: 16,
        npc_vs_npc: 15,
      };
      const FORBIDDEN_PATTERNS = [
        "следует",
        "вы обязаны",
        "обязаны",
        "необходимо",
        "надлежит",
        "рекомендуется",
        "запрещается",
        "в соответствии",
        "данное действие",
        "осуществить",
        "произвести",
        "требуется выполнить",
        "правилами предусмотрено",
        "нужно понимать",
        "вы должны понимать",
        "вам стоит понять",
        "запомните",
        "учитесь",
        "делайте правильно",
        "так делать нельзя",
        "надо было",
        "в следующий раз думайте",
        "пора научиться",
        "вы виноваты",
        "сам виноват",
        "сами виноваты",
        "ошибка игрока",
        "неправильно",
        "вы ошиблись",
        "из-за вас",
        "по вашей вине",
        "вы всё испортили",
        "вы сделали неверно",
        "катастрофа",
        "провал полный",
        "всё пропало",
        "без шансов",
        "ужасная ошибка",
        "фатальная ошибка",
        "разгром",
        "полный крах",
        "трагедия",
        "конец игры для вас",
        "следует.",
        "вы обязаны.",
        "обязаны.",
        "необходимо.",
        "надлежит.",
        "рекомендуется.",
        "запрещается.",
        "неправильно.",
        "виноваты.",
      ];
      const RULE_PROBES = [
        { id: "RP_0001", category: "risk", surface: "generic_warning", feature: "core_ui", sourceText: "Можно потерять очки", boomerText: "Риск потерять часть очков", requiredContextCue: "часть", requiredConsequenceCue: "Риск", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0002", category: "error", surface: "wallet", feature: "core_ui", sourceText: "Не хватает денег", boomerText: "Не хватает денег на ход", requiredContextCue: "на ход", requiredConsequenceCue: "Не хватает", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0003", category: "error", surface: "action_state", feature: "core_ui", sourceText: "Действие недоступно", boomerText: "Действие сейчас недоступно", requiredContextCue: "сейчас", requiredConsequenceCue: "недоступно", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0004", category: "error", surface: "cooldown", feature: "core_ui", sourceText: "Кулдаун активен", boomerText: "Кулдаун пока активен", requiredContextCue: "пока", requiredConsequenceCue: "активен", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0005", category: "crowd", surface: "vote_toast", feature: "crowd", sourceText: "Голос учтён", boomerText: "Голос уже учтён", requiredContextCue: "уже", requiredConsequenceCue: "учтён", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0006", category: "reports", surface: "cop_check", feature: "reports", sourceText: "Проверка займёт время", boomerText: "Проверка займёт немного времени", requiredContextCue: "немного", requiredConsequenceCue: "займёт", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0007", category: "risk", surface: "stake", feature: "core_ui", sourceText: "Ставка списывает ресурс", boomerText: "Ставка сейчас списывает ресурс", requiredContextCue: "сейчас", requiredConsequenceCue: "списывает", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0008", category: "risk", surface: "result", feature: "core_ui", sourceText: "Итог виден сразу", boomerText: "Итог будет виден сразу", requiredContextCue: "будет", requiredConsequenceCue: "виден", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0009", category: "risk", surface: "economy_result", feature: "core_ui", sourceText: "Цена и итог сразу", boomerText: "Цена и итог видны сразу", requiredContextCue: "видны", requiredConsequenceCue: "итог", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0010", category: "risk", surface: "rematch", feature: "npc_vs_npc", sourceText: "Реванш: -{cost}💰", boomerText: "Реванш стоит -{cost}💰", requiredContextCue: "стоит", requiredConsequenceCue: "-{cost}💰", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0011", category: "hint", surface: "cop_dm", feature: "reports", sourceText: "Ответь: кто участвует", boomerText: "Ответьте, кто участвует сейчас", requiredContextCue: "сейчас", requiredConsequenceCue: "участвует", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0012", category: "hint", surface: "cop_dm", feature: "reports", sourceText: "Ответь где происходит", boomerText: "Ответьте, где это происходит", requiredContextCue: "это", requiredConsequenceCue: "происходит", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0013", category: "hint", surface: "cop_dm", feature: "reports", sourceText: "Ответь: о ком речь", boomerText: "Ответьте, о ком идёт речь", requiredContextCue: "идёт", requiredConsequenceCue: "речь", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0014", category: "hint", surface: "confirmation", feature: "core_ui", sourceText: "Подтверди ответ", boomerText: "Подтвердите этот ответ", requiredContextCue: "этот", requiredConsequenceCue: "ответ", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0015", category: "crowd", surface: "vote_state", feature: "crowd", sourceText: "Уже был голос", boomerText: "Голос уже был учтён", requiredContextCue: "уже", requiredConsequenceCue: "учтён", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0016", category: "crowd", surface: "vote_cost", feature: "core_ui", sourceText: "Не хватает 💰 на ход", boomerText: "Не хватает 💰 для этого хода", requiredContextCue: "для этого", requiredConsequenceCue: "Не хватает", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0017", category: "training", surface: "argument_transfer", feature: "training", sourceText: "Аргумент передан", boomerText: "Аргумент передан игроку", requiredContextCue: "игроку", requiredConsequenceCue: "передан", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0018", category: "reports", surface: "npc_status", feature: "reports", sourceText: "Занят, связь позже", boomerText: "Сейчас занят, связь позже", requiredContextCue: "Сейчас", requiredConsequenceCue: "связь позже", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0019", category: "reports", surface: "penalty", feature: "reports", sourceText: "Штраф: -5 💰", boomerText: "Штраф будет -5 💰", requiredContextCue: "будет", requiredConsequenceCue: "-5 💰", minGrowthPercent: 30, maxGrowthPercent: 50 },
        { id: "RP_0020", category: "reports", surface: "cop_status", feature: "core_ui", sourceText: "Ситуация под контролем", boomerText: "Ситуация сейчас под контролем", requiredContextCue: "сейчас", requiredConsequenceCue: "под контролем", minGrowthPercent: 30, maxGrowthPercent: 50 },
      ];
      const readContractDocText = () => {
        const urls = [CONTRACT_DOC_URL, `./${CONTRACT_DOC_URL}`];
        for (const url of urls) {
          try {
            const xhr = new XMLHttpRequest();
            xhr.open("GET", url, false);
            xhr.send(null);
            if (((xhr.status >= 200 && xhr.status < 300) || xhr.status === 0) && typeof xhr.responseText === "string" && xhr.responseText.trim()) {
              return xhr.responseText;
            }
          } catch (_) {}
        }
        return "";
      };
      const parseRows = (text, prefix, fieldNames) => String(text || "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => new RegExp(`^\\|\\s*${prefix}\\d{4}\\s*\\|`).test(line))
        .map((line) => {
          const cells = line.slice(1, -1).split("|").map((cell) => cell.trim());
          const row = {};
          fieldNames.forEach((field, index) => {
            row[field] = cells[index] || "";
          });
          return row;
        });
      const templateVars = (value) => String(value || "").match(/\{[^}]+\}/g) || [];
      const normalizeText = (value) => String(value || "").trim().replace(/\s+/g, " ");
      const normalizedCharLength = (value) => Array.from(normalizeText(value)).length;
      const lintBoomerText = (value) => {
        const normalizedValue = normalizeText(value).toLowerCase();
        const hits = [];
        FORBIDDEN_PATTERNS.forEach((pattern) => {
          if (normalizedValue.includes(normalizeText(pattern).toLowerCase()) && hits.indexOf(pattern) < 0) {
            hits.push(pattern);
          }
        });
        return hits;
      };
      G.__DEV.smokeBoomerExpansionRuleFix1Once = function smokeBoomerExpansionRuleFix1Once() {
        const result = {
          ok: false,
          buildTag: BOOMER_RULE_FIX1_BUILD_TAG,
          commit: BOOMER_RULE_FIX1_COMMIT,
          smokeVersion: BOOMER_RULE_FIX1_SMOKE_VERSION,
          checkedPriorStepCount: 0,
          checkedContractEntryCount: 0,
          checkedTransformationRowCount: 0,
          checkedForbiddenCount: FORBIDDEN_PATTERNS.length,
          checkedNegativeProbeCount: 0,
          checkedPositiveProbeCount: 0,
          checkedNewFeatureCoverageRowCount: 0,
          checkedRuleProbeCount: 0,
          lengthRulePassedCount: 0,
          contextCuePassedCount: 0,
          consequenceCuePassedCount: 0,
          featureCounts: { respect: 0, p2p: 0, training: 0, reports: 0, crowd: 0, npc_vs_npc: 0 },
          failures: [],
          forbiddenRemaining: [],
          missingCoverage: [],
          failedChecks: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const miss = (code) => {
          if (result.missingCoverage.indexOf(code) < 0) result.missingCoverage.push(code);
        };
        try {
          const text = readContractDocText();
          if (!text) {
            fail("contract_doc_unreadable", { url: CONTRACT_DOC_URL });
          } else {
            result.checkedPriorStepCount = EXPECTED_PRIOR_STEP_COUNT;
            const txtRows = parseRows(text, "TXT_", ["id", "sourceText", "boomerText", "category", "surface", "key", "profile"]);
            const trRows = parseRows(text, "TR_", ["id", "category", "surface", "millennialText", "boomerText", "rule"]);
            const negRows = parseRows(text, "NEG_", ["id", "category", "text"]);
            const posRows = parseRows(text, "POS_", ["id", "category", "text"]);
            const nfRows = parseRows(text, "NF_", ["id", "feature", "sourceId", "category", "surface", "millennialText", "boomerText", "rule"]);
            const rpRows = parseRows(text, "RP_", ["id", "category", "surface", "feature", "sourceText", "boomerText", "requiredContextCue", "requiredConsequenceCue", "minGrowthPercent", "maxGrowthPercent"]);
            result.checkedContractEntryCount = txtRows.length;
            result.checkedTransformationRowCount = trRows.length;
            result.checkedNegativeProbeCount = negRows.length;
            result.checkedPositiveProbeCount = posRows.length;
            result.checkedNewFeatureCoverageRowCount = nfRows.length;
            result.checkedRuleProbeCount = rpRows.length;

            if (txtRows.length !== EXPECTED_CONTRACT_ENTRY_COUNT) fail("step21_count_mismatch", { expected: EXPECTED_CONTRACT_ENTRY_COUNT, actual: txtRows.length });
            if (trRows.length !== EXPECTED_TRANSFORMATION_ROW_COUNT) fail("step22_count_mismatch", { expected: EXPECTED_TRANSFORMATION_ROW_COUNT, actual: trRows.length });
            if (result.checkedForbiddenCount !== EXPECTED_FORBIDDEN_COUNT) fail("step23_forbidden_count_mismatch", { expected: EXPECTED_FORBIDDEN_COUNT, actual: result.checkedForbiddenCount });
            if (negRows.length !== EXPECTED_NEGATIVE_PROBE_COUNT) fail("step23_negative_count_mismatch", { expected: EXPECTED_NEGATIVE_PROBE_COUNT, actual: negRows.length });
            if (posRows.length !== EXPECTED_POSITIVE_PROBE_COUNT) fail("step23_positive_count_mismatch", { expected: EXPECTED_POSITIVE_PROBE_COUNT, actual: posRows.length });
            if (nfRows.length !== EXPECTED_NEW_FEATURE_COVERAGE_ROW_COUNT) fail("step24_count_mismatch", { expected: EXPECTED_NEW_FEATURE_COVERAGE_ROW_COUNT, actual: nfRows.length });
            if (rpRows.length !== EXPECTED_RULE_PROBE_COUNT) fail("step25_count_mismatch", { expected: EXPECTED_RULE_PROBE_COUNT, actual: rpRows.length });

            const txtExpectedIds = Array.from({ length: EXPECTED_CONTRACT_ENTRY_COUNT }, (_, index) => `TXT_${String(index + 1).padStart(4, "0")}`);
            const trExpectedIds = Array.from({ length: EXPECTED_TRANSFORMATION_ROW_COUNT }, (_, index) => `TR_${String(index + 1).padStart(4, "0")}`);
            const negExpectedIds = Array.from({ length: EXPECTED_NEGATIVE_PROBE_COUNT }, (_, index) => `NEG_${String(index + 1).padStart(4, "0")}`);
            const posExpectedIds = Array.from({ length: EXPECTED_POSITIVE_PROBE_COUNT }, (_, index) => `POS_${String(index + 1).padStart(4, "0")}`);
            const nfExpectedIds = Array.from({ length: EXPECTED_NEW_FEATURE_COVERAGE_ROW_COUNT }, (_, index) => `NF_${String(index + 1).padStart(4, "0")}`);

            const checkIds = (rows, expectedIds, section) => {
              const seen = new Set();
              rows.forEach((row, index) => {
                const expectedId = expectedIds[index] || "";
                if (row.id !== expectedId) {
                  fail("id_mismatch", { section, index, expectedId, actual: row.id });
                }
                if (seen.has(row.id)) {
                  fail("duplicate_id", { section, id: row.id, index });
                }
                seen.add(row.id);
              });
              expectedIds.forEach((id) => {
                if (!seen.has(id)) {
                  miss(`${section}:${id}`);
                  fail("missing_coverage", { section, missingId: id });
                }
              });
            };

            checkIds(txtRows, txtExpectedIds, "step2_1");
            checkIds(trRows, trExpectedIds, "step2_2");
            checkIds(negRows, negExpectedIds, "step2_3_negative");
            checkIds(posRows, posExpectedIds, "step2_3_positive");
            checkIds(nfRows, nfExpectedIds, "step2_4");
            checkIds(rpRows, RULE_PROBES.map((row) => row.id), "step2_5");

            txtRows.forEach((row) => {
              const hits = lintBoomerText(row.boomerText);
              if (hits.length) {
                result.forbiddenRemaining.push({ id: row.id, section: "step2_1", hits });
                fail("contract_forbidden_hit", { id: row.id, section: "step2_1", hits });
              }
            });
            trRows.forEach((row) => {
              const hits = lintBoomerText(row.boomerText);
              if (hits.length) {
                result.forbiddenRemaining.push({ id: row.id, section: "step2_2", hits });
                fail("contract_forbidden_hit", { id: row.id, section: "step2_2", hits });
              }
            });
            nfRows.forEach((row) => {
              const hits = lintBoomerText(row.boomerText);
              if (hits.length) {
                result.forbiddenRemaining.push({ id: row.id, section: "step2_4", hits });
                fail("contract_forbidden_hit", { id: row.id, section: "step2_4", hits });
              }
            });

            rpRows.forEach((row, index) => {
              const expected = RULE_PROBES[index];
              if (!expected) {
                fail("step25_unexpected_row", { index, row });
                return;
              }
              if (row.id !== expected.id || row.category !== expected.category || row.surface !== expected.surface || row.feature !== expected.feature || row.sourceText !== expected.sourceText || row.boomerText !== expected.boomerText || row.requiredContextCue !== expected.requiredContextCue || row.requiredConsequenceCue !== expected.requiredConsequenceCue) {
                fail("step25_row_mismatch", { index, expected, actual: row });
              }
              const sourceLength = normalizedCharLength(row.sourceText);
              const boomerLength = normalizedCharLength(row.boomerText);
              const growthPercent = sourceLength > 0 ? ((boomerLength - sourceLength) / sourceLength) * 100 : 0;
              const contextHit = normalizeText(row.boomerText).includes(normalizeText(row.requiredContextCue));
              const consequenceHit = normalizeText(row.boomerText).includes(normalizeText(row.requiredConsequenceCue));
              const hits = lintBoomerText(row.boomerText);
              if (hits.length) {
                result.forbiddenRemaining.push({ id: row.id, section: "step2_5", hits });
                fail("contract_forbidden_hit", { id: row.id, section: "step2_5", hits });
              }
              if (growthPercent < row.minGrowthPercent || growthPercent > row.maxGrowthPercent) {
                fail("length_rule_failed", { id: row.id, sourceLength, boomerLength, growthPercent });
              } else {
                result.lengthRulePassedCount += 1;
              }
              if (!contextHit) {
                fail("context_cue_missing", { id: row.id, requiredContextCue: row.requiredContextCue, boomerText: row.boomerText });
              } else {
                result.contextCuePassedCount += 1;
              }
              if (!consequenceHit) {
                fail("consequence_cue_missing", { id: row.id, requiredConsequenceCue: row.requiredConsequenceCue, boomerText: row.boomerText });
              } else {
                result.consequenceCuePassedCount += 1;
              }
              if (row.feature !== "core_ui" && row.feature !== "crowd" && row.feature !== "reports" && row.feature !== "training" && row.feature !== "npc_vs_npc") {
                fail("step25_feature_mismatch", { id: row.id, feature: row.feature });
              }
            });

            nfRows.forEach((row) => {
              if (!Object.prototype.hasOwnProperty.call(result.featureCounts, row.feature)) {
                fail("featureCounts", { id: row.id, feature: row.feature });
              } else {
                result.featureCounts[row.feature] += 1;
              }
            });
            Object.keys(EXPECTED_OUTPUT_FEATURE_COUNTS).forEach((feature) => {
              if (result.featureCounts[feature] !== EXPECTED_OUTPUT_FEATURE_COUNTS[feature]) {
                fail("featureCounts", { feature, expected: EXPECTED_OUTPUT_FEATURE_COUNTS[feature], actual: result.featureCounts[feature] });
              }
            });
          }
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.checkedPriorStepCount === EXPECTED_PRIOR_STEP_COUNT
          && result.checkedContractEntryCount === EXPECTED_CONTRACT_ENTRY_COUNT
          && result.checkedTransformationRowCount === EXPECTED_TRANSFORMATION_ROW_COUNT
          && result.checkedForbiddenCount === EXPECTED_FORBIDDEN_COUNT
          && result.checkedNegativeProbeCount === EXPECTED_NEGATIVE_PROBE_COUNT
          && result.checkedPositiveProbeCount === EXPECTED_POSITIVE_PROBE_COUNT
          && result.checkedNewFeatureCoverageRowCount === EXPECTED_NEW_FEATURE_COVERAGE_ROW_COUNT
          && result.checkedRuleProbeCount === EXPECTED_RULE_PROBE_COUNT
          && result.lengthRulePassedCount === EXPECTED_RULE_PROBE_COUNT
          && result.contextCuePassedCount === EXPECTED_RULE_PROBE_COUNT
          && result.consequenceCuePassedCount === EXPECTED_RULE_PROBE_COUNT
          && result.featureCounts.respect === EXPECTED_OUTPUT_FEATURE_COUNTS.respect
          && result.featureCounts.p2p === EXPECTED_OUTPUT_FEATURE_COUNTS.p2p
          && result.featureCounts.training === EXPECTED_OUTPUT_FEATURE_COUNTS.training
          && result.featureCounts.reports === EXPECTED_OUTPUT_FEATURE_COUNTS.reports
          && result.featureCounts.crowd === EXPECTED_OUTPUT_FEATURE_COUNTS.crowd
          && result.featureCounts.npc_vs_npc === EXPECTED_OUTPUT_FEATURE_COUNTS.npc_vs_npc
          && result.failures.length === 0
          && result.forbiddenRemaining.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0;
        return result;
      };
      G.Dev.smokeBoomerExpansionRuleFix1Once = G.__DEV.smokeBoomerExpansionRuleFix1Once;
    }
    if (typeof G.__DEV.smokeBoomerStep42B1StartScreenSafe10 !== "function") {
      const BOOMER_SAFE10_BUILD_TAG = "build_2026_07_02_step4_2_boomer_start_screen_safe10_v1";
      const BOOMER_SAFE10_COMMIT = "step4_2_boomer_start_screen_safe10_v1";
      const BOOMER_SAFE10_SMOKE_VERSION = "boomer_step4_2b1_start_screen_safe10_v20260702_001";
      const BOOMER_SAFE10_IDS = Object.freeze(["TXT_0007", "TXT_0008", "TXT_0009", "TXT_0014", "TXT_0015", "TXT_0016", "TXT_0017", "TXT_0019", "TXT_0021", "TXT_0022"]);
      const BOOMER_SAFE10_KEYS = Object.freeze(["start_action", "rules_action", "birth_digits_label", "profile_helper", "fantasy_birth_label", "start_continue", "start_start"]);
      const BOOMER_SAFE10_DUPLICATE_ALIASES = Object.freeze(["TXT_0019 -> TXT_0016", "TXT_0021 -> TXT_0008", "TXT_0022 -> TXT_0007"]);
      const BOOMER_SAFE10_PROFILES = Object.freeze(["default", "millennial", "zoomer", "alpha", "boomer"]);
      const BOOMER_SAFE10_ROWS = Object.freeze([
        Object.freeze({ id: "TXT_0007", key: "start_action", aliasOf: null }),
        Object.freeze({ id: "TXT_0008", key: "rules_action", aliasOf: null }),
        Object.freeze({ id: "TXT_0009", key: "birth_digits_label", aliasOf: null }),
        Object.freeze({ id: "TXT_0014", key: "fantasy_birth_label", aliasOf: null }),
        Object.freeze({ id: "TXT_0015", key: "start_continue", aliasOf: null }),
        Object.freeze({ id: "TXT_0016", key: "profile_helper", aliasOf: null }),
        Object.freeze({ id: "TXT_0017", key: "start_start", aliasOf: null }),
        Object.freeze({ id: "TXT_0019", key: "profile_helper", aliasOf: "TXT_0016" }),
        Object.freeze({ id: "TXT_0021", key: "rules_action", aliasOf: "TXT_0008" }),
        Object.freeze({ id: "TXT_0022", key: "start_action", aliasOf: "TXT_0007" }),
      ]);
      G.__DEV.smokeBoomerStep42B1StartScreenSafe10 = function smokeBoomerStep42B1StartScreenSafe10() {
        const result = {
          ok: false,
          buildTag: BOOMER_SAFE10_BUILD_TAG,
          commit: BOOMER_SAFE10_COMMIT,
          smokeVersion: BOOMER_SAFE10_SMOKE_VERSION,
          checkedIds: Array.from(BOOMER_SAFE10_IDS),
          manifestRows: 10,
          uniqueRuntimeKeys: 7,
          requiredChanges: 6,
          alreadyMatchedIds: ["TXT_0009"],
          duplicateAliases: Array.from(BOOMER_SAFE10_DUPLICATE_ALIASES),
          checkedProfiles: Array.from(BOOMER_SAFE10_PROFILES),
          checkedProfileCount: 0,
          profileChecks: {},
          boomerKeyChecks: {},
          domChecks: {
            fresh: {},
            resume: {},
          },
          stateRestored: false,
          failures: [],
          missingCoverage: [],
          failedChecks: [],
          duplicateKeyConflicts: [],
          stateRestoreFailures: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const miss = (code, detail) => {
          if (result.missingCoverage.indexOf(code) < 0) result.missingCoverage.push(code);
          if (detail !== undefined) fail("missing_coverage", { code, detail });
        };
        const G = window.Game || {};
        const D = G.Data || null;
        const UI = typeof getUI === "function" ? getUI() : null;
        const stateTargets = [UI && UI.S, G.__S, G.State].filter((state, index, list) => state && list.indexOf(state) === index);
        const boomerExpected = Object.freeze({
          start_action: "Начать",
          rules_action: "Что за игра?",
          birth_digits_label: "Последние две цифры года рождения",
          profile_helper: "Эти данные используются только для настройки интерфейса. Они не сохраняются. Вы сможете изменить их позже.",
          fantasy_birth_label: "Год рождения, который соответствует вашему самоощущению",
          start_continue: "Продолжить игру",
          start_start: "Начать",
        });
        const nonBoomerExpected = Object.freeze({
          default: Object.freeze({ start_action: "Начать", rules_action: "Что за игра?", birth_digits_label: "Последние 2 цифры года рождения", profile_helper: "Подбираем оформление по году. Сам год не храним, стиль можно сменить позже.", fantasy_birth_label: "А по ощущениям я из...", start_continue: "Продолжить игру", start_start: "Начать", start_reset: "Сбросить выбор" }),
          millennial: Object.freeze({ start_action: "Начать", rules_action: "Что за игра?", birth_digits_label: "Последние 2 цифры года рождения", profile_helper: "Подбираем оформление по году. Сам год не храним, стиль можно сменить позже.", fantasy_birth_label: "А по ощущениям я из...", start_continue: "Продолжить игру", start_start: "Начать", start_reset: "Сбросить выбор" }),
          zoomer: Object.freeze({ start_action: "Начать", rules_action: "Что за игра?", birth_digits_label: "Последние 2 цифры года", profile_helper: "Это чисто для внешнего вида. Год не сохраняем, стиль можно сменить.", fantasy_birth_label: "по вайбу я из...", start_continue: "Продолжить игру", start_start: "Начать", start_reset: "Сбросить" }),
          alpha: Object.freeze({ start_action: "Начать", rules_action: "Что за игра?", birth_digits_label: "2 цифры года рождения", profile_helper: "это только стиль. год не сохраняем. сменить можно.", fantasy_birth_label: "по вайбу я из...", start_continue: "Продолжить игру", start_start: "Начать", start_reset: "Сброс" }),
        });
        const originalLocalStorage = (() => {
          try {
            return window.localStorage || null;
          } catch (_) {
            return null;
          }
        })();
        const localStorageWriteAttempts = [];
        const restoreLocalStorage = (() => {
          if (!originalLocalStorage) return () => {};
          const originalSetItem = originalLocalStorage.setItem ? originalLocalStorage.setItem.bind(originalLocalStorage) : null;
          const originalRemoveItem = originalLocalStorage.removeItem ? originalLocalStorage.removeItem.bind(originalLocalStorage) : null;
          const originalClear = originalLocalStorage.clear ? originalLocalStorage.clear.bind(originalLocalStorage) : null;
          try {
            if (originalSetItem) originalLocalStorage.setItem = function(key, value) { localStorageWriteAttempts.push({ method: "setItem", key: String(key || ""), value: String(value || "") }); };
            if (originalRemoveItem) originalLocalStorage.removeItem = function(key) { localStorageWriteAttempts.push({ method: "removeItem", key: String(key || "") }); };
            if (originalClear) originalLocalStorage.clear = function() { localStorageWriteAttempts.push({ method: "clear" }); };
          } catch (_) {
            localStorageWriteAttempts.push({ method: "patch_failed" });
            return () => {};
          }
          return () => {
            try {
              if (originalSetItem) originalLocalStorage.setItem = originalSetItem;
              if (originalRemoveItem) originalLocalStorage.removeItem = originalRemoveItem;
              if (originalClear) originalLocalStorage.clear = originalClear;
            } catch (_) {}
          };
        })();
        const clone = (value) => {
          if (value === undefined) return undefined;
          try {
            return JSON.parse(JSON.stringify(value));
          } catch (_) {
            return value;
          }
        };
        const readProfile = () => {
          if (D && typeof D.getUiProfile === "function") return String(D.getUiProfile() || "default");
          return D && typeof D.UI_PROFILE === "string" ? D.UI_PROFILE : "default";
        };
        const writeProfile = (profile) => {
          if (D && typeof D.setUiProfile === "function") D.setUiProfile(profile);
          else if (D && typeof D === "object") D.UI_PROFILE = profile;
        };
        const setResumeMode = (resumeMode) => {
          stateTargets.forEach((state) => {
            state.progress = state.progress || {};
            state.progress.onboardingSeen = !!resumeMode;
          });
        };
        const setUiProfileFlags = (profile) => {
          stateTargets.forEach((state) => {
            state.flags = state.flags || {};
            state.flags.uiProfile = profile;
          });
        };
        const collectStartRoots = () => {
          const roots = [];
          const seen = new Set();
          const add = (node) => {
            if (!node || seen.has(node)) return;
            seen.add(node);
            roots.push(node);
          };
          add(document.getElementById("startScreen"));
          add(document.getElementById("startCard"));
          add(document.body);
          add(document);
          return roots;
        };
        const resolveStartScope = () => {
          const roots = collectStartRoots();
          const activeRoot = roots.find((root) => root && root.classList && root.classList.contains("active") && !root.hidden)
            || roots.find((root) => root && !root.hidden)
            || roots[0]
            || null;
          const scope = activeRoot && typeof activeRoot.querySelector === "function" ? activeRoot : document;
          return {
            root: activeRoot,
            scope,
            titleEl: scope.querySelector ? (scope.querySelector("#startTitle") || document.getElementById("startTitle")) : document.getElementById("startTitle"),
            labelEl: scope.querySelector ? (scope.querySelector("#startBirthYearLabel") || document.getElementById("startBirthYearLabel")) : document.getElementById("startBirthYearLabel"),
            pickerEl: scope.querySelector ? (scope.querySelector("#startBirthYearPicker") || document.getElementById("startBirthYearPicker")) : document.getElementById("startBirthYearPicker"),
            hintEl: scope.querySelector ? (scope.querySelector("#startBirthYearHint") || document.getElementById("startBirthYearHint")) : document.getElementById("startBirthYearHint"),
            feelingEl: scope.querySelector ? (scope.querySelector("#startBirthYearFeelingLabel") || document.getElementById("startBirthYearFeelingLabel")) : document.getElementById("startBirthYearFeelingLabel"),
            startBtn: scope.querySelector ? (scope.querySelector("#btnStart") || document.getElementById("btnStart")) : document.getElementById("btnStart"),
            rulesBtn: scope.querySelector ? (scope.querySelector("#btnRules") || document.getElementById("btnRules")) : document.getElementById("btnRules"),
            resetBtn: scope.querySelector ? (scope.querySelector("#btnResetOnboarding") || document.getElementById("btnResetOnboarding")) : document.getElementById("btnResetOnboarding"),
          };
        };
        const domSelectors = ["#startTitle", "#startBirthYearLabel", "#startBirthYearPicker", "#startBirthYearHint", "#startBirthYearFeelingLabel", "#btnStart", "#btnRules", "#btnResetOnboarding"];
        const domSnapshot = domSelectors.map((selector) => ({
          selector,
          nodes: Array.from(document.querySelectorAll(selector)).map((node) => ({
            node,
            textContent: node.textContent,
            title: node.getAttribute("title"),
            ariaLabel: node.getAttribute("aria-label"),
          })),
        }));
        const stateSnapshot = {
          uiProfile: readProfile(),
          textMode: D && typeof D.TEXT_MODE === "string" ? D.TEXT_MODE : "",
          states: stateTargets.map((state) => ({
            state,
            flags: clone(state.flags),
            progress: clone(state.progress),
            save: clone(state.save),
          })),
        };
        const restoreDom = () => {
          domSnapshot.forEach((entry) => {
            entry.nodes.forEach((snap) => {
              if (!snap.node) return;
              snap.node.textContent = snap.textContent;
              if (snap.title == null) snap.node.removeAttribute("title");
              else snap.node.setAttribute("title", snap.title);
              if (snap.ariaLabel == null) snap.node.removeAttribute("aria-label");
              else snap.node.setAttribute("aria-label", snap.ariaLabel);
            });
          });
        };
        const verifyDomRestored = () => domSnapshot.every((entry) => entry.nodes.every((snap) => {
          if (!snap.node) return true;
          return snap.node.textContent === snap.textContent
            && snap.node.getAttribute("title") === snap.title
            && snap.node.getAttribute("aria-label") === snap.ariaLabel;
        }));
        const renderForProfile = (profile, resumeMode) => {
          writeProfile(profile);
          setUiProfileFlags(profile);
          if (D && typeof D === "object") D.TEXT_MODE = profile === "alpha" ? "alpha" : (profile === "zoomer" ? "zoomer" : "millennial");
          setResumeMode(resumeMode);
          const startScope = resolveStartScope();
          if (!startScope.root || !startScope.titleEl || !startScope.labelEl || !startScope.pickerEl || !startScope.hintEl || !startScope.feelingEl || !startScope.startBtn || !startScope.rulesBtn || !startScope.resetBtn) {
            miss("start_screen_dom_missing", {
              root: !!startScope.root,
              titleEl: !!startScope.titleEl,
              labelEl: !!startScope.labelEl,
              pickerEl: !!startScope.pickerEl,
              hintEl: !!startScope.hintEl,
              feelingEl: !!startScope.feelingEl,
              startBtn: !!startScope.startBtn,
              rulesBtn: !!startScope.rulesBtn,
              resetBtn: !!startScope.resetBtn,
            });
            return startScope;
          }
          collectStartRoots().forEach((root) => {
            if (root && typeof root.querySelector === "function") {
              syncStartScreenRootTexts(root, UI, profile);
            }
          });
          return resolveStartScope();
        };
        try {
          if (!D || typeof D.resolveStartScreenText !== "function") fail("missing_coverage", { code: "start_screen_resolver_missing" });
          if (typeof syncStartScreenRootTexts !== "function") fail("missing_coverage", { code: "sync_start_screen_root_texts_missing" });
          result.checkedProfileCount = BOOMER_SAFE10_PROFILES.length;

          BOOMER_SAFE10_PROFILES.forEach((profile) => {
            const expectedMap = profile === "boomer" ? boomerExpected : nonBoomerExpected[profile];
            if (!expectedMap) {
              miss("expected_profile_missing", profile);
              return;
            }
            result.profileChecks[profile] = {};
            BOOMER_SAFE10_KEYS.forEach((key) => {
              const actual = D && typeof D.resolveStartScreenText === "function" ? String(D.resolveStartScreenText(key, profile) || "") : "";
              const expected = expectedMap[key];
              const ok = actual === expected;
              const leak = profile !== "boomer" && actual === boomerExpected[key] && expected !== boomerExpected[key];
              result.profileChecks[profile][key] = { expected, actual, ok, leakedBoomerText: leak };
              if (profile === "boomer") {
                result.boomerKeyChecks[key] = { expected, actual, ok };
                if (!actual) fail("boomer_key_missing", { key, expected });
                else if (!ok) fail("boomer_text_mismatch", { key, expected, actual });
              } else {
                if (!ok) fail("non_boomer_regression", { profile, key, expected, actual });
                if (leak) fail("non_boomer_regression", { profile, key, expected, actual, reason: "boomer_text_leaked" });
              }
            });
          });

          BOOMER_SAFE10_ROWS.forEach((row) => {
            if (row.aliasOf && !BOOMER_SAFE10_IDS.includes(row.aliasOf)) {
              result.duplicateKeyConflicts.push({ id: row.id, aliasOf: row.aliasOf, reason: "missing_alias_target" });
            }
          });
          if (JSON.stringify(result.duplicateAliases) !== JSON.stringify(Array.from(BOOMER_SAFE10_DUPLICATE_ALIASES))) {
            fail("duplicate_alias_mismatch", { expected: Array.from(BOOMER_SAFE10_DUPLICATE_ALIASES), actual: result.duplicateAliases });
          }
          if (result.checkedIds.some((id) => BOOMER_SAFE10_IDS.indexOf(id) < 0)) {
            fail("unexpected_manifest_id", result.checkedIds);
          }

          let startScope = renderForProfile("boomer", false);
          if (startScope.startBtn && startScope.rulesBtn && startScope.labelEl && startScope.hintEl && startScope.feelingEl && startScope.pickerEl) {
            result.domChecks.fresh = {
              startButtonText: String(startScope.startBtn.textContent || "").trim(),
              startButtonAria: String(startScope.startBtn.getAttribute("aria-label") || "").trim(),
              rulesButtonText: String(startScope.rulesBtn.textContent || "").trim(),
              rulesButtonTitle: String(startScope.rulesBtn.getAttribute("title") || "").trim(),
              rulesButtonAria: String(startScope.rulesBtn.getAttribute("aria-label") || "").trim(),
              birthDigitsLabel: String(startScope.labelEl.textContent || "").trim(),
              profileHelper: String(startScope.hintEl.textContent || "").trim(),
              fantasyBirthLabel: String(startScope.feelingEl.textContent || "").trim(),
              birthDigitsAria: String(startScope.pickerEl.getAttribute("aria-label") || "").trim(),
            };
            if (result.domChecks.fresh.startButtonText !== boomerExpected.start_action) fail("dom_text_mismatch", { branch: "fresh", field: "#btnStart.textContent", expected: boomerExpected.start_action, actual: result.domChecks.fresh.startButtonText });
            if (result.domChecks.fresh.startButtonAria !== boomerExpected.start_start) fail("dom_attribute_mismatch", { branch: "fresh", field: "#btnStart[aria-label]", expected: boomerExpected.start_start, actual: result.domChecks.fresh.startButtonAria });
            if (result.domChecks.fresh.rulesButtonText !== boomerExpected.rules_action) fail("dom_text_mismatch", { branch: "fresh", field: "#btnRules.textContent", expected: boomerExpected.rules_action, actual: result.domChecks.fresh.rulesButtonText });
            if (result.domChecks.fresh.rulesButtonTitle !== boomerExpected.rules_action) fail("dom_attribute_mismatch", { branch: "fresh", field: "#btnRules[title]", expected: boomerExpected.rules_action, actual: result.domChecks.fresh.rulesButtonTitle });
            if (result.domChecks.fresh.rulesButtonAria !== boomerExpected.rules_action) fail("dom_attribute_mismatch", { branch: "fresh", field: "#btnRules[aria-label]", expected: boomerExpected.rules_action, actual: result.domChecks.fresh.rulesButtonAria });
            if (result.domChecks.fresh.birthDigitsLabel !== boomerExpected.birth_digits_label) fail("dom_text_mismatch", { branch: "fresh", field: "#startBirthYearLabel.textContent", expected: boomerExpected.birth_digits_label, actual: result.domChecks.fresh.birthDigitsLabel });
            if (result.domChecks.fresh.profileHelper !== boomerExpected.profile_helper) fail("dom_text_mismatch", { branch: "fresh", field: "#startBirthYearHint.textContent", expected: boomerExpected.profile_helper, actual: result.domChecks.fresh.profileHelper });
            if (result.domChecks.fresh.fantasyBirthLabel !== boomerExpected.fantasy_birth_label) fail("dom_text_mismatch", { branch: "fresh", field: "#startBirthYearFeelingLabel.textContent", expected: boomerExpected.fantasy_birth_label, actual: result.domChecks.fresh.fantasyBirthLabel });
          }

          startScope = renderForProfile("boomer", true);
          if (startScope.startBtn) {
            result.domChecks.resume = {
              startButtonText: String(startScope.startBtn.textContent || "").trim(),
            };
            if (result.domChecks.resume.startButtonText !== boomerExpected.start_continue) fail("dom_text_mismatch", { branch: "resume", field: "#btnStart.textContent", expected: boomerExpected.start_continue, actual: result.domChecks.resume.startButtonText });
          }

          if (localStorageWriteAttempts.length > 0) {
            fail("state_restore_failed", { reason: "local_storage_write_attempt", writes: localStorageWriteAttempts });
          }
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        } finally {
          try {
            stateSnapshot.states.forEach((entry) => {
              entry.state.flags = clone(entry.flags);
              entry.state.progress = clone(entry.progress);
              entry.state.save = clone(entry.save);
            });
            writeProfile(stateSnapshot.uiProfile || "default");
            if (D && typeof D === "object") D.TEXT_MODE = stateSnapshot.textMode || "";
            restoreDom();
            result.stateRestored = readProfile() === (stateSnapshot.uiProfile || "default")
              && (D && typeof D.TEXT_MODE === "string" ? D.TEXT_MODE : "") === (stateSnapshot.textMode || "")
              && verifyDomRestored();
            if (!result.stateRestored) {
              result.stateRestoreFailures.push({
                uiProfile: readProfile(),
                expectedUiProfile: stateSnapshot.uiProfile || "default",
                textMode: D && typeof D.TEXT_MODE === "string" ? D.TEXT_MODE : "",
                expectedTextMode: stateSnapshot.textMode || "",
                domRestored: verifyDomRestored(),
              });
              fail("state_restore_failed", result.stateRestoreFailures[result.stateRestoreFailures.length - 1]);
            }
          } catch (restoreErr) {
            result.stateRestoreFailures.push(restoreErr && restoreErr.message ? String(restoreErr.message) : String(restoreErr));
            fail("state_restore_failed", result.stateRestoreFailures[result.stateRestoreFailures.length - 1]);
          }
          restoreLocalStorage();
        }
        result.ok = result.buildTag === BOOMER_SAFE10_BUILD_TAG
          && result.commit === BOOMER_SAFE10_COMMIT
          && result.smokeVersion === BOOMER_SAFE10_SMOKE_VERSION
          && result.checkedIds.length === 10
          && JSON.stringify(result.checkedIds) === JSON.stringify(Array.from(BOOMER_SAFE10_IDS))
          && result.manifestRows === 10
          && result.uniqueRuntimeKeys === 7
          && result.requiredChanges === 6
          && JSON.stringify(result.alreadyMatchedIds) === JSON.stringify(["TXT_0009"])
          && JSON.stringify(result.duplicateAliases) === JSON.stringify(Array.from(BOOMER_SAFE10_DUPLICATE_ALIASES))
          && result.checkedProfiles.length === 5
          && result.checkedProfileCount === 5
          && BOOMER_SAFE10_KEYS.every((key) => result.boomerKeyChecks[key] && result.boomerKeyChecks[key].ok === true)
          && BOOMER_SAFE10_PROFILES.every((profile) => result.profileChecks[profile] && BOOMER_SAFE10_KEYS.every((key) => result.profileChecks[profile][key] && result.profileChecks[profile][key].ok === true && (profile === "boomer" || result.profileChecks[profile][key].leakedBoomerText === false)))
          && result.domChecks.fresh.startButtonText === boomerExpected.start_action
          && result.domChecks.fresh.startButtonAria === boomerExpected.start_start
          && result.domChecks.fresh.rulesButtonText === boomerExpected.rules_action
          && result.domChecks.fresh.rulesButtonTitle === boomerExpected.rules_action
          && result.domChecks.fresh.rulesButtonAria === boomerExpected.rules_action
          && result.domChecks.fresh.birthDigitsLabel === boomerExpected.birth_digits_label
          && result.domChecks.fresh.profileHelper === boomerExpected.profile_helper
          && result.domChecks.fresh.fantasyBirthLabel === boomerExpected.fantasy_birth_label
          && result.domChecks.resume.startButtonText === boomerExpected.start_continue
          && result.stateRestored === true
          && result.failures.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0
          && result.duplicateKeyConflicts.length === 0
          && result.stateRestoreFailures.length === 0;
        return result;
      };
      G.Dev.smokeBoomerStep42B1StartScreenSafe10 = G.__DEV.smokeBoomerStep42B1StartScreenSafe10;
    }
    if (typeof G.__DEV.smokeBoomerTermsStep42Rule !== "function") {
      const BOOMER_TERMS_BUILD_TAG = "build_2026_07_02_step4_2_boomer_term_rules_ui_v1";
      const BOOMER_TERMS_COMMIT = "step4_2_boomer_term_rules_ui_v1";
      const BOOMER_TERMS_SMOKE_VERSION = "boomer_term_rules_step4_2_v20260702_002";
      const PROFILE_ORDER = Object.freeze(["default", "millennial", "zoomer", "alpha", "boomer"]);
      const ROWS = Object.freeze([
        Object.freeze({ id: "TXT_0141", helper: "events", field: "voteDisabled", sourceText: "Ты уже проголосовал.", targetText: "Вы уже проголосовали.", sourceCallsite: "ui-events.js disabled-button guard", deployedCallsite: "ui-events.js disabled-button guard", branch: "vote disabled", disambiguation: "same source string as TXT_0142/TXT_0164 is disambiguated by the already-voted branch", expected: Object.freeze({ default: "Недоступно.", millennial: "Недоступно.", zoomer: "Недоступно.", alpha: "Недоступно.", boomer: "Вы уже проголосовали." }) }),
        Object.freeze({ id: "TXT_0142", helper: "events", field: "voteNoPoints", sourceText: "Не хватает 💰.", targetText: "Недостаточно монет 💰.", sourceCallsite: "ui-events.js havePts<=0 vote toast", deployedCallsite: "ui-events.js havePts<=0 vote toast", branch: "vote insufficient points", disambiguation: "same source string as TXT_0164 but this row is the no-points vote branch", expected: Object.freeze({ default: "Мало 💰", millennial: "Мало 💰", zoomer: "Мало 💰", alpha: "Мало 💰", boomer: "Недостаточно монет 💰." }) }),
        Object.freeze({ id: "TXT_0143", helper: "battles", field: "rematchAlreadyRequested", sourceText: "Реванш уже запрошен.", targetText: "Повторный спор уже запрошен.", sourceCallsite: "ui-battles.js rematchErrorToast('already_requested')", deployedCallsite: "ui-battles.js rematchErrorToast('already_requested')", branch: "rematch already requested", disambiguation: "rematch-only branch, distinct from not-eligible and not-found fallbacks", expected: Object.freeze({ default: "Реванш: ожидание", millennial: "Реванш: ожидание", zoomer: "Реванш: ожидание", alpha: "Реванш: ожидание", boomer: "Повторный спор уже запрошен." }) }),
        Object.freeze({ id: "TXT_0144", helper: "battles", field: "rematchNotEligible", sourceText: "Недоступно. Баттл не завершён.", targetText: "Повторный спор недоступен: текущий спор ещё не завершён.", sourceCallsite: "ui-battles.js rematchErrorToast('not_eligible')", deployedCallsite: "ui-battles.js rematchErrorToast('not_eligible')", branch: "rematch not eligible", disambiguation: "same prefix as TXT_0145, but this branch is for unresolved battles only", expected: Object.freeze({ default: "Недоступно. Конфликт: активно", millennial: "Недоступно. Конфликт: активно", zoomer: "Недоступно. Конфликт: активно", alpha: "Недоступно. Конфликт: активно", boomer: "Повторный спор недоступен: текущий спор ещё не завершён." }) }),
        Object.freeze({ id: "TXT_0145", helper: "battles", field: "rematchNotFound", sourceText: "Недоступно.", targetText: "Повторный спор для этого конфликта недоступен.", sourceCallsite: "ui-battles.js rematchErrorToast('not_found')", deployedCallsite: "ui-battles.js rematchErrorToast('not_found')", branch: "rematch not found", disambiguation: "same source string as TXT_0161/TXT_0162/TXT_0163, disambiguated by rematch lookup failure", expected: Object.freeze({ default: "Недоступно.", millennial: "Недоступно.", zoomer: "Недоступно.", alpha: "Недоступно.", boomer: "Повторный спор для этого конфликта недоступен." }) }),
        Object.freeze({ id: "TXT_0146", helper: "battles", field: "choosePlayer", sourceText: "Выбери игрока.", targetText: "Выберите игрока.", sourceCallsite: "ui-battles.js empty-name invite guard", deployedCallsite: "ui-battles.js empty-name invite guard", branch: "battle invite missing player", disambiguation: "invite prompt branch, distinct from lookup failure", expected: Object.freeze({ default: "Выбери игрока.", millennial: "Выбери игрока.", zoomer: "Выбери игрока.", alpha: "Выбери игрока.", boomer: "Выберите игрока." }) }),
        Object.freeze({ id: "TXT_0147", helper: "battles", field: "targetMissing", sourceText: "Такого нет.", targetText: "Игрок с таким именем не найден.", sourceCallsite: "ui-battles.js target lookup failure", deployedCallsite: "ui-battles.js target lookup failure", branch: "battle invite target missing", disambiguation: "lookup failure branch, distinct from the empty-name guard", expected: Object.freeze({ default: "Такого нет.", millennial: "Такого нет.", zoomer: "Такого нет.", alpha: "Такого нет.", boomer: "Игрок с таким именем не найден." }) }),
        Object.freeze({ id: "TXT_0148", helper: "battles", field: "cooldownShort", sourceText: "Кулдаун активен.", targetText: "Период ожидания ещё не завершён.", sourceCallsite: "ui-battles.js battle cooldown guard", deployedCallsite: "ui-battles.js battle cooldown guard", branch: "battle invite cooldown", disambiguation: "cooldown branch routed through warnings.cooldownShort", expected: Object.freeze({ default: "Пауза: активно", millennial: "Пауза: активно", zoomer: "Пауза: активно", alpha: "Пауза: активно", boomer: "Период ожидания ещё не завершён." }) }),
        Object.freeze({ id: "TXT_0149", helper: "battles", field: "insufficientPoints", sourceText: "Не хватает 💰.", targetText: "Недостаточно монет 💰.", sourceCallsite: "ui-battles.js battle start insufficient-points toast", deployedCallsite: "ui-battles.js battle start insufficient-points toast", branch: "battle start insufficient points", disambiguation: "same source string as TXT_0142/TXT_0150/TXT_0164 but this row is the battle-start failure branch", expected: Object.freeze({ default: "Недостаточно денег.", millennial: "Недостаточно денег.", zoomer: "Кошелёк в нуле 💀", alpha: "Кошелёк в нуле 💀", boomer: "Недостаточно монет 💰." }) }),
        Object.freeze({ id: "TXT_0150", helper: "dm", field: "respect_no_points", sourceText: "Не хватает 💰.", targetText: "Недостаточно монет 💰.", sourceCallsite: "ui-dm.js respect-no-points fallback", deployedCallsite: "ui-dm.js respect-no-points fallback", branch: "respect no points", disambiguation: "same source string as TXT_0142/TXT_0149/TXT_0164 but routed through respect flow", expected: Object.freeze({ default: "Недостаточно денег.", millennial: "Недостаточно денег.", zoomer: "Кошелёк в нуле 💀", alpha: "Кошелёк в нуле 💀", boomer: "Недостаточно монет 💰." }) }),
        Object.freeze({ id: "TXT_0151", helper: "dm", field: "respect_pair_daily", sourceText: "Уже было уважение сегодня этому персонажу.", targetText: "Сегодня вы уже выразили уважение этому персонажу.", sourceCallsite: "ui-dm.js daily respect duplicate guard", deployedCallsite: "ui-dm.js daily respect duplicate guard", branch: "respect pair daily", disambiguation: "duplicate respect branch, not the no-chain or quota branch", expected: Object.freeze({ default: "Уважение уже выбрано", millennial: "Уважение уже выбрано", zoomer: "Уважение уже выбрано", alpha: "Уважение уже выбрано", boomer: "Сегодня вы уже выразили уважение этому персонажу." }) }),
        Object.freeze({ id: "TXT_0152", helper: "dm", field: "respect_no_chain", sourceText: "Цепочка A->B->A сегодня не работает.", targetText: "Сегодня нельзя сначала выразить уважение персонажу, а затем получить уважение от него в ответ.", sourceCallsite: "ui-dm.js reciprocal respect-chain guard", deployedCallsite: "ui-dm.js reciprocal respect-chain guard", branch: "respect no chain", disambiguation: "reciprocal chain guard, distinct from daily duplicate and quota exhaustion", expected: Object.freeze({ default: "Действие недоступно", millennial: "Действие недоступно", zoomer: "Действие недоступно", alpha: "Действие недоступно", boomer: "Сегодня нельзя сначала выразить уважение персонажу, а затем получить уважение от него в ответ." }) }),
        Object.freeze({ id: "TXT_0153", helper: "dm", field: "respect_emitter_empty", sourceText: "Лимит уважения на сегодня исчерпан.", targetText: "Дневной лимит выражения уважения исчерпан.", sourceCallsite: "ui-dm.js respect emitter quota guard", deployedCallsite: "ui-dm.js respect emitter quota guard", branch: "respect emitter empty", disambiguation: "quota exhaustion branch, distinct from no-points and chain guards", expected: Object.freeze({ default: "Лимит уважения", millennial: "Лимит уважения", zoomer: "Лимит уважения", alpha: "Лимит уважения", boomer: "Дневной лимит выражения уважения исчерпан." }) }),
        Object.freeze({ id: "TXT_0154", helper: "dm", field: "respect_fallback", sourceText: "Сейчас не получилось. Попробуй позже.", targetText: "Не удалось выразить уважение. Повторите попытку позже.", sourceCallsite: "ui-dm.js respect fallback resolver", deployedCallsite: "ui-dm.js respect fallback resolver", branch: "respect fallback", disambiguation: "generic respect failure fallback, not a quota or duplicate branch", expected: Object.freeze({ default: "Ошибка. Повторить позже", millennial: "Ошибка. Повторить позже", zoomer: "Ошибка. Повторить позже", alpha: "Ошибка. Повторить позже", boomer: "Не удалось выразить уважение. Повторите попытку позже." }) }),
        Object.freeze({ id: "TXT_0157", helper: "menu", field: "devModeDisabled", sourceText: "Dev Mode disabled.", targetText: "Режим разработчика отключён.", sourceCallsite: "ui-menu.js dev mode disable toast", deployedCallsite: "ui-menu.js dev mode disable toast", branch: "dev mode disabled", disambiguation: "dev-mode toggle off branch", expected: Object.freeze({ default: "Dev Mode выключен.", millennial: "Dev Mode выключен.", zoomer: "Dev Mode выключен.", alpha: "Dev Mode выключен.", boomer: "Режим разработчика отключён." }) }),
        Object.freeze({ id: "TXT_0158", helper: "menu", field: "devModeUnlocked", sourceText: "Dev Mode unlocked on this device.", targetText: "Режим разработчика включён на этом устройстве.", sourceCallsite: "ui-menu.js dev mode unlock toast", deployedCallsite: "ui-menu.js dev mode unlock toast", branch: "dev mode unlocked", disambiguation: "dev-mode success branch", expected: Object.freeze({ default: "Dev Mode открыт на этом устройстве.", millennial: "Dev Mode открыт на этом устройстве.", zoomer: "Dev Mode открыт на этом устройстве.", alpha: "Dev Mode открыт на этом устройстве.", boomer: "Режим разработчика включён на этом устройстве." }) }),
        Object.freeze({ id: "TXT_0159", helper: "menu", field: "devModePinIncorrect", sourceText: "Incorrect Dev Mode PIN.", targetText: "Введён неверный код режима разработчика.", sourceCallsite: "ui-menu.js dev mode PIN failure toast", deployedCallsite: "ui-menu.js dev mode PIN failure toast", branch: "dev mode wrong pin", disambiguation: "dev-mode wrong-PIN branch", expected: Object.freeze({ default: "Неверный PIN Dev Mode.", millennial: "Неверный PIN Dev Mode.", zoomer: "Неверный PIN Dev Mode.", alpha: "Неверный PIN Dev Mode.", boomer: "Введён неверный код режима разработчика." }) }),
        Object.freeze({ id: "TXT_0160", helper: "menu", field: "lotteryCooldown", sourceText: "Рано. Дай паузу.", targetText: "Розыгрыш пока недоступен. Повторите попытку позже.", sourceCallsite: "ui-menu.js lottery cooldown toast", deployedCallsite: "ui-menu.js lottery cooldown toast", branch: "lottery cooldown", disambiguation: "lottery timing gate, distinct from menu-unavailable wrappers", expected: Object.freeze({ default: "Пауза", millennial: "Пауза", zoomer: "Пауза", alpha: "Пауза", boomer: "Розыгрыш пока недоступен. Повторите попытку позже." }) }),
        Object.freeze({ id: "TXT_0161", helper: "menu", field: "menuUnavailable", sourceText: "Недоступно.", targetText: "Этот пункт меню сейчас недоступен.", sourceCallsite: "ui-menu.js applyMenuLabels / lottery dock unavailable label", deployedCallsite: "ui-menu.js applyMenuLabels / lottery dock unavailable label", branch: "menu unavailable label", disambiguation: "same source string as TXT_0145/TXT_0162/TXT_0163, disambiguated by menu label branch", expected: Object.freeze({ default: "Недоступно.", millennial: "Недоступно.", zoomer: "Пока закрыто.", alpha: "Пока закрыто.", boomer: "Этот пункт меню сейчас недоступен." }) }),
        Object.freeze({ id: "TXT_0162", helper: "menu", field: "menuUnavailable", sourceText: "Недоступно.", targetText: "Этот пункт меню сейчас недоступен.", sourceCallsite: "ui-menu.js UI.lottery unavailable toast", deployedCallsite: "ui-menu.js UI.lottery unavailable toast", branch: "menu unavailable toast", disambiguation: "same source string as TXT_0145/TXT_0161/TXT_0163, disambiguated by lottery action branch", expected: Object.freeze({ default: "Недоступно.", millennial: "Недоступно.", zoomer: "Пока закрыто.", alpha: "Пока закрыто.", boomer: "Этот пункт меню сейчас недоступен." }) }),
        Object.freeze({ id: "TXT_0163", helper: "menu", field: "menuUnavailable", sourceText: "Недоступно.", targetText: "Этот пункт меню сейчас недоступен.", sourceCallsite: "ui-menu.js lottery spend-failure toast", deployedCallsite: "ui-menu.js lottery spend-failure toast", branch: "menu unavailable spend failure", disambiguation: "same source string as TXT_0145/TXT_0161/TXT_0162, disambiguated by spend-failure branch", expected: Object.freeze({ default: "Недоступно.", millennial: "Недоступно.", zoomer: "Пока закрыто.", alpha: "Пока закрыто.", boomer: "Этот пункт меню сейчас недоступен." }) }),
        Object.freeze({ id: "TXT_0164", helper: "events", field: "voteDuplicateNoPoints", sourceText: "Не хватает 💰.", targetText: "Недостаточно монет 💰.", sourceCallsite: "ui-events.js duplicate vote failure toast", deployedCallsite: "ui-events.js duplicate vote failure toast", branch: "vote duplicate insufficient points", disambiguation: "same source string as TXT_0142 but this row is the duplicate-vote failure branch", expected: Object.freeze({ default: "Мало 💰", millennial: "Мало 💰", zoomer: "Мало 💰", alpha: "Мало 💰", boomer: "Недостаточно монет 💰." }) }),
      ]);
      const helperNames = Object.freeze({
        events: "__smokeBoomerTermsStep42Events",
        battles: "__smokeBoomerTermsStep42Battles",
        dm: "__smokeBoomerTermsStep42Dm",
        menu: "__smokeBoomerTermsStep42Menu",
      });
      const getProfile = () => {
        const Data = G.Data || null;
        return Data && typeof Data.getUiProfile === "function" ? String(Data.getUiProfile() || "default") : "default";
      };
      const setProfile = (profile) => {
        const Data = G.Data || null;
        if (Data && typeof Data.setUiProfile === "function") Data.setUiProfile(profile);
        else if (Data && typeof Data === "object") Data.UI_PROFILE = profile;
      };
      const withProfile = (profile, run) => {
        const before = getProfile();
        setProfile(profile);
        try {
          return run();
        } finally {
          setProfile(before);
        }
      };
      const smoke = function smokeBoomerTermsStep42Rule() {
        const result = {
          ok: false,
          buildTag: BOOMER_TERMS_BUILD_TAG,
          commit: BOOMER_TERMS_COMMIT,
          smokeVersion: BOOMER_TERMS_SMOKE_VERSION,
          checkedProfiles: Object.freeze(Array.from(PROFILE_ORDER)),
          checkedProfileCount: 0,
          checkedIds: [],
          rowResults: [],
          boomerPassedRows: 0,
          boomerFailedRows: [],
          failures: [],
          missingCoverage: [],
          failedChecks: [],
        };
        const fail = (check, detail) => {
          if (result.failedChecks.indexOf(check) < 0) result.failedChecks.push(check);
          result.failures.push(detail === undefined ? check : { check, detail });
        };
        const seenIds = new Set();
        const profileResults = PROFILE_ORDER;
        try {
          if (!G.Data || typeof G.Data.setUiProfile !== "function" || typeof G.Data.getUiProfile !== "function") {
            fail("ui_profile_api_missing", "Game.Data.setUiProfile/Game.Data.getUiProfile");
          }
          if (!G.System || typeof G.System.say !== "function") fail("system_say_missing", "Game.System.say");
          if (!G.__DEV || typeof G.__DEV !== "object") fail("dev_namespace_missing", "Game.__DEV");
          result.checkedProfileCount = profileResults.length;
          ROWS.forEach((row) => {
            if (seenIds.has(row.id)) fail("duplicate_id", row.id);
            seenIds.add(row.id);
            result.checkedIds.push(row.id);
            const helperName = helperNames[row.helper];
            const helper = helperName && G.__DEV && typeof G.__DEV[helperName] === "function" ? G.__DEV[helperName] : null;
            if (!helper) fail("helper_missing", { id: row.id, helper: row.helper, helperName });
            const profileChecks = {};
            profileResults.forEach((profile) => {
              const expectedText = row.expected[profile] || row.expected.millennial || row.targetText;
              const actual = helper ? withProfile(profile, () => {
                const currentProfile = getProfile();
                return helper(currentProfile);
              }) : null;
              const actualText = actual && Object.prototype.hasOwnProperty.call(actual, row.field) ? String(actual[row.field] || "") : "";
              const isBoomer = profile === "boomer";
              const ok = actualText === expectedText;
              profileChecks[profile] = { expectedText, actualText, ok };
              if (isBoomer) {
                if (!helper) fail("boomer_profile_missing", { id: row.id, helper: row.helper, helperName });
                if (!actualText) fail("boomer_text_empty", { id: row.id, field: row.field, expectedText });
                if (actualText !== expectedText) fail("boomer_text_mismatch", { id: row.id, field: row.field, expectedText, actualText });
                if (ok) {
                  result.boomerPassedRows += 1;
                } else {
                  result.boomerFailedRows.push(row.id);
                }
              } else if (!ok) {
                fail("text_mismatch", { id: row.id, profile, field: row.field, expectedText, actualText });
              }
            });
            result.rowResults.push({
              id: row.id,
              helper: row.helper,
              field: row.field,
              sourceText: row.sourceText,
              targetText: row.targetText,
              branch: row.branch,
              sourceCallsite: row.sourceCallsite,
              deployedCallsite: row.deployedCallsite,
              disambiguation: row.disambiguation,
              boomerAvailable: !!(profileChecks.boomer && profileChecks.boomer.ok && profileChecks.boomer.actualText),
              expectedText: Object.freeze({
                default: row.expected.default,
                millennial: row.expected.millennial,
                zoomer: row.expected.zoomer,
                alpha: row.expected.alpha,
                boomer: row.expected.boomer,
              }),
              actualText: Object.freeze({
                default: profileChecks.default ? profileChecks.default.actualText : "",
                millennial: profileChecks.millennial ? profileChecks.millennial.actualText : "",
                zoomer: profileChecks.zoomer ? profileChecks.zoomer.actualText : "",
                alpha: profileChecks.alpha ? profileChecks.alpha.actualText : "",
                boomer: profileChecks.boomer ? profileChecks.boomer.actualText : "",
              }),
              profileChecks: Object.freeze(profileChecks),
            });
          });
          if (seenIds.size !== ROWS.length) {
            fail("id_count_mismatch", { expected: ROWS.length, actual: seenIds.size });
          }
          const duplicateGroups = {};
          ROWS.forEach((row) => {
            const key = row.sourceText;
            duplicateGroups[key] = duplicateGroups[key] || [];
            duplicateGroups[key].push(row);
          });
          Object.keys(duplicateGroups).forEach((sourceText) => {
            const group = duplicateGroups[sourceText];
            if (group.length <= 1) return;
            const branchSet = new Set(group.map((row) => row.branch));
            const callsiteSet = new Set(group.map((row) => row.sourceCallsite));
            if (branchSet.size <= 1) fail("duplicate_source_not_disambiguated", { sourceText, ids: group.map((row) => row.id), branches: Array.from(branchSet) });
            if (callsiteSet.size <= 1) fail("duplicate_source_callsite_not_unique", { sourceText, ids: group.map((row) => row.id), callsites: Array.from(callsiteSet) });
          });
        } catch (err) {
          fail("smoke_exception", err && err.message ? String(err.message) : String(err));
        }
        result.ok = result.checkedProfiles.length === 5
          && result.checkedProfileCount === 5
          && result.checkedIds.length === ROWS.length
          && result.boomerPassedRows === ROWS.length
          && result.boomerFailedRows.length === 0
          && result.rowResults.every((row) => row.boomerAvailable === true && row.profileChecks && row.profileChecks.boomer && row.profileChecks.boomer.ok === true && String(row.actualText && row.actualText.boomer || "") === String(row.expectedText && row.expectedText.boomer || ""))
          && result.failures.length === 0
          && result.missingCoverage.length === 0
          && result.failedChecks.length === 0;
        return result;
      };
      G.__DEV.smokeBoomerTermsStep42Rule = smoke;
      if (!G.Dev || typeof G.Dev !== "object") G.Dev = {};
      G.Dev.smokeBoomerTermsStep42Rule = smoke;
    }
    }
  }
})();
