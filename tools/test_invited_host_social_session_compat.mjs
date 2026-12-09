// Focused compatibility check for the invite host's generation-guarded session API.
// Uses only invented session IDs and browser-local IndexedDB on loopback.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SESSION_FILE = process.env.SOCIAL_SESSION_SOURCE_PATH
  || path.join(ROOT, "AsyncScene", "Web", "social", "social-session.js");

async function startStatic() {
  const source = await fs.readFile(SESSION_FILE, "utf8");
  const html = "<!doctype html><meta charset=\"utf-8\"><script src=\"/social-session.js\"></script>";
  const server = http.createServer((req, res) => {
    if (req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      return res.end(html);
    }
    if (req.url === "/social-session.js") {
      res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
      return res.end(source);
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    origin: "http://127.0.0.1:" + server.address().port,
    close: () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  };
}

test("invite host can commit only against the current session generation", async () => {
  const staticServer = await startStatic();
  let browser;
  let context;
  try {
    browser = await chromium.launch({ headless: true });
    context = await browser.newContext({ serviceWorkers: "block" });
    const blocked = [];
    const errors = [];
    await context.route("**/*", (route) => {
      const host = new URL(route.request().url()).hostname;
      if (host === "127.0.0.1") return route.continue();
      blocked.push(route.request().url());
      return route.abort("blockedbyclient");
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.goto(staticServer.origin + "/");
    const result = await page.evaluate(async (origin) => {
      const api = window.Game && window.Game.SocialSession;
      if (!api || typeof api.getSessionContext !== "function"
          || typeof api.setSessionIfGeneration !== "function") {
        throw Error("SESSION_GENERATION_API_MISSING");
      }
      const initial = await api.getSessionContext(origin);
      const accepted = await api.setSessionIfGeneration("synthetic_session_current_01", origin, initial.generation);
      const afterCommit = await api.getSessionContext(origin);
      const committedSession = await api.getSession(origin);
      const stale = await api.setSessionIfGeneration("synthetic_session_stale_0001", origin, initial.generation);
      const afterStale = await api.getSessionContext(origin);
      const afterStaleSession = await api.getSession(origin);
      await api.setSession("synthetic_session_ordinary_01", origin);
      const afterOrdinary = await api.getSessionContext(origin);
      const ordinarySession = await api.getSession(origin);
      await api.clearSession();
      const afterClear = await api.getSessionContext(origin);
      const clearedSession = await api.getSession(origin);
      return {
        initial, accepted, afterCommit, committedSession, stale, afterStale,
        afterStaleSession, afterOrdinary, ordinarySession, afterClear, clearedSession
      };
    }, staticServer.origin);

    assert.deepEqual(result.initial, {
      generation: 0, hasSession: false, matchesApiOrigin: true, validSession: true
    });
    assert.equal(result.accepted, true);
    assert.equal(result.afterCommit.generation, 1);
    assert.equal(result.afterCommit.hasSession, true);
    assert.deepEqual(result.committedSession, { sessionId: "synthetic_session_current_01" });
    assert.equal(result.stale, false);
    assert.equal(result.afterStale.generation, 1);
    assert.deepEqual(result.afterStaleSession, { sessionId: "synthetic_session_current_01" });
    assert.equal(result.afterOrdinary.generation, 2);
    assert.deepEqual(result.ordinarySession, { sessionId: "synthetic_session_ordinary_01" });
    assert.equal(result.afterClear.generation, 3);
    assert.equal(result.afterClear.hasSession, false);
    assert.equal(result.clearedSession, null);
    assert.deepEqual(blocked, []);
    assert.deepEqual(errors, []);
  } finally {
    if (context) await context.close();
    if (browser) await browser.close();
    await staticServer.close();
  }
});
