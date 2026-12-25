// Social battles: device-bound session (K1 §1).
// The private signing key is created non-extractable and never leaves the browser.
// This prevents key theft but is NOT XSS protection: script running in the page can still
// request signatures while the page is open. Session creation (passkey login) is a separate
// module; this file only holds the device key and the server-issued session id.
(function (root) {
  "use strict";

  const DB_NAME = "asynchronia-social";
  const STORE = "kv";
  const SIGNATURE_SCHEME = "K1-SIG-V1";

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = root.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || Error("INDEXEDDB_OPEN_FAILED"));
    });
  }

  async function kv(mode, fn) {
    const db = await openDb();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const store = tx.objectStore(STORE);
        let out;
        Promise.resolve().then(() => fn(store)).then((value) => { out = value; }, (error) => {
          try { tx.abort(); } catch (_) {}
          reject(error);
        });
        tx.oncomplete = () => resolve(out);
        tx.onerror = () => reject(tx.error || Error("INDEXEDDB_TX_FAILED"));
        tx.onabort = () => reject(tx.error || Error("INDEXEDDB_TX_ABORTED"));
      });
    } finally {
      db.close();
    }
  }

  const getValue = (key) => kv("readonly", (store) => new Promise((resolve, reject) => {
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
  function readInStore(store, key) {
    return new Promise((resolve, reject) => {
      const request = store.get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  const sessionRevision = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
  function bumpRevision(store, value) {
    const revision = sessionRevision(value) + 1;
    if (!Number.isSafeInteger(revision)) throw Error("SESSION_REVISION_EXHAUSTED");
    store.put(revision, "sessionRevision");
  }
  function sameDevice(a, b) {
    return !!a && !!b && ["kty", "crv", "x", "y"].every(name => a[name] === b[name]);
  }

  async function ensureDeviceKey() {
    const existing = await getValue("deviceKey");
    if (existing && existing.privateKey && existing.publicJwk) return { publicJwk: existing.publicJwk };
    const pair = await root.crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]
    );
    const publicJwk = await root.crypto.subtle.exportKey("jwk", pair.publicKey);
    return await kv("readwrite", async store => {
      const current = await readInStore(store, "deviceKey");
      if (current?.privateKey && current.publicJwk) return { publicJwk: current.publicJwk };
      store.put({ privateKey: pair.privateKey, publicJwk }, "deviceKey");
      return { publicJwk };
    });
  }

  async function signInvitedDeviceChallenge(challenge, expectedDevice) {
    const key = await getValue("deviceKey");
    if (!key?.privateKey || !sameDevice(key.publicJwk, expectedDevice)) throw Error("INVITED_DEVICE_CHANGED");
    return base64url(await root.crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key.privateKey, challenge));
  }

  // Drafts are per account (K1 §1.3): a session change in this tab drops every draft.
  function dropAllDrafts() {
    try {
      const store = root.sessionStorage;
      for (let i = store.length - 1; i >= 0; i--) {
        const key = store.key(i);
        if (key && key.startsWith("asynchronia.socialBattles.draft.")) store.removeItem(key);
      }
    } catch (_) {}
  }

  // Session changes are announced so a mounted UI drops the previous account at once,
  // in this tab (event) and in other tabs of the same origin (BroadcastChannel).
  const SESSION_EVENT = "asynchronia:social-session-changed";
  let channel = null;
  try { channel = typeof window === "object" && typeof root.BroadcastChannel === "function" ? new root.BroadcastChannel("asynchronia-social-session") : null; } catch (_) { channel = null; }
  function announce() {
    try { root.dispatchEvent(new root.CustomEvent(SESSION_EVENT)); } catch (_) {}
    try { if (channel) channel.postMessage("changed"); } catch (_) {}
  }
  if (channel) channel.onmessage = () => { dropAllDrafts(); try { root.dispatchEvent(new root.CustomEvent(SESSION_EVENT)); } catch (_) {} };

  async function setSession(sessionId, apiOrigin) {
    if (typeof sessionId !== "string" || !/^[A-Za-z0-9_-]{16,128}$/.test(sessionId)) throw Error("INVALID_SESSION_ID");
    if (typeof apiOrigin !== "string" || !apiOrigin) throw Error("INVALID_API_ORIGIN");
    const changed = await kv("readwrite", async store => {
      const [prior, revision] = await Promise.all([readInStore(store, "session"), readInStore(store, "sessionRevision")]);
      if (prior?.sessionId === sessionId && prior.apiOrigin === apiOrigin) return false;
      bumpRevision(store, revision);
      store.put({ sessionId, apiOrigin }, "session");
      return true;
    });
    if (changed) { dropAllDrafts(); announce(); }
  }

  async function firstInvitedSessionRevision() {
    return await kv("readonly", async store => {
      const [session, revision] = await Promise.all([readInStore(store, "session"), readInStore(store, "sessionRevision")]);
      return session ? null : sessionRevision(revision);
    });
  }

  async function storeFirstInvitedSession({ sessionId, apiOrigin, expectedRevision, expectedDevice, isCurrent }) {
    if (typeof sessionId !== "string" || !/^[A-Za-z0-9_-]{16,128}$/.test(sessionId)
        || typeof apiOrigin !== "string" || !apiOrigin.startsWith("https://")
        || !Number.isSafeInteger(expectedRevision) || typeof isCurrent !== "function"
        || !isCurrent()) return false;
    const stored = await kv("readwrite", async store => {
      const [session, revision, key] = await Promise.all([
        readInStore(store, "session"), readInStore(store, "sessionRevision"), readInStore(store, "deviceKey"),
      ]);
      if (session || sessionRevision(revision) !== expectedRevision || !sameDevice(key?.publicJwk, expectedDevice)
          || !isCurrent()) return false;
      bumpRevision(store, revision);
      store.put({ sessionId, apiOrigin }, "session");
      return true;
    });
    if (stored) { dropAllDrafts(); announce(); }
    return stored;
  }

  async function returningInvitedSessionSnapshot(apiOrigin) {
    return await kv("readonly", async store => {
      const [session, revision, key] = await Promise.all([
        readInStore(store, "session"), readInStore(store, "sessionRevision"), readInStore(store, "deviceKey"),
      ]);
      if (session?.apiOrigin !== apiOrigin || typeof session.sessionId !== "string"
          || !key?.privateKey || !key.publicJwk) return null;
      return { previousSessionId: session.sessionId, revision: sessionRevision(revision), publicJwk: key.publicJwk };
    });
  }

  async function storeReturningInvitedSession({ sessionId, apiOrigin, snapshot, isCurrent }) {
    if (typeof sessionId !== "string" || !/^[A-Za-z0-9_-]{16,128}$/.test(sessionId)
        || !snapshot || sessionId === snapshot.previousSessionId
        || typeof apiOrigin !== "string" || !apiOrigin.startsWith("https://")
        || typeof isCurrent !== "function" || !isCurrent()) return false;
    const stored = await kv("readwrite", async store => {
      const [session, revision, key] = await Promise.all([
        readInStore(store, "session"), readInStore(store, "sessionRevision"), readInStore(store, "deviceKey"),
      ]);
      if (session?.apiOrigin !== apiOrigin || session.sessionId !== snapshot.previousSessionId
          || sessionRevision(revision) !== snapshot.revision || !sameDevice(key?.publicJwk, snapshot.publicJwk)
          || !isCurrent()) return false;
      bumpRevision(store, revision);
      store.put({ sessionId, apiOrigin }, "session");
      return true;
    });
    if (stored) { dropAllDrafts(); announce(); }
    return stored;
  }

  async function getSession(apiOrigin) {
    const session = await getValue("session");
    if (!session || session.apiOrigin !== apiOrigin) return null;
    return { sessionId: session.sessionId };
  }

  // Explicit device-local forget, never automatic and never a server revoke.
  // The snapshot fence avoids deleting a newer login from another tab.
  async function forgetLocalInvitedEntry({ apiOrigin, snapshot, isCurrent }) {
    const allowed = () => typeof isCurrent === "function" && isCurrent() &&
      root.Game?.SocialConfig?.legacyApiForLocalForget?.() === apiOrigin;
    if (!snapshot || !Number.isSafeInteger(snapshot.revision) || !allowed()) return false;
    const stored = await kv("readwrite", async store => {
      const [session, revision, key] = await Promise.all([
        readInStore(store, "session"), readInStore(store, "sessionRevision"), readInStore(store, "deviceKey"),
      ]);
      if (session?.apiOrigin !== apiOrigin || session.sessionId !== snapshot.previousSessionId ||
          sessionRevision(revision) !== snapshot.revision || !sameDevice(key?.publicJwk, snapshot.publicJwk) ||
          !allowed()) return false;
      bumpRevision(store, revision);
      store.delete("session");
      store.delete("deviceKey");
      return true;
    });
    if (stored) { dropAllDrafts(); announce(); }
    return stored;
  }

  async function clearSession() {
    await kv("readwrite", async store => {
      const revision = await readInStore(store, "sessionRevision");
      bumpRevision(store, revision);
      store.delete("session");
    });
    dropAllDrafts();
    announce();
  }

  function hex(buffer) {
    return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function base64url(buffer) {
    let s = "";
    for (const b of new Uint8Array(buffer)) s += String.fromCharCode(b);
    return root.btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function canonicalString({ method, path, bodySha256, nonce, timestamp, sessionId }) {
    return [SIGNATURE_SCHEME, method, path, bodySha256, nonce, String(timestamp), sessionId].join("\n");
  }

  async function signRequest({ method, path, bodyText, sessionId }) {
    const key = await getValue("deviceKey");
    if (!key || !key.privateKey) throw Error("DEVICE_KEY_MISSING");
    const enc = new TextEncoder();
    const bodySha256 = hex(await root.crypto.subtle.digest("SHA-256", enc.encode(bodyText || "")));
    const nonceBytes = new Uint8Array(16);
    root.crypto.getRandomValues(nonceBytes);
    const nonce = base64url(nonceBytes);
    const timestamp = Date.now();
    const message = canonicalString({ method, path, bodySha256, nonce, timestamp, sessionId });
    const signature = await root.crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" }, key.privateKey, enc.encode(message)
    );
    return {
      "Session-Id": sessionId,
      "Signature-Nonce": nonce,
      "Signature-Timestamp": String(timestamp),
      "Signature": base64url(signature)
    };
  }

  root.Game = root.Game || {};
  root.Game.SocialSession = Object.freeze({
    SIGNATURE_SCHEME, SESSION_EVENT, canonicalString, ensureDeviceKey, setSession, getSession, clearSession, signRequest,
    firstInvitedSessionRevision, signInvitedDeviceChallenge, storeFirstInvitedSession,
    returningInvitedSessionSnapshot, storeReturningInvitedSession, forgetLocalInvitedEntry
  });
})(typeof window === "object" ? window : globalThis);
