import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import vm from "node:vm";

const sourcePath = "AsyncScene/Web/ui/ui-boot.js";
const docsPath = "docs/ui/ui-boot.js";
const source = readFileSync(sourcePath, "utf8");
const docs = readFileSync(docsPath, "utf8");

const nicknameKey = "AsyncScene_direct_default_nickname_v1";

function nicknameHelper(text) {
  const start = text.indexOf("  function getStartName(");
  const end = text.indexOf("\n  // Boot must run only when:", start);
  assert.ok(start >= 0 && end > start);
  const keyDeclaration = text.lastIndexOf("  const DEFAULT_NICKNAME_KEY", start);
  return text.slice(keyDeclaration >= 0 ? keyDeclaration : start, end);
}

function directHelper(text) {
  const start = text.indexOf("  function startDirectGameEntry(UI) {");
  const end = text.indexOf("\n  function startGame(UI) {", start);
  assert.notEqual(start, -1, "direct-entry helper is present");
  assert.notEqual(end, -1, "direct-entry helper has an end marker");
  return text.slice(start, end);
}

function configuredStartupDispatcher(text) {
  const start = text.indexOf("  function startConfiguredGameAtBoot(UI) {");
  const end = text.indexOf("\n  function boot(UI) {", start);
  assert.notEqual(start, -1, "configured startup dispatcher is present");
  assert.notEqual(end, -1, "configured startup dispatcher has an end marker");
  return text.slice(start, end);
}

function bootHarness(state, {loopFailures = 0, renderFailures = 0, storage, generated, typed = ""} = {}) {
  const effects = {hidden: 0, loops: 0, renders: 0, builds: 0, mobile: 0, seeds: 0, nicknames: []};
  const Data = {
    UI_PROFILE_REGISTRY: {supported: ["default", "millennial", "zoomer"]},
    UI_PROFILE: "default",
    TEXT_MODE: "millennial",
    normalizeUiProfile(value) {
      const normalized = String(value || "").trim().toLowerCase();
      return this.UI_PROFILE_REGISTRY.supported.includes(normalized) ? normalized : "default";
    },
    setUiProfile(value) { this.UI_PROFILE = this.normalizeUiProfile(value); },
    resolveUiTextMode(value) { return value === "zoomer" ? "zoomer" : "millennial"; },
  };
  if (generated) Data.RANDOM_NAMES = [generated];
  const Game = {
    __S: state,
    Data,
    __A: {
      seedPlayers() {
        effects.seeds += 1;
        state.players = {me: {id: "me", name: state.me?.name || "Игрок", points: state.me?.points || 0}};
      },
      setOnboardingSeen() { throw new Error("direct entry must not write onboarding completion"); },
    },
    Telemetry: {setGameplayNickname(name) { effects.nicknames.push(name); }},
  };
  Object.defineProperty(Game, "Stage715Demo", {get() { throw new Error("direct entry must not read or resume tutorial state"); }});
  Object.defineProperty(Game, "Stage7FirstExperience", {get() { throw new Error("direct entry must not claim the tutorial"); }});
  const window = {
    Game,
    localStorage: storage || {
      setItem() { throw new Error("direct entry must not persist onboarding data"); },
      removeItem() { throw new Error("direct entry must not clear persisted data"); },
    },
  };
  const context = {
    window,
    getAuthorizedStateTargets(UI) { return UI.S === Game.__S ? [UI.S] : [UI.S, Game.__S]; },
    document: {getElementById() { return {value: typed}; }},
    syncUiTextModeFromUiProfile(profile) { Data.TEXT_MODE = Data.resolveUiTextMode(profile); },
    ensureStartScreenHidden() { effects.hidden += 1; },
    markBootDiag() {},
    effects,
  };
  const runnable = `${nicknameHelper(source)}\n${directHelper(source)}\nthis.runDirectEntry = startDirectGameEntry;`;
  vm.runInNewContext(`let directGameEntryStarted = false;\nlet directGameEntryLoopsStarted = false;\n${runnable}`, context);
  const UI = {
    S: state,
    buildPlayers() { effects.builds += 1; },
    applyMobilePanelDefaults() { effects.mobile += 1; },
    startLoops() {
      effects.loops += 1;
      if (loopFailures > 0) { loopFailures -= 1; throw new Error("transient loop startup failure"); }
    },
    renderAll() {
      effects.renders += 1;
      if (renderFailures > 0) { renderFailures -= 1; throw new Error("transient render failure"); }
    },
  };
  return {run: () => context.runDirectEntry(UI), UI, effects, Game, Data};
}

