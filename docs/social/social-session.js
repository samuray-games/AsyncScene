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
  const SESSION_GENERATION_KEY = "sessionGeneration";
  const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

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
        Promise.resolve(fn(store)).then((value) => { out = value; }, reject);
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
  const putValue = (key, value) => kv("readwrite", (store) => { store.put(value, key); });
  function sessionGeneration(value) {
    if (value === undefined) return 0;
    if (!Number.isSafeInteger(value) || value < 0 || value >= Number.MAX_SAFE_INTEGER) {
      throw Error("INVALID_SESSION_GENERATION");
    }
    return value;
  }

  function readRequest(store, key) {
    return new Promise((resolve, reject) => {
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || Error("INDEXEDDB_READ_FAILED"));
    });
  }

  async function getSessionContext(apiOrigin) {
    if (typeof apiOrigin !== "string" || !apiOrigin) throw Error("INVALID_API_ORIGIN");
    const [session, generationValue] = await kv("readonly", (store) => Promise.all([
      readRequest(store, "session"),
      readRequest(store, SESSION_GENERATION_KEY),
    ]));
    const generation = sessionGeneration(generationValue);
    return Object.freeze({
      generation,
      hasSession: session !== undefined && session !== null,
      matchesApiOrigin: session === undefined || session === null || session.apiOrigin === apiOrigin,
      validSession: session === undefined || session === null
        || (typeof session.sessionId === "string" && SESSION_ID_PATTERN.test(session.sessionId)),
    });
  }

  function mutateSession(sessionId, apiOrigin, expectedGeneration, clear = false, contextGuard = null) {
    if (!clear && (typeof sessionId !== "string" || !SESSION_ID_PATTERN.test(sessionId))) {
      return Promise.reject(Error("INVALID_SESSION_ID"));
    }
    if (!clear && (typeof apiOrigin !== "string" || !apiOrigin)) {
      return Promise.reject(Error("INVALID_API_ORIGIN"));
    }
    if (expectedGeneration !== undefined
        && (!Number.isSafeInteger(expectedGeneration) || expectedGeneration < 0)) {
      return Promise.reject(Error("INVALID_SESSION_GENERATION"));
    }
    if (contextGuard !== null && typeof contextGuard !== "function") {
      return Promise.reject(Error("INVALID_SESSION_CONTEXT_GUARD"));
    }

    return openDb().then((db) => new Promise((resolve, reject) => {
      let tx;
      try { tx = db.transaction(STORE, "readwrite"); } catch (error) {
        db.close();
        reject(error);
        return;
      }
      const store = tx.objectStore(STORE);
      let sessionReady = clear;
      let generationReady = false;
      let priorSession;
      let nextGeneration;
      let changed = clear;
      let didWrite = false;
      let stale = false;
      let failure = null;

      function abort(error, isStale = false) {
        failure = error || null;
        stale = isStale;
        try { tx.abort(); } catch (_) {
          db.close();
          if (stale) resolve(false);
          else reject(failure || Error("INDEXEDDB_TX_ABORTED"));
        }
      }

      function applyWhenReady() {
        if (!sessionReady || !generationReady || didWrite || failure || stale) return;
        let currentGeneration;
        try { currentGeneration = sessionGeneration(generationValue); } catch (error) {
          abort(error);
          return;
        }
        if (expectedGeneration !== undefined && currentGeneration !== expectedGeneration) {
          abort(null, true);
          return;
        }
        if (contextGuard !== null) {
          let contextIsCurrent = false;
          try { contextIsCurrent = contextGuard() === true; } catch (_) {}
          if (!contextIsCurrent) {
            abort(null, true);
            return;
          }
        }
        if (currentGeneration >= Number.MAX_SAFE_INTEGER - 1) {
          abort(Error("SESSION_GENERATION_EXHAUSTED"));
          return;
        }
        nextGeneration = currentGeneration + 1;
        if (clear) {
          store.delete("session");
        } else {
          changed = !priorSession || priorSession.sessionId !== sessionId || priorSession.apiOrigin !== apiOrigin;
          store.put({ sessionId, apiOrigin }, "session");
        }
        store.put(nextGeneration, SESSION_GENERATION_KEY);
        didWrite = true;
      }

      let generationValue;
      let generationRequest;
      let sessionRequest;
      try {
        generationRequest = store.get(SESSION_GENERATION_KEY);
        generationRequest.onsuccess = () => {
          generationValue = generationRequest.result;
          generationReady = true;
          applyWhenReady();
        };
        generationRequest.onerror = () => abort(generationRequest.error || Error("INDEXEDDB_READ_FAILED"));

        if (!clear) {
          sessionRequest = store.get("session");
          sessionRequest.onsuccess = () => {
            priorSession = sessionRequest.result;
            sessionReady = true;
            applyWhenReady();
          };
          sessionRequest.onerror = () => abort(sessionRequest.error || Error("INDEXEDDB_READ_FAILED"));
        }
      } catch (error) {
        abort(error);
      }

      tx.oncomplete = () => {
        db.close();
        if (didWrite && (clear || changed)) {
          dropAllDrafts();
          announce();
        }
        resolve(expectedGeneration === undefined ? undefined : true);
      };
      tx.onerror = () => {};
      tx.onabort = () => {
        db.close();
        if (stale) resolve(false);
        else reject(failure || tx.error || Error("INDEXEDDB_TX_ABORTED"));
      };
    }));
  }

  async function ensureDeviceKey() {
    const existing = await getValue("deviceKey");
    if (existing && existing.privateKey && existing.publicJwk) return { publicJwk: existing.publicJwk };
    const pair = await root.crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]
    );
    const publicJwk = await root.crypto.subtle.exportKey("jwk", pair.publicKey);
    await putValue("deviceKey", { privateKey: pair.privateKey, publicJwk });
    return { publicJwk };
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
    await mutateSession(sessionId, apiOrigin);
  }

  async function setSessionIfGeneration(sessionId, apiOrigin, expectedGeneration) {
    return mutateSession(sessionId, apiOrigin, expectedGeneration);
  }

  function setSessionIfGenerationAndContext(sessionId, apiOrigin, expectedGeneration, contextGuard) {
    if (typeof contextGuard !== "function") {
      return Promise.reject(Error("INVALID_SESSION_CONTEXT_GUARD"));
    }
    return mutateSession(sessionId, apiOrigin, expectedGeneration, false, contextGuard);
  }

  async function getSession(apiOrigin) {
    const session = await getValue("session");
    if (!session || session.apiOrigin !== apiOrigin) return null;
    return { sessionId: session.sessionId };
  }

  async function clearSession() {
    await mutateSession(undefined, undefined, undefined, true);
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
    SIGNATURE_SCHEME, SESSION_EVENT, canonicalString, ensureDeviceKey,
    setSession, setSessionIfGeneration, setSessionIfGenerationAndContext,
    getSession, getSessionContext, clearSession, signRequest
  });
})(typeof window === "object" ? window : globalThis);
