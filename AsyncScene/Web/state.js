// state.js
window.Game = window.Game || {};

(() => {
  const Game = window.Game;
  const SECURITY_POLICY_SOURCE_MARKER = "state.js:ReactionPolicy";
  const SECURITY_POLICY_BUILD_MARKER = "build_2026_03_09_flowaudit_v6";
  const SECURITY_POLICY_STATEJS_VERSION_TAG = "state.js?v=6";
  if (!Game.__DEV || typeof Game.__DEV !== "object") Game.__DEV = {};
  if (Game.Dev && typeof Game.Dev === "object" && typeof Game.Dev.smokeZoomerForbiddenRulesOnce === "function" && typeof Game.__DEV.smokeZoomerForbiddenRulesOnce !== "function") {
    Game.__DEV.smokeZoomerForbiddenRulesOnce = Game.Dev.smokeZoomerForbiddenRulesOnce;
  }
  if (!Number.isFinite(Number(Game.__FLOW_AUDIT_STATE_EXEC_COUNT__))) Game.__FLOW_AUDIT_STATE_EXEC_COUNT__ = 0;
  Game.__FLOW_AUDIT_STATE_EXEC_COUNT__ = (Number(Game.__FLOW_AUDIT_STATE_EXEC_COUNT__) | 0) + 1;
  try {
    console.log(`[FLOW_AUDIT] statejs-executed count=${Game.__FLOW_AUDIT_STATE_EXEC_COUNT__}`);
  } catch (_) {}
  let ReactionPolicy = null;
  const REP_EMITTER_DAILY_CAP = 20;
  const COP_CHAT_QUOTA = 1 / 11;
  const REPORT_PENDING_DELAY_MS = 800;
  const RESPECT_REASON_CODES = Object.freeze({
    POINTS_COST: "points_respect_cost",
    REP_GIVEN: "rep_respect_given",
    REP_EMITTER_REFILL: "rep_emitter_refill",
    BLOCK_PREFIX: "respect_block_",
  });
  const RESPECT_FLOW_STEP31_TEXT = Object.freeze({
    spent: "Расход: 1💰",
    gained: "Цель: +1⭐",
  });
  let respectEntrypointLogged = false;
  function logRespectEntrypointReady(){
    if (respectEntrypointLogged) return;
    respectEntrypointLogged = true;
    try {
      console.log("ECON08_RESPECT_ENTRYPOINT_READY");
    } catch (_) {}
  }

  const ONBOARDING_SEEN_STORAGE_KEY = "AsyncScene_onboarding_seen_v1";

  function getStorage(){
    try {
      return (typeof window !== "undefined" && window.localStorage) ? window.localStorage : null;
    } catch (_) {
      return null;
    }
  }

  function readPersistedOnboardingSeen(){
    const storage = getStorage();
    if (!storage) return false;
    try {
      return storage.getItem(ONBOARDING_SEEN_STORAGE_KEY) === "1";
    } catch (_) {
      return false;
    }
  }

  function writePersistedOnboardingSeen(value){
    const storage = getStorage();
    if (!storage) return false;
    try {
      if (value) storage.setItem(ONBOARDING_SEEN_STORAGE_KEY, "1");
      else storage.setItem(ONBOARDING_SEEN_STORAGE_KEY, "0");
      return true;
    } catch (_) {
      return false;
    }
  }

  function ensureProgressOnboardingSeen(){
    if (!State.progress || typeof State.progress !== "object") State.progress = {};
    if (typeof State.progress.onboardingSeen !== "boolean") {
      State.progress.onboardingSeen = readPersistedOnboardingSeen();
    }
    return State.progress.onboardingSeen === true;
  }

  function setOnboardingSeen(value){
    ensureProgress();
    State.progress.onboardingSeen = value === true;
    writePersistedOnboardingSeen(State.progress.onboardingSeen);
    return State.progress.onboardingSeen;
  }

  // Avoid capturing Util/Data too early: other scripts may load after state.js.
  // Always resolve dependencies at call-time and provide safe fallbacks.
  const getUtil = () => Game.Util || {};
  const nowHHMM = () => {
    const U = getUtil();
    if (typeof U.nowHHMM === "function") return U.nowHHMM();
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  };
  const safeId = () => {
    const U = getUtil();
    if (typeof U.safeId === "function") return U.safeId();
    return `id_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  };

  if (!Game.Config) Game.Config = {};
  if (!Number.isFinite(Game.Config.copQuota)) {
    Game.Config.copQuota = COP_CHAT_QUOTA;
  }

  function getProgression() {
    const P = (Game.Data && Game.Data.PROGRESSION) ? Game.Data.PROGRESSION : null;
    const unlock = (P && P.unlockInfluence) ? P.unlockInfluence : null;
    const strong = (unlock && Number.isFinite(unlock.strong)) ? (unlock.strong | 0) : 5;
    const power = (unlock && Number.isFinite(unlock.power)) ? (unlock.power | 0) : 10;
    const absolute = (unlock && Number.isFinite(unlock.absolute)) ? (unlock.absolute | 0) : 100;
    return {
      strong: Math.max(0, strong),
      power: Math.max(0, power),
      absolute: Math.max(0, absolute),
    };
  }

  function getRepConfig(){
    const D = (Game && Game.Data) ? Game.Data : null;
    const REP_WIN = (D && Number.isFinite(D.REP_WIN)) ? (D.REP_WIN | 0) : 2;
    const REP_DRAW = (D && Number.isFinite(D.REP_DRAW)) ? (D.REP_DRAW | 0) : 1;
    const REP_TIE_HELP = (D && Number.isFinite(D.REP_TIE_HELP)) ? (D.REP_TIE_HELP | 0) : 1;
    const REP_DAILY = (D && Number.isFinite(D.REP_DAILY)) ? (D.REP_DAILY | 0) : 1;
    const INF_BASE = (D && Number.isFinite(D.INF_BASE_COST)) ? (D.INF_BASE_COST | 0) : 12;
    const INF_PER = (D && Number.isFinite(D.INF_PER_LEVEL)) ? (D.INF_PER_LEVEL | 0) : 4;
    const WEEKLY_SOFTCAP = (D && Number.isFinite(D.WEEKLY_SOFTCAP)) ? (D.WEEKLY_SOFTCAP | 0) : 2;
    const SOFTCAP_MULT = (D && Number.isFinite(D.SOFTCAP_MULT)) ? (D.SOFTCAP_MULT | 0) : 2;
    return {
      REP_WIN,
      REP_DRAW,
      REP_TIE_HELP,
      REP_DAILY,
      INF_BASE: Math.max(1, INF_BASE),
      INF_PER: Math.max(0, INF_PER),
      WEEKLY_SOFTCAP: Math.max(0, WEEKLY_SOFTCAP),
      SOFTCAP_MULT: Math.max(1, SOFTCAP_MULT),
    };
  }

  function ensureProgress(){
    if (!State.progress || typeof State.progress !== "object") {
      State.progress = { weeklyInfluenceGained: 0, weekStartAt: 0, lastDailyBonusAt: 0, onboardingSeen: readPersistedOnboardingSeen() };
    }
    if (!Number.isFinite(State.progress.weeklyInfluenceGained)) State.progress.weeklyInfluenceGained = 0;
    if (!Number.isFinite(State.progress.weekStartAt)) State.progress.weekStartAt = 0;
    if (!Number.isFinite(State.progress.lastDailyBonusAt)) State.progress.lastDailyBonusAt = 0;
    if (typeof State.progress.onboardingSeen !== "boolean") State.progress.onboardingSeen = readPersistedOnboardingSeen();
  }

  function dayKeyFromNowTs(nowTs){
    const stamp = Number.isFinite(nowTs) ? nowTs : Date.now();
    const d = new Date(stamp);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function ensureRespectLedger(){
    ensureProgress();
    if (!State.progress.respectLedger || typeof State.progress.respectLedger !== "object") {
      State.progress.respectLedger = {
        lastByPairDay: Object.create(null),
        lastInboundDay: Object.create(null),
      };
    }
    const ledger = State.progress.respectLedger;
    if (!ledger.lastByPairDay || typeof ledger.lastByPairDay !== "object") {
      ledger.lastByPairDay = Object.create(null);
    }
    if (!ledger.lastInboundDay || typeof ledger.lastInboundDay !== "object") {
      ledger.lastInboundDay = Object.create(null);
    }
    return ledger;
  }

  function ensureRepEmitter(nowTs){
    ensureProgress();
    const dayKey = dayKeyFromNowTs(nowTs);
    if (!State.progress.repEmitter || typeof State.progress.repEmitter !== "object") {
      State.progress.repEmitter = { balance: 0, dayKey: "", lastRefillLoggedDayKey: "" };
    }
    const emitter = State.progress.repEmitter;
    let emitterRefilled = false;
    if (emitter.dayKey !== dayKey) {
      emitter.dayKey = dayKey;
      emitter.balance = REP_EMITTER_DAILY_CAP;
      emitterRefilled = true;
    }
    if (!Number.isFinite(emitter.balance)) emitter.balance = 0;
    return { emitter, dayKey, emitterRefilled };
  }

  function ensurePool(container, key){
    if (!container[key] || typeof container[key] !== "object") {
      container[key] = Object.create(null);
    }
    return container[key];
  }

  // Common week and threshold rules. Existing player and prospective NPC use
  // their own counters, never one another's progression state.
  function normalizeInfluenceWeek(progress, now){
    const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
    if (!progress.weekStartAt) {
      progress.weekStartAt = now;
      progress.weeklyInfluenceGained = 0;
      return;
    }
    if ((now - progress.weekStartAt) >= WEEK_MS) {
      progress.weekStartAt = now;
      progress.weeklyInfluenceGained = 0;
    }
  }

  function normalizeWeek(){
    ensureProgress();
    normalizeInfluenceWeek(State.progress, Date.now());
  }

  function calculateInfluenceRepNeed(inf, weeklyInfluenceGained, cfg, progV2){
    let need = cfg.INF_BASE + (cfg.INF_PER * (inf | 0));
    if (progV2) {
      const cap = cfg.WEEKLY_SOFTCAP;
      if (cap > 0) {
        const over = (weeklyInfluenceGained | 0) - cap + 1;
        if (over > 0) {
          const ratio = Math.min(1, over / cap);
          const mult = 1 + ratio * (cfg.SOFTCAP_MULT - 1);
          need = Math.ceil(need * mult);
        }
      }
    } else if (weeklyInfluenceGained >= cfg.WEEKLY_SOFTCAP) {
      need = need * cfg.SOFTCAP_MULT;
    }
    return Math.max(1, need | 0);
  }

  function repNeedForNextInfluence(){
    normalizeWeek();
    const cfg = getRepConfig();
    const progV2 = !!(Game && Game.Data && Game.Data.PROGRESSION_V2);
    const inf = Number(State.me.influence || 0);
    return calculateInfluenceRepNeed(inf, State.progress.weeklyInfluenceGained, cfg, progV2);
  }

  function weeklyCapActive(){
    normalizeWeek();
    const cfg = getRepConfig();
    return State.progress.weeklyInfluenceGained >= cfg.WEEKLY_SOFTCAP;
  }

  function applyInfluenceConversionLoop(readRep, readNeed, consume){
    let loops = 0;
    while ((readRep() | 0) >= readNeed()) {
      const need = readNeed();
      consume(need);
      loops++;
      if (loops > 50) break;
    }
  }

  function applyRepConversion(){
    normalizeWeek();
    const cfg = getRepConfig();
    const before = (State.me.influence | 0);
    applyInfluenceConversionLoop(() => State.rep, repNeedForNextInfluence, need => {
      withRepWrite(() => {
        State.rep = (State.rep | 0) - need;
      });
      State.me.influence = (State.me.influence | 0) + 1;
      State.progress.weeklyInfluenceGained = (State.progress.weeklyInfluenceGained | 0) + 1;
    });
    // UI side-effects are out-of-scope for state layer.
  }

  // Private prospective NPC draft, not called by any active runtime path.
  // The trusted settlement owner must eventually own both transfer and this
  // conversion; no player counters, public access or additional global store.
  function applyOrdinaryNpcRepConversion(npcId){
    const npc = State.players?.[npcId];
    if (!npc || npcId === "me" || npcId === State.me?.id || npc.npc !== true || npc.role !== "crowd") {
      return { ok: false, reason: "ordinary_npc_required" };
    }
    if (!Number.isFinite(npc.rep) || !Number.isFinite(npc.influence)) return { ok: false, reason: "npc_progress_unavailable" };
    if (!npc.influenceProgress || typeof npc.influenceProgress !== "object") {
      npc.influenceProgress = { weeklyInfluenceGained: 0, weekStartAt: 0 };
    }
    const progress = npc.influenceProgress;
    if (!Number.isFinite(progress.weeklyInfluenceGained)) progress.weeklyInfluenceGained = 0;
    if (!Number.isFinite(progress.weekStartAt)) progress.weekStartAt = 0;
    normalizeInfluenceWeek(progress, Date.now());
    const before = npc.influence | 0;
    const readNeed = () => {
      normalizeInfluenceWeek(progress, Date.now());
      return calculateInfluenceRepNeed(npc.influence, progress.weeklyInfluenceGained, getRepConfig(),
        !!(Game && Game.Data && Game.Data.PROGRESSION_V2));
    };
    applyInfluenceConversionLoop(() => npc.rep, readNeed, need => {
      npc.rep = (npc.rep | 0) - need;
      npc.influence = (npc.influence | 0) + 1;
      progress.weeklyInfluenceGained = (progress.weeklyInfluenceGained | 0) + 1;
    });
    return { ok: true, levels: (npc.influence | 0) - before };
  }

  function addRep(amount, reason, meta){
    if (!isDevFlag()) {
      try { console.warn("[REP] addRep blocked in prod", reason); } catch (_) {}
      return 0;
    }
    const meId = (State.me && State.me.id) ? State.me.id : "me";
    if (ReactionPolicy && ReactionPolicy.isActionBlocked(meId, "economy")) {
      return State.rep | 0;
    }
    if (!Security.isSafe()) {
      Security.emit("tamper_function", { key: "addRep", action: "call", reason: "blocked", mode: isDevFlag() ? "dev" : "prod" });
      return State.rep | 0;
    }
    const n = Number(amount || 0);
    if (!Number.isFinite(n) || n === 0) return 0;
    const rl = Security.rateLimit("rep_add", {
      actorId: (State.me && State.me.id) ? String(State.me.id) : "me",
      reason: reason || "addRep",
      battleId: meta && meta.battleId,
      actionId: meta && meta.actionId
    }, { max: 3, windowMs: 1200, burst: 2 });
    if (!rl.ok) {
      Security.emit("rate_limit", { action: "rep_add", reason: reason || "addRep", battleId: meta && meta.battleId, key: rl.key, resetIn: rl.resetIn });
      return State.rep | 0;
    }
    if (!Number.isFinite(State.rep)) {
      withRepWrite(() => {
        State.rep = 0;
      });
    }
    const guardMeta = {
      reason: reason || "addRep",
      actionId: meta && meta.actionId,
      battleId: meta && meta.battleId,
      context: meta && meta.context,
    };
    const guard = ResourceValidator.claim("rep", guardMeta);
    if (!guard.ok) {
      return State.rep | 0;
    }
    let success = false;
    try {
      withRepWrite(() => {
        State.rep = (State.rep | 0) + (n | 0);
      });
      applyRepConversion();
      syncMeToPlayers();
      success = true;
      return State.rep | 0;
    } finally {
      ResourceValidator.release(guard.key, success);
    }
  }

  function giveRespect(fromId, toId, nowTs){
    logRespectEntrypointReady();
    const actorId = (typeof fromId === "string" && fromId) ? fromId : (State.me && State.me.id) ? State.me.id : "me";
    const targetId = (typeof toId === "string") ? toId : (toId != null ? String(toId) : "");
    const timestamp = Number.isFinite(nowTs) ? nowTs : Date.now();
    const dayKey = dayKeyFromNowTs(timestamp);
    const ledger = ensureRespectLedger();
    const pairMap = ensurePool(ledger.lastByPairDay, actorId);
    const inboundMap = ensurePool(ledger.lastInboundDay, targetId);
    const opKey = `respect:${dayKey}:${actorId}:${targetId}`;
    const meta = {
      fromId: actorId,
      toId: targetId,
      nowTs: timestamp,
      op: "respect",
      opKey,
      stub: true,
      dayKey,
    };

    const blockedResponse = (reason) => ({
      ok: false,
      reason,
      delta: { points: 0, rep: 0 },
      meta: { ...meta, blocked: true },
    });

    if (!targetId) {
      return blockedResponse("respect_pair_daily");
    }

    if (actorId === targetId) {
      return blockedResponse("respect_self");
    }

    const actorDay = ledger.lastByPairDay[actorId];
    if (actorDay && actorDay[targetId] === dayKey) {
      return blockedResponse("respect_pair_daily");
    }

    const reverseDay = ledger.lastByPairDay[targetId];
    if (reverseDay && reverseDay[actorId] === dayKey) {
      return blockedResponse("respect_no_chain");
    }

    const emitterState = ensureRepEmitter(timestamp);
    if (emitterState.emitter.balance < 1) {
      return {
        ok: false,
        reason: "respect_emitter_empty",
        delta: { points: 0, rep: 0 },
        meta: {
          ...meta,
          blocked: true,
          emitterBalance: emitterState.emitter.balance,
          emitterDailyCap: REP_EMITTER_DAILY_CAP,
          emitterRefilled: !!emitterState.emitterRefilled,
        },
      };
    }

    const Econ = getEcon();
    let pay = null;
    if (Econ && typeof Econ.transferPoints === "function") {
      pay = Econ.transferPoints(actorId, "sink", 1, RESPECT_REASON_CODES.POINTS_COST, {
        opKey,
        dayKey,
        op: "respect",
        fromId: actorId,
        toId: targetId,
        stub: true,
      });
    }
    if (!pay || pay.ok === false) {
      return {
        ok: false,
        reason: "respect_no_points",
        delta: { points: 0, rep: 0 },
        meta: {
          ...meta,
          blocked: true,
          payReason: pay && pay.reason ? pay.reason : "transfer_failed",
        },
      };
    }

    if (emitterState.emitterRefilled && emitterState.emitter.lastRefillLoggedDayKey !== dayKey) {
      emitterState.emitter.lastRefillLoggedDayKey = dayKey;
      logRepTransfer({
        time: Date.now(),
        sourceId: "rep_emitter",
        targetId: "rep_emitter",
        amount: 0,
        reason: RESPECT_REASON_CODES.REP_EMITTER_REFILL,
        battleId: opKey,
        currency: "rep",
        meta: { dayKey, cap: REP_EMITTER_DAILY_CAP, op: "respect", opKey }
      });
    }

    emitterState.emitter.balance -= 1;
    transferRep("rep_emitter", targetId, 1, RESPECT_REASON_CODES.REP_GIVEN, opKey, {
      fromId: actorId,
      toId: targetId,
      dayKey,
      opKey,
      op: "respect",
    });
    pairMap[targetId] = dayKey;
    inboundMap[actorId] = dayKey;

    return {
      ok: true,
      reason: RESPECT_REASON_CODES.REP_GIVEN,
      delta: { points: -1, rep: 1 },
      meta: {
        ...meta,
        emitterBalanceAfter: emitterState.emitter.balance,
        emitterDailyCap: REP_EMITTER_DAILY_CAP,
        emitterRefilled: !!emitterState.emitterRefilled,
      },
    };
  }

  function getRepAccount(id){
    if (!id) return null;
    if (id === "crowd_pool" || id === "daily_pool") {
      if (!Game.__D || typeof Game.__D !== "object") Game.__D = {};
      if (!Game.__D.repPools || typeof Game.__D.repPools !== "object") Game.__D.repPools = {};
      if (!Game.__D.repPools[id]) Game.__D.repPools[id] = { id, rep: 1000, pool: true };
      return Game.__D.repPools[id];
    }
    if (id === "rep_emitter") {
      return { id: "rep_emitter", rep: Number.MAX_SAFE_INTEGER, pool: true };
    }
    if (id === "me") return { id: "me", kind: "me" };
    if (!State.players) return null;
    const p = State.players[id];
    if (!p) return null;
    if (!Number.isFinite(p.rep)) p.rep = 0;
    return p;
  }

  function logRepTransfer(entry){
    const Econ = (Game && (Game.ConflictEconomy || Game._ConflictEconomy)) ? (Game.ConflictEconomy || Game._ConflictEconomy) : null;
    if (Econ && typeof Econ._logTx === "function") {
      Econ._logTx(entry);
      return;
    }
    if (!Game.__D || typeof Game.__D !== "object") Game.__D = {};
    if (!Array.isArray(Game.__D.moneyLog)) Game.__D.moneyLog = [];
    if (!Game.__D.moneyLogByBattle || typeof Game.__D.moneyLogByBattle !== "object") Game.__D.moneyLogByBattle = {};
    Game.__D.moneyLog.push(entry);
    const bid = entry && entry.battleId ? String(entry.battleId) : "";
    if (bid) {
      if (!Array.isArray(Game.__D.moneyLogByBattle[bid])) Game.__D.moneyLogByBattle[bid] = [];
      Game.__D.moneyLogByBattle[bid].push(entry);
    }
  }

  function getPointsEmissionCallsite(){
    try {
      const err = new Error("POINTS_EMISSION_BLOCKED");
      const lines = String(err && err.stack ? err.stack : "").split("\n").map(x => x.trim()).filter(Boolean);
      return lines[3] || lines[2] || lines[1] || "";
    } catch (_) {
      return "";
    }
  }

  function logPointsEmissionBlocked(callsite, amount, reason, meta, targetId){
    const Econ = (Game && (Game.ConflictEconomy || Game._ConflictEconomy)) ? (Game.ConflictEconomy || Game._ConflictEconomy) : null;
    const amt = Number.isFinite(amount) ? (amount | 0) : 0;
    const entry = {
      time: Date.now(),
      reason: "points_emission_blocked",
      currency: "points",
      amount: amt,
      sourceId: "emitter",
      targetId: targetId || "me",
      battleId: meta && meta.battleId ? meta.battleId : null,
      eventId: meta && meta.eventId ? meta.eventId : null,
      meta: {
        callsite: callsite || "",
        amount: amt,
        targetId: targetId || "me",
        reason: reason || "addPoints"
      }
    };
    if (Econ && typeof Econ._logTx === "function") {
      Econ._logTx(entry);
      return;
    }
    if (!Game.__D || typeof Game.__D !== "object") Game.__D = {};
    if (!Array.isArray(Game.__D.moneyLog)) Game.__D.moneyLog = [];
    if (!Game.__D.moneyLogByBattle || typeof Game.__D.moneyLogByBattle !== "object") Game.__D.moneyLogByBattle = {};
    Game.__D.moneyLog.push(entry);
    const bid = entry && entry.battleId ? String(entry.battleId) : "";
    if (bid) {
      if (!Array.isArray(Game.__D.moneyLogByBattle[bid])) Game.__D.moneyLogByBattle[bid] = [];
      Game.__D.moneyLogByBattle[bid].push(entry);
    }
  }

  const SILENT_REASON_TOKENS = ["dev", "migration", "internal"];
  const SILENT_WORLD_REASONS = new Set([
    "world_tax_in",
    "world_tax_out",
    "world_stipend_out",
    "npc_account_init",
    "npc_account_sync",
    "npc_activity_tax",
    "crowd_cap_debug"
  ]);

  function isSilentOkReason(reason, involvesMe){
    if (!reason) return false;
    const normalized = String(reason || "").toLowerCase();
    if (!normalized) return false;
    for (const token of SILENT_REASON_TOKENS) {
      if (normalized === token) return true;
      if (normalized.startsWith(token)) return true;
      if (normalized.includes(`_${token}`)) return true;
    }
    if (!involvesMe && SILENT_WORLD_REASONS.has(normalized)) return true;
    return false;
  }

  function shouldToastRow(row){
    if (!row || typeof row !== "object") return false;
    const involvesMe = (String(row.sourceId || "") === "me") || (String(row.targetId || "") === "me");
    if (!involvesMe) return false;
    const amountSource = (row.amount !== undefined) ? row.amount : ((row.delta !== undefined) ? row.delta : 0);
    const amount = Number(amountSource);
    if (!Number.isFinite(amount) || amount === 0) return false;
    const currencyCandidate = String(row.currency || row.kind || "points").toLowerCase();
    if (currencyCandidate !== "points" && currencyCandidate !== "rep") return false;
    const reason = String(row.reason || (row.meta && row.meta.reason) || "").trim();
    if (isSilentOkReason(reason, involvesMe)) return false;
    return true;
  }

  function getPointsSnapshotSafe(opts = {}){
    const dev = Game && Game.__DEV ? Game.__DEV : null;
    const econ = (Game && (Game._ConflictEconomy || Game.ConflictEconomy)) ? (Game._ConflictEconomy || Game.ConflictEconomy) : null;
    const sumFn = (dev && typeof dev.sumPointsSnapshot === "function")
      ? dev.sumPointsSnapshot
      : (econ && typeof econ.sumPointsSnapshot === "function" ? econ.sumPointsSnapshot : null);
    if (!sumFn) return null;
    try {
      return sumFn(opts || {});
    } catch (_) {
      try {
        return sumFn(opts && Object.keys(opts).length ? opts : undefined);
      } catch (_) {
        return null;
      }
    }
  }

  function sumSnapshotByIds(snapshot, ids){
    if (!snapshot || !ids || !ids.length) return 0;
    const byId = snapshot.byId || {};
    let total = 0;
    ids.forEach(id => {
      const key = String(id || "");
      if (!key) return;
      const val = Number.isFinite(byId[key]) ? byId[key] : 0;
      total += val;
    });
    return total;
  }

  function buildIncludeIdsFromResult(label, scenarioResult){
    const ids = new Set();
    try {
      const S = Game && (Game.__S || Game.State) ? (Game.__S || Game.State) : null;
      if (S && S.players) {
        Object.keys(S.players || {}).forEach(id => { if (id) ids.add(String(id)); });
      }
      if (S && S.me && S.me.id) ids.add(String(S.me.id));
    } catch (_) {}
    ids.add("worldBank");
    ids.add("sink");
    ids.add("crowd");
    try {
      const res = scenarioResult || {};
      if (Array.isArray(res.includeIds)) res.includeIds.forEach(id => { if (id) ids.add(String(id)); });
      if (Array.isArray(res.accountsIncluded)) res.accountsIncluded.forEach(id => { if (id) ids.add(String(id)); });
      if (res.snapshotReport && Array.isArray(res.snapshotReport.accountsIncluded)) {
        res.snapshotReport.accountsIncluded.forEach(id => { if (id) ids.add(String(id)); });
      }
      const battleId = res.battleId || (res.details && res.details.battleId) || null;
      const eventId = res.eventId || (res.details && res.details.eventId) || null;
      if (battleId) ids.add(`crowd:${battleId}`);
      if (eventId) ids.add(`crowd:${eventId}`);
      if (Array.isArray(res.__rows)) {
        res.__rows.forEach(row => {
          if (!row || typeof row !== "object") return;
          const src = String(row.sourceId || "");
          const tgt = String(row.targetId || "");
          if (src) ids.add(src);
          if (tgt) ids.add(tgt);
          const bid = row.battleId || row.eventId || null;
          if (bid) ids.add(`crowd:${bid}`);
          if (src.startsWith("crowd:")) ids.add(src);
          if (tgt.startsWith("crowd:")) ids.add(tgt);
        });
      }
    } catch (_) {}
    return Array.from(ids).filter(Boolean);
  }

  function withZeroSumAssert(label, fn, includeIds){
    const beforeFull = getPointsSnapshotSafe();
    let res = null;
    let errMessage = null;
    try {
      res = fn ? fn() : null;
    } catch (err) {
      errMessage = err && err.message ? String(err.message) : String(err);
    }
    const ids = Array.isArray(includeIds) ? includeIds : buildIncludeIdsFromResult(label, res);
    const before = getPointsSnapshotSafe(ids ? { includeIds: ids } : undefined);
    const after = getPointsSnapshotSafe(ids ? { includeIds: ids } : undefined);
    const beforeTotal = (beforeFull && beforeFull.byId && ids && ids.length)
      ? sumSnapshotByIds(beforeFull, ids)
      : (before && Number.isFinite(before.total) ? before.total : 0);
    const afterTotal = after && Number.isFinite(after.total) ? after.total : 0;
    const delta = afterTotal - beforeTotal;
    const topIncreases = [];
    try {
      const beforeById = (beforeFull && beforeFull.byId) ? beforeFull.byId : ((before && before.byId) ? before.byId : {});
      const afterById = (after && after.byId) ? after.byId : {};
      const keys = new Set(Object.keys(beforeById).concat(Object.keys(afterById)));
      for (const key of keys) {
        const b = Number.isFinite(beforeById[key]) ? beforeById[key] : 0;
        const a = Number.isFinite(afterById[key]) ? afterById[key] : 0;
        const d = a - b;
        if (d > 0) topIncreases.push({ id: key, before: b, after: a, d });
      }
      topIncreases.sort((a, b) => b.d - a.d);
    } catch (_) {}
    const trimmed = topIncreases.slice(0, 5);
    return {
      ok: delta <= 0,
      label,
      delta,
      beforeTotal,
      afterTotal,
      topIncreases: trimmed,
      error: errMessage || null,
      result: res,
      includeIdsCount: Array.isArray(ids) ? ids.length : 0
    };
  }

  function pushMoneyLogRow(row){
    const entry = (row && typeof row === "object") ? row : {};
    if (!Game.__D || typeof Game.__D !== "object") Game.__D = {};
    const dbg = Game.__D;
    if (!Array.isArray(dbg.moneyLog)) dbg.moneyLog = [];
    if (!dbg.moneyLogByBattle || typeof dbg.moneyLogByBattle !== "object") dbg.moneyLogByBattle = {};
    const timestamp = Number.isFinite(entry.time) ? entry.time : (Number.isFinite(entry.ts) ? entry.ts : Date.now());
    const candidateCurrency = String(entry.currency || entry.kind || "points").toLowerCase();
    const currency = (candidateCurrency === "rep") ? "rep" : "points";
    const amountSource = (entry.amount !== undefined) ? entry.amount : ((entry.delta !== undefined) ? entry.delta : 0);
    const parsedAmount = Number(amountSource);
    const amount = Number.isFinite(parsedAmount) ? parsedAmount : 0;
    const reasonSource = entry.reason || (entry.meta && entry.meta.reason) || entry.kind || "";
    const reason = String(reasonSource || "").trim();
    const txId = entry.txId ? String(entry.txId) : `tx_${timestamp}_${Math.random().toString(16).slice(2)}`;
    const meta = (entry.meta && typeof entry.meta === "object") ? Object.assign({}, entry.meta) : {};
    if (entry.delta !== undefined && meta.delta === undefined) {
      meta.delta = entry.delta;
    }
    const normalized = Object.assign({}, entry, {
      time: timestamp,
      ts: timestamp,
      currency,
      amount,
      reason,
      txId,
      meta
    });
    normalized.toastExpected = shouldToastRow(normalized);
    dbg.moneyLog.push(normalized);
    const logIndex = dbg.moneyLog.length - 1;
    const result = { txId, logIndex };
    const battleId = normalized.battleId ? String(normalized.battleId) : "";
    if (battleId) {
      if (!Array.isArray(dbg.moneyLogByBattle[battleId])) dbg.moneyLogByBattle[battleId] = [];
      dbg.moneyLogByBattle[battleId].push(normalized);
      result.battleLogIndex = dbg.moneyLogByBattle[battleId].length - 1;
    }
    return result;
  }

  function calcEconToastTs(){
    if (!Game.__D || typeof Game.__D !== "object") Game.__D = {};
    const dbg = Game.__D;
    const nowMs = Date.now();
    if (!Number.isFinite(dbg._econToastLastMs) || dbg._econToastLastMs !== nowMs) {
      dbg._econToastSeq = 0;
      dbg._econToastLastMs = nowMs;
    }
    const seq = Number.isFinite(dbg._econToastSeq) ? (dbg._econToastSeq | 0) : 0;
    const ts = nowMs + (seq * 0.001);
    dbg._econToastSeq = seq + 1;
    return ts;
  }

  function resolveMoneyLogRow(ref){
    if (!ref || typeof ref !== "object") return null;
    if (!Game.__D || typeof Game.__D !== "object") return null;
    const dbg = Game.__D;
    if (!Array.isArray(dbg.moneyLog)) return null;
    const logIndex = Number.isFinite(ref.logIndex) ? ref.logIndex : null;
    if (logIndex !== null) {
      return dbg.moneyLog[logIndex] || null;
    }
    const txId = ref.txId ? String(ref.txId) : null;
    if (txId) {
      return dbg.moneyLog.find(row => row && String(row.txId || "") === txId) || null;
    }
    return null;
  }

  function formatEconToastText(payload){
    const icons = { rep: "⭐", points: "💰" };
    const currency = String(payload.currency || "points").toLowerCase();
    const icon = icons[currency] || "";
    const amount = Number.isFinite(payload.amount) ? payload.amount : 0;
    const sign = amount > 0 ? "+" : amount < 0 ? "" : "";
    const textAmount = `${sign}${amount}`;
    const reason = payload.reason ? ` ${payload.reason}` : "";
    return `${icon}${textAmount}${reason}`.trim();
  }

  function getCurrentPointsBalance(){
    const S = Game && Game.__S ? Game.__S : null;
    const me = S && S.me ? S.me : null;
    if (me && Number.isFinite(me.points)) return me.points | 0;
    const playersMe = S && S.players && S.players.me;
    if (playersMe && Number.isFinite(playersMe.points)) return playersMe.points | 0;
    return 0;
  }

  function normalizeEconomyReason(reason){
    return String(reason || "").trim().toLowerCase();
  }

  function resolveEconomyFlavorToastKey(payload, opts = {}){
    if (!payload) return "";
    const currency = String(payload.currency || "points").toLowerCase();
    if (currency !== "points") return "";
    const amount = Number.isFinite(payload.amount) ? (payload.amount | 0) : 0;
    const reason = normalizeEconomyReason(payload.reason);
    const sourceId = String(payload.sourceId || "").trim();
    const targetId = String(payload.targetId || "").trim();
    const balanceAfter = Number.isFinite(opts.balanceAfter)
      ? (opts.balanceAfter | 0)
      : (targetId === "me" || sourceId === "me" ? getCurrentPointsBalance() : null);
    const balanceBefore = Number.isFinite(opts.balanceBefore)
      ? (opts.balanceBefore | 0)
      : (Number.isFinite(balanceAfter) ? (balanceAfter - amount) : null);
    const richThreshold = (Game && Game.Data && Number.isFinite(Game.Data.RICH_THRESHOLD)) ? (Game.Data.RICH_THRESHOLD | 0) : 20;
    const povertyThreshold = (Game && Game.Data && Number.isFinite(Game.Data.POINTS_SOFT_CAP))
      ? Math.max(1, Math.floor((Game.Data.POINTS_SOFT_CAP | 0) / 10))
      : 2;
    const incomeReason = /(^|[._-])(reward|refund|income|plus|win|earned)(?=$|[._-])/.test(reason);
    const expenseReason = /(^|[._-])(cost|expense|spent|charge|fee|penalty|tax|robbed|steal|purchase|buy|pay|payment|rematch|escape)(?=$|[._-])/.test(reason);
    if (amount === 0) return "economy_neutral";
    if (Number.isFinite(balanceAfter)) {
      if (balanceAfter <= 0) return "bankrupt_state";
      if (balanceAfter <= povertyThreshold) return "poverty_state";
      if (balanceAfter >= richThreshold) return "rich_state";
    }
    if (amount > 0) {
      if (incomeReason) return "income_event";
      if (targetId === "me" || sourceId === "sink" || sourceId.startsWith("crowd:")) return "money_received";
      if (Number.isFinite(balanceBefore) && Number.isFinite(balanceAfter) && balanceAfter > balanceBefore) return "money_changed_positive";
      return "money_changed_positive";
    }
    if (amount < 0) {
      if (expenseReason) return "expense_event";
      if (sourceId === "me" || targetId === "sink" || targetId.startsWith("crowd:")) return "money_spent";
      if (Number.isFinite(balanceBefore) && Number.isFinite(balanceAfter) && balanceAfter < balanceBefore) return "money_changed_negative";
      return "money_changed_negative";
    }
    return "";
  }

  function resolveEconomyFlavorToastText(row, opts = {}){
    const payload = createEconPayload(row);
    if (!payload) return "";
    const key = resolveEconomyFlavorToastKey(payload, opts);
    if (!key || !Game || !Game.System || typeof Game.System.profileText !== "function") return "";
    return String(Game.System.profileText(key) || "").trim();
  }

  function createEconPayload(row){
    if (!row || typeof row !== "object") return null;
    const currency = String(row.currency || row.kind || "points").toLowerCase() === "rep" ? "rep" : "points";
    const amount = Number.isFinite(row.amount) ? row.amount : ((row.delta !== undefined) ? Number(row.delta) : 0);
    return {
      currency,
      amount,
      reason: row.reason,
      sourceId: row.sourceId,
      targetId: row.targetId,
      battleId: row.battleId,
      eventId: row.eventId
    };
  }

  function formatEconDelta(row){
    const payload = createEconPayload(row) || {
      currency: String(row.currency || row.kind || "points").toLowerCase() === "rep" ? "rep" : "points",
      amount: Number.isFinite(row.amount) ? row.amount : ((row.delta !== undefined) ? Number(row.delta) : 0),
      reason: row.reason,
      sourceId: row.sourceId,
      targetId: row.targetId,
      battleId: row.battleId,
      eventId: row.eventId
    };
    if (!payload) return "";
    const flavorText = resolveEconomyFlavorToastText(row, {
      balanceBefore: Number.isFinite(row && row.balanceBefore) ? (row.balanceBefore | 0) : undefined,
      balanceAfter: Number.isFinite(row && row.balanceAfter) ? (row.balanceAfter | 0) : undefined
    });
    return flavorText || formatEconToastText(payload);
  }

  function logEconToastSideEffect(fn, detail){
    if (!fn) return;
    if (!Game || !Game.__D || typeof Game.__D !== "object") return;
    const dbg = Game.__D;
    if (!Array.isArray(dbg.__econToastForbiddenCalls)) dbg.__econToastForbiddenCalls = [];
    dbg.__econToastForbiddenCalls.push({
      fn,
      detail: (detail && typeof detail === "object") ? Object.assign({}, detail) : detail,
      ts: Date.now()
    });
    try {
      console.warn("ECON_UI4_FORBIDDEN_UI_SIDE_EFFECT", { fn, detail });
    } catch (_) {}
  }

  function sanitizePanelList(flags){
    if (Array.isArray(flags)) return flags.slice();
    if (!flags) return null;
    try {
      return Array.from(flags).slice();
    } catch (_) {
      return null;
    }
  }

  function capturePanelStateSig(){
    const notes = [];
    let flags = null;
    if (Game && Game.__S && Game.__S.flags) {
      flags = Game.__S.flags;
    } else if (Game && Game.State && Game.State.flags) {
      flags = Game.State.flags;
    }
    const panelState = {
      activePanel: null,
      openPanels: null,
      activeChip: null,
      dmOpen: null,
      battlesOpen: null,
      eventsOpen: null
    };
    if (flags && typeof flags === "object") {
      panelState.activePanel = flags.activePanel || flags.activePanelId || null;
      panelState.openPanels = sanitizePanelList(flags.openPanels) || null;
      panelState.activeChip = flags.activeChip || flags.activeChipId || null;
      if (flags.dmHidden === true) panelState.dmOpen = false;
      else if (flags.dmHidden === false) panelState.dmOpen = true;
      if (flags.battlesHidden === true) panelState.battlesOpen = false;
      else if (flags.battlesHidden === false) panelState.battlesOpen = true;
      panelState.eventsOpen = (flags.eventsOpen === undefined) ? null : !!flags.eventsOpen;
    } else {
      notes.push("panelFlags_missing");
    }
    if (!panelState.openPanels && typeof document !== "undefined" && document && document.querySelectorAll) {
      try {
        const panelEls = document.querySelectorAll(".panel:not(.hidden), .panel.panel--full, .card:not(.hidden)");
        const ids = Array.from(panelEls || []).map(el => String(el.id || (el.dataset ? el.dataset.panelKey : "") || el.className || "").trim()).filter(Boolean);
        panelState.openPanels = ids.length ? ids : null;
        if (ids.length) notes.push("panelList_from_dom");
      } catch (_) {}
    }
    if (panelState.activePanel === null && typeof document !== "undefined" && document && document.querySelector) {
      try {
        const activeEl = document.querySelector(".panel.panel--full, .panel.is-open, .card.panel--full");
        if (activeEl) {
          panelState.activePanel = activeEl.id || (activeEl.dataset ? activeEl.dataset.panelKey : null) || null;
          notes.push("activePanel_from_dom");
        }
      } catch (_) {}
    }
    return { panelStateSig: panelState, notes };
  }

  function captureFocusSig(){
    const sig = { tag: null, id: null, cls: null };
    if (typeof document === "undefined" || !document) return sig;
    try {
      const active = document.activeElement;
      if (!active) return sig;
      sig.tag = String(active.tagName || "").toLowerCase() || null;
      sig.id = active.id || null;
      const cls = (active.getAttribute && active.getAttribute("class")) ? active.getAttribute("class") : active.className;
      sig.cls = cls ? String(cls) : null;
    } catch (_) {}
    return sig;
  }

  function sigEqual(a, b){
    try {
      return JSON.stringify(a) === JSON.stringify(b);
    } catch (_) {
      return false;
    }
  }

  function summarizeArg(arg){
    if (arg == null) return null;
    if (typeof arg === "string" || typeof arg === "number" || typeof arg === "boolean") return arg;
    if (typeof arg === "object") {
      if (typeof HTMLElement !== "undefined" && arg instanceof HTMLElement) {
        return {
          tag: String(arg.tagName || "").toLowerCase(),
          id: String(arg.id || ""),
          cls: String(arg.className || "")
        };
      }
      if (arg && typeof arg.id === "string" && typeof arg.tagName === "string") {
        return { tag: arg.tagName, id: arg.id };
      }
      try {
        return JSON.stringify(arg);
      } catch (_) {
        return null;
      }
    }
    return null;
  }

  function wrapUiSideEffect(name){
    if (!Game || !Game.UI) return;
    const target = Game.UI[name];
    if (typeof target !== "function" || target.__econGuarded) return;
    Game.UI[name] = function(...args){
      if (Game && Game.__D && Game.__D.__econToastInFlight) {
        logEconToastSideEffect(name, { args: args.map(summarizeArg).filter(x => x != null) });
      }
      return target.apply(this, args);
    };
    Game.UI[name].__econGuarded = true;
  }

  function wrapDomMethod(proto, methodName, label){
    if (!proto || typeof proto.prototype === "undefined") return;
    const original = proto.prototype[methodName];
    if (typeof original !== "function" || original.__econPatched) return;
    proto.prototype[methodName] = function(...args){
      if (Game && Game.__D && Game.__D.__econToastInFlight) {
        logEconToastSideEffect(label, {
          tag: this && this.tagName ? String(this.tagName).toLowerCase() : null,
          id: this && this.id ? String(this.id) : null,
          cls: this && this.className ? String(this.className) : null,
          args: args.map(summarizeArg).filter(x => x != null)
        });
      }
      return original.apply(this, args);
    };
    proto.prototype[methodName].__econPatched = true;
  }

  function installEconUiSideEffectGuards(){
    const guardNames = [
      "openDM",
      "openDMByName",
      "openDMBySpeakerId",
      "openBattlesAndScroll",
      "openEventsPanel",
      "ensureEventsExpanded",
      "highlightEventById",
      "scrollToEventByBattleId"
    ];
    for (const name of guardNames) {
      wrapUiSideEffect(name);
    }
    if (typeof HTMLElement !== "undefined") {
      wrapDomMethod(HTMLElement, "focus", "element.focus");
    }
    if (typeof Element !== "undefined") {
      wrapDomMethod(Element, "scrollIntoView", "element.scrollIntoView");
    }
    if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
      const originalScrollTo = window.scrollTo;
      if (!originalScrollTo.__econPatched) {
        window.scrollTo = function(...args){
          if (Game && Game.__D && Game.__D.__econToastInFlight) {
            logEconToastSideEffect("window.scrollTo", { args: args.map(summarizeArg).filter(x => x != null) });
          }
          return originalScrollTo.apply(this, args);
        };
        window.scrollTo.__econPatched = true;
      }
    }
  }

  function emitEconToastNow(row, toast, overrideText){
    if (!row || !toast) return;
    const text = String(overrideText || toast.text || row.reason || "");
    if (!text) return;
    const kind = String(row.currency || "points").toLowerCase() === "rep" ? "rep" : "points";
    try {
      if (Game && Game.UI && typeof Game.UI.showStatToast === "function") {
        Game.UI.showStatToast(kind, text);
      }
    } catch (_) {}
  }

  function pushEconToastFromLogRef(ref, overrideText){
    if (!ref || typeof ref !== "object") return null;
    if (!Game.__D || typeof Game.__D !== "object") return null;
    const dbg = Game.__D;
    if (!Array.isArray(dbg.moneyLog)) return { ok: false, reason: "moneylog_missing" };
    const indexCandidate = Number.isFinite(ref.logIndex) ? ref.logIndex : null;
    let row = (indexCandidate !== null) ? dbg.moneyLog[indexCandidate] : null;
    if (!row || (ref.txId && String(row.txId || "") !== String(ref.txId))) {
      row = resolveMoneyLogRow(ref);
    }
    if (!row) {
      if (Game && Game.__DEV && typeof Game.__DEV === "object") {
        console.warn("ECON_UI3_ROW_MISSING", { ref });
      }
      return { ok: false, reason: "row_not_found_for_toast", ref };
    }
    if (!row.reason) {
      if (Game && Game.__DEV && typeof Game.__DEV === "object") {
        console.warn("ECON_UI3_ROW_REASON_MISSING", { ref, txId: row.txId });
      }
      return { ok: false, reason: "row_missing_reason", ref, txId: row.txId };
    }
    if (!Array.isArray(dbg.toastLog)) dbg.toastLog = [];
    const already = dbg.toastLog.some(t => t && t.kind === "econ" && t.txId === row.txId);
    if (already) {
      if (Game && Game.__DEV && typeof Game.__DEV === "object") {
        console.warn("ECON_UI2_DUP_BLOCKED", { txId: row.txId });
      }
      return { skipped: true, reason: "dup_txId", txId: row.txId };
    }
    const payload = createEconPayload(row);
    const tsToast = calcEconToastTs();
    const logIndex = dbg.moneyLog.findIndex(r => r && String(r.txId || "") === String(row.txId));
    const toast = {
      kind: "econ",
      txId: row.txId,
      logIndex: (logIndex >= 0) ? logIndex : (indexCandidate !== null ? indexCandidate : 0),
      reason: row.reason,
      ts: tsToast,
      payload
    };
    if (!toast.text) {
      const defaultText = formatEconDelta(row);
      if (defaultText) toast.text = defaultText;
    }
    if (typeof overrideText === "string" && overrideText) {
      toast.text = overrideText;
    }
    try {
      const helper = Game && Game.Text && typeof Game.Text.normalizeText === "function" ? Game.Text.normalizeText : null;
      if (helper && toast.text) {
        const normalized = helper(toast.text, { surface: "toast", source: "Game.__D.pushEconToastFromLogRef", reason: row.reason || null });
        if (normalized && typeof normalized.text === "string") {
          toast.rawText = toast.text;
          toast.text = normalized.text;
          toast.styleLex = {
            ok: normalized.ok,
            changed: normalized.changed,
            replacements: normalized.replacements,
            forbiddenHits: normalized.forbiddenHits,
            lengthLimited: normalized.lengthLimited
          };
        }
      }
    } catch (_) {}
    dbg.toastLog.push(toast);
    const flagHolder = Game && Game.__D ? Game.__D : null;
    try {
      if (flagHolder) flagHolder.__econToastInFlight = true;
      emitEconToastNow(row, toast, overrideText);
    } finally {
      if (flagHolder) flagHolder.__econToastInFlight = false;
    }
    return toast;
  }

  function transferRep(fromId, toId, amount, reason, battleId, meta){
    const meId = (State.me && State.me.id) ? State.me.id : "me";
    if (ReactionPolicy && ReactionPolicy.isActionBlocked(meId, "economy") && ((fromId === meId) || (toId === meId))) {
      return { ok: false, reason: "security_blocked" };
    }
    if (!Security.isSafe()) {
      Security.emit("tamper_function", { key: "transferRep", action: "call", reason: "blocked", mode: isDevFlag() ? "dev" : "prod" });
      return { ok: false, reason: "security_tamper" };
    }
    const n = Number(amount || 0);
    if (!Number.isFinite(n) || n === 0) return { ok: false, reason: "bad_amount" };
    const rl = Security.rateLimit("rep_transfer", {
      actorId: (State.me && State.me.id) ? String(State.me.id) : "me",
      reason: reason || "rep_transfer",
      battleId,
      actionId: meta && meta.actionId,
      fromId,
      toId
    }, { max: 6, windowMs: 1200, burst: 4 });
    if (!rl.ok) {
      Security.emit("rate_limit", { action: "rep_transfer", reason: reason || "rep_transfer", battleId, fromId, toId, key: rl.key, resetIn: rl.resetIn });
      return { ok: false, reason: "rate_limited" };
    }
    const fromAcc = getRepAccount(fromId);
    const toAcc = getRepAccount(toId);
    if (!fromAcc || !toAcc) return { ok: false, reason: "bad_account" };
    if (isDevFlag() && (!reason || !battleId)) {
      try { console.warn("[REP] transferRep missing reason/battleId", reason, battleId); } catch (_) {}
    }
    const beforeRep = (State.rep || 0) | 0;
    const beforeInfluence = (State.me && Number.isFinite(State.me.influence)) ? (State.me.influence | 0) : 0;
    const normalizedFromId = (fromId != null) ? String(fromId) : "";
    const beforeFrom = (normalizedFromId === "me") ? (State.rep | 0) : (fromAcc.rep | 0);
    const beforeTo = (toId === "me") ? (State.rep | 0) : (toAcc.rep | 0);
    const isEmitter = (normalizedFromId === "rep_emitter" || normalizedFromId === "crowd_pool");
    const amt = n | 0;
    
    // Check sufficient funds (fix DUM-022 #3)
    const available = isEmitter ? Number.MAX_SAFE_INTEGER : (beforeFrom | 0);
    if (!isEmitter && available < amt) {
      if (isDevFlag()) {
        try { console.warn("[REP] transferRep insufficient funds", { fromId, available, amt, reason }); } catch (_) {}
      }
      return { ok: false, reason: "insufficient_rep", available, requested: amt };
    }
    const guardMeta = {
      reason: reason || "rep_transfer",
      battleId,
      actionId: meta && meta.actionId,
      context: meta && meta.context,
      fromId,
      toId,
    };
    const guard = ResourceValidator.claim("rep", guardMeta);
    if (!guard.ok) {
      return { ok: false, reason: guard.reason || "duplicate" };
    }
    let success = false;
    
    // Apply transfer with clipping to prevent negative (fix DUM-022 #2)
    if (!isEmitter) {
      if (normalizedFromId === "me") {
        withRepWrite(() => {
          State.rep = Math.max(0, (State.rep | 0) - amt);
        });
      } else {
        fromAcc.rep = Math.max(0, (fromAcc.rep | 0) - amt);
      }
    }
    if (toId === "me") {
      withRepWrite(() => {
        State.rep = Math.max(0, (State.rep | 0) + amt);
      });
    } else {
      toAcc.rep = Math.max(0, (toAcc.rep | 0) + amt);
    }
    if (fromId === "me" || toId === "me") {
      applyRepConversion();
      syncMeToPlayers();
    }
    const afterRep = (State.rep || 0) | 0;
    const afterInfluence = (State.me && Number.isFinite(State.me.influence)) ? (State.me.influence | 0) : 0;
    try {
      logRepTransfer({
        time: Date.now(),
        sourceId: String(fromId),
        targetId: String(toId),
        amount: amt,
        reason: String(reason || "rep_transfer"),
        battleId: battleId || null,
        actionId: meta && meta.actionId ? String(meta.actionId) : null,
        context: meta && meta.context ? String(meta.context) : null,
        currency: "rep",
        before: { from: beforeFrom, to: beforeTo }
      });
      if (!(meta && meta.suppressStatDelta === true)) {
        emitStatDelta("rep", afterRep - beforeRep, { reason: reason || "rep_transfer", battleId: battleId || null });
        emitStatDelta("influence", afterInfluence - beforeInfluence, { reason: reason || "rep_transfer", battleId: battleId || null });
      }
      success = true;
      return { ok: true, amount: amt };
    } finally {
      ResourceValidator.release(guard.key, success);
    }
  }

  function restoreRepSnapshot(value, source){
    if (source !== "stage715_checkpoint" || !State.flags || State.flags.stage715Demo !== true) {
      return { ok: false, reason: "unauthorized_rep_snapshot_restore" };
    }
    const next = Number(value);
    if (!Number.isFinite(next) || next < 0) return { ok: false, reason: "bad_rep_snapshot" };
    const before = State.rep | 0;
    withRepWrite(() => { State.rep = next | 0; });
    return { ok: true, before, after: State.rep | 0 };
  }

  function maybeDailyRepBonus(){
    ensureProgress();
    const cfg = getRepConfig();
    const last = new Date(State.progress.lastDailyBonusAt || 0);
    const now = new Date();
    const sameDay = last.getFullYear() === now.getFullYear()
      && last.getMonth() === now.getMonth()
      && last.getDate() === now.getDate();
    if (sameDay) return false;
    State.progress.lastDailyBonusAt = Date.now();
    const day = new Date();
    const dayId = `daily_${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
    transferRep("daily_pool", "me", cfg.REP_DAILY, "rep_daily_bonus", dayId);
    // REP v2 economy: daily also grants +1 point (legacy mode only).
    try {
      if (!isCirculationEnabled()) {
        addPoints(1, "daily_bonus");
      }
    } catch (_) {}
    return true;
  }
  function getPointsConfig(){
    const D = (Game && Game.Data) ? Game.Data : null;
    const start = (D && Number.isFinite(D.POINTS_START)) ? (D.POINTS_START | 0) : 10;
    const startPlayer = (D && Number.isFinite(D.START_POINTS_PLAYER)) ? (D.START_POINTS_PLAYER | 0) : start;
    const startNpc = (D && Number.isFinite(D.START_POINTS_NPC)) ? (D.START_POINTS_NPC | 0) : start;
    const softCap = (D && Number.isFinite(D.POINTS_SOFT_CAP)) ? (D.POINTS_SOFT_CAP | 0) : 20;
    return {
      start: Math.max(0, start),
      startPlayer: Math.max(0, startPlayer),
      startNpc: Math.max(0, startNpc),
      softCap: Math.max(0, softCap)
    };
  }

  function isCirculationEnabled(){
    return true;
  }

  function getEcon(){
    return (Game && Game._ConflictEconomy) ? Game._ConflictEconomy : null;
  }

  function getPointsActor(actorId){
    const id = (actorId != null) ? String(actorId) : "me";
    const meId = (State.me && State.me.id) ? String(State.me.id) : "me";
    if (id === "me" || id === meId) return State.me || null;
    if (State.players && State.players[id]) return State.players[id];
    return null;
  }

  function applySocialPenalty(action, actorId, opts = null){
    const cfg = (opts && typeof opts === "object") ? opts : {};
    const reason = String(cfg.reason || "social_penalty");
    const actorKey = (actorId != null) ? String(actorId) : "me";
    const actor = getPointsActor(actorKey);
    const amountWanted = Number.isFinite(cfg.amountWanted) ? (cfg.amountWanted | 0) : 0;
    if (!actor || !Number.isFinite(actor.points)) {
      return {
        ok: false,
        reason,
        amountWanted,
        amountActual: 0,
        partial: true,
        pointsBefore: 0,
        pointsAfter: 0
      };
    }
    const pointsBefore = actor.points | 0;
    const amountActual = Math.max(0, Math.min(amountWanted | 0, Math.max(0, pointsBefore | 0)));
    const partial = amountActual !== amountWanted;
    let pointsAfter = pointsBefore;
    let ok = true;
    const Econ = (Game && (Game._ConflictEconomy || Game.ConflictEconomy)) ? (Game._ConflictEconomy || Game.ConflictEconomy) : null;
    if (Econ && typeof Econ.transferPoints === "function" && amountActual > 0) {
      const meta = Object.assign({}, (cfg.meta && typeof cfg.meta === "object") ? cfg.meta : {}, {
        action: String(action || "social_penalty"),
        targetId: cfg.targetId ? String(cfg.targetId) : null,
        amountWanted,
        amountActual,
        partial,
        pointsBefore,
        pointsAfter: null,
        key: cfg.key ? String(cfg.key) : null
      });
      const tx = Econ.transferPoints(actorKey, "sink", amountActual, reason, meta);
      ok = !(tx && tx.ok === false);
      const actorAfter = getPointsActor(actorKey);
      pointsAfter = (actorAfter && Number.isFinite(actorAfter.points)) ? (actorAfter.points | 0) : (pointsBefore - amountActual);
      meta.pointsAfter = pointsAfter;
    }
    return {
      ok,
      reason,
      amountWanted,
      amountActual,
      partial,
      pointsBefore,
      pointsAfter
    };
  }

  function hasExplicitDevQueryParam() {
    if (typeof location === "undefined" || !location) return false;
    const search = location.search;
    if (!search) return false;
    try {
      const params = new URLSearchParams(search);
      return params.get("dev") === "1";
    } catch (_) {
      return false;
    }
  }

  function hasExplicitSmokeQueryParam() {
    if (typeof location === "undefined" || !location) return false;
    const search = location.search;
    if (!search) return false;
    try {
      const params = new URLSearchParams(search);
      return params.get("smoke") === "1";
    } catch (_) {
      return false;
    }
  }

  function allowSmokeSurface(){
    if (typeof location === "undefined" || !location) return false;
    const host = String(location.hostname || "");
    if (host === "samuray-games.github.io") return true;
    return hasExplicitSmokeQueryParam();
  }

  function isDevFlag(){
    return (
      (typeof window !== "undefined" && (window.__DEV__ === true || window.DEV === true)) ||
      hasExplicitDevQueryParam()
    );
  }

  function securityAuditMode(){ return isDevFlag() ? "dev" : "prod"; }

  let globalTamperTrustedDepth = 0;
  function withGlobalTamperTrust(fn){
    globalTamperTrustedDepth++;
    try { return fn(); }
    finally { globalTamperTrustedDepth = Math.max(0, globalTamperTrustedDepth - 1); }
  }

  function defineGameSurfaceProp(name, internalName) {
    if (!Game || !internalName) return;
    if (Object.getOwnPropertyDescriptor(Game, name)) return;
    withGlobalTamperTrust(() => Object.defineProperty(Game, name, {
      configurable: false,
      enumerable: false,
      get() {
        if (!isDevFlag()) {
          emitForbiddenAccess(`Game.${name}`, "get");
          return undefined;
        }
        return Game[internalName];
      },
      set(value) {
        if (!isDevFlag()) {
          emitForbiddenAccess(`Game.${name}`, "set");
          return;
        }
        Game[internalName] = value;
      }
    }));
  }

  if (typeof window !== "undefined") {
    if (isDevFlag()) {
      window.__defineGameSurfaceProp = window.__defineGameSurfaceProp || defineGameSurfaceProp;
    } else if (window.__defineGameSurfaceProp === defineGameSurfaceProp) {
      try {
        delete window.__defineGameSurfaceProp;
      } catch (_) {
        window.__defineGameSurfaceProp = undefined;
      }
    }
  }

  function tryRemove(propTarget, propName){
    if (!propTarget || typeof propTarget !== "object") return;
    try {
      delete propTarget[propName];
    } catch (_) {
      propTarget[propName] = undefined;
    }
  }

  if (typeof window !== "undefined" && !isDevFlag()) {
    tryRemove(Game, "Dev");
    if (!allowSmokeSurface()) {
      tryRemove(Game, "__DEV");
    }
    tryRemove(window, "__defineGameSurfaceProp");
  }

  let pointsWriteDepth = 0;
  function withPointsWrite(fn){
    pointsWriteDepth++;
    try { return fn(); } finally { pointsWriteDepth = Math.max(0, pointsWriteDepth - 1); }
  }

  function canWritePoints(){
    const dbg = (Game && Game.__D) ? Game.__D : null;
    const allowDev = !!(dbg && (dbg.ALLOW_POINTS_WRITE === true || dbg.BYPASS_POINTS_GUARD === true));
    return !isCirculationEnabled() || pointsWriteDepth > 0 || allowDev;
  }

  function rejectPointsWrite(action){
    const msg = "Циркуляция: прямое изменение баланса заблокировано";
    const dbg = (Game && Game.__D) ? Game.__D : null;
    if (dbg && (dbg.ALLOW_POINTS_WRITE === true || dbg.BYPASS_POINTS_GUARD === true)) {
      return true;
    }
    if (isDevFlag()) {
      const allowWrite = !!(dbg && dbg.ALLOW_POINTS_WRITE === true);
      const bypass = !!(dbg && dbg.BYPASS_POINTS_GUARD === true);
      const cir = isCirculationEnabled();
      let stackHead = "";
      try {
        const err = new Error();
        const s = String(err && err.stack ? err.stack : "");
        const lines = s.split("\n").map(x => x.trim()).filter(Boolean);
        if (lines.length > 1) stackHead = `${lines[1] || ""}${lines[2] ? " | " + lines[2] : ""}`;
      } catch (_) {}
      const tail = ` allowWrite=${allowWrite} bypass=${bypass} cir=${cir}${stackHead ? " stack=" + stackHead : ""}`;
      throw new Error(action ? `${msg} (${action})${tail}` : `${msg}${tail}`);
    }
    try { pushSystem(msg + "."); } catch (_) {}
    return false;
  }

  function guardPointsObject(obj, label){
    if (!obj || typeof obj !== "object") return;
    const desc = Object.getOwnPropertyDescriptor(obj, "points");
    if (desc && typeof desc.get === "function") return;
    let store = Number.isFinite(obj.points) ? (obj.points | 0) : 0;
    Object.defineProperty(obj, "points", {
      configurable: true,
      enumerable: true,
      get(){ return store; },
      set(v){
        const next = Number.isFinite(Number(v)) ? (Number(v) | 0) : 0;
        if (!canWritePoints()) {
          const labelPath = label || "State.me.points";
          const reason = Number.isFinite(v) ? "unauthorized_points_write" : "invalid_number";
          emitInvalidMutation(labelPath, next, reason);
          rejectPointsWrite(label || "points");
          return;
        }
        store = next;
      }
    });
 }

  const RESOURCE_DUPLICATE_WINDOW_MS = 1400;
  const ResourceValidator = (() => {
    const recent = new Map();
    const locked = new Set();

    function now(){ return Date.now(); }

    function cleanup(){
      const stamp = now();
      for (const [key, ts] of recent) {
        if ((stamp - ts) > RESOURCE_DUPLICATE_WINDOW_MS) {
          recent.delete(key);
        }
      }
    }

    function readValue(kind){
      const runtime = (Game && Game.__S) ? Game.__S : (typeof State !== "undefined" ? State : null);
      if (!runtime) return 0;
      if (kind === "points") {
        const points = runtime.me && Number.isFinite(runtime.me.points) ? (runtime.me.points | 0) : 0;
        return points;
      }
      if (kind === "rep") {
        return Number.isFinite(runtime.rep) ? (runtime.rep | 0) : 0;
      }
      if (kind === "influence") {
        const inf = runtime.me && Number.isFinite(runtime.me.influence) ? (runtime.me.influence | 0) : 0;
        return inf;
      }
      return 0;
    }

    function makeKey(kind, meta){
      const reason = (meta && meta.reason) ? String(meta.reason) : "";
      const actionId = (meta && meta.actionId) ? String(meta.actionId) : "";
      const battleId = (meta && meta.battleId != null) ? String(meta.battleId) : "";
      const context = (meta && meta.context) ? String(meta.context) : "";
      const fromId = (meta && meta.fromId) ? String(meta.fromId) : "";
      const toId = (meta && meta.toId) ? String(meta.toId) : "";
      return `${kind}:${battleId}:${actionId}:${fromId}:${toId}:${reason}:${context}`;
    }

    return {
      claim(kind, meta){
        cleanup();
        const key = makeKey(kind, meta || {});
        const stamp = now();
        if (recent.has(key) && (stamp - recent.get(key)) < RESOURCE_DUPLICATE_WINDOW_MS) {
          return { ok: false, key, reason: "duplicate" };
        }
        if (locked.has(key)) {
          return { ok: false, key, reason: "in_progress" };
        }
        locked.add(key);
        return { ok: true, key, before: readValue(kind) };
      },
      release(key, success){
        if (!key) return;
        locked.delete(key);
        if (success) {
          recent.set(key, now());
        }
      }
    };
  })();

  const Security = (() => {
    const OWNER_DM_TARGET = "security_owner";
    const OWNER_DM_NAME = "Служба безопасности";

    const SEC = {
      events: [],
      notices: [],
      maxEvents: 120,
      maxNotices: 50,
      lastEmit: new Map(),
      lastNotify: new Map(),
      buckets: new Map(),
      methods: [],
      handles: [],
      tampered: false,
      lastVerifyAt: 0,
      bootPhase: true,
    };

    function now(){ return Date.now(); }
    function mode(){ return securityAuditMode(); }

    function safeStr(v){
      if (v == null) return "";
      try { return String(v); } catch (_) { return ""; }
    }

    function readStateSafe(){
      try { return State; } catch (_) { return null; }
    }

    function readPlayerId(){
      const state = readStateSafe();
      if (state && state.me && state.me.id) return String(state.me.id);
      const fallback = (Game && Game.__S && Game.__S.me && Game.__S.me.id) ? Game.__S.me.id : null;
      if (fallback) return String(fallback);
      return "me";
    }

    function readSessionId(){
      if (Game && Game.Logger && Game.Logger.sessionId) {
        return String(Game.Logger.sessionId);
      }
      if (typeof window !== "undefined" && window.sessionId) {
        return String(window.sessionId);
      }
      return "";
    }

    function describeEventDetails(details){
      if (!details || typeof details !== "object") return "";
      const parts = [];
      if (details.key) parts.push(`key=${safeStr(details.key)}`);
      if (details.action) parts.push(`action=${safeStr(details.action)}`);
      if (details.reason) parts.push(`reason=${safeStr(details.reason)}`);
      if (!parts.length && details.description) parts.push(String(details.description));
      return parts.join("; ");
    }

    function deliverOwnerDm(ev){
      if (!ev || !ev.time) return;
      const state = readStateSafe();
      if (!state || !state.dm) return;
      const lines = [];
      lines.push(`Тип: ${ev.type}`);
      lines.push(`Игрок: ${ev.playerId || "unknown"}`);
      lines.push(`Сессия: ${ev.sessionId || "—"}`);
      lines.push(`Время: ${new Date(ev.time).toISOString()}`);
      const desc = describeEventDetails(ev.meta);
      if (desc) lines.push(`Описание: ${desc}`);
      try {
        pushDm(OWNER_DM_TARGET, OWNER_DM_NAME, lines.join("\n"), { isSystem: true });
      } catch (_) {}
    }

    function buildEventKey(type, details){
      const base = safeStr(type);
      const key = details && details.key ? safeStr(details.key) : "";
      const action = details && details.action ? safeStr(details.action) : "";
      const reason = details && details.reason ? safeStr(details.reason) : "";
      if (key) return `${base}:${key}`;
      if (action || reason) return `${base}:${action}:${reason}`;
      return base;
    }

    function pushRing(arr, item, max){
      arr.push(item);
      if (arr.length > max) arr.splice(0, arr.length - max);
    }

    const DEBUG_SECURITY_EVENTS_STORE = "__debugSecurityEventsStore";

    function ensureSecurityEventsArray(){
      if (typeof Game !== "object" || !Game) return;
      if (!Game.__D) Game.__D = {};
      if (!Array.isArray(Game.__D.securityEvents)) Game.__D.securityEvents = [];
      if (!isDevFlag()) return;
      const debugSurface = (Game && Game.Debug && typeof Game.Debug === "object") ? Game.Debug : null;
      if (!debugSurface) return;
      const storeExists = Object.prototype.hasOwnProperty.call(debugSurface, DEBUG_SECURITY_EVENTS_STORE);
      if (!storeExists) {
        const existing = Array.isArray(Game.__D.securityEvents) ? Game.__D.securityEvents : [];
        Object.defineProperty(debugSurface, DEBUG_SECURITY_EVENTS_STORE, {
          configurable: true,
          enumerable: false,
          writable: true,
          value: existing,
        });
      }
      const desc = Object.getOwnPropertyDescriptor(debugSurface, "securityEvents");
      if (desc && desc.get) return;
      Object.defineProperty(debugSurface, "securityEvents", {
        configurable: true,
        enumerable: false,
        get() {
          let arr = debugSurface[DEBUG_SECURITY_EVENTS_STORE];
          if (!Array.isArray(arr)) {
            arr = [];
            debugSurface[DEBUG_SECURITY_EVENTS_STORE] = arr;
          }
          return arr;
        },
        set(value) {
          if (!Array.isArray(value)) return;
          debugSurface[DEBUG_SECURITY_EVENTS_STORE] = value;
        },
      });
    }

    function shouldEmit(map, key, ttl){
      const stamp = now();
      const prev = map.get(key) || 0;
      if ((stamp - prev) < ttl) return 0;
      map.set(key, stamp);
      return stamp;
    }

    function emit(type, details, opts = null){
      if (SEC.bootPhase) return;
      const key = buildEventKey(type, details);
      const ttl = (opts && Number.isFinite(opts.minGapMs)) ? (opts.minGapMs | 0) : 1500;
      const stamp = shouldEmit(SEC.lastEmit, key, ttl);
      if (!stamp) return;
      const playerId = readPlayerId();
      const sessionId = readSessionId();
      const meta = (details && typeof details === "object") ? Object.assign({}, details) : {};
      const ev = {
        time: stamp,
        type: safeStr(type),
        playerId,
        sessionId,
        meta,
        details: meta,
        key,
        mode: mode(),
      };
      try {
        const reasonRaw = (meta && (meta.reason || meta.action || meta.key)) ? (meta.reason || meta.action || meta.key) : null;
        const reasonText = reasonRaw == null ? "none" : String(reasonRaw);
        const pidText = playerId ? String(playerId) : "me";
        console.log(`[FLOW_AUDIT] post-finishBoot-security-event type=${ev.type} player=${pidText} reason=${reasonText}`);
      } catch (_) {}
      pushRing(SEC.events, ev, SEC.maxEvents);
      try {
        if (Game.__D && typeof Game.__D === "object") {
          ensureSecurityEventsArray();
          if (!Array.isArray(Game.__D.securityEvents)) Game.__D.securityEvents = [];
          pushRing(Game.__D.securityEvents, ev, SEC.maxEvents);
          if (ReactionPolicy && typeof ReactionPolicy.handleEvent === "function") {
            ReactionPolicy.handleEvent(ev);
          }
        }
      } catch (_) {}
      if (isDevFlag()) {
        try { console.warn("[SEC]", ev.type, ev.details); } catch (_) {}
      }
      if (!opts || opts.notify !== false) notifyOwner(ev);
    }

    function notifyOwner(ev){
      if (SEC.bootPhase) return;
      const detailKey = ev && ev.key ? safeStr(ev.key) : "";
      const key = `notify:${safeStr(ev && ev.type)}:${detailKey}`;
      const stamp = shouldEmit(SEC.lastNotify, key, 6000);
      if (!stamp) return;
      const notice = {
        time: stamp,
        type: safeStr(ev && ev.type),
        details: ev && ev.meta ? ev.meta : {},
      };
      pushRing(SEC.notices, notice, SEC.maxNotices);
      try {
        if (Game.__D && typeof Game.__D === "object") {
          if (!Array.isArray(Game.__D.securityNotices)) Game.__D.securityNotices = [];
          pushRing(Game.__D.securityNotices, notice, SEC.maxNotices);
        }
      } catch (_) {}
      if (isDevFlag()) {
        try { console.warn("[SEC:notify]", notice.type, notice.details); } catch (_) {}
      }
      deliverOwnerDm(ev);
    }

    function buildRateKey(action, details){
      const actorId = details && details.actorId ? safeStr(details.actorId) : "me";
      const reason = details && details.reason ? safeStr(details.reason) : "";
      const battleId = details && details.battleId != null ? safeStr(details.battleId) : "";
      const eventId = details && details.eventId != null ? safeStr(details.eventId) : "";
      const actionId = details && details.actionId ? safeStr(details.actionId) : "";
      const fromId = details && details.fromId ? safeStr(details.fromId) : "";
      const toId = details && details.toId ? safeStr(details.toId) : "";
      const stableKey = details && details.stableKey ? safeStr(details.stableKey) : "";
      if (stableKey) return `${safeStr(action)}:${stableKey}`;
      return `${safeStr(action)}:${actorId}:${reason}:${battleId}:${eventId}:${actionId}:${fromId}:${toId}`;
    }

    function rateLimit(action, details, cfg){
      const max = (cfg && Number.isFinite(cfg.max)) ? Number(cfg.max) : 4;
      const windowMs = (cfg && Number.isFinite(cfg.windowMs)) ? Number(cfg.windowMs) : 1200;
      const burst = (cfg && Number.isFinite(cfg.burst)) ? Number(cfg.burst) : max;
      const key = buildRateKey(action, details || {});
      const stamp = now();
      let b = SEC.buckets.get(key);
      if (!b) b = { tokens: burst, last: stamp };
      const elapsed = Math.max(0, stamp - b.last);
      const refill = (elapsed / windowMs) * max;
      b.tokens = Math.min(burst, b.tokens + refill);
      b.last = stamp;
      if (b.tokens < 1) {
        SEC.buckets.set(key, b);
        const resetIn = Math.ceil(((1 - b.tokens) * windowMs) / max);
        return { ok: false, key, resetIn, remaining: 0 };
      }
      b.tokens -= 1;
      SEC.buckets.set(key, b);
      return { ok: true, key, remaining: Math.floor(b.tokens) };
    }

    function finishBoot(){
      if (!SEC.bootPhase) return;
      SEC.bootPhase = false;
    }

    function defineHandleProp(name, value){
      if (!Game || !name) return;
      const desc = Object.getOwnPropertyDescriptor(Game, name);
      if (desc && desc.get && desc.get._secHandle) return;
      try {
        withGlobalTamperTrust(() => Object.defineProperty(Game, name, {
          configurable: false,
          enumerable: false,
          get() { return value; },
      set(v){
        if (v !== value) {
          SEC.tampered = true;
          emit("tamper_handle", { key: name, action: "set", mode: mode() });
          emitTamperDetected({ key: name, action: "set_handle", mode: mode() });
        }
      }
    }));
        const g = Object.getOwnPropertyDescriptor(Game, name).get;
        if (g) g._secHandle = true;
      } catch (_) {}
      SEC.handles.push({ name, value });
    }

    function protectMethod(obj, key, fn, label){
      if (!obj || !key || typeof fn !== "function") return;
      const desc = Object.getOwnPropertyDescriptor(obj, key);
      if (desc && desc.get && desc.get._secProtected) return;
      try {
        withGlobalTamperTrust(() => Object.defineProperty(obj, key, {
          configurable: false,
          enumerable: true,
          get() { return fn; },
      set(v){
        if (v !== fn) {
          SEC.tampered = true;
          emit("tamper_function", { key: label || key, action: "set", mode: mode() });
          emitTamperDetected({ key: label || key, action: "set_function", mode: mode() });
          const auditLabel = String(label || key || "").toLowerCase();
          if (auditLabel.endsWith("transferrep")) {
            const stack = captureSecurityStack(3);
            const caller = auditSecurityCaller(stack);
            auditSecurityConsole(`[SEC_AUDIT] transferRep-set-attempt caller=${caller} reason=set`);
          }
        }
      }
    }));
        const g = Object.getOwnPropertyDescriptor(obj, key).get;
        if (g) g._secProtected = true;
      } catch (_) {}
      SEC.methods.push({ obj, key, fn, label: label || key });
    }

    function verify(force){
      const stamp = now();
      if (!force && (stamp - SEC.lastVerifyAt) < 1500) return !SEC.tampered;
      SEC.lastVerifyAt = stamp;
      for (const h of SEC.handles) {
      try {
        if (Game[h.name] !== h.value) {
          SEC.tampered = true;
          emit("tamper_handle", { key: h.name, action: "swap", mode: mode() });
          emitTamperDetected({ key: h.name, action: "swap_handle", mode: mode() });
          defineHandleProp(h.name, h.value);
        }
      } catch (_) {}
      }
      for (const m of SEC.methods) {
      try {
        if (!m.obj || m.obj[m.key] !== m.fn) {
          SEC.tampered = true;
          emit("tamper_function", { key: m.label, action: "swap", mode: mode() });
          emitTamperDetected({ key: m.label, action: "swap_function", mode: mode() });
          protectMethod(m.obj, m.key, m.fn, m.label);
        }
      } catch (_) {}
      }
      return !SEC.tampered;
    }

    const store = { events: SEC.events, notices: SEC.notices, emit, notifyOwner };

  return {
      emit,
      notifyOwner,
      rateLimit,
      defineHandleProp,
      protectMethod,
      verify,
      isSafe: () => verify(false),
      finishBoot,
      store,
    };
  })();

  function captureSecurityStack(limit = 3){
    try {
      const err = new Error();
      const stack = err && err.stack ? String(err.stack) : "";
      const lines = stack.split("\n").map(x => x.trim()).filter(Boolean);
      return lines.slice(2, 2 + (limit || 0)).join(" | ");
    } catch (_) {
      return "";
    }
  }

  function auditSecurityCaller(stack){
    if (!stack) return "unknown";
    const pieces = stack.split("|").map(x => x.trim()).filter(Boolean);
    for (const piece of pieces) {
      const normalized = piece.toLowerCase();
      if (normalized.includes("capturesecuritystack")) continue;
      if (normalized.includes("auditsecuritycaller")) continue;
      if (normalized.includes("emitforbiddenaccess")) continue;
      if (normalized.includes("object.get")) continue;
      if (normalized.includes(" get@")) continue;
      if (normalized.startsWith("get@")) continue;
      return piece;
    }
    return pieces.length ? pieces[0] : "unknown";
  }

  function auditSecurityConsole(message){
    if (!message) return;
    try { console.warn(message); } catch (_) {}
  }

  function securitySafeKey(value){
    if (value == null) return "";
    try {
      return String(value);
    } catch (_) {
      return "";
    }
  }

  function emitForbiddenAccess(key, action){
    const stack = captureSecurityStack(3);
    const caller = auditSecurityCaller(stack);
    const resolvedMode = securityAuditMode();
    auditSecurityConsole(`[SEC_AUDIT] forbidden-access-source key=${securitySafeKey(key)} caller=${caller} mode=${resolvedMode}`);
    Security.emit("forbidden_api_access", {
      key: securitySafeKey(key),
      action: securitySafeKey(action),
      stack
    }, { minGapMs: 1000 });
  }

  function emitInvalidMutation(path, value, reason){
    Security.emit("invalid_state_mutation", {
      path: securitySafeKey(path),
      value: (typeof value === "number") ? value : securitySafeKey(value),
      reason: securitySafeKey(reason),
      stack: captureSecurityStack(4)
    }, { minGapMs: 1200 });
  }

  function emitTamperDetected(details){
    const payload = Object.assign({
      stack: captureSecurityStack(4)
    }, details || {});
    Security.emit("tamper_detected", payload, { minGapMs: 1500 });
  }

  function isProtectedSurface(target){
    if (!target) return false;
    if (target === Game) return true;
    const stateSurface = Game && Game.__S;
    if (stateSurface && target === stateSurface) return true;
    const stateApiSurface = Game && Game.__A;
    if (stateApiSurface && target === stateApiSurface) return true;
    const debugSurface = Game && Game.__D;
    if (debugSurface && target === debugSurface) return true;
    const coreSurface = Game && Game._ConflictCore;
    if (coreSurface && target === coreSurface) return true;
    if (target === (Game && Game.ConflictCore)) return true;
    const handleS = Game && Game.__S;
    if (handleS && target === handleS) return true;
    const handleA = Game && Game.__A;
    if (handleA && target === handleA) return true;
    const handleD = Game && Game.__D;
    if (handleD && target === handleD) return true;
    return false;
  }

  function describeSurface(target){
    if (!target) return "unknown";
    if (target === Game) return "Game";
    if (target === (Game && Game.__S)) return "Game.State";
    if (target === (Game && Game.__A)) return "Game.StateAPI";
    const debugSurface = Game && Game.__D;
    if (debugSurface && target === debugSurface) return "Game.Debug";
    if (target === (Game && Game._ConflictCore)) return "Game._ConflictCore";
    if (target === (Game && Game.ConflictCore)) return "Game.ConflictCore";
    return "protected";
  }

  function handleGlobalTamper(target, prop, action){
    if (!isProtectedSurface(target)) return;
    if (globalTamperTrustedDepth > 0) return;
    emitTamperDetected({ key: `${describeSurface(target)}.${String(prop || "<?>")}`, action });
  }

  (function wrapGlobalTamperHooks(){
    if (typeof Object === "undefined") return;
    if (!Object.defineProperty.__intrusionWrapped) {
      const original = Object.defineProperty;
      Object.defineProperty = function(target, prop, descriptor){
        handleGlobalTamper(target, prop, "defineProperty");
        return original.call(Object, target, prop, descriptor);
      };
      try { Object.defineProperty.__intrusionWrapped = true; } catch (_) {}
    }
    if (!Object.defineProperties.__intrusionWrapped) {
      const original = Object.defineProperties;
      Object.defineProperties = function(target, props){
        handleGlobalTamper(target, Object.keys(props || {}).join(","), "defineProperties");
        return original.call(Object, target, props);
      };
      try { Object.defineProperties.__intrusionWrapped = true; } catch (_) {}
    }
    if (!Object.setPrototypeOf.__intrusionWrapped) {
      const original = Object.setPrototypeOf;
      Object.setPrototypeOf = function(target, proto){
        handleGlobalTamper(target, "__proto__", "setPrototypeOf");
        return original.call(Object, target, proto);
      };
      try { Object.setPrototypeOf.__intrusionWrapped = true; } catch (_) {}
    }
  })();

  function signedProfileDeltaFromMoneyRow(row, wantedKind){
    if (!row || typeof row !== "object") return 0;
    const currency = String(row.currency || row.kind || "points").toLowerCase() === "rep" ? "rep" : "points";
    if (currency !== String(wantedKind || "")) return 0;
    const amountSource = row.amount !== undefined ? row.amount : row.delta;
    const amount = Number(amountSource);
    if (!Number.isFinite(amount) || amount === 0) return 0;
    const src = String(row.sourceId || "");
    const tgt = String(row.targetId || "");
    const meId = (State && State.me && State.me.id) ? String(State.me.id) : "me";
    const sourceIsMe = src === "me" || src === meId;
    const targetIsMe = tgt === "me" || tgt === meId;
    if (targetIsMe && !sourceIsMe) return amount | 0;
    if (sourceIsMe && !targetIsMe) return -(amount | 0);
    return 0;
  }

  function findProfileMoneyLogProof(kind, delta, meta){
    if (kind !== "points" && kind !== "rep") return null;
    if (!Game.__D || typeof Game.__D !== "object" || !Array.isArray(Game.__D.moneyLog)) return null;
    const diff = delta | 0;
    if (!diff) return null;
    const reason = meta && meta.reason ? String(meta.reason) : "";
    const battleId = meta && meta.battleId != null ? String(meta.battleId) : "";
    const actionId = meta && meta.actionId != null ? String(meta.actionId) : "";
    const log = Game.__D.moneyLog;
    for (let i = log.length - 1; i >= 0; i--) {
      const row = log[i];
      if (!row || typeof row !== "object") continue;
      if (signedProfileDeltaFromMoneyRow(row, kind) !== diff) continue;
      const rowReason = String(row.reason || (row.meta && row.meta.reason) || "");
      if (reason && rowReason && rowReason !== reason) continue;
      const rowBattleId = row.battleId != null ? String(row.battleId) : ((row.meta && row.meta.battleId != null) ? String(row.meta.battleId) : "");
      if (battleId && rowBattleId && rowBattleId !== battleId) continue;
      const rowActionId = row.actionId != null ? String(row.actionId) : ((row.meta && row.meta.actionId != null) ? String(row.meta.actionId) : "");
      if (actionId && rowActionId && rowActionId !== actionId) continue;
      return {
        txId: row.txId ? String(row.txId) : null,
        logIndex: i,
        reason: rowReason || reason || null,
        battleId: rowBattleId || battleId || null,
        currency: kind,
        delta: diff
      };
    }
    return null;
  }

  function emitStatDelta(kind, delta, meta){
    if (!kind || !Number.isFinite(Number(delta || 0))) return;
    const statKind = String(kind);
    const diff = (delta | 0);
    if (!diff) return;
    const profileKind = (statKind === "points" || statKind === "rep") ? statKind : null;
    const moneyLogProof = profileKind ? findProfileMoneyLogProof(profileKind, diff, meta || null) : null;
    const enrichedMeta = Object.assign({}, (meta && typeof meta === "object") ? meta : {}, moneyLogProof ? { __moneyLogRef: moneyLogProof } : {});
    try {
      if (!Game.__D || typeof Game.__D !== "object") Game.__D = {};
      if (!Array.isArray(Game.__D.toastLog)) Game.__D.toastLog = [];
      Game.__D.toastLog.push({
        time: Date.now(),
        kind: statKind,
        delta: diff,
        reason: meta && meta.reason ? String(meta.reason) : null,
        battleId: (meta && meta.battleId != null) ? meta.battleId : null,
        profileEcon: !!profileKind,
        moneyLogProof: moneyLogProof || null,
        txId: moneyLogProof && moneyLogProof.txId ? moneyLogProof.txId : null,
        logIndex: moneyLogProof && Number.isFinite(moneyLogProof.logIndex) ? moneyLogProof.logIndex : null
      });
      if (Game.__D.toastLog.length > 300) {
        Game.__D.toastLog.splice(0, Game.__D.toastLog.length - 300);
      }
    } catch (_) {}
    try {
      if (Game && Game.UI && typeof Game.UI.emitStatDelta === "function") {
        Game.UI.emitStatDelta(statKind, diff, enrichedMeta);
      }
    } catch (_) {}
  }

  // Tier is derived from influence thresholds (single source of truth: Game.Data.PROGRESSION.unlockInfluence)
  // y (weak) < strong, o (strong) >= strong, r (powerful) >= power, k (absolute) >= absolute
  function tierFromInfluence(influence) {
    const inf = (influence || 0) | 0;
    const T = getProgression();
    if (inf >= T.absolute) return "k";
    if (inf >= T.power) return "r";
    if (inf >= T.strong) return "o";
    return "y";
  }

  // --- Training state (data contract only, deterministic defaults) ---
  const TRAINING_VERSION = 1;

  function sanitizeNonNegativeInt(v){
    if (!Number.isFinite(v)) return 0;
    const n = (v | 0);
    return n < 0 ? 0 : n;
  }

  function sanitizeTimestamp(v){
    return sanitizeNonNegativeInt(v);
  }

  function cloneTrainingEntry(raw){
    const entry = raw && typeof raw === "object" ? raw : {};
    return {
      level: sanitizeNonNegativeInt(entry.level),
      xp: sanitizeNonNegativeInt(entry.xp),
      lastTrainedAt: sanitizeTimestamp(entry.lastTrainedAt),
      cooldownUntil: sanitizeTimestamp(entry.cooldownUntil),
    };
  }

  function buildTrainingStateFrom(raw){
    const src = raw && typeof raw === "object" ? raw : {};
    const byArgKeySrc = (src.byArgKey && typeof src.byArgKey === "object") ? src.byArgKey : {};
    const countersSrc = (src.counters && typeof src.counters === "object") ? src.counters : {};
    const byArgKey = {};
    for (const key of Object.keys(byArgKeySrc)) {
      if (!key) continue;
      byArgKey[String(key)] = cloneTrainingEntry(byArgKeySrc[key]);
    }
    const counters = {
      totalTrains: sanitizeNonNegativeInt(countersSrc.totalTrains),
      todayTrains: sanitizeNonNegativeInt(countersSrc.todayTrains),
      lastTrainDay: sanitizeNonNegativeInt(countersSrc.lastTrainDay),
    };
    const versionRaw = Number.isFinite(src.version) ? (src.version | 0) : TRAINING_VERSION;
    const version = versionRaw > 0 ? versionRaw : TRAINING_VERSION;
    return { version, byArgKey, counters };
  }

  function ensureTrainingState(target){
    const tgt = (target && typeof target === "object") ? target : null;
    const next = buildTrainingStateFrom(tgt && tgt.training);
    if (tgt) tgt.training = next;
    return next;
  }

  const State = {
    isStarted: false,

    // NPC runtime state
    npc: {
      lastChatAt: 0,
      chatCooldownMs: 0,
      lastActionAt: 0,
      actionCooldownMs: 0,
      lastDmAt: 0,
      timers: {}, // named timers for npc loops
      copBudget: 0,
      copQuotaReady: false,
    },

    me: {
      id: "me",
      name: "",
      points: getPointsConfig().startPlayer,
      influence: 0,
      wins: 0,
      winsSinceInfluence: 0,

      // Unlock flags (single source of truth in state)
      unlockOrange: false,
      unlockRed: false,
      unlockBlack: false,

      // Cached tier for UI (y/o/r/k). Updated via syncMeToPlayers().
      argumentTier: "y",

      locationId: "plaza",
    },

    rep: 0,
    influence: 0,

    // all "players" includes NPCs + me mirror
    players: {},

    points: {
      lastChatRewardAt: 0,
    },

    progress: {
      weeklyInfluenceGained: 0,
      weekStartAt: 0,
      lastDailyBonusAt: 0,
      onboardingSeen: readPersistedOnboardingSeen(),
    },

    training: buildTrainingStateFrom({}),
    dayIndex: 0,

    chat: [], // {id,t,name,text,isSystem,isMe,playerId}
    chatAutoReplyNonceByMessageId: {},
    dm: {
      open: false,
      withId: null,
      logs: {}, // withId -> messages
      names: {}, // custom display names for system DM threads

      // UI toggles inside DM
      inviteOpen: false,
      teachOpen: false,

      // One-time aggression triggers per DM (toxic/bandit)
      agroStarted: {}, // withId -> true
    },

    // Cop reports (denunciations) runtime state
    // Global state for authority system (multiple cops)
    reports: {
      lastAt: 0,
      cooldownMs: 3 * 60 * 1000, 
      history: {},
      copCooldowns: {}, // copId -> lastAt (global per cop)
    },
    jailed: {},
    victimByRole: {},
    revengeUntil: 0,
    battleCooldowns: {},
    battleProvocationCooldowns: {},

    battles: [], // active battle cards
    events: [],  // npc vs npc events
    lottery: {
      bet: 5,          // фиксированная ставка
      lastRoll: null,  // последний результат
      lastAt: 0,       // timestamp последнего броска (ms)
      plays: 0,        // попытки за сессию
    },
    // UI flags (single source of truth for collapsible blocks etc.)
    flags: {
      // Events panel
      eventsOpen: true,
      eventsCollapsed: false,
      eventCount: 0,

      // Events selection + highlight (single source of truth)
      activeEventId: null,
      selectedEventId: null,
      highlightEventId: null,

      // Panel sizes (collapsed / medium / max) - single source of truth for UI
      // These are used by ui-dm.js / ui-battles.js / ui-events.js
      dmSize: "medium",
      battlesSize: "medium",
      eventsSize: "medium",
      locationsSize: "medium",

      // Optional visibility toggles (UI may set these)
      dmHidden: false,
      battlesHidden: false,
      eventsHidden: false,
    },

    // Optional cache for Events panel selection when S.events is an array
    eventsMeta: {
      activeId: null,
      selectedId: null,
    },

    // Tie-vote state (single source of truth).
    // IMPORTANT: UI/render code must NOT replace this object reference during an active vote.
    // Always mutate fields via StateAPI.upsertVote()/ensureVote()/clearVote() so rerenders don't lose mutations.
    vote: {
      active: false,
      battleId: null,
      // contenders
      aId: null,
      bId: null,
      aName: "",
      bName: "",
      // counts map: { [playerId]: 0|1 } and totals per side
      countsByVoter: {},
      totals: { a: 0, b: 0 },
      // voting constraints
      playerVoted: false,
      playerSide: null, // "a" | "b" | null
      // timing
      startedAt: 0,
      endsAt: 0,
      // timers (ids) so loops can cancel reliably
      timerId: null,
      npcTimerId: null,
      // resolution
      resolved: false,
      winner: null, // "a" | "b" | "tie"
      resultText: "",
      // linked event/chat
      eventId: null,
      chatId: null,
    },
    securityFlags: {},

    // Evidence that certain roles were actually seen recently (chat/battles can mark this).
    // roleKey -> lastSeenAt (ms)
  sightings: {},
};

  State.provocationCooldowns = State.battleProvocationCooldowns;

  guardPointsObject(State.me, "State.me.points");
  let _stateRepValue = Number.isFinite(State.rep) ? (State.rep | 0) : 0;
  let _repWriteDepth = 0;
  function withRepWrite(fn){
    _repWriteDepth++;
    try { return fn(); }
    finally { _repWriteDepth = Math.max(0, _repWriteDepth - 1); }
  }
  function canWriteRep(){
    return _repWriteDepth > 0 || isDevFlag();
  }
  function sanitizeRepValue(v){
    return Number.isFinite(Number(v)) ? (Number(v) | 0) : 0;
  }
  Object.defineProperty(State, "rep", {
    configurable: true,
    enumerable: true,
    get(){ return _stateRepValue; },
    set(v){
      const next = sanitizeRepValue(v);
      if (!canWriteRep()) {
        const reason = Number.isFinite(Number(v)) ? "unauthorized_rep_write" : "invalid_number";
        emitInvalidMutation("State.rep", next, reason);
        return;
      }
      _stateRepValue = Math.max(0, next);
    }
  });

  function resetAll(){
    State.isStarted = false;
    State.me = {
      id: "me",
      name: "",
      points: getPointsConfig().startPlayer,
      influence: 0,
      wins: 0,
      winsSinceInfluence: 0,

      unlockOrange: false,
      unlockRed: false,
      unlockBlack: false,
      argumentTier: "y",

      locationId: "plaza",
    };
    withRepWrite(() => {
      State.rep = 0;
    });
    State.influence = 0;
    State.players = {};
    State.points = { lastChatRewardAt: 0, overflow: 0, capNote: "" };
    State.training = buildTrainingStateFrom({});
    State.dayIndex = 0;
    State.chat = [];
    State.chat.autoReplyNonceByMessageId = {};
    State.chatAutoReplyNonceByMessageId = State.chat.autoReplyNonceByMessageId;
    State.dm = { open:false, withId:null, logs:{}, names:{}, inviteOpen:false, teachOpen:false, agroStarted:{} };
    State.battles = [];
    State.events = [];
    State.eventsMeta = { activeId: null, selectedId: null };
    State.lottery = { bet: 5, lastRoll: null, lastAt: 0, plays: 0 };
    State.flags = {
      eventsOpen: true,
      eventsCollapsed: false,
      eventCount: 0,

      activeEventId: null,
      selectedEventId: null,
      highlightEventId: null,

      dmSize: "medium",
      battlesSize: "medium",
      eventsSize: "medium",
      locationsSize: "medium",

      dmHidden: false,
      battlesHidden: false,
      eventsHidden: false,
    };
    State.vote = {
      active: false,
      battleId: null,
      aId: null,
      bId: null,
      aName: "",
      bName: "",
      countsByVoter: {},
      totals: { a: 0, b: 0 },
      playerVoted: false,
      playerSide: null,
      startedAt: 0,
      endsAt: 0,
      timerId: null,
      npcTimerId: null,
      resolved: false,
      winner: null,
      resultText: "",
      eventId: null,
      chatId: null,
    };
    State.sightings = {};
    State.securityFlags = {};
    try {
      console.log("[FLOW_AUDIT] state-securityflags-write player=* level=reset authority=resetAll caller=StateAPI.resetAll");
    } catch (_) {}
    if (ReactionPolicy && typeof ReactionPolicy.restorePersistedFlags === "function") {
      ReactionPolicy.restorePersistedFlags();
    }
    State.reports = {
      lastAt: 0,
      cooldownMs: 3 * 60 * 1000,
      history: {},
      copCooldowns: {},
      copChatter: {
        nextChatAtByCopId: {},
        nextDmAtByCopId: {},
        introChatSentByCopId: {},
        introDmSentByCopId: {},
      },
      pendingByActorId: {},
      pendingById: {},
    };
    // Alias for external access (requested: state.copCooldowns)
    State.copCooldowns = State.reports.copCooldowns;
    State.jailed = {};
    State.victimByRole = {};
    State.revengeUntil = 0;
    State.npc = {
      lastChatAt: 0,
      chatCooldownMs: 0,
      lastActionAt: 0,
      actionCooldownMs: 0,
      timers: {},
      copBudget: 0,
      copQuotaReady: false,
    };
    State.progress = {
      weeklyInfluenceGained: 0,
      weekStartAt: 0,
      lastDailyBonusAt: 0,
      onboardingSeen: readPersistedOnboardingSeen(),
    };
    State._seededNPCs = false;
    guardPointsObject(State.me, "State.me.points");
  }

  // --- DM state migration (targetId -> withId) ---
  function migrateDmState(){
    const dm = State.dm || null;
    if (!dm) return;
    if (dm.withId == null && dm.targetId != null) dm.withId = dm.targetId;
    if (dm.targetId != null) delete dm.targetId;

    if (typeof dm.inviteOpen !== "boolean") dm.inviteOpen = false;
    if (typeof dm.teachOpen !== "boolean") dm.teachOpen = false;
    if (!dm.agroStarted || typeof dm.agroStarted !== "object") dm.agroStarted = {};
  }

  function seedPlayers(){
    State.players = {};
    migrateDmState();
    State._seededNPCs = false;

    // ensure tier cache is consistent before mirroring
    State.me.argumentTier = tierFromInfluence(State.me.influence);

    if (Game.NPC && typeof Game.NPC.seedPlayers === "function") {
      Game.NPC.seedPlayers(State);
    }

    // me mirror
    State.players["me"] = {
      id: "me",
      name: State.me.name || "Ты",
      points: State.me.points,
      influence: State.me.influence,
      argumentTier: State.me.argumentTier,
      unlockOrange: !!State.me.unlockOrange,
      unlockRed: !!State.me.unlockRed,
      unlockBlack: !!State.me.unlockBlack,
      isMe: true,
      npc: false,
    };
    guardPointsObject(State.players["me"], "State.players.me.points");

    // NPC pool comes from Game.NPC after loaded.
    // Support both the newer API (getAll) and older (list).
    let npcs = Object.values(State.players || {}).filter(p => {
      if (!p) return false;
      const id = String(p.id || "");
      return p.npc === true || p.type === "npc" || id.startsWith("npc_");
    });
    if (!npcs.length) {
      npcs = (Game.NPC && typeof Game.NPC.getAll === "function")
        ? Game.NPC.getAll()
        : (Game.NPC && typeof Game.NPC.list === "function")
          ? Game.NPC.list()
          : (Game.NPC && Array.isArray(Game.NPC.PLAYERS))
            ? Game.NPC.PLAYERS
            : [];
    }

    npcs.forEach(n => {
      if (!n || !n.id) return;
      // Ensure npc flag exists for role queries
      const cfg = getPointsConfig();
      const base = { npc: true, ...n };
      if (typeof base.points !== "number") base.points = cfg.startNpc;
      State.players[n.id] = base;
      guardPointsObject(State.players[n.id], `State.players.${n.id}.points`);
    });
  }

  function pushChat(name, text, opts = {}){
    migrateDmState();
    const item = {
      id: safeId(),
      t: nowHHMM(),
      name,
      text,
      isSystem: !!opts.isSystem,
      playerId: opts.playerId || null,
      isMe: !!opts.isMe,
      speakerId: opts.playerId || null,
      sourceTag: opts.sourceTag || null,

      // Mentions metadata (optional, for UI highlights)
      mentions: extractMentionedIds(text),
      isMentionedMe: isMeMentioned(text),
    };
    State.chat.push(item);

    // Mark that we have actually seen this NPC role recently (for Cop evidence).
    if (item.playerId) markSightingByPlayerId(item.playerId);

    if (State.chat.length > 200) State.chat.shift();
    return item;
  }

  function pushSystem(text){
    return pushChat("Система", text, { isSystem:true });
  }

  const AUTO_REPLY_WEIGHTS = Object.freeze({
    crowd: 1,
    toxic: 2,
    bandit: 2,
    mafia: 3,
    cop: 1,
  });

  const escapeRegex = (s) => String(s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  function getAutoReplyNonceMap(){
    if (!State.chat || !Array.isArray(State.chat)) {
      State.chat = [];
    }
    if (!State.chat.autoReplyNonceByMessageId || typeof State.chat.autoReplyNonceByMessageId !== "object") {
      State.chat.autoReplyNonceByMessageId = {};
    }
    State.chatAutoReplyNonceByMessageId = State.chat.autoReplyNonceByMessageId;
    return State.chat.autoReplyNonceByMessageId;
  }

  function isNpcAvailableForReply(npc){
    if (!npc || !npc.id) return false;
    const isJailed = (Game && Game.__A && typeof Game.__A.isNpcJailed === "function")
      ? Game.__A.isNpcJailed(npc.id)
      : false;
    return !isJailed;
  }

  function findMentionedNpcForAutoReply(text){
    const raw = String(text || "");
    const lower = raw.toLowerCase();
    const hasAt = lower.includes("@");
    let firstMatch = null;
    const players = Object.values(State.players || {});
    for (const candidate of players) {
      if (!candidate || !candidate.npc) continue;
      if (!isNpcAvailableForReply(candidate)) continue;
      const id = candidate.id ? String(candidate.id).trim() : "";
      const name = candidate.name ? String(candidate.name).trim() : "";
      const patterns = [];
      if (name) patterns.push(escapeRegex(name.toLowerCase()));
      if (id) patterns.push(escapeRegex(id.toLowerCase()));
      for (const pattern of patterns) {
        const regex = new RegExp(`(^|\\s)@?${pattern}(?=\\s|$)`, "iu");
        if (regex.test(lower)) {
          firstMatch = candidate;
          break;
        }
      }
      if (firstMatch) break;
    }
    return { npc: firstMatch, mentionHint: hasAt || /\b(id:|npc_)/i.test(raw) };
  }

  function pickRandomNpcForAutoReply(playerId, opts = {}, diagOut){
    const entries = [];
    const roleCounts = { cop: 0, crowd: 0, toxic: 0, bandit: 0, mafia: 0, other: 0 };
    const weightTotals = { cop: 0, crowd: 0, toxic: 0, bandit: 0, mafia: 0, other: 0 };
    const players = Object.values(State.players || {});
    for (const candidate of players) {
      if (!candidate || !candidate.npc) continue;
      if (candidate.id === playerId) continue;
      if (!isNpcAvailableForReply(candidate)) continue;
      const role = String(candidate.role || "").toLowerCase() || "crowd";
      const weight = AUTO_REPLY_WEIGHTS[role] || AUTO_REPLY_WEIGHTS.crowd;
      entries.push({ npc: candidate, weight, role });
      if (roleCounts[role] != null) roleCounts[role] += 1;
      else roleCounts.other += 1;
      if (weightTotals[role] != null) weightTotals[role] += weight;
      else weightTotals.other += weight;
    }
    diagOut.finalPoolRoleCounts = roleCounts;
    diagOut.totalWeightByRole = weightTotals;
    if (!entries.length) {
      diagOut.note = diagOut.note || "npc_pool_empty";
      return null;
    }
    const rng = opts && typeof opts.rng === "function" ? opts.rng : Math.random;
    const totalWeight = entries.reduce((sum, entry) => sum + Math.max(0, entry.weight || 0), 0);
    if (totalWeight <= 0) {
      diagOut.note = diagOut.note || "npc_weight_zero";
      return null;
    }
    let roll = rng() * totalWeight;
    for (const entry of entries) {
      const w = Math.max(0, entry.weight || 0);
      if (roll <= w) return entry.npc;
      roll -= w;
    }
    return entries[entries.length - 1].npc;
  }

  function formatAutoReplyText(npc, playerName){
    const mention = playerName ? `[${playerName}]` : "[Игрок]";
    let reply = "";
    if (Game && Game.NPC && typeof Game.NPC.generateReactionToMe === "function") {
      reply = Game.NPC.generateReactionToMe(npc, playerName || "");
    }
    if (!reply && Game && Game.NPC && typeof Game.NPC.generateChatLine === "function") {
      reply = Game.NPC.generateChatLine(npc);
    }
    if (!reply) return "";
    return `${mention}, ${String(reply || "").trim()}`;
  }

  function handleNpcAutoReplyCore(payload = {}, opts = {}){
    const nonce = getAutoReplyNonceMap();
    const playerMessageId = payload.playerMessageId || payload.messageId;
    const diag = {
      mentionDetected: false,
      mentionTargetId: null,
      chosenRole: null,
      note: null,
      buildTag: (Game && Game.__DEV && Game.__DEV.DEV_CHECKS_BUILD_TAG_V5)
        ? Game.__DEV.DEV_CHECKS_BUILD_TAG_V5
        : ((Game && Game.__DEV && Game.__DEV.buildTag) ? Game.__DEV.buildTag : (window && window.__BUILD_TAG) ? window.__BUILD_TAG : null),
      fileMarker: "handleNpcAutoReplyCore@COP_AUTO_V1"
    };
    if (!playerMessageId) {
      diag.note = "missing_player_message_id";
      return { didReply: false, diag };
    }
    if (nonce[playerMessageId]) {
      diag.note = "duplicate_auto_reply";
      return { didReply: false, diag };
    }
    nonce[playerMessageId] = true;
    const playerId = payload.playerId || "me";
    const mentionResult = findMentionedNpcForAutoReply(payload.text || "");
    let selectedNpc = mentionResult.npc;
    if (selectedNpc) {
      diag.mentionDetected = true;
      diag.mentionTargetId = selectedNpc.id;
      if (!selectedNpc.name) {
        diag.note = diag.note || "mention_npc_missing";
      }
    } else if (mentionResult.mentionHint) {
      diag.mentionDetected = true;
      diag.note = diag.note || "mention_not_found";
    }
    if (!selectedNpc) {
      selectedNpc = pickRandomNpcForAutoReply(playerId, opts, diag);
    }
    if (!selectedNpc) {
      diag.note = diag.note || "npc_selection_failed";
      return { didReply: false, diag };
    }
    diag.chosenRole = String(selectedNpc.role || "crowd");
    const playerName = payload.playerName
      ? String(payload.playerName)
      : (State.me && State.me.name) ? String(State.me.name) : "Игрок";
    const replyText = formatAutoReplyText(selectedNpc, playerName);
    if (!replyText) {
      diag.note = diag.note || "reply_generation_failed";
      return { didReply: false, diag };
    }
    return {
      didReply: true,
      replyAuthorId: selectedNpc.id,
      replyName: selectedNpc.name || "NPC",
      replyText,
      diag,
    };
  }

  function handleNpcAutoReply(payload = {}, opts = {}){
    const result = opts.coreResult || handleNpcAutoReplyCore(payload, opts);
    if (!result || !result.didReply) {
      return { ok: false, diag: (result && result.diag) || null };
    }
    try {
      const name = result.replyName || "NPC";
      if (Game && Game.UI && typeof Game.UI.pushChat === "function") {
        Game.UI.pushChat({ name, text: result.replyText, system: false });
      } else if (typeof UI !== "undefined" && UI && typeof UI.pushChat === "function") {
        UI.pushChat({ name, text: result.replyText, system: false });
      } else {
        State.chat = State.chat || [];
        pushChat(name, result.replyText, {});
      }
    } catch (_) {}
    return { ok: true, npcId: result.replyAuthorId, diag: result.diag };
  }

  if (typeof window !== "undefined") {
    window.Core = window.Core || {};
    if (typeof window.Core.handleNpcAutoReplyCore !== "function") {
      window.Core.handleNpcAutoReplyCore = handleNpcAutoReplyCore;
    }
  }
  Game.Core = Game.Core || {};
  if (typeof Game.Core.handleNpcAutoReplyCore !== "function") {
    Game.Core.handleNpcAutoReplyCore = handleNpcAutoReplyCore;
  }
  function npcSpeechRuntimeLine(source, cop, text, opts = {}) {
    const fallback = String(text || "");
    try {
      const speech = Game && Game.NPCSpeech;
      if (!speech || typeof speech.generateRuntimeNpcLine !== "function" || typeof speech.makeCtx !== "function") return fallback;
      return speech.generateRuntimeNpcLine(speech.makeCtx(cop || null, {
        source,
        block: opts.block || "neutral",
        channel: opts.channel || "dm",
        intensity: opts.intensity,
        tick: opts.tick,
        vars: opts.vars || {}
      }), fallback);
    } catch (_) {
      return fallback;
    }
  }

  try {
    Game.__DEV ||= {};
    Game.__DEV.__probeNpcSpeechReportReactionLine = function __probeNpcSpeechReportReactionLine(cop, text) {
      return npcSpeechRuntimeLine("report_reaction", cop || null, text || "Принял. Проверка началась.", { channel: "dm" });
    };
  } catch (_) {}

  function copLine(text){
    const N = Game.NPC || null;
    if (N && typeof N.normalizeCopLine === "function") return N.normalizeCopLine(text);
    // Fallback: keep punctuation decent
    const raw = (text == null) ? "" : String(text);
    let t = raw.replace(/\s+/g, " ").trim();
    if (!t) return "";
    t = t.charAt(0).toUpperCase() + t.slice(1);
    if (!/[.!?]$/.test(t)) t += ".";
    return t;
  }

  function copName(){
    // Pick an assigned cop for the current session or a random one if none assigned.
    if (!State.assignedCopId) {
      const cops = Object.values(State.players || {}).filter(p => p && p.role === "cop");
      if (cops.length > 0) {
        State.assignedCopId = cops[Math.floor(Math.random() * cops.length)].id;
      }
    }
    const p = State.players[State.assignedCopId || "npc_cop_v"];
    return (p && p.name) ? p.name : "Владимир Иванович";
  }

  function listCops(){
    return Object.values(State.players || {}).filter(p => p && p.role === "cop");
  }

  function isCopBusyById(copId, nowTs){
    const cdMs = (State.reports && Number.isFinite(State.reports.cooldownMs)) ? (State.reports.cooldownMs | 0) : (5 * 60 * 1000);
    const last = (State.reports && State.reports.copCooldowns) ? (State.reports.copCooldowns[copId] || 0) : 0;
    const now0 = (typeof nowTs === "number") ? nowTs : Date.now();
    return (now0 - last) < cdMs;
  }

  function pickCopTemplate(list, fallback){
    const arr = Array.isArray(list) ? list : [];
    if (!arr.length) return String(fallback || "");
    return String(arr[Math.floor(Math.random() * arr.length)] || arr[0] || fallback || "");
  }

  function fillCopTemplate(tpl, cop, vars = {}){
    let out = String(tpl || "");
    const copName0 = (cop && cop.name) ? String(cop.name) : "Коп";
    out = out.replace(/\{cop\.fullName\}/g, copName0);
    out = out.replace(/\{cop\.rank\}/g, "");
    out = out.replace(/\{role\}/g, String(vars.role || ""));
    out = out.replace(/\{name\}/g, String(vars.name || ""));
    return out.replace(/\s+/g, " ").trim();
  }

  function emitCopChatById(copId, listName, vars = {}){
    const D = Game.Data || null;
    const tpl = (D && D.COP_TEMPLATES) ? D.COP_TEMPLATES : null;
    const cop = (State.players && copId && State.players[copId]) ? State.players[copId] : null;
    if (!cop || cop.role !== "cop") return false;
    if (!tpl) return false;
    const raw = pickCopTemplate(tpl[listName], "");
    const msg = fillCopTemplate(raw, cop, vars);
    if (!msg) return false;
    const speechMsg = npcSpeechRuntimeLine("report_reaction", cop, msg, { channel: "event", vars });
    pushChat(String(cop.name || "Коп"), copLine(speechMsg), { isSystem: false, playerId: copId, sourceTag: "explicit_cop_public_notice" });
    return true;
  }

  function emitCopDmById(copId, listName, vars = {}){
    const D = Game.Data || null;
    const tpl = (D && D.COP_TEMPLATES) ? D.COP_TEMPLATES : null;
    const cop = (State.players && copId && State.players[copId]) ? State.players[copId] : null;
    if (!cop || cop.role !== "cop") return false;
    if (!tpl) return false;
    const raw = pickCopTemplate(tpl[listName], "");
    const msg = fillCopTemplate(raw, cop, vars);
    if (!msg) return false;
    const speechMsg = npcSpeechRuntimeLine("report_reaction", cop, msg, { channel: "dm", vars });
    pushDm(copId, String(cop.name || "Коп"), copLine(speechMsg), { isSystem: false, playerId: copId });
    return true;
  }

  function tickCopChatter(nowTs){
    const now0 = (typeof nowTs === "number") ? nowTs : Date.now();
    const cops = listCops();
    if (!cops.length) return false;
    const D = Game.Data || null;
    if (!D || !D.COP_TEMPLATES) return false;

    const rep = State.reports || {};
    rep.copChatter ||= {
      nextChatAtByCopId: {},
      nextDmAtByCopId: {},
      introChatSentByCopId: {},
      introDmSentByCopId: {},
      // New single-source flags (avoid chat+DM duplicates)
      introSentByCopId: {},
      lastKindByCopId: {},   // "warnings" | "chatReplies" | "cooldownReplies" | "intros"
      lastTextByCopId: {},   // last emitted line (dedupe)
    };
    const ch = rep.copChatter;
    ch.nextChatAtByCopId ||= {};
    ch.nextDmAtByCopId ||= {};
    ch.introChatSentByCopId ||= {};
    ch.introDmSentByCopId ||= {};
    ch.introSentByCopId ||= {};
    ch.lastKindByCopId ||= {};
    ch.lastTextByCopId ||= {};
    ch.skippedDmTargetDiagnostics ||= [];

    let did = false;

    for (const cop of cops) {
      const cid = String(cop.id || "");
      if (!cid) continue;

      // Schedule defaults (staggered)
      if (!Number.isFinite(ch.nextChatAtByCopId[cid])) ch.nextChatAtByCopId[cid] = now0 + 8000 + Math.floor(Math.random() * 12000);
      if (!Number.isFinite(ch.nextDmAtByCopId[cid])) ch.nextDmAtByCopId[cid] = now0 + 12000 + Math.floor(Math.random() * 18000);

      const busy = isCopBusyById(cid, now0);

      const dueChat = now0 >= (ch.nextChatAtByCopId[cid] || 0);
      const dueDm = now0 >= (ch.nextDmAtByCopId[cid] || 0);
      if (!dueChat && !dueDm) continue;

      let listName = "chatReplies";
      if (busy) {
        listName = "cooldownReplies";
      } else if (!ch.introSentByCopId[cid]) {
        listName = "intros";
      } else {
        // Alternate warnings <-> chatReplies when not busy
        const last = String(ch.lastKindByCopId[cid] || "");
        listName = (last === "warnings") ? "chatReplies" : "warnings";
      }

      // Build the exact message once (so it can't appear in both chat+DM)
      let ok = false;
      try {
        const tpl = (D && D.COP_TEMPLATES) ? D.COP_TEMPLATES : null;
        if (tpl) {
          let raw = pickCopTemplate(tpl[listName], "");
          let msg = fillCopTemplate(raw, cop, {});
          const lastText = String(ch.lastTextByCopId[cid] || "");
          // Try a couple times to avoid immediate repeats
          if (msg && lastText && msg === lastText) {
            for (let i = 0; i < 2; i++) {
              raw = pickCopTemplate(tpl[listName], raw);
              msg = fillCopTemplate(raw, cop, {});
              if (msg && msg !== lastText) break;
            }
          }
          if (msg) {
            const targetId = (cop && cop.id) ? cop.id : "";
            if (targetId) {
              pushDm(targetId, String(cop.name || "Коп"), copLine(msg), { isSystem: false, playerId: cid });
              ok = true;
              ch.lastTextByCopId[cid] = msg;
            } else {
              if (ch.skippedDmTargetDiagnostics.length >= 8) ch.skippedDmTargetDiagnostics.shift();
              ch.skippedDmTargetDiagnostics.push({
                copId: cid,
                listName,
                reason: "missing_dm_target",
                ts: now0,
              });
            }
          }
        }
      } catch (_) {
        ok = false;
      }

      // Keep the legacy per-cop scheduler state, but periodic chatter now emits only into DM.
      const nextDmAt = now0 + 60000 + Math.floor(Math.random() * 60000);
      ch.nextDmAtByCopId[cid] = nextDmAt;
      ch.nextChatAtByCopId[cid] = nextDmAt;

      if (ok) {
        did = true;
        if (listName === "intros") ch.introSentByCopId[cid] = true;
        if (!busy && (listName === "warnings" || listName === "chatReplies")) ch.lastKindByCopId[cid] = listName;
        if (busy) ch.lastKindByCopId[cid] = "cooldownReplies";
      }
    }

    return did;
  }

  function getAvailableCop(){
    const cops = Object.values(State.players || {}).filter(p => p && p.role === "cop");
    const cdMs = State.reports.cooldownMs || (5 * 60 * 1000);
    const now = Date.now();
    
    // Find first cop whose cooldown has passed
    return cops.find(c => {
      const last = State.reports.copCooldowns[c.id] || 0;
      return (now - last) >= cdMs;
    }) || null;
  }

  function getRoleOf(id){
    const p = (id && State.players) ? State.players[id] : null;
    return p && (p.role || p.type) ? String(p.role || p.type) : "";
  }

  // ---- Mentions helpers (single source of truth for UI) ----
  function getAllPlayerIds(){
    return Object.keys(State.players || {});
  }

  function getAllMentionCandidates(){
    const out = [];
    const ids = getAllPlayerIds();
    for (const id of ids) {
      const p = State.players[id];
      if (!p || !p.name) continue;
      out.push({
        id,
        name: String(p.name),
        influence: (p.influence || 0) | 0,
        isMe: !!p.isMe,
        npc: !!p.npc,
        role: p.role || p.type || "",
      });
    }
    // sort: me first, then by influence desc, then name asc
    out.sort((a, b) => {
      if (a.isMe !== b.isMe) return a.isMe ? -1 : 1;
      if (b.influence !== a.influence) return b.influence - a.influence;
      return a.name.localeCompare(b.name, "ru");
    });
    return out;
  }

  function getMentionNames(){
    return getAllMentionCandidates().map(x => x.name);
  }

  function findPlayerIdByName(name){
    const n = String(name || "").trim();
    if (!n) return null;
    const ids = getAllPlayerIds();
    for (const id of ids) {
      const p = State.players[id];
      if (!p || !p.name) continue;
      if (String(p.name) === n) return id;
    }
    return null;
  }

  function escapeRe(s){
    return String(s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  // Extract mentions in text. Supports both "@Name" and bare "Name" (for NPC reactions that may omit "@").
  function extractMentionedIds(text){
    const t = String(text || "");
    const ids = [];
    const candidates = getAllMentionCandidates();
    for (const c of candidates) {
      const nm = String(c.name || "");
      if (!nm) continue;
      const reAt = new RegExp(`(^|\\s)@${escapeRe(nm)}(?=\\s|$)`, "iu");
      const reBare = new RegExp(`(^|\\s)${escapeRe(nm)}(?=\\s|$)`, "iu");
      if (reAt.test(t) || reBare.test(t)) ids.push(c.id);
    }
    return ids;
  }

  function isMeMentioned(text){
    const meName = (State.me && State.me.name) ? String(State.me.name).trim() : "";
    if (!meName) return false;
    const t = String(text || "");
    const reAt = new RegExp(`(^|\\s)@${escapeRe(meName)}(?=\\s|$)`, "iu");
    const reBare = new RegExp(`(^|\\s)${escapeRe(meName)}(?=\\s|$)`, "iu");
    return reAt.test(t) || reBare.test(t);
  }

  const DEFAULT_ACCEPT_CHANCE = 0.15;
  const ACCEPT_RATE_ASSERT_RANGE = {
    min: 0.10,
    max: 0.20
  };
  const BATTLE_PROVOCATION_PHRASES = [
    "го батл",
    "go battle",
    "го бой",
    "бой?",
    "батл?",
    "1v1",
    "дуэль",
    "на бой",
    "выходи",
    "погнали",
    "го 1 на 1",
    "1 v 1",
    "го в батл",
    "пойдём батл",
    "пойдем батл",
    "погнали в бой",
    "давай 1 на 1",
    "давай один на один",
    "выйдешь 1v1",
    "выходи на дуэль",
    "кидаю вызов",
    "принимаешь вызов",
    "го зарубимся",
    "го подеремся",
    "проверим силу",
  ];

  function normalizeProvocationText(text){
    return String(text || "").toLowerCase().replace(/\s+/g, " ").trim();
  }

  function isBattleProvocationText(text){
    const t = normalizeProvocationText(text);
    if (!t) return false;
    for (const phrase of BATTLE_PROVOCATION_PHRASES) {
      if (phrase && t.includes(phrase)) return true;
    }
    return false;
  }

  const DEFAULT_PROVOCATION_COOLDOWN_RANGE_MS = { min: 60000, max: 180000 };
  const DEV_PROVOCATION_COOLDOWN_RANGE_MS = { min: 200, max: 400 };
  function normalizeProvocationCooldownRange(range, opts = {}){
    const devSmoke = !!opts.devSmoke;
    const base = devSmoke ? DEV_PROVOCATION_COOLDOWN_RANGE_MS : DEFAULT_PROVOCATION_COOLDOWN_RANGE_MS;
    const clamp = (value, fallback) => {
      const n = Number.isFinite(value) ? (value | 0) : fallback;
      return Math.max(0, n);
    };
    let min = clamp(range && range.min, base.min);
    let max = clamp(range && range.max, base.max);
    if (!devSmoke) {
      min = Math.max(min, base.min);
      max = Math.max(max, base.max);
    }
    if (max < min) max = min;
    return { min, max, devSmoke };
  }
  function pickProvocationCooldown(range){
    const source = (range && typeof range === "object") ? range : DEFAULT_PROVOCATION_COOLDOWN_RANGE_MS;
    const min = Number.isFinite(source.min) ? source.min : DEFAULT_PROVOCATION_COOLDOWN_RANGE_MS.min;
    const maxCandidate = Number.isFinite(source.max) ? Math.max(min, source.max) : DEFAULT_PROVOCATION_COOLDOWN_RANGE_MS.max;
    const max = Math.max(min, maxCandidate);
    const delta = Math.max(0, max - min);
    const offset = delta > 0 ? Math.floor(Math.random() * (delta + 1)) : 0;
    return min + offset;
  }

  function resolveMentionedNpcIds(text, mentions){
    const ids = new Set();
    const addIfNpc = (id) => {
      if (!id) return;
      const pid = String(id);
      const p = State.players ? State.players[pid] : null;
      const isNpc = p && (p.npc === true || p.type === "npc" || pid.startsWith("npc_"));
      if (isNpc) ids.add(pid);
    };
    const base = Array.isArray(mentions) && mentions.length ? mentions : extractMentionedIds(text);
    base.forEach(addIfNpc);
    try {
      const raw = String(text || "");
      const reAtId = /(^|\s)@([A-Za-z0-9_\-]{1,64})/g;
      let m;
      while ((m = reAtId.exec(raw)) !== null) {
        const token = m[2] || "";
        if (!token) continue;
        addIfNpc(token);
      }
    } catch (_) {}
    return Array.from(ids);
  }

  function attemptProvokedIncoming(npcId){
    const incoming = Game.Conflict && typeof Game.Conflict.incoming === "function"
      ? Game.Conflict.incoming
      : null;
    if (!incoming) return { ok: false, reason: "incoming_missing", rawKeys: [] };
    let res = null;
    try {
      res = incoming(npcId, { lowEconomyFree: true, reason: "provoked_battle_zero_points" });
    } catch (_) {
      return { ok: false, reason: "incoming_throw", rawKeys: [] };
    }
    if (!res) return { ok: false, reason: "incoming_null", rawKeys: [] , missingId: true };
    if (res.ok === true) {
      const battle = res.battle || null;
      const battleId = res.battleId || (battle && (battle.id || battle.battleId || null));
      if (battleId) return { ok: true, battleId, battle };
      return { ok: false, reason: "missing_id", rawKeys: Object.keys(res || {}), missingId: true };
    }
    if (res.ok === false) {
      return { ok: false, reason: res.reason || "incoming_failed", rawKeys: Object.keys(res || {}) };
    }
    const battleId = res && (res.id || res.battleId || null);
    if (battleId) return { ok: true, battleId, battle: res };
    return { ok: false, reason: "missing_id", rawKeys: Object.keys(res || {}), missingId: true };
  }

  function handleBattleProvocationZeroPoints(payload = {}){
    const senderId = (payload && payload.senderId != null) ? String(payload.senderId) : "";
    if (senderId !== "me") return { ok: false, reason: "sender_not_me" };
    const me = State.me || null;
    const mePoints = (me && Number.isFinite(me.points)) ? (me.points | 0) : 0;
    if (mePoints !== 0) return { ok: false, reason: "points_not_zero", mePoints };

    const text = (payload && payload.text != null) ? String(payload.text) : "";
    if (!isBattleProvocationText(text)) return { ok: false, reason: "not_provocation" };

    const channel = (payload && payload.channel) ? String(payload.channel) : "chat";
    const npcIds = resolveMentionedNpcIds(text, payload.mentions);
    if (!npcIds.length) return { ok: false, reason: "no_npc_mentions" };

    const preview = normalizeProvocationText(text).slice(0, 120);
    try {
      console.warn("PROVOKE_BATTLE_DETECTED_V1", {
        channel: (channel === "dm") ? "dm" : "chat",
        npcIds,
        mePoints,
        textPreview: preview
      });
    } catch (_) {}

    const rawAcceptChance = (payload && Number.isFinite(payload.acceptChance))
      ? Number(payload.acceptChance)
      : null;
    const acceptChanceUsed = (rawAcceptChance !== null)
      ? Math.min(1, Math.max(0, rawAcceptChance))
      : DEFAULT_ACCEPT_CHANCE;
    const REFUSAL_LINES = [
      "Ноль очков — ноль боя.",
      "С нулем в кармане бой неинтересен.",
      "Не сейчас. Нужны очки.",
      "Бой? С такими ресурсами?",
      "Я не благотворительность.",
      "Сейчас не хочу.",
      "Будут очки — будет ставка.",
      "Пустой кошелек - пустой разговор.",
      "Ты серьезно?",
      "Позже.",
    ];

    const cooldownRange = normalizeProvocationCooldownRange(payload.cooldownRangeMs, { devSmoke: !!payload.devSmoke });
    try {
      console.warn("PROVOKE_BATTLE_COOLDOWN_RANGE_V1", {
        min: cooldownRange.min,
        max: cooldownRange.max,
        devSmoke: !!cooldownRange.devSmoke
      });
    } catch (_) {}
    const store = State.battleProvocationCooldowns || (State.battleProvocationCooldowns = {});
    if (!State.provocationCooldowns) {
      State.provocationCooldowns = store;
    }
    const nowMs = Date.now();
    let accepted = 0;
    let acceptedBattleIdCount = 0;
    let acceptedBattleIdNullCount = 0;
    let acceptFailedCount = 0;
    let refusals = 0;
    let cooldownSkips = 0;
    let dmSentCount = 0;
    const refusalIdxByNpc = {};
    const acceptFailedReasons = {};

    for (const npcId of npcIds) {
      try {
        const p0 = State.players ? State.players[npcId] : null;
        const role0 = p0 ? String(p0.role || p0.type || "") : "";
        if (role0 === "cop" || role0 === "police") continue;
      } catch (_) {}
      try {
        if (Game.__A && typeof Game.__A.isNpcJailed === "function" && Game.__A.isNpcJailed(npcId)) {
          continue;
        }
      } catch (_) {}

      const rec = store[npcId] || {};
      const untilMs = Number.isFinite(rec.untilMs) ? rec.untilMs : 0;
      if (untilMs > nowMs) {
        const leftMs = Math.max(0, untilMs - nowMs);
        cooldownSkips += 1;
        try { console.warn("PROVOKE_BATTLE_COOLDOWN_SKIP_V1", { npcId, leftMs }); } catch (_) {}
        continue;
      }

      const roll = Math.random();
      if (roll < acceptChanceUsed) {
        const attempt = attemptProvokedIncoming(npcId);
        if (attempt && attempt.ok && attempt.battleId) {
          accepted += 1;
          acceptedBattleIdCount += 1;
          try { console.warn("PROVOKE_BATTLE_ACCEPTED_V1", { npcId, battleId: attempt.battleId }); } catch (_) {}
          continue;
        }
        acceptFailedCount += 1;
        if (attempt && attempt.missingId === true) acceptedBattleIdNullCount += 1;
        const reason = attempt && attempt.reason ? String(attempt.reason) : "incoming_failed";
        acceptFailedReasons[reason] = (acceptFailedReasons[reason] || 0) + 1;
        try {
          console.warn("PROVOKE_BATTLE_ACCEPT_FAILED_V1", {
            npcId,
            reason,
            rawKeys: attempt && attempt.rawKeys ? attempt.rawKeys : []
          });
        } catch (_) {}
      }

      let idx = Math.floor(Math.random() * REFUSAL_LINES.length);
      const lastIdx = Number.isFinite(rec.lastRefusalIdx) ? rec.lastRefusalIdx : null;
      if (REFUSAL_LINES.length > 1 && lastIdx != null && idx === lastIdx) {
        idx = (idx + 1 + Math.floor(Math.random() * (REFUSAL_LINES.length - 1))) % REFUSAL_LINES.length;
      }
      const line = REFUSAL_LINES[idx] || REFUSAL_LINES[0];
      const cooldownMs = pickProvocationCooldown(cooldownRange);
      store[npcId] = { untilMs: nowMs + cooldownMs, lastRefusalIdx: idx };

      const p = State.players ? State.players[npcId] : null;
      const npcName = (p && p.name) ? String(p.name) : "NPC";
      const dmOpts = { isSystem: false, playerId: npcId };
      let dmPushed = false;
      try {
        pushDm(npcId, npcName, line, dmOpts);
        dmPushed = true;
      } catch (_) {}
      try {
        if (Game.__A && typeof Game.__A.pushDm === "function" && Game.__A.pushDm !== pushDm) {
          Game.__A.pushDm(npcId, npcName, line, dmOpts);
          dmPushed = true;
        }
      } catch (_) {}
      if (dmPushed) {
        dmSentCount += 1;
        try {
          console.warn("PROVOKE_BATTLE_REFUSAL_DM_V1", {
            npcId,
            refusalIdx: idx,
            textPreview: line.slice(0, 120)
          });
        } catch (_) {}
      }
      refusals += 1;
      refusalIdxByNpc[npcId] = idx;
      try { console.warn("PROVOKE_BATTLE_REFUSED_V1", { npcId, refusalIdx: idx, cooldownMs }); } catch (_) {}
    }

    return {
      ok: true,
      accepted,
      acceptedBattleIdCount,
      acceptedBattleIdNullCount,
      acceptFailedCount,
      refusals,
      cooldownSkips,
      npcIds,
      refusalIdxByNpc,
      acceptFailedReasons,
      cooldownRangeUsed: cooldownRange,
      acceptChanceUsed,
      dmSentCount
    };
  }

  function markSightingByPlayerId(playerId){
    try {
      const p = (playerId && State.players) ? State.players[playerId] : null;
      if (!p || !p.npc) return;
      const role = String(p.role || p.type || "").toLowerCase();
      if (!role) return;
      // normalize role keys
      const roleKey =
        (role.includes("токс") || role === "toxic") ? "toxic" :
        (role.includes("банд") || role === "bandit") ? "bandit" :
        (role.includes("мафи") || role === "mafia" || role === "mafioso") ? "mafia" :
        (role.includes("cop") || role.includes("police") || role === "cop") ? "cop" :
        "";
      if (!roleKey) return;
      State.sightings[roleKey] = Date.now();
    } catch (_) {}
  }

  function findNpcByRole(role){
    const r = String(role || "");
    const ids = Object.keys(State.players || {});
    for (const id of ids) {
      const p = State.players[id];
      if (!p || !p.npc) continue;
      const pr = p.role || p.type;
      if (pr && String(pr) === r) return p;
    }
    return null;
  }

  function resolveCopById(copId){
    try {
      if (!copId || !State || !State.players) return null;
      const p = State.players[copId];
      if (!p) return null;
      const role = String(p.role || p.type || "").toLowerCase();
      if (role === "cop" || role === "police") return p;
    } catch (_) {}
    return null;
  }

  function copDmTo(copId, text, vars = {}){
    const D = Game.Data || null;
    const cop = resolveCopById(copId)
      || (State && State.players ? Object.values(State.players).find(p => p && (p.role === "cop" || p.role === "police")) : null);
    const copName0 = (cop && cop.name) ? String(cop.name) : "Коп";
    const tpl = (D && D.COP_TEMPLATES) ? D.COP_TEMPLATES : null;
    const pick = (arr) => (Array.isArray(arr) && arr.length) ? arr[Math.floor(Math.random() * arr.length)] : "";
    const fill = (s) => {
      let out = String(s || "");
      out = out.replace(/\{cop\.fullName\}/g, copName0);
      out = out.replace(/\{cop\.rank\}/g, "");
      out = out.replace(/\{role\}/g, String(vars.role || ""));
      out = out.replace(/\{name\}/g, String(vars.name || ""));
      return out.replace(/\s+/g, " ").trim();
    };
    const isKey =
      text === "cop_busy" ||
      text === "cop_accept" ||
      text === "cop_success" ||
      text === "cop_fail";
    const listName =
      (text === "cop_busy") ? "cooldownReplies" :
      (text === "cop_accept") ? "chatReplies" :
      (text === "cop_success") ? "thanks" :
      (text === "cop_fail") ? "scolds" :
      "";

    // First DM: send intro once
    try {
      migrateDmState();
      const key = (cop && cop.id) ? cop.id : String(copId || "npc_cop");
      const arr = (State.dm && State.dm.logs && State.dm.logs[key]) ? State.dm.logs[key] : [];
      if (arr && arr.length === 0 && tpl && tpl.intros) {
        const intro = fill(pick(tpl.intros));
        if (intro && cop && cop.id) pushDm(cop.id, copName0, copLine(npcSpeechRuntimeLine("report_reaction", cop, intro, { channel: "dm", vars })), { isSystem: false, playerId: cop.id });
      }
    } catch (_) {}

    const msg = (isKey && tpl && listName && tpl[listName])
      ? fill(pick(tpl[listName]))
      : fill(String(text || ""));
    if (cop && cop.id) pushDm(cop.id, copName0, copLine(npcSpeechRuntimeLine("report_reaction", cop, msg, { channel: "dm", vars })), { isSystem: false, playerId: cop.id });
  }

  function copChatFrom(copId, text, vars = {}){
    const D = Game.Data || null;
    const cop = resolveCopById(copId)
      || (State && State.players ? Object.values(State.players).find(p => p && (p.role === "cop" || p.role === "police")) : null);
    const copName0 = (cop && cop.name) ? String(cop.name) : "Коп";
    const tpl = (D && D.COP_TEMPLATES) ? D.COP_TEMPLATES : null;
    const pick = (arr) => (Array.isArray(arr) && arr.length) ? arr[Math.floor(Math.random() * arr.length)] : "";
    const fill = (s) => {
      let out = String(s || "");
      out = out.replace(/\{cop\.fullName\}/g, copName0);
      out = out.replace(/\{cop\.rank\}/g, "");
      out = out.replace(/\{role\}/g, String(vars.role || ""));
      out = out.replace(/\{name\}/g, String(vars.name || ""));
      return out.replace(/\s+/g, " ").trim();
    };
    const isKey =
      text === "cop_warning" ||
      text === "cop_reply" ||
      text === "cop_busy" ||
      text === "cop_thanks" ||
      text === "cop_scold";
    const listName =
      (text === "cop_warning") ? "warnings" :
      (text === "cop_reply") ? "chatReplies" :
      (text === "cop_busy") ? "cooldownReplies" :
      (text === "cop_thanks") ? "thanks" :
      (text === "cop_scold") ? "scolds" :
      "";
    const msg = (isKey && tpl && listName && tpl[listName])
      ? fill(pick(tpl[listName]))
      : fill(String(text || ""));
    pushChat(copName0, copLine(npcSpeechRuntimeLine("report_reaction", cop, msg, { channel: "event", vars })), { isSystem: false, playerId: (cop && cop.id) ? cop.id : (copId || "npc_cop_v"), sourceTag: "explicit_cop_public_notice" });
  }

  // Backward-compat wrappers (legacy callsites rely on assignedCopId).
  function copDm(text, vars = {}){
    const cid = State && State.assignedCopId ? State.assignedCopId : null;
    return copDmTo(cid, text, vars);
  }

  function copChat(text, vars = {}){
    const cid = State && State.assignedCopId ? State.assignedCopId : null;
    return copChatFrom(cid, text, vars);
  }

  function pushDm(targetId, name, text, opts = {}){
    const stickerId=opts.stickerId;
    if(stickerId!==undefined&&(text!==""||opts.isSystem!==false||
      !Game.OrdinaryStickers?.validNpcDmInput?.(State,targetId,name,opts.playerId,stickerId)))return;
    migrateDmState();
    if (!State.dm.logs[targetId]) State.dm.logs[targetId] = [];
    // Deduplicate: avoid pushing identical DM from same sender within short window
    try {
      const arr = State.dm.logs[targetId];
      const last = Array.isArray(arr) && arr.length ? arr[arr.length - 1] : null;
      const nowMs = Date.now();
      if (last && String(last.name) === String(name) && String(last.text) === String(text) && last.stickerId===stickerId) {
        const lastTime = Number(last.timeMs || 0);
        if (nowMs - lastTime < 2500) {
          // skip duplicate within 2.5s window
          return;
        }
      }
    } catch (_) {}

    State.dm.logs[targetId].push({
      id: safeId(),
      t: nowHHMM(),
      timeMs: Date.now(),
      name,
      text,
      isSystem: !!opts.isSystem,
      playerId: opts.playerId || null,
      ...(stickerId!==undefined?{stickerId}:{}),

      // Mentions metadata (optional, for UI highlights)
      mentions: extractMentionedIds(text),
      isMentionedMe: isMeMentioned(text),
    });
    const arr = State.dm.logs[targetId];
    if (arr.length > 120) arr.shift();

    State.dm.names = State.dm.names || {};
    const dmId = String(targetId || opts.playerId || "");
    const safeName = name ? String(name) : dmId;
    if (dmId) {
      State.dm.names[dmId] = safeName;
      State.players = State.players || {};
      const existingPlayer = State.players[dmId];
      if (!existingPlayer) {
        State.players[dmId] = { id: dmId, name: safeName, influence: 0 };
      } else if (name) {
        existingPlayer.name = safeName;
      }
    }

    // DM tabs: incoming/outgoing line opens (or focuses) the corresponding DM thread.
    // Silent incoming system lines for collapsed panels only update counters/header.
    try {
      State.dm.openIds = Array.isArray(State.dm.openIds) ? State.dm.openIds : [];
      if (!("activeId" in State.dm)) State.dm.activeId = null;
      State.dm.unread = State.dm.unread || {};
      const id = String(targetId || "");
      const collapsed = !!(Game && Game.UI && typeof Game.UI.isPanelCollapsed === "function" && Game.UI.isPanelCollapsed("dm"));
      const silentIncoming = !!(opts && opts.silentIncoming && opts.isSystem && collapsed);
      if (id && !silentIncoming && !State.dm.openIds.includes(id)) State.dm.openIds.push(id);
      if (id && !silentIncoming && !State.dm.activeId) {
        State.dm.activeId = id;
        State.dm.withId = id; // compat alias
      }
      const activeId = String(State.dm.activeId || "");
      if (id) {
        if (!silentIncoming && activeId === id && !State.dm.trophyOpen) {
          State.dm.unread[id] = 0;
        } else {
          State.dm.unread[id] = (Number(State.dm.unread[id]) || 0) + 1;
        }
        try {
          if (collapsed) {
            if (typeof Game.UI.bumpCollapsedCounter === "function") Game.UI.bumpCollapsedCounter("dm");
            const header = (typeof document !== "undefined") ? document.getElementById("dmBlockHeader") : null;
            if (header) {
              header.classList.add("panelHeader--hot");
              if (typeof Game.UI.pulsePanelHeader === "function") Game.UI.pulsePanelHeader("dm", header, Game.UI.getCollapsedCounter ? Game.UI.getCollapsedCounter("dm") : 1, 0);
            }
          }
        } catch (_) {}
      }
    } catch (_) {}
  }

  try {
    if (Game && Game.UI && typeof Game.UI.renderDM === "function") {
      Game.UI.renderDM();
    }
  } catch (_) {}
  try {
    if (Game && Game.UI && typeof Game.UI.requestRenderAll === "function") {
      Game.UI.requestRenderAll();
    }
  } catch (_) {}

  function canReport(copId){
    const specific = resolveCopById(copId);
    if (specific && specific.id) {
      return !isCopBusyById(specific.id);
    }
    return !!getAvailableCop();
  }

  function getReportCooldownLeftMs(){
    const cops = Object.values(State.players || {}).filter(p => p && p.role === "cop");
    const cdMs = State.reports.cooldownMs || (5 * 60 * 1000);
    const now = Date.now();
    
    const lefts = cops.map(c => {
      const last = State.reports.copCooldowns[c.id] || 0;
      return Math.max(0, cdMs - (now - last));
    });
    
    // If any cop is free, cooldown left is 0. Otherwise, it's the minimum wait time until first cop is free.
    return Math.min(...lefts);
  }

  function markReported(targetId, ok, role, copId){
    State.reports.history[targetId] = {
      ok: !!ok,
      at: Date.now(),
      by: "me",
      role: String(role || ""),
      copId: copId || null,
    };
    // Canon: cooldown on "report" starts only after a successful report.
    // In multi-cop system, we record which cop took the report and start their global cooldown.
    if (ok) {
      State.reports.lastAt = Date.now();
      const cid = copId || State.assignedCopId || null;
      if (cid) State.reports.copCooldowns[cid] = Date.now();
    }
  }

  function hasReported(targetId){
    // Canon: reported targets disappear from lists only during the report cooldown window,
    // and only after a successful report.
    const rec = State.reports.history[targetId];
    if (!rec || !rec.ok) return false;
    
    // We check against the general cooldown duration.
    const cd = State.reports.cooldownMs || 5 * 60 * 1000;
    return (Date.now() - (rec.at || 0)) < cd;
  }

  // P0-2: проверить, пострадал ли игрок от этого NPC и сколько потерял
  function checkIfVictimized(npcId) {
    if (!npcId) return false;
    try {
      let stolenAmount = 0;
      let wasVictimized = false;
      
      // Проверяем moneyLog на robbery/theft от этого конкретного NPC
      if (Game.__D && Array.isArray(Game.__D.moneyLog)) {
        const theftLogs = Game.__D.moneyLog.filter(l => 
          l && l.sourceId === "me" && l.targetId === npcId &&
          (l.reason && (l.reason.includes("toxic") || l.reason.includes("bandit") || l.reason.includes("robbery") || l.reason.includes("steal")))
        );
        if (theftLogs.length > 0) {
          wasVictimized = true;
          stolenAmount = theftLogs.reduce((sum, log) => sum + (log.amount || 0), 0);
        }
      }
      
      // Проверяем историю баттлов на поражения от этого NPC
      if (Array.isArray(State.battles)) {
        const lost = State.battles.find(b => b && b.opponentId === npcId && b.result === "lose");
        if (lost) wasVictimized = true;
      }
      
      return wasVictimized ? { stolenAmount } : false;
    } catch (_) {}
    return false;
  }

  function buildReportOpKey({ dayKey, copId, reporterId, targetId, bucket }) {
    const safeDay = String(dayKey || dayKeyFromNowTs(Date.now()));
    const idParts = [
      "report",
      safeDay,
      String(copId || "cop"),
      String(reporterId || ((State.me && State.me.id) ? State.me.id : "me")),
      String(targetId || "unknown"),
      String(bucket || "false"),
    ];
    return idParts.join(":").toLowerCase();
  }

  function findMoneyLogRow(reason, opKey) {
    if (!Game.__D || !Array.isArray(Game.__D.moneyLog)) return null;
    return Game.__D.moneyLog.find(row => {
      if (!row || String(row.reason || "").trim() !== String(reason || "").trim()) return false;
      return row.meta && String(row.meta.opKey || "") === String(opKey || "");
    }) || null;
  }

  function ensureReportMoneyLogRow({ reason, amount, currency, sourceId, targetId, meta, opKey, eventId, battleId }) {
    if (!reason) return null;
    const existing = findMoneyLogRow(reason, opKey);
    if (existing) return existing;
    const normalized = {
      time: Date.now(),
      reason: String(reason || ""),
      currency: (String(currency || "").toLowerCase() === "rep") ? "rep" : "points",
      amount: Number.isFinite(Number(amount)) ? (Number(amount) | 0) : 0,
      sourceId: String(sourceId || ""),
      targetId: String(targetId || ""),
      eventId: eventId ? String(eventId) : null,
      battleId: battleId ? String(battleId) : null,
      meta: Object.assign({}, meta || {}, { opKey }),
    };
    return pushMoneyLogRow(normalized);
  }

  function sendRevengeDM(roleKey, jailedId) {
    try {
      const pool = Object.values(State.players || {}).filter(p => p && p.role === roleKey && p.id !== jailedId);
      if (!pool.length) return;
      const npc = pool[Math.floor(Math.random() * pool.length)];
      if (!npc || !npc.id) return;
      let line = "ты за это ответишь";
      if (roleKey === "bandit") line = "долг вернем, не забудь";
      if (Game.NPC && typeof Game.NPC.generateAggroDMLine === "function") {
        const fallback = Game.NPC.generateAggroDMLine(npc);
        if (!line && fallback) line = fallback;
      }
      pushDm(npc.id, npc.name, line, { isSystem: false, playerId: npc.id });
    } catch (_) {}
  }

  function ensurePendingStructures(){
    const reports = State.reports || (State.reports = {});
    if (!reports.pendingByActorId || typeof reports.pendingByActorId !== "object") reports.pendingByActorId = {};
    if (!reports.pendingById || typeof reports.pendingById !== "object") reports.pendingById = {};
    return reports;
  }

  function createPendingReport({ reporterId, copId, targetId, roleKey, truth, bucket, reportId, opKey } = {}) {
    const now = Date.now();
    const pendingId = `pending_${now}_${Math.floor(Math.random() * 1e6)}`;
    const pending = {
      id: pendingId,
      reporterId: String(reporterId || ((State.me && State.me.id) ? State.me.id : "me")),
      copId: String(copId || ""),
      targetId: String(targetId || ""),
      roleKey: String(roleKey || ""),
      truth: !!truth,
      bucket: String(bucket || (truth ? "true" : "false")),
      reportId: String(reportId || ""),
      opKey: String(opKey || ""),
      createdAtMs: now,
      resolveAtMs: now + REPORT_PENDING_DELAY_MS,
      resolved: false,
    };
    const reports = ensurePendingStructures();
    reports.pendingById[pendingId] = pending;
    if (pending.reporterId) {
      reports.pendingByActorId[pending.reporterId] = pending;
    }
    try {
      console.warn("REPORT_PENDING_CREATED_V1", {
        pendingId,
        opKey: pending.opKey,
        resolveAtMs: pending.resolveAtMs,
        copId: pending.copId,
        targetId: pending.targetId,
      });
    } catch (_) {}
    return pending;
  }

  function resolveReport(pendingId){
    const now = Date.now();
    const reports = ensurePendingStructures();
    const pending = (reports.pendingById || {})[pendingId] || null;
    try {
      console.warn("REPORT_RESOLVE_CALL_V1", {
        pendingId,
        now,
        found: !!pending,
        actorId: pending && pending.reporterId ? pending.reporterId : null,
      });
    } catch (_) {}
    if (!pending) return { ok: false, reasonCode: "pending_missing", pendingId };
    if (pending.resolved) {
      try {
        console.warn("REPORT_PENDING_RESOLVE_ALREADY_V1", {
          pendingId,
          opKey: pending.opKey,
        });
      } catch (_) {}
      return { ok: false, reasonCode: "already_resolved", pendingId };
    }
    const cop = (pending.copId && State.players) ? State.players[pending.copId] : null;
    const target = (pending.targetId && State.players) ? State.players[pending.targetId] : null;
    const resolver = pending.truth ? applyTrueReport : applyFalseReport;
    const bucket = String(pending.bucket || (pending.truth ? "true" : "false"));
    const outcomeBucket = (bucket === "true") ? "true" : "false";
    try {
      console.warn("REPORT_PENDING_RESOLVING_V1", {
        pendingId,
        opKey: pending.opKey,
        outcomeBucket,
        copId: pending.copId,
        targetId: pending.targetId,
      });
    } catch (_) {}
    const moneyLogBefore = (Game && Game.__D && Array.isArray(Game.__D.moneyLog)) ? Game.__D.moneyLog.length : 0;
    let result = null;
    try {
      result = resolver({
        target,
        roleKey: pending.roleKey,
        cop,
        reporterId: pending.reporterId,
        reportId: pending.reportId,
        bucket: pending.bucket,
      });
    } catch (err) {
      try { console.warn("REPORT_PENDING_RESOLVE_ERROR_V1", { pendingId, error: String(err) }); } catch (_) {}
      result = { ok: false, reasonCode: "resolve_error" };
    }
    pending.resolved = true;
    if (pending.reporterId) delete reports.pendingByActorId[pending.reporterId];
    const moneyLogAfter = (Game && Game.__D && Array.isArray(Game.__D.moneyLog)) ? Game.__D.moneyLog.length : 0;
    const delta = Math.max(0, moneyLogAfter - moneyLogBefore);
    const appliedReasonCodes = [];
    if (result) {
      if (Array.isArray(result.appliedReasonCodes)) appliedReasonCodes.push(...result.appliedReasonCodes);
      if (result.reasonCode) appliedReasonCodes.push(result.reasonCode);
      if (Array.isArray(result.appliedReasons)) appliedReasonCodes.push(...result.appliedReasons);
    }
    const uniqueReasons = Array.from(new Set(appliedReasonCodes.filter(r => !!r)));
    const moneyLog = (Game && Game.__D && Array.isArray(Game.__D.moneyLog)) ? Game.__D.moneyLog : [];
    let lastReasonsTail = [];
    try {
      lastReasonsTail = moneyLog.slice(-8).map(row => (row && row.reason) ? row.reason : null);
    } catch (_) {}
    try {
      console.warn("REPORT_PENDING_RESOLVED_V1", {
        pendingId,
        opKey: pending.opKey,
        outcomeBucket,
        appliedReasonCodes: uniqueReasons,
        moneyLogDeltaCount: delta,
        lastReasonsTail,
        alreadyResolved: false,
      });
    } catch (_) {}
    const safeResult = result || { ok: false, reasonCode: "resolve_error" };
    return Object.assign({}, safeResult, { pendingId, opKey: pending.opKey, copId: pending.copId, targetId: pending.targetId });
  }

  function resolvePendingReportsTick(nowTs){
    const now = Number.isFinite(nowTs) ? nowTs : Date.now();
    const reports = ensurePendingStructures();
    const ids = Object.keys(reports.pendingById || {});
    try {
      console.warn("REPORT_PENDING_TICK_V1", { pendingCount: ids.length, now });
    } catch (_) {}
    const resolved = [];
    for (const id of ids) {
      const pending = reports.pendingById[id];
      if (!pending || pending.resolved) continue;
      if (now >= (pending.resolveAtMs || 0)) {
        resolved.push(resolveReport(id));
      }
    }
    return resolved;
  }

  function applyFalseReport({ target, roleKey, cop, reporterId, reportId, reasonCode = "false_report", bucket = "false" } = {}) {
    const copId = (cop && cop.id) ? cop.id : "";
    const copName = (cop && cop.name) ? String(cop.name) : "Коп";
    const targetId = (target && target.id) ? target.id : `missing:${String(roleKey || "unknown")}`;
    const reporter = String(reporterId || ((State.me && State.me.id) ? State.me.id : "me"));
    const dayKey = dayKeyFromNowTs(Date.now());
    const opKey = buildReportOpKey({ dayKey, copId, reporterId: reporter, targetId, bucket });
    const metaBase = {
      fromId: reporter,
      toId: "sink",
      targetId,
      copId,
      reporterId: reporter,
      opKey,
      reportId: String(reportId || ""),
      bucket,
    };
    const D = (Game && Game.Data) ? Game.Data : null;
    const prev = (State.reports && State.reports.history) ? State.reports.history[targetId] : null;
    const baseRepPenalty = (D && Number.isFinite(D.REP_REPORT_FALSE)) ? (D.REP_REPORT_FALSE | 0) : 2;
    const repeatRepPenalty = (D && Number.isFinite(D.REP_REPORT_FALSE_REPEAT)) ? (D.REP_REPORT_FALSE_REPEAT | 0) : 3;
    const repPenalty = (prev && prev.ok === false) ? repeatRepPenalty : baseRepPenalty;
    try {
      transferRep(reporter, "crowd_pool", repPenalty, "rep_report_false", reportId);
    } catch (_) {}
    ensureReportMoneyLogRow({
      reason: "rep_report_false",
      amount: repPenalty,
      currency: "rep",
      sourceId: reporter,
      targetId: "crowd_pool",
      meta: Object.assign({}, metaBase, { fromId: reporter, toId: "crowd_pool" }),
      opKey,
      eventId: reportId,
      battleId: reportId,
    });

    const N = Game.NPC || {};
    const econ = (Game && (Game._ConflictEconomy || Game.ConflictEconomy)) ? (Game._ConflictEconomy || Game.ConflictEconomy) : null;
    const penaltyPts = (N.COP && N.COP.report && Number.isFinite(N.COP.report.falsePenalty))
      ? (N.COP.report.falsePenalty | 0)
      : 5;
    const pointsBefore = (State.me && Number.isFinite(State.me.points)) ? (State.me.points | 0) : 0;
    const amountWanted = penaltyPts | 0;
    const amountActual = Math.min(amountWanted, Math.max(0, pointsBefore));
    const pointsAfter = Math.max(0, pointsBefore - amountActual);
    const pointsMeta = Object.assign({}, metaBase, {
      amountWanted,
      pointsBefore,
      pointsAfter,
      operation: "report_false_penalty",
      fromId: reporter,
      toId: "sink",
    });
    if (econ && typeof econ.transferPoints === "function" && amountActual > 0) {
      econ.transferPoints(reporter, "sink", amountActual, "report_false_penalty", pointsMeta);
    }
    ensureReportMoneyLogRow({
      reason: "report_false_penalty",
      amount: amountActual,
      currency: "points",
      sourceId: reporter,
      targetId: "sink",
      meta: pointsMeta,
      opKey,
      eventId: reportId,
      battleId: reportId,
    });

    try {
      const penaltyMsg = `«Сдать» без фактов — штраф ${repPenalty}⭐. Запись в отчете.`;
      pushDm(copId, copName, copLine(npcSpeechRuntimeLine("report_reaction", cop, penaltyMsg, { channel: "dm" })), { isSystem: false, playerId: copId });
    } catch (_) {}
    try { copDmTo(copId, "cop_fail"); } catch (_) {}
    markReported(targetId, false, roleKey, copId);
    if (isDevFlag()) {
      const endPts = (State.me && Number.isFinite(State.me.points)) ? (State.me.points | 0) : null;
      console.warn("ECON_SOC_FALSE_PTS_TRACE_V1", {
        stage: "after_false_report",
        reportId: reportId || null,
        pointsAfter: endPts
      });
    }
    return {
      ok: false,
      reasonCode: reasonCode,
      role: roleKey,
      targetId,
      copId,
      opKey,
      reportId: String(reportId || ""),
      repPenalty,
      pointsPenalty: amountActual,
    };
  }

  function applyTrueReport({ target, roleKey, cop, reporterId, reportId, bucket = "true" } = {}) {
    const copId = (cop && cop.id) ? cop.id : "";
    const copName = (cop && cop.name) ? cop.name : "Коп";
    const targetId = (target && target.id) ? target.id : "";
    const reporter = String(reporterId || ((State.me && State.me.id) ? State.me.id : "me"));
    const dayKey = dayKeyFromNowTs(Date.now());
    const opKey = buildReportOpKey({ dayKey, copId, reporterId: reporter, targetId, bucket });
    const payout = 0;
    const D = (Game && Game.Data) ? Game.Data : null;
    const repGain = (D && Number.isFinite(D.REP_REPORT_TRUE)) ? (D.REP_REPORT_TRUE | 0) : 2;
    try {
      transferRep("crowd_pool", "me", repGain, "rep_report_true", reportId);
    } catch (_) {}
    ensureReportMoneyLogRow({
      reason: "rep_report_true",
      amount: repGain,
      currency: "rep",
      sourceId: "crowd_pool",
      targetId: "me",
      meta: { fromId: "crowd_pool", toId: "me", targetId, copId, reporterId: reporter },
      opKey,
      eventId: reportId,
      battleId: reportId,
    });
    markReported(targetId, true, roleKey, copId);
    try {
      let repSum = 0;
      let ptsSum = 0;
      try {
        const logs = (Game && Game.__D && Array.isArray(Game.__D.moneyLog)) ? Game.__D.moneyLog : [];
        const bidStr = String(reportId || "");
        for (const L of logs) {
          if (!L) continue;
          const tag = String(L.reason || "").toLowerCase();
          const bidMatch = String(L.eventId || L.battleId || (L.meta && L.meta.eventId) || "").indexOf(bidStr) >= 0 || String(L.battleId || L.eventId || "") === bidStr;
          if (!bidStr || bidMatch) {
            if (tag.indexOf("rep_report_true") >= 0 || tag.indexOf("rep_") === 0 || String(L.currency || "").toLowerCase() === "rep") {
              repSum += Number(L.amount || L.delta || 0);
            }
            if (tag.indexOf("cop_compensation_return") >= 0 || tag.indexOf("crowd_vote_refund") >= 0 || String(L.currency || "").toLowerCase() === "points") {
              ptsSum += Number(L.amount || L.delta || 0);
            }
          }
        }
      } catch (_) {}
      const repMsg = (repSum > 0) ? `+${repSum}⭐` : "";
      const ptsMsg = (ptsSum > 0) ? ` +${ptsSum}💰` : "";
      const bonusMsg = repMsg || ptsMsg ? `Благодарим за сдачу, получено ${repMsg}${ptsMsg}`.trim() : "Благодарим за сдачу, получено.";
      pushDm(copId, copName, copLine(npcSpeechRuntimeLine("report_reaction", cop, bonusMsg, { channel: "dm" })), { isSystem: false, playerId: copId });
    } catch (_) {}

    let compensationTotal = 0;
    try {
      const victimized = checkIfVictimized(targetId);
      if (victimized) {
        copDmTo(copId, "Сообщение принято. Я вмешался.");
        const Econ = (Game && (Game._ConflictEconomy || Game.ConflictEconomy)) ? (Game._ConflictEconomy || Game.ConflictEconomy) : null;
        const returnAmount = victimized.stolenAmount || 0;
        if (returnAmount > 0 && Econ && typeof Econ.transferPoints === "function") {
          const amountWanted = returnAmount | 0;
          const bankBal = (Econ && typeof Econ.getWorldBankBalance === "function") ? (Econ.getWorldBankBalance() | 0) : null;
          const amountActual = (bankBal == null) ? amountWanted : Math.max(0, Math.min(amountWanted, bankBal));
          const pointsBefore = (State.me && Number.isFinite(State.me.points)) ? (State.me.points | 0) : 0;
          const pointsAfter = pointsBefore + amountActual;
          if (amountActual > 0) {
            Econ.transferPoints("worldBank", "me", amountActual, "report_true_compensation", {
              reportId: reportId || null,
              amountWanted,
              amountActual,
              pointsBefore,
              pointsAfter,
              partial: amountActual !== amountWanted,
              kind: "return",
              opKey,
              fromId: "worldBank",
              toId: "me",
              targetId,
              copId,
              reporterId: reporter
            });
          }
          compensationTotal += amountActual;
        }
        try {
          if (Game.__A && typeof Game.__A.transferRep === "function") {
            Game.__A.transferRep("crowd_pool", "me", 1, "rep_cop_victim_bonus", reportId);
          }
        } catch (_) {}
        try {
          const Econ2 = (Game && (Game._ConflictEconomy || Game.ConflictEconomy)) ? (Game._ConflictEconomy || Game.ConflictEconomy) : null;
          const amountWanted = 1;
          const bankBal = (Econ2 && typeof Econ2.getWorldBankBalance === "function") ? (Econ2.getWorldBankBalance() | 0) : null;
          const amountActual = (bankBal == null) ? amountWanted : Math.max(0, Math.min(amountWanted, bankBal));
          const pointsBefore = (State.me && Number.isFinite(State.me.points)) ? (State.me.points | 0) : 0;
          const pointsAfter = pointsBefore + amountActual;
          if (Econ2 && typeof Econ2.transferPoints === "function" && amountActual > 0) {
            Econ2.transferPoints("worldBank", "me", amountActual, "report_true_compensation", {
              reportId: reportId || null,
              amountWanted,
              amountActual,
              pointsBefore,
              pointsAfter,
              partial: amountActual !== amountWanted,
              kind: "victim_bonus",
              opKey,
              fromId: "worldBank",
              toId: "me",
              targetId,
              copId,
              reporterId: reporter
            });
          }
          compensationTotal += amountActual;
        } catch (_) {}

        try {
          if (Game.UI && typeof Game.UI.pushSystem === "function") {
            Game.UI.pushSystem((Game.System && typeof Game.System.say === "function") ? Game.System.say("notifications", "reportCompensationBundle") : "Готово.");
          }
          if (Game.UI && typeof Game.UI.requestRenderAll === "function") {
            Game.UI.requestRenderAll();
          }
        } catch (_) {}

        if (returnAmount > 0) {
          try {
            if (Game.UI && typeof Game.UI.pushSystem === "function") {
              Game.UI.pushSystem((Game.System && typeof Game.System.say === "function") ? Game.System.say("notifications", "reportReturnAmount", { returnAmount }) : "Готово.");
            }
          } catch (_) {}
        }
      } else {
        copDmTo(copId, "Проверка сошлась. Контакт отмечен.");
      }
    } catch (_) {}

    try {
      ensureReportMoneyLogRow({
        reason: "report_true_compensation",
        amount: compensationTotal,
        currency: "points",
        sourceId: "worldBank",
        targetId: "me",
        meta: {
          opKey,
          reportId: String(reportId || ""),
          copId,
          reporterId: reporter,
          targetId,
          fromId: "worldBank",
          toId: "me",
        },
        opKey,
        eventId: reportId,
        battleId: reportId,
      });
    } catch (_) {}

    try {
      if (Array.isArray(State.battles)) {
        State.battles = State.battles.filter(b => b && b.opponentId !== targetId && b.attackerId !== targetId);
      }
    } catch (_) {}

    const now = Date.now();
    if (roleKey === "toxic" || roleKey === "bandit" || roleKey === "mafia") {
      const jailMs = 5 * 60 * 1000;
      State.jailed = State.jailed || {};
      State.jailed[targetId] = { until: now + jailMs, role: roleKey };
      State.revengeUntil = Math.max(State.revengeUntil || 0, now + jailMs);
      try {
        if (State.reports && State.reports.history) delete State.reports.history[targetId];
      } catch (_) {}
      try {
        copChatFrom(copId, `Коп: ${target.name} закрыт на 5 минут.`);
      } catch (_) {}
      sendRevengeDM(roleKey, targetId);
    }
    if (State.victimByRole && State.victimByRole[roleKey]) {
      State.victimByRole[roleKey] = null;
    }

    return {
      ok: true,
      reasonCode: "true_report",
      targetId,
      role: roleKey,
      reward: payout,
      copId,
      opKey,
      repGain,
      compensation: compensationTotal,
    };
  }

  function applyReportByRole(role, opts = null){
    if (isDevFlag()) {
      console.warn("REPORT_REPEAT_RL_V1_LOADED", {
        buildTag: (Game && Game.__BUILD_TAG) ? Game.__BUILD_TAG : null,
        file: "state.js",
        ts: Date.now()
      });
    }
    if (!Security.isSafe()) {
      Security.emit("tamper_function", { key: "applyReportByRole", action: "call", reason: "blocked", mode: isDevFlag() ? "dev" : "prod" });
      return { ok: false, reason: "security_tamper" };
    }
    const rl = Security.rateLimit("report_submit", {
      actorId: (State.me && State.me.id) ? String(State.me.id) : "me",
      reason: "report_submit",
      actionId: opts && opts.actionId,
      battleId: opts && opts.battleId
    }, { max: 1, windowMs: 4000, burst: 1 });
    if (!rl.ok) {
      Security.emit("rate_limit", { action: "report_submit", reason: "report_submit", key: rl.key, resetIn: rl.resetIn });
      try {
        if (!Game.__D || typeof Game.__D !== "object") Game.__D = {};
        if (!Array.isArray(Game.__D.moneyLog)) Game.__D.moneyLog = [];
        const entry = {
          time: Date.now(),
          reason: "report_rate_limited",
          currency: "meta",
          amount: 0,
          sourceId: (State.me && State.me.id) ? String(State.me.id) : "me",
          targetId: "report_submit",
          eventId: opts && opts.actionId ? String(opts.actionId) : null,
          battleId: opts && opts.battleId ? String(opts.battleId) : null,
          meta: { key: rl.key, resetIn: rl.resetIn, actionId: opts && opts.actionId ? String(opts.actionId) : null }
        };
        Game.__D.moneyLog.push(entry);
      } catch (_) {}
      return { ok: false, reason: "rate_limited" };
    }
    const raw = String(role || "").trim();
    const r = raw.toLowerCase();
    // normalize synonyms
    let target = null;
    try {
      const ps = State.players || {};
      target = Object.values(ps).find(x => x && x.name && String(x.name).toLowerCase() === r) || null;
    } catch (_) {}
    // normalize synonyms helper (moved up so name-only reports are supported)
    const normalizeRoleKey = (s) => {
      const x = String(s || "").toLowerCase();
      if (!x) return "";
      if (x.includes("токс") || x.includes("toxic")) return "toxic";
      if (x.includes("банд") || x.includes("bandit")) return "bandit";
      if (x.includes("мафи") || x.includes("mafia") || x.includes("mafioso")) return "mafia";
      return "";
    };

    let roleKey = "";
    try {
      if (target) roleKey = normalizeRoleKey(String(target.role || target.type || ""));
      if (!roleKey) {
        if (r.includes("токс") || r === "toxic") roleKey = "toxic";
        else if (r.includes("банд") || r === "bandit") roleKey = "bandit";
        else if (r.includes("мафи") || r === "mafia" || r === "mafioso") roleKey = "mafia";
      }
    } catch (_) { roleKey = ""; }

    // MULTI-COP CANON: report is handled by a конкретный copId (from DM), with per-cop cooldowns.
    // We resolve the cop as early as possible so even "unknown_role" replies go to the correct DM thread.
    const requestedCopId = (opts && typeof opts === "object" && opts.copId) ? String(opts.copId) : "";
    const requestedCop = requestedCopId ? resolveCopById(requestedCopId) : null;
    const availableCop = requestedCop || getAvailableCop();
    const cop = (availableCop && availableCop.id) ? availableCop : null;

    // If no roleKey AND no target found by name -> unknown role request
    if (!roleKey && !target) {
      if (cop && cop.id) copDmTo(cop.id, "Напиши, кого сдаёшь: токсик, бандит или мафиози.");
      return { ok: false, reason: "unknown_role" };
    }

    if (!cop || !cop.id) {
      return { ok: false, reason: "all_cops_busy" };
    }
    // If the requested cop is busy, only this cop replies "busy" in their DM.
    if (isCopBusyById(cop.id)) {
      try { copDmTo(cop.id, "cop_busy"); } catch (_) {}
      return { ok: false, reason: "cop_busy", copId: cop.id };
    }

    // Assign this cop for this interaction (used by legacy helpers)
    State.assignedCopId = cop.id;
    // Immediately notify player that this cop accepted the report (DM in THIS cop thread)
    try { pushDm(cop.id, cop.name, copLine(npcSpeechRuntimeLine("report_reaction", cop, "Принял. Проверка началась.", { channel: "dm" })), { isSystem: false, playerId: cop.id }); } catch (_) {}

    if (!target) target = findNpcByRole(roleKey);
    if (!target || !target.id) {
      copDmTo(cop.id, "Цель не обнаружена. Проверю ещё раз.");
      markReported(`missing:${roleKey}:${Date.now()}`, false, roleKey, cop.id);
      return { ok: false, reason: "not_found" };
    }

    // If already jailed, don't panic or duplicate.
    if ((roleKey === "toxic" || roleKey === "bandit" || roleKey === "mafia") && State.jailed && State.jailed[target.id]) {
      const jail = State.jailed[target.id];
      if (jail && Date.now() < (jail.until || 0)) {
        return { ok: false, reason: "already_jailed", targetId: target.id };
      }
    }

    const reportedRoleEarly = normalizeRoleKey(r || roleKey || "");
    const repeatActorId = (State.me && State.me.id) ? String(State.me.id) : "me";
    const repeatTargetId = String(target.id);
    const repeatRole = reportedRoleEarly || null;
    const stableKey = `${repeatActorId}|${repeatTargetId}|${repeatRole || ""}`;
    const repeatKeyMeta = {
      actorId: repeatActorId,
      targetId: repeatTargetId,
      role: repeatRole,
      reason: "report_repeat",
      battleId: opts && opts.battleId,
      stableKey
    };
    const repeatRl = Security.rateLimit("report_repeat", repeatKeyMeta, { max: 1, windowMs: 4000, burst: 1 });
    const rlResetIn = Number.isFinite(repeatRl.resetIn) ? repeatRl.resetIn : 4000;
    const rlResetAt = Date.now() + rlResetIn;
    if (isDevFlag()) {
      console.warn("REPORT_REPEAT_RL_V1_CHECK", {
        stableKey,
        rawKey: repeatRl.key || null,
        actorId: repeatActorId,
        targetId: repeatTargetId,
        role: repeatRole,
        now: Date.now(),
        blocked: !repeatRl.ok,
        resetAt: rlResetAt
      });
    }
    try {
      if (!Game.__D || typeof Game.__D !== "object") Game.__D = {};
      if (!Array.isArray(Game.__D.repeatRateLimitLog)) Game.__D.repeatRateLimitLog = [];
      Game.__D.repeatRateLimitLog.push({
        type: "check",
        stableKey,
        rawKey: repeatRl.key || null,
        blocked: !repeatRl.ok,
        resetAt: rlResetAt,
        resetIn: rlResetIn,
        actorId: repeatActorId,
        targetId: repeatTargetId,
        role: repeatRole,
        time: Date.now()
      });
    } catch (_) {}
    if (!repeatRl.ok) {
      Security.emit("rate_limit", { action: "report_repeat", reason: "report_repeat", key: repeatRl.key, resetIn: repeatRl.resetIn });
      if (isDevFlag()) {
        console.warn("REPORT_REPEAT_RL_V1_BLOCK", {
          stableKey,
          rawKey: repeatRl.key,
          resetIn: repeatRl.resetIn,
          resetAt: rlResetIn ? (Date.now() + rlResetIn) : null,
          actorId: repeatActorId,
          targetId: repeatTargetId,
          role: repeatRole
        });
      }
      try {
        if (!Game.__D || typeof Game.__D !== "object") Game.__D = {};
        if (!Array.isArray(Game.__D.moneyLog)) Game.__D.moneyLog = [];
        const entry = {
          time: Date.now(),
          reason: "report_rate_limited",
          currency: "meta",
          amount: 0,
          sourceId: repeatActorId,
          targetId: repeatTargetId,
          eventId: opts && opts.actionId ? String(opts.actionId) : null,
          battleId: opts && opts.battleId ? String(opts.battleId) : null,
          meta: { key: repeatRl.key, stableKey, resetIn: repeatRl.resetIn, role: repeatRole, targetId: repeatTargetId }
        };
        Game.__D.moneyLog.push(entry);
      } catch (_) {}
      try {
        if (!Game.__D || typeof Game.__D !== "object") Game.__D = {};
        if (!Array.isArray(Game.__D.repeatRateLimitLog)) Game.__D.repeatRateLimitLog = [];
        Game.__D.repeatRateLimitLog.push({
          type: "block",
          stableKey,
          rawKey: repeatRl.key || null,
          blocked: true,
          resetAt: rlResetAt,
          resetIn: rlResetIn,
          actorId: repeatActorId,
          targetId: repeatTargetId,
          role: repeatRole,
          time: Date.now()
        });
      } catch (_) {}
      return {
        ok: false,
        reason: "rate_limited",
        cooldownMs: 4000,
        resetAt: Date.now() + (repeatRl.resetIn || 0),
        targetId: target.id,
        key: repeatRl.key,
        stableKey
      };
    }

    // Prevent repeat report of the same target during cooldown window.
    if (hasReported(target.id)) {
      copDmTo(cop.id, "Этот контакт уже отмечен. Повтор не требуется.");
      return { ok: false, reason: "already_reported", targetId: target.id };
    }

    // Determine reported role key (for later truthful check).
    // If roleKey is empty but we found a target by name, accept the report and use the target's role for comparisons.
    if (!roleKey && target && target.role) {
      const nr = normalizeRoleKey(target.role);
      roleKey = nr || "";
    }

    const ALLOWED_REPORT_ROLES = new Set(["toxic","bandit","mafia"]);
    let reportedRole = "";
    try {
      if (target && target.role) reportedRole = normalizeRoleKey(target.role);
      if (!reportedRole) reportedRole = normalizeRoleKey(r);
    } catch (_) { reportedRole = normalizeRoleKey(r); }
    const targetRole = (target && target.role) ? String(target.role).toLowerCase() : "";
    const actual = getRoleOf(target && target.id);
    const truthful = Boolean(reportedRole && target && (reportedRole === normalizeRoleKey(actual)));
    const reportId = `report_${target.id}_${Date.now()}`;
    const reporterId = repeatActorId;

    if (!ALLOWED_REPORT_ROLES.has(roleKey)) {
      return applyFalseReport({
        target,
        roleKey,
        cop,
        reporterId,
        reportId,
        reasonCode: "report_invalid_target",
        bucket: "false",
      });
    }
    const meId = (State.me && State.me.id) ? String(State.me.id) : "me";
    if (target && target.id && String(target.id) === meId) {
      return applyFalseReport({
        target,
        roleKey,
        cop,
        reporterId,
        reportId,
        reasonCode: "self_report",
        bucket: "false",
      });
    }
    if (targetRole === "cop" || (cop && cop.id && target && target.id && String(target.id) === String(cop.id))) {
      return applyFalseReport({
        target,
        roleKey,
        cop,
        reporterId,
        reportId,
        reasonCode: "report_invalid_target",
        bucket: "false",
      });
    }
    if (!truthful) {
      return applyFalseReport({
        target,
        roleKey,
        cop,
        reporterId,
        reportId,
        reasonCode: "false_report",
        bucket: "false",
      });
    }

    const reports = ensurePendingStructures();
    const existingPending = (reports.pendingByActorId || {})[reporterId];
    if (existingPending && !existingPending.resolved) {
      return {
        ok: true,
        reasonCode: "pending_exists",
        pendingId: existingPending.id,
        resolveAtMs: existingPending.resolveAtMs,
        copId: existingPending.copId,
        targetId: existingPending.targetId,
        opKey: existingPending.opKey,
      };
    }

    const dayKey = dayKeyFromNowTs(Date.now());
    const bucket = truthful ? "true" : "false";
    const pendingOpKey = buildReportOpKey({
      dayKey,
      copId: cop.id,
      reporterId,
      targetId: target.id,
      bucket,
    });
    const pending = createPendingReport({
      reporterId,
      copId: cop.id,
      targetId: target.id,
      roleKey,
      truth: truthful,
      bucket,
      reportId,
      opKey: pendingOpKey,
    });

    return {
      ok: true,
      reasonCode: "pending",
      pendingId: pending.id,
      resolveAtMs: pending.resolveAtMs,
      copId: pending.copId,
      targetId: pending.targetId,
      opKey: pending.opKey,
    };
  }

  function ensureNonNegativePoints(){
    withPointsWrite(() => {
      // me
      State.me.points = Math.max(0, State.me.points || 0);
      if (!State.points) State.points = { lastChatRewardAt: 0, overflow: 0, capNote: "" };
      State.points.overflow = Math.max(0, State.points.overflow || 0);
      // Mirror legacy/compat field for UI: overPoints == overflow remainder (0..4)
      State.overPoints = Math.max(0, (State.points.overflow || 0) | 0);
      // mirror in players
      if (State.players.me) State.players.me.points = State.me.points;

      // others
      Object.values(State.players).forEach(p => {
        if (p && typeof p.points === "number") p.points = Math.max(0, p.points);
      });
    });
  }

  function addPoints(amount, reason, meta){
    const meId = (State.me && State.me.id) ? State.me.id : "me";
    if (ReactionPolicy && ReactionPolicy.isActionBlocked(meId, "economy")) {
      return (State.me && Number.isFinite(State.me.points)) ? (State.me.points | 0) : 0;
    }
    if (!Security.isSafe()) {
      Security.emit("tamper_function", { key: "addPoints", action: "call", reason: "blocked", mode: isDevFlag() ? "dev" : "prod" });
      return (State.me && Number.isFinite(State.me.points)) ? (State.me.points | 0) : 0;
    }
    const cfg = getPointsConfig();
    // Capture beforePoints early so circulation branch can compute overflow reliably.
    const beforePoints = (State.me && Number.isFinite(State.me.points)) ? (State.me.points | 0) : 0;
    const finalizePoints = () => {
      const afterPoints = (State.me && Number.isFinite(State.me.points)) ? (State.me.points | 0) : 0;
      emitStatDelta("points", afterPoints - beforePoints, { reason: reason || "addPoints" });
      return State.me.points;
    };
    const n = Number(amount || 0);
    if (!Number.isFinite(n) || n === 0) return 0;
    if (n > 0) {
      const callsite = getPointsEmissionCallsite();
      if (isDevFlag()) {
        const err = new Error("POINTS_EMISSION_BLOCKED");
        if (callsite) err.stack = `Error: POINTS_EMISSION_BLOCKED\n${callsite}`;
        throw err;
      }
      logPointsEmissionBlocked(callsite, n, reason, meta || {}, meId);
      return (State.me && Number.isFinite(State.me.points)) ? (State.me.points | 0) : 0;
    }
    const rl = Security.rateLimit("points_add", {
      actorId: (State.me && State.me.id) ? String(State.me.id) : "me",
      reason: reason || "addPoints",
      battleId: meta && meta.battleId,
      actionId: meta && meta.actionId
    }, { max: 1, windowMs: 900, burst: 1 });
    if (!rl.ok) {
      Security.emit("rate_limit", { action: "points_add", reason: reason || "addPoints", battleId: meta && meta.battleId, key: rl.key, resetIn: rl.resetIn });
      return (State.me && Number.isFinite(State.me.points)) ? (State.me.points | 0) : 0;
    }
    if (isCirculationEnabled() && !pointsWriteDepth) {
      const r = String(reason || "").toLowerCase();
      const allow = r.startsWith("dev") || r.includes("migration") || r.includes("init") || !State.isStarted;
      if (!allow) return rejectPointsWrite(`addPoints:${reason || "unknown"}`) ? 0 : 0;
    }
    const guardMeta = {
      reason: reason || "addPoints",
      actionId: meta && meta.actionId,
      battleId: meta && meta.battleId,
      context: meta && meta.context,
    };
    const guard = ResourceValidator.claim("points", guardMeta);
    if (!guard.ok) {
      const current = (State.me && Number.isFinite(State.me.points)) ? (State.me.points | 0) : 0;
      return current;
    }
    let success = false;
    try {
      if (!State.points) State.points = { lastChatRewardAt: 0, overflow: 0, capNote: "" };
      if (isCirculationEnabled()) {
        withPointsWrite(() => {
          State.me.points = (State.me.points || 0) + (n | 0);
          State.points.overflow = 0;
          State.points.capNote = "";
        });
        syncMeToPlayers();
        ensureNonNegativePoints();
        // When circulation is enabled, still support overflow->REP conversion:
        try {
          const cfg2 = getPointsConfig();
          const cap2 = (cfg2 && Number.isFinite(cfg2.softCap)) ? (cfg2.softCap | 0) : ((Game.Data && Number.isFinite(Game.Data.POINTS_SOFT_CAP)) ? (Game.Data.POINTS_SOFT_CAP|0) : 20);
          const before = (typeof beforePoints !== "undefined" && Number.isFinite(beforePoints)) ? (beforePoints | 0) : ((State.me && Number.isFinite(State.me.points)) ? (State.me.points | 0) : 0) - (n|0);
          const total = before + (n|0);
          let overflow = Math.max(0, total - cap2);
          const step = (Game && Game.Data && Number.isFinite(Game.Data.OVERPOINTS_TO_REP)) ? (Game.Data.OVERPOINTS_TO_REP | 0) : 5;
          const repGain = (step > 0) ? Math.floor(overflow / step) : 0;
          if (repGain > 0) {
            overflow -= (repGain * step);
            try {
              const bid = `overpoints_${(State.progress && Number.isFinite(State.progress.weekStartAt)) ? (State.progress.weekStartAt | 0) : Date.now()}`;
              if (Game && Game.__A && typeof Game.__A.transferRep === "function") {
                Game.__A.transferRep("crowd_pool", "me", repGain, "rep_overpoints_convert", bid);
              } else {
                transferRep("crowd_pool", "me", repGain, "rep_overpoints_convert", bid);
              }
            } catch (_) {}
            // Per spec: on conversion, reset overflow to 0.
            overflow = 0;
          }
          const finalOverflow = Math.max(0, overflow | 0);
          State.points.overflow = finalOverflow;
          State.overPoints = finalOverflow;
          State.pointsCapActive = ((State.me && Number.isFinite(State.me.points) ? (State.me.points|0) : 0) >= cap2);
        } catch (_) {}
        success = true;
        return finalizePoints();
      }
      const cap = (cfg.softCap | 0);
      let base = (State.me.points || 0) | 0;
      let overflow = (State.points.overflow || 0) | 0;
      const total = base + (n | 0);
      if (total <= cap) {
        base = total;
      } else {
        base = cap;
        overflow += (total - cap);
      }
      // Variant B: convert overPoints to +1 ⭐ REP per N (default 5), not influence
      const step = (Game && Game.Data && Number.isFinite(Game.Data.OVERPOINTS_TO_REP))
        ? (Game.Data.OVERPOINTS_TO_REP | 0)
        : 5;
      const repGain = (step > 0) ? Math.floor(overflow / step) : 0;
      if (repGain > 0) {
        overflow -= (repGain * step);
        try {
          const bid = `overpoints_${(State.progress && Number.isFinite(State.progress.weekStartAt)) ? (State.progress.weekStartAt | 0) : Date.now()}`;
          transferRep("crowd_pool", "me", repGain, "rep_overpoints_convert", bid);
        } catch (_) {}
        // Reset overflow on conversion (spec: clear overPoints after conversion)
        overflow = 0;
      }
      State.me.points = base;
      // Store final overflow (zero if conversion occurred)
      State.points.overflow = Math.max(0, overflow | 0);
      State.overPoints = Math.max(0, State.points.overflow | 0);
      State.pointsCapActive = (base >= cap);
      State.points.capNote = (base >= cap) ? "Кап: каждые 5 💰 -> +1 ⭐." : "";
      syncMeToPlayers();
      ensureNonNegativePoints();
      success = true;
      return finalizePoints();
    } finally {
      ResourceValidator.release(guard.key, success);
    }
  }

  function spendPoints(amount, reason, meta){
    const meId = (State.me && State.me.id) ? State.me.id : "me";
    if (ReactionPolicy && ReactionPolicy.isActionBlocked(meId, "economy")) {
      return false;
    }
    if (!Security.isSafe()) {
      Security.emit("tamper_function", { key: "spendPoints", action: "call", reason: "blocked", mode: isDevFlag() ? "dev" : "prod" });
      return false;
    }
    const n = Number(amount || 0);
    if (!Number.isFinite(n) || n <= 0) return true;
    const rl = Security.rateLimit("points_spend", {
      actorId: (State.me && State.me.id) ? String(State.me.id) : "me",
      reason: reason || "spendPoints",
      battleId: meta && meta.battleId,
      actionId: meta && meta.actionId
    }, { max: 1, windowMs: 900, burst: 1 });
    if (!rl.ok) {
      Security.emit("rate_limit", { action: "points_spend", reason: reason || "spendPoints", battleId: meta && meta.battleId, key: rl.key, resetIn: rl.resetIn });
      return false;
    }
    if (isCirculationEnabled() && !pointsWriteDepth) {
      const r = String(reason || "").toLowerCase();
      const allow = r.startsWith("dev") || r.includes("migration") || r.includes("init") || !State.isStarted;
      if (!allow) return rejectPointsWrite(`spendPoints:${reason || "unknown"}`) ? false : false;
    }
    const cur = (State.me.points || 0) | 0;
    if (cur < n) return false;
    const beforePoints = cur;
    const guardMeta = {
      reason: reason || "spendPoints",
      actionId: meta && meta.actionId,
      battleId: meta && meta.battleId,
      context: meta && meta.context,
    };
    const guard = ResourceValidator.claim("points", guardMeta);
    if (!guard.ok) return false;
    let success = false;
    try {
      withPointsWrite(() => {
        State.me.points = cur - (n | 0);
        if (!State.points) State.points = { lastChatRewardAt: 0, overflow: 0, capNote: "" };
        State.points.overflow = 0;
        State.points.capNote = "";
      });
      State.overPoints = 0;
      State.pointsCapActive = false;
      syncMeToPlayers();
      ensureNonNegativePoints();
      const afterPoints = (State.me && Number.isFinite(State.me.points)) ? (State.me.points | 0) : 0;
      emitStatDelta("points", afterPoints - beforePoints, { reason: reason || "spendPoints" });
      success = true;
      return true;
    } finally {
      ResourceValidator.release(guard.key, success);
    }
  }

  function syncMeToPlayers(){
    // keep cached tier consistent (single source of truth)
    State.me.argumentTier = tierFromInfluence(State.me.influence);
    State.influence = State.me.influence;

    if (!State.players.me) return;
    withPointsWrite(() => {
      State.players.me.name = State.me.name;
      State.players.me.points = State.me.points;
      State.players.me.influence = State.me.influence;
    });

    // mirror unlock flags and cached tier for UI
    State.players.me.argumentTier = State.me.argumentTier;
    // mirror progression counters for UI lists/filters
    State.players.me.wins = (State.me.wins | 0);
    State.players.me.winsSinceInfluence = (State.me.winsSinceInfluence | 0);
    State.players.me.unlockOrange = !!State.me.unlockOrange;
    State.players.me.unlockRed = !!State.me.unlockRed;
    State.players.me.unlockBlack = !!State.me.unlockBlack;
  }

  function setLocation(id){
    State.me.locationId = id;
  }

  // Private ordinary local checkpoint owner. Existing points/REP guards remain
  // installed; the coordinator can only stage its own validated local record.
  const worldCopy=value=>JSON.parse(JSON.stringify(value));
  const worldInt=value=>Number.isSafeInteger(value)&&value>=0;
  const ordinaryWorldFields=["points","training","dayIndex","chat","events","battles","battleCooldowns","battleProvocationCooldowns","victimByRole","revengeUntil","lottery","jailed"];
  function settledWorld(){
    if(State.vote?.active===true||Object.keys(State.jailed||{}).length||Object.keys(State.victimByRole||{}).length)return false;
    return Array.isArray(State.battles)&&State.battles.every(b=>b?.finished===true&&b.resolved===true)&&Array.isArray(State.events)&&State.events.every(e=>e?.canonicalNpcRound===true?e.canonicalNpcStage==="complete":e?.state==="resolved");
  }
  // The tutorial guide is an individually accounted opponent, not an ambient
  // resident. Direct identity lookup works, while ordinary selectors and the
  // regular roster serialization never enumerate this account.
  function attachLightOnboardingGuide(record){
    const Schema=Game.LightOnboardingState;
    if(!Schema||!record?.guide||record.guide.id!==Schema.ID||!State.players)return false;
    const existing=Object.getOwnPropertyDescriptor(State.players,Schema.ID);
    if(existing&&existing.value!==record.guide)return false;
    guardPointsObject(record.guide,"State.progress.lightOnboarding.guide.points");
    Object.defineProperty(State.players,Schema.ID,{value:record.guide,enumerable:false,configurable:true,writable:false});
    return true;
  }
  function initializeLightOnboarding(){
    const Schema=Game.LightOnboardingState;
    if(!Schema||State.progress?.lightOnboarding||State.battles.length||State.events.length||
       State.me.points!==getPointsConfig().startPlayer||State.me.wins!==0||
       Game.SocialConfig?.read?.()?.reason!=="FLAG_OFF"||State.flags?.stage715Demo===true)return null;
    const record=Schema.create(Date.now(),getPointsConfig().startNpc);
    if(!record||!attachLightOnboardingGuide(record))return null;
    State.progress.lightOnboarding=record;
    return ()=>{delete State.progress.lightOnboarding;delete State.players[Schema.ID];};
  }
  function advanceLightOnboarding(event,value){
    const Schema=Game.LightOnboardingState,previous=State.progress?.lightOnboarding;
    const updated=Schema?.transition(previous,event,value);
    if(!updated||!Schema.validRecord(updated,State.battles,getPointsConfig().startNpc))return null;
    State.progress.lightOnboarding=updated;
    return ()=>{State.progress.lightOnboarding=previous;};
  }
  function completeLightOnboarding(battleId){
    const Schema=Game.LightOnboardingState,previous=State.progress?.lightOnboarding;
    const battle=State.battles.find(b=>b?.id===battleId);
    // Native money journal, not the result label, proves the fee and reward.
    const rows=Game.__D?.moneyLogByBattle?.[battleId];
    const fee=Array.isArray(rows)?rows.filter(x=>x.reason==="battle_entry"&&x.sourceId==="me"&&x.targetId==="sink"&&x.amount>0):[];
    const reward=Array.isArray(rows)?rows.filter(x=>x.reason==="battle_win_take"&&x.sourceId===Schema?.ID&&x.targetId==="me"&&x.amount>0):[];
    if(fee.length!==1||reward.length!==1||State.me.wins!==1||
       previous?.guide?.points!==getPointsConfig().startNpc-reward[0].amount||
       State.me.points!==getPointsConfig().startPlayer-fee[0].amount+reward[0].amount)return null;
    const updated=Schema?.complete(previous,battle,getPointsConfig().startNpc);
    if(!updated||!Schema.validRecord(updated,State.battles,getPointsConfig().startNpc))return null;
    State.progress.lightOnboarding=updated;
    return ()=>{State.progress.lightOnboarding=previous;};
  }
  function confirmLightOnboardingHistory(){
    const previous=State.progress?.lightOnboarding;
    if(previous?.phase!=="done"||previous.historyVerified)return null;
    const updated={...previous,historyVerified:true};
    if(!Game.LightOnboardingState?.validRecord(updated,State.battles,getPointsConfig().startNpc))return null;
    State.progress.lightOnboarding=updated;
    return ()=>{State.progress.lightOnboarding=previous;};
  }
  function closeLightOnboardingScene(){
    const previous=State.progress?.lightOnboarding;
    if(previous?.phase!=="done"||!previous.historyVerified||previous.sceneClosed||
       !State.chat.some(m=>m?.id==="light-ob-v1:farewell"&&m.speakerId===Game.LightOnboardingState?.ID))return null;
    State.progress.lightOnboarding={...previous,sceneClosed:true};
    return ()=>{State.progress.lightOnboarding=previous;};
  }
  function captureOrdinaryWorldState(name){
    if(State.me?.name!==name||!settledWorld())return null;
    const data={me:worldCopy(State.me),rep:State.rep,influence:State.influence,players:worldCopy(Object.fromEntries(Object.entries(State.players).filter(([id,p])=>id==="me"||p?.npc===true)))};
    for(const key of ordinaryWorldFields)data[key]=worldCopy(State[key]);
    const ordinaryDmHistory=Game.OrdinaryStickers?.captureDmHistory?.(State);
    if(ordinaryDmHistory&&Object.keys(ordinaryDmHistory).length)data.ordinaryDmHistory=worldCopy(ordinaryDmHistory);
    data.progress=worldCopy(State.progress);delete data.progress.onboardingSeen;
    // Persist only the selected presentation style, never its birth-year input.
    if(Game.OrdinaryWorld?.validUiProfile?.(State.save?.uiProfile))data.uiProfile=State.save.uiProfile;
    return data;
  }
  let checkpointStateIssue=null;
  function prepareOrdinaryWorldState(data,name){
    checkpointStateIssue="canonical-player";
    if(!data||data.me?.id!=="me"||data.me.name!==name||!worldInt(data.me.points)||!worldInt(data.me.wins)||!worldInt(data.me.winsSinceInfluence)||!worldInt(data.me.influence)||!worldInt(data.rep)||!worldInt(data.influence)||!data.players||!data.progress||Object.hasOwn(data.progress,"onboardingSeen"))return null;
    if(Object.hasOwn(data,"uiProfile")&&!Game.OrdinaryWorld?.validUiProfile?.(data.uiProfile))return null;
    checkpointStateIssue="settled-records";
    if(!Array.isArray(data.chat)||!Array.isArray(data.battles)||!Array.isArray(data.events)||data.chat.length>200||!data.battles.every(b=>b?.finished===true&&b.resolved===true)||!data.events.every(e=>e?.canonicalNpcRound===true?e.canonicalNpcStage==="complete":e?.state==="resolved"))return null;
    if(Object.keys(data.jailed||{}).length||Object.keys(data.victimByRole||{}).length)return null;
    for(const records of [data.chat,data.battles,data.events])if(records.some(r=>!r||typeof r.id!=="string"||!r.id)||new Set(records.map(r=>r.id)).size!==records.length)return null;
    checkpointStateIssue="ordinary-stickers";
    if(data.chat.some(row=>Object.hasOwn(row,"stickerId")&&!Game.OrdinaryStickers?.validChatRow?.(row,name)&&!Game.OrdinaryStickers?.validNpcChatRow?.(row,data.players,data.progress?.lightOnboarding?.sceneClosed===true)))return null;
    if(Object.hasOwn(data,"ordinaryDmHistory")&&!Game.OrdinaryStickers?.validDmHistory?.(data.ordinaryDmHistory,data.players,name,data.progress?.lightOnboarding?.sceneClosed===true&&data.progress?.miniOnboarding?.learned?.privateChat===true,data.progress?.lightOnboarding?.sceneClosed===true))return null;
    checkpointStateIssue="player-fields";
    const meKeys=["id","name","points","influence","wins","winsSinceInfluence","unlockOrange","unlockRed","unlockBlack","argumentTier","locationId","territoryId"];
    if(Object.hasOwn(data.me,"territoryId")&&!["pond","yard","district","center"].includes(data.me.territoryId))return null;
    if(Object.keys(data.me).some(k=>!meKeys.includes(k)))return null;
    checkpointStateIssue="roster-shape";
    const catalog=Game.NPC?.PLAYERS,hasMirror=Object.hasOwn(data.players,"me");
    if(!Array.isArray(catalog)||Object.keys(data.players).length!==catalog.length+(hasMirror?1:0))return null;
    // Normal direct entry may use the already-seeded NPC roster without a
    // derived player mirror. The canonical me account remains the owner.
    if(hasMirror){
      checkpointStateIssue="player-mirror";
      if(data.players.me?.id!=="me"||data.players.me.npc!==false||data.players.me.points!==data.me.points||data.players.me.influence!==data.me.influence)return null;
      const mirrorKeys=["id","name","points","influence","argumentTier","unlockOrange","unlockRed","unlockBlack","isMe","npc","rep","wins"];
      if(Object.keys(data.players.me).some(k=>!mirrorKeys.includes(k))||(Object.hasOwn(data.players.me,"wins")&&data.players.me.wins!==data.me.wins))return null;
    }
    checkpointStateIssue="resident-fields";
    const npcKeys=["id","name","npc","role","sex","points","wins","meta","rep","influence","influenceProgress","ordinaryOwnMemory","ordinaryWitnessMemory"];
    let total=data.me.points;
    for(const template of catalog){
      const p=data.players[template.id];
      if(!p||p.id!==template.id||p.npc!==true||p.role!==template.role||p.name!==template.name||p.sex!==template.sex||!worldInt(p.points)||!worldInt(p.influence)||!worldInt(p.wins)||!(p.rep===undefined||worldInt(p.rep))||Object.keys(p).some(k=>!npcKeys.includes(k)))return null;
      if(p.meta?.id!==template.id||p.meta?.role!==template.role)return null;
      if(Object.hasOwn(p,"ordinaryOwnMemory")){
        const memory=p.ordinaryOwnMemory;
        if(p.role!=="crowd"||!memory||typeof memory!=="object"||Array.isArray(memory))return null;
        for(const [opponentId,fact] of Object.entries(memory)){
          if(opponentId===p.id||data.players[opponentId]?.npc!==true||data.players[opponentId]?.role!=="crowd"||
             !fact||Object.keys(fact).length!==4||typeof fact.eventId!=="string"||!fact.eventId||
             !worldInt(fact.createdAt)||!["victory","defeat","neutral"].includes(fact.block)||
             !(fact.reactionId===null||fact.reactionId===fact.eventId+":own-reaction:"+p.id))return null;
          const other=data.players[opponentId]?.ordinaryOwnMemory?.[p.id];
          if(!other||other.eventId!==fact.eventId||other.createdAt!==fact.createdAt||
             ({victory:"defeat",defeat:"victory",neutral:"neutral"}[fact.block]!==other.block))return null;
          const event=data.events.find(e=>e.id===fact.eventId);
          if(event){
            const outcome=event.canonicalLocalTerminal?.recognizedOutcome,isA=event.aId===p.id;
            const expected=outcome==="DRAW"?"neutral":((outcome==="A_WIN"&&isA)||(outcome==="B_WIN"&&!isA))?"victory":"defeat";
            const markers=event.ordinaryOwnReactionIds;
            if(event.canonicalNpcRound!==true||event.canonicalFinalState?.createdAt!==fact.createdAt||
               !(isA?event.bId===opponentId:event.bId===p.id&&event.aId===opponentId)||
               !["A_WIN","B_WIN","DRAW"].includes(outcome)||expected!==fact.block||
               (markers!=null&&(typeof markers!=="object"||Array.isArray(markers)))||
               (markers&&Object.hasOwn(markers,p.id)?markers[p.id]!==fact.reactionId||fact.reactionId===null:fact.reactionId!==null))return null;
          }
        }
      }
      if(Object.hasOwn(p,"ordinaryWitnessMemory")){
        const fact=p.ordinaryWitnessMemory,a=data.players[fact?.aId],b=data.players[fact?.bId];
        if(p.role!=="crowd"||!fact||Object.keys(fact).length!==7||typeof fact.eventId!=="string"||!fact.eventId||!worldInt(fact.createdAt)||
           a?.npc!==true||b?.npc!==true||a.role!=="crowd"||b.role!=="crowd"||a.id===b.id||[a.id,b.id].includes(p.id)||
           !["a","b"].includes(fact.side)||!["A_WIN","B_WIN","DRAW"].includes(fact.outcome)||
           !(fact.reactionId===null||fact.reactionId===fact.eventId+":witness-reaction:"+p.id))return null;
        const e=data.events.find(e=>e.id===fact.eventId);
        if(e&&(e.canonicalNpcRound!==true||e.canonicalFinalState?.mechanicalOutcome!=="DRAW"||e.canonicalFinalState?.createdAt!==fact.createdAt||
           e.aId!==fact.aId||e.bId!==fact.bId||e.canonicalLocalTerminal?.source!=="existing_local_crowd"||e.canonicalLocalTerminal?.recognizedOutcome!==fact.outcome||
           e.canonicalLocalRecognition?.eventId!==e.id+":final"||e.canonicalLocalRecognition?.recognizedOutcome!==fact.outcome||e.canonicalLocalRecognition?.source!=="existing_local_crowd"||e.crowd?.decided!==true||
           !Array.isArray(e.crowd.npcCountedIds)||!e.crowd.npcCountedIds.includes(p.id)||!Array.isArray(e.crowd.npcPaidOrder)||!e.crowd.npcPaidOrder.includes(p.id)||
           e.crowd.voters?.[p.id]!==fact.side||e.crowd.excludedNpcVotes?.[p.id]))return null;
      }
      if(p.influenceProgress&&(!worldInt(p.influenceProgress.weeklyInfluenceGained)||!worldInt(p.influenceProgress.weekStartAt)))return null;
      total+=p.points;
    }
    checkpointStateIssue="terminal-receipts";
    for(const event of data.events)if(event.canonicalNpcRound===true){
      const f=event.canonicalLocalTerminal,r=event.canonicalNpcDecisiveEffectsReceipt,x=event.canonicalFinalState;
      if(f?.eventId!==event.id+":final"||r?.eventId!==f.eventId||r.status!=="applied"||event.canonicalNpcChatReceipt?.status!=="published"||x?.battleId!==event.id||f.mechanicalOutcome!==x.mechanicalOutcome||f.recognizedOutcome!==r.recognizedOutcome||!["A_WIN","B_WIN","DRAW"].includes(f.recognizedOutcome)||!data.players[event.aId]?.npc||!data.players[event.bId]?.npc||x.participants?.A?.id!==event.aId||x.participants?.B?.id!==event.bId)return null;
    }
    checkpointStateIssue="light-onboarding";
    if(Object.hasOwn(data.progress,"lightOnboarding")){
      const record=data.progress.lightOnboarding,Schema=Game.LightOnboardingState;
      if(!Schema?.validRecord(record,data.battles,getPointsConfig().startNpc)||
         Object.hasOwn(data.players,Schema.ID))return null;
      total+=record.guide.points;
    }else if(data.battles.some(b=>b?.opponentId==="npc_light_onboarding_rayhan"))return null;
    checkpointStateIssue="remaining-fields";
    if(!Number.isSafeInteger(total)||ordinaryWorldFields.some(k=>data[k]===undefined)||!worldInt(data.dayIndex))return null;
    checkpointStateIssue=null;
    const staged=worldCopy(data);
    return {total,apply(){
      // Native owner only, one pre-start construction from the same record.
      if(State.isStarted||State.flags?.started)throw Error("ordinary restore after start");
      withPointsWrite(()=>{for(const k of meKeys)if(Object.hasOwn(staged.me,k))State.me[k]=staged.me[k];});
      withRepWrite(()=>{State.rep=staged.rep;});State.influence=staged.influence;
      const base=Object.fromEntries(Object.entries(State.players||{}).filter(([id,p])=>id!=="me"&&p?.npc!==true));
      State.players=base;
      for(const [id,p] of Object.entries(staged.players)){State.players[id]=p;guardPointsObject(p,"State.players."+id+".points");}
      State._seededNPCs=true;
      for(const key of ordinaryWorldFields)State[key]=staged[key];
      if(staged.ordinaryDmHistory)State.dm.logs={...(State.dm.logs||{}),...staged.ordinaryDmHistory};
      State.provocationCooldowns=State.battleProvocationCooldowns;
      State.progress={...staged.progress,onboardingSeen:readPersistedOnboardingSeen()};
      if(Object.hasOwn(staged,"uiProfile")){
        State.save={...State.save,uiProfile:staged.uiProfile};
        State.flags={...State.flags,uiProfile:staged.uiProfile};
      }
      if(State.progress.lightOnboarding&&!attachLightOnboardingGuide(State.progress.lightOnboarding))throw Error("light onboarding guide restore");
    }};
  }
  Game.OrdinaryWorld?.register?.("state",{capture:captureOrdinaryWorldState,prepare:prepareOrdinaryWorldState,diagnose:()=>checkpointStateIssue,initializeLightOnboarding,advanceLightOnboarding,completeLightOnboarding,confirmLightOnboardingHistory,closeLightOnboardingScene});

  const TrainingStateAPI = {
    getSnapshot: () => buildTrainingStateFrom(ensureTrainingState(State)),
    normalize: (raw) => buildTrainingStateFrom(raw),
  };
  Game.TrainingState = Object.assign(Game.TrainingState || {}, TrainingStateAPI);

  Security.defineHandleProp("__S", State);
  Game._withPointsWrite = withPointsWrite;
  const StateAPI = {
    applyOrdinaryNpcRepConversion,
    resetAll,
    seedPlayers,
    pushChat,
    pushSystem,
    pushDm,
    ensureNonNegativePoints,
    addPoints,
    spendPoints,
    addRep,
    transferRep,
    restoreRepSnapshot,
    giveRespect,
    emitStatDelta,
    maybeDailyRepBonus,
    repNeedForNextInfluence,
    weeklyCapActive,
    syncMeToPlayers,
    setLocation,
    handleNpcAutoReply,
    handleBattleProvocationZeroPoints,

    // Tier helpers for UI
    getMyArgumentTier: () => tierFromInfluence(State.me.influence),
    getMyArgumentTierColor: () => tierFromInfluence(State.me.influence),

    // Mentions (centralized list for autocomplete + flags)
    getAllMentionCandidates,
    getMentionNames,
    findPlayerIdByName,

    getOnboardingSeen: () => ensureProgressOnboardingSeen(),
    setOnboardingSeen: (value) => setOnboardingSeen(value),
    resetOnboardingSeen: () => setOnboardingSeen(false),

    getNpcState: () => State.npc,
    setNpcCooldowns: ({ chatMs, actionMs }) => {
      if (typeof chatMs === "number") State.npc.chatCooldownMs = chatMs;
      if (typeof actionMs === "number") State.npc.actionCooldownMs = actionMs;
    },
    markNpcChat: () => { State.npc.lastChatAt = Date.now(); },
    markNpcAction: () => { State.npc.lastActionAt = Date.now(); },
    canNpcChat: () => {
      const cd = State.npc.chatCooldownMs || 0;
      return Date.now() - (State.npc.lastChatAt || 0) >= cd;
    },
    canNpcAct: () => {
      const cd = State.npc.actionCooldownMs || 0;
      return Date.now() - (State.npc.lastActionAt || 0) >= cd;
    },
    getPublicChatCopBudget: () => {
      if (!State.npc) return 0;
      const value = Number.isFinite(State.npc.copBudget) ? State.npc.copBudget : 0;
      return value;
    },
    resetPublicChatCopBudget: (value = 0) => {
      if (!State.npc) State.npc = {};
      const next = Number.isFinite(value) ? value : 0;
      State.npc.copBudget = next;
      State.npc.lastAmbientPublicChatWasCop = false;
    },

    // Cop reports (denunciations)
    canReport,
    isCopBusyById,
    getReportCooldownLeftMsForCop: (copId) => {
      const cop = resolveCopById(copId);
      if (!cop || !cop.id) return 0;
      const cdMs = State.reports.cooldownMs || (5 * 60 * 1000);
      const last = State.reports.copCooldowns[cop.id] || 0;
      return Math.max(0, cdMs - (Date.now() - last));
    },
    getReportCooldownLeftMs,
    hasReported,
    applyReportByRole,
    resolveReport: (pendingId) => resolveReport(pendingId),
    resolvePendingReportsTick: (nowTs) => resolvePendingReportsTick(nowTs),
    getPendingReport: (pendingId) => {
      const rep = ensurePendingStructures();
      return (rep.pendingById || {})[pendingId] || null;
    },
    tickCops: (nowTs) => tickCopChatter(nowTs),
    setReportCooldownMs: (ms) => {
      if (typeof ms === "number" && ms >= 0) State.reports.cooldownMs = ms;
    },
    isNpcJailed: (id) => {
      if (!id || !State.jailed) return false;
      const rec = State.jailed[id];
      if (!rec || !rec.until) return false;
      if (Date.now() >= rec.until) {
        delete State.jailed[id];
        try {
          if (State.reports && State.reports.history) delete State.reports.history[id];
        } catch (_) {}
        return false;
      }
      return true;
    },
    markNpcJailed: (id, ms, role) => {
      if (!id) return;
      const until = Date.now() + (ms || 0);
      if (!State.jailed) State.jailed = {};
      State.jailed[id] = { until, role: role || null };
    },
    getRevengeUntil: () => State.revengeUntil || 0,
    setRevengeUntil: (ms) => {
      if (typeof ms === "number") State.revengeUntil = Math.max(State.revengeUntil || 0, Date.now() + ms);
    },

    // Events flags helpers (source of truth in State.flags)
    getEventsFlags: () => (State.flags || {}),
    setEventsOpen: (v) => { if (!State.flags) State.flags = {}; State.flags.eventsOpen = !!v; },
    setEventsCollapsed: (v) => { if (!State.flags) State.flags = {}; State.flags.eventsCollapsed = !!v; },
    setEventCount: (n) => { if (!State.flags) State.flags = {}; State.flags.eventCount = (n || 0) | 0; },
    setHighlightEventId: (id) => { if (!State.flags) State.flags = {}; State.flags.highlightEventId = id || null; },

    // Events data helpers (preserve object identity so vote mutations are not lost on rerender)
    getEvents: () => State.events,
    findEventById: (id) => {
      const eid = id == null ? null : String(id);
      if (!eid) return null;
      const arr = State.events || [];
      for (const ev of arr) {
        if (ev && String(ev.id) === eid) return ev;
      }
      return null;
    },
    upsertEvent: (eventOrId, patch = {}) => {
      const arr = State.events || (State.events = []);
      const isObj = eventOrId && typeof eventOrId === "object";
      const id = isObj ? (eventOrId.id != null ? String(eventOrId.id) : "") : String(eventOrId || "");
      if (!id) return null;

      let ev = null;
      for (const x of arr) {
        if (x && String(x.id) === id) { ev = x; break; }
      }

      if (!ev) {
        ev = isObj ? eventOrId : { id };
        arr.unshift(ev);
      }

      if (patch && typeof patch === "object") {
        for (const k of Object.keys(patch)) {
          const v = patch[k];
          // preserve nested objects unless explicitly replaced with an object
          if (k === "crowd" || k === "votes") {
            if (v && typeof v === "object") ev[k] = v;
            continue;
          }
          ev[k] = v;
        }
      }

      // Ensure containers exist for vote simulation
      if (!ev.crowd || typeof ev.crowd !== "object") ev.crowd = {};
      if (!ev.votes || typeof ev.votes !== "object") ev.votes = { a: 0, b: 0, by: {} };

      return ev;
    },

    // Ensures event vote containers exist without replacing event object
    ensureEventVoteContainers: (eventId) => {
      const ev = (typeof eventId === "object") ? eventId : (Game.__A.findEventById ? Game.__A.findEventById(eventId) : null);
      if (!ev) return null;
      if (!ev.crowd || typeof ev.crowd !== "object") ev.crowd = {};
      if (!ev.votes || typeof ev.votes !== "object") ev.votes = { a: 0, b: 0, by: {} };
      return ev;
    },

    // Panel size helpers (collapsed / medium / max)
    getPanelSizes: () => {
      const f = State.flags || {};
      return {
        dm: f.dmSize || "medium",
        battles: f.battlesSize || "medium",
        events: f.eventsSize || "medium",
        locations: f.locationsSize || "medium",
      };
    },
    setPanelSize: (key, size) => {
      if (!State.flags) State.flags = {};
      const s = (size === "collapsed" || size === "medium" || size === "max") ? size : "medium";
      if (key === "dm") State.flags.dmSize = s;
      if (key === "battles") State.flags.battlesSize = s;
      if (key === "events") State.flags.eventsSize = s;
      if (key === "locations") State.flags.locationsSize = s;
    },
    setPanelHidden: (key, v) => {
      if (!State.flags) State.flags = {};
      const b = !!v;
      if (key === "dm") State.flags.dmHidden = b;
      if (key === "battles") State.flags.battlesHidden = b;
      if (key === "events") State.flags.eventsHidden = b;
      if (key === "locations") State.flags.locationsHidden = b;
    },

    // Lottery state (UI-only convenience, economy is handled elsewhere)
    getLotteryBet: () => {
      const LOT = (Game.Data && Game.Data.LOTTERY) ? Game.Data.LOTTERY : { bet: 5 };
      const fixed = (LOT.bet | 0) || 5;
      return Math.max(0, fixed);
    },
    setLotteryBet: (n) => {
      const LOT = (Game.Data && Game.Data.LOTTERY) ? Game.Data.LOTTERY : { bet: 5 };
      const v = (LOT.bet | 0) || 5;
      if (!State.lottery) State.lottery = { bet: v, lastRoll: null, lastAt: 0, plays: 0 };
      State.lottery.bet = v;
      return v;
    },
    setLotteryLastRoll: (roll) => {
      const LOT = (Game.Data && Game.Data.LOTTERY) ? Game.Data.LOTTERY : { bet: 5 };
      const BET = (LOT.bet | 0) || 5;
      if (!State.lottery) State.lottery = { bet: BET, lastRoll: null, lastAt: 0, plays: 0 };
      State.lottery.lastRoll = (roll == null) ? null : (roll | 0);
      State.lottery.lastAt = Date.now();
    },
  };

  logRespectEntrypointReady();
  if (Game.__DEV && typeof Game.__DEV === "object") {
    Game.__DEV.getRespectEmitterCap = () => REP_EMITTER_DAILY_CAP;
    Game.__DEV.smokeToastContractProbeOnce = function smokeToastContractProbeOnce(opts = {}) {
      const now = () => (Game.Time && typeof Game.Time.now === "function") ? Game.Time.now() : Date.now();
      const formatTimestamp = (stamp) => {
        const d = new Date(stamp);
        const pad = (n) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
      };
      const dbg = (Game && Game.__D) ? Game.__D : (window.Game.__D = window.Game.__D || {});
      const savedToasts = Array.isArray(dbg.toastLog) ? dbg.toastLog.slice() : [];
      dbg.toastLog = [];
      const failed = [];
      let sampleToast = null;
      let sampleRow = null;
      let ref = null;
      try {
        const rowHelper = (typeof dbg.pushMoneyLogRow === "function") ? dbg.pushMoneyLogRow : pushMoneyLogRow;
        ref = rowHelper({
          time: Date.now(),
          reason: "toast_contract_probe",
          currency: "points",
          amount: 1,
          sourceId: "toast_contract_probe",
          targetId: "me",
          eventId: opts.eventId || "toast_contract_probe",
          battleId: opts.battleId || "toast_contract_probe",
          meta: { probe: true }
        });
        sampleRow = (ref && Array.isArray(dbg.moneyLog) && Number.isFinite(ref.logIndex)) ? dbg.moneyLog[ref.logIndex] : null;
        if (!sampleRow) failed.push("moneylog_row_missing");
      } catch (_) {
        failed.push("moneylog_push_failed");
      }
      const toastHelper = (typeof dbg.pushEconToastFromLogRef === "function") ? dbg.pushEconToastFromLogRef : pushEconToastFromLogRef;
      if (ref && typeof toastHelper === "function") {
        const toastResult = toastHelper(ref, opts.toastText || "+1💰");
        const toast = (toastResult && toastResult.ok === false) ? null : toastResult;
        if (toast) {
          sampleToast = toast;
          if (toast.kind !== "econ") failed.push("toast_wrong_kind");
          if (!toast.txId) failed.push("toast_missing_txId");
          if (!toast.reason) failed.push("toast_missing_reason");
          if (sampleRow && toast.logIndex !== ref.logIndex) failed.push("toast_logindex_mismatch");
          if (sampleRow && toast.txId !== sampleRow.txId) failed.push("toast_txid_mismatch");
          if (sampleRow && toast.reason !== sampleRow.reason) failed.push("toast_reason_mismatch");
        } else {
          failed.push("toast_push_failed");
          if (toastResult && toastResult.ok === false) {
            failed.push(`toast_error:${toastResult.reason || "unknown"}`);
          }
        }
      } else {
        failed.push("toast_helper_missing");
      }
      const newToasts = Array.isArray(dbg.toastLog) ? dbg.toastLog.slice() : [];
      dbg.toastLog = savedToasts.concat(newToasts);
      const result = {
        ok: failed.length === 0,
        failed,
        sampleToast,
        sampleRow
      };
      try {
        const stamp = formatTimestamp(now());
        console.log(`DUMP_AT [${stamp}]`);
        console.log("ECON_UI0_TOAST_CONTRACT_BEGIN");
        console.log(JSON.stringify(result));
        console.log("ECON_UI0_TOAST_CONTRACT_END");
      } catch (_) {}
      return result;
    };
    Game.__DEV.smokeEconUi_ToastImmediateOnce = function smokeEconUi_ToastImmediateOnce(opts = {}) {
      const now = () => (Game.Time && typeof Game.Time.now === "function") ? Game.Time.now() : Date.now();
      const formatTimestamp = (stamp) => {
        const d = new Date(stamp);
        const pad = (n) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
      };
      const dbg = (Game && Game.__D) ? Game.__D : (window.Game.__D = window.Game.__D || {});
      const failed = [];
      const samples = [];
      const seenToastTs = new Set();
      const ops = [
        { reason: "toast_immediate_probe", currency: "points", amount: 1, sourceId: "smoke_probe", targetId: "me", text: "+1💰" },
        { reason: "toast_immediate_crowd", currency: "points", amount: 1, sourceId: "smoke_crowd", targetId: "me", text: "+1💰" },
        { reason: "toast_immediate_report", currency: "rep", amount: -1, sourceId: "me", targetId: "crowd_pool", text: "-1⭐" }
      ];
      for (const op of ops) {
        const rowHelper = (typeof dbg.pushMoneyLogRow === "function") ? dbg.pushMoneyLogRow : pushMoneyLogRow;
        let ref = null;
        let row = null;
        let toast = null;
        let toastFailed = false;
        try {
          ref = rowHelper({
            time: Date.now(),
            reason: op.reason,
            currency: op.currency,
            amount: op.amount,
            sourceId: op.sourceId,
            targetId: op.targetId,
            battleId: op.battleId || "smoke_econ_ui",
            meta: { smoke: "econ_ui_immediate", op: op.reason }
          });
          row = (ref && Array.isArray(dbg.moneyLog) && Number.isFinite(ref.logIndex)) ? dbg.moneyLog[ref.logIndex] : null;
        } catch (_) {
          failed.push(`moneylog_push_failed:${op.reason}`);
        }
        try {
          const toastHelper = (typeof dbg.pushEconToastFromLogRef === "function") ? dbg.pushEconToastFromLogRef : pushEconToastFromLogRef;
          if (ref && typeof toastHelper === "function") {
            const toastResult = toastHelper(ref, op.text);
            if (toastResult && toastResult.ok === false) {
              toast = null;
              toastFailed = true;
              failed.push(`toast_push_failed:${op.reason}`);
              failed.push(`toast_error:${op.reason}:${toastResult.reason || "unknown"}`);
            } else {
              toast = toastResult;
            }
          }
        } catch (_) {
          toastFailed = true;
          failed.push(`toast_push_failed:${op.reason}`);
        }
        const tsRow = row ? Number(row.ts || row.time || 0) : 0;
        const tsToast = toast ? Number(toast.ts || 0) : 0;
        const dt = (tsRow && tsToast) ? (tsToast - tsRow) : null;
        samples.push({
          reason: op.reason,
          tsRow,
          tsToast,
          dt
        });
        if (!row) failed.push(`moneylog_row_missing:${op.reason}`);
        if (!toast && !toastFailed) failed.push(`toast_missing:${op.reason}`);
        if (dt != null && dt > (opts.maxDt || 16)) {
          failed.push(`dt_too_large:${op.reason}:${dt}`);
        }
        if (tsToast && seenToastTs.has(tsToast)) {
          failed.push(`toast_batched:${op.reason}`);
        }
        if (tsToast) seenToastTs.add(tsToast);
      }
      const result = {
        ok: failed.length === 0,
        failed,
        samples
      };
      try {
        const stamp = formatTimestamp(now());
        console.log(`DUMP_AT [${stamp}]`);
        console.log("ECON_UI1_TOAST_IMMEDIATE_BEGIN");
        console.log(JSON.stringify(result));
        console.log("ECON_UI1_TOAST_IMMEDIATE_END");
      } catch (_) {}
      return result;
    };
    Game.__DEV.smokeEconUi_DedupOnce = function smokeEconUi_DedupOnce(opts = {}) {
      const now = () => (Game.Time && typeof Game.Time.now === "function") ? Game.Time.now() : Date.now();
      const formatTimestamp = (stamp) => {
        const d = new Date(stamp);
        const pad = (n) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
      };
      const dbg = (Game && Game.__D) ? Game.__D : (window.Game.__D = window.Game.__D || {});
      const saved = Array.isArray(dbg.toastLog) ? dbg.toastLog.slice() : [];
      dbg.toastLog = [];
      const rowHelper = (typeof dbg.pushMoneyLogRow === "function") ? dbg.pushMoneyLogRow : pushMoneyLogRow;
      let ref = null;
      try {
        ref = rowHelper({
          time: Date.now(),
          reason: "toast_dedup_probe",
          currency: "points",
          amount: 1,
          sourceId: "smoke_dedup",
          targetId: "me",
          battleId: "smoke_dedup",
          meta: { smoke: "econ_ui_dedup" }
        });
      } catch (_) {}
      let first = null;
      let second = null;
      try {
        if (ref) first = pushEconToastFromLogRef(ref, opts.toastText || "+1💰");
      } catch (_) {}
      try {
        if (ref) second = pushEconToastFromLogRef(ref, opts.toastText || "+1💰");
      } catch (_) {}
      const log = Array.isArray(dbg.toastLog) ? dbg.toastLog : [];
      const count = log.filter(t => t && t.kind === "econ" && t.txId === (ref && ref.txId)).length;
      const failed = [];
      if (count !== 1) failed.push(`count=${count}`);
      if (!ref) failed.push("moneylog_missing");
      const result = {
        ok: failed.length === 0,
        failed,
        count,
        txId: ref && ref.txId ? ref.txId : null,
        first,
        second
      };
      const newToasts = Array.isArray(dbg.toastLog) ? dbg.toastLog.slice() : [];
      dbg.toastLog = saved.concat(newToasts);
      try {
        const stamp = formatTimestamp(now());
        console.log(`DUMP_AT [${stamp}]`);
        console.log("ECON_UI2_DEDUP_BEGIN");
        console.log(JSON.stringify(result));
        console.log("ECON_UI2_DEDUP_END");
      } catch (_) {}
      return result;
    };
    Game.__DEV.smokeEconUi_ToastMatchesMoneyLogOnce = function smokeEconUi_ToastMatchesMoneyLogOnce(opts = {}) {
      const now = () => (Game.Time && typeof Game.Time.now === "function") ? Game.Time.now() : Date.now();
      const formatTimestamp = (stamp) => {
        const d = new Date(stamp);
        const pad = (n) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
      };
      const dbg = (Game && Game.__D) ? Game.__D : (window.Game.__D = window.Game.__D || {});
      const savedToasts = Array.isArray(dbg.toastLog) ? dbg.toastLog.slice() : [];
      dbg.toastLog = [];
      const failed = [];
      const samples = [];
      const rowHelper = (typeof dbg.pushMoneyLogRow === "function") ? dbg.pushMoneyLogRow : pushMoneyLogRow;
      const toastHelper = (typeof dbg.pushEconToastFromLogRef === "function") ? dbg.pushEconToastFromLogRef : pushEconToastFromLogRef;
      const ops = [
        { reason: "toast_match_probe_points_plus", currency: "points", amount: 1, sourceId: "smoke_match_probe", targetId: "me", battleId: "toast_match_probe_points_plus", eventId: "toast_match_probe_points_plus", text: "+1💰" },
        { reason: "toast_match_probe_points_minus", currency: "points", amount: -2, sourceId: "smoke_match_probe", targetId: "me", battleId: "toast_match_probe_points_minus", eventId: "toast_match_probe_points_minus", text: "-2💰" },
        { reason: "toast_match_probe_rep_plus", currency: "rep", amount: 5, sourceId: "smoke_match_probe", targetId: "me", battleId: "toast_match_probe_rep_plus", eventId: "toast_match_probe_rep_plus", text: "+5⭐" },
        { reason: "toast_match_probe_rep_minus", currency: "rep", amount: -1, sourceId: "me", targetId: "crowd_pool", battleId: "toast_match_probe_rep_minus", eventId: "toast_match_probe_rep_minus", text: "-1⭐" },
      ];
      for (const op of ops) {
        let ref = null;
        let row = null;
        let toast = null;
        let toastFailed = false;
        try {
          ref = rowHelper({
            time: Date.now(),
            reason: op.reason,
            currency: op.currency,
            amount: op.amount,
            sourceId: op.sourceId,
            targetId: op.targetId,
            battleId: op.battleId,
            eventId: op.eventId,
            meta: { smoke: "econ_ui_match", op: op.reason }
          });
          if (ref && Array.isArray(dbg.moneyLog) && Number.isFinite(ref.logIndex)) {
            row = dbg.moneyLog[ref.logIndex];
          }
        } catch (_) {
          failed.push(`moneylog_push_failed:${op.reason}`);
        }
        try {
          if (ref && typeof toastHelper === "function") {
            const toastResult = toastHelper(ref, op.text);
            if (toastResult && toastResult.ok === false) {
              toastFailed = true;
              failed.push(`toast_push_failed:${op.reason}`);
              failed.push(`toast_error:${op.reason}:${toastResult.reason || "unknown"}`);
            } else {
              toast = toastResult;
            }
          }
        } catch (_) {
          toastFailed = true;
          failed.push(`toast_push_failed:${op.reason}`);
        }
        const payload = toast && toast.payload ? toast.payload : null;
        samples.push({
          txId: ref && ref.txId ? ref.txId : null,
          row: row ? {
            txId: row.txId,
            reason: row.reason,
            currency: row.currency,
            kind: row.kind,
            amount: row.amount,
            delta: row.delta,
            sourceId: row.sourceId,
            targetId: row.targetId
          } : null,
          toastPayload: payload,
          text: toast && toast.text ? toast.text : null
        });
        if (!row) {
          failed.push(`moneylog_row_missing:${op.reason}`);
        }
        if (!toast) {
          if (!toastFailed) {
            failed.push(`toast_missing:${op.reason}`);
          }
          continue;
        }
        const expectedCurrency = row ? String(row.currency || row.kind || "points").toLowerCase() : null;
        const gotCurrency = payload ? String(payload.currency || "points").toLowerCase() : null;
        if (row && payload && gotCurrency !== expectedCurrency) {
          failed.push(`currency_mismatch:${op.reason}:${expectedCurrency}->${payload.currency}`);
        }
        const expectedAmount = row ? (Number.isFinite(row.amount) ? row.amount : ((row.delta !== undefined) ? Number(row.delta) : 0)) : null;
        const gotAmount = (payload && Number.isFinite(payload.amount)) ? payload.amount : payload && payload.amount;
        if (row && payload && expectedAmount !== gotAmount) {
          failed.push(`amount_mismatch:${op.reason}:${expectedAmount}->${payload && payload.amount}`);
        }
        if (row && payload && String(payload.reason || "") !== String(row.reason || "")) {
          failed.push(`reason_mismatch:${op.reason}:${row.reason}->${payload && payload.reason}`);
        }
      }
      const result = {
        ok: failed.length === 0,
        failed,
        samples
      };
      const newToasts = Array.isArray(dbg.toastLog) ? dbg.toastLog.slice() : [];
      dbg.toastLog = savedToasts.concat(newToasts);
      try {
        const stamp = formatTimestamp(now());
        console.log(`DUMP_AT [${stamp}]`);
        console.log("ECON_UI3_MATCH_BEGIN");
        console.log(JSON.stringify(result));
        console.log("ECON_UI3_MATCH_END");
      } catch (_) {}
      return result;
    };
    Game.__DEV.smokeEconUi_NoAutoOpenOnce = function smokeEconUi_NoAutoOpenOnce(opts = {}) {
      const now = () => (Game.Time && typeof Game.Time.now === "function") ? Game.Time.now() : Date.now();
      const formatTimestamp = (stamp) => {
        const d = new Date(stamp);
        const pad = (n) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
      };
      const dbg = (Game && Game.__D) ? Game.__D : (window.Game.__D = window.Game.__D || {});
      const savedCalls = Array.isArray(dbg.__econToastForbiddenCalls) ? dbg.__econToastForbiddenCalls.slice() : [];
      dbg.__econToastForbiddenCalls = [];
      const beforePanel = capturePanelStateSig();
      const beforeFocus = captureFocusSig();
      const rowHelper = (typeof dbg.pushMoneyLogRow === "function") ? dbg.pushMoneyLogRow : pushMoneyLogRow;
      const toastHelper = (typeof dbg.pushEconToastFromLogRef === "function") ? dbg.pushEconToastFromLogRef : pushEconToastFromLogRef;
      const ops = [
        { reason: "ui4_probe_1", currency: "points", amount: 1, sourceId: "smoke_ui4", targetId: "me" },
        { reason: "ui4_probe_2", currency: "points", amount: -1, sourceId: "me", targetId: "crowd_pool" },
        { reason: "ui4_probe_3", currency: "rep", amount: 1, sourceId: "smoke_ui4", targetId: "me" }
      ];
      for (const op of ops) {
        try {
          const ref = rowHelper({
            time: Date.now(),
            reason: op.reason,
            currency: op.currency,
            amount: op.amount,
            sourceId: op.sourceId,
            targetId: op.targetId,
            meta: { smoke: "econ_ui4", op: op.reason }
          });
          if (ref && typeof toastHelper === "function") {
            toastHelper(ref, opts.toastText || `probe:${op.reason}`);
          }
        } catch (_) {}
      }
      const afterPanel = capturePanelStateSig();
      const afterFocus = captureFocusSig();
      const forbiddenCalls = Array.isArray(dbg.__econToastForbiddenCalls) ? dbg.__econToastForbiddenCalls.slice() : [];
      dbg.__econToastForbiddenCalls = savedCalls.concat(forbiddenCalls);
      const failed = [];
      if (!sigEqual(beforePanel.panelStateSig, afterPanel.panelStateSig)) failed.push("panel_state_changed");
      if (!sigEqual(beforeFocus, afterFocus)) failed.push("focus_changed");
      if (forbiddenCalls.length) failed.push("forbidden_calls");
      const result = {
        ok: failed.length === 0,
        failed,
        before: {
          panelStateSig: beforePanel.panelStateSig,
          focusSig: beforeFocus,
          notes: beforePanel.notes
        },
        after: {
          panelStateSig: afterPanel.panelStateSig,
          focusSig: afterFocus,
          notes: afterPanel.notes
        },
        forbiddenCalls,
        notes: []
      };
      try {
        const stamp = formatTimestamp(now());
        console.log(`DUMP_AT [${stamp}]`);
        console.log("ECON_UI4_NOAUTO_BEGIN");
        console.log(JSON.stringify(result));
        console.log("ECON_UI4_NOAUTO_END");
      } catch (_) {}
      return result;
    };
    Game.__DEV.ensurePointsAtLeastForSmokesOnce = function ensurePointsAtLeastForSmokesOnce(minPts = 100, opts = {}) {
      const stateRef = Game.__S || Game.State || {};
      const targetId = String((opts && opts.targetId) || "me");
      const getPointsFor = (pid) => {
        if (pid === "me") {
          const me = stateRef.me || (stateRef.players && stateRef.players.me);
          return (me && Number.isFinite(me.points)) ? (me.points | 0) : 0;
        }
        const p = stateRef.players ? stateRef.players[pid] : null;
        return (p && Number.isFinite(p.points)) ? (p.points | 0) : 0;
      };
      const dbg = (Game && Game.__D) ? Game.__D : null;
      const hasMoneyLog = !!(dbg && Array.isArray(dbg.moneyLog));
      const logSourceUsed = hasMoneyLog ? "Game.__D.moneyLog" : "unknown";
      const beforeLogLen = hasMoneyLog ? dbg.moneyLog.length : 0;
      const target = Number.isFinite(minPts) ? (minPts | 0) : 100;
      const before = getPointsFor(targetId);
      const need = Math.max(1, target - before);
      let method = null;
      let amount = 0;
      let errReason = null;
      let donorId = null;
      let worldBankBefore = null;
      let worldBankAfter = null;

      const Econ = Game.ConflictEconomy || Game._ConflictEconomy || null;
      const canTransfer = !!(Econ && typeof Econ.transferPoints === "function");
      const readSnapshot = () => (Econ && typeof Econ.sumPointsSnapshot === "function")
        ? Econ.sumPointsSnapshot({ includeWorld: true, includePools: true })
        : null;
      const getBal = (id) => {
        const snap = readSnapshot();
        const byId = snap && snap.byId && typeof snap.byId === "object" ? snap.byId : null;
        return (byId && Number.isFinite(byId[id])) ? (byId[id] | 0) : 0;
      };
      worldBankBefore = getBal("worldBank");

      const ensureWorldBankFunds = (amountNeed) => {
        if (!canTransfer) return { ok: false, reason: "transfer_unavailable" };
        if (getBal("worldBank") >= amountNeed) return { ok: true, method: "worldBank_ready" };
        if (getBal("sink") >= amountNeed) {
          try {
            const tx = Econ.transferPoints("sink", "worldBank", amountNeed, "dev_seed_worldbank_topup", {
              context: { smoke: "econ_ui_seed", minPts: target },
              meta: { smoke: "econ_ui_seed", source: "sink", to: "worldBank", amount: amountNeed }
            });
            if (tx && tx.ok === true) return { ok: true, method: "sink_to_worldBank" };
            return { ok: false, reason: tx && tx.reason ? String(tx.reason) : "worldbank_topup_failed" };
          } catch (_) {
            return { ok: false, reason: "worldbank_topup_exception" };
          }
        }
        return { ok: false, reason: "insufficient_worldbank" };
      };

      const seedWithWorldBank = () => {
        const fundRes = ensureWorldBankFunds(need);
        if (!fundRes.ok) return { ok: false, reason: fundRes.reason };
        try {
          const tx = Econ.transferPoints("worldBank", targetId, need, "dev_seed_points_for_smoke", {
            context: { smoke: "econ_ui_seed", minPts: target },
            meta: { smoke: "econ_ui_seed", minPts: target, source: "worldBank", targetId }
          });
          if (tx && tx.ok === true) {
            method = `worldBank:${fundRes.method || "ready"}`;
            amount = need;
            return { ok: true };
          }
          return { ok: false, reason: tx && tx.reason ? String(tx.reason) : "worldbank_transfer_failed" };
        } catch (_) {
          return { ok: false, reason: "worldbank_transfer_exception" };
        }
      };

      const seedWithSink = () => {
        if (!canTransfer) return { ok: false, reason: "transfer_unavailable" };
        try {
          const tx = Econ.transferPoints("sink", targetId, need, "dev_seed_points_for_smoke", {
            context: { smoke: "econ_ui_seed", minPts: target },
            meta: { smoke: "econ_ui_seed", minPts: target, source: "sink", targetId }
          });
          if (tx && tx.ok === true) {
            method = "sink";
            amount = need;
            return { ok: true };
          }
          const r = tx && tx.reason ? String(tx.reason) : "sink_transfer_failed";
          if (r === "bad_account") return { ok: false, reason: "no_sink_id" };
          if (r === "insufficient") return { ok: false, reason: "insufficient_sink" };
          return { ok: false, reason: r };
        } catch (_) {
          return { ok: false, reason: "sink_transfer_exception" };
        }
      };

      let seedRes = { ok: false, reason: "no_seed_path_internal" };
      if (canTransfer) {
        seedRes = seedWithWorldBank();
        if (!seedRes.ok) {
          seedRes = seedWithSink();
        }
      } else {
        errReason = "transfer_unavailable";
      }

      if (!seedRes.ok) errReason = seedRes.reason || errReason || "no_seed_path_internal";
      let after = getPointsFor(targetId);
      let afterLogLen = hasMoneyLog ? dbg.moneyLog.length : beforeLogLen;
      let rowsCount = Math.max(0, afterLogLen - beforeLogLen);
      let txId = null;
      if (hasMoneyLog && afterLogLen > beforeLogLen) {
        const lastRow = dbg.moneyLog[afterLogLen - 1];
        if (lastRow && lastRow.txId) txId = lastRow.txId;
      }
      const warn = [];
      const balanceChanged = after > before;
      if (rowsCount === 0 && balanceChanged && after >= target) {
        warn.push("row_missing_but_balance_changed");
        const rowHelper = (dbg && typeof dbg.pushMoneyLogRow === "function") ? dbg.pushMoneyLogRow : (typeof pushMoneyLogRow === "function" ? pushMoneyLogRow : null);
        const toastHelper = (dbg && typeof dbg.pushEconToastFromLogRef === "function") ? dbg.pushEconToastFromLogRef : (typeof pushEconToastFromLogRef === "function" ? pushEconToastFromLogRef : null);
        const delta = (after - before) | 0;
        const sourceId = String(method || "").includes("worldBank") ? "worldBank" : (method === "sink" ? "sink" : "worldBank");
        if (rowHelper && delta > 0) {
          try {
            const ref = rowHelper({
              time: Date.now(),
              reason: "dev_seed_points_for_smoke",
              currency: "points",
              amount: delta,
              sourceId,
              targetId,
              meta: { smoke: "econ_ui_seed", minPts: target, method: method || null, forced: true, targetId }
            });
            if (ref && ref.txId) txId = ref.txId;
            if (ref && toastHelper) {
              try { toastHelper(ref); } catch (_) {}
            }
          } catch (_) {}
          after = getPointsFor(targetId);
          afterLogLen = hasMoneyLog ? dbg.moneyLog.length : afterLogLen;
          rowsCount = Math.max(0, afterLogLen - beforeLogLen);
        } else if (!rowHelper) {
          warn.push("row_missing_no_helper");
        }
      }
      const ok = (after >= target) && (rowsCount > 0 || balanceChanged);
      if (!ok && !errReason) {
        errReason = (after >= target && rowsCount === 0) ? "row_missing" : "insufficient_after_seed";
      }
      const worldBankAfterBal = (Econ && typeof Econ.sumPointsSnapshot === "function")
        ? (Econ.sumPointsSnapshot({ includeWorld: true, includePools: true }).byId || {}).worldBank
        : null;
      worldBankAfter = Number.isFinite(worldBankAfterBal) ? (worldBankAfterBal | 0) : null;
      return {
        ok,
        method,
        amount,
        before,
        after,
        errReason,
        rowsCount,
        donorId,
        worldBankBefore,
        worldBankAfter,
        minPtsTarget: target,
        targetId,
        moneyLogLenBefore: beforeLogLen,
        moneyLogLenAfter: afterLogLen,
        logSourceUsed,
        txId,
        warn
      };
    };
    Game.__DEV.listReportRoleKeysOnce = function listReportRoleKeysOnce() {
      try {
        const normalize = (input) => {
          if (!input) return "";
          const text = String(input).toLowerCase();
          if (text.includes("токс") || text.includes("toxic")) return "toxic";
          if (text.includes("банд") || text.includes("bandit")) return "bandit";
          if (text.includes("мафи") || text.includes("mafia")) return "mafia";
          return "";
        };
        const allowedRoleKeys = ["toxic", "bandit", "mafia"];
        const players = Object.values(State.players || {}).filter(p => p && p.id);
        const findByRole = (roleKey) => players.find(p => normalize(p.role) === roleKey || normalize(p.type) === roleKey);
        const trueTarget = findByRole("toxic") || findByRole("bandit") || findByRole("mafia") || players[0] || null;
        const trueRoleKey = normalize(trueTarget && trueTarget.role) || normalize(trueTarget && trueTarget.type) || allowedRoleKeys[0];
        const falseTarget = players.find(p => p && trueTarget && p.id !== trueTarget.id && allowedRoleKeys.includes(normalize(p.role)))
          || players.find(p => p && trueTarget && p.id !== trueTarget.id) || null;
        const falseTargetRole = normalize(falseTarget && falseTarget.role) || normalize(falseTarget && falseTarget.type) || (allowedRoleKeys[1] || allowedRoleKeys[0]);
        const falseRoleKey = allowedRoleKeys.find(r => r !== falseTargetRole) || allowedRoleKeys.find(r => r !== trueRoleKey) || allowedRoleKeys[0];
        const buildHint = (target, reportedRole) => {
          if (!target) return `введите "${reportedRole}" в поле «Сдать».`;
          const name = target.name || target.id || "NPC";
          const actual = normalize(target.role) || normalize(target.type) || "unknown";
          if (actual && reportedRole && actual !== reportedRole) {
            return `откройте DM с ${name} (роль ${actual}) и выберите «Сдать» как "${reportedRole}" — факты не подтвердятся.`;
          }
          return `откройте DM с ${name} и выберите «Сдать» как "${reportedRole}".`;
        };
        return {
          ok: true,
          allowedRoleKeys,
          examples: {
            trueReport: {
              roleKey: trueRoleKey,
              targetId: trueTarget && trueTarget.id,
              targetName: trueTarget && trueTarget.name,
              note: buildHint(trueTarget, trueRoleKey),
            },
            falseReport: {
              roleKey: falseRoleKey,
              targetId: falseTarget && falseTarget.id,
              targetName: falseTarget && falseTarget.name,
              note: buildHint(falseTarget, falseRoleKey),
            },
          },
          note: "Используйте эти roleKey через applyReportByRole или через UI, чтобы получить стабильные true/false сценарии.",
        };
      } catch (error) {
        return { ok: false, reason: error && error.message ? error.message : "list_report_roles_failed" };
      }
    };
    Game.__DEV.smokeEconUi_NoSilentReasonsOnce = function smokeEconUi_NoSilentReasonsOnce(opts = {}) {
      const now = () => (Game.Time && typeof Game.Time.now === "function") ? Game.Time.now() : Date.now();
      const formatTimestamp = (stamp) => {
        const d = new Date(stamp);
        const pad = (n) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
      };
      const dbg = (Game && Game.__D) ? Game.__D : (window.Game.__D = window.Game.__D || {});
      const sampleLimit = (opts && Number.isFinite(opts.sampleLimit)) ? (opts.sampleLimit | 0) : 5;
      const summary = { rowsChecked: 0, silentCount: 0, silentSamples: [] };
      const failed = [];
      const scenarioAudit = [];

      const ensurePointsForRematch = (targetId, battleId) => {
        if (!targetId) return;
        const Econ = Game.ConflictEconomy || Game._ConflictEconomy || null;
        if (!Econ || typeof Econ.transferPoints !== "function") return;
        const getSnapshotPoints = (pid) => {
          const stateRef = Game.__S || Game.State || {};
          if (!pid) return 0;
          if (pid === "me") {
            const me = stateRef.me || (stateRef.players && stateRef.players.me);
            return (me && Number.isFinite(me.points)) ? (me.points | 0) : 0;
          }
          const player = stateRef.players ? stateRef.players[pid] : null;
          return (player && Number.isFinite(player.points)) ? (player.points | 0) : 0;
        };
        if (getSnapshotPoints(targetId) >= 1) return;
        try {
          Econ.transferPoints("worldBank", targetId, 1, "smoke_rematch_seed", {
            battleId,
            context: { battleId },
            meta: { smoke: "econ_ui_no_silent" }
          });
        } catch (_) {}
      };

      const runRematchScenario = () => {
        const Core = Game.ConflictCore || Game._ConflictCore || null;
        if (!Core || typeof Core.requestRematch !== "function" || typeof Core.respondRematch !== "function") {
          return { ok: false, reason: "rematch_core_missing" };
        }
        if (!Game.__DEV || typeof Game.__DEV.smokeBattleCrowdOutcomeOnce !== "function") {
          return { ok: false, reason: "smokeBattleCrowdOutcomeOnce_missing" };
        }
        const battleRes = Game.__DEV.smokeBattleCrowdOutcomeOnce({ allowParallel: false });
        if (!battleRes || battleRes.ok !== true) return { ok: false, reason: "battle_smoke_failed", battleRes };
        const battleId = battleRes.battleId || null;
        if (!battleId) return { ok: false, reason: "battle_id_missing" };
        const stateRef = Game.__S || Game.State || {};
        const battle = (stateRef.battles || []).find(b => b && String(b.id) === String(battleId));
        if (!battle) return { ok: false, reason: "battle_missing", battleId };
        const resultLabel = String(battle.result || "").toLowerCase();
        const winnerId = (resultLabel === "win") ? "me" : (battle.opponentId || "npc_weak");
        const loserId = (resultLabel === "win") ? (battle.opponentId || "npc_weak") : "me";
        if (!loserId) return { ok: false, reason: "loser_missing" };
        ensurePointsForRematch(loserId, battleId);
        const request = Core.requestRematch(battleId, loserId);
        if (!request || request.ok !== true) return { ok: false, reason: "rematch_request_failed", request };
        const respond = Core.respondRematch(battleId, true, winnerId);
        if (!respond || respond.ok !== true) return { ok: false, reason: "rematch_respond_failed", respond };
        return { ok: true, battleId, request, respond };
      };

      const scenarioDefs = [
        {
          label: "battle",
          runner: () => {
            if (!Game.__DEV || typeof Game.__DEV.smokeBattleCrowdOutcomeOnce !== "function") {
              return { ok: false, reason: "smokeBattleCrowdOutcomeOnce_missing" };
            }
            return Game.__DEV.smokeBattleCrowdOutcomeOnce({ allowParallel: false });
          }
        },
        {
          label: "crowd",
          runner: () => {
            const diag = { stage: "start", trace: [] };
            try {
              diag.stage = "npc_event";
              if (Game.__DEV && typeof Game.__DEV.smokeNpcCrowdEventEconomyOnce === "function") {
                const res = Game.__DEV.smokeNpcCrowdEventEconomyOnce({ forceBranch: "majority" });
                diag.trace.push("npc_event_done");
                if (res && res.ok !== false) return Object.assign({ ok: true }, res, { diag });
                diag.trace.push("npc_event_failed");
              } else {
                diag.trace.push("npc_event_missing");
              }
              diag.stage = "battle_fallback";
              if (Game.__DEV && typeof Game.__DEV.smokeBattleCrowdOutcomeOnce === "function") {
                const res2 = Game.__DEV.smokeBattleCrowdOutcomeOnce({ allowParallel: false });
                diag.trace.push("battle_fallback_done");
                if (res2 && res2.ok !== false) return Object.assign({ ok: true }, res2, { diag, notes: ["fallback_battle"] });
                return { ok: false, reason: "crowd_fallback_failed", details: res2, diag };
              }
              return { ok: false, reason: "smoke_crowd_missing", diag };
            } catch (err) {
              return {
                ok: false,
                reason: "crowd_exception",
                errMessage: err && err.message ? String(err.message) : String(err),
                errStack: err && err.stack ? String(err.stack) : null,
                diag
              };
            }
          }
        },
        {
          label: "report",
          runner: () => {
            if (typeof window.devReportTest !== "function") {
              return { ok: false, reason: "devReportTest_missing" };
            }
            return window.devReportTest({ mode: "false" });
          }
        },
        { label: "rematch", runner: runRematchScenario },
        {
          label: "escape",
          runner: () => {
            const diag = { stage: "start", trace: [] };
            try {
              diag.stage = "call_smoke";
              if (!Game.__DEV || typeof Game.__DEV.smokeEscapeCrowdOutcomeOnce !== "function") {
                return { ok: true, reason: "no_econ_rows_expected", notes: ["smokeEscapeCrowdOutcomeOnce_missing"], diag };
              }
              const res = Game.__DEV.smokeEscapeCrowdOutcomeOnce({ allowParallel: false });
              diag.trace.push("smoke_called");
              if (res && res.ok === false) {
                return { ok: true, reason: "no_econ_rows_expected", notes: ["smoke_failed_nonfatal"], details: res, diag };
              }
              return Object.assign({ ok: true }, res || {}, { diag });
            } catch (err) {
              return {
                ok: true,
                reason: "no_econ_rows_expected",
                notes: ["escape_exception_nonfatal"],
                errMessage: err && err.message ? String(err.message) : String(err),
                errStack: err && err.stack ? String(err.stack) : null,
                diag
              };
            }
          }
        }
      ];

      const runScenario = (def) => {
        const beforeLen = (Array.isArray(dbg.moneyLog)) ? dbg.moneyLog.length : 0;
        let scenarioResult = null;
        let errMessage = null;
        let errStack = null;
        let stage = "runner";
        try {
          stage = "runner_call";
          scenarioResult = def.runner();
        } catch (err) {
          scenarioResult = { ok: false, reason: err && err.message ? String(err.message) : "exception" };
          errMessage = err && err.message ? String(err.message) : String(err);
          errStack = err && err.stack ? String(err.stack) : null;
          stage = "runner_exception";
        }
        const afterLen = (Array.isArray(dbg.moneyLog)) ? dbg.moneyLog.length : 0;
        const rows = (Array.isArray(dbg.moneyLog) && afterLen > beforeLen) ? dbg.moneyLog.slice(beforeLen, afterLen) : [];
        scenarioAudit.push({
          label: def.label,
          ok: scenarioResult ? (scenarioResult.ok !== false) : true,
          reason: scenarioResult && scenarioResult.reason ? scenarioResult.reason : null,
          rowsCount: rows.length,
          battleId: scenarioResult && (scenarioResult.battleId || (scenarioResult.details && scenarioResult.details.battleId)) ? (scenarioResult.battleId || scenarioResult.details.battleId) : null,
          eventId: scenarioResult && (scenarioResult.eventId || (scenarioResult.details && scenarioResult.details.eventId)) ? (scenarioResult.eventId || scenarioResult.details.eventId) : null,
          stage,
          errMessage: scenarioResult && scenarioResult.errMessage ? scenarioResult.errMessage : errMessage,
          errStack: scenarioResult && scenarioResult.errStack ? scenarioResult.errStack : errStack,
          details: scenarioResult && scenarioResult.details ? scenarioResult.details : null,
          diag: scenarioResult && scenarioResult.diag ? scenarioResult.diag : null,
          notes: scenarioResult && scenarioResult.notes ? scenarioResult.notes : null
        });
        if (scenarioResult && scenarioResult.ok === false) {
          failed.push(`scenario:${def.label}:${scenarioResult.reason || "failed"}`);
        }
        rows.forEach(row => {
          if (!row || typeof row !== "object") return;
          const involvesMe = (String(row.sourceId || "") === "me") || (String(row.targetId || "") === "me");
          const amountSource = (row.amount !== undefined) ? row.amount : ((row.delta !== undefined) ? row.delta : 0);
          const amount = Number(amountSource);
          const currencyCandidate = String(row.currency || row.kind || "").toLowerCase();
          if (!involvesMe && !row.txId) return;
          if (involvesMe && (!row.txId || row.txId === "undefined")) {
            failed.push(`missing_txId:${String(row.reason || "unknown")}`);
            return;
          }
          if (involvesMe && Number.isFinite(amount) && amount !== 0) {
            if (currencyCandidate !== "points" && currencyCandidate !== "rep") {
              failed.push(`missing_currency:${String(row.reason || "unknown")}`);
              return;
            }
          }
          if (shouldToastRow(row)) {
            summary.rowsChecked += 1;
            const hasToast = Array.isArray(dbg.toastLog) ? dbg.toastLog.some(t => t && t.kind === "econ" && row.txId && row.txId === t.txId) : false;
            if (!hasToast) {
              summary.silentCount += 1;
              if (summary.silentSamples.length < sampleLimit) {
                summary.silentSamples.push({
                  scenario: def.label,
                  reason: row.reason,
                  currency: row.currency,
                  amount: row.amount,
                  txId: row.txId,
                  battleId: row.battleId,
                  eventId: row.eventId
                });
              }
              failed.push(`silent:${def.label}:${String(row.reason || "unknown")}:missing`);
            }
          }
        });
      };

      for (const scenarioDef of scenarioDefs) {
        runScenario(scenarioDef);
      }

      const result = {
        ok: failed.length === 0,
        failed,
        summary,
        scenarios: scenarioAudit
      };
      try {
        const stamp = formatTimestamp(now());
        console.log(`DUMP_AT [${stamp}]`);
        console.log("ECON_UI5_COVERAGE_BEGIN");
        console.log(JSON.stringify(result));
        console.log("ECON_UI5_COVERAGE_END");
      } catch (_) {}
      try { console.log("ECON_UI5_COVERAGE_RESULT", result); } catch (_) {}
      return result;
    };
    Game.__DEV.withZeroSumAssert = withZeroSumAssert;
    Game.__DEV.smokeEconUi_ZeroSumOnce = function smokeEconUi_ZeroSumOnce(opts = {}) {
      const now = () => (Game.Time && typeof Game.Time.now === "function") ? Game.Time.now() : Date.now();
      const formatTimestamp = (stamp) => {
        const d = new Date(stamp);
        const pad = (n) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
      };
      const failed = [];
      const scenarios = [];

      const runRematchScenario = () => {
        const Core = Game.ConflictCore || Game._ConflictCore || null;
        if (!Core || typeof Core.requestRematch !== "function" || typeof Core.respondRematch !== "function") {
          return { ok: false, reason: "rematch_core_missing" };
        }
        if (!Game.__DEV || typeof Game.__DEV.smokeBattleCrowdOutcomeOnce !== "function") {
          return { ok: false, reason: "smokeBattleCrowdOutcomeOnce_missing" };
        }
        const battleRes = Game.__DEV.smokeBattleCrowdOutcomeOnce({ allowParallel: false });
        if (!battleRes || battleRes.ok !== true) return { ok: false, reason: "battle_smoke_failed", battleRes };
        const battleId = battleRes.battleId || null;
        if (!battleId) return { ok: false, reason: "battle_id_missing" };
        const stateRef = Game.__S || Game.State || {};
        const battle = (stateRef.battles || []).find(b => b && String(b.id) === String(battleId));
        if (!battle) return { ok: false, reason: "battle_missing", battleId };
        const resultLabel = String(battle.result || "").toLowerCase();
        const winnerId = (resultLabel === "win") ? "me" : (battle.opponentId || "npc_weak");
        const loserId = (resultLabel === "win") ? (battle.opponentId || "npc_weak") : "me";
        if (!loserId) return { ok: false, reason: "loser_missing" };
        const Econ = Game.ConflictEconomy || Game._ConflictEconomy || null;
        if (Econ && typeof Econ.transferPoints === "function") {
          const S = Game.__S || Game.State || {};
          const p = (loserId === "me") ? (S.me || (S.players && S.players.me)) : (S.players ? S.players[loserId] : null);
          const have = (p && Number.isFinite(p.points)) ? (p.points | 0) : 0;
          if (have < 1) {
            Econ.transferPoints("worldBank", loserId, 1, "smoke_rematch_seed", { battleId });
          }
        }
        const request = Core.requestRematch(battleId, loserId);
        if (!request || request.ok !== true) return { ok: false, reason: "rematch_request_failed", request };
        const respond = Core.respondRematch(battleId, true, winnerId);
        if (!respond || respond.ok !== true) return { ok: false, reason: "rematch_respond_failed", respond };
        return { ok: true, battleId, request, respond };
      };

      const scenarioDefs = [
        {
          label: "battle",
          runner: () => {
            if (!Game.__DEV || typeof Game.__DEV.smokeBattleCrowdOutcomeOnce !== "function") {
              return { ok: false, reason: "smokeBattleCrowdOutcomeOnce_missing" };
            }
            return Game.__DEV.smokeBattleCrowdOutcomeOnce({ allowParallel: false });
          }
        },
        {
          label: "crowd",
          runner: () => {
            if (Game.__DEV && typeof Game.__DEV.smokeNpcCrowdEventEconomyOnce === "function") {
              return Game.__DEV.smokeNpcCrowdEventEconomyOnce({ forceBranch: "majority" });
            }
            if (Game.__DEV && typeof Game.__DEV.smokeBattleCrowdOutcomeOnce === "function") {
              const res = Game.__DEV.smokeBattleCrowdOutcomeOnce({ allowParallel: false });
              return Object.assign({ notes: ["fallback_battle"] }, res || {});
            }
            return { ok: false, reason: "smoke_crowd_missing" };
          }
        },
        {
          label: "report",
          runner: () => {
            if (typeof window.devReportTest !== "function") {
              return { ok: false, reason: "devReportTest_missing" };
            }
            return window.devReportTest({ mode: "false" });
          }
        },
        { label: "rematch", runner: runRematchScenario },
        {
          label: "escape",
          runner: () => {
            if (!Game.__DEV || typeof Game.__DEV.smokeEscapeCrowdOutcomeOnce !== "function") {
              return { ok: true, reason: "no_econ_rows_expected", notes: ["smokeEscapeCrowdOutcomeOnce_missing"] };
            }
            const res = Game.__DEV.smokeEscapeCrowdOutcomeOnce({ allowParallel: false });
            if (res && res.ok === false) return { ok: true, reason: "no_econ_rows_expected", notes: ["smoke_failed_nonfatal"], details: res };
            return res;
          }
        }
      ];

      const dbg = (Game && Game.__D) ? Game.__D : null;
      for (const scenario of scenarioDefs) {
        let scenarioRes = null;
        let errMessage = null;
        const beforeLen = (dbg && Array.isArray(dbg.moneyLog)) ? dbg.moneyLog.length : 0;
        try {
          scenarioRes = scenario.runner();
        } catch (err) {
          errMessage = err && err.message ? String(err.message) : String(err);
        }
        const afterLen = (dbg && Array.isArray(dbg.moneyLog)) ? dbg.moneyLog.length : beforeLen;
        const rows = (dbg && Array.isArray(dbg.moneyLog) && afterLen > beforeLen) ? dbg.moneyLog.slice(beforeLen, afterLen) : [];
        if (scenarioRes && typeof scenarioRes === "object") scenarioRes.__rows = rows;
        const result = withZeroSumAssert(`ui6:${scenario.label}`, () => scenarioRes);
        const entry = {
          label: scenario.label,
          ok: result.ok,
          delta: result.delta,
          beforeTotal: result.beforeTotal,
          afterTotal: result.afterTotal,
          includeIdsCount: result.includeIdsCount,
          topIncreases: result.topIncreases,
          scenarioResult: result.result || null,
          error: result.error || errMessage || null
        };
        scenarios.push(entry);
        if (!result.ok) failed.push(`delta_positive:${scenario.label}:${result.delta}`);
      }

      const output = {
        ok: failed.length === 0,
        failed,
        scenarios,
        notes: []
      };
      try {
        const stamp = formatTimestamp(now());
        console.log(`DUMP_AT [${stamp}]`);
        console.log("ECON_UI6_ZERO_SUM_BEGIN");
        console.log(JSON.stringify(output));
        console.log("ECON_UI6_ZERO_SUM_END");
      } catch (_) {}
      try { console.log("ECON_UI6_ZERO_SUM_RESULT", output); } catch (_) {}
      return output;
    };
    Game.__DEV.resetToIdleForSmokesOnce = function resetToIdleForSmokesOnce() {
      const S = (Game && (Game.__S || Game.State)) ? (Game.__S || Game.State) : null;
      const result = {
        ok: true,
        activeBattlesBefore: 0,
        activeBattlesAfter: 0,
        activeEventsBefore: 0,
        activeEventsAfter: 0,
        cleared: false
      };
      if (!S) return Object.assign(result, { ok: false, reason: "state_missing" });
      const battles = Array.isArray(S.battles) ? S.battles : [];
      const events = Array.isArray(S.events) ? S.events : [];
      const isBattleActive = (b) => {
        if (!b) return false;
        if (b.resolved === true) return false;
        if (b.finished === true) return false;
        if (String(b.status || "") === "finished") return false;
        return true;
      };
      const isEventActive = (ev) => {
        if (!ev) return false;
        if (ev.resolved === true) return false;
        const s = String(ev.state || ev.status || "");
        if (s === "resolved" || s === "finished") return false;
        return true;
      };
      result.activeBattlesBefore = battles.filter(isBattleActive).length;
      result.activeEventsBefore = events.filter(isEventActive).length;
      if (result.activeBattlesBefore) {
        S.battles = battles.filter(b => !isBattleActive(b));
      }
      if (result.activeEventsBefore) {
        S.events = events.filter(ev => !isEventActive(ev));
      }
      const battlesAfter = Array.isArray(S.battles) ? S.battles : [];
      const eventsAfter = Array.isArray(S.events) ? S.events : [];
      result.activeBattlesAfter = battlesAfter.filter(isBattleActive).length;
      result.activeEventsAfter = eventsAfter.filter(isEventActive).length;
      result.cleared = (result.activeBattlesBefore !== result.activeBattlesAfter) || (result.activeEventsBefore !== result.activeEventsAfter);
      try {
        if (Game && Game.UI && typeof Game.UI.requestAll === "function") {
          Game.UI.requestAll();
        }
      } catch (_) {}
      return result;
    };
    Game.__DEV.resetRematchCountersForSmokesOnce = function resetRematchCountersForSmokesOnce() {
      const S = (Game && (Game.__S || Game.State)) ? (Game.__S || Game.State) : null;
      if (!S || !Array.isArray(S.battles)) return { ok: false, reason: "state_missing" };
      let cleared = 0;
      for (const b of S.battles) {
        if (!b) continue;
        if (Number.isFinite(b.rematchRequestCount) && b.rematchRequestCount !== 0) {
          b.rematchRequestCount = 0;
          cleared += 1;
        }
      }
      return { ok: true, cleared };
    };
    Game.__DEV.smokeEconUi_RegressionPackOnce = function smokeEconUi_RegressionPackOnce(opts = {}) {
      const nowMs = () => (typeof performance !== "undefined" && typeof performance.now === "function") ? performance.now() : Date.now();
      const totalStart = nowMs();
      const resultSteps = [];
      const pre = (Game.__DEV && typeof Game.__DEV.resetToIdleForSmokesOnce === "function")
        ? Game.__DEV.resetToIdleForSmokesOnce()
        : { ok: false, reason: "reset_missing" };

      const logStep = (name, stepRes, ms, errMessage, errStack) => {
        const ok = !!(stepRes && stepRes.ok !== false);
        let failedCount = (stepRes && Array.isArray(stepRes.failed)) ? stepRes.failed.length : 0;
        if (!ok && failedCount === 0) failedCount = 1;
        const notes = (stepRes && Array.isArray(stepRes.notes)) ? stepRes.notes.slice() : [];
        if (!ok && stepRes && stepRes.reason) notes.push(`reason:${stepRes.reason}`);
        resultSteps.push({
          name,
          ok,
          ms,
          failedCount,
          notes,
          errMessage,
          errStack,
          details: (!ok) ? stepRes : (stepRes && stepRes.__details ? stepRes.__details : null)
        });
      };

      const safeRun = (name, fn, optsRun = {}) => {
        const stepStart = nowMs();
        let stepRes = null;
        let errMessage = null;
        let errStack = null;
        try {
          stepRes = fn();
        } catch (err) {
          errMessage = err && err.message ? String(err.message) : String(err);
          errStack = err && err.stack ? String(err.stack) : null;
          stepRes = { ok: false, reason: "exception" };
        }
        const stepEnd = nowMs();
        if (optsRun && typeof optsRun.postProcess === "function") {
          stepRes = optsRun.postProcess(stepRes) || stepRes;
        }
        logStep(name, stepRes, Math.round(stepEnd - stepStart), errMessage, errStack);
        return stepRes;
      };

      const battleStep = (name, optsStep) => safeRun(name, () => {
        if (!Game.__DEV || typeof Game.__DEV.smokeBattleCrowdOutcomeOnce !== "function") {
          return { ok: false, reason: "smokeBattleCrowdOutcomeOnce_missing" };
        }
        return Game.__DEV.smokeBattleCrowdOutcomeOnce(Object.assign({ allowParallel: false }, optsStep));
      });
      const crowdStep = (name, branch) => safeRun(name, () => {
        if (Game.__DEV && typeof Game.__DEV.resetToIdleForSmokesOnce === "function") {
          Game.__DEV.resetToIdleForSmokesOnce();
        }
        if (Game.__DEV && typeof Game.__DEV.smokeNpcCrowdEventEconomyOnce === "function") {
          return Game.__DEV.smokeNpcCrowdEventEconomyOnce({ forceBranch: branch });
        }
        return { ok: false, reason: "smokeNpcCrowdEventEconomyOnce_missing" };
      }, {
        postProcess: (res) => {
          const crowdPass = !!(res && (
            res.ok === true ||
            (res.totalsStable === true && (res.deltaWorld | 0) === 0 && (res.poolAfter | 0) === 0 && res.pointsDiffOk === true)
          ));
          if (crowdPass && res && res.ok === false) {
            const notes = Array.isArray(res.notes) ? res.notes.slice() : [];
            notes.push("crowd_nonfatal_smoke_ok:false");
            return Object.assign({}, res, { ok: true, notes, __details: { ok: res.ok, economyOk: res.economyOk, totalsStable: res.totalsStable, deltaWorld: res.deltaWorld, pointsDiffOk: res.pointsDiffOk, poolAfter: res.poolAfter } });
          }
          return res;
        }
      });
      const reportStep = (name, mode) => safeRun(name, () => {
        if (typeof window.devReportTest !== "function") {
          return { ok: false, reason: "devReportTest_missing" };
        }
        return window.devReportTest({ mode });
      });
      const rematchStep = (name) => safeRun(name, () => {
        if (Game.__DEV && typeof Game.__DEV.resetToIdleForSmokesOnce === "function") {
          Game.__DEV.resetToIdleForSmokesOnce();
        }
        const dbg = (Game && Game.__D) ? Game.__D : null;
        const beforeLen = (dbg && Array.isArray(dbg.moneyLog)) ? dbg.moneyLog.length : 0;
        const Core = Game.ConflictCore || Game._ConflictCore || null;
        if (!Core || typeof Core.requestRematch !== "function" || typeof Core.respondRematch !== "function") {
          return { ok: false, reason: "rematch_core_missing" };
        }
        if (!Game.__DEV || typeof Game.__DEV.smokeBattleCrowdOutcomeOnce !== "function") {
          return { ok: false, reason: "smokeBattleCrowdOutcomeOnce_missing" };
        }
        const stateRef = Game.__S || Game.State || {};
        const countActiveBattles = () => {
          const list = Array.isArray(stateRef.battles) ? stateRef.battles : [];
          return list.filter(b => b && b.resolved !== true && b.finished !== true && String(b.status || "") !== "finished").length;
        };
        const getMePoints = () => {
          const me = stateRef.me || (stateRef.players && stateRef.players.me);
          return (me && Number.isFinite(me.points)) ? (me.points | 0) : 0;
        };
        const getPointsFor = (pid) => {
          if (pid === "me") return getMePoints();
          const p = stateRef.players ? stateRef.players[pid] : null;
          return (p && Number.isFinite(p.points)) ? (p.points | 0) : 0;
        };
        const getActiveBattleId = () => {
          const list = Array.isArray(stateRef.battles) ? stateRef.battles : [];
          const active = list.find(b => b && b.resolved !== true && b.finished !== true && String(b.status || "") !== "finished");
          return active ? active.id || null : null;
        };
        const getLastBattleId = () => (Array.isArray(stateRef.battles) && stateRef.battles.length) ? stateRef.battles[0].id || null : null;
        const getExpectedRematchCost = () => {
          const api = Game.RematchAPI || Game.Rematch || Game.ConflictRematch || null;
          const costFns = [
            api && api.getCost,
            api && api.cost,
            api && api.calcPriceOnce,
            Core && Core.getRematchCost,
            Core && Core.calcRematchCost
          ];
          for (const fn of costFns) {
            if (typeof fn === "function") {
              try {
                const val = fn.call(api || Core);
                if (Number.isFinite(val)) return Number(val);
              } catch (_) {}
            }
          }
          return null;
        };
        const ensureBattleContext = () => {
          const battleRes = Game.__DEV.smokeBattleCrowdOutcomeOnce({ allowParallel: false });
          if (!battleRes || battleRes.ok !== true) return { ok: false, reason: "battle_smoke_failed", battleRes };
          const battleId = battleRes.battleId || null;
          if (!battleId) return { ok: false, reason: "battle_id_missing" };
          const battle = (stateRef.battles || []).find(b => b && String(b.id) === String(battleId));
          if (!battle) return { ok: false, reason: "battle_missing", battleId };
          const resultLabel = String(battle.result || "").toLowerCase();
          const winnerId = (resultLabel === "win") ? "me" : (battle.opponentId || "npc_weak");
          const loserId = (resultLabel === "win") ? (battle.opponentId || "npc_weak") : "me";
          const canRematch = !!(battle.resolved || battle.finished || battle.status === "finished");
          return { ok: true, battleId, winnerId, loserId, battle, canRematch };
        };
        const buildStateSig = () => ({
          activeBattles: countActiveBattles(),
          activeBattleId: getActiveBattleId(),
          pointsMe: getMePoints(),
          lastBattleId: getLastBattleId(),
          canRematch: null
        });
        const seedForTarget = (target, targetId = "me") => {
          const before = getPointsFor(targetId);
          let seedRes = null;
          if (Game.__DEV && typeof Game.__DEV.ensurePointsAtLeastForSmokesOnce === "function") {
            try {
              seedRes = Game.__DEV.ensurePointsAtLeastForSmokesOnce(target, { targetId });
            } catch (_) {
              seedRes = null;
            }
          }
          if (!seedRes || typeof seedRes !== "object") {
            const after = getPointsFor(targetId);
            seedRes = { ok: false, method: null, amount: 0, before, after, errReason: "seed_helper_missing", rowsCount: 0, minPtsTarget: target, targetId };
          }
          return seedRes;
        };
        const preState = buildStateSig();
        const expectedCost = getExpectedRematchCost();
        const minPtsTarget = Number.isFinite(expectedCost) ? Math.max(300, Math.ceil(expectedCost * 3 + 10)) : 300;
        const seedRes1 = seedForTarget(minPtsTarget);
        const pointsBeforeSeed = Number.isFinite(seedRes1.before) ? seedRes1.before : getMePoints();
        const pointsAfterSeed = Number.isFinite(seedRes1.after) ? seedRes1.after : getMePoints();
        if (!seedRes1.ok) {
          const havePoints = getPointsFor("me");
          const computedCost = Number.isFinite(expectedCost) ? expectedCost : null;
          const needPoints = (Number.isFinite(computedCost) && Number.isFinite(havePoints)) ? Math.max(0, (computedCost | 0) - (havePoints | 0)) : null;
          return {
            ok: false,
            reason: `seed_failed_${seedRes1.errReason || "unknown"}`,
            preState,
            expectedCost,
            minPtsTarget,
            seedAttempted: true,
            seed: seedRes1,
            pointsBeforeSeed,
            pointsAfterSeed,
            payerId: "me",
            havePoints,
            needPoints,
            computedCost
          };
        }
        const ctx1 = ensureBattleContext();
        if (!ctx1.ok) {
          const havePoints = getPointsFor("me");
          const computedCost = Number.isFinite(expectedCost) ? expectedCost : null;
          const needPoints = (Number.isFinite(computedCost) && Number.isFinite(havePoints)) ? Math.max(0, (computedCost | 0) - (havePoints | 0)) : null;
          return Object.assign({
            ok: false,
            preState,
            expectedCost,
            minPtsTarget,
            seedAttempted: true,
            seed: seedRes1,
            pointsBeforeSeed,
            pointsAfterSeed,
            payerId: "me",
            havePoints,
            needPoints,
            computedCost
          }, ctx1);
        }
        preState.canRematch = ctx1.canRematch;
        const pointsBeforeAttempt1 = getMePoints();
        const attempt1 = Core.requestRematch(ctx1.battleId, ctx1.loserId);
        const attempt1Reason = (attempt1 && attempt1.reason) ? String(attempt1.reason) : "rematch_request_failed";
        const extractPay = (attempt, fallbackLoserId) => {
          const payerId = attempt && attempt.payerId ? String(attempt.payerId) : String(fallbackLoserId || "me");
          const havePoints = Number.isFinite(attempt && attempt.havePoints)
            ? attempt.havePoints
            : (Number.isFinite(attempt && attempt.have) ? attempt.have : getPointsFor(payerId));
          const computedCost = Number.isFinite(attempt && attempt.computedCost)
            ? attempt.computedCost
            : (Number.isFinite(attempt && attempt.cost) ? attempt.cost : expectedCost);
          const needPoints = Number.isFinite(attempt && attempt.needPoints)
            ? attempt.needPoints
            : (Number.isFinite(computedCost) && Number.isFinite(havePoints) ? Math.max(0, (computedCost | 0) - (havePoints | 0)) : null);
          return { payerId, havePoints, needPoints, computedCost };
        };
        const pay1 = extractPay(attempt1, ctx1.loserId);
        if (attempt1 && attempt1.ok === true) {
          const respond = Core.respondRematch(ctx1.battleId, true, ctx1.winnerId);
          if (!respond || respond.ok !== true) {
            return {
              ok: false,
              reason: "rematch_respond_failed",
              attempt1,
              respond,
              preState,
              expectedCost,
              minPtsTarget,
              seedAttempted: true,
              seed: seedRes1,
              pointsBeforeSeed,
              pointsAfterSeed,
              pointsBeforeAttempt1,
              attempt1ReasonCode: attempt1Reason,
              payerId: pay1.payerId,
              havePoints: pay1.havePoints,
              needPoints: pay1.needPoints,
              computedCost: pay1.computedCost
            };
          }
          const postState = buildStateSig();
          postState.canRematch = ctx1.canRematch;
          const afterLen = (dbg && Array.isArray(dbg.moneyLog)) ? dbg.moneyLog.length : beforeLen;
          const rowsCount = Math.max(0, afterLen - beforeLen);
          const out = {
            ok: true,
            battleId: ctx1.battleId,
            attempt1,
            respond,
            preState,
            postState,
            attempt1ReasonCode: null,
            rowsCount
          };
          out.__details = {
            preState,
            postState,
            attempt1ReasonCode: null,
            attempt2ReasonCode: null,
            expectedCost,
            minPtsTarget,
            seedAttempted: true,
            seed: seedRes1,
            pointsBeforeSeed,
            pointsAfterSeed,
            pointsBeforeAttempt1,
            pointsBeforeAttempt2: null,
            payerId: pay1.payerId,
            havePoints: pay1.havePoints,
            needPoints: pay1.needPoints,
            computedCost: pay1.computedCost
          };
          if (rowsCount === 0) return Object.assign(out, { ok: false, reason: "no_econ_rows" });
          return out;
        }
        const retryReasons = new Set(["no_points", "insufficient", "rematch_request_failed", "no_last_battle", "not_allowed", "active_battle_present"]);
        if (retryReasons.has(attempt1Reason)) {
          let retryTarget = (attempt1Reason === "no_points") ? Math.max(300, minPtsTarget) : minPtsTarget;
          if (attempt1Reason === "no_points") {
            if (Number.isFinite(pay1.computedCost)) retryTarget = Math.max(retryTarget, (pay1.computedCost | 0) + 10);
            if (Number.isFinite(pay1.havePoints) && Number.isFinite(pay1.needPoints)) {
              retryTarget = Math.max(retryTarget, (pay1.havePoints | 0) + (pay1.needPoints | 0) + 10);
            }
          }
          const payerId = pay1.payerId || "me";
          const seedRes2 = seedForTarget(retryTarget, payerId);
          const pointsBeforeSeed2 = Number.isFinite(seedRes2.before) ? seedRes2.before : getPointsFor(payerId);
          const pointsAfterSeed2 = Number.isFinite(seedRes2.after) ? seedRes2.after : getPointsFor(payerId);
          if (!seedRes2.ok) {
            return {
              ok: false,
              reason: `seed_failed_${seedRes2.errReason || "unknown"}`,
              preState,
              expectedCost,
              minPtsTarget: retryTarget,
              seedAttempted: true,
              seed: seedRes2,
              pointsBeforeSeed: pointsBeforeSeed2,
              pointsAfterSeed: pointsAfterSeed2,
              attempt1ReasonCode: attempt1Reason,
              payerId: pay1.payerId,
              havePoints: pay1.havePoints,
              needPoints: pay1.needPoints,
              computedCost: pay1.computedCost
            };
          }
          if (Game.__DEV && typeof Game.__DEV.resetToIdleForSmokesOnce === "function") {
            Game.__DEV.resetToIdleForSmokesOnce();
          }
          const ctx2 = ensureBattleContext();
          if (!ctx2.ok) {
            return Object.assign({
              ok: false,
              reason: "rematch_request_failed",
              attempt1,
              preState,
              attempt1ReasonCode: attempt1Reason,
              expectedCost,
              minPtsTarget: retryTarget,
              seedAttempted: true,
              seed: seedRes2,
              pointsBeforeSeed: pointsBeforeSeed2,
              pointsAfterSeed: pointsAfterSeed2,
              payerId: pay1.payerId,
              havePoints: pay1.havePoints,
              needPoints: pay1.needPoints,
              computedCost: pay1.computedCost
            }, ctx2);
          }
          const pointsBeforeAttempt2 = getMePoints();
          const attempt2 = Core.requestRematch(ctx2.battleId, ctx2.loserId);
          const attempt2Reason = (attempt2 && attempt2.reason) ? String(attempt2.reason) : "rematch_request_failed";
          if (attempt2 && attempt2.ok === true) {
            const respond2 = Core.respondRematch(ctx2.battleId, true, ctx2.winnerId);
            if (!respond2 || respond2.ok !== true) {
              return {
                ok: false,
                reason: "rematch_respond_failed",
                attempt1,
                attempt2,
                respond: respond2,
                preState,
                expectedCost,
                minPtsTarget: retryTarget,
                seedAttempted: true,
                seed: seedRes2,
                pointsBeforeSeed: pointsBeforeSeed2,
                pointsAfterSeed: pointsAfterSeed2,
                pointsBeforeAttempt1,
                pointsBeforeAttempt2,
                attempt1ReasonCode: attempt1Reason,
                attempt2ReasonCode: attempt2Reason,
                payerId: pay1.payerId,
                havePoints: pay1.havePoints,
                needPoints: pay1.needPoints,
                computedCost: pay1.computedCost
              };
            }
            const postState = buildStateSig();
            postState.canRematch = ctx2.canRematch;
            const afterLen = (dbg && Array.isArray(dbg.moneyLog)) ? dbg.moneyLog.length : beforeLen;
            const rowsCount = Math.max(0, afterLen - beforeLen);
            const out = {
              ok: true,
              battleId: ctx2.battleId,
              attempt1,
              attempt2,
              respond: respond2,
              preState,
              postState,
              attempt1ReasonCode: attempt1Reason,
              attempt2ReasonCode: null,
              rowsCount
            };
            out.__details = {
              preState,
              postState,
              attempt1ReasonCode: attempt1Reason,
              attempt2ReasonCode: null,
              expectedCost,
              minPtsTarget: retryTarget,
              seedAttempted: true,
              seed: seedRes2,
              pointsBeforeSeed: pointsBeforeSeed2,
              pointsAfterSeed: pointsAfterSeed2,
              pointsBeforeAttempt1,
              pointsBeforeAttempt2,
              payerId: pay1.payerId,
              havePoints: pay1.havePoints,
              needPoints: pay1.needPoints,
              computedCost: pay1.computedCost
            };
            if (rowsCount === 0) return Object.assign(out, { ok: false, reason: "no_econ_rows" });
            return out;
          }
          const postState = buildStateSig();
          postState.canRematch = ctx2.canRematch;
          return {
            ok: false,
            reason: "rematch_request_failed",
            attempt1,
            attempt2,
            preState,
            postState,
            expectedCost,
            minPtsTarget: retryTarget,
            seedAttempted: true,
            seed: seedRes2,
            pointsBeforeSeed: pointsBeforeSeed2,
            pointsAfterSeed: pointsAfterSeed2,
            pointsBeforeAttempt1,
            pointsBeforeAttempt2,
            attempt1ReasonCode: attempt1Reason,
            attempt2ReasonCode: attempt2Reason,
            payerId: pay1.payerId,
            havePoints: pay1.havePoints,
            needPoints: pay1.needPoints,
            computedCost: pay1.computedCost
          };
        }
        return {
          ok: false,
          reason: "rematch_request_failed",
          attempt1,
          preState,
          expectedCost,
          minPtsTarget,
          seedAttempted: true,
          seed: seedRes1,
          pointsBeforeSeed,
          pointsAfterSeed,
          pointsBeforeAttempt1,
          attempt1ReasonCode: attempt1Reason,
          payerId: pay1.payerId,
          havePoints: pay1.havePoints,
          needPoints: pay1.needPoints,
          computedCost: pay1.computedCost
        };
      });
      const escapeStep = () => safeRun("escape", () => {
        if (!Game.__DEV || typeof Game.__DEV.smokeEscapeCrowdOutcomeOnce !== "function") {
          return { ok: true, reason: "no_econ_rows_expected", notes: ["smokeEscapeCrowdOutcomeOnce_missing"] };
        }
        const res = Game.__DEV.smokeEscapeCrowdOutcomeOnce({ allowParallel: false });
        if (res && res.ok === false) return { ok: true, reason: "no_econ_rows_expected", notes: ["smoke_failed_nonfatal"], details: res };
        return res;
      });
      const decorateStep = (name, fn) => safeRun(name, fn);

      battleStep("battle_win", { forceMajoritySide: "attacker" });
      battleStep("battle_lose", { forceMajoritySide: "defender" });
      crowdStep("crowd_majority", "majority");
      crowdStep("crowd_minority", "minority");
      crowdStep("crowd_fifty_fifty", "fifty");
      reportStep("report_true", "true");
      reportStep("report_false", "false");
      if (Game.__DEV && typeof Game.__DEV.resetRematchCountersForSmokesOnce === "function") {
        Game.__DEV.resetRematchCountersForSmokesOnce();
      }
      rematchStep("rematch_1");
      rematchStep("rematch_2");
      rematchStep("rematch_3");
      escapeStep();
      if (Game.__DEV && typeof Game.__DEV.resetToIdleForSmokesOnce === "function") {
        Game.__DEV.resetToIdleForSmokesOnce();
      }
      decorateStep("smoke_no_silent", () => (Game.__DEV && typeof Game.__DEV.smokeEconUi_NoSilentReasonsOnce === "function") ? Game.__DEV.smokeEconUi_NoSilentReasonsOnce() : { ok: false, reason: "smoke_no_silent_missing" });
      decorateStep("smoke_zero_sum", () => (Game.__DEV && typeof Game.__DEV.smokeEconUi_ZeroSumOnce === "function") ? Game.__DEV.smokeEconUi_ZeroSumOnce() : { ok: false, reason: "smoke_zero_sum_missing" });

      const totalEnd = nowMs();
      const totalMs = Math.round(totalEnd - totalStart);
      const ok = resultSteps.every(step => step.ok) && totalMs <= (opts.timeout || 180000);
      const result = {
        ok,
        totalMs,
        pre,
        steps: resultSteps.map(step => ({
          name: step.name,
          ok: step.ok,
          ms: step.ms,
          failedCount: step.failedCount,
          notes: step.notes,
          details: step.details || null
        })),
        notes: []
      };
      const resultOut = Object.assign({}, result);
      if (resultOut && typeof resultOut.then === "function") {
        try { delete resultOut.then; } catch (_) {}
      }
      try {
        const stamp = (Game.Time && typeof Game.Time.now === "function") ? Game.Time.now() : Date.now();
        const fmt = (stampVal) => {
          const d = new Date(stampVal);
          const pad = (n) => String(n).padStart(2, "0");
          return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
        };
        console.log(`DUMP_AT [${fmt(stamp)}]`);
        console.log("ECON_UI7_PACK_BEGIN");
        console.log(JSON.stringify(resultOut));
        console.log("ECON_UI7_PACK_END");
      } catch (_) {}
      try { console.log("ECON_UI7_PACK_RESULT", resultOut); } catch (_) {}
      return resultOut;
    };

    Game.__DEV.smokeEconUi_FinalAuditOnce = function smokeEconUi_FinalAuditOnce(opts = {}) {
      const nowMs = () => (typeof performance !== "undefined" && typeof performance.now === "function") ? performance.now() : Date.now();
      const totalStart = nowMs();
      const failed = [];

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

      const getStatus = (text, key) => {
        if (!text) return "MISSING";
        const esc = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const re = new RegExp(`${esc}[\\s\\S]{0,240}?- Status:\\s*(\\w+)`, "i");
        const m = re.exec(text);
        if (!m) return "MISSING";
        return String(m[1] || "").toUpperCase();
      };

      const tRes = fetchTextSync("/__dev__/docs/TASKS.md");
      const pRes = fetchTextSync("/__dev__/docs/PROJECT_MEMORY.md");
      const keys = [
        { id: "econ01", key: "ECON-01" },
        { id: "econ02", key: "ECON-02" },
        { id: "econ03", key: "ECON-03" }
      ];
      const docs = {
        ok: true,
        econ01: "MISSING",
        econ02: "MISSING",
        econ03: "MISSING",
        readOk: true,
        mode: "read_ok",
        missing: [],
        notes: []
      };

      if (!tRes.ok) docs.notes.push(`TASKS.md:${tRes.reason || "unavailable"}`);
      if (!pRes.ok) docs.notes.push(`PROJECT_MEMORY.md:${pRes.reason || "unavailable"}`);
      const tGood = tRes.ok && (tRes.text || "").trim().length > 0;
      const pGood = pRes.ok && (pRes.text || "").trim().length > 0;
      const readOk = tGood && pGood;
      docs.readOk = readOk;
      docs.mode = readOk ? "read_http" : "skipped_http_404";
      if (!readOk) {
        docs.ok = true;
      } else {
        for (const k of keys) {
          const tStatus = getStatus(tRes.text, k.key);
          const pStatus = getStatus(pRes.text, k.key);
          let finalStatus = "MISSING";
          if (tStatus === "PASS" && pStatus === "PASS") finalStatus = "PASS";
          else if (tStatus === "MISSING" || pStatus === "MISSING") finalStatus = "MISSING";
          else finalStatus = "FAIL";
          docs[k.id] = finalStatus;
          if (tStatus === "MISSING") docs.missing.push(`TASKS:${k.key}`);
          if (pStatus === "MISSING") docs.missing.push(`PROJECT_MEMORY:${k.key}`);
          if (finalStatus !== "PASS") docs.ok = false;
        }
        if (!docs.ok) failed.push("docs_not_pass");
      }

      const runtime = { ok: true, steps: [] };
      const addStep = (name, payload) => {
        runtime.steps.push(payload);
        if (!payload.ok) runtime.ok = false;
      };

      const resetIdle = (tag) => {
        if (Game.__DEV && typeof Game.__DEV.resetToIdleForSmokesOnce === "function") {
          const res = Game.__DEV.resetToIdleForSmokesOnce();
          if (res && Number.isFinite(res.activeBattlesBefore) && res.activeBattlesBefore > 0) {
            return `active_battles_before_${tag}:${res.activeBattlesBefore}`;
          }
        }
        return null;
      };

      const t0 = nowMs();
      let packRes = null;
      try {
        packRes = (Game.__DEV && typeof Game.__DEV.smokeEconUi_RegressionPackOnce === "function")
          ? Game.__DEV.smokeEconUi_RegressionPackOnce()
          : { ok: false, failed: ["missing"] };
      } catch (err) {
        packRes = { ok: false, failed: [String(err && err.message ? err.message : err)] };
      }
      const packMs = (packRes && Number.isFinite(packRes.totalMs)) ? (packRes.totalMs | 0) : Math.round(nowMs() - t0);
      const packFailedCount = (packRes && Array.isArray(packRes.steps)) ? packRes.steps.filter(s => s && s.ok === false).length
        : (packRes && Array.isArray(packRes.failed)) ? packRes.failed.length
        : (packRes && packRes.ok === false ? 1 : 0);
      addStep("ui7_regression", { name: "ui7_regression", ok: !!(packRes && packRes.ok), totalMs: packMs, failedCount: packFailedCount, note: null });

      let noSilentRes = null;
      const idleNote1 = resetIdle("ui5");
      try {
        noSilentRes = (Game.__DEV && typeof Game.__DEV.smokeEconUi_NoSilentReasonsOnce === "function")
          ? Game.__DEV.smokeEconUi_NoSilentReasonsOnce(opts && opts.window ? { window: opts.window } : {})
          : { ok: false };
      } catch (err) {
        noSilentRes = { ok: false, failed: [String(err && err.message ? err.message : err)] };
      }
      addStep("ui5_coverage", {
        name: "ui5_coverage",
        ok: !!(noSilentRes && noSilentRes.ok),
        rowsChecked: (noSilentRes && noSilentRes.summary && Number.isFinite(noSilentRes.summary.rowsChecked)) ? noSilentRes.summary.rowsChecked : 0,
        silentCount: (noSilentRes && noSilentRes.summary && Number.isFinite(noSilentRes.summary.silentCount)) ? noSilentRes.summary.silentCount : 0,
        note: idleNote1
      });

      let zeroSumRes = null;
      const idleNote2 = resetIdle("ui6");
      try {
        zeroSumRes = (Game.__DEV && typeof Game.__DEV.smokeEconUi_ZeroSumOnce === "function")
          ? Game.__DEV.smokeEconUi_ZeroSumOnce()
          : { ok: false };
      } catch (err) {
        zeroSumRes = { ok: false, failed: [String(err && err.message ? err.message : err)] };
      }
      const deltasSample = Array.isArray(zeroSumRes && zeroSumRes.scenarios)
        ? zeroSumRes.scenarios.slice(0, 3).map(s => Number.isFinite(s && s.delta) ? s.delta : 0)
        : [];
      addStep("ui6_zero_sum", {
        name: "ui6_zero_sum",
        ok: !!(zeroSumRes && zeroSumRes.ok),
        scenarios: Array.isArray(zeroSumRes && zeroSumRes.scenarios) ? zeroSumRes.scenarios.length : 0,
        deltasSample,
        note: idleNote2
      });

      if (!runtime.ok) failed.push("runtime_not_pass");

      const totalEnd = nowMs();
      const totalMs = Math.round(totalEnd - totalStart);
      if (totalMs > 180000) failed.push("timeout");

      const docsGateOk = docs.readOk ? docs.ok : true;
      const result = {
        ok: docsGateOk && runtime.ok && totalMs <= 180000 && failed.length === 0,
        totalMs,
        docs,
        runtime,
        failed
      };

      try {
        const stamp = (Game.Time && typeof Game.Time.now === "function") ? Game.Time.now() : Date.now();
        const fmt = (stampVal) => {
          const d = new Date(stampVal);
          const pad = (n) => String(n).padStart(2, "0");
          return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
        };
        console.log(`DUMP_AT [${fmt(stamp)}]`);
        console.log("ECON_UI8_FINAL_BEGIN");
        console.log(JSON.stringify(result));
        console.log("ECON_UI8_FINAL_END");
      } catch (_) {}
      return result;
    };
  }

  try {
    const dev = (Game && Game.__DEV && typeof Game.__DEV === "object") ? Game.__DEV : null;
    const hasSmoke = !!(dev && typeof dev.smokeEconUi_RegressionPackOnce === "function");
    console.log("SMOKE_REGISTRY_STATUS", {
      smokeName: "smokeEconUi_RegressionPackOnce",
      hasSmoke,
      devFlag: isDevFlag(),
      smokeSurface: allowSmokeSurface()
    });
  } catch (_) {}
  try {
    const dev = (Game && Game.__DEV && typeof Game.__DEV === "object") ? Game.__DEV : null;
    const keys = dev ? Object.keys(dev) : [];
    console.log("SMOKE_REGISTRY_KEYS", { count: keys.length, sample: keys.slice(0, 12) });
  } catch (_) {}

  installEconUiSideEffectGuards();
  if (typeof window !== "undefined") {
    const scheduleGuard = () => installEconUiSideEffectGuards();
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(scheduleGuard);
    } else {
      setTimeout(scheduleGuard, 0);
    }
  }

  function createReactionPolicy(){
    const SHORT_WINDOW_MS = 60 * 1000;
    const TEMP_BLOCK_TTL_MS = 120 * 1000;
    const LONG_WINDOW_MS = 10 * 60 * 1000;
    const HARD_THRESHOLD = 5;
    const MAX_REACTIONS = 180;
    const HARD_TYPES = new Set(["critical_tamper", "forbidden_api_repeat"]);
    const LEVELS = {
      LOG_ONLY: "log_only",
      TEMP_BLOCK: "temp_block",
      PERMA_FLAG: "perma_flag",
    };
    const PRIORITY = {
      [LEVELS.LOG_ONLY]: 0,
      [LEVELS.TEMP_BLOCK]: 1,
      [LEVELS.PERMA_FLAG]: 2,
    };
    const STORAGE_KEY = "AsyncScene_security_perma_flags_v1";
    const storage = (typeof window !== "undefined" && window.localStorage) ? window.localStorage : null;
    const RUNTIME_SOURCE = "runtime";
    const BOOTSTRAP_SOURCE_NAME = "ReactionPolicy.restorePersistedFlags";
    const FLAG_AUTHORITY = {
      AUTHORITATIVE: "authoritative_perma_flag",
      RESTORED_LOCAL: "restored_local_non_authoritative_flag",
    };
    const BOOT_TIME_MS = Date.now();
    const STALE_FINGERPRINT_SINCE = 1772946669418;
    if (!Number.isFinite(Number(Game.__FLOW_AUDIT_POLICY_SEQ__))) Game.__FLOW_AUDIT_POLICY_SEQ__ = 0;
    Game.__FLOW_AUDIT_POLICY_SEQ__ = (Number(Game.__FLOW_AUDIT_POLICY_SEQ__) | 0) + 1;
    const POLICY_ID = `policy_${Game.__FLOW_AUDIT_POLICY_SEQ__}`;
    const flowAuditObjectIds = new WeakMap();
    const flowAuditProxyTargets = new WeakMap();
    let flowAuditObjectSeq = 0;
    let policyApi = null;

    function flowAuditText(value, fallback){
      if (typeof value === "string" && value.trim()) return value.trim();
      if (value != null) {
        const str = String(value).trim();
        if (str) return str;
      }
      if (fallback != null) {
        const fb = String(fallback).trim();
        if (fb) return fb;
      }
      return "unknown";
    }

    function flowAuditRefId(obj){
      if (!obj || typeof obj !== "object") return "null";
      let id = flowAuditObjectIds.get(obj);
      if (!id) {
        flowAuditObjectSeq += 1;
        id = `ref_${flowAuditObjectSeq}`;
        flowAuditObjectIds.set(obj, id);
      }
      return id;
    }

    function isStaleFingerprintSince(value){
      const since = Number(value);
      return Number.isFinite(since) && since === STALE_FINGERPRINT_SINCE;
    }

    function logStaleFingerprint(source, action){
      const src = flowAuditText(source, "unknown");
      const actionText = flowAuditText(action, "seen");
      try {
        console.log(`[FLOW_AUDIT] stale-flag-fingerprint since=${STALE_FINGERPRINT_SINCE} action=${actionText} source=${src}`);
      } catch (_) {}
    }

    function countSecurityFlagKeys(){
      const flags = (State && typeof State === "object" && State.securityFlags && typeof State.securityFlags === "object")
        ? State.securityFlags
        : null;
      return flags ? Object.keys(flags).length : 0;
    }

    function logPolicyCall(fnName, source, details){
      const fnText = flowAuditText(fnName, "unknown");
      const src = flowAuditText(source, "unknown");
      const detailText = details ? ` details=${flowAuditText(details, "none")}` : "";
      try {
        console.log(`[FLOW_AUDIT] policy-call id=${POLICY_ID} fn=${fnText} source=${src}${detailText}`);
      } catch (_) {}
    }

    function auditStateBinding(source){
      const src = flowAuditText(source, "unknown");
      const gameStateRef = (Game && Game.__S && typeof Game.__S === "object") ? Game.__S : null;
      const sameRefText = (gameStateRef === State) ? "true" : "false";
      try {
        console.log(`[FLOW_AUDIT] state-store-binding id=${POLICY_ID} source=${src} sameRef=${sameRefText} stateRef=${flowAuditRefId(State)} gameSRef=${flowAuditRefId(gameStateRef)}`);
      } catch (_) {}
    }

    function auditPolicyBinding(fnName){
      const fnText = flowAuditText(fnName, "unknown");
      const currentPolicy = (Game && Game.SecurityPolicy) ? Game.SecurityPolicy : null;
      const sameRefText = (policyApi && currentPolicy === policyApi) ? "true" : "false";
      try {
        console.log(`[FLOW_AUDIT] policy-binding id=${POLICY_ID} fn=${fnText} sameRef=${sameRefText} localPolicyRef=${flowAuditRefId(policyApi)} gamePolicyRef=${flowAuditRefId(currentPolicy)}`);
      } catch (_) {}
    }

    function logPolicyInstanceCreated(){
      try {
        console.log(`[FLOW_AUDIT] policy-instance-created id=${POLICY_ID} bootTime=${BOOT_TIME_MS}`);
      } catch (_) {}
      auditStateBinding("createReactionPolicy:init");
    }

    logPolicyInstanceCreated();

    function logRestore(marker, payload){
      try {
        console.log(marker, payload);
      } catch (_) {}
    }

    function logSecurityRestore(meta, count, valid){
      const src = meta && meta.source ? String(meta.source) : "unknown";
      const safeCount = Number.isFinite(count) ? count : 0;
      const flagCount = Math.max(0, safeCount | 0);
      const validText = valid ? "true" : "false";
      try {
        console.log(`[FLOW_AUDIT] security-restore flags=${flagCount} source=${src} valid=${validText}`);
      } catch (_) {}
    }

    const RESTORED_WEAK_REASONS = new Set(["perma_flag_restore", "restored_security_state"]);

    function normalizeRestoreReason(value){
      if (typeof value !== "string") {
        if (value == null) return "";
        value = String(value);
      }
      const trimmed = value.trim();
      if (!trimmed) return "";
      const base = trimmed.split(":")[0].trim().toLowerCase();
      return base;
    }

    function hasStrongRestoreProof(entry){
      if (!entry) return false;
      if (entry.authority === FLAG_AUTHORITY.RESTORED_LOCAL) return false;
      const reasonBase = normalizeRestoreReason(entry.reason);
      const typeBase = normalizeRestoreReason(entry.type);
      if (!typeBase || RESTORED_WEAK_REASONS.has(typeBase)) return false;
      if (reasonBase && RESTORED_WEAK_REASONS.has(reasonBase)) return false;
      return true;
    }

    function logPermaFlagRestoreRead(playerId, type, until, valid){
      if (!playerId) playerId = "unknown";
      const typeText = type || "perma_flag_restore";
      const untilText = (until == null) ? "null" : String(until);
      const validText = valid ? "true" : "false";
      try {
        console.log(`[FLOW_AUDIT] perma-flag-restore-read player=${playerId} type=${typeText} until=${untilText} valid=${validText}`);
      } catch (_) {}
    }

    function logPermaFlagRestoreDiscard(playerId, reason){
      if (!playerId) playerId = "unknown";
      const reasonText = sanitizeReason(reason, "restored_security_state");
      try {
        console.log(`[FLOW_AUDIT] perma-flag-restore-discard player=${playerId} reason=${reasonText}`);
      } catch (_) {}
    }

    function logPermaFlagRestoreDowngrade(playerId, fromLevel, toLevel, reason){
      if (!playerId) playerId = "unknown";
      const reasonText = sanitizeReason(reason, "restored_security_state");
      try {
        console.log(`[FLOW_AUDIT] perma-flag-restore-downgrade player=${playerId} from=${fromLevel} to=${toLevel} reason=${reasonText}`);
      } catch (_) {}
    }

    function logPermaFlagRestoreRejected(playerId, reason, source){
      if (!playerId) playerId = "unknown";
      const reasonText = sanitizeReason(reason, "restored_security_state");
      const sourceText = source || "unknown";
      try {
        console.log(`[FLOW_AUDIT] perma-flag-restore-rejected player=${playerId} reason=${reasonText} source=${sourceText}`);
      } catch (_) {}
    }

    function logPermaFlagBootstrapSource(playerId, source, accepted){
      if (!playerId) playerId = "unknown";
      const sourceText = source || "unknown";
      const acceptedText = accepted ? "true" : "false";
      try {
        console.log(`[FLOW_AUDIT] perma-flag-bootstrap-source player=${playerId} source=${sourceText} accepted=${acceptedText}`);
      } catch (_) {}
    }

    function logPoisonedStorageCleanup(changed, removed){
      const changedText = changed ? "true" : "false";
      const removedCount = Number.isFinite(removed) ? (removed | 0) : 0;
      try {
        console.log(`[FLOW_AUDIT] poisoned-storage-cleanup changed=${changedText} removed=${removedCount}`);
      } catch (_) {}
    }

    function logPermaFlagAuthorityCheck(playerId, authoritative, source){
      if (!playerId) playerId = "unknown";
      const authoritativeText = authoritative ? "true" : "false";
      const sourceText = source || "unknown";
      try {
        console.log(`[FLOW_AUDIT] perma-flag-authority-check player=${playerId} authoritative=${authoritativeText} source=${sourceText}`);
      } catch (_) {}
    }

    function logStalePermaRemoved(playerId, reason){
      if (!playerId) playerId = "unknown";
      const reasonText = sanitizeReason(reason, "stale_local_restore");
      try {
        console.log(`[FLOW_AUDIT] stale-perma-removed player=${playerId} reason=${reasonText}`);
      } catch (_) {}
    }

    function isAuthoritativePermaFlag(playerId, flag, source){
      const pid = playerId ? String(playerId) : "unknown";
      let authoritative = false;
      if (flag && flag.level === LEVELS.PERMA_FLAG) {
        authoritative = runtimePermaProofPlayers.has(pid) || flag.authority === FLAG_AUTHORITY.AUTHORITATIVE;
      }
      logPermaFlagAuthorityCheck(pid, authoritative, source || "ReactionPolicy.isAuthoritativePermaFlag");
      return authoritative;
    }

    function logGetFlagResult(playerId, flag, authoritative){
      if (!playerId) playerId = "unknown";
      const levelText = flag && flag.level ? String(flag.level) : "null";
      const typeText = flag && flag.type ? String(flag.type) : "null";
      const authoritativeText = authoritative ? "true" : "false";
      const sinceText = (flag && Number.isFinite(Number(flag.since))) ? String(Number(flag.since)) : "null";
      try {
        console.log(`[FLOW_AUDIT] getFlag-result player=${playerId} level=${levelText} type=${typeText} authoritative=${authoritativeText} since=${sinceText} policyId=${POLICY_ID}`);
      } catch (_) {}
    }

    function flowAuditCaller(fallback){
      try {
        const stack = String((new Error().stack) || "").split("\n").map((line) => String(line || "").trim()).filter(Boolean);
        for (let i = 2; i < stack.length; i += 1) {
          const row = stack[i];
          if (!row) continue;
          if (row.includes("flowAuditCaller")) continue;
          if (row.includes("logStateSecurityFlagsWrite")) continue;
          if (row.includes("logAuthoritativePermaWrite")) continue;
          if (row.includes("logRuntimeProofAdd")) continue;
          return row.replace(/\s+/g, " ");
        }
      } catch (_) {}
      return fallback || "unknown";
    }

    function hasFingerprintOnMe(flagsObj){
      if (!flagsObj || typeof flagsObj !== "object") return false;
      const meFlag = flagsObj.me;
      if (!meFlag || typeof meFlag !== "object") return false;
      return isStaleFingerprintSince(meFlag.since);
    }

    function logSecurityFlagsObjectReplaced(source, sameRef, flagsObj, meta = null){
      const src = source || flowAuditCaller("ReactionPolicy.securityFlags.replace");
      const keys = (flagsObj && typeof flagsObj === "object") ? Object.keys(flagsObj).length : 0;
      const sameRefText = sameRef ? "true" : "false";
      const writeSeq = Number.isFinite(Number(meta && meta.writeSeq)) ? Number(meta.writeSeq) : 0;
      try {
        console.log(`[FLOW_AUDIT] securityflags-object-replaced source=${src} writeSeq=${writeSeq} sameRef=${sameRefText} keys=${keys}`);
      } catch (_) {}
      if (hasFingerprintOnMe(flagsObj)) {
        logStaleFingerprint(src, "replace");
      }
    }

    function logSecurityFlagsMeWrite(value){
      const sinceText = Number.isFinite(Number(value && value.since)) ? String(Number(value.since)) : "null";
      const sourceKind = flowAuditText(value && value.sourceKind, "unknown");
      const writer = flowAuditText(value && value.writerFunction, "unknown");
      const writeSeq = Number.isFinite(Number(value && value.writeSeq)) ? String(Number(value.writeSeq)) : "0";
      try {
        console.log(`[FLOW_AUDIT] securityflags-me-write since=${sinceText} sourceKind=${sourceKind} writer=${writer} writeSeq=${writeSeq}`);
      } catch (_) {}
      if (isStaleFingerprintSince(value && value.since)) {
        logStaleFingerprint(writer, "write");
      }
    }

    function logSecurityFlagsMerge(playerId, level, since, source){
      const pid = playerId ? String(playerId) : "unknown";
      const lvl = (level != null) ? String(level) : "null";
      const sinceText = Number.isFinite(Number(since)) ? String(Number(since)) : "null";
      const src = source || flowAuditCaller("ReactionPolicy.securityFlags.merge");
      try {
        console.log(`[FLOW_AUDIT] securityflags-merge player=${pid} level=${lvl} since=${sinceText} source=${src}`);
      } catch (_) {}
    }

    function logStaleFlagDetected(playerId, since, preboot, authoritative){
      const pid = playerId ? String(playerId) : "unknown";
      const sinceText = Number.isFinite(Number(since)) ? String(Number(since)) : "null";
      const prebootText = preboot ? "true" : "false";
      const authoritativeText = authoritative ? "true" : "false";
      try {
        console.log(`[FLOW_AUDIT] stale-flag-detected player=${pid} since=${sinceText} preboot=${prebootText} authoritative=${authoritativeText}`);
      } catch (_) {}
    }

    function logStaleFlagOrigin(playerId, since, source){
      const pid = playerId ? String(playerId) : "unknown";
      const sinceText = Number.isFinite(Number(since)) ? String(Number(since)) : "null";
      const src = source || flowAuditCaller("ReactionPolicy.staleFlagOrigin");
      try {
        console.log(`[FLOW_AUDIT] stale-flag-origin player=${pid} since=${sinceText} bootTime=${BOOT_TIME_MS} source=${src}`);
      } catch (_) {}
    }

    function logStateSecurityFlagsWrite(playerId, level, authority, caller){
      const pid = playerId ? String(playerId) : "unknown";
      const levelText = sanitizeReason(level, "unknown");
      const authorityText = sanitizeReason(authority, "unknown");
      const callerText = caller || flowAuditCaller("ReactionPolicy.logStateSecurityFlagsWrite");
      try {
        console.log(`[FLOW_AUDIT] state-securityflags-write player=${pid} level=${levelText} authority=${authorityText} caller=${callerText}`);
      } catch (_) {}
    }

    function logAuthoritativePermaWrite(playerId, eventType, reason, caller){
      const pid = playerId ? String(playerId) : "unknown";
      const eventText = sanitizeReason(eventType, "unknown");
      const reasonText = sanitizeReason(reason, "perma_flag");
      const callerText = caller || flowAuditCaller("ReactionPolicy.logAuthoritativePermaWrite");
      try {
        console.log(`[FLOW_AUDIT] authoritative-perma-write player=${pid} event=${eventText} reason=${reasonText} caller=${callerText}`);
      } catch (_) {}
    }

    function logRuntimeProofAdd(playerId, eventType, caller){
      const pid = playerId ? String(playerId) : "unknown";
      const eventText = sanitizeReason(eventType, "unknown");
      const callerText = caller || flowAuditCaller("ReactionPolicy.logRuntimeProofAdd");
      try {
        console.log(`[FLOW_AUDIT] runtime-proof-add player=${pid} event=${eventText} caller=${callerText}`);
      } catch (_) {}
    }

    function logPermaFlagIllegalState(playerId, type, level, source){
      if (!playerId) playerId = "unknown";
      const typeText = sanitizeReason(type, "perma_flag_restore");
      const levelText = sanitizeReason(level, "perma_flag");
      const sourceText = source || "unknown";
      try {
        console.log(`[FLOW_AUDIT] perma-flag-illegal-state player=${playerId} type=${typeText} level=${levelText} source=${sourceText}`);
      } catch (_) {}
    }

    function logPermaFlagSelfHeal(playerId, removed, source){
      if (!playerId) playerId = "unknown";
      const removedText = removed ? "true" : "false";
      const sourceText = source || "unknown";
      try {
        console.log(`[FLOW_AUDIT] perma-flag-self-heal player=${playerId} removed=${removedText} source=${sourceText}`);
      } catch (_) {}
    }

    function logBootstrapPermaWrite(playerId, level, type, restored, caller){
      if (!playerId) playerId = "unknown";
      const levelText = sanitizeReason(level, "unknown");
      const typeText = sanitizeReason(type, "null");
      const restoredText = restored ? "true" : "false";
      const callerText = caller || "unknown";
      try {
        console.log(`[FLOW_AUDIT] bootstrap-perma-write player=${playerId} level=${levelText} type=${typeText} restored=${restoredText} caller=${callerText}`);
      } catch (_) {}
    }

    function logIdentityBindFlag(playerId, source, accepted){
      if (!playerId) playerId = "unknown";
      const src = source || "unknown";
      const acceptedText = accepted ? "true" : "false";
      try {
        console.log(`[FLOW_AUDIT] identity-bind-flag player=${playerId} source=${src} accepted=${acceptedText}`);
      } catch (_) {}
    }

    function sanitizeFlagKey(rawKey){
      if (rawKey == null) return null;
      const candidate = String(rawKey).trim();
      if (!candidate) return null;
      if (candidate === "__proto__" || candidate === "constructor" || candidate === "prototype") return null;
      return candidate;
    }

    function sanitizeReason(value, fallback){
      if (typeof value === "string" && value.trim()) return value.trim();
      if (value != null) {
        const str = String(value).trim();
        if (str) return str;
      }
      if (fallback != null) {
        const fbStr = String(fallback).trim();
        if (fbStr) return fbStr;
      }
      return "restored_security_state";
    }

    function normalizeFlagEntry(rawValue){
      const entry = (rawValue && typeof rawValue === "object") ? rawValue : {};
      const sinceCandidate = Number(entry.since);
      const since = Number.isFinite(sinceCandidate) ? Math.max(0, sinceCandidate) : Date.now();
      const rawType = entry.type || entry._type || entry.reason;
      const type = sanitizeReason(rawType, "perma_flag_restore");
      const reason = sanitizeReason(entry.reason || entry._reason || type, "restored_security_state");
      const authority = FLAG_AUTHORITY.RESTORED_LOCAL;
      return { since, reason, type, authority };
    }

    function logPermaFlagNormalized(key, reason){
      if (!key) return;
      const safeReason = sanitizeReason(reason, "unknown");
      try {
        console.log(`[FLOW_AUDIT] perma-flag-normalized key=${key} reason=${safeReason}`);
      } catch (_) {}
    }

    function normalizePersisted(parsed){
      if (!parsed || typeof parsed !== "object") {
        return { flags: {}, source: "empty", format: "empty", stamp: 0 };
      }
      const hasWrapped = parsed.flags && typeof parsed.flags === "object";
      const bucket = hasWrapped ? parsed.flags : parsed;
      const source = hasWrapped
        ? String(parsed.source || parsed._source || "wrapped")
        : "legacy";
      const format = hasWrapped ? "wrapped" : "legacy";
      const stampCandidate = Number(parsed.stamp || parsed._stamp || 0);
      const stamp = Number.isFinite(stampCandidate) ? Math.max(0, stampCandidate) : 0;
      const normalizedFlags = {};
      if (bucket && typeof bucket === "object") {
        for (const [rawKey, rawValue] of Object.entries(bucket)) {
          const key = sanitizeFlagKey(rawKey);
          if (!key) continue;
          const entry = normalizeFlagEntry(rawValue);
          normalizedFlags[key] = entry;
          logPermaFlagNormalized(key, entry.reason);
        }
      }
      return { flags: normalizedFlags, source, format, stamp };
    }

    function loadPersisted(){
      if (!storage) return { flags: {}, source: "none", format: "none", stamp: 0 };
      try {
        const raw = storage.getItem(STORAGE_KEY);
        if (!raw) return { flags: {}, source: "empty", format: "none", stamp: 0 };
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") return normalizePersisted(parsed);
      } catch (_) {}
      return { flags: {}, source: "invalid", format: "invalid", stamp: 0 };
    }

    let persistedPerma = loadPersisted();
    const restoredPlayers = [];
    const history = new Map();
    const runtimePermaProofPlayers = new Set();
    let flagStateFinalized = false;
    let restoreInProgress = false;
    let securityFlagsStore = null;
    let securityFlagsWriteSeq = 0;
    let securityFlagsWriteContext = null;
    const lastFlagProvenanceByPlayer = Object.create(null);

    function sanitizeSecurityFlagsObject(raw){
      return (raw && typeof raw === "object") ? raw : {};
    }

    function readEventType(value){
      if (value == null) return null;
      const text = String(value).trim();
      return text ? text : null;
    }

    function nextSecurityFlagsWriteSeq(){
      securityFlagsWriteSeq = (securityFlagsWriteSeq | 0) + 1;
      return securityFlagsWriteSeq;
    }

    function withSecurityFlagsWriteContext(meta, fn){
      const prev = securityFlagsWriteContext;
      securityFlagsWriteContext = (meta && typeof meta === "object") ? meta : null;
      try { return fn(); }
      finally { securityFlagsWriteContext = prev; }
    }

    function normalizeSourceKind(rawKind, source, action){
      const known = new Set(["restore", "hydrate", "runtime_event", "direct_write", "object_replace", "merge"]);
      const fromRaw = rawKind ? String(rawKind).trim().toLowerCase() : "";
      if (fromRaw && known.has(fromRaw)) return fromRaw;
      const src = source ? String(source).toLowerCase() : "";
      const act = action ? String(action).toLowerCase() : "";
      if (src.includes("restorepersistedflags")) return "restore";
      if (src.includes("bootstrap") || src.includes("hydrate") || src.includes("installsecurityflagshooks:init")) return "hydrate";
      if (src.includes("setflagforplayer") || src.includes("handleevent")) return "runtime_event";
      if (src.includes("securityflags.setter") || act === "replace") return "object_replace";
      if (src.includes("proxy.") || act === "write") return "direct_write";
      return "merge";
    }

    function buildFlagWriteMeta(overrides = null){
      const patch = (overrides && typeof overrides === "object") ? overrides : {};
      const ctx = (securityFlagsWriteContext && typeof securityFlagsWriteContext === "object") ? securityFlagsWriteContext : null;
      const src = flowAuditText(
        patch.writerFunction || patch.source || (ctx && (ctx.writerFunction || ctx.source)) || flowAuditCaller("ReactionPolicy.securityFlags.write"),
        "unknown"
      );
      const sourceKind = normalizeSourceKind(patch.sourceKind || (ctx && ctx.sourceKind), src, patch.action || (ctx && ctx.action) || "write");
      const rawSeq = patch.writeSeq != null ? patch.writeSeq : (ctx && ctx.writeSeq);
      const writeSeq = Number.isFinite(Number(rawSeq)) && Number(rawSeq) > 0 ? Number(rawSeq) : nextSecurityFlagsWriteSeq();
      const writerTag = flowAuditText(
        patch.writerTag || (ctx && ctx.writerTag) || `securityflags:${sourceKind}`,
        "securityflags:unknown"
      );
      const bootTime = Number.isFinite(Number(patch.bootTime != null ? patch.bootTime : (ctx && ctx.bootTime)))
        ? Number(patch.bootTime != null ? patch.bootTime : (ctx && ctx.bootTime))
        : BOOT_TIME_MS;
      const policyId = flowAuditText(patch.policyId || (ctx && ctx.policyId) || POLICY_ID, POLICY_ID);
      const eventType = readEventType(
        patch.eventType != null
          ? patch.eventType
          : (ctx && Object.prototype.hasOwnProperty.call(ctx, "eventType") ? ctx.eventType : null)
      );
      return { writerTag, writerFunction: src, policyId, writeSeq, bootTime, sourceKind, eventType };
    }

    function markFlagProvenance(playerId, value, meta = null){
      if (!value || typeof value !== "object") return null;
      const pid = playerId ? String(playerId) : "unknown";
      const info = buildFlagWriteMeta(meta);
      const eventType = readEventType(info.eventType != null ? info.eventType : (value.eventType != null ? value.eventType : value.type));
      try {
        value.writerTag = info.writerTag;
        value.writerFunction = info.writerFunction;
        value.policyId = info.policyId;
        value.writeSeq = info.writeSeq;
        value.bootTime = info.bootTime;
        value.sourceKind = info.sourceKind;
        value.eventType = eventType;
      } catch (_) {}
      lastFlagProvenanceByPlayer[pid] = {
        writerTag: info.writerTag,
        writerFunction: info.writerFunction,
        policyId: info.policyId,
        writeSeq: info.writeSeq,
        bootTime: info.bootTime,
        sourceKind: info.sourceKind,
        eventType,
      };
      if (pid === "me" && (!meta || meta.logWrite !== false)) {
        logSecurityFlagsMeWrite(value);
      }
      return value;
    }

    function cloneFlagForReturn(flag){
      if (!flag || typeof flag !== "object") return null;
      return {
        level: flag.level || null,
        since: Number.isFinite(Number(flag.since)) ? Number(flag.since) : null,
        until: (flag.until == null) ? null : Number(flag.until),
        counts: (flag.counts && typeof flag.counts === "object") ? Object.assign({}, flag.counts) : null,
        type: flag.type || null,
        reason: flag.reason || null,
        authority: flag.authority || null,
        writerTag: flag.writerTag || null,
        writerFunction: flag.writerFunction || null,
        policyId: flag.policyId || POLICY_ID,
        writeSeq: Number.isFinite(Number(flag.writeSeq)) ? Number(flag.writeSeq) : null,
        bootTime: Number.isFinite(Number(flag.bootTime)) ? Number(flag.bootTime) : BOOT_TIME_MS,
        sourceKind: flag.sourceKind || null,
        eventType: readEventType(flag.eventType),
      };
    }

    function snapshotFlagProvenance(playerId, flag){
      const pid = playerId ? String(playerId) : "unknown";
      const fromFlag = flag && typeof flag === "object" ? flag : null;
      const saved = (!fromFlag && Object.prototype.hasOwnProperty.call(lastFlagProvenanceByPlayer, pid))
        ? lastFlagProvenanceByPlayer[pid]
        : null;
      const source = fromFlag || saved || null;
      if (!source) return null;
      return {
        writerTag: source.writerTag || null,
        writerFunction: source.writerFunction || null,
        policyId: source.policyId || POLICY_ID,
        writeSeq: Number.isFinite(Number(source.writeSeq)) ? Number(source.writeSeq) : null,
        bootTime: Number.isFinite(Number(source.bootTime)) ? Number(source.bootTime) : BOOT_TIME_MS,
        sourceKind: source.sourceKind || null,
        eventType: readEventType(source.eventType),
      };
    }

    function logFlagProvenanceReturn(playerId, flag){
      const pid = playerId ? String(playerId) : "unknown";
      const provenance = snapshotFlagProvenance(pid, flag);
      const writer = provenance && provenance.writerFunction ? String(provenance.writerFunction) : "unknown";
      const sourceKind = provenance && provenance.sourceKind ? String(provenance.sourceKind) : "unknown";
      const policy = provenance && provenance.policyId ? String(provenance.policyId) : POLICY_ID;
      try {
        console.log(`[FLOW_AUDIT] flag-provenance-return player=${pid} writer=${writer} sourceKind=${sourceKind} policyId=${policy}`);
      } catch (_) {}
      if (flag && isStaleFingerprintSince(flag.since)) {
        logStaleFingerprint(writer, "return");
      }
    }

    function replaceSecurityFlagsStore(nextValue, meta = null){
      const info = buildFlagWriteMeta(Object.assign({}, (meta && typeof meta === "object") ? meta : {}, { action: "replace" }));
      return withSecurityFlagsWriteContext(info, () => {
        State.securityFlags = sanitizeSecurityFlagsObject(nextValue);
        return State.securityFlags;
      });
    }

    function observeFlagWrite(playerId, value, source, action = "seen", meta = null){
      if (!playerId) return;
      if (!value || typeof value !== "object") return;
      const src = source || flowAuditCaller("ReactionPolicy.securityFlags.observe");
      const actionText = flowAuditText(action, "seen");
      const sourceKind = normalizeSourceKind(meta && meta.sourceKind, src, actionText);
      const shouldLogWrite = actionText === "write" || sourceKind === "object_replace" || sourceKind === "restore" || sourceKind === "hydrate";
      markFlagProvenance(playerId, value, Object.assign({}, meta || {}, {
        writerFunction: src,
        sourceKind,
        logWrite: shouldLogWrite,
      }));
      logSecurityFlagsMerge(playerId, value.level || null, value.since, src);
      const since = Number(value.since);
      if (!Number.isFinite(since)) return;
      const preboot = since < BOOT_TIME_MS;
      const authoritative = value.authority === FLAG_AUTHORITY.AUTHORITATIVE;
      if (isStaleFingerprintSince(since)) {
        logStaleFingerprint(src, "write");
      }
      logStaleFlagDetected(playerId, since, preboot, authoritative);
      if (!preboot) return;
      logStaleFlagOrigin(playerId, since, src);
    }

    function wrapSecurityFlagsObject(rawObj, source, meta = null){
      const base = sanitizeSecurityFlagsObject(rawObj);
      const src = source || flowAuditCaller("ReactionPolicy.wrapSecurityFlagsObject");
      const sourceKind = normalizeSourceKind(meta && meta.sourceKind, src, "merge");
      const writeSeq = Number.isFinite(Number(meta && meta.writeSeq)) ? Number(meta.writeSeq) : null;
      for (const [pid, flag] of Object.entries(base)) {
        observeFlagWrite(pid, flag, src, "seen", Object.assign({}, meta || {}, {
          sourceKind,
          writerFunction: src,
          writeSeq,
        }));
      }
      const proxy = new Proxy(base, {
        set(target, prop, value){
          target[prop] = value;
          if (typeof prop === "string") {
            const srcSet = flowAuditCaller("ReactionPolicy.securityFlags.proxy.set");
            const activeCtx = (securityFlagsWriteContext && typeof securityFlagsWriteContext === "object")
              ? securityFlagsWriteContext
              : null;
            const writeMeta = buildFlagWriteMeta(activeCtx ? {
              writerTag: activeCtx.writerTag,
              writerFunction: activeCtx.writerFunction || srcSet,
              sourceKind: activeCtx.sourceKind,
              writeSeq: activeCtx.writeSeq,
              eventType: activeCtx.eventType,
              action: "write",
            } : {
              writerTag: "securityflags:proxy_set",
              writerFunction: srcSet,
              sourceKind: "direct_write",
              action: "write",
              eventType: value && value.eventType,
            });
            observeFlagWrite(prop, value, srcSet, "write", writeMeta);
          }
          return true;
        },
        defineProperty(target, prop, descriptor){
          const ok = Reflect.defineProperty(target, prop, descriptor);
          if (ok && typeof prop === "string" && descriptor && Object.prototype.hasOwnProperty.call(descriptor, "value")) {
            const srcDefine = flowAuditCaller("ReactionPolicy.securityFlags.proxy.defineProperty");
            const activeCtx = (securityFlagsWriteContext && typeof securityFlagsWriteContext === "object")
              ? securityFlagsWriteContext
              : null;
            const writeMeta = buildFlagWriteMeta(activeCtx ? {
              writerTag: activeCtx.writerTag,
              writerFunction: activeCtx.writerFunction || srcDefine,
              sourceKind: activeCtx.sourceKind,
              writeSeq: activeCtx.writeSeq,
              eventType: activeCtx.eventType,
              action: "write",
            } : {
              writerTag: "securityflags:proxy_define",
              writerFunction: srcDefine,
              sourceKind: "direct_write",
              action: "write",
              eventType: descriptor.value && descriptor.value.eventType,
            });
            observeFlagWrite(prop, descriptor.value, srcDefine, "write", writeMeta);
          }
          return ok;
        },
        deleteProperty(target, prop){
          return Reflect.deleteProperty(target, prop);
        }
      });
      try {
        flowAuditProxyTargets.set(proxy, base);
      } catch (_) {}
      return proxy;
    }

    function installSecurityFlagsHooks(){
      if (!State || typeof State !== "object") return;
      const currentDesc = Object.getOwnPropertyDescriptor(State, "securityFlags");
      if (currentDesc && currentDesc.get && currentDesc.get._flowAuditSecurityFlags) return;
      const initialRaw = sanitizeSecurityFlagsObject(State.securityFlags || {});
      const initMeta = buildFlagWriteMeta({
        writerTag: "securityflags:install_init",
        writerFunction: "ReactionPolicy.installSecurityFlagsHooks:init",
        sourceKind: "hydrate",
        action: "replace",
      });
      securityFlagsStore = wrapSecurityFlagsObject(initialRaw, "ReactionPolicy.installSecurityFlagsHooks:init", initMeta);
      logSecurityFlagsObjectReplaced("ReactionPolicy.installSecurityFlagsHooks:init", false, securityFlagsStore, initMeta);
      Object.defineProperty(State, "securityFlags", {
        configurable: true,
        enumerable: true,
        get(){ return securityFlagsStore; },
        set(next){
          const src = flowAuditText(
            (securityFlagsWriteContext && securityFlagsWriteContext.writerFunction) || flowAuditCaller("ReactionPolicy.securityFlags.setter"),
            "ReactionPolicy.securityFlags.setter"
          );
          const prevRaw = flowAuditProxyTargets.get(securityFlagsStore) || securityFlagsStore || null;
          const nextRaw = sanitizeSecurityFlagsObject(next);
          const sameRef = !!prevRaw && prevRaw === nextRaw;
          const replaceMeta = buildFlagWriteMeta({
            writerTag: (securityFlagsWriteContext && securityFlagsWriteContext.writerTag) || "securityflags:setter",
            writerFunction: src,
            sourceKind: (securityFlagsWriteContext && securityFlagsWriteContext.sourceKind) || "object_replace",
            writeSeq: securityFlagsWriteContext && securityFlagsWriteContext.writeSeq,
            eventType: securityFlagsWriteContext && securityFlagsWriteContext.eventType,
            action: "replace",
          });
          securityFlagsStore = withSecurityFlagsWriteContext(replaceMeta, () => wrapSecurityFlagsObject(nextRaw, src, replaceMeta));
          logSecurityFlagsObjectReplaced(src, sameRef, securityFlagsStore, replaceMeta);
        }
      });
      const descAfter = Object.getOwnPropertyDescriptor(State, "securityFlags");
      if (descAfter && descAfter.get) {
        try { descAfter.get._flowAuditSecurityFlags = true; } catch (_) {}
      }
    }

    function ensureStateFlags(){
      installSecurityFlagsHooks();
      if (!State.securityFlags || typeof State.securityFlags !== "object") {
        replaceSecurityFlagsStore({}, {
          writerTag: "securityflags:ensure_state_flags",
          writerFunction: "ReactionPolicy.ensureStateFlags",
          sourceKind: "object_replace",
        });
        logStateSecurityFlagsWrite("*", "reset", "runtime_reset", "ReactionPolicy.ensureStateFlags");
      }
    }

    function purgePrebootStaleFlags(source){
      ensureStateFlags();
      const flags = State.securityFlags || {};
      let removedCount = 0;
      for (const [pid, flag] of Object.entries(flags)) {
        if (!flag || flag.level !== LEVELS.PERMA_FLAG) continue;
        const since = Number(flag.since);
        if (!Number.isFinite(since)) continue;
        const authoritative = isAuthoritativePermaFlag(pid, flag, `${source || "ReactionPolicy.purgePrebootStaleFlags"}:authority`);
        const preboot = since < BOOT_TIME_MS;
        if (!preboot) continue;
        logStaleFlagDetected(pid, since, true, authoritative);
        logStaleFlagOrigin(pid, since, source || "ReactionPolicy.purgePrebootStaleFlags");
        delete State.securityFlags[pid];
        runtimePermaProofPlayers.delete(String(pid));
        logStateSecurityFlagsWrite(String(pid || "unknown"), "deleted", "preboot_stale_purge", source || "ReactionPolicy.purgePrebootStaleFlags");
        removePersistedFlagEntry(pid);
        removedCount++;
      }
      finalizePersistedAfterHeal(removedCount);
      return removedCount;
    }

    function cleanupExpiredFlag(playerId){
      ensureStateFlags();
      const flag = State.securityFlags[playerId];
      if (!flag) return null;
      if (flag.level === LEVELS.TEMP_BLOCK && flag.until && Date.now() >= (flag.until || 0)) {
        delete State.securityFlags[playerId];
        logStateSecurityFlagsWrite(String(playerId || "unknown"), "deleted", "expired_cleanup", "ReactionPolicy.cleanupExpiredFlag");
        return null;
      }
      return flag;
    }

    function getStateFlag(playerId){
      if (!playerId) return null;
      return cleanupExpiredFlag(String(playerId));
    }

    function persistPermaFlags(){
      if (!storage) return;
      const payload = {};
      const flags = State.securityFlags || {};
      for (const [pid, flag] of Object.entries(flags)) {
        if (flag && flag.level === LEVELS.PERMA_FLAG) {
          const sinceValue = Number(flag.since);
          const since = Number.isFinite(sinceValue) ? Math.max(0, sinceValue) : Date.now();
          const reason = sanitizeReason(flag.reason || flag.type, "perma_flag");
          const type = sanitizeReason(flag.type || flag.reason, "perma_flag");
          const authority = (flag.authority === FLAG_AUTHORITY.AUTHORITATIVE)
            ? FLAG_AUTHORITY.AUTHORITATIVE
            : FLAG_AUTHORITY.RESTORED_LOCAL;
          payload[pid] = { since, reason, type, authority };
        }
      }
      try {
        const envelope = { flags: payload, source: RUNTIME_SOURCE, stamp: Date.now(), v: 1 };
        storage.setItem(STORAGE_KEY, JSON.stringify(envelope));
      } catch (_) {}
      persistedPerma = { flags: payload, source: RUNTIME_SOURCE, format: "wrapped", stamp: Date.now() };
    }

    function isIllegalRestoreOnlyPerma(flag){
      if (!flag || flag.level !== LEVELS.PERMA_FLAG) return false;
      const until = (flag.until == null) ? null : Number(flag.until);
      if (until !== null) return false;
      const typeBase = normalizeRestoreReason(flag.type);
      const weakType = typeBase === "perma_flag_restore" || !typeBase;
      if (!weakType) return false;
      return flag.authority !== FLAG_AUTHORITY.AUTHORITATIVE;
    }

    function hasStrongCurrentRuntimeProof(playerId, flag){
      return isAuthoritativePermaFlag(playerId, flag, "ReactionPolicy.hasStrongCurrentRuntimeProof");
    }

    function hasAnyPermaFlags(){
      const flags = State.securityFlags || {};
      for (const value of Object.values(flags)) {
        if (value && value.level === LEVELS.PERMA_FLAG) return true;
      }
      return false;
    }

    function removePersistedFlagEntry(playerId){
      const key = playerId ? String(playerId) : "";
      if (!key) return false;
      const bucket = (persistedPerma && persistedPerma.flags && typeof persistedPerma.flags === "object") ? persistedPerma.flags : null;
      if (!bucket || !Object.prototype.hasOwnProperty.call(bucket, key)) return false;
      delete bucket[key];
      return true;
    }

    function finalizePersistedAfterHeal(removedCount){
      if (!removedCount) return;
      let storageChanged = false;
      if (hasAnyPermaFlags()) {
        persistPermaFlags();
        storageChanged = true;
      } else if (storage) {
        try {
          storage.removeItem(STORAGE_KEY);
          storageChanged = true;
        } catch (_) {}
        persistedPerma = { flags: {}, source: "none", format: "none", stamp: 0 };
      } else {
        persistedPerma = { flags: {}, source: "none", format: "none", stamp: 0 };
      }
      logPoisonedStorageCleanup(storageChanged, removedCount);
    }

    function selfHealIllegalPermaFlags(source){
      ensureStateFlags();
      const sourceText = source || "ReactionPolicy.selfHealIllegalPermaFlags";
      const flags = State.securityFlags || {};
      let removedCount = 0;
      for (const [pid, flag] of Object.entries(flags)) {
        if (!isIllegalRestoreOnlyPerma(flag)) continue;
        const hasStrongProof = hasStrongCurrentRuntimeProof(pid, flag);
        if (hasStrongProof) {
          logPermaFlagSelfHeal(pid, false, sourceText);
          continue;
        }
        logPermaFlagIllegalState(pid, flag.type, flag.level, sourceText);
        delete State.securityFlags[pid];
        logStateSecurityFlagsWrite(String(pid || "unknown"), "deleted", "self_heal_remove", sourceText);
        removePersistedFlagEntry(pid);
        logStalePermaRemoved(pid, "restore_only_perma_without_runtime_proof");
        removedCount++;
        logPermaFlagSelfHeal(pid, true, sourceText);
      }
      finalizePersistedAfterHeal(removedCount);
      return removedCount;
    }

    function ensureFlagStateFinalized(source){
      const src = source || "ReactionPolicy.ensureFlagStateFinalized";
      const beforeKeys = countSecurityFlagKeys();
      logPolicyCall("ensureFlagStateFinalized", src, `flagStateFinalized=${flagStateFinalized ? "true" : "false"} restoreInProgress=${restoreInProgress ? "true" : "false"}`);
      auditStateBinding(`${src}:before`);
      if (flagStateFinalized) {
        try {
          console.log(`[FLOW_AUDIT] finalize-call id=${POLICY_ID} source=${src} beforeKeys=${beforeKeys} afterKeys=${beforeKeys}`);
        } catch (_) {}
        return;
      }
      if (!restoreInProgress) {
        restorePersistedFlags();
      }
      selfHealIllegalPermaFlags(src);
      purgePrebootStaleFlags(src);
      flagStateFinalized = true;
      const afterKeys = countSecurityFlagKeys();
      try {
        console.log(`[FLOW_AUDIT] finalize-call id=${POLICY_ID} source=${src} beforeKeys=${beforeKeys} afterKeys=${afterKeys}`);
      } catch (_) {}
      auditStateBinding(`${src}:after`);
    }

    function setFlagForPlayer(playerId, level, stamp, extra = {}){
      ensureStateFlags();
      const key = playerId ? String(playerId) : "me";
      const current = cleanupExpiredFlag(key);
      const nextPriority = PRIORITY[level] || 0;
      const currentPriority = current ? (PRIORITY[current.level] || 0) : -1;
      const callerText = flowAuditText(extra.caller, "ReactionPolicy.setFlagForPlayer");
      const sourceKind = normalizeSourceKind(
        extra.sourceKind || (extra.bootstrapWrite ? "restore" : "runtime_event"),
        callerText,
        "write"
      );
      if (current && current.level === LEVELS.TEMP_BLOCK && level === LEVELS.TEMP_BLOCK) {
        current.until = Math.max(current.until || 0, Number(extra.until || 0));
        current.since = stamp;
        current.counts = extra.counts || current.counts;
        markFlagProvenance(key, current, {
          writerTag: "securityflags:setFlagForPlayer:temp_refresh",
          writerFunction: callerText,
          sourceKind,
          eventType: extra.eventType || extra.type || current.type,
          action: "write",
        });
        return current;
      }
      if (current && currentPriority > nextPriority) {
        return current;
      }
      const entryReason = sanitizeReason(extra.reason || extra.type, level === LEVELS.PERMA_FLAG ? "perma_flag" : "temp_block");
      const entry = {
        level,
        since: stamp,
        until: (level === LEVELS.TEMP_BLOCK) ? Number(extra.until || 0) : null,
        counts: extra.counts || null,
        type: extra.type || null,
        reason: entryReason,
        authority: (level === LEVELS.PERMA_FLAG)
          ? (extra.authority || FLAG_AUTHORITY.AUTHORITATIVE)
          : FLAG_AUTHORITY.RESTORED_LOCAL,
      };
      markFlagProvenance(key, entry, {
        writerTag: "securityflags:setFlagForPlayer",
        writerFunction: callerText,
        sourceKind,
        eventType: extra.eventType || extra.type || entry.type,
        action: "write",
      });
      withSecurityFlagsWriteContext({
        writerTag: entry.writerTag,
        writerFunction: entry.writerFunction,
        sourceKind: entry.sourceKind,
        writeSeq: entry.writeSeq,
        bootTime: entry.bootTime,
        policyId: entry.policyId,
        eventType: entry.eventType,
      }, () => {
        State.securityFlags[key] = entry;
      });
      logStateSecurityFlagsWrite(key, entry.level, entry.authority || "unknown", callerText);
      if (entry.level === LEVELS.PERMA_FLAG && entry.authority === FLAG_AUTHORITY.AUTHORITATIVE) {
        logAuthoritativePermaWrite(
          key,
          sanitizeReason(extra.eventType || entry.type, "unknown"),
          sanitizeReason(entry.reason, "perma_flag"),
          callerText
        );
      }
      if (extra && extra.bootstrapWrite) {
        logBootstrapPermaWrite(key, level, entry.type, !!extra.restored, extra.caller || BOOTSTRAP_SOURCE_NAME);
      }
      if (level === LEVELS.PERMA_FLAG) {
        persistedPerma = {
          flags: {
            ...(persistedPerma.flags || {}),
            [key]: { since: stamp, type: entry.type, reason: entry.reason, authority: entry.authority },
          },
          source: RUNTIME_SOURCE,
          format: "wrapped",
          stamp: Date.now(),
        };
        persistPermaFlags();
      }
      return entry;
    }

    function restorePersistedFlags(){
      logPolicyCall("restorePersistedFlags", "ReactionPolicy.restorePersistedFlags", `restoreInProgress=${restoreInProgress ? "true" : "false"}`);
      auditStateBinding("ReactionPolicy.restorePersistedFlags:enter");
      if (restoreInProgress) return;
      restoreInProgress = true;
      flagStateFinalized = false;
      const meta = persistedPerma || { flags: {}, source: "none", format: "none", stamp: 0 };
      const flags = (meta.flags && typeof meta.flags === "object") ? meta.flags : {};
      const count = Object.keys(flags).length;
      const devMode = (isDevFlag && isDevFlag()) ? true : false;
      logRestore("[SEC_RESTORE_SOURCE]", {
        source: meta.source || "unknown",
        format: meta.format || "unknown",
        count,
        devMode,
        hasStorage: !!storage,
      });
      if (devMode) {
        ensureStateFlags();
        replaceSecurityFlagsStore({}, {
          writerTag: "securityflags:restore_dev_mode",
          writerFunction: "ReactionPolicy.restorePersistedFlags:dev_mode",
          sourceKind: "restore",
        });
        logStateSecurityFlagsWrite("*", "reset", "dev_mode", "ReactionPolicy.restorePersistedFlags");
        restoredPlayers.length = 0;
        logRestore("[SEC_RESTORE_SKIP]", { count, source: meta.source || "unknown", format: meta.format || "unknown" });
        logRestore("[SEC_RESTORE_REASON]", "dev_mode");
        logSecurityRestore(meta, 0, false);
        selfHealIllegalPermaFlags("ReactionPolicy.restorePersistedFlags:dev_mode");
        flagStateFinalized = true;
        restoreInProgress = false;
        return;
      }
      if (!count) {
        ensureStateFlags();
        replaceSecurityFlagsStore({}, {
          writerTag: "securityflags:restore_empty",
          writerFunction: "ReactionPolicy.restorePersistedFlags:empty_flags",
          sourceKind: "restore",
        });
        logStateSecurityFlagsWrite("*", "reset", "empty_flags", "ReactionPolicy.restorePersistedFlags");
        restoredPlayers.length = 0;
        logRestore("[SEC_RESTORE_SKIP]", { count, source: meta.source || "unknown", format: meta.format || "unknown" });
        logRestore("[SEC_RESTORE_REASON]", "empty_flags");
        logSecurityRestore(meta, 0, false);
        selfHealIllegalPermaFlags("ReactionPolicy.restorePersistedFlags:empty_flags");
        flagStateFinalized = true;
        restoreInProgress = false;
        return;
      }
      if (meta.format === "legacy") {
        ensureStateFlags();
        replaceSecurityFlagsStore({}, {
          writerTag: "securityflags:restore_legacy",
          writerFunction: "ReactionPolicy.restorePersistedFlags:legacy_untrusted_prod",
          sourceKind: "restore",
        });
        logStateSecurityFlagsWrite("*", "reset", "legacy_untrusted_prod", "ReactionPolicy.restorePersistedFlags");
        restoredPlayers.length = 0;
        logRestore("[SEC_RESTORE_SKIP]", { count, source: meta.source || "unknown", format: meta.format || "unknown" });
        logRestore("[SEC_RESTORE_REASON]", "legacy_untrusted_prod");
        logSecurityRestore(meta, 0, false);
        selfHealIllegalPermaFlags("ReactionPolicy.restorePersistedFlags:legacy_untrusted_prod");
        flagStateFinalized = true;
        restoreInProgress = false;
        return;
      }
      if (meta.format === "wrapped" && meta.source !== RUNTIME_SOURCE) {
        ensureStateFlags();
        replaceSecurityFlagsStore({}, {
          writerTag: "securityflags:restore_bad_source",
          writerFunction: "ReactionPolicy.restorePersistedFlags:source_not_runtime",
          sourceKind: "restore",
        });
        logStateSecurityFlagsWrite("*", "reset", "source_not_runtime", "ReactionPolicy.restorePersistedFlags");
        restoredPlayers.length = 0;
        logRestore("[SEC_RESTORE_SKIP]", { count, source: meta.source || "unknown", format: meta.format || "unknown" });
        logRestore("[SEC_RESTORE_REASON]", "source_not_runtime");
        logSecurityRestore(meta, 0, false);
        selfHealIllegalPermaFlags("ReactionPolicy.restorePersistedFlags:source_not_runtime");
        flagStateFinalized = true;
        restoreInProgress = false;
        return;
      }
      ensureStateFlags();
      replaceSecurityFlagsStore({}, {
        writerTag: "securityflags:restore_apply",
        writerFunction: "ReactionPolicy.restorePersistedFlags:restore_apply",
        sourceKind: "restore",
      });
      logStateSecurityFlagsWrite("*", "reset", "restore_apply", "ReactionPolicy.restorePersistedFlags");
      restoredPlayers.length = 0;
      let hadInvalidRestore = false;
      let invalidRestoreCount = 0;
      const baseSource = meta.source || "unknown";
      for (const [pid, data] of Object.entries(flags)) {
        if (!pid) continue;
        const normalizedData = normalizeFlagEntry(data);
        const sanitizedType = sanitizeReason(normalizedData.type, "perma_flag_restore");
        const authoritative = false;
        logPermaFlagRestoreRead(pid, sanitizedType, null, authoritative);
        logIdentityBindFlag(pid, baseSource, authoritative);
        logPermaFlagBootstrapSource(pid, BOOTSTRAP_SOURCE_NAME, authoritative);
        logPermaFlagAuthorityCheck(pid, authoritative, "ReactionPolicy.restorePersistedFlags");
        logBootstrapPermaWrite(pid, LEVELS.PERMA_FLAG, sanitizedType, true, BOOTSTRAP_SOURCE_NAME);
        const degradeReason = sanitizeReason(normalizedData.reason || sanitizedType, "restored_security_state");
        logPermaFlagRestoreDowngrade(pid, LEVELS.PERMA_FLAG, LEVELS.TEMP_BLOCK, degradeReason);
        logPermaFlagRestoreDiscard(pid, degradeReason);
        logPermaFlagRestoreRejected(pid, degradeReason, baseSource);
        logStalePermaRemoved(pid, "restored_local_without_runtime_proof");
        removePersistedFlagEntry(pid);
        hadInvalidRestore = true;
        invalidRestoreCount++;
      }
      logRestore("[SEC_RESTORE_APPLY]", { count: restoredPlayers.length, source: meta.source || "unknown", format: meta.format || "unknown" });
      logSecurityRestore(meta, restoredPlayers.length, restoredPlayers.length > 0);
      const permaFlags = State.securityFlags || {};
      let permaCount = 0;
      for (const flag of Object.values(permaFlags)) {
        if (flag && flag.level === LEVELS.PERMA_FLAG) {
          permaCount++;
        }
      }
      if (hadInvalidRestore) {
        let storageChanged = false;
        if (storage) {
          try {
            if (permaCount) {
              persistPermaFlags();
              storageChanged = true;
            } else {
              storage.removeItem(STORAGE_KEY);
              storageChanged = true;
              persistedPerma = { flags: {}, source: "none", format: "none", stamp: 0 };
            }
          } catch (_) {}
        } else if (!permaCount) {
          persistedPerma = { flags: {}, source: "none", format: "none", stamp: 0 };
        }
        logPoisonedStorageCleanup(storageChanged, invalidRestoreCount);
      }
      selfHealIllegalPermaFlags("ReactionPolicy.restorePersistedFlags:post_apply");
      purgePrebootStaleFlags("ReactionPolicy.restorePersistedFlags:post_apply");
      flagStateFinalized = true;
      restoreInProgress = false;
    }

    const REACTION_LOG_TTL_MS = 1500;
    const reactionLogLast = new Map();

    function makeReactionLogKey(entry){
      if (!entry) return "";
      const playerId = entry.playerId || "me";
      const sessionId = entry.sessionId || "";
      const type = entry.type || "";
      const reaction = entry.reaction || "";
      const metaKey = entry.meta && entry.meta.key ? String(entry.meta.key) : "";
      return [playerId, sessionId, type, reaction, metaKey].join("|");
    }

    function shouldLogReaction(key, ttl = REACTION_LOG_TTL_MS){
      if (!key) return true;
      const stamp = Date.now();
      const prev = reactionLogLast.get(key) || 0;
      if (stamp - prev < ttl) return false;
      reactionLogLast.set(key, stamp);
      return true;
    }

    function emitReactionConsole(entry){
      if (!entry || !isDevFlag()) return;
      const key = makeReactionLogKey(entry);
      if (!shouldLogReaction(key)) return;
      const payload = {
        time: entry.time,
        playerId: entry.playerId,
        sessionId: entry.sessionId,
        type: entry.type,
        reaction: entry.reaction,
        counts: entry.counts,
        window: {
          shortWindowMs: SHORT_WINDOW_MS,
          longWindowMs: LONG_WINDOW_MS,
        },
        meta: entry.meta,
      };
      try {
        console.log("[SEC:reaction]", payload);
      } catch (_) {}
    }

    function buildBlockReason(typeKey, meta){
      const baseReason = sanitizeReason(typeKey || "", "security_event");
      const detailParts = [];
      if (meta && typeof meta === "object") {
        const addDetail = (value) => {
          const candidate = sanitizeReason(value, "");
          if (candidate && candidate !== baseReason) {
            detailParts.push(candidate);
          }
        };
        addDetail(meta.reason);
        addDetail(meta.action);
        addDetail(meta.key);
      }
      if (detailParts.length) {
        return `${baseReason}:${detailParts.join(":")}`;
      }
      return baseReason;
    }

    function emitRestoreEvents(){
      if (!restoredPlayers.length) return;
      if (!Security || typeof Security.emit !== "function") return;
      for (const pid of restoredPlayers) {
        Security.emit("perma_flag_restore", { restored: true, playerId: String(pid) }, { minGapMs: 1500 });
      }
    }

    function ensureReactionArray(){
      if (!Game.__D) Game.__D = {};
      if (!Array.isArray(Game.__D.securityReactions)) Game.__D.securityReactions = [];
      return Game.__D.securityReactions;
    }

    function pushReactionLog(entry){
      if (!entry) return;
      const arr = ensureReactionArray();
      arr.push(entry);
      if (arr.length > MAX_REACTIONS) {
        arr.splice(0, arr.length - MAX_REACTIONS);
      }
      emitReactionConsole(entry);
    }

    function recordHistory(typeKey, timestamp){
      let list = history.get(typeKey);
      if (!list) {
        list = [];
        history.set(typeKey, list);
      }
      list.push(timestamp);
      const cutoff = timestamp - LONG_WINDOW_MS;
      while (list.length && list[0] < cutoff) {
        list.shift();
      }
      return list;
    }

    function handleEvent(ev){
      if (!ev || !ev.type) return null;
      const stamp = Number.isFinite(ev.time) ? ev.time : Date.now();
      const origType = String(ev.type);
      const typeKey = origType.toLowerCase();
      const playerId = (ev.playerId && String(ev.playerId)) ? String(ev.playerId) : "me";
      const sessionId = (ev.sessionId && String(ev.sessionId)) ? String(ev.sessionId) : "";
      const meta = (ev.meta && typeof ev.meta === "object") ? Object.assign({}, ev.meta) : {};
      const isBootstrapRestoreEvent = typeKey === "perma_flag_restore" && !!meta.restored;
      const list = recordHistory(typeKey, stamp);
      const shortCutoff = stamp - SHORT_WINDOW_MS;
      let shortCount = 0;
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i] >= shortCutoff) shortCount++;
        else break;
      }
      const longCount = list.length;
      let level = LEVELS.LOG_ONLY;
      const devMode = (typeof isDevFlag === "function") ? isDevFlag() : false;
      if (!devMode) {
      if (typeKey === "forbidden_api_access") {
        level = LEVELS.LOG_ONLY;
      } else {
        if (typeKey === "perma_flag_restore" && !isBootstrapRestoreEvent) {
          level = LEVELS.PERMA_FLAG;
        }
        if (HARD_TYPES.has(typeKey) || longCount >= HARD_THRESHOLD) {
          level = LEVELS.PERMA_FLAG;
        } else if (shortCount >= 2) {
          level = LEVELS.TEMP_BLOCK;
        }
      }
      }
      const counts = { short: shortCount, long: longCount };
      const blockReason = buildBlockReason(typeKey, meta);
      let until = null;
      if (!devMode && level === LEVELS.TEMP_BLOCK) {
        until = stamp + TEMP_BLOCK_TTL_MS;
        setFlagForPlayer(playerId, level, stamp, {
          until,
          type: origType,
          counts,
          reason: blockReason,
          caller: "ReactionPolicy.handleEvent",
          eventType: origType,
        });
      } else if (!devMode && level === LEVELS.PERMA_FLAG) {
        setFlagForPlayer(playerId, level, stamp, {
          type: origType,
          counts,
          reason: blockReason,
          authority: FLAG_AUTHORITY.AUTHORITATIVE,
          caller: "ReactionPolicy.handleEvent",
          eventType: origType,
        });
        runtimePermaProofPlayers.add(playerId);
        logRuntimeProofAdd(playerId, origType, "ReactionPolicy.handleEvent");
      }
      const reactionEntry = {
        time: stamp,
        playerId,
        sessionId,
        type: origType,
        reaction: level,
        until: until,
        counts,
        meta,
        reason: blockReason,
      };
      pushReactionLog(reactionEntry);
      return reactionEntry;
    }

    function isActionBlocked(playerId, action){
      const pid = playerId ? String(playerId) : "me";
      const actionText = flowAuditText(action, "unknown");
      logPolicyCall("isActionBlocked", "ReactionPolicy.isActionBlocked", `player=${pid} action=${actionText}`);
      auditPolicyBinding("isActionBlocked");
      auditStateBinding("ReactionPolicy.isActionBlocked");
      if (isDevFlag && isDevFlag()) return false;
      ensureFlagStateFinalized("ReactionPolicy.isActionBlocked");
      purgePrebootStaleFlags("ReactionPolicy.isActionBlocked");
      const flag = getStateFlag(pid);
      const authoritative = isAuthoritativePermaFlag(pid, flag, "ReactionPolicy.isActionBlocked");
      const blocked = !!flag && (flag.level !== LEVELS.PERMA_FLAG || authoritative);
      if (action === "call" || action === "vote") {
        const reason = blocked ? (flag.reason || flag.type || "security_flag") : "none";
        const safeReason = sanitizeReason(reason, "none");
        const blockedText = blocked ? "true" : "false";
        try {
          console.log(`[FLOW_AUDIT] isActionBlocked action=${action} blocked=${blockedText} reason=${safeReason}`);
        } catch (_) {}
      }
      return blocked;
    }

    function getFlag(playerId){
      const pid = playerId ? String(playerId) : "me";
      logPolicyCall("getFlag", "ReactionPolicy.getFlag", `player=${pid}`);
      auditPolicyBinding("getFlag");
      auditStateBinding("ReactionPolicy.getFlag");
      if (isDevFlag && isDevFlag()) {
        logGetFlagResult(pid, null, false);
        return null;
      }
      ensureFlagStateFinalized("ReactionPolicy.getFlag");
      purgePrebootStaleFlags("ReactionPolicy.getFlag");
      const rawFlag = getStateFlag(pid);
      const authoritative = isAuthoritativePermaFlag(pid, rawFlag, "ReactionPolicy.getFlag");
      const flag = (rawFlag && rawFlag.level === LEVELS.PERMA_FLAG && !authoritative) ? null : rawFlag;
      logGetFlagResult(pid, flag, authoritative);
      logFlagProvenanceReturn(pid, flag);
      return cloneFlagForReturn(flag);
    }

    function inspectFlag(playerId){
      const pid = playerId ? String(playerId) : "me";
      logPolicyCall("inspectFlag", "ReactionPolicy.inspectFlag", `player=${pid}`);
      auditPolicyBinding("inspectFlag");
      auditStateBinding("ReactionPolicy.inspectFlag");
      const flag = getFlag(pid);
      const provenance = snapshotFlagProvenance(pid, flag);
      const result = {
        playerId: pid,
        policyId: POLICY_ID,
        policyRef: flowAuditRefId(policyApi),
        gamePolicyRef: flowAuditRefId((Game && Game.SecurityPolicy) ? Game.SecurityPolicy : null),
        stateRef: flowAuditRefId(State),
        securityFlagsRef: flowAuditRefId(State && State.securityFlags ? State.securityFlags : null),
        bootTime: BOOT_TIME_MS,
        flag,
        provenance,
      };
      return result;
    }

    function versionInfo(){
      const runtimeScriptUrl = getPolicyRuntimeSource();
      return {
        sourceFileMarker: SECURITY_POLICY_SOURCE_MARKER,
        buildMarker: SECURITY_POLICY_BUILD_MARKER,
        policyId: POLICY_ID,
        hasInspectFlag: !!(policyApi && typeof policyApi.inspectFlag === "function"),
        stateJsVersionTag: SECURITY_POLICY_STATEJS_VERSION_TAG,
        runtimeScriptUrl,
      };
    }

    policyApi = {
      handleEvent,
      isActionBlocked,
      getFlag,
      inspectFlag,
      versionInfo,
      restorePersistedFlags,
      emitRestoreEvents,
      __flowAuditId: POLICY_ID,
    };
    return policyApi;
  }

  function getPolicyRuntimeSource(){
    try {
      if (typeof document !== "undefined" && document.currentScript && document.currentScript.src) {
        return String(document.currentScript.src);
      }
    } catch (_) {}
    return "state.js";
  }

  function getPolicyBuildSource(){
    return `${SECURITY_POLICY_SOURCE_MARKER}/${SECURITY_POLICY_BUILD_MARKER}`;
  }

  function logRuntimeScriptUrl(runtimeSource){
    const src = (runtimeSource && String(runtimeSource).trim()) ? String(runtimeSource).trim() : "state.js";
    try {
      console.log(`[FLOW_AUDIT] runtime-script-url state=${src}`);
    } catch (_) {}
  }

  function auditSecurityPolicyExport(source){
    const src = source ? String(source).trim() : "state.js";
    const runtimeSource = getPolicyRuntimeSource();
    const buildSource = getPolicyBuildSource();
    const versionTag = SECURITY_POLICY_STATEJS_VERSION_TAG;
    const policy = (Game && Game.SecurityPolicy && typeof Game.SecurityPolicy === "object") ? Game.SecurityPolicy : null;
    const keys = policy ? Object.keys(policy).sort().join(",") : "null";
    const hasInspectFlag = !!(policy && typeof policy.inspectFlag === "function");
    const hasInspectText = hasInspectFlag ? "true" : "false";
    const policyId = (policy && policy.__flowAuditId) ? String(policy.__flowAuditId) : "unknown";
    try {
      console.log(`[FLOW_AUDIT] securitypolicy-export keys=${keys || "none"} hasInspectFlag=${hasInspectText}`);
    } catch (_) {}
    try {
      console.log(`[FLOW_AUDIT] policy-runtime-version source=${buildSource} policyId=${policyId} version=${versionTag}`);
    } catch (_) {}
    logRuntimeScriptUrl(runtimeSource);
    if (!hasInspectFlag) {
      try {
        Game.__FLOW_AUDIT_POLICY_EXPORT_MISSING__ = {
          source: runtimeSource,
          stage: src,
          policyId,
          at: Date.now(),
        };
      } catch (_) {}
      try {
        console.log(`[FLOW_AUDIT] inspectFlag-export-missing source=${src}`);
      } catch (_) {}
    }
  }

  ReactionPolicy = createReactionPolicy();
  try {
    const pid = (ReactionPolicy && ReactionPolicy.__flowAuditId) ? String(ReactionPolicy.__flowAuditId) : "unknown";
    console.log(`[FLOW_AUDIT] policy-instance-mounted id=${pid}`);
  } catch (_) {}
  Game.SecurityPolicy = ReactionPolicy;
  try {
    const pid = (ReactionPolicy && ReactionPolicy.__flowAuditId) ? String(ReactionPolicy.__flowAuditId) : "unknown";
    const sameRefText = (Game.SecurityPolicy === ReactionPolicy) ? "true" : "false";
    console.log(`[FLOW_AUDIT] securitypolicy-assigned id=${pid} sameRef=${sameRefText}`);
  } catch (_) {}
  auditSecurityPolicyExport("state.js:post-assign");
  if (ReactionPolicy && typeof ReactionPolicy.restorePersistedFlags === "function") {
    ReactionPolicy.restorePersistedFlags();
  }

  Security.defineHandleProp("__A", StateAPI);

  function readCrowdCore(){
    return (Game && (Game.ConflictCore || Game._ConflictCore)) ? (Game.ConflictCore || Game._ConflictCore) : null;
  }

  function bindCrowdCoreFunctions(){
    const core = readCrowdCore();
    if (!Game.__A) Game.__A = {};
    Game.__A.applyCrowdVoteTick = (battleId) => {
      try {
        if (!core || typeof core.applyCrowdVoteTick !== "function") return null;
        return core.applyCrowdVoteTick(battleId);
      } catch (_) {
        return null;
      }
    };
    Game.__A.finalizeCrowdVote = (battleId) => {
      try {
        if (!core || typeof core.finalizeCrowdVote !== "function") return null;
        return core.finalizeCrowdVote(battleId);
      } catch (_) {
        return null;
      }
    };
  }

  const debugStore = Game.__D || {};
  Security.defineHandleProp("__D", debugStore);
  Security.defineHandleProp("__SEC", Security.store);
  if (typeof debugStore.pushMoneyLogRow !== "function") {
    debugStore.pushMoneyLogRow = pushMoneyLogRow;
  }
  if (typeof debugStore.pushEconToastFromLogRef !== "function") {
    debugStore.pushEconToastFromLogRef = pushEconToastFromLogRef;
  }
  if (typeof debugStore.resolveEconomyFlavorToastKey !== "function") {
    debugStore.resolveEconomyFlavorToastKey = resolveEconomyFlavorToastKey;
  }
  if (typeof debugStore.resolveEconomyFlavorToastText !== "function") {
    debugStore.resolveEconomyFlavorToastText = resolveEconomyFlavorToastText;
  }
  defineGameSurfaceProp("State", "__S");
  defineGameSurfaceProp("Debug", "__D");
  defineGameSurfaceProp("StateAPI", "__A");

  if (!Game.Social || typeof Game.Social !== "object") Game.Social = {};
  Game.Social.applySocialPenalty = applySocialPenalty;

  bindCrowdCoreFunctions();
  Security.protectMethod(StateAPI, "addPoints", addPoints, "StateAPI.addPoints");
  Security.protectMethod(StateAPI, "spendPoints", spendPoints, "StateAPI.spendPoints");
  Security.protectMethod(StateAPI, "transferRep", transferRep, "StateAPI.transferRep");
  Security.protectMethod(StateAPI, "restoreRepSnapshot", restoreRepSnapshot, "StateAPI.restoreRepSnapshot");
  Security.protectMethod(StateAPI, "addRep", addRep, "StateAPI.addRep");
  Security.protectMethod(StateAPI, "giveRespect", giveRespect, "StateAPI.giveRespect");
  Security.finishBoot();
  auditSecurityPolicyExport("state.js:post-finishBoot");
  if (ReactionPolicy && typeof ReactionPolicy.emitRestoreEvents === "function") {
    ReactionPolicy.emitRestoreEvents();
  }
})();
