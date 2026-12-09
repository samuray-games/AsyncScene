// K2 spectator UI tests: public battle list, privacy (pre-reveal), and all visible states.
// Runs against the extended K2 mock (tools/mock_social_battle_server.mjs) on loopback only.
// Every non-loopback request is aborted at the network layer.
// Run: node --test tools/test_social_spectator_ui.mjs
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { startMockServer } from "./mock_social_battle_server.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEB = path.join(ROOT, "AsyncScene", "Web");
const TYPES = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml",
  ".ico": "image/x-icon", ".webp": "image/webp"
};

async function startStatic() {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (!url.pathname.startsWith("/AsyncScene/")) { res.writeHead(404); return res.end(); }
    const file = path.join(WEB, decodeURIComponent(url.pathname.slice("/AsyncScene/".length)) || "index.html");
    if (!file.startsWith(WEB)) { res.writeHead(403); return res.end(); }
    try {
      const data = await fs.readFile(file);
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(data);
    } catch (_) { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
}

const blocked = [];
const allPageErrors = [];

async function newSpectator(browser, { pageOrigin, apiOrigin, k1Flag = true, k2Flag = true }) {
  const context = await newGuardedContext(browser);
  if (k1Flag) {
    await context.addInitScript((api) => {
      localStorage.setItem("asynchronia.socialBattles.v1", JSON.stringify({ enabled: true, apiOrigin: api }));
    }, apiOrigin);
  }
  if (k2Flag) {
    await context.addInitScript(() => {
      localStorage.setItem("asynchronia.spectator.v1", JSON.stringify({ enabled: true }));
    });
  }
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => { const s = String(e); errors.push(s); allPageErrors.push(s); });
  const spectatorResponses = [];
  page.on("response", async (r) => {
    if (r.url().includes("scope=public") || (r.url().match(/\/v1\/battles\/[0-9a-f-]{36}$/) && r.request().method() === "GET")) {
      try { spectatorResponses.push({ url: r.url(), body: await r.text() }); } catch (_) {}
    }
  });
  await page.goto(pageOrigin + "/AsyncScene/index.html");
  await enterGame(page);
  return { context, page, errors, spectatorResponses };
}

async function enterGame(page) {
  const start = page.locator("#startScreen.active");
  try { await start.waitFor({ timeout: 3000 }); } catch (_) { return; }
  const nick = page.getByPlaceholder("Как тебя называть?");
  if (await nick.count()) await nick.fill("Наблюдатель");
  await page.click("#btnStart");
  await page.locator("#startScreen.active").waitFor({ state: "detached", timeout: 10000 })
    .catch(() => page.locator("#startScreen").waitFor({ state: "hidden", timeout: 10000 }));
}

async function login(page, mock, actorId) {
  const { publicJwk } = await page.evaluate(() => window.Game.SocialSession.ensureDeviceKey());
  const res = await fetch(mock.origin + "/__test__/sessions", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actorId, publicJwk })
  });
  const { sessionId } = await res.json();
  await page.evaluate(([sid, api]) => window.Game.SocialSession.setSession(sid, api), [sessionId, mock.origin]);
  await page.reload();
  await enterGame(page);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// All browser contexts must have loopback-only network isolation applied before navigation.
async function newGuardedContext(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
  await context.route("**/*", (route) => {
    const host = new URL(route.request().url()).hostname;
    if (host === "127.0.0.1") return route.continue();
    blocked.push(route.request().url());
    return route.abort("blockedbyclient");
  });
  return context;
}

