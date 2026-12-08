// Offline integration of the real spectator controller and a pinned, externally supplied social-api.js.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import { setImmediate } from "node:timers/promises";

const fixturePath = process.env.SOCIAL_API_FIXTURE;
assert.ok(fixturePath, "Set SOCIAL_API_FIXTURE to the exact reviewed #559 social-api.js");
const transport = readFileSync(fixturePath);
const blobHash = createHash("sha1").update("blob " + transport.length + "\0").update(transport).digest("hex");
assert.equal(blobHash, "feb7b13cfa42dcb0fea7471016b21f050a4d1ff8",
  "Use the real #559 social-api.js from 157dd678af564d8d32c4b2a5ce53067127638fe8");
const spectator = readFileSync(new URL("../AsyncScene/Web/social/social-spectator-ui.js", import.meta.url), "utf8");
const origin = "https://unit.invalid";
const sessionId = "synthetic-spectator";
const battleId = "11111111-1111-4111-8111-111111111111";
const battlePath = "/v1/battles/" + battleId;
const ballotPath = battlePath + "/votes";
const names = { A: "Аня", B: "Боря" };

class Node {
  children = [];
  parentNode = null;
  className = "";
  attrs = new Map();
  handlers = new Map();
  text = "";
  constructor(root = false) { this.root = root; }
  get isConnected() { return this.root || !!this.parentNode?.isConnected; }
  get textContent() { return this.text + this.children.map((child) => child.textContent).join(""); }
  set textContent(text) { this.replaceChildren(); this.text = text; }
  append(...nodes) { this.insertBeforeAll(this.children.length, nodes); }
  insertBefore(node, ref) { this.insertBeforeAll(this.children.indexOf(ref), [node]); }
  insertBeforeAll(i, nodes) {
    for (const node of nodes) {
      node.parentNode = this;
      this.children.splice(i++, 0, node);
    }
  }
  replaceChildren(...nodes) {
    for (const node of this.children) node.parentNode = null;
    this.children.length = 0;
    this.text = "";
    this.append(...nodes);
  }
  *all() {
    for (const child of this.children) { yield child; yield* child.all(); }
  }
  setAttribute(name, value) { this.attrs.set(name, String(value)); }
  getAttribute(name) { return this.attrs.get(name) ?? null; }
  addEventListener(name, callback) { this.handlers.set(name, callback); }
  async click() {
    assert.ok(this.isConnected && !this.disabled, "fixture only clicks enabled, attached buttons");
    return this.handlers.get("click")?.();
  }
  querySelector(selector) { return find(this, selector)[0] ?? null; }
}

function find(node, selector) {
  return [...node.all()].filter((n) => n.className.split(/\s+/).includes(selector.slice(1)));
}

async function fixture({ lostResponse }) {
  const html = new Node(true);
  const anchor = new Node();
  anchor.id = "socialBattlesBlock";
  html.append(anchor);
  const document = {
    readyState: "loading",
    addEventListener() {},
    createElement: () => new Node(),
    getElementById: (id) => [...html.all()].find((node) => node.id === id) ?? null
  };
  const signed = [];
  const posted = [];
  const unexpected = [];
  let battleReads = 0;
  let authoritativeChoice;
  const summary = { battleId, phase: "revealed", participantNames: names };
  const response = (body) => ({ ok: true, json: async () => body });
  const window = {
    document,
    localStorage: { getItem: () => '{"enabled":true}' },
    addEventListener() {},
    Game: {
      SocialConfig: { read: () => ({ enabled: true, apiOrigin: origin }) },
      SocialSession: {
        SESSION_EVENT: "session-change",
        getSession: async () => ({ sessionId }),
        signRequest: async (terms) => {
          signed.push(terms);
          return { "Session-Id": terms.sessionId, "X-Synthetic-Signature": String(signed.length) };
        }
      }
    },
    fetch: async (url, init) => {
      if (url === origin + "/v1/battles?scope=public" && init.method === "GET") return response({ battles: [summary] });
      if (url === origin + battlePath && init.method === "GET") {
        battleReads++;
        return response({ ...summary, vote: { status: "open", eligible: true,
          ...(authoritativeChoice ? { myBallot: authoritativeChoice } : {}) } });
      }
      if (url === origin + ballotPath && init.method === "POST") {
        posted.push({ body: init.body, sessionId: init.headers["Session-Id"], proof: init.headers["X-Synthetic-Signature"] });
        if (lostResponse) throw new TypeError("synthetic acknowledgement lost");
        return response({ choice: "A", replayed: false });
      }
      unexpected.push([url, init.method]);
      throw new Error("Unrecognized synthetic request");
    }
  };
  const context = { window, setTimeout: () => 1, clearTimeout() {} };
  runInNewContext(transport.toString("utf8"), context, { filename: "pinned-social-api.js" });
  // Reuse the realm created by the transport rather than substituting the API.
  runInNewContext(spectator, context, { filename: "social-spectator-ui.js" });
  await window.Game.SocialSpectator.boot();
  await find(html, ".sp-item")[0].click();
  await setImmediate();
  return {
    signed, posted, unexpected,
    get battleReads() { return battleReads; },
    get card() { return find(html, ".sp-card")[0]; },
    controls: () => find(html, ".sp-vote-button"),
    async refresh(choice) {
      authoritativeChoice = choice;
      await window.Game.SocialSpectator.getActive().start();
      await setImmediate();
    }
  };
}

function assertSinglePost(app) {
  assert.deepEqual(app.unexpected, []);
  const ballotSignatures = app.signed.filter((terms) => terms.method === "POST");
  assert.equal(ballotSignatures.length, 1);
  assert.equal(ballotSignatures[0].path, ballotPath);
  assert.equal(ballotSignatures[0].bodyText, '{"choice":"A"}');
  assert.equal(ballotSignatures[0].sessionId, sessionId);
  assert.deepEqual(app.posted, [{ body: '{"choice":"A"}', sessionId, proof: String(app.signed.indexOf(ballotSignatures[0]) + 1) }]);
}

test("spectator confirms the actual transport's matching receipt", async () => {
  const app = await fixture({ lostResponse: false });
  assert.equal(app.controls().length, 2);
  await app.controls()[0].click();
  await setImmediate();
  assertSinglePost(app);
  assert.match(app.card.textContent, /Твой голос учтён: за Аня/);
  assert.equal(app.controls().length, 0);
});

test("lost transport response makes one signed POST and awaits the spectator's authoritative ballot", async () => {
  const app = await fixture({ lostResponse: true });
  const before = app.battleReads;
  await app.controls()[0].click();
  await setImmediate();
  assertSinglePost(app);
  assert.ok(app.battleReads > before, "the card reread the authoritative status");
  assert.equal(app.controls().length, 0);
  assert.match(app.card.textContent, /Проверяем, был ли учтён голос/);
  assert.doesNotMatch(app.card.textContent, /Твой голос учтён/);

  await app.refresh();
  assert.equal(app.controls().length, 0);
  assert.doesNotMatch(app.card.textContent, /Твой голос учтён/);
  await app.refresh("A");
  assert.match(app.card.textContent, /Твой голос учтён: за Аня/);
  assert.equal(app.controls().length, 0);
  assertSinglePost(app);
});