function freshState() {
  return {
    flags: {stage715Demo: false, preservedFlag: "keep"},
    isStarted: false,
    me: {id: "me", name: "", points: 31, influence: 4, wins: 2},
    rep: 9,
    influence: 4,
    progress: {onboardingSeen: false, weeklyInfluenceGained: 3, preservedTutorialMarker: "keep"},
    save: {currencyLedger: [{id: "saved-ledger-entry"}], profileNote: "preserve"},
    players: {},
    chat: [{id: "existing-chat"}],
    battles: [{id: "existing-battle"}],
    events: [{id: "existing-event"}],
    moneyLog: [{id: "existing-money-log"}],
    security: {consent: "existing-consent", auth: "existing-auth"},
  };
}

test("mirrored boot files share the authorized direct-entry implementation", () => {
  assert.equal(directHelper(source), directHelper(docs));
  assert.equal(nicknameHelper(source), nicknameHelper(docs));
  for (const text of [source, docs]) {
    assert.match(text, /const DIRECT_GAME_ENTRY_ENABLED = true;/);
    assert.match(text, /if \(DIRECT_GAME_ENTRY_ENABLED\) return startDirectGameEntry\(UI\);/);
    assert.match(text, /const autoResumeStage715 = !DIRECT_GAME_ENTRY_ENABLED &&/);
    assert.match(text, /const directEntryHandled = startConfiguredGameAtBoot\(UI\);\s*if \(!directEntryHandled && autoResumeStage715\)/);
    assert.equal(configuredStartupDispatcher(source), configuredStartupDispatcher(docs));
    assert.match(text, /if \(!DIRECT_GAME_ENTRY_ENABLED && !autoResumeStage715\) keepFreshStartScreenVisible\(UI\);/);
  }
  const helper = directHelper(source);
  for (const forbidden of ["Stage715Demo", "Stage7FirstExperience", "claimResume", "claimFreshStart", "setOnboardingSeen", "resetPlayerState", "S.chat =", "S.battles =", "localStorage"]) {
    assert.equal(helper.includes(forbidden), false, `direct helper must not touch ${forbidden}`);
  }
});

test("boot dispatcher selects direct entry and leaves the legacy route reversible", () => {
  const calls = {start: 0, show: 0, content: 0};
  const directContext = {
    startGame() { calls.start += 1; return true; },
    ensureStartScreenVisible() { calls.show += 1; },
    applyStartScreenContent() { calls.content += 1; },
  };
  vm.runInNewContext(`const DIRECT_GAME_ENTRY_ENABLED = true;\n${configuredStartupDispatcher(source)}\nthis.dispatch = startConfiguredGameAtBoot;`, directContext);
  assert.equal(directContext.dispatch({}), true);
  assert.deepEqual(calls, {start: 1, show: 0, content: 0});

  const legacyContext = {
    startGame() { calls.start += 1; return true; },
    ensureStartScreenVisible() { calls.show += 1; },
    applyStartScreenContent() { calls.content += 1; },
  };
  vm.runInNewContext(`const DIRECT_GAME_ENTRY_ENABLED = false;\n${configuredStartupDispatcher(source)}\nthis.dispatch = startConfiguredGameAtBoot;`, legacyContext);
  assert.equal(legacyContext.dispatch({}), false);
  assert.deepEqual(calls, {start: 1, show: 0, content: 0});
});

test("boot dispatcher fallback can retry after loop startup throws", () => {
  const harness = bootHarness(freshState(), {loopFailures: 1});
  const fallback = {visible: 0, content: 0};
  const context = {
    startGame() { return harness.run(); },
    ensureStartScreenVisible() { fallback.visible += 1; },
    applyStartScreenContent() { fallback.content += 1; },
  };
  vm.runInNewContext(`const DIRECT_GAME_ENTRY_ENABLED = true;\n${configuredStartupDispatcher(source)}\nthis.dispatch = startConfiguredGameAtBoot;`, context);

  assert.equal(context.dispatch({}), true, "failed initialization returns to the usable start screen");
  assert.equal(fallback.visible, 1);
  assert.equal(context.dispatch({}), true, "subsequent start retries initialization");
  assert.equal(harness.effects.loops, 2);
  assert.equal(harness.effects.renders, 1);
});

