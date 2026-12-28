import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";

const SOURCE_REL = "AsyncScene/Web/social/ordinary-private-chat.local.mjs";
const SOURCE_BLOB = "212b2cbfcdf9458a672f41e40676c80b8ed85a36";
const ALLOWED_MODULES = new Set([
  "/AsyncScene/Web/social/ordinary-private-chat.local.mjs",
  "/AsyncScene/Web/social/ordinary-network-stickers.local.mjs",
  "/AsyncScene/Web/social/ordinary-message-actions.local.mjs",
  "/AsyncScene/Web/ui/ordinary-sticker-picker.mjs",
]);

function gitBlobSha(bytes) {
  return createHash("sha1")
    .update(Buffer.from(`blob ${bytes.length}\0`))
    .update(bytes)
    .digest("hex");
}

test("open ordinary private composer retains text and recipient after temporary local failure, then retries", async (t) => {
  const repo = process.env.ASYNC_SCENE_625_REPO;
  assert.ok(repo, "set ASYNC_SCENE_625_REPO to an existing #625 checkout; do not fetch or install");
  const sourcePath = path.resolve(repo, SOURCE_REL);
  const sourceBytes = readFileSync(sourcePath);
  assert.equal(gitBlobSha(sourceBytes), SOURCE_BLOB, "must use the exact #625 private composer entry point");

  const requireFromRepo = createRequire(path.join(repo, "package.json"));
  const { chromium } = requireFromRepo("playwright");
  const chromiumPath = process.env.CHROMIUM;
  assert.ok(chromiumPath, "use only an already available supported Chromium binary");

  const html = `<!doctype html><meta charset="utf-8"><body>
    <main id="networkMount"><section id="publicPanel"><div id="privatePreview" hidden></div></section></main>
    <script type="module">
      import { mountOrdinaryPrivateChat } from "/AsyncScene/Web/social/ordinary-private-chat.local.mjs";
      const target = document.getElementById("networkMount");
      const panel = document.getElementById("publicPanel");
      const privatePreview = document.getElementById("privatePreview");
      const seed = {
        messageId:"fixture-seed", channel:"private", kind:"text", state:"active",
        authorActorId:"ordinary-network-B", recipientActorId:"ordinary-network-A",
        authorDisplayName:"Бета", recipientDisplayName:"Альфа",
        content:{text:"Синтетическая исходная реплика"}, revision:1
      };
      const rows = [seed], calls = [], accepted = [];
      let connected = false;
      const api = {
        listOrdinaryPrivateMessages(after) {
          return Promise.resolve({
            messages: rows.slice(after), nextAfter: rows.length, hasMore:false, npcReplies:[]
          });
        },
        sendOrdinaryPrivateMessage(key, recipient, text) {
          calls.push({key, recipient, text});
          if (!connected) {
            const error = new Error("fixture temporary connection failure");
            error.code = "NETWORK_ERROR";
            return Promise.reject(error);
          }
          let message = accepted.find(item => item.key === key)?.message;
          if (!message) {
            message = {
              messageId:"fixture-confirmed-private-message", channel:"private", kind:"text", state:"active",
              authorActorId:"ordinary-network-A", recipientActorId:recipient,
              authorDisplayName:"Альфа", recipientDisplayName:"Бета",
              content:{text}, revision:1
            };
            accepted.push({key, message});
            rows.push(message);
          }
          return Promise.resolve({ok:true, clientOperationId:key, message});
        },
        dispose() {}
      };
      window.fixture = {calls, accepted, rows, setConnected(value) { connected = value; }};
      window.Game = {
        OrdinaryGameplayEntry: {
          networkMount: () => target,
          acceptsSession: id => id === "fictional-session-A"
        },
        SocialConfig: {ordinaryDraftConfig: () => ({privateChat:true})},
        SocialSession: {SESSION_EVENT:"fixture-session-change"},
        SocialApi: {create: () => api}
      };
      mountOrdinaryPrivateChat(
        target,
        {apiOrigin:location.origin, revisionChat:false, stickerChat:false},
        "fictional-session-A",
        "ordinary-network-A",
        {panel, privatePreview}
      );
      document.body.dataset.fixtureReady = "true";
    </script>
  </body>`;

  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/fixture") {
      res.writeHead(200, {"Content-Type":"text/html; charset=utf-8", "Cache-Control":"no-store"});
      res.end(html);
      return;
    }
    if (!ALLOWED_MODULES.has(url.pathname)) {
      res.writeHead(404);
      res.end();
      return;
    }
    try {
      const file = path.resolve(repo, `.${decodeURIComponent(url.pathname)}`);
      if (!file.startsWith(path.resolve(repo) + path.sep)) throw new Error("fixture path rejected");
      res.writeHead(200, {"Content-Type":"text/javascript; charset=utf-8", "Cache-Control":"no-store"});
      res.end(readFileSync(file));
    } catch {
      if (!res.headersSent) res.writeHead(404);
      res.end();
    }
  });

  let browser;
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    browser = await chromium.launch({executablePath:chromiumPath, headless:true});
    const page = await browser.newPage();
    const origin = "http://127.0.0.1:" + server.address().port;
    await page.route("**/*", route =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
    );
    await page.goto(origin + "/fixture", {waitUntil:"domcontentloaded"});
    await page.waitForSelector('body[data-fixture-ready="true"]');

    const contact = page.getByRole("button", {name:"Бета", exact:true});
    await contact.waitFor({state:"visible"});
    await contact.click();
    const input = page.locator('#ordinaryNetworkPrivateChat input[aria-label="Личное сетевое сообщение"]');
    const send = page.locator('#ordinaryNetworkPrivateChat button[type="submit"]');
    const status = page.locator('#ordinaryNetworkPrivateChat [role="status"]');
    const draft = "Фикстура: отправить после восстановления";
    await input.fill(draft);
    await send.click();
    await status.getByText("Не удалось подтвердить отправку.", {exact:true}).waitFor();
    assert.equal(await input.inputValue(), draft);
    assert.equal(await contact.getAttribute("aria-pressed"), "true");
    assert.equal(await send.isEnabled(), true);
    assert.equal(await page.evaluate(() => window.fixture.calls.length), 1);

    await page.evaluate(() => window.fixture.setConnected(true));
    await send.click();
    await page.waitForFunction(() =>
      document.querySelector('#ordinaryNetworkPrivateChat input[aria-label="Личное сетевое сообщение"]').value === ""
    );
    const confirmed = page.locator('#ordinaryNetworkPrivateChatLog [data-message-id="fixture-confirmed-private-message"]');
    await confirmed.waitFor({state:"visible"});
    assert.equal(await confirmed.count(), 1);
    assert.equal(await confirmed.locator("div").innerText(), draft);
    const observed = await page.evaluate(() => ({
      calls: window.fixture.calls,
      accepted: window.fixture.accepted.length
    }));
    assert.equal(observed.calls.length, 2);
    assert.equal(observed.calls[0].key, observed.calls[1].key);
    assert.equal(observed.calls[0].recipient, "ordinary-network-B");
    assert.equal(observed.calls[1].recipient, "ordinary-network-B");
    assert.equal(observed.calls[0].text, draft);
    assert.equal(observed.calls[1].text, draft);
    assert.equal(observed.accepted, 1);
  } finally {
    if (browser) await browser.close();
    if (server.listening) await new Promise(resolve => server.close(resolve));
  }
});
