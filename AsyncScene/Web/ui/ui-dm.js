//
//  ui-dm.js
//  AsyncScene
//
//  Created by Ray on 2025/12/17.
//


// ui-dm.js
window.Game = window.Game || {};
console.warn("UI_DM_V1_LOADED", { ts: Date.now() });
if (!Game.__DEV) Game.__DEV = {};
const systemSay = (kind, code, ctx) => (Game.System && typeof Game.System.say === "function") ? Game.System.say(kind, code, ctx) : "";
const t = (key, vars) => (Game.Data && typeof Game.Data.t === "function")
  ? Game.Data.t(key, vars)
  : String(key || "");
const resolveUiMode = () => {
  const Data = Game.Data || null;
  const profile = Data && typeof Data.getUiProfile === "function"
    ? Data.getUiProfile()
    : ((Data && Data.UI_PROFILE) || "");
  if (Data && typeof Data.resolveUiTextMode === "function") return Data.resolveUiTextMode(profile);
  const normalized = String(profile || "").trim().toLowerCase();
  return normalized === "boomer" ? "boomer" : ((normalized === "alpha" || normalized === "zoomer") ? "zoomer" : "millennial");
};
const DM_ACTION_PROFILE_KEYS = Object.freeze(["default", "millennial", "zoomer", "alpha", "boomer"]);
const DM_ACTION_PROFILE_SET = new Set(DM_ACTION_PROFILE_KEYS);
const resolveProfileCopy = (key, fallback, profile) => {
  const Data = Game.Data || null;
  if (Data && typeof Data.resolveProfileCopy === "function") {
    const resolved = Data.resolveProfileCopy(key, profile);
    if (resolved) return resolved;
  }
  return String(fallback || "");
};
const DM_REPORT_SURFACE_COPY_DEFAULT = Object.freeze({
  placeholder: "Ник бандита или токсика.",
  hint: "Сдай токсика, бандита или мафиози.",
});
const DM_REPORT_SURFACE_COPY = Object.freeze({
  default: DM_REPORT_SURFACE_COPY_DEFAULT,
  millennial: DM_REPORT_SURFACE_COPY_DEFAULT,
  zoomer: DM_REPORT_SURFACE_COPY_DEFAULT,
  alpha: DM_REPORT_SURFACE_COPY_DEFAULT,
  boomer: Object.freeze({
    placeholder: "Имя токсика, бандита или мафиози.",
    hint: "Сообщите о токсике, бандите или мафиози.",
  }),
});
const DM_REPORT_SUBMIT_LABELS = Object.freeze({
  idle: "Сдать",
  pending: "Проверяю...",
  cooldown: "Занят",
});
const DM_ACTION_LABEL_BASE = Object.freeze({
  "dm.battle": "баттл",
  "dm.respect": "Уважение",
  "dm.teach.toggle": "Передать",
  "dm.invite": "Позвать",
  "dm.like": "Лайк",
  "dm.p2p.give": "Передать 💰",
  "dm.p2p.request": "Попросить 💰",
  "dm.report.open": "Сдать",
  "dm.report.submit": DM_REPORT_SUBMIT_LABELS,
});
const DM_ACTION_LABEL_ALPHA = Object.freeze({
  ...DM_ACTION_LABEL_BASE,
  "dm.respect": "Уважение",
  "dm.teach.toggle": "Передать аргумент",
  "dm.invite": "Указать имя",
  "dm.like": "Поддержать ❤️",
  "dm.p2p.give": "Передать 💰",
  "dm.p2p.request": "Попросить 💰",
});
const DM_ACTION_LABEL_BOOMER = Object.freeze({
  ...DM_ACTION_LABEL_BASE,
  "dm.battle": "Конфликт",
  "dm.report.open": "Сообщить",
  "dm.report.submit": Object.freeze({
    ...DM_REPORT_SUBMIT_LABELS,
    idle: "Сообщить",
    pending: "Проверка...",
    cooldown: "Повторите позже",
  }),
});
const DM_ACTION_LABELS = Object.freeze({
  default: DM_ACTION_LABEL_BASE,
  millennial: DM_ACTION_LABEL_BASE,
  zoomer: DM_ACTION_LABEL_BASE,
  alpha: DM_ACTION_LABEL_ALPHA,
  boomer: DM_ACTION_LABEL_BOOMER,
});
const resolveDmProfile = (profile) => {
  const explicitProfile = String(profile == null ? "" : profile).trim().toLowerCase();
  if (DM_ACTION_PROFILE_SET.has(explicitProfile)) return explicitProfile;
  const Data = Game.Data || null;
  if (Data && typeof Data.getUiProfile === "function") {
    const rawGetterProfile = Data.getUiProfile();
    const getterProfile = String(rawGetterProfile == null ? "" : rawGetterProfile).trim().toLowerCase();
    if (DM_ACTION_PROFILE_SET.has(getterProfile)) return getterProfile;
  }
  if (Data) {
    const rawProfile = String(Data.UI_PROFILE == null ? "" : Data.UI_PROFILE).trim().toLowerCase();
    if (DM_ACTION_PROFILE_SET.has(rawProfile)) return rawProfile;
  }
  return "default";
};
const resolveDmReportSurfaceCopy = (profile) => {
  const profileKey = resolveDmProfile(profile);
  return DM_REPORT_SURFACE_COPY[profileKey] || DM_REPORT_SURFACE_COPY.default;
};
const resolveDmActionLabel = (actionId, profile, state) => {
  const actionKey = String(actionId == null ? "" : actionId).trim();
  const profileKey = resolveDmProfile(profile);
  const labels = DM_ACTION_LABELS[profileKey] || DM_ACTION_LABELS.default;
  if (actionKey === "dm.report.submit") {
    const submitLabels = labels["dm.report.submit"] || DM_REPORT_SUBMIT_LABELS;
    const stateKey = String(state == null ? "" : state).trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(submitLabels, stateKey) ? submitLabels[stateKey] : submitLabels.idle;
  }
  return Object.prototype.hasOwnProperty.call(labels, actionKey)
    ? labels[actionKey]
    : (Object.prototype.hasOwnProperty.call(DM_ACTION_LABEL_BASE, actionKey) ? DM_ACTION_LABEL_BASE[actionKey] : "");
};
const isBoomerUiMode = () => resolveUiMode() === "boomer";
if (!Game.__DEV) Game.__DEV = {};
Game.__DEV.__smokeBoomerTermsStep42Dm = function smokeBoomerTermsStep42Dm(profile) {
  const mode = String(profile || "").trim().toLowerCase() === "boomer" ? "boomer" : "millennial";
  return {
    respect_no_points: mode === "boomer" ? "Недостаточно 💰." : systemSay("errors", "insufficientPoints"),
    respect_pair_daily: mode === "boomer" ? "Сегодня вы уже выразили уважение этому персонажу." : "Уважение уже выбрано",
    respect_no_chain: mode === "boomer" ? "Сегодня нельзя сначала выразить уважение персонажу, а затем получить уважение от него в ответ." : "Действие недоступно",
    respect_emitter_empty: mode === "boomer" ? "Дневной лимит выражения уважения исчерпан." : "Лимит уважения",
    respect_fallback: mode === "boomer" ? "Не удалось выразить уважение. Повторите попытку позже." : "Ошибка. Повторить позже"
  };
};
Game.__DEV.__markers__ = Game.__DEV.__markers__ || {};
Game.__DEV.__markers__.uiDmLoaded = true;

const showRespectToast = (kind, text) => {
  if (!text) return;
  try {
    if (typeof UI !== "undefined" && UI && typeof UI.showStatToast === "function") {
      UI.showStatToast(kind, text);
    }
  } catch (_) {}
};

const emitDevToast = (text) => {
  if (!Game.__DEV) Game.__DEV = {};
  if (!Array.isArray(Game.__DEV.__toastTape__)) Game.__DEV.__toastTape__ = [];
  Game.__DEV.__toastCallCount__ = (Game.__DEV.__toastCallCount__ || 0) + 1;
  Game.__DEV.__toastTape__.push({ text: String(text || ""), ts: Date.now() });
};

const callDevToastProbe = (text) => {
  try {
    if (Game.__DEV && typeof Game.__DEV.__toastProbe__ === "function") {
      Game.__DEV.__toastProbe__(text);
      return;
    }
  } catch (_) {}
  emitDevToast(text);
};

const __uiRespectButtonVisible__ = (targetId) => {
  const meId = (Game.__S && Game.__S.me && Game.__S.me.id) ? Game.__S.me.id : "me";
  if (!targetId) return false;
  return String(targetId) !== String(meId);
};

const __uiRespectClick__ = (targetId, timestamp = Date.now()) => {
  const meId = (Game.__S && Game.__S.me && Game.__S.me.id) ? Game.__S.me.id : "me";
  if (!targetId || targetId === meId) return null;
  if (!Game.StateAPI || typeof Game.StateAPI.giveRespect !== "function") return null;
  const res = Game.StateAPI.giveRespect(meId, targetId, timestamp);
  if (!res) return null;
  if (res.ok) {
    const respectPaidText = systemSay("notifications", "respectPaid");
    const respectTargetRepText = systemSay("notifications", "respectTargetRep")
      || ((Game.System && typeof Game.System.profileText === "function")
        ? String(Game.System.profileText("respect_gained") || "").trim()
        : "");
    showRespectToast("points", respectPaidText);
    showRespectToast("rep", respectTargetRepText);
    callDevToastProbe(respectPaidText);
    callDevToastProbe(respectTargetRepText);
    try {
      if (Game.__DEV && typeof Game.__DEV.__toastTapePush__ === "function") {
        Game.__DEV.__toastTapePush__({ text: respectPaidText, ts: Date.now() });
        Game.__DEV.__toastTapePush__({ text: respectTargetRepText, ts: Date.now() });
      }
    } catch (_) {}
    return res;
  }
  const reasonText = resolveUiMode() === "boomer"
    ? ({
        respect_no_points: "Недостаточно 💰.",
        respect_pair_daily: "Сегодня вы уже выразили уважение этому персонажу.",
        respect_no_chain: "Сегодня нельзя сначала выразить уважение персонажу, а затем получить уважение от него в ответ.",
        respect_emitter_empty: "Дневной лимит выражения уважения исчерпан.",
      }[res.reason] || "Не удалось выразить уважение. Повторите попытку позже.")
    : ({
        respect_no_points: systemSay("errors", "insufficientPoints"),
        respect_pair_daily: "Уважение уже выбрано",
        respect_no_chain: "Действие недоступно",
        respect_emitter_empty: "Лимит уважения",
      }[res.reason] || "Ошибка. Повторить позже");
  showRespectToast("points", reasonText);
  callDevToastProbe(reasonText);
  return res;
};

if (!Game.__DEV) Game.__DEV = {};
Game.__DEV.__uiRespectClick__ = __uiRespectClick__;
Game.__DEV.__uiRespectButtonVisible__ = __uiRespectButtonVisible__;
Game.__DEV.__markers__ = Game.__DEV.__markers__ || {};
Game.__DEV.__markers__.uiRespectHooks = true;
console.warn("UI_RESPECT_HOOKS_READY", {
  ts: Date.now(),
  hasClick: !!Game.__DEV.__uiRespectClick__,
  hasVisible: !!Game.__DEV.__uiRespectButtonVisible__
});