test("render retry after successful loop startup does not start duplicate loops", () => {
  const harness = bootHarness(freshState(), {renderFailures: 1});
  const fallback = {visible: 0, content: 0};
  const context = {
    startGame() { return harness.run(); },
    ensureStartScreenVisible() { fallback.visible += 1; },
    applyStartScreenContent() { fallback.content += 1; },
  };
  vm.runInNewContext(`const DIRECT_GAME_ENTRY_ENABLED = true;\n${configuredStartupDispatcher(source)}\nthis.dispatch = startConfiguredGameAtBoot;`, context);

  assert.equal(context.dispatch({}), true, "render failure returns to the usable start screen");
  assert.equal(fallback.visible, 1);
  assert.equal(context.dispatch({}), true, "subsequent start retries rendering");
  assert.equal(harness.effects.loops, 1);
  assert.equal(harness.effects.renders, 2);
});

test("canonical Game.__S state remains authoritative when UI.S is stale", () => {
  const canonical = freshState();
  canonical.flags.started = true;
  canonical.isStarted = true;
  canonical.me.name = "Canonical Player";
  canonical.players = {me: {id: "me", name: "Canonical Player", points: 31}};
  canonical.save.uiProfile = "zoomer";
  const staleUiState = freshState();
  staleUiState.me.name = "Stale UI Player";
  const staleBefore = JSON.parse(JSON.stringify(staleUiState));
  const harness = bootHarness(canonical);
  harness.UI.S = staleUiState;

  assert.equal(harness.run(), true);
  assert.equal(harness.UI.S, canonical);
  assert.equal(canonical.me.name, "Canonical Player");
  assert.equal(canonical.me.points, 31);
  assert.deepEqual(canonical.save.uiProfile, "zoomer");
  assert.deepEqual(staleUiState, staleBefore);
  assert.equal(harness.effects.seeds, 0);
  assert.equal(harness.effects.builds, 0);
  assert.equal(harness.effects.loops, 1);
});

test("fresh direct launch starts normal loops without resetting state or completing onboarding", () => {
  const state = freshState();
  const before = JSON.parse(JSON.stringify(state));
  const harness = bootHarness(state);

  assert.equal(harness.run(), true);
  assert.equal(harness.run(), true, "same page entry is idempotent");
  assert.equal(state.flags.started, true);
  assert.equal(state.isStarted, true);
  assert.equal(state.me.name, "Игрок");
  assert.equal(state.flags.stage715Demo, before.flags.stage715Demo);
  assert.equal(state.flags.preservedFlag, before.flags.preservedFlag);
  assert.equal(state.me.points, before.me.points);
  assert.equal(state.me.influence, before.me.influence);
  assert.equal(state.me.wins, before.me.wins);
  assert.equal(state.rep, before.rep);
  assert.equal(state.progress.onboardingSeen, false);
  assert.equal(state.progress.weeklyInfluenceGained, before.progress.weeklyInfluenceGained);
  assert.equal(state.progress.preservedTutorialMarker, before.progress.preservedTutorialMarker);
  assert.deepEqual(state.save, before.save);
  assert.deepEqual(state.chat, before.chat);
  assert.deepEqual(state.battles, before.battles);
  assert.deepEqual(state.events, before.events);
  assert.deepEqual(state.moneyLog, before.moneyLog);
  assert.deepEqual(state.security, before.security);
  assert.equal(harness.Data.UI_PROFILE, "millennial");
  assert.deepEqual(harness.effects, {hidden: 1, loops: 1, renders: 1, builds: 1, mobile: 1, seeds: 1, nicknames: []});
});

test("existing save resumes after reload without tutorial claims, identity changes, or data loss", () => {
  const state = freshState();
  state.flags.started = true;
  state.isStarted = true;
  state.me.name = "Saved Player";
  state.players = {me: {id: "me", name: "Saved Player", points: 31}};
  state.save.uiProfile = "zoomer";
  const before = JSON.parse(JSON.stringify(state));

  const firstPage = bootHarness(state);
  assert.equal(firstPage.run(), true);
  assert.equal(firstPage.run(), true);
  assert.equal(firstPage.effects.loops, 1);
  assert.deepEqual(firstPage.effects.nicknames, [], "saved nickname is not queued by direct entry");
  assert.equal(firstPage.effects.seeds, 0);
  assert.equal(firstPage.effects.builds, 0, "existing player roster is not rebuilt");
  assert.equal(state.me.name, "Saved Player");
  assert.equal(state.me.points, before.me.points);
  assert.equal(state.rep, before.rep);
  assert.equal(state.progress.onboardingSeen, false);
  assert.deepEqual(state.save, before.save);
  assert.deepEqual(state.chat, before.chat);
  assert.deepEqual(state.battles, before.battles);
  assert.deepEqual(state.events, before.events);
  assert.deepEqual(state.moneyLog, before.moneyLog);
  assert.equal(firstPage.Data.UI_PROFILE, "zoomer");

  // A new VM is a reload: one normal startup per page, with the same saved data.
  const afterFirstPage = JSON.parse(JSON.stringify(state));
  const reloadedPage = bootHarness(state);
  assert.equal(reloadedPage.run(), true);
  assert.equal(reloadedPage.run(), true);
  assert.equal(reloadedPage.effects.loops, 1);
  assert.deepEqual(reloadedPage.effects.nicknames, [], "reload does not queue the saved nickname");
  assert.equal(state.me.name, "Saved Player");
  assert.deepEqual(state.save, afterFirstPage.save);
  assert.deepEqual(state.moneyLog, afterFirstPage.moneyLog);
  assert.deepEqual(state.security, afterFirstPage.security);
});

