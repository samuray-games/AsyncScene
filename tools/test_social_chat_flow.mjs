// The normal Web entry, three real browser key pairs, the signed Worker and an
// ephemeral SQLite-backed D1 adapter. Every request is intercepted. No live services.
// Node 24 + Playwright. SOCIAL_CHAT_BROWSER=webkit runs mobile WebKit.
// SOCIAL_CHAT_TREE=docs runs the Pages source tree. Optional screenshots contain synthetic actors only.
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFile, readdir } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { chromium, webkit } from "playwright";
import { prepareRanklessFirstBattleWorker } from "../gameplay-server/src/worker.js";
import { playerLine } from "../gameplay-server/production/first-battle-existing-lines.mjs";
import { bindBattlePairFromOwnerPanel } from "../gameplay-server/production/invited-owner-service.mjs";

const site = "https://localhost";
const api = "https://localhost:8443";
const docs = process.env.SOCIAL_CHAT_TREE === "docs";
const web = resolve(import.meta.dirname, docs ? "../docs" : "../AsyncScene/Web");
const server = resolve(import.meta.dirname, "../gameplay-server");
const mobile = process.env.SOCIAL_CHAT_BROWSER === "webkit";
const mime = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript",
  ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".webp": "image/webp" };

async function fixture(engine) {
  for (const file of (await readdir(server + "/migrations")).sort()) {
    if (/^00(0[1-9]|1[0-3])_/.test(file)) engine.exec(await readFile(server + "/migrations/" + file, "utf8"));
  }
  for (const file of ["identity-session-schema", "owner-battle-pair-schema", "chat-battle-create-effect",
    "chat-battle-active-guard", "chat-battle-commit-effect"]) {
    engine.exec(await readFile(server + "/production/" + file + ".sql", "utf8"));
  }
  const count = () => engine.prepare("SELECT total_changes() n").get().n;
  const DB = {
    prepare(sql) {
      const stmt = engine.prepare(sql);
      const bind = (...args) => ({
        bind,
        run() {
          const before = count();
          stmt.run(...args);
          return { success: true, meta: { changes: count() - before } };
        },
        first: () => stmt.get(...args) ?? null,
        all: () => ({ results: stmt.all(...args) })
      });
      return bind();
    },
    batch(statements) {
      engine.exec("BEGIN");
      try {
        const rows = statements.map(stmt => stmt.run());
        engine.exec("COMMIT");
        return rows;
      } catch (error) {
        engine.exec("ROLLBACK");
        throw error;
      }
    }
  };
  return { DB, ALLOWED_ORIGIN: site, SIGNED_VOTE_API_ORIGIN: api,
    SIGNED_VOTE_MAX_CLOCK_SKEW_MS: 60000, SIGNED_VOTE_MAX_BODY_BYTES: 512,
    COMMIT_WINDOW_MS: 3600000, SOCIAL_VOTE_QUORUM: 7, SOCIAL_VOTE_DURATION_MS: 60000 };
}

async function enter(page) {
  const start = page.locator("#startScreen.active");
  if (await start.count()) {
    await page.getByPlaceholder("Как тебя называть?").fill("Тестер");
    await page.click("#btnStart");
    await start.waitFor({ state: "hidden" });
  }
}