// ---- Helper: create a full two-party battle via the K1 API ----
// Returns battleId.
async function runBattleViaApi(mock, actorA, actorB, triggerNone = true) {
  const { webcrypto } = await import("node:crypto");
  const { subtle } = webcrypto;

  async function makeSession(actorId) {
    const kp = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const publicJwk = await subtle.exportKey("jwk", kp.publicKey);
    const r = await fetch(mock.origin + "/__test__/sessions", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actorId, publicJwk })
    });
    const { sessionId } = await r.json();
    return { sessionId, privateKey: kp.privateKey };
  }

  async function sign(priv, method, path, bodyText, sessionId) {
    const { createHash } = await import("node:crypto");
    const { randomUUID } = await import("node:crypto");
    const nonce = Array.from(webcrypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
    const ts = String(Date.now());
    const bodySha256 = createHash("sha256").update(bodyText).digest("hex");
    const msg = ["K1-SIG-V1", method, path, bodySha256, nonce, ts, sessionId].join("\n");
    const sig = await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, priv, new TextEncoder().encode(msg));
    const sigB64 = Buffer.from(sig).toString("base64url");
    return { "session-id": sessionId, "signature-nonce": nonce, "signature-timestamp": ts, "signature": sigB64 };
  }

  async function apiReq(session, method, path, body) {
    const bodyText = body ? JSON.stringify(body) : "";
    const headers = await sign(session.privateKey, method, path, bodyText, session.sessionId);
    if (body) headers["Content-Type"] = "application/json";
    const r = await fetch(mock.origin + path, { method, headers, body: body ? bodyText : undefined });
    return r.json();
  }

  const sA = await makeSession(actorA);
  const sB = await makeSession(actorB);

  const { battleId } = await apiReq(sA, "POST", "/v1/battles", { opponentActorId: actorB, clientOperationId: "test-op-1" });

  // A commits with no word edit (triggers NONE if both commit without edit)
  const offers = (await apiReq(sA, "GET", "/v1/battles/" + battleId)).readyTextOffers.offers;
  const atkA = offers.find((o) => o.channel === "attack");
  const defA = offers.find((o) => o.channel === "defense");
  await apiReq(sA, "POST", "/v1/battles/" + battleId + "/commit", {
    commandId: "cmd-a-1",
    selection: { attackColor: "y", defenseColor: "y", attackType: atkA.tacticType, defenseType: defA.tacticType, role: "citizen" },
    textIntent: { attack: { offerId: atkA.offerId, finalText: atkA.text }, defense: { offerId: defA.offerId, finalText: defA.text } }
  });

  if (triggerNone) {
    // B commits without editing → trigger NONE → auto-finalized
    const viewB = await apiReq(sB, "GET", "/v1/battles/" + battleId);
    const offersB = viewB.readyTextOffers.offers;
    const atkB = offersB.find((o) => o.channel === "attack");
    const defB = offersB.find((o) => o.channel === "defense");
    await apiReq(sB, "POST", "/v1/battles/" + battleId + "/commit", {
      commandId: "cmd-b-1",
      selection: { attackColor: "y", defenseColor: "y", attackType: atkB.tacticType, defenseType: defB.tacticType, role: "citizen" },
      textIntent: { attack: { offerId: atkB.offerId, finalText: atkB.text }, defense: { offerId: defB.offerId, finalText: defB.text } }
    });
  }

  return battleId;
}