test("legacy Stage715 storage remains byte-identical while direct startup enters the ordinary game", () => {
  const key = "AsyncScene_stage715_gameplay_v1";
  const priorBytes = JSON.stringify({
    version: 1,
    flags: {stage715Demo: true},
    me: {name: "Legacy Tutorial Player", points: 99000, influence: 8800, wins: 777},
    moneyLog: [{id: "legacy-tutorial-credit", amount: 50000}],
  });
  let storedBytes = priorBytes;
  const storageCalls = [];
  const storage = {
    getItem(name) { storageCalls.push(["get", name]); return name === key ? storedBytes : null; },
    setItem(name, value) { storageCalls.push(["set", name, value]); if (name === key) storedBytes = String(value); },
    removeItem(name) { storageCalls.push(["remove", name]); storedBytes = null; },
  };
  const state = freshState();
  const ordinaryDefaults = JSON.parse(JSON.stringify(state));
  const harness = bootHarness(state, {storage});
  const context = {
    startGame() { return harness.run(); },
    ensureStartScreenVisible() { throw new Error("direct startup must enter the game"); },
    applyStartScreenContent() { throw new Error("direct startup must enter the game"); },
  };
  vm.runInNewContext(`const DIRECT_GAME_ENTRY_ENABLED = true;\n${configuredStartupDispatcher(source)}\nthis.dispatch = startConfiguredGameAtBoot;`, context);

  assert.equal(context.dispatch({}), true);
  assert.deepEqual(storageCalls, [["get", nicknameKey], ["set", nicknameKey, "Игрок"]], "only the generated nickname key is touched");
  assert.equal(storedBytes, priorBytes, "legacy bytes remain exact");
  assert.equal(state.me.name, "Игрок", "legacy tutorial identity is not restored");
  assert.equal(state.me.points, ordinaryDefaults.me.points, "legacy tutorial balance is not transferred");
  assert.equal(state.me.influence, ordinaryDefaults.me.influence);
  assert.equal(state.me.wins, ordinaryDefaults.me.wins);
  assert.deepEqual(state.moneyLog, ordinaryDefaults.moneyLog);
  assert.equal(state.progress.onboardingSeen, false);
  assert.equal(harness.effects.loops, 1);
  assert.equal(harness.effects.renders, 1);
});

test("ordinary boot reuses the generated nickname after reload without overriding chosen names", () => {
  const entries = new Map();
  const storage = {
    getItem(key) { return entries.get(key) ?? null; },
    setItem(key, value) { entries.set(key, value); },
  };
  function boot(state, generated, typed) {
    const harness = bootHarness(state, {storage, generated, typed});
    assert.equal(harness.run(), true);
    return state.me.name;
  }
  assert.equal(boot(freshState(), "Neko"), "Neko");
  assert.equal(boot(freshState(), "Haru"), "Neko");
  assert.equal(boot(freshState(), "Haru", "Другой ник"), "Другой ник");
  const existing = freshState();
  existing.me.name = "Сохранённый";
  assert.equal(boot(existing, "Haru", "Другой ник"), "Сохранённый");
  assert.deepEqual([...entries], [[nicknameKey, "Neko"]]);
});

test("invalid or unavailable nickname storage does not block ordinary entry", () => {
  const written = [];
  const invalid = bootHarness(freshState(), {generated: "Haru", storage: {
    getItem() { return " "; },
    setItem(key, value) { written.push([key, value]); },
  }});
  assert.equal(invalid.run(), true);
  assert.equal(invalid.UI.S.me.name, "Haru");
  assert.deepEqual(written, [[nicknameKey, "Haru"]]);
  const denied = bootHarness(freshState(), {generated: "Kai", storage: {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
  }});
  assert.equal(denied.run(), true);
  assert.equal(denied.UI.S.me.name, "Kai");
});