test("ordinary signed chat: retry, reload, hidden choices, viewer vote, one durable final", async t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const env = await fixture(db);
  let now = Date.now();
  const worker = () => prepareRanklessFirstBattleWorker(env, playerLine, () => now);
  let app = worker();
  const browser = await (mobile ? webkit.launch({ executablePath: webkit.executablePath() }) : chromium.launch());
  t.after(() => browser.close());
  const capture = async (page, name) => {
    const dir = process.env.SOCIAL_CHAT_SCREENSHOTS;
    if (!dir) return;
    await page.screenshot({ path: resolve(dir, [docs ? "docs" : "web", mobile ? "mobile" : "desktop", name].join("-") + ".png") });
  };
  const errors = [];
  const requests = [];
  const inFlight = new WeakMap();
  let loseCommit = true;
  let loseReadback = false;
  let interrupted = 0;
  async function profile(person) {
    const context = await browser.newContext({ serviceWorkers: "block",
      ...(mobile ? { isMobile: true, hasTouch: true, viewport: { width: 393, height: 852 } }
        : { viewport: { width: 1280, height: 900 } }) });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", error => errors.push(person + " " + error.message));
    const pending = new Set();
    inFlight.set(page, pending);
    page.on("request", r => { if (new URL(r.url()).origin === api) pending.add(r); });
    page.on("requestfinished", r => pending.delete(r));
    page.on("requestfailed", r => pending.delete(r));
    await context.route("**/*", async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === api && url.pathname.startsWith("/v1/")) {
        const method = request.method();
        const req = new Request(url, { method, headers: await request.allHeaders(),
          ...(method === "POST" ? { body: request.postData() } : {}) });
        const res = await app.fetch(req, env);
        const body = await res.text();
        const move = method === "POST" && url.pathname.endsWith("/commit") ? request.postDataJSON() : null;
        requests.push({ person, path: url.pathname + url.search, method, body, status: res.status, move });
        if (loseCommit && method === "POST" && url.pathname.endsWith("/commit") && res.ok) {
          loseCommit = false;
          return route.abort("connectionreset");
        }
        if (person === "fighter-one" && method === "POST" && url.pathname.endsWith("/commit") && res.ok) {
          loseReadback = true;
        }
        if (loseReadback && person === "fighter-one" && method === "GET" && url.search === "?scope=mine") {
          loseReadback = false;
          interrupted++;
          return route.abort("connectionreset");
        }
        return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body });
      }
      if (url.origin !== site || !url.pathname.startsWith("/AsyncScene/")) return route.abort();
      const file = resolve(web, decodeURIComponent(url.pathname.slice("/AsyncScene/".length)) || "index.html");
      if (!file.startsWith(web + sep)) return route.abort();
      const data = await readFile(file).catch(() => null);
      if (!data) return route.fulfill({ status: 404 });
      return route.fulfill({ body: data, contentType: mime[extname(file)] || "application/octet-stream" });
    });
    await context.addInitScript(origin => {
      localStorage.setItem("asynchronia.socialBattles.v1", JSON.stringify({ enabled: true, apiOrigin: origin }));
      localStorage.setItem("asynchronia.spectator.v1", JSON.stringify({ enabled: true }));
    }, api);
    await page.goto(site + "/AsyncScene/");
    await enter(page);
    const key = await page.evaluate(async () => (await Game.SocialSession.ensureDeviceKey()).publicJwk);
    const device = "synthetic-device-" + person;
    const session = "synthetic-session-" + person;
    db.prepare("INSERT INTO gameplay_persons VALUES (?,?)").run(person, now - 10);
    db.prepare("INSERT INTO gameplay_identity_actor_security VALUES (?,0,0,NULL,?)").run(person, now - 10);
    db.prepare("INSERT INTO gameplay_identity_devices VALUES (?,?,0,?,NULL,?)")
      .run(device, person, JSON.stringify(key), now - 10);
    db.prepare("INSERT INTO gameplay_identity_sessions VALUES (?,?,?,?,0,0,0,?,?,NULL)")
      .run(session, person, device, api, now - 10, now + 3600000);
    return { page, signIn: () => page.evaluate(([s, origin]) => Game.SocialSession.setSession(s, origin), [session, api]) };
  }
  const clients = await Promise.all(["fighter-one", "fighter-two", "viewer-three"].map(profile));
  const [a, b, v] = clients.map(client => client.page);
  const proof = randomBytes(32).toString("base64url");
  assert.equal((await bindBattlePairFromOwnerPanel({ DB: env.DB, INVITED_OWNER_SERVICE_SECRET: proof }, proof, [
    { personId: "fighter-one", role: "cop", displayName: "Аня" },
    { personId: "fighter-two", role: "neutral", displayName: "Боря" }
  ])).outcome, "bound");
  now = Date.now();
  await Promise.all(clients.map(client => client.signIn()));
  const chat = page => page.locator("#chatLog");
  const card = page => chat(page).locator(".sb-card");
  const reload = async page => {
    // Finish already dispatched reads before unloading the WebKit document.
    // The commit and readback interruptions above are still injected in full.
    await Promise.all([...inFlight.get(page)].map(async r => (await r.response())?.finished()));
    await page.reload();
    await enter(page);
  };
  await chat(a).locator(".sb-opponent").selectOption("fighter-two");
  await chat(a).locator(".sb-challenge-btn").click();
  await card(a).locator(".sb-type-select").first().selectOption("N");
  await a.waitForFunction(() => document.querySelector('[data-mobile-count="battles"]').textContent === "1");
  assert.equal(await a.locator("#battlesBody > .hint:only-child").isVisible(), false);
  await capture(a, "choice");
  const phrase = await card(a).locator(".sb-own").first().innerText();
  assert.equal(phrase, playerLine("attack", 0, false));
  const plate = card(a).locator(".sb-own").first();
  for (const line of await card(a).locator(".sb-own").all()) {
    if (mobile) await line.tap();
    else await line.click();
    assert.equal(await line.evaluate(node => node.isContentEditable), false);
  }
  assert.equal(await card(a).locator(".sb-cancel-edit,.sb-editable").count(), 0);
  const defense = card(a).locator(".sb-type-select").last();
  await defense.selectOption("G");
  assert.equal(await card(a).locator(".sb-own").last().innerText(), playerLine("defense", 2, false));
  await defense.selectOption("S");
  // A valid draft from the editable client must never be silently replaced or sent.
  const oldText = "Свои слова ".repeat(24).trim();
  const oldCommand = "00000000-0000-4000-8000-000000000001";
  await a.evaluate(([text, commandId]) => {
    const key = Object.keys(sessionStorage).find(name => name.startsWith("asynchronia.socialBattles.draft."));
    const draft = JSON.parse(sessionStorage.getItem(key));
    draft.attack.text = text;
    draft.defense.text = "Мой ответ";
    sessionStorage.setItem(key, JSON.stringify({ ...draft, commandId }));
  }, [oldText, oldCommand]);
  await reload(a);
  const restore = card(a).getByRole("button", { name: "Вернуть готовые реплики" });
  await restore.waitFor();
  assert.ok((await card(a).innerText()).includes(oldText));
  assert.equal(await card(a).locator(".sb-commit,.sb-type-select,[contenteditable]").count(), 0);
  assert.ok(!requests.some(r => r.move));
  if (mobile) await restore.tap();
  else await restore.click();
  assert.equal(await plate.innerText(), phrase);
  assert.equal(await card(a).locator(".sb-own").last().innerText(), playerLine("defense", 0, false));
  assert.ok(!requests.some(r => r.move));
  await reload(a);
  await card(a).locator(".sb-commit").waitFor();
  assert.equal(await card(a).locator(".sb-own").first().innerText(), phrase);
  await card(a).locator(".sb-commit").click();
  await chat(a).locator(".sb-error").filter({ hasText: "Нет связи" }).waitFor();
  assert.equal(interrupted, 1);
  assert.equal(await card(a).locator(".sb-commit, .sb-own").count(), 0);
  assert.match(await card(a).locator(".sb-status").innerText(), /ход подтверждён/);
  await a.evaluate(() => Game.SocialBattles.controller.refresh());
  assert.equal(await chat(a).locator(".sb-error").count(), 0);
  const commits = requests.filter(r => r.method === "POST" && r.path.endsWith("/commit"));
  assert.deepEqual(commits.map(row => JSON.parse(row.body).replayed), [false, true]);
  assert.notEqual(commits[0].move.commandId, oldCommand);
  assert.deepEqual(commits[0].move, commits[1].move);
  assert.deepEqual(commits[0].move.textIntent, { attack: { offerId: "attack_N" }, defense: { offerId: "defense_S" } });
  assert.equal(db.prepare("SELECT count(*) n FROM gameplay_battle_text_commits").get().n, 1);
  await reload(b);
  await card(b).locator(".sb-commit").waitFor();
  assert.equal(await card(b).locator(".sb-c-hidden").count(), 2);
  assert.equal(await chat(v).locator(".sp-card, .sb-card").count(), 0);
  assert.equal(await v.locator("#socialVoteLinks > *").count(), 0);
  assert.ok(requests.filter(r => r.person !== "fighter-one").every(r => !r.body.includes(phrase)));
  await card(b).locator(".sb-type-select").first().selectOption("N");
  now = Date.now();
  await card(b).locator(".sb-commit").click();
  for (const p of [a, b]) {
    await card(p).locator(".sb-social").waitFor();
    assert.ok(!(await card(p).innerText()).includes(oldText));
    assert.equal(await card(p).locator(".sb-outcome").innerText(), "Ничья");
    assert.equal(await card(p).locator(".sb-plate").count(), 4);
    assert.equal(await card(p).locator(".sb-slot-title").allTextContents().then(names => names.join(", ")),
      p === a ? "Аня, Боря, Боря, Аня" : "Боря, Аня, Аня, Боря");
    assert.equal(await chat(p).locator(".sp-vote-button").count(), 0);
  }
  await card(b).locator(".sb-why").click();
  assert.ok(requests.filter(r => r.move).every(r =>
    Object.values(r.move.textIntent).every(slot => Object.keys(slot).join() === "offerId")));
  assert.ok(requests.every(r => !r.body.includes(oldText)));
  await card(b).locator(".sb-details").waitFor();
  assert.match(await card(b).locator(".sb-details").innerText(), /Наезд против «Спокойная защита»/);
  assert.doesNotMatch(await card(b).locator(".sb-details").innerText(), /undefined|NaN/);
  await capture(b, "details");
  const deadline = db.prepare("SELECT * FROM gameplay_social_vote_deadlines").get();
  assert.equal(deadline.deadline_at_ms - deadline.opened_at_ms, 60000);
  assert.equal(deadline.quorum, 7);
  await reload(v);
  const button = chat(v).locator(".sp-vote-button").first();
  await button.waitFor();
  const ballot = await chat(v).locator(".sp-card").elementHandle();
  await v.waitForFunction(() => document.querySelector('[data-mobile-count="events"]').textContent === "1");
  if (mobile) await v.locator("#mobileTabEvents").click();
  assert.equal(await v.locator("#eventsBody.mobile-empty-events-body > .pill:only-child").isVisible(), false);
  const events = v.locator("#eventsBlock #socialVoteLinks");
  await events.getByText("Показать в чате").click();
  await v.waitForFunction(() => document.activeElement?.classList.contains("sp-vote-button"));
  assert.ok(await ballot.evaluate(node => node === document.querySelector("#chatLog .sp-card")));
  assert.equal(await events.locator(".sp-vote-button").count(), 0);
  await capture(v, "vote");
  assert.equal(await chat(v).locator(".sb-commit,.sb-own,.sp-plate").count(), 0);
  await button.evaluate(node => { node.click(); node.click(); });
  await chat(v).locator(".sp-vote-confirmed").waitFor();
  await reload(v);
  await chat(v).getByText(/Твой голос учтён/).waitFor();
  assert.equal(await chat(v).locator(".sp-vote-button").count(), 0);
  assert.equal(requests.filter(r => r.method === "POST" && r.path.endsWith("/votes")).length, 1);
  assert.deepEqual(db.prepare("SELECT person_id,choice FROM gameplay_social_ballots").all()
    .map(r => [r.person_id, r.choice]), [["viewer-three", "A"]]);
  app = worker();
  now = deadline.deadline_at_ms - 1;
  await app.scheduled({}, env);
  assert.equal(db.prepare("SELECT status FROM gameplay_social_vote_deadlines").get().status, "open");
  if (mobile) {
    await chat(b).evaluate(node => { node.scrollTop = 0; });
    assert.ok(await chat(b).evaluate(node => node.scrollHeight - node.clientHeight > 40));
  }
  now = deadline.deadline_at_ms + 1;
  await app.scheduled({}, env);
  await app.scheduled({}, env);
  assert.equal(db.prepare("SELECT count(*) n FROM gameplay_social_npc_ballots").get().n, 6);
  if (mobile) {
    await b.evaluate(() => Game.SocialBattles.controller.refresh());
    await chat(b).locator(".sb-recognized-outcome").waitFor();
    assert.equal(await chat(b).evaluate(node => node.scrollTop), 0, "leave a reader of earlier lines in place");
  }
  const saved = () => db.prepare("SELECT * FROM gameplay_closed_draw_recognition").all();
  const beforeReload = saved();
  assert.equal(beforeReload.length, 1);
  const totals = db.prepare("SELECT count_a, count_b FROM gameplay_social_vote_deadlines").get();
  const score = [totals.count_a, totals.count_b].sort((l, r) => r - l).join(":");
  const winner = totals.count_a > totals.count_b ? "Аня" : "Боря";
  for (const p of [a, b, v]) {
    const label = p === v ? ".sp-recognized" : ".sb-recognized-outcome";
    await chat(p).locator(label).filter({ hasText: score }).waitFor();
    await reload(p);
    await chat(p).locator(label).filter({ hasText: score }).waitFor();
    assert.ok((await chat(p).locator(label).innerText()).includes(winner));
    assert.ok(await chat(p).locator(label).evaluate(node => {
      const box = node.closest("#chatLog").getBoundingClientRect();
      const line = node.getBoundingClientRect();
      return line.top >= box.top - 1 && line.bottom <= box.bottom + 1;
    }), "saved winner and score fit inside the visible chat after reload");
    await p.locator("#socialVoteLinks .sp-event-final").filter({ hasText: score }).waitFor({ state: "attached" });
    assert.equal(await p.locator("#socialVoteLinks button").count(), 0);
    assert.equal(await p.locator('[data-mobile-count="events"]').innerText(), "0");
    if (p !== v) {
      assert.equal(await p.locator('[data-mobile-count="battles"]').innerText(), "0");
      assert.ok((await card(p).locator(".sb-support").innerText()).includes(winner));
    }
    if (p !== b) await capture(p, p === a ? "result" : "viewer");
    assert.equal(await chat(p).locator(".sb-card, .sp-card").count(), 1);
    assert.equal(await chat(p).locator(".sp-vote-button,.sb-social").count(), 0);
    assert.ok(await chat(p).evaluate(node => node.scrollWidth <= node.clientWidth + 1));
  }
  // A returning player's controls share a header with the location picker.
  // This Worker has no login route. Even a rejected attempt must leave the
  // original chat, its saved result and the location picker intact.
  const login = v.locator("#returningInvitedEntry");
  if (!await v.evaluate(() => typeof navigator.credentials?.get === "function")) {
    assert.equal(await login.count(), 0, "do not offer passkey login on unsupported browsers");
    assert.ok(await v.evaluate(async origin =>
      !!await Game.SocialSession.returningInvitedSessionSnapshot(origin), api));
    // Some headless WebKit builds lack WebAuthn. Exercise only the panel's
    // event routing there. No credential can be created or returned.
    console.log("WebAuthn unavailable. Testing the returning panel with a rejecting credential stub.");
    await v.addInitScript(() => Object.defineProperty(navigator, "credentials", {
      value: { get: async () => { throw new Error("No test passkey"); } }
    }));
    await reload(v);
    await chat(v).locator(".sp-recognized").filter({ hasText: score }).waitFor();
  }
  const locations = v.locator("#locDropdown");
  const press = locator => mobile ? locator.tap() : locator.click();
  await press(login.getByRole("button", { name: "Войти снова" }));
  await login.getByRole("status").filter({ hasText: "Вход не обновлён" }).waitFor();
  assert.equal(requests.filter(r => r.path === "/v1/invited/login/start" && r.method === "POST").length, 1);
  await capture(v, "return");
  assert.equal(await locations.isVisible(), false);
  await press(login.getByRole("status"));
  assert.equal(await locations.isVisible(), false);
  await press(v.locator("#locPill"));
  await locations.waitFor({ state: "visible" });
  await press(v.locator("#locPill"));
  await locations.waitFor({ state: "hidden" });
  assert.equal(await chat(v).locator(".sp-recognized").filter({ hasText: score }).count(), 1);
  assert.deepEqual(saved(), beforeReload);
  assert.equal(db.prepare("SELECT count(*) n FROM gameplay_social_ballots").get().n, 1);
  assert.deepEqual(requests.filter(r => r.path.startsWith("/v1/battles") && r.status >= 500)
    .map(r => [r.person, r.method, r.status]), []);
  assert.deepEqual(errors, []);
});
