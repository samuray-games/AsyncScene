import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
const read = path => fs.readFileSync(new URL("../" + path, import.meta.url), "utf8");
const source = read("docs/social/invited-viewer-entry.js");
const origin = "https://api.example.test";
const token = "T".repeat(43);

function make({ hash = "#invite=" + token, enabled = true, existing = false,
  login = () => ({ outcome: "committed", sessionId: "session_000000000001" }) } = {}) {
  const handlers = new Map(), sent = [], stored = [], ceremonies = [];
  function element() {
    return { children: [], textContent: "", append(...nodes) { this.children.push(...nodes); },
      remove() {}, setAttribute() {}, addEventListener(name, cb) { this[name] = cb; } };
  }
  const mount = { parentNode: { insertBefore(node) { mount.panel = node; } } };
  const jwk = { kty: "EC", crv: "P-256", x: "example-x", y: "example-y" };
  const id = "AA";
  const challenge = "AQID";
  const key = (create) => ({
    id, rawId: Uint8Array.of(0), type: "public-key",
    response: { clientDataJSON: Uint8Array.of(1), ...(create
      ? { attestationObject: Uint8Array.of(2) }
      : { authenticatorData: Uint8Array.of(3), signature: Uint8Array.of(4) }) },
  });
  const window = {
    location: { hash, pathname: "/AsyncScene/", search: "" }, history: { replaceState() {} }, URL, atob, btoa,
    document: { readyState: "complete", createElement: element,
      getElementById: name => name === "battlesBlock" ? mount : null },
    addEventListener(name, fn) { handlers.set(name, fn); }, removeEventListener(name) { handlers.delete(name); },
    navigator: { credentials: {
      async create(options) { ceremonies.push(["create", [...options.publicKey.challenge]]); return key(true); },
      async get(options) { ceremonies.push(["get", [...options.publicKey.challenge]]); return key(false); },
    } },
    Game: { SocialConfig: { read: () => ({ enabled, apiOrigin: origin }) }, SocialSession: {
      firstInvitedSessionRevision: async () => existing ? null : 2,
      ensureDeviceKey: async () => ({ publicJwk: jwk }),
      async signInvitedDeviceChallenge(raw, expected) { assert.deepEqual([...raw], [1,2,3]); assert.equal(expected, jwk); return "device-signature"; },
      async storeFirstInvitedSession(data) { if (data.isCurrent()) stored.push(data); return data.isCurrent(); },
    } },
    async fetch(url, request) {
      assert.ok(url.startsWith(origin + "/v1/invited/"));
      assert.equal(request.credentials, "omit");
      assert.equal(request.redirect, "error");
      const path = new URL(url).pathname;
      sent.push([path, JSON.parse(request.body)]);
      const common = { ceremonyId: "ceremony_000000000001", expiresAtMs: Date.now() + 30_000 };
      const payload = path.endsWith("/start")
        ? { ...common, outcome: "pending", devicePublicKeySha256: "a".repeat(64), deviceKeyChallenge: challenge,
          publicKey: { challenge, rp: { id: "example.test" }, user: { id } } }
        : path.endsWith("/registration")
          ? { outcome: "registered", loginCeremony: { ...common, ceremonyDigest: "b".repeat(64), challenge } }
          : login(window);
      return { ok: true, json: async () => payload };
    },
  };
  vm.runInNewContext(source, { window, URL, TextEncoder });
  return { mount, sent, stored, ceremonies, click: () => mount.panel.children[1].click() };
}

test("mirrors match and the entry makes no request unless a link and approved configuration are present", async () => {
  assert.equal(read("AsyncScene/Web/social/invited-viewer-entry.js"), source);
  assert.equal(read("AsyncScene/Web/social/social-session.js"), read("docs/social/social-session.js"));
  for (const options of [{ hash: "" }, { enabled: false }]) {
    const h = make(options);
    assert.equal(h.mount.panel, undefined);
    assert.deepEqual(h.sent, []);
  }
});
test("the ordinary page hands the server ceremony to login and stores only its committed reply", async () => {
  const h = make();
  assert.deepEqual(h.sent, []);
  await h.click(); await h.click(); await h.click();
  assert.deepEqual(h.sent.map(([p]) => p), ["/v1/invited/registration/start", "/v1/invited/registration", "/v1/invited/login"]);
  assert.deepEqual(h.ceremonies, [["create", [1,2,3]], ["get", [1,2,3]]]);
  assert.equal(h.sent[2][1].ceremonyDigest, "b".repeat(64));
  assert.equal(h.sent[2][1].devicePublicKeySha256, "a".repeat(64));
  assert.equal(h.stored.length, 1);
  assert.equal(h.stored[0].sessionId, "session_000000000001");
  assert.equal(h.stored[0].expectedRevision, 2);
});
test("an existing session, invalid server completion, or changed link never writes a session", async () => {
  const loggedIn = make({ existing: true });
  await loggedIn.click();
  assert.equal(loggedIn.sent.length, 0);
  const missing = make({ login: () => ({ outcome: "already_committed" }) });
  await missing.click(); await missing.click(); await missing.click();
  assert.equal(missing.stored.length, 0);
  const stale = make({ login: window => {
    window.location.hash = "#something-else";
    return { outcome: "committed", sessionId: "session_000000000001" };
  } });
  await stale.click(); await stale.click(); await stale.click();
  assert.equal(stale.stored.length, 0);
});