test("K2 spectator: visibility and pre-reveal privacy", async (t) => {
  const site = await startStatic();
  const mock = await startMockServer({ pageOrigin: site.origin });

  await mock.seedActor({ actorId: "actor-a", displayName: "Аня", allowedColors: ["y", "o"] });
  await mock.seedActor({ actorId: "actor-b", displayName: "Боря", allowedColors: ["y"] });
  await mock.seedActor({ actorId: "actor-c", displayName: "Вика", allowedColors: ["y"] });
  // actor-d/e: finalized battle (actor-a is in waiting battles and would hit RESERVATION_CONFLICT)
  await mock.seedActor({ actorId: "actor-d", displayName: "Дима", allowedColors: ["y"] });
  await mock.seedActor({ actorId: "actor-e", displayName: "Ева", allowedColors: ["y"] });
  // actor-f/g: used in the privacy test to avoid RESERVATION_CONFLICT with actor-a
  await mock.seedActor({ actorId: "actor-f", displayName: "Федя", allowedColors: ["y"] });
  await mock.seedActor({ actorId: "actor-g", displayName: "Гоша", allowedColors: ["y"] });
  // actor-h: account-switch target for R364 regression matrix
  await mock.seedActor({ actorId: "actor-h", displayName: "Хиль", allowedColors: ["y"] });

  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); await mock.close(); await site.close(); });

  await t.test("both flags off: no spectator block and no public API calls", async () => {
    const before = mock.log.length;
    const ctx = await newGuardedContext(browser);
    const page = await ctx.newPage();
    await page.goto(site.origin + "/AsyncScene/index.html");
    await enterGame(page);
    await page.waitForTimeout(600);
    assert.equal(await page.locator("#socialSpectatorBlock").count(), 0, "block absent with both flags off");
    const spectatorCalls = mock.log.slice(before).filter((e) => e.path.includes("scope=public") || e.path.match(/\/v1\/battles\/[0-9a-f-]{36}$/));
    assert.equal(spectatorCalls.length, 0, "no spectator API calls when flag off");
    await ctx.close();
  });

  await t.test("k2 flag off (k1 on, logged in): no spectator block, no spectator API calls", async () => {
    const before = mock.log.length;
    const spec = await newSpectator(browser, { pageOrigin: site.origin, apiOrigin: mock.origin, k1Flag: true, k2Flag: false });
    await login(spec.page, mock, "actor-c");
    await spec.page.waitForTimeout(600);
    assert.equal(await spec.page.locator("#socialSpectatorBlock").count(), 0, "spectator block absent when k2 off");
    const spectatorCalls = mock.log.slice(before).filter((e) => e.path.includes("scope=public"));
    assert.equal(spectatorCalls.length, 0, "no scope=public calls when k2 flag off");
    await spec.context.close();
  });

  await t.test("k1 flag off: spectator block stays hidden even if k2 flag is on", async () => {
    const before = mock.log.length;
    const ctx = await newGuardedContext(browser);
    await ctx.addInitScript(() => {
      localStorage.setItem("asynchronia.spectator.v1", JSON.stringify({ enabled: true }));
      // k1 flag NOT set
    });
    const page = await ctx.newPage();
    await page.goto(site.origin + "/AsyncScene/index.html");
    await enterGame(page);
    await page.waitForTimeout(600);
    assert.equal(await page.locator("#socialSpectatorBlock").count(), 0, "spectator block absent when k1 off");
    const k1OffCalls = mock.log.slice(before).filter((e) => e.path.includes("scope=public"));
    assert.equal(k1OffCalls.length, 0, "no scope=public calls when k1 flag off");
    await ctx.close();
  });

  // Create a battle that stays in "waiting" (only A commits) for pre-reveal privacy test.
  const { webcrypto } = await import("node:crypto");
  const { subtle } = webcrypto;
  async function makeApiSession(actorId) {
    const kp = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const publicJwk = await subtle.exportKey("jwk", kp.publicKey);
    const r = await fetch(mock.origin + "/__test__/sessions", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actorId, publicJwk })
    });
    const { sessionId } = await r.json();
    return { sessionId, privateKey: kp.privateKey };
  }
  async function sign(priv, method, apiPath, bodyText, sessionId) {
    const { createHash } = await import("node:crypto");
    const nonce = Array.from(webcrypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
    const ts = String(Date.now());
    const bodySha256 = createHash("sha256").update(bodyText).digest("hex");
    const msg = ["K1-SIG-V1", method, apiPath, bodySha256, nonce, ts, sessionId].join("\n");
    const sig = await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, priv, new TextEncoder().encode(msg));
    return { "session-id": sessionId, "signature-nonce": nonce, "signature-timestamp": ts, "signature": Buffer.from(sig).toString("base64url") };
  }
  async function apiReq(session, method, apiPath, body) {
    const bodyText = body ? JSON.stringify(body) : "";
    const headers = await sign(session.privateKey, method, apiPath, bodyText, session.sessionId);
    if (body) headers["Content-Type"] = "application/json";
    const r = await fetch(mock.origin + apiPath, { method, headers, body: body ? bodyText : undefined });
    return r.json();
  }

  const sA = await makeApiSession("actor-a");
  const sB = await makeApiSession("actor-b");

  // Battle in waiting state: created but neither side committed.
  const { battleId: waitingId } = await apiReq(sA, "POST", "/v1/battles",
    { opponentActorId: "actor-b", clientOperationId: "wait-op-1" });

  await t.test("waiting battle: spectator projection has phase=waiting, no dialogue, neutral vote", async () => {
    const proj = await apiReq(sA, "GET", "/v1/battles/" + waitingId);
    // sA is a participant — gets K1 projection, not K2
    // Check K2 spectator projection directly via node fetch with actor-c session
    const sC = await makeApiSession("actor-c");
    const sp = await apiReq(sC, "GET", "/v1/battles/" + waitingId);
    assert.equal(sp.phase, "waiting", "phase must be waiting");
    assert.ok(!sp.dialogue, "no dialogue in waiting state");
    assert.ok(!sp.mechanicalOutcome, "no mechanicalOutcome in waiting state");
    assert.deepEqual(sp.vote, { status: "none", eligible: false }, "neutral vote object present");
    assert.ok(!sp.socialOutcome, "no socialOutcome in waiting state");
    assert.ok(!sp.recognizedOutcome, "no recognizedOutcome in waiting state");
    assert.ok(!sp.finalScore, "no finalScore in waiting state");
    // Privacy: projection must not contain participant actorIds
    const bodyStr = JSON.stringify(sp);
    assert.ok(!bodyStr.includes("actor-a"), "actorId must not appear in spectator projection");
    assert.ok(!bodyStr.includes("actor-b"), "actorId must not appear in spectator projection");
  });

  await t.test("waiting battle: projectionVersion unchanged across commit events", async () => {
    const sC = await makeApiSession("actor-c");
    const before = (await apiReq(sC, "GET", "/v1/battles/" + waitingId)).projectionVersion;
    // A commits — per-side commit state is not public, projectionVersion must not change
    const offers = (await apiReq(sA, "GET", "/v1/battles/" + waitingId)).readyTextOffers.offers;
    const atkA = offers.find((o) => o.channel === "attack");
    const defA = offers.find((o) => o.channel === "defense");
    await apiReq(sA, "POST", "/v1/battles/" + waitingId + "/commit", {
      commandId: "cmd-wait-a",
      selection: { attackColor: "y", defenseColor: "y", attackType: atkA.tacticType, defenseType: defA.tacticType, role: "citizen" },
      textIntent: { attack: { offerId: atkA.offerId, finalText: atkA.text }, defense: { offerId: defA.offerId, finalText: defA.text } }
    });
    const after = (await apiReq(sC, "GET", "/v1/battles/" + waitingId)).projectionVersion;
    assert.equal(before, after, "projectionVersion must not change on a single-side commit");
    // Phase must still be waiting (B has not committed)
    const sp = await apiReq(sC, "GET", "/v1/battles/" + waitingId);
    assert.equal(sp.phase, "waiting");
    assert.ok(!sp.dialogue, "no dialogue until both commit");
  });

  // Create a battle that auto-finalizes with NONE trigger. Use d/e to avoid RESERVATION_CONFLICT
  // with actor-a already in a waiting battle above.
  const finalBattleId = await runBattleViaApi(mock, "actor-d", "actor-e", true);

  await t.test("F6 regression: rapid clicks do not accumulate extra poll loops", async () => {
    // Uses page.clock (fake timers) + a 400 ms route delay to force poll overlap.
    // Pre-fix: each click rescheduled its own timer → N clicks → N orphaned loops.
    // Post-fix: pollGen guard marks stale polls as no-ops; only the latest reschedules.
    const spec = await newSpectator(browser, { pageOrigin: site.origin, apiOrigin: mock.origin, k1Flag: true, k2Flag: true });

    // 400 ms delay on scope=public forces polls to still be in flight when we click.
    // Use route.fallback() so the context-level loopback guard remains in effect.
    await spec.page.route("**/v1/battles?scope=public*", async (route) => {
      await sleep(400);
      await route.fallback();
    });

    // Install fake clock before navigation so setTimeout is controlled from boot.
    await spec.page.clock.install();

    await login(spec.page, mock, "actor-c");
    // boot() → ctrl.start() → poll() fires immediately as a real fetch (400 ms real time).
    await sleep(600); // poll#0 completes; sets timer = setTimeout(poll, 10000) [fake time]

    const items = spec.page.locator("#socialSpectatorBlock .sp-item");
    assert.ok(await items.count() >= 1, "at least one battle item (finalBattleId) must exist");

    // 3 rapid clicks: each increments pollGen and fires poll() immediately.
    // All 3 are in flight simultaneously while the route delay is active.
    const item = items.first();
    await item.click();
    await item.click();
    await item.click();

    // Let all in-flight click-polls settle.
    await sleep(600);

    // Advance fake clock by POLL_MS + 1 ms to fire scheduled timers.
    // Post-fix: exactly 1 timer (from the winning generation).
    // Pre-fix: 3+ timers (each completed click-poll rescheduled its own).
    const beforeTick = mock.log.filter((e) => e.path.includes("scope=public")).length;
    await spec.page.clock.fastForward(10001);
    await sleep(600); // let timer-triggered poll(s) complete
    const afterTick = mock.log.filter((e) => e.path.includes("scope=public")).length;

    assert.equal(afterTick - beforeTick, 1,
      "exactly one scope=public call per POLL_MS after rapid clicks (F6): got " + (afterTick - beforeTick));
    await spec.context.close();
  });

  await t.test("post-commit battle: dialogue visible to spectator, no actorIds", async () => {
    const sC = await makeApiSession("actor-c");
    const sp = await apiReq(sC, "GET", "/v1/battles/" + finalBattleId);
    // Both actors committed, so phase is revealed or final (lifecycle auto-finalize may or may not apply).
    assert.ok(["revealed", "final"].includes(sp.phase), "phase is revealed or final after both commit: " + sp.phase);
    assert.ok(sp.dialogue, "dialogue present after both commit");
    assert.ok(sp.dialogue.A && sp.dialogue.A.attack && sp.dialogue.A.attack.text, "A attack text present");
    assert.ok(sp.dialogue.B && sp.dialogue.B.attack && sp.dialogue.B.attack.text, "B attack text present");
    assert.ok(sp.mechanicalOutcome, "mechanicalOutcome present");
    assert.ok(sp.vote, "vote object present");
    // Privacy
    const bodyStr = JSON.stringify(sp);
    assert.ok(!bodyStr.includes("actor-d"), "actorId D not in projection");
    assert.ok(!bodyStr.includes("actor-e"), "actorId E not in projection");
  });

  await t.test("public battle list: scope=public returns non-participant battles", async () => {
    const sC = await makeApiSession("actor-c");
    const list = await apiReq(sC, "GET", "/v1/battles?scope=public");
    assert.ok(Array.isArray(list.battles), "battles array present");
    assert.ok(list.battles.length >= 1, "at least one public battle");
    // All returned battles must have participantNames and phase
    for (const b of list.battles) {
      assert.ok(b.battleId, "battleId present");
      assert.ok(b.phase, "phase present");
      assert.ok(b.participantNames && b.participantNames.A && b.participantNames.B, "participantNames present");
      // Privacy: no actorIds in list items
      const str = JSON.stringify(b);
      assert.ok(!str.includes("actor-a") && !str.includes("actor-b"), "no actorIds in list");
    }
  });

  await t.test("scope=mine excludes battles where actor is not a participant", async () => {
    const sC = await makeApiSession("actor-c");
    const mine = await apiReq(sC, "GET", "/v1/battles?scope=mine");
    assert.ok(Array.isArray(mine.battles), "battles array");
    for (const b of mine.battles) {
      // c is not in any battle, so none should appear
      assert.fail("actor-c should not have any personal battles: " + b.battleId);
    }
    // Passes if loop body never executes (zero battles for actor-c)
  });

  await t.test("browser: spectator block mounts and shows public battles for a logged-in user", async () => {
    const spec = await newSpectator(browser, { pageOrigin: site.origin, apiOrigin: mock.origin, k1Flag: true, k2Flag: true });
    await login(spec.page, mock, "actor-c");
    // Wait for the spectator block to mount
    await spec.page.locator("#socialSpectatorBlock").waitFor({ timeout: 5000 });
    await sleep(1500); // let the first poll complete
    const block = spec.page.locator("#socialSpectatorBlock");
    assert.equal(await block.isVisible(), true);
    // Should show at least one battle item (the finalized battle from above)
    const items = block.locator(".sp-item");
    await items.first().waitFor({ timeout: 5000 });
    assert.ok(await items.count() >= 1, "at least one battle item in spectator block");
    await spec.context.close();
  });

  await t.test("browser: pre-reveal — spectator network response never contains texts, colors or actorIds", async () => {
    // Use actor-f/g to avoid RESERVATION_CONFLICT (actor-a is already in a waiting battle).
    const sF = await makeApiSession("actor-f");
    const createRes = await apiReq(sF, "POST", "/v1/battles",
      { opponentActorId: "actor-g", clientOperationId: "privacy-op-1" });
    assert.ok(createRes.battleId, "battle created for privacy test: " + JSON.stringify(createRes));
    const freshId = createRes.battleId;

    // actor-c watches as a spectator
    const spec = await newSpectator(browser, { pageOrigin: site.origin, apiOrigin: mock.origin, k1Flag: true, k2Flag: true });
    await login(spec.page, mock, "actor-c");
    await spec.page.locator("#socialSpectatorBlock").waitFor({ timeout: 5000 });
    await sleep(1500);

    // The public battle list must include the fresh battle.
    const listResp = spec.spectatorResponses.find((r) => r.url.includes("scope=public"));
    assert.ok(listResp, "at least one scope=public response captured");
    const list = JSON.parse(listResp.body);
    const listHasFresh = list.battles && list.battles.some((b) => b.battleId === freshId);
    assert.ok(listHasFresh, "fresh battle appears in spectator list");

    // For the per-battle spectator projection: fetch it directly via the browser's route.
    const perBattleResp = spec.spectatorResponses.find((r) => r.url.endsWith("/" + freshId));
    // If the browser didn't load it yet, fetch it now via node and check the raw body.
    const SECRET_F = "Есть вопрос, который надо закрыть.";
    const rawBody = perBattleResp
      ? perBattleResp.body
      : await (async () => {
          const sC2 = await makeApiSession("actor-c");
          const sp = await apiReq(sC2, "GET", "/v1/battles/" + freshId);
          return JSON.stringify(sp);
        })();
    const parsed = JSON.parse(rawBody);
    assert.equal(parsed.phase, "waiting", "pre-reveal phase is waiting");
    assert.ok(!parsed.dialogue, "no dialogue in waiting spectator response");
    assert.ok(!rawBody.includes(SECRET_F), "attack text absent from waiting spectator response");
    assert.ok(!rawBody.includes("actor-f"), "actorId F absent from spectator response");
    assert.ok(!rawBody.includes("actor-g"), "actorId G absent from spectator response");
    // Raw K1 phases must not appear
    assert.ok(!rawBody.includes('"created"'), "raw phase 'created' absent");
    assert.ok(!rawBody.includes('"committed"'), "raw phase 'committed' absent");
    // List response must also omit actorIds
    assert.ok(!listResp.body.includes("actor-f"), "actorId F absent from list response");
    assert.ok(!listResp.body.includes("actor-g"), "actorId G absent from list response");
    await spec.context.close();
  });

  await t.test("browser: revealed/final battle shows dialogue and outcome in DOM", async () => {
    const spec = await newSpectator(browser, { pageOrigin: site.origin, apiOrigin: mock.origin, k1Flag: true, k2Flag: true });
    await login(spec.page, mock, "actor-c");
    await spec.page.locator("#socialSpectatorBlock").waitFor({ timeout: 5000 });
    await sleep(1200);

    // Click the first item whose phase label is revealed or final (not waiting)
    const items = spec.page.locator("#socialSpectatorBlock .sp-item");
    await items.first().waitFor({ timeout: 3000 });
    // Find an item with "Результат ожидается" or "Итог признан" label
    const item = spec.page.locator("#socialSpectatorBlock .sp-item")
      .filter({ has: spec.page.locator(".sp-item-phase", { hasText: /Результат|Итог/ }) }).first();
    const revealedCount = await item.count();
    assert.ok(revealedCount >= 1, "at least one revealed/final battle must be in the list (d/e committed above)");
    await item.click();
    // Wait for the card to load
    await spec.page.locator("#socialSpectatorBlock .sp-card").waitFor({ timeout: 5000 });
    const card = spec.page.locator("#socialSpectatorBlock .sp-card").first();

    // Phase should show «Итог признан» (final) or at least some content
    const cardText = await card.innerText();
    assert.ok(cardText.length > 0, "card has content");
    // Should have dialogue plates
    const plates = card.locator(".sp-plate");
    assert.ok(await plates.count() >= 4, "four dialogue plates visible in revealed/final card");
    // Hidden plates must not be visible
    const hidden = card.locator(".sp-c-hidden");
    assert.equal(await hidden.count(), 0, "no hidden plates in a finalized battle");
    // Must show outcome text
    assert.match(cardText, /Механически:|Признанный итог:/, "outcome text present");
    await spec.context.close();
  });

  await t.test("R364 account-switch: DOM cleared synchronously when session changes to a different account", async () => {
    const spec = await newSpectator(browser, { pageOrigin: site.origin, apiOrigin: mock.origin, k1Flag: true, k2Flag: true });
    await login(spec.page, mock, "actor-c");
    const items = spec.page.locator("#socialSpectatorRoot .sp-item");
    await items.first().waitFor({ timeout: 5000 });
    assert.ok(await items.count() >= 1, "battles rendered for actor-c");

    // Register actor-h's session using the browser's own device key so signed requests succeed.
    const { publicJwk } = await spec.page.evaluate(() => window.Game.SocialSession.ensureDeviceKey());
    const hRes = await fetch(mock.origin + "/__test__/sessions", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actorId: "actor-h", publicJwk })
    });
    const { sessionId: hSessionId } = await hRes.json();

    // Add 500 ms route delay so we can observe the synchronous clear before the new poll completes.
    await spec.page.route("**/v1/battles?scope=public*", async (route) => {
      await sleep(500);
      await route.fallback();
    });

    // Switch accounts: inject actor-h session, then fire SESSION_EVENT.
    await spec.page.evaluate(([sid, api]) => window.Game.SocialSession.setSession(sid, api),
      [hSessionId, mock.origin]);
    const eventName = await spec.page.evaluate(() => window.Game.SocialSession.SESSION_EVENT);
    assert.ok(eventName, "SESSION_EVENT name defined");
    await spec.page.evaluate((ev) => window.dispatchEvent(new CustomEvent(ev)), eventName);

    // Synchronous clear must have run before the new poll's route delay expires.
    await sleep(50);
    const childCount = await spec.page.locator("#socialSpectatorRoot").evaluate((el) => el.children.length);
    assert.equal(childCount, 0,
      "R364 account-switch: DOM cleared synchronously on account change (previous account data must not remain visible)");

    // After the route delay, battles restore for actor-h.
    await sleep(700);
    assert.ok(await items.count() >= 1, "battles restored after account switch to actor-h");
    await spec.context.close();
  });

  await t.test("R364 disabled-flag: DOM cleared and pending enabled boot invalidated when feature flag turned off", async () => {
    const spec = await newSpectator(browser, { pageOrigin: site.origin, apiOrigin: mock.origin, k1Flag: true, k2Flag: true });
    await login(spec.page, mock, "actor-c");
    const items = spec.page.locator("#socialSpectatorRoot .sp-item");
    await items.first().waitFor({ timeout: 5000 });
    assert.ok(await items.count() >= 1, "battles rendered before flag disable");

    // Disable the K2 flag in localStorage (simulates runtime flag-off / logout scenario).
    await spec.page.evaluate(() => localStorage.removeItem("asynchronia.spectator.v1"));

    // Fire SESSION_EVENT: boot() reads disabled config, must clear DOM and increment bootSeq.
    const eventName = await spec.page.evaluate(() => window.Game.SocialSession.SESSION_EVENT);
    await spec.page.evaluate((ev) => window.dispatchEvent(new CustomEvent(ev)), eventName);

    // DOM must be synchronously cleared in the disabled branch before any return.
    await sleep(50);
    const childCount = await spec.page.locator("#socialSpectatorRoot").evaluate((el) => el.children.length);
    assert.equal(childCount, 0,
      "R364 disabled-flag: DOM must be cleared synchronously when feature flag is turned off");

    // No new spectator API calls should be made after flag is disabled.
    const callsBefore = mock.log.filter((e) => e.path.includes("scope=public")).length;
    await sleep(400);
    const callsAfter = mock.log.filter((e) => e.path.includes("scope=public")).length;
    assert.equal(callsAfter, callsBefore, "R364 disabled-flag: no scope=public calls after flag disabled");
    await spec.context.close();
  });

  await t.test("ordinary invitation CTA stays disabled until an explicit trusted handoff is injected", async () => {
    const spec = await newSpectator(browser, { pageOrigin: site.origin, apiOrigin: mock.origin, k1Flag: true, k2Flag: true });
    const button = spec.page.locator("#socialSpectatorRoot .sp-invite-button");
    await button.waitFor({ timeout: 5000 });
    assert.equal(await button.isDisabled(), true, "no host integration means no client login action");
    assert.match(await spec.page.locator(".sp-invite-status").innerText(), /пока недоступен/);

    await spec.page.evaluate(() => {
      window.__inviteHandoffCalls = 0;
      window.Game.SocialSpectator.setInviteSessionHandoff(async (...args) => {
        if (args.length !== 0) throw Error("INVITE_INPUT_MUST_NOT_BE_FORWARDED");
        window.__inviteHandoffCalls++;
        return false;
      });
    });
    await button.waitFor({ state: "visible" });
    assert.equal(await button.isDisabled(), false, "trusted handoff enables the CTA");
    await button.click();
    await spec.page.waitForFunction(() => window.__inviteHandoffCalls === 1);
    await spec.page.waitForFunction(() => document.querySelector(".sp-invite-status")?.textContent.includes("Не удалось принять"));
    assert.equal(await button.isDisabled(), false, "a rejected handoff can be retried");
    assert.equal(await spec.page.evaluate((api) => window.Game.SocialSession.getSession(api), mock.origin).then(session => session), null,
      "failed handoff does not install a session");

    await spec.page.evaluate(() => window.Game.SocialSpectator.setInviteSessionHandoff(async (...args) => {
      if (args.length !== 0) throw Error("INVITE_INPUT_MUST_NOT_BE_FORWARDED");
      window.__inviteHandoffCalls++;
      return true; // synthetic host result; no real invitation or session is used
    }));
    await button.waitFor({ state: "visible" });
    await button.click();
    await spec.page.waitForFunction(() => window.__inviteHandoffCalls === 2);
    await spec.page.waitForFunction(() => document.querySelector(".sp-invite-status")?.textContent.includes("Приглашение принято"));
    assert.equal(await button.isDisabled(), true, "accepted invitation cannot be submitted again from this prompt");
    await button.click({ timeout: 500 }).catch(() => {});
    assert.equal(await spec.page.evaluate(() => window.__inviteHandoffCalls), 2, "button does not replay accepted handoff");
    assert.deepEqual(spec.errors, [], "the invitation UI produces no page errors");
    await spec.context.close();
  });

  await t.test("R364 failed-poll: poll HTTP failure is swallowed; page survives and shows no stale data", async () => {
    const spec = await newSpectator(browser, { pageOrigin: site.origin, apiOrigin: mock.origin, k1Flag: true, k2Flag: true });
    await login(spec.page, mock, "actor-c");
    // Abort the very first scope=public request (simulates network failure on initial poll).
    await spec.page.route("**/v1/battles?scope=public*", (route) => route.abort("failed"), { times: 1 });
    // Reload to trigger a fresh boot with the aborted first poll.
    await spec.page.reload();
    await enterGame(spec.page);
    await sleep(600); // let the aborted poll settle
    // Page must have no uncaught errors from the failed poll.
    assert.deepEqual(spec.errors, [], "no page errors after failed initial poll");
    // The DOM must be in a clean empty state (not stale data from before reload).
    const root = spec.page.locator("#socialSpectatorRoot");
    // Block may or may not have mounted; if mounted, root must be empty or show login message.
    const mounted = await spec.page.locator("#socialSpectatorBlock").count();
    if (mounted) {
      const hasStaleItem = await root.locator(".sp-item").count();
      assert.equal(hasStaleItem, 0, "R364 failed-poll: no stale items in DOM after first-poll failure");
    }
    await spec.context.close();
  });

  await t.test("P2-1 regression: DOM cleared synchronously on SESSION_EVENT before new poll completes", async () => {
    const spec = await newSpectator(browser, { pageOrigin: site.origin, apiOrigin: mock.origin, k1Flag: true, k2Flag: true });
    await login(spec.page, mock, "actor-c");
    // Wait for battles to render (finalBattleId must appear)
    const items = spec.page.locator("#socialSpectatorRoot .sp-item");
    await items.first().waitFor({ timeout: 5000 });
    assert.ok(await items.count() >= 1, "battles rendered before session event");

    // Delay the next scope=public poll by 500 ms so we can observe the synchronous clear.
    // route.fallback() keeps the context-level loopback guard in effect.
    await spec.page.route("**/v1/battles?scope=public*", async (route) => {
      await sleep(500);
      await route.fallback();
    });

    // Fire SESSION_EVENT to simulate account switch / session change.
    const eventName = await spec.page.evaluate(() => window.Game.SocialSession.SESSION_EVENT);
    assert.ok(eventName, "SESSION_EVENT name must be defined on Game.SocialSession");
    await spec.page.evaluate((ev) => window.dispatchEvent(new CustomEvent(ev)), eventName);

    // The synchronous DOM clear in boot() must have run before the first await (getSession).
    // 50 ms is well within the 500 ms route delay window.
    await sleep(50);
    const childCount = await spec.page.locator("#socialSpectatorRoot").evaluate((el) => el.children.length);
    assert.equal(childCount, 0,
      "P2-1: DOM must be synchronously cleared on session event (previous account data must not remain visible during session lookup)");

    // After the route delay, the new poll completes and battles are restored.
    await sleep(700);
    assert.ok(await items.count() >= 1, "battles restored after new poll completes post-event");
    await spec.context.close();
  });

  await t.test("no page errors across all runs", () => {
    // allPageErrors is populated by newSpectator calls that push into the shared array.
    assert.deepEqual(allPageErrors, [], "no uncaught page errors in any spectator context");
  });

  console.log(`blocked non-loopback: ${blocked.length} to ${[...new Set(blocked.map((u) => { try { return new URL(u).hostname; } catch (_) { return u; } }))].join(", ") || "(none)"}`);
});