(() => {
  const UI = Game.UI;
  const $ = UI.$;
  const escapeHtml = UI.escapeHtml;
  const renderMentions = (t, opts) => {
    if (UI.renderMentionsLocal) return UI.renderMentionsLocal(t, opts);
    return escapeHtml(t);
  };
  const getS = () => (Game.__S || UI.S);

  const requestAll = () => {
    try {
      if (UI && typeof UI.requestRenderAll === "function") return UI.requestRenderAll();
      if (UI && typeof UI.renderAll === "function") return UI.renderAll();
    } catch (_) {}
  };

  const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  function getPlayerByNameSafe(name){
    if (!name) return null;
    if (UI.getPlayerByName) return UI.getPlayerByName(name);
    return Object.values(getS().players || {}).find(p => p && p.name === name) || null;
  }

  function stop(ev){
    try { ev.preventDefault(); } catch(_) {}
    try { ev.stopPropagation(); } catch(_) {}
  }

  function getDmSize(){
    const S = getS();
    return (S.flags && S.flags.dmSize) || "medium";
  }

  function setDmSize(next){
    const S = getS();
    S.flags = S.flags || {};
    S.flags.dmSize = next;
    if (UI && typeof UI.setPanelSize === "function") {
      // If centralized panel sizing exists, use it.
      try { UI.setPanelSize("dm", next); } catch(_) {}
    }
  }

  function applyDmSizeClass(dmBlock, size){
    if (!dmBlock) return;

    // Prefer centralized helper if present
    if (UI && typeof UI.applyPanelSizeClasses === "function") {
      try { UI.applyPanelSizeClasses(dmBlock, "dm"); } catch(_) {}
      return;
    }

    dmBlock.classList.remove("panel--collapsed","panel--medium","panel--full");
    const s = (size === "collapsed" || size === "medium" || size === "max") ? size : "medium";
    const cls =
      s === "collapsed" ? "panel--collapsed" :
      s === "max" ? "panel--full" :
      "panel--medium";
    dmBlock.classList.add(cls);
  }

  function findDmHeader(dmBlock){
    if (!dmBlock) return null;
    return dmBlock.querySelector(".blockHeader") || null;
  }

  function ensureHeaderRight(headerEl){
    if (!headerEl) return null;
    let right = headerEl.querySelector(".righty");
    if (!right) {
      right = document.createElement("div");
      right.className = "righty";
      headerEl.appendChild(right);
    }
    return right;
  }

  function refreshDmHeader(){
    try {
      if (UI && typeof UI.renderDM === "function") UI.renderDM();
    } catch (_) {}
  }

  const RESERVED_SYSTEM_DM_IDS = new Set(["security_owner"]);

  function devInfluencePill(p) {
    if (!p || !UI || typeof UI.isDevBalanceEnabled !== "function" || !UI.isDevBalanceEnabled()) return "";
    return ` <span class="pill">[${escapeHtml(String(p.influence || 0))}]</span>`;
  }

  function isHiddenSystemDmId(rawId) {
    return RESERVED_SYSTEM_DM_IDS.has(String(rawId || ""))
      && (!UI || typeof UI.isDevBalanceEnabled !== "function" || !UI.isDevBalanceEnabled());
  }

  function isInteractiveDmThread(S, rawId) {
    if (!S || !S.dm) return false;
    const id = String(rawId || "");
    if (!id) return false;
    if (isHiddenSystemDmId(id)) return false;
    const logs = (S.dm.logs && Array.isArray(S.dm.logs[id])) ? S.dm.logs[id] : [];
    if (!logs.length) return true;
    for (const line of logs) {
      if (line && !line.isSystem) return true;
    }
    return false;
  }

  function getInteractiveDmThreadsCount(S) {
    if (!S || !S.dm || !Array.isArray(S.dm.openIds)) return 0;
    const seen = new Set();
    let count = 0;
    for (const rawId of S.dm.openIds) {
      const id = String(rawId || "");
      if (!id || seen.has(id)) continue;
      seen.add(id);
      if (isInteractiveDmThread(S, id)) count++;
    }
    return count;
  }

  function isStage715OlegDmRestricted(S, id) {
    const demo = Game && Game.Stage715Demo;
    return !!(demo
      && typeof demo.isOlegDmRestrictedThread === "function"
      && demo.isOlegDmRestrictedThread(id)
      && S
      && S.flags
      && S.flags.stage715OlegDmActive === true);
  }

  function getEscapeCostForRole(role){
    const D = (Game && Game.Data) ? Game.Data : null;
    const r = String(role || "").toLowerCase();

    // Prefer a function if it exists
    if (D && typeof D.escapeCostByRole === "function") {
      const v = D.escapeCostByRole(r);
      return Number.isFinite(v) ? (v | 0) : ((D && D.ESCAPE_COST && Number.isFinite(D.ESCAPE_COST.default)) ? (D.ESCAPE_COST.default | 0) : 1);
    }

    // Then a table (including default)
    if (D && D.ESCAPE_COST && typeof D.ESCAPE_COST === "object") {
      const v = D.ESCAPE_COST[r];
      if (Number.isFinite(v)) return (v | 0);
      if (Number.isFinite(D.ESCAPE_COST.default)) return (D.ESCAPE_COST.default | 0);
    }

    // Final fallback (only if Data is missing)
    return 1;
  }

  function dmPushLine(whoId, from, text, options={}) {
    const S = getS();
    const stickerId=options?.stickerId;
    const sticker=stickerId!==undefined;
    if(sticker&&(!Game.OrdinaryStickers?.canSendDm?.(whoId,S)||!Game.OrdinaryStickers.validId(stickerId)||
       from!==S.me?.name||text!==""))return;
    S.dm = S.dm || { logs:{} };
    // DM tabs: ensure state shape
    if (!Array.isArray(S.dm.openIds)) S.dm.openIds = [];
    if (!("activeId" in S.dm)) S.dm.activeId = null;
    if (!("unread" in S.dm)) S.dm.unread = {};
    S.dm.logs = S.dm.logs || {};
    S.dm.logs[whoId] = S.dm.logs[whoId] || [];
    S.dm.logs[whoId].push({ t: UI.nowHHMM(), from, text, ...(sticker?{stickerId}:{}) });
    if(sticker&&S.dm.logs[whoId].length>120)S.dm.logs[whoId].splice(0,S.dm.logs[whoId].length-120);
    // Keep thread available as a tab, but do NOT force-open here (caller decides).
    try {
      const id = String(whoId || "");
      if (id && !S.dm.openIds.includes(id)) S.dm.openIds.push(id);
      if (!S.dm.activeId) {
        S.dm.activeId = id || null;
        S.dm.withId = S.dm.activeId;
      }
    } catch (_) {}
    refreshDmHeader();
  }
  UI.dmPushLine = dmPushLine;

  // The only provenance source is the normal human DM input handler below.
  // Do not infer authorship from a display name or retroactively tag old rows.
  function boundOrdinaryDmTextOwner(S, peerId) {
    try {
      const peer = S?.players?.[peerId];
      return S === Game.__S && S.me?.id === "me" && peer?.id === peerId &&
        peer.npc === true && peer.role === "crowd" &&
        Game.OrdinaryStickers?.eligible?.(S) === true &&
        S.dm?.open === true && S.dm.trophyOpen !== true &&
        S.dm.activeId === peerId && S.dm.withId === peerId &&
        !!Game.OrdinaryHistory?.forState?.(S) &&
        typeof Game.OrdinaryWorld?.captureConfirmed === "function";
    } catch (_) { return false; }
  }
  function appendOrdinaryDmComposerText(peerId, text) {
    const S = getS(), own = boundOrdinaryDmTextOwner(S, peerId);
    const before = S.dm?.logs?.[peerId]?.length || 0;
    dmPushLine(peerId, S.me.name, text);
    if (!own) return;
    const rows = S.dm?.logs?.[peerId], row = rows?.at(-1);
    // Native append is synchronous and remains unchanged for all other callers.
    if (rows?.length !== before + 1 || row?.from !== S.me.name || row.text !== text ||
        !Game.Util?.safeId) return;
    const id = "ordinary-dm-own:" + Game.Util.safeId();
    if (id.length > 128 || Object.values(S.dm.logs).some(log => Array.isArray(log) && log.some(line => line?.id === id))) return;
    row.id = id;
    row.ownOrdinaryText = true;
    return row;
  }
  // Capture after the entire existing ordinary composer/reply action, never
  // from the generic append routine or an unproven old row. A failed/pending
  // checkpoint leaves the current visible send intact; no retry or toast.
  function captureOwnDmComposerText(peerId, row) {
    if (!row || findEditableOwnDmText(getS(), peerId, row.id) !== row) return;
    try { if(peerId!==Game.LightOnboardingState?.ID)Game.MiniOnboarding?.stage?.("privateChat"); } catch (_) {}
    try { Game.OrdinaryWorld.captureConfirmed(); } catch (_) {}
  }
  function findEditableOwnDmText(S, peerId, messageId) {
    if (!boundOrdinaryDmTextOwner(S, peerId) || typeof messageId !== "string") return null;
    const thread = S.dm.logs?.[peerId];
    if (!Array.isArray(thread)) return null;
    const matches = thread.filter(row => row?.id === messageId);
    if (matches.length !== 1 || !thread.slice(-120).includes(matches[0]) || Object.hasOwn(matches[0], "deleted")) return null;
    return Game.OrdinaryStickers?.validOwnDmText?.(matches[0], S.me.name) ? matches[0] : null;
  }
  function editOrdinaryOwnDmText(S, peerId, messageId, expectedText, rawText) {
    const row = findEditableOwnDmText(S, peerId, messageId);
    // The DM composer already trims its text, and has no input maxlength.
    // The existing complete checkpoint envelope remains the authoritative cap.
    if (!row || row.text !== expectedText || typeof rawText !== "string") return "unavailable";
    const next = rawText.trim();
    if (!next) return "empty";
    if (next.length > 2000000) return "not-saved";
    if (next === row.text) return "unchanged";
    const previous = row.text, hadEdited = Object.hasOwn(row, "edited");
    row.text = next; row.edited = true;
    let saved = false;
    try { saved = Game.OrdinaryWorld.captureConfirmed().kind === "saved"; } catch (_) {}
    if (!saved) {
      row.text = previous;
      if (!hadEdited) delete row.edited;
      return "not-saved";
    }
    UI.requestRenderAll?.();
    return "saved";
  }
  function deleteOrdinaryOwnDmText(S, peerId, messageId, expectedText) {
    const row = findEditableOwnDmText(S, peerId, messageId);
    if (!row || row.text !== expectedText) return "unavailable";
    const thread = S.dm.logs[peerId];
    // Make a terminal private row, not a removed slot. Refuse a projection
    // that would truncate or discard existing neighbors when this DM becomes saved.
    if (thread.length > 120) return "unsupported-thread";
    const candidate = { ...row, text: "Сообщение удалено", deleted: true };
    delete candidate.edited;
    const projected = thread.map(line => line === row ? candidate : line);
    if (!Game.OrdinaryStickers?.validDmHistory?.({ [peerId]: projected }, S.players, S.me.name))
      return "unsupported-thread";
    const previous = row.text, hadEdited = Object.hasOwn(row, "edited");
    row.text = candidate.text; row.deleted = true; delete row.edited;
    let saved = false;
    try { saved = Game.OrdinaryWorld.captureConfirmed().kind === "saved"; } catch (_) {}
    if (!saved) {
      row.text = previous; delete row.deleted;
      if (hadEdited) row.edited = true;
      return "not-saved";
    }
    UI.requestRenderAll?.();
    return "saved";
  }
  let ordinaryDmEditDialog = null, ordinaryDmEditSelection = null;
  function openOwnDmTextEditor(peerId, id) {
    const row = findEditableOwnDmText(getS(), peerId, id);
    if (!row) return;
    if (!ordinaryDmEditDialog) {
      const dialog = document.createElement("dialog");
      dialog.id = "ordinaryOwnDmTextEditDialog";
      dialog.setAttribute("aria-label", "Изменить сообщение в личке");
      dialog.style.cssText = "max-width:min(90vw,480px);width:100%;box-sizing:border-box";
      const input = document.createElement("textarea");
      input.setAttribute("aria-label", "Текст личного сообщения");
      input.style.cssText = "display:block;box-sizing:border-box;width:100%;min-height:90px";
      const status = document.createElement("p");
      status.setAttribute("role", "status");
      const save = document.createElement("button");
      save.type = "button"; save.className = "btn"; save.textContent = "Сохранить";
      const cancel = document.createElement("button");
      cancel.type = "button"; cancel.className = "btn"; cancel.textContent = "Отмена";
      cancel.onclick = () => dialog.close();
      const remove = document.createElement("button");
      remove.type = "button"; remove.className = "btn"; remove.textContent = "Удалить сообщение";
      remove.onclick = () => {
        const selected = ordinaryDmEditSelection;
        if (!selected || !findEditableOwnDmText(getS(), selected.peerId, selected.id)) return;
        if (!window.confirm("Удалить сообщение в личке? Вместо текста останется отметка «Сообщение удалено».")) return;
        const result = deleteOrdinaryOwnDmText(getS(), selected.peerId, selected.id, selected.text);
        if (result === "saved") dialog.close();
        else status.textContent = result === "unsupported-thread" ? "Не удалось сохранить всю переписку. Удаление не выполнено." :
          result === "not-saved" ? "Не удалось сохранить удаление. Исходное сообщение сохранено." :
          "Это сообщение больше нельзя удалить.";
      };
      save.onclick = () => {
        const selected = ordinaryDmEditSelection;
        if (!selected) return;
        const result = editOrdinaryOwnDmText(getS(), selected.peerId, selected.id, selected.text, input.value);
        if (result === "saved" || result === "unchanged") dialog.close();
        else status.textContent = result === "empty" ? "Напиши текст сообщения." :
          result === "not-saved" ? "Не удалось сохранить изменение. Исходное сообщение сохранено." :
          "Это сообщение больше нельзя изменить.";
      };
      dialog.addEventListener("close", () => {
        const selected = ordinaryDmEditSelection;
        ordinaryDmEditSelection = null;
        if (selected && getS().dm?.activeId === selected.peerId)
          Array.from(document.querySelectorAll("#dmLog [data-own-dm-msg-id]"))
            .find(el => el.dataset.ownDmMsgId === selected.id)?.querySelector(".ordinaryOwnDmTextEdit")?.focus();
      });
      dialog.append(input, status, save, remove, cancel);
      document.body.appendChild(dialog);
      ordinaryDmEditDialog = { dialog, input, status };
    }
    const { dialog, input, status } = ordinaryDmEditDialog;
    if (dialog.open) return;
    ordinaryDmEditSelection = { peerId, id, text: row.text };
    input.value = row.text; status.textContent = "";
    try { dialog.showModal(); input.focus(); } catch (_) { ordinaryDmEditSelection = null; }
  }

  function closeDM() {
    const S = getS();
    S.dm.open = false;
    S.dm.trophyOpen = false;
    S.dm.activeId = null;
    S.dm.withId = null;
    S.dm.openIds = [];
    S.dm.inviteOpen = false;

    const dmBlock = $("dmBlock");
    if (dmBlock) dmBlock.classList.add("hidden");

    const panel = $("teachPanel");
    if (panel) {
      panel.classList.add("hidden");
      panel.innerHTML = "";
    }

    const extra = $("dmExtraRow");
    if (extra) extra.classList.add("hidden");
    refreshDmHeader();
    requestAll();
  }

  UI.closeDM = closeDM;

  UI.openDM = (playerId) => {
    const S = getS();
    const myId = (S && S.me && S.me.id) ? S.me.id : "me";
    if (!playerId || playerId === myId || playerId === "me" || isHiddenSystemDmId(playerId)) return false;
    if (!getS().players[playerId]) return false;
    S.dm = S.dm || { open:false, withId:null, openIds:[], activeId:null, logs:{}, inviteOpen:false };
    S.dm.trophyOpen = false;
    if (!Array.isArray(S.dm.openIds)) S.dm.openIds = [];
    S.dm.logs = S.dm.logs || {};
    S.dm.logs[playerId] = S.dm.logs[playerId] || [];

    const id = String(playerId);
    if (!S.dm.openIds.includes(id)) S.dm.openIds.push(id);
    S.dm.activeId = id;
    S.dm.withId = id; // compat alias
    S.dm.open = true;

    // Ensure the DM becomes a visible tab even before any incoming messages.
    // This enables "open second DM while first stays available" behavior.
    const dmBlock = $("dmBlock");
    if (dmBlock) dmBlock.classList.remove("hidden");

    if (UI.setPanelSize) UI.setPanelSize("dm", "medium");
    if (UI.isMobilePanelMode?.()) UI.selectMobilePanel?.("dm");
    refreshDmHeader();
    requestAll();
  };

  function mkBtn(label, fn, cls="btn small") {
    const b = document.createElement("button");
    b.className = cls;
    b.textContent = label;
    b.onclick = fn;
    return b;
  }

  function myAllowedColors() {
    const inf = (getS().me && getS().me.influence) ? (getS().me.influence | 0) : 0;

    const D = (Game && Game.Data) ? Game.Data : null;
    if (D && typeof D.allowedColorsByInfluence === "function") {
      const codes = D.allowedColorsByInfluence(inf) || [];
      return new Set(codes.map(c => (D.normalizeColor ? D.normalizeColor(c) : c)));
    }

    // Fallback from Data.PROGRESSION if available (no magic numbers here)
    const set = new Set(["y"]);

    const P = D && D.PROGRESSION ? D.PROGRESSION : null;
    const U = P && (P.unlockInfluence || P.unlocks || P.UNLOCKS) ? (P.unlockInfluence || P.unlocks || P.UNLOCKS) : null;

    const oAt = U && Number.isFinite(U.orange) ? (U.orange | 0) : null;
    const rAt = U && Number.isFinite(U.red) ? (U.red | 0) : null;
    const kAt = U && Number.isFinite(U.black) ? (U.black | 0) : null;

    if (oAt != null && inf >= oAt) set.add("o");
    if (rAt != null && inf >= rAt) set.add("r");
    if (kAt != null && inf >= kAt) set.add("k");

    return set;
  }

  function teachCostByColor(color) {
    const D = (Game && Game.Data) ? Game.Data : null;
    if (D && typeof D.teachCostByColor === "function") return D.teachCostByColor(color) || 0;
    // Fallback from Data table if present
    if (D && D.TEACH_COST && typeof D.TEACH_COST === "object") {
      const s0 = String(color || "").toLowerCase();
      const key =
        (s0 === "yellow") ? "y" :
        (s0 === "orange") ? "o" :
        (s0 === "red") ? "r" :
        (s0 === "black") ? "k" :
        s0;
      const v = D.TEACH_COST[key];
      if (Number.isFinite(v)) return (v | 0);
    }

    // Legacy fallback (only if Data is missing)
    const s = String(color || "").toLowerCase();
    if (s === "y" || s === "yellow") return 1;
    if (s === "o" || s === "orange") return 2;
    if (s === "r" || s === "red") return 3;
    return 0;
  }

  function openTeachPanel(targetId) {
    const panel = $("teachPanel");
    if (!panel) return;

    panel.classList.remove("hidden");
    panel.innerHTML = "";

    const title = document.createElement("div");
    title.className = "pill";
          title.textContent = resolveProfileCopy("argument.select", "Выбери аргумент. Он одноразовый. Цена видна.");
    panel.appendChild(title);

    const grid = document.createElement("div");
    grid.className = "teachList";
    panel.appendChild(grid);

    const row = document.createElement("div");
    row.className = "choiceRow";
    grid.appendChild(row);

    const allowed = myAllowedColors();
    const all = [];
    const D = (Game && Game.Data) ? Game.Data : null;

    const PACK = (Game.Data && (Game.Data.PHRASES || Game.Data.ARGUMENTS)) ? (Game.Data.PHRASES || Game.Data.ARGUMENTS) : null;
    if (PACK) {
      (PACK.attack || []).forEach(p => {
        const code = D && D.normalizeColor ? D.normalizeColor(p && p.color) : (p && p.color);
        if (code && allowed.has(code) && code !== "k") all.push({ ...p, kind:"attack", _code: code });
      });
      (PACK.defense || []).forEach(p => {
        const code = D && D.normalizeColor ? D.normalizeColor(p && p.color) : (p && p.color);
        if (code && allowed.has(code) && code !== "k") all.push({ ...p, kind:"defense", _code: code });
      });
    }

    const clsMap = { yellow:"y", orange:"o", red:"r", black:"k", y:"y", o:"o", r:"r", k:"k" };

    all.forEach(p => {
      const cost = teachCostByColor(p._code || p.color);
      const chip = document.createElement("div");
      const c = clsMap[p._code || p.color] || "y";
      chip.className = `chip ${c}`;
      chip.innerHTML = `${escapeHtml(p.text)} <span class="badge">${p.kind === "attack" ? "Аргумент" : "Ответка"}</span>`;

      chip.onclick = () => {
        const to = getS().players[targetId];
        if (!to) return;

        if (!cost || cost <= 0) {
          dmPushLine(targetId, "Система", "Так нельзя.");
          UI.renderDM();
          return;
        }

        const spend = (Game.__A && typeof Game.__A.spendPoints === "function")
          ? Game.__A.spendPoints
          : null;
        const Econ = Game._ConflictEconomy || null;
        const me = getS().me || null;
        const mePoints = (me && Number.isFinite(me.points)) ? (me.points | 0) : 0;
        const argKey = p && p.id ? String(p.id) : (p && p.text ? String(p.text) : null);
        const price = (Econ && typeof Econ.calcFinalPrice === "function")
          ? Econ.calcFinalPrice({
            basePrice: cost,
            actorPoints: mePoints,
            priceKey: "teach",
            context: { targetId, argKey }
          })
          : { basePrice: cost, mult: 1, finalPrice: cost, priceKey: "teach", context: { targetId, argKey } };
        const finalCost = price.finalPrice;
        let paidOk = true;

        if (Econ && typeof Econ.chargePriceOnce === "function") {
          const ok = Econ.chargePriceOnce({
            fromId: "me",
            toId: "sink",
            actorId: "me",
            reason: "teach_argument",
            priceKey: price.priceKey || "teach",
            basePrice: cost,
            actorPoints: mePoints,
            targetId,
            argKey,
            context: price.context || { targetId, argKey }
          });
          paidOk = !!(ok && ok.ok);
        } else if (Econ && typeof Econ.transferPoints === "function") {
          const ok = Econ.transferPoints("me", "sink", finalCost, "teach_argument", {
            basePrice: price.basePrice,
            mult: price.mult,
            finalPrice: price.finalPrice,
            priceKey: price.priceKey || "teach",
            pointsAtPurchase: mePoints,
            context: price.context || { targetId, argKey }
          });
          paidOk = !!(ok && ok.ok);
        } else if (spend) {
          paidOk = !!spend(finalCost, "teach_argument");
        } else if ((mePoints | 0) < finalCost) {
          paidOk = false;
        } else if (me) {
          me.points = Math.max(0, (me.points | 0) - finalCost);
        }

        if (!paidOk) {
        if (UI && typeof UI.showStatToast === "function") {
          UI.showStatToast("points", t("dm_action_unavailable"));
        }
          UI.renderDM();
          return;
        }

        to.singleUseArgs = to.singleUseArgs || [];
        to.singleUseArgs.push({
          id: `sua_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
          kind: p.kind,
          color: (p._code || (D && D.normalizeColor ? D.normalizeColor(p.color) : p.color)),
          text: p.text,
          used: false,
          source: "teach"
        });

        const teacherName = (getS().me && getS().me.name) ? getS().me.name : "Ты";
        const t = (Game.Data && typeof Game.Data.t === "function") ? Game.Data.t : (k, v) => String(k || "");
        dmPushLine(targetId, "Система", t("teach_sent_dm", { student: to.name, arg: p.text, cost: finalCost }));
        UI.pushSystem(t("teach_sent_chat", { teacher: teacherName, student: to.name }));

        panel.classList.add("hidden");
        panel.innerHTML = "";
        requestAll();
        UI.renderDM();
      };

      row.appendChild(chip);
    });

    if (all.length === 0) {
      const empty = document.createElement("div");
      empty.className = "pill";
      empty.textContent = t("dm_empty");
      panel.appendChild(empty);
    }
  }
  UI.openTeachPanel = openTeachPanel;

  UI.openDMByName = (name) => {
    if (!name || name === "Система") return;
    const playerId = Object.keys(getS().players || {}).find(
      pid => getS().players[pid] && getS().players[pid].name === name
    );
    if (!playerId) return;
    UI.openDM(playerId);
  };

  // Used by chat bubble clicks: open DM by speakerId and ensure the panel is expanded.
  UI.openDMBySpeakerId = (speakerId) => {
    if (!speakerId) return;
    const S = getS();
    const p = (S && S.players) ? S.players[speakerId] : null;
    if (!p) return;
    UI.openDM(speakerId);
    // Always expand DM when opened from chat.
    if (UI.setPanelSize) UI.setPanelSize("dm", "medium");
    requestAll();
  };

  UI.renderDM = () => {
    const S = getS();
    try{Game.MiniOnboarding?.renderGuide?.();Game.MiniOnboarding?.renderSavedLessons?.();}catch(_){}
    Game.OrdinaryStickers?.refresh?.();
    S.dm = S.dm || { open:false, withId:null, openIds:[], activeId:null, logs:{}, inviteOpen:false };
    if (!Array.isArray(S.dm.openIds)) S.dm.openIds = [];
    if (!("activeId" in S.dm)) S.dm.activeId = null;
    // compat alias
    if (S.dm.activeId && !S.dm.withId) S.dm.withId = S.dm.activeId;
    if (S.dm.withId && !S.dm.activeId) S.dm.activeId = S.dm.withId;
    S.dm.openIds = S.dm.openIds.filter((id) => !isHiddenSystemDmId(id));
    if(S.dm.trophyOpen&&!Game.OrdinaryTrophies?.eligible?.(S))S.dm.trophyOpen=false;
    if(!S.dm.trophyOpen)Game.OrdinaryTrophies?.restoreDmChrome?.();

    // Source of truth: activeId
    let withId = S.dm.activeId;
    if (isHiddenSystemDmId(withId)) {
      S.dm.activeId = null;
      S.dm.withId = null;
      withId = null;
      // Hidden system conversations remain hidden. They must not close the
      // separate, explicitly opened ordinary trophy inbox after a reload.
      if(!S.dm.trophyOpen){
        S.dm.open = false;
        const hiddenDmBlock = $("dmBlock");
        if (hiddenDmBlock) hiddenDmBlock.classList.add("hidden");
        return;
      }
    }
    if (withId&&!S.dm.trophyOpen) {
      S.dm.unread = S.dm.unread || {};
      S.dm.unread[String(withId)] = 0;
    }
    const dmBlock = $("dmBlock");
    const showMobileCollapsedDm = UI && typeof UI.isMobilePanelMode === "function" && UI.isMobilePanelMode();
    if (dmBlock) dmBlock.classList.toggle("hidden", !S.dm.open && !showMobileCollapsedDm);

    const dmBlockHeader = $("dmBlockHeader");
    const dmHeaderCount = $("dmHeaderCount");
    const collapsedCount = (UI && typeof UI.getCollapsedCounter === "function") ? UI.getCollapsedCounter("dm") : 0;
    const unreadMap = (S.dm && S.dm.unread) ? S.dm.unread : {};
    const totalUnread = Object.values(unreadMap).reduce((sum, v) => sum + ((Number(v) || 0)), 0);
    const hotCount = Math.max(collapsedCount, totalUnread);
    const threadsCount = getInteractiveDmThreadsCount(S)+(Game.OrdinaryTrophies?.eligible?.(S)&&Game.OrdinaryTrophies?.list?.(S)?.length?1:0);
    if (dmHeaderCount) dmHeaderCount.textContent = (threadsCount || showMobileCollapsedDm) ? ` (${threadsCount})` : "";
    if (dmBlockHeader) {
      if (hotCount > 0) dmBlockHeader.classList.add("panelHeader--hot");
      UI.pulsePanelHeader && UI.pulsePanelHeader("dm", dmBlockHeader, hotCount, 0);
    }

    // Apply 3-size layout classes and header controls (cycler + close)
    if (dmBlock) {
      const size = getDmSize();
      applyDmSizeClass(dmBlock, size);
      try {
        const legacyClose = document.getElementById("dmClose");
        if (legacyClose) legacyClose.remove();
      } catch (_) {}

      const header = findDmHeader(dmBlock);
      const right = ensureHeaderRight(header);
      if (header) {
        header.onclick = (ev) => {
          if (UI && typeof UI.isMobilePanelMode === "function" && UI.isMobilePanelMode()) return;
          const t = ev && ev.target;
          const clickedButton = t && (t.tagName === "BUTTON" || (t.closest && t.closest("button")));
          try {
            ev && ev.stopPropagation();
          } catch (_) {}
          if (clickedButton) return;
          try {
            header.classList.remove("panelHeader--hot");
            if (UI && typeof UI.resetCollapsedCounter === "function") UI.resetCollapsedCounter("dm");
          } catch (_) {}
          const current = (UI && typeof UI.getPanelSize === "function") ? UI.getPanelSize("dm") : "medium";
          const next = (current === "collapsed") ? "medium" : "collapsed";
          try {
            if (UI && typeof UI.setPanelSize === "function") UI.setPanelSize("dm", next);
          } catch (_) {}
        };
      }

      if (right) {
        if (!right.__controlsBuilt) {
          right.__controlsBuilt = true;
          right.textContent = "";
        }

        const setSizeHeader = (next) => {
          try {
            if (UI && typeof UI.setPanelSize === "function") UI.setPanelSize("dm", next);
            else { S.flags = S.flags || {}; S.flags.dmSize = next; }
          } catch (_) {}
          const S2 = getS();
          S2.dm = S2.dm || {};
          if (next !== "collapsed") S2.dm.open = true;
          requestAll();
        };

        const ensureBtn = (id, glyph, title, onClick) => {
          let btn = document.getElementById(id);
          if (!btn) {
            btn = document.createElement("button");
            btn.id = id;
            btn.type = "button";
            btn.className = "panelCtrlBtn";
            btn.title = title;
            btn.textContent = glyph;
            btn.onclick = onClick;
            right.appendChild(btn);
          } else if (!right.contains(btn)) {
            right.appendChild(btn);
          }
          return btn;
        };

        const btnMax = ensureBtn("dmBtnMax", "□", "Развернуть", (ev) => { stop(ev); setSizeHeader("max"); });
        const btnMed = ensureBtn("dmBtnMed", "⧉", "Стандартный размер", (ev) => { stop(ev); setSizeHeader("medium"); });

        try {
          const cur = (UI && typeof UI.getPanelSize === "function")
            ? UI.getPanelSize("dm")
            : getDmSize();
          btnMed.classList.toggle("is-active", cur === "medium");
          btnMax.classList.toggle("is-active", cur === "max");
        } catch(_) {}

        // Close X button (menu style)
        let closeBtn = document.getElementById("dmCloseX");
        if (!closeBtn) {
          closeBtn = document.createElement("button");
          closeBtn.id = "dmCloseX";
          closeBtn.type = "button";
          closeBtn.className = "btn closeX";
          closeBtn.title = "Закрыть";
          closeBtn.textContent = "×";
          closeBtn.onclick = (ev) => {
            stop(ev);
            closeDM();
            requestAll();
          };
          right.appendChild(closeBtn);
        } else if (!right.contains(closeBtn)) {
          right.appendChild(closeBtn);
        }

        // Prevent header click collapsing when interacting with buttons
        if (header && !header.__dmHeaderGuard) {
          header.__dmHeaderGuard = true;
          header.addEventListener("click", (ev) => {
            const t = ev && ev.target;
            if (t && (t.tagName === "BUTTON" || (t.closest && t.closest("button")))) {
              ev.stopPropagation();
            }
          }, false);
        }
      }
    }

    // If activeId is missing but we have open tabs, select the last one.
    if (!withId && S.dm.openIds.length) {
      S.dm.activeId = S.dm.openIds[S.dm.openIds.length - 1] || null;
      S.dm.withId = S.dm.activeId;
    }

    // DM must be hidden until explicitly opened by user action (bubble click / UI.openDM),
    // OR until an incoming DM opens the panel.
    if (!S.dm.open) {
      if (dmBlock) dmBlock.classList.add("hidden");
      return;
    }

    if (dmBlock) dmBlock.classList.remove("hidden");

    const dmBody = dmBlock ? (dmBlock.querySelector(".panelBody") || dmBlock.querySelector(".blockBody")) : null;
    if (dmBody && !dmBody.classList.contains("scroll")) dmBody.classList.add("scroll");

    const box = $("dmLog");
    if (!box) return;
    if (!box.classList.contains("dmLog")) box.classList.add("dmLog");
    if(S.dm.trophyOpen&&Game.OrdinaryTrophies?.renderInbox?.(document,box))return;

    if (!S.dm.activeId) {
      box.innerHTML = "";
      const empty = document.createElement("div");
      empty.className = "pill";
      empty.textContent = t("dm_empty");
      box.appendChild(empty);
      const actionsEmpty = $("dmActions");
      if (actionsEmpty) actionsEmpty.innerHTML = "";
      return;
    }

    let target = getS().players[withId];
    if (!target) {
      const fallbackName = (S.dm && S.dm.names && S.dm.names[withId]) ? S.dm.names[withId] : String(withId);
      target = {
        id: withId,
        name: fallbackName,
        influence: 0,
        role: "system",
        npc: false,
      };
    }

    // --- Tabs (chips) inside DM header ---
    try {
      const dmHeader = document.getElementById("dmHeader");
      if (dmHeader) {
        let tabs = document.getElementById("dmTabs");
        if (!tabs) {
          tabs = document.createElement("div");
          tabs.id = "dmTabs";
          // Reuse existing DM tabs styling
          tabs.className = "dmList";
          // Put tabs right after the title
          const titleEl = document.getElementById("dmTitle");
          if (titleEl && titleEl.parentNode === dmHeader) {
            titleEl.insertAdjacentElement("afterend", tabs);
          } else {
            dmHeader.appendChild(tabs);
          }
        }
        // Preserve a user's swipe on routine rebuilds, but reveal newly active chats.
        const mobileTabs = window.matchMedia("(max-width: 860px)").matches;
        const scrollBeforeRender = mobileTabs ? tabs.scrollLeft : 0;
        tabs.innerHTML = "";

        const openIds = Array.isArray(S.dm.openIds) ? S.dm.openIds.slice() : [];
        const activeId = String(S.dm.activeId || "");
        let activeChip = null;
        openIds.forEach((id) => {
          const p = S.players && S.players[id] ? S.players[id] : null;
          const name = p ? (UI.displayName ? UI.displayName(p) : p.name) : String(id);

          const chip = document.createElement("div");
          chip.className = "pill dmTab" + (String(id) === activeId ? " active" : "");
          chip.title = String(name || "");
          chip.onclick = (ev) => {
            stop(ev);
            S.dm.trophyOpen = false;
            S.dm.activeId = String(id);
            S.dm.withId = S.dm.activeId;
            S.dm.open = true;
            S.dm.unread = S.dm.unread || {};
            S.dm.unread[String(id)] = 0;
            try { UI.renderDM(); } catch (_) {}
            requestAll();
          };

          const row = document.createElement("div");
          row.className = "dmTabRow";
          chip.appendChild(row);

          const label = document.createElement("span");
          label.className = "dmTabLabel";
          label.textContent = String(name || "");
          row.appendChild(label);
          const unreadCount = (S.dm.unread && S.dm.unread[id]) ? S.dm.unread[id] : 0;
          if (unreadCount > 0) {
            const badgeDot = document.createElement("span");
            badgeDot.className = "badge dmTabBadge";
            badgeDot.textContent = String(unreadCount);
            row.appendChild(badgeDot);
          }

          const x = document.createElement("button");
          x.type = "button";
          x.className = "btn small dmTabClose";
          x.textContent = "×";
          x.title = "Закрыть";
          x.onclick = (ev) => {
            stop(ev);
            const i = S.dm.openIds.indexOf(String(id));
            if (i >= 0) S.dm.openIds.splice(i, 1);
            // If closing active: pick neighbor, else keep current
            if (String(id) === String(S.dm.activeId || "")) {
              const left = S.dm.openIds[i - 1] || null;
              const right = S.dm.openIds[i] || null;
              const next = right || left || null;
              S.dm.activeId = next;
              S.dm.withId = next;
              if (!next) {
                S.dm.open = false;
              const dmBlock0 = $("dmBlock");
              if (dmBlock0) dmBlock0.classList.add("hidden");
            }
          }
          refreshDmHeader();
          requestAll();
        };
          row.appendChild(x);

          tabs.appendChild(chip);
          if (String(id) === activeId) activeChip = chip;
        });

        if (mobileTabs && tabs.clientWidth > 0) {
          if (tabs.scrollLeft !== scrollBeforeRender) tabs.scrollLeft = scrollBeforeRender;
          if (activeChip && tabs.dataset.visibleActiveId !== activeId) {
            const viewportLeft = tabs.getBoundingClientRect().left + tabs.clientLeft;
            const viewportRight = viewportLeft + tabs.clientWidth;
            const chip = activeChip.getBoundingClientRect();
            // Scroll the horizontal strip only; do not move the surrounding chat.
            const delta = chip.width > tabs.clientWidth || chip.left < viewportLeft
              ? chip.left - viewportLeft : Math.max(0, chip.right - viewportRight);
            if (delta) tabs.scrollLeft += delta;
            tabs.dataset.visibleActiveId = activeId;
          }
        }
      }
    } catch (_) {}

    const dmTitle = $("dmTitle");
    if (dmTitle) {
      const tname = (UI.displayName ? UI.displayName(target) : target.name);
      dmTitle.innerHTML = `Личка: ${escapeHtml(tname)}${devInfluencePill(target)}`;
    }

    const listWrap = $("dmList") || document.createElement("div");
    listWrap.id = "dmList";
    listWrap.className = "dmList";
    if (!listWrap.parentNode && box.parentNode) {
      box.parentNode.insertBefore(listWrap, box);
    }
    const logsById = (S.dm && S.dm.logs) ? S.dm.logs : {};
    listWrap.classList.add("hidden");
    listWrap.innerHTML = "";

    box.innerHTML = "";
    const lines = ((S.dm && S.dm.logs && S.dm.logs[withId]) ? S.dm.logs[withId] : []);
    lines.slice(-120).forEach(l => {
      const d = document.createElement("div");
      d.className = "dmLine";

      const fromName = (l && (l.from || l.name)) ? String(l.from || l.name) : "???";
      const fromP = getPlayerByNameSafe(fromName);
      const fromLabel = fromP
        ? `${escapeHtml(UI.displayName ? UI.displayName(fromP) : fromP.name)}${devInfluencePill(fromP)}`
        : escapeHtml(fromName);

      const textHtml = renderMentions(String(l.text || ""), { speakerName: fromName });
      d.innerHTML = `<b>${fromLabel}:</b> ${textHtml}`;
      const sticker=Game.OrdinaryStickers?.renderDmSticker?.(document,l,withId);
      if(sticker)d.appendChild(sticker);
      if (l.deleted === true && boundOrdinaryDmTextOwner(S, withId) &&
          Game.OrdinaryStickers?.validOwnDmText?.(l, S.me.name)) {
        d.dataset.ownDmMsgId = l.id;
        d.innerHTML = `<b>${fromLabel}:</b> `;
        const deleted = document.createElement("span");
        deleted.className = "ordinaryOwnDmTextDeleted";
        deleted.textContent = "Сообщение удалено";
        d.appendChild(deleted);
      }
      if (findEditableOwnDmText(S, withId, l.id) === l) {
        d.dataset.ownDmMsgId = l.id;
        if (l.originallyPublished === true) {
          const origin = document.createElement("span");
          origin.className = "ordinaryOwnDmOriginallyPublished";
          origin.textContent = "Опубликовано ранее";
          origin.style.cssText = "margin-inline-start:8px;font-size:0.8em;opacity:.8";
          d.appendChild(origin);
        }
        if (l.edited === true) {
          const marker = document.createElement("span");
          marker.className = "ordinaryOwnDmTextEdited";
          marker.textContent = "Изменено";
          marker.style.cssText = "margin-inline-start:8px;font-size:0.8em;opacity:.8";
          d.appendChild(marker);
        }
        const edit = document.createElement("button");
        edit.type = "button"; edit.className = "ordinaryOwnDmTextEdit";
        edit.textContent = "Изменить";
        edit.style.cssText = "display:block;margin-top:4px;min-height:44px;padding:6px 12px;pointer-events:auto";
        edit.onclick = event => { event.stopPropagation(); openOwnDmTextEditor(withId, l.id); };
        d.appendChild(edit);
      }
      box.appendChild(d);
    });
    box.scrollTop = box.scrollHeight;
    // The incoming row was truly rendered on the open private surface.
    try {
      const mobile=UI.isMobilePanelMode?.()===true;
      const panelVisible=mobile?document.getElementById("mobileTabDm")?.getAttribute("aria-selected")==="true":!UI.isPanelCollapsed?.("dm");
      if (panelVisible&&box.getClientRects().length) {
        const clip=box.getBoundingClientRect(),rows=Array.from(box.children),source=lines.slice(-120);
        for (let i=0;i<source.length;i++) {
          const el=rows[i],r=el?.getBoundingClientRect();
          if (!r||!el.getClientRects().length||Math.min(r.bottom,clip.bottom,window.innerHeight)<=Math.max(r.top,clip.top,0)||
              Math.min(r.right,clip.right,window.innerWidth)<=Math.max(r.left,clip.left,0))continue;
          if (Game.MiniOnboarding?.noteIncomingDm?.(withId,source[i])) break;
        }
      }
    } catch (_) {}

    const actions = $("dmActions");
    if (!actions) return;
    actions.innerHTML = "";

    if (isStage715OlegDmRestricted(S, withId)) {
      const extra = $("dmExtraRow");
      if (extra) extra.classList.add("hidden");
      const dmInput = $("dmInput");
      const dmSend = $("dmSend");
      if (dmInput && dmSend) {
        dmSend.onclick = () => {
          const text = String(dmInput.value || "").trim();
          if (!text) return;
          dmPushLine(withId, getS().me.name, text);
          dmInput.value = "";
          const demo = Game && Game.Stage715Demo;
          if (demo && typeof demo.handleOlegDmReply === "function") demo.handleOlegDmReply(text);
          UI.renderDM();
          requestAll();
        };
        if (!dmInput.__stage715OlegDmEnterHooked) {
          dmInput.__stage715OlegDmEnterHooked = true;
          dmInput.addEventListener("keydown", (e) => {
            if (e.key !== "Enter" || !isStage715OlegDmRestricted(getS(), withId)) return;
            const button = $("dmSend");
            if (button) button.click();
          });
        }
      }
      return;
    }

    const isCop = target.role === "cop";
    const isBad = target.role === "bandit" || target.role === "toxic";
    const isMafia = target.role === "mafia";
    const cdMap = S.battleCooldowns || {};
    const cdMs = 3 * 60 * 1000;
    const cdLast = cdMap[withId] || 0;
    const cdActive = cdLast && (Date.now() - cdLast) < cdMs;

    const btnBattle = mkBtn(resolveDmActionLabel("dm.battle"), () => {
      if ((getS().me.points || 0) <= 0) {
        const msg = t("dm_action_unavailable");
        if (UI && typeof UI.showStatToast === "function") {
          UI.showStatToast("points", msg);
        }
        UI.renderDM();
        return;
      }
      if (isCop) {
        // Cop can be battled. No penalty here.
        // Penalty (-5) must apply ONLY when player presses an attack in conflict-core.js.
        const res = Game.Conflict.startWith(withId);
        if (!res || !res.ok) {
          if (res && res.reason === "security_blocked") {
            const blockerText = res.blocker || "security_flag";
            dmPushLine(withId, "Система", `Служба безопасности блокирует баттл.${blockerText ? ` Причина: ${blockerText}` : ""}`);
            try { console.log(`[UX_AUDIT] action-disabled-hint action=call reason=${blockerText}`); } catch (_) {}
            UI.renderDM();
            return;
          }
          dmPushLine(withId, "Система", (res && res.reason === "cooldown") ? "Дай паузу." : "Не залетело.");
          UI.renderDM();
          return;
        }
        if (res.battleId && UI.pinBattleToTop) UI.pinBattleToTop(res.battleId);
        if (UI.openBattlesAndScroll) UI.openBattlesAndScroll();
        requestAll();
        return;
      }

      // Mafioso: allow battle, but it should behave like an incoming threat.
      // This ensures the fatal rule applies unless the player escapes.
      if (isMafia && Game.Conflict && typeof Game.Conflict.incoming === "function") {
        const incomingRes = Game.Conflict.incoming(withId);
        const b = (incomingRes && incomingRes.ok === true) ? incomingRes.battle : null;
        if (!b) {
          dmPushLine(withId, "Система", "Не залетело.");
          UI.renderDM();
          return;
        }
        if (UI.openBattlesAndScroll) UI.openBattlesAndScroll();
        requestAll();
        return;
      }

      const res = Game.Conflict.startWith(withId);
      if (!res.ok) {
        if (res.reason === "security_blocked") {
          const blockerText = res.blocker || "security_flag";
          dmPushLine(withId, "Система", `Служба безопасности блокирует баттл.${blockerText ? ` Причина: ${blockerText}` : ""}`);
          try { console.log(`[UX_AUDIT] action-disabled-hint action=call reason=${blockerText}`); } catch (_) {}
          UI.renderDM();
          return;
        }
        dmPushLine(withId, "Система", (res && res.reason === "cooldown") ? "Дай паузу." : "Не залетело.");
        UI.renderDM();
        return;
      }
      if (!Game.__S.battles || Game.__S.battles.length === 0) return;

      if (res.battleId && UI.pinBattleToTop) UI.pinBattleToTop(res.battleId);
      if (UI.openBattlesAndScroll) UI.openBattlesAndScroll();
      requestAll();
    });

    if (withId && __uiRespectButtonVisible__(withId)) {
      const respectButton = document.createElement("button");
      respectButton.type = "button";
      respectButton.className = "btn respect-action";
      respectButton.textContent = resolveDmActionLabel("dm.respect");
      respectButton.onclick = (ev) => {
        stop(ev);
        __uiRespectClick__(withId);
      };
      actions.appendChild(respectButton);
    }
    if (cdActive) {
      btnBattle.disabled = true;
      btnBattle.title = "Дай паузу.";
    }

    const canTeach = !isCop && !isMafia;
    const btnTeach = mkBtn(resolveDmActionLabel("dm.teach.toggle"), () => {
      getS().dm.teachOpen = !getS().dm.teachOpen;
      UI.renderDM();
    });
    btnTeach.disabled = !canTeach;

    const btnEscape = null;

    const btnInvite = mkBtn(resolveDmActionLabel("dm.invite"), () => {
      getS().dm.inviteOpen = !getS().dm.inviteOpen;
      UI.renderDM();
    });

    const btnLike = mkBtn(resolveDmActionLabel("dm.like"), () => {
      dmPushLine(withId, getS().me.name, "❤️");
      dmPushLine(withId, target.name, isCop ? "Засчитано." : (Game.Data && Game.Data.pick ? Game.Data.pick(["каеф","ну норм","хех","ладно"]) : "каеф"));
      UI.pushSystem(systemSay("systemEvents", "dmReaction", { name: getS().me.name, target: target.name }), { routed: true, kind: "systemEvents", code: "dmReaction" });
      requestAll();
    });

    const showP2PSystem = (text) => {
      dmPushLine(withId, "Система", text);
      UI.renderDM();
    };
    const dmUnavailableText = () => t("dm_action_unavailable");

    const reasonMessages = {
      p2p_invalid_amount: systemSay("errors", "p2pInvalidAmount"),
      p2p_insufficient_points: systemSay("errors", "insufficientPoints"),
      p2p_self_transfer_forbidden: systemSay("errors", "p2pSelfTransferForbidden"),
      p2p_player_to_player_disabled: dmUnavailableText(),
      p2p_disabled: dmUnavailableText()
    };
    const appendP2PControls = () => {
      const p2pEnabled = Game.Rules && typeof Game.Rules.isP2PTransfersEnabled === "function"
        && Game.Rules.isP2PTransfersEnabled()
        && typeof Game.Rules.isP2PPlayerToPlayerEnabled === "function"
        && Game.Rules.isP2PPlayerToPlayerEnabled();
      if (!p2pEnabled) return;
      if (Game.Rules && typeof Game.Rules.isP2PBacklogActive === "function"
        && Game.Rules.isP2PBacklogActive()
        && UI && typeof UI.createP2PBacklogBlock === "function") {
        actions.appendChild(UI.createP2PBacklogBlock({ onExplain: showP2PSystem }));
        return;
      }
      const btnGift = createP2PTransferCTA("give");
      const btnAsk = createP2PTransferCTA("ask");
      actions.appendChild(btnGift);
      actions.appendChild(btnAsk);
    };

    const createP2PTransferCTA = (mode) => {
      const label = resolveDmActionLabel(mode === "give" ? "dm.p2p.give" : "dm.p2p.request");
      const meId = (getS().me && getS().me.id) ? String(getS().me.id) : "me";
      const enabled = (Game.Rules && typeof Game.Rules.isP2PTransfersEnabled === "function")
        ? Game.Rules.isP2PTransfersEnabled()
        : false;
      return mkBtn(label, () => {
        if (!enabled) {
          showP2PSystem(dmUnavailableText());
          return;
        }
        const promptText = (mode === "give")
          ? `Сколько 💰 вы хотите передать ${target.name || ""}?`
          : `Сколько 💰 ${target.name || ""} должен передать вам?`;
        const raw = prompt(promptText);
        if (raw == null) return;
        const amount = parseInt(String(raw).trim(), 10);
        if (!Number.isFinite(amount) || amount <= 0) {
          showP2PSystem(reasonMessages.p2p_invalid_amount);
          return;
        }
        const sourceId = (mode === "give") ? meId : withId;
        const targetId = (mode === "give") ? withId : meId;
        const res = Game.Econ && typeof Game.Econ.requestP2PTransfer === "function"
          ? Game.Econ.requestP2PTransfer({ sourceId, targetId, amount })
          : null;
        if (res && res.ok) {
          showP2PSystem((mode === "give")
            ? systemSay("notifications", "p2pTransferSent", { target: target.name || "", amount })
            : systemSay("notifications", "p2pTransferReceived", { target: target.name || "", amount }));
          requestAll();
          return;
        }
        const reason = res && res.reason ? String(res.reason) : "unknown";
        showP2PSystem(reasonMessages[reason] || systemSay("errors", "p2pTransferFailed"));
      });
    };

    actions.appendChild(btnBattle);
    if (btnEscape) actions.appendChild(btnEscape);
    actions.appendChild(btnLike);
    appendP2PControls();
    actions.appendChild(btnTeach);
    actions.appendChild(btnInvite);

    const teachPanel = $("teachPanel");
    if (teachPanel) {
      if (getS().dm.teachOpen && canTeach) {
        openTeachPanel(withId);
      } else {
        teachPanel.classList.add("hidden");
        teachPanel.innerHTML = "";
      }
    }

    if (getS().dm.inviteOpen) {
      const row = document.createElement("div");
      row.className = "battleRow";
      row.style.marginTop = "10px";

      const inp = document.createElement("input");
      inp.id = "inviteInput";
      inp.placeholder = "Ник игрока...";
      inp.autocomplete = "off";
      inp.style.flex = "1";
      inp.style.minWidth = "220px";
      inp.style.background = "#0f1116";
      inp.style.border = "1px solid rgba(255,255,255,0.10)";
      inp.style.borderRadius = "10px";
      inp.style.color = "var(--text)";
      inp.style.padding = "10px 12px";
      inp.style.outline = "none";

      const send = document.createElement("button");
      send.className = "miniBtn";
      send.textContent = resolveDmActionLabel("dm.invite");

      // Autocomplete dropdown (DM scope)
      let listEl = document.getElementById("dmInviteList");
      if (!listEl) {
        listEl = document.createElement("div");
        listEl.id = "dmInviteList";
        listEl.className = "mention-list";
        listEl.style.display = "none";
        listEl.style.position = "fixed"; // Fixed positioning to escape parent overflow
        listEl.style.zIndex = "9999"; // High z-index to appear above all elements
        document.body.appendChild(listEl);
      }

      let inviteItems = [];
      let inviteActive = 0;

      function getRealPlayersForInvite(){
        // Prefer StateAPI candidates, fallback to UI candidates, fallback to S.players.
        let cand = [];
        try {
          if (Game.__A && typeof Game.__A.getAllMentionCandidates === "function") cand = Game.__A.getAllMentionCandidates();
          else if (UI.getAllMentionCandidates) cand = UI.getAllMentionCandidates();
        } catch(_) {}

        if (!Array.isArray(cand) || cand.length === 0) {
          cand = Object.values(getS().players || {}).map(p => ({
            id: p && p.id,
            name: p && p.name,
            npc: !!(p && p.npc),
            isMe: (p && (p.id === "me" || p.isMe)),
            influence: (p && p.influence) || 0
          }));
        }

        return (cand || [])
          .filter(x => x && x.name)
          .filter(x => !x.npc)            // only real players
          .filter(x => !x.isMe)           // not me
          .map(x => ({ id: x.id, name: String(x.name) }));
      }

      function normalizeName(s){
        return String(s || "").trim().toLowerCase();
      }

      function positionInviteList(){
        const r = inp.getBoundingClientRect();
        listEl.style.left = `${Math.max(12, Math.floor(r.left))}px`;
        listEl.style.bottom = "auto";
        listEl.style.top = `${Math.floor(r.bottom + 8)}px`;
        listEl.style.width = `${Math.max(220, Math.floor(r.width))}px`;
      }

      function closeInviteList(){
        listEl.style.display = "none";
        listEl.innerHTML = "";
        inviteItems = [];
        inviteActive = 0;
        // Clean up global click listener (prevents listener leaks across renders)
        try {
          if (inp && inp.__dmInviteOutsideHandler) {
            document.removeEventListener("click", inp.__dmInviteOutsideHandler, true);
            inp.__dmInviteOutsideHandler = null;
          }
        } catch (_) {}
      }

      function renderInviteList(filter){
        const all = getRealPlayersForInvite();
        const f = normalizeName(filter);
        inviteItems = all
          .filter(x => !f || normalizeName(x.name).startsWith(f))
          .slice(0, 12);

        if (!inviteItems.length) {
          closeInviteList();
          return;
        }

        inviteActive = Math.max(0, Math.min(inviteActive, inviteItems.length - 1));
        positionInviteList();
        listEl.innerHTML = "";

        inviteItems.forEach((it, idx) => {
          const d = document.createElement("div");
          d.className = "mention-item" + (idx === inviteActive ? " active" : "");
          d.textContent = it.name;
          d.onmousedown = (e) => { e.preventDefault(); }; // keep focus
          d.onclick = () => {
            inp.value = it.name;
            closeInviteList();
            inp.focus();
          };
          listEl.appendChild(d);
        });

        listEl.style.display = "block";
      }

      function resolveInviteTargetId(inputText){
        const q = normalizeName(inputText);
        if (!q) return null;
        const all = getRealPlayersForInvite();
        const found = all.find(x => normalizeName(x.name) === q);
        return found ? (found.id || null) : null;
      }

      function doInvite(){
        const q = (inp.value || "").trim();
        const targetId2 = resolveInviteTargetId(q);

        // If not exact match (case-insensitive) - do not invite.
        if (!targetId2) {
          dmPushLine(withId, "Система", "Игрок не найден.");
          UI.renderDM();
          return;
        }

        const p2 = getS().players[targetId2];
        const cleanName = p2 && p2.name ? String(p2.name) : q;

        dmPushLine(withId, "Система", isBoomerUiMode()
          ? `Вы пригласили ${cleanName} в личные сообщения.`
          : `Ты позвал(а) ${cleanName} в личку.`);
        UI.pushSystem(systemSay("systemEvents", "dmInvite", { name: getS().me.name, guest: cleanName, target: target.name }));

        getS().dm.inviteOpen = false;
        closeInviteList();
        UI.renderDM();
      }

      send.onclick = doInvite;

      inp.addEventListener("input", () => {
        renderInviteList(inp.value || "");
      });

      inp.addEventListener("focus", () => {
        renderInviteList(inp.value || "");
      });

      inp.addEventListener("blur", () => {
        // Delay so click on list registers
        setTimeout(() => closeInviteList(), 120);
      });

      // Click outside to hide dropdown
      const handleClickOutside = (e) => {
        if (!listEl || listEl.isConnected !== true || !inp || inp.isConnected !== true) {
          closeInviteList();
          return;
        }
        if (listEl.style.display === "none") return;
        if (!inp.contains(e.target) && !listEl.contains(e.target)) {
          closeInviteList();
        }
      };
      // Replace any previous handler to avoid accumulation
      try {
        if (inp && inp.__dmInviteOutsideHandler) {
          document.removeEventListener("click", inp.__dmInviteOutsideHandler, true);
        }
        inp.__dmInviteOutsideHandler = handleClickOutside;
      } catch (_) {}
      document.addEventListener("click", handleClickOutside, true);

      inp.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          closeInviteList();
          return;
        }
        if (e.key === "ArrowDown") {
          if (inviteItems.length) {
            inviteActive = Math.min(inviteItems.length - 1, inviteActive + 1);
            renderInviteList(inp.value || "");
            e.preventDefault();
          }
          return;
        }
        if (e.key === "ArrowUp") {
          if (inviteItems.length) {
            inviteActive = Math.max(0, inviteActive - 1);
            renderInviteList(inp.value || "");
            e.preventDefault();
          }
          return;
        }
        if (e.key === "Enter") {
          if (inviteItems.length) {
            const it = inviteItems[inviteActive] || null;
            if (it) inp.value = it.name;
            closeInviteList();
            e.preventDefault();
          }
          doInvite();
          return;
        }
      });

      row.appendChild(inp);
      row.appendChild(send);
      actions.appendChild(row);

      setTimeout(() => {
        inp.focus();
        renderInviteList(inp.value || "");
      }, 0);
    }

    const dmInput = $("dmInput");
    const dmSend = $("dmSend");
    if (dmInput && dmSend && !dmInput.__enterHooked) {
      dmInput.__enterHooked = true;
      dmSend.onclick = () => {
        const text = (dmInput.value || "").trim();
        if (!text) return;
        const curId = (getS().dm && getS().dm.withId) ? getS().dm.withId : withId;
        if (!curId) return;
        const target = getS().players[curId];
        const ownText = appendOrdinaryDmComposerText(curId, text);
        try {
          if (Game.__A && typeof Game.__A.handleBattleProvocationZeroPoints === "function") {
            Game.__A.handleBattleProvocationZeroPoints({
              senderId: "me",
              text,
              channel: "dm"
            });
          }
        } catch (_) {}

        // --- Агрессия toxic/bandit в DM ---
        (function() {
          // 1. Проверка агрессии: только если target.role === "toxic" или "bandit", и это первое сообщение игрока в личке, и не было агрессии ранее
          const S = getS();
          const target = S.players[curId];
          S.dm.agroStarted = S.dm.agroStarted || {};
          if ((target && (target.role === "toxic" || target.role === "bandit"))
              && !S.dm.agroStarted[curId]) {
            // Считаем количество сообщений от me в этой DM
            const logs = (S.dm.logs && S.dm.logs[curId]) || [];
            const myName = S.me && S.me.name;
            let countMine = 0;
            for (let i = 0; i < logs.length; ++i) {
              if (logs[i] && logs[i].from === myName) countMine++;
            }
            if (countMine === 1) {
              // Только на первое сообщение!
              // Запрещаем повторную агрессию
              S.dm.agroStarted[curId] = true;
              // Инициируем конфликт
              // Для bandit: обчистить 💰 до нуля происходит НЕ здесь, а в conflict-core.js при ответке (fromThem === true)
              // чтобы не было дублирования логики в DM.
              if (Game.Conflict && typeof Game.Conflict.incoming === "function") {
                Game.Conflict.incoming(curId);
              } else if (Game.Conflict && typeof Game.Conflict.startWith === "function") {
                Game.Conflict.startWith(curId);
              }
              if (UI.openBattlesAndScroll) UI.openBattlesAndScroll();
              requestAll();
            }
          }
        })();
        // --- END агрессия toxic/bandit ---

        if (target && target.role === "cop" && Game.NPC && typeof Game.NPC.generateCopReply === "function") {
          const reply = Game.NPC.generateCopReply(text);
          if (reply) {
            dmPushLine(curId, target.name, reply);
          }
          dmInput.value = "";
          UI.renderDM();
          requestAll();
          return;
        }
        if (target && target.role === "mafia") {
          // Per spec: mafia immediate trap DM and start battle
          const mafiaName = "Аркадий Петрович";
          const reply = isBoomerUiMode()
            ? "Вы пишете мне? Тогда поговорим лично."
            : "Ты мне пишешь? Тогда поговорим лично.";
          dmPushLine(curId, mafiaName, reply);
          dmInput.value = "";
          UI.renderDM();
          // Start incoming battle with mafia
          try {
            if (Game.Conflict && typeof Game.Conflict.incoming === "function") {
              Game.Conflict.incoming(curId);
            } else if (Game.Conflict && typeof Game.Conflict.startWith === "function") {
              Game.Conflict.startWith(curId);
            }
          } catch (_) {}
          requestAll();
          return;
        }
        if (target && target.npc && target.role !== "cop" && target.role !== "mafia") {
          try {
            if (Game.__A && typeof Game.__A.isNpcJailed === "function" && Game.__A.isNpcJailed(target.id)) {
              UI.renderDM();
              dmInput.value = "";
              requestAll();
              captureOwnDmComposerText(curId, ownText);
              return;
            }
          } catch (_) {}
          const N = Game.NPC || null;
          let reply = "";
          if (N) {
            const S2 = getS();
            const vq = S2.dm && S2.dm.villainQuestion ? S2.dm.villainQuestion : null;
            const hasQuestion = vq && vq[curId];
            if ((target.role === "toxic" || target.role === "bandit") && hasQuestion) {
              reply = (typeof N.generateVillainChallenge === "function") ? N.generateVillainChallenge(target) : "";
              if (vq) vq[curId] = false;
            } else if (target.role === "toxic" || target.role === "bandit") {
              reply = (typeof N.generateAggroDMLine === "function") ? N.generateAggroDMLine(target) : "";
            } else if (typeof N.generateDmLine === "function") {
              reply = N.generateDmLine(target, { source: "dm", block: "neutral", channel: "dm" });
            }
          }
          if (reply) dmPushLine(curId, target.name, reply);
        }
        UI.renderDM();
        dmInput.value = "";
        captureOwnDmComposerText(curId, ownText);
      };
      dmInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) dmSend.click();
      });
    }

    const extra = $("dmExtraRow");
    const hint = $("reportHint");
    const reportSurfaceCopy = resolveDmReportSurfaceCopy();

    if (isCop) {
      // Cop report flow: button → input with dropdown → submit → collapse and scroll to cop message.
      UI._copReport = UI._copReport || { open:false, q:"", sel:0, list:[], dropdownOpen:false };

      if (extra) extra.classList.remove("hidden");
      if (hint) hint.textContent = reportSurfaceCopy.hint;

      if (extra) {
        extra.innerHTML = "";
        extra.style.display = "flex";
        extra.style.gap = "8px";
        extra.style.alignItems = "center";
        extra.style.flexWrap = "wrap";

        const state = UI._copReport;

        const closeDropdown = () => {
          state.dropdownOpen = false;
          const el = document.getElementById("reportList");
          if (el) el.style.display = "none";
        };

        const ensureDropdown = (inputEl) => {
          let listWrap = document.getElementById("reportList");
          if (!listWrap) {
            listWrap = document.createElement("div");
            listWrap.id = "reportList";
            listWrap.className = "mention-list";
            listWrap.style.position = "fixed";
            listWrap.style.zIndex = "9999";
            document.body.appendChild(listWrap);
          }
          const isReportable = (p) => {
            if (!p || !p.name) return false;
            if (p.isMe || p.id === "me") return false;
            try {
              if (Game.__A && typeof Game.__A.isNpcJailed === "function") {
                if (Game.__A.isNpcJailed(p.id)) return false;
              }
              if (Game.__A && typeof Game.__A.hasReported === "function") {
                const role = String(p.role || "");
                if (role === "toxic" || role === "bandit" || role === "mafia") {
                  if (Game.__A.hasReported(p.id)) return false;
                }
              }
            } catch (_) {}
            return true;
          };
          const getReportables = () => Object.values(getS().players || {}).filter(isReportable);
          const position = () => {
            if (!inputEl) return;
            const rect = inputEl.getBoundingClientRect();
            listWrap.style.left = `${rect.left}px`;
            listWrap.style.top = `${rect.bottom + 4}px`;
            listWrap.style.width = `${Math.max(rect.width, 220)}px`;
          };
          const render = () => {
            const q = String(state.q || "").trim().toLowerCase();
            const base = getReportables();
            const list = q ? base.filter(p => String(p.name || "").toLowerCase().includes(q)) : base;
            state.list = list;
            state.sel = Math.max(0, Math.min(state.sel || 0, Math.max(0, list.length - 1)));
            listWrap.innerHTML = "";

            if (!list.length) {
              const it = document.createElement("div");
              it.className = "mention-item";
              it.textContent = "Тут пусто.";
              listWrap.appendChild(it);
              listWrap.style.display = "block";
              position();
              return;
            }

            list.forEach((p, idx) => {
              const it = document.createElement("div");
              it.className = "mention-item" + (idx === (state.sel || 0) ? " active" : "");
              it.textContent = String(p.name || "");
              it.onclick = (e) => {
                stop(e);
                state.q = String(p.name || "");
                state.sel = idx;
                if (inputEl) inputEl.value = state.q;
                // Ensure local clear button becomes visible immediately (no chat render needed).
                try {
                  const cb = document.getElementById("reportClearBtn");
                  if (cb) cb.style.display = state.q.trim() ? "" : "none";
                } catch (_) {}
                state.dropdownOpen = false;
                listWrap.style.display = "none";
              };
              listWrap.appendChild(it);
            });
            listWrap.style.display = "block";
            position();
          };

          // Replace outside click handler (avoid leaks)
          const handleOutside = (e) => {
            if (!state.dropdownOpen) return;
            if (!inputEl || inputEl.isConnected !== true || !listWrap || listWrap.isConnected !== true) {
              closeDropdown();
              return;
            }
            if (!inputEl.contains(e.target) && !listWrap.contains(e.target)) {
              closeDropdown();
            }
          };
          try {
            if (state._outsideHandler) document.removeEventListener("click", state._outsideHandler, true);
          } catch (_) {}
          state._outsideHandler = handleOutside;
          document.addEventListener("click", handleOutside, true);

          return { listWrap, render, position };
        };

        const focusCopLine = () => {
          try {
            const box = $("dmLog");
            if (!box) return;
            box.scrollTop = 0;
            const copName = String(target && target.name ? target.name : "Коп");
            const lines = Array.from(box.querySelectorAll(".dmLine"));
            const hit = lines.slice().reverse().find(el => {
              const t = String(el.textContent || "").trim().toLowerCase();
              return copName && t.startsWith(copName.toLowerCase() + ":");
            }) || null;
            if (hit) {
              try { hit.classList.remove("focusFlash"); } catch (_) {}
              hit.scrollIntoView({ block: "start", behavior: "smooth" });
              hit.classList.add("focusFlash");
              setTimeout(() => { try { hit.classList.remove("focusFlash"); } catch (_) {} }, 1200);
            }
          } catch (_) {}
        };

        if (!state.open) {
          const openBtn = document.createElement("button");
          openBtn.id = "reportOpenBtn";
          openBtn.type = "button";
          openBtn.className = "btn";
          openBtn.textContent = resolveDmActionLabel("dm.report.open");
          openBtn.onclick = (e) => {
            stop(e);
            state.open = true;
            state.dropdownOpen = true;
            state.sel = 0;
            UI.renderDM();
            requestAll();
            setTimeout(() => {
              try {
                const inp = document.getElementById("reportInput");
                if (inp) inp.focus();
                // Open list immediately
                state.dropdownOpen = true;
                const dd = ensureDropdown(inp);
                if (dd) dd.render();
              } catch (_) {}
            }, 0);
          };
          extra.appendChild(openBtn);
        } else {
          const inputWrap = document.createElement("div");
          inputWrap.style.position = "relative";
          inputWrap.style.display = "flex";
          inputWrap.style.alignItems = "center";
          inputWrap.style.flex = "1";
          inputWrap.style.minWidth = "220px";

          const input = document.createElement("input");
          input.id = "reportInput";
          input.type = "text";
          input.className = "input";
          input.placeholder = reportSurfaceCopy.placeholder;
          input.autocomplete = "off";
          input.value = String(state.q || "");
          // Prevent global auto-clear wrapper (we provide an in-field clear)
          try { input.dataset.noAutoClear = "1"; } catch (_) {}
          try { input.__clearBtnAdded = true; } catch (_) {}
          input.style.paddingRight = "28px";
          input.style.flex = "1";
          input.style.minWidth = "0";

          const clearBtn = document.createElement("button");
          clearBtn.id = "reportClearBtn";
          clearBtn.type = "button";
          clearBtn.className = "btn small";
          clearBtn.textContent = "×";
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
            stop(e);
            state.q = "";
            input.value = "";
            clearBtn.style.display = "none";
            state.dropdownOpen = true;
            const dd = ensureDropdown(input);
            if (dd) dd.render();
            input.focus();
          };

          inputWrap.appendChild(input);
          inputWrap.appendChild(clearBtn);
          extra.appendChild(inputWrap);

          const submitBtn = document.createElement("button");
          submitBtn.id = "reportBtn";
          submitBtn.type = "button";
          submitBtn.className = "btn";
          const getReportUiState = () => state.reportUi || { status: "idle" };
          const setReportUiState = (patch) => {
            state.reportUi = Object.assign({}, getReportUiState(), patch);
            renderSubmitButton();
          };
          const clearReportWakeTimer = () => {
            if (!state.reportWakeTimer) return;
            try { clearTimeout(state.reportWakeTimer); } catch (_) {}
            state.reportWakeTimer = null;
          };
          const selectedCopId = () => (target && target.id) ? target.id : withId;
          const getAuthoritativeReportUiState = () => {
            const uiState = getReportUiState();
            const copId = selectedCopId();
            const pending = uiState.status === "pending" && uiState.pendingId
              && Game.__A && typeof Game.__A.getPendingReport === "function"
              ? Game.__A.getPendingReport(uiState.pendingId)
              : null;
            if (pending && !pending.resolved) return uiState;
            if (Game.__A && typeof Game.__A.isCopBusyById === "function" && Game.__A.isCopBusyById(copId)) {
              return Object.assign({}, uiState, { status: "cooldown", copId });
            }
            return Object.assign({}, uiState, { status: "idle", pendingId: null, copId });
          };
          const scheduleReportWake = (copId) => {
            clearReportWakeTimer();
            if (!Game.__A || typeof Game.__A.getReportCooldownLeftMsForCop !== "function") return;
            const left = Math.max(0, Number(Game.__A.getReportCooldownLeftMsForCop(copId)) || 0);
            if (!left) return;
            state.reportWakeTimer = setTimeout(() => {
              state.reportWakeTimer = null;
              renderSubmitButton();
            }, Math.min(left + 25, 5 * 60 * 1000));
          };
          const renderSubmitButton = () => {
            const uiState = getAuthoritativeReportUiState();
            state.reportUi = uiState;
            if (uiState.status === "pending") {
              submitBtn.textContent = resolveDmActionLabel("dm.report.submit", null, "pending");
              submitBtn.disabled = true;
            } else if (uiState.status === "cooldown") {
              submitBtn.textContent = resolveDmActionLabel("dm.report.submit", null, "cooldown");
              submitBtn.disabled = true;
              scheduleReportWake(uiState.copId);
            } else {
              submitBtn.textContent = resolveDmActionLabel("dm.report.submit", null, "idle");
              submitBtn.disabled = false;
              clearReportWakeTimer();
            }
          };
          renderSubmitButton();
          submitBtn.onclick = (e) => {
            stop(e);
            const q0 = String(input.value || "").trim();
            if (!q0) {
              if (UI && typeof UI.showActionToast === "function") UI.showActionToast(submitBtn, resolveProfileCopy("argument.select.player", "Выбери игрока."));
              return;
            }
            if (!Game.__A || typeof Game.__A.applyReportByRole !== "function") return;
            const reportUi = getAuthoritativeReportUiState();
            const copId = selectedCopId();
            const targetId = target && target.id;
            if (reportUi.status === "pending") {
              try {
                console.warn("UI_REPORT_SUBMIT_BLOCKED_V1", { copId, targetId, reason: "pending_exists" });
              } catch (_) {}
              return;
            }
            if (reportUi.status === "cooldown") {
              try {
                console.warn("UI_REPORT_SUBMIT_BLOCKED_V1", { copId, targetId, reason: "cooldown" });
              } catch (_) {}
              return;
            }
            setReportUiState({ status: "pending", copId, targetId, reason: "submitted", pendingId: null });
            try {
              console.warn("UI_REPORT_SUBMIT_DISABLED_V1", { copId, targetId, pendingId: null, reason: "submitted" });
            } catch (_) {}
            const result = Game.__A.applyReportByRole(q0, { copId });
            const handlePendingResult = (res) => {
              if (!res || !res.pendingId) return;
              const copName = (target && target.name) ? target.name : "Коп";
              try {
                if (copId) Game.__A.pushDm(copId, copName, systemSay("notifications", "reportPending"), { isSystem: true, playerId: copId });
              } catch (_) {}
              const now = Date.now();
              const resolveAt = Number(res.resolveAtMs) || (now + 800);
              const delayMs = Math.max(50, resolveAt - now + 50);
              try {
                console.warn("UI_REPORT_PENDING_UI_V1", { pendingId: res.pendingId, resolveAtMs: resolveAt, delayMs });
              } catch (_) {}
              setReportUiState({ status: "pending", pendingId: res.pendingId, copId, targetId });
              const runResolve = async () => {
                let resolved = null;
                try {
                  if (Game.__A && typeof Game.__A.resolveReport === "function") {
                    const maybePromise = Game.__A.resolveReport(res.pendingId);
                    resolved = (maybePromise && typeof maybePromise.then === "function") ? await maybePromise : maybePromise;
                  }
                } catch (_) {}
                try {
                  console.warn("UI_REPORT_RESOLVE_DONE_V1", { pendingId: res.pendingId, ok: resolved && resolved.ok, reasonCode: resolved && resolved.reasonCode });
                } catch (_) {}
                const resolvedCopId = res.copId || copId;
                const status = Game.__A && typeof Game.__A.isCopBusyById === "function" && Game.__A.isCopBusyById(resolvedCopId) ? "cooldown" : "idle";
                setReportUiState({ status, pendingId: null, copId: resolvedCopId, targetId: res.targetId || targetId, reason: resolved && resolved.reasonCode });
                try {
                  console.warn("UI_REPORT_SUBMIT_REENABLED_V1", { copId: res.copId || copId, targetId: res.targetId || targetId, reason: "resolved" });
                } catch (_) {}
                UI.renderDM();
                requestAll();
                setTimeout(() => focusCopLine(), 0);
              };
              setTimeout(runResolve, delayMs);
            };
            if (result && result.ok && (result.reasonCode === "pending" || result.reasonCode === "pending_exists")) {
              if (result.reasonCode === "pending_exists") {
                try {
                  console.warn("UI_REPORT_SUBMIT_BLOCKED_V1", { copId, targetId, reason: "pending_exists" });
                } catch (_) {}
              }
              handlePendingResult(result);
            } else if (result && result.ok) {
              const status = Game.__A && typeof Game.__A.isCopBusyById === "function" && Game.__A.isCopBusyById(copId) ? "cooldown" : "idle";
              setReportUiState({ status, pendingId: null, copId, targetId, reason: result.reasonCode });
              try {
                console.warn("UI_REPORT_SUBMIT_REENABLED_V1", { copId, targetId, reason: "resolved" });
              } catch (_) {}
            } else if (result && !result.ok) {
              try {
                console.warn("UI_REPORT_SUBMIT_BLOCKED_V1", { copId, targetId, reason: result.reason || "unknown" });
              } catch (_) {}
              const status = Game.__A && typeof Game.__A.isCopBusyById === "function" && Game.__A.isCopBusyById(copId) ? "cooldown" : "idle";
              setReportUiState({ status, pendingId: null, copId, targetId, reason: result.reason });
            }

            state.q = "";
            state.sel = 0;
            state.open = true;
            state.dropdownOpen = false;
            // keep the button in place instead of collapsing the form

            try {
              if (result && result.ok && UI && typeof UI.renderBattles === "function") UI.renderBattles();
            } catch (_) {}

            UI.renderDM();
            requestAll();
            setTimeout(() => focusCopLine(), 0);
          };
          extra.appendChild(submitBtn);

          // Keep hint at the end of the row (as a pill)
          if (hint) extra.appendChild(hint);

          // Dropdown behavior
          const dd = ensureDropdown(input);
          const renderNow = () => { try { if (dd && dd.render) dd.render(); } catch (_) {} };

          input.addEventListener("focus", () => {
            state.dropdownOpen = true;
            renderNow();
          });
          input.addEventListener("click", (e) => {
            stop(e);
            state.dropdownOpen = true;
            renderNow();
          });
          input.addEventListener("input", () => {
            state.q = String(input.value || "");
            clearBtn.style.display = input.value.trim() ? "" : "none";
            state.dropdownOpen = true;
            renderNow();
          });
          input.addEventListener("keydown", (e) => {
            if (e.key === "Escape") { stop(e); state.dropdownOpen = false; closeDropdown(); return; }
            if (e.key === "ArrowDown") { stop(e); state.sel = (state.sel || 0) + 1; renderNow(); return; }
            if (e.key === "ArrowUp") { stop(e); state.sel = Math.max(0, (state.sel || 0) - 1); renderNow(); return; }
            if (e.key === "Enter") {
              stop(e);
              // If dropdown has items and current value differs from selected, snap to it first.
              const list = Array.isArray(state.list) ? state.list : [];
              if (list.length > 0) {
                const idx = Math.max(0, Math.min(state.sel || 0, list.length - 1));
                const nextName = String(list[idx] && list[idx].name ? list[idx].name : "");
                if (nextName && String(input.value || "") !== nextName) {
                  state.q = nextName;
                  input.value = nextName;
                  clearBtn.style.display = nextName.trim() ? "" : "none";
                  state.dropdownOpen = false;
                  closeDropdown();
                  return;
                }
              }
              // Otherwise submit
              submitBtn.click();
            }
          });

          // Initial open: show list immediately
          if (state.dropdownOpen) {
            try { renderNow(); } catch (_) {}
          }
        }
      }
    } else {
      if (extra) extra.classList.add("hidden");
    }
  };

})();
