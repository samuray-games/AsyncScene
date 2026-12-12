import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { createInvitedEntryHttpAdapter } from "../gameplay-server/production/invited-entry-http-adapter.mjs";
const read = path => fs.readFileSync(new URL("../" + path, import.meta.url), "utf8");
const source = read("docs/social/invited-viewer-entry.js");
const origin = "https://api.example.test";
const token = "T".repeat(43);

function make({ hash = "#invite=" + token, enabled = true, existing = false,
  transport = null, login = () => ({ outcome: "committed", sessionId: "session_000000000001" }) } = {}) {
  const handlers = new Map(), sent = [], stored = [], ceremonies = [];
  function element() {
    return { children: [], textContent: "", append(...nodes) { this.children.push(...nodes); },
      remove() {}, setAttribute() {}, addEventListener(name, cb) { this[name] = cb; } };
  }
  const mount = { parentNode: { insertBefore(node) { mount.panel = node; } } };
  const jwk = { kty: "EC", crv: "P-256", x: "example-x", y: "example-y", ext: true, key_ops: ["verify"] };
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
      async signInvitedDeviceChallenge(raw, expected) { assert.deepEqual([...raw], [1,2,3]); assert.equal(expected, jwk); return "S".repeat(86); },
      async storeFirstInvitedSession(data) { if (data.isCurrent()) stored.push(data); return data.isCurrent(); },
    } },
    async fetch(url, request) {
      assert.ok(url.startsWith(origin + "/v1/invited/"));
      assert.equal(request.credentials, "omit");
      assert.equal(request.redirect, "error");
      const path = new URL(url).pathname;
      sent.push([path, JSON.parse(request.body)]);
      if (transport) return await transport(url, request);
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
  for (const [, payload] of h.sent.slice(0, 2)) {
    assert.deepEqual(Object.keys(payload.devicePublicJwk).sort(), ["crv", "kty", "x", "y"]);
  }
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

test("ordinary first entry speaks the current production HTTP adapter contract", async () => {
  const pageOrigin = "https://game.example.test";
  const registrationCeremony = "registration_00000001";
  const loginCeremony = "login_ceremony_000001";
  const sessionId = "session_000000000002";
  const keyDigest = "a".repeat(64), ceremonyDigest = "b".repeat(64);
  const loginChallenge = Buffer.alloc(32, 5).toString("base64url");
  const expiresAtMs = Date.now() + 30_000;
  const inputs = [], responses = [];
  const handle = createInvitedEntryHttpAdapter({
    gameKey: "test-game",
    expectedDestinationOrigin: origin,
    allowedPageOrigins: [pageOrigin],
    async beginRegistration(input) {
      inputs.push(["begin", input]);
      return { outcome: "pending", ceremonyId: registrationCeremony, devicePublicKeySha256: keyDigest,
        deviceKeyChallenge: "AQID", expiresAtMs,
        publicKey: { challenge: "AQID", rp: { id: "example.test" }, user: { id: "AA" } } };
    },
    registrationAuthority: Object.freeze({ async register(input) {
      inputs.push(["register", input]);
      return { outcome: "registered", loginCeremony: {
        ceremonyId: loginCeremony, challenge: loginChallenge, ceremonyDigest, expiresAtMs,
      } };
    } }),
    loginComposition: Object.freeze({ async finishInvitedLoginV1(input) {
      inputs.push(["login", input]);
      return { outcome: "committed", sessionId };
    } }),
  });
  const h = make({ async transport(url, opts) {
    const headers = new Headers(opts.headers);
    headers.set("Origin", pageOrigin);
    const response = await handle(new Request(url, { method: opts.method, headers, body: opts.body }));
    responses.push([response?.status, response?.headers.get("Access-Control-Allow-Origin")]);
    return response;
  } });
  await h.click(); await h.click(); await h.click();
  assert.deepEqual(responses, [[200, pageOrigin], [200, pageOrigin], [200, pageOrigin]]);
  assert.deepEqual(inputs.map(([stage]) => stage), ["begin", "register", "login"]);
  assert.equal(inputs[0][1].inviteToken, token);
  assert.equal(inputs[1][1].gameKey, "test-game");
  assert.equal(inputs[1][1].proofEnvelope.ceremonyId, registrationCeremony);
  assert.equal(inputs[1][1].credentialEnrollmentEnvelope.votingKeyProofEnvelope.signatureBase64url.length, 86);
  assert.equal(inputs[2][1].ceremonyId, loginCeremony);
  assert.equal(inputs[2][1].ceremonyDigest, ceremonyDigest);
  assert.equal(inputs[2][1].devicePublicKeySha256, keyDigest);
  assert.equal(JSON.parse(new TextDecoder().decode(inputs[2][1].assertionBytes)).type, "public-key");
  assert.equal(h.stored.length, 1);
  assert.equal(h.stored[0].sessionId, sessionId);
});
