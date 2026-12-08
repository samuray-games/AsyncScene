// Invited spectator login: guarded receipt-to-session transition.
(function (root) {
  "use strict";

  const SESSION_ID = /^[A-Za-z0-9_-]{16,128}$/u;
  const LOGIN_OUTCOMES = Object.freeze([
    "committed",
    "already_committed",
    "rejected",
    "unavailable",
  ]);

  function isPlainRecord(value) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  }

  function exactSnapshot(value, fields) {
    if (!isPlainRecord(value)) return null;
    const keys = Reflect.ownKeys(value);
    if (keys.length !== fields.length
        || keys.some(key => typeof key !== "string" || !fields.includes(key))) {
      return null;
    }

    const snapshot = Object.create(null);
    for (const field of fields) {
      const descriptor = Object.getOwnPropertyDescriptor(value, field);
      if (!descriptor
          || !Object.hasOwn(descriptor, "value")
          || descriptor.get !== undefined
          || descriptor.set !== undefined) {
        return null;
      }
      Object.defineProperty(snapshot, field, {
        value: descriptor.value,
        enumerable: true,
      });
    }
    return Object.freeze(snapshot);
  }

  function validHttpsOrigin(value) {
    if (typeof value !== "string" || value.length > 512) return false;
    try {
      const parsed = new URL(value);
      return parsed.protocol === "https:"
        && parsed.origin === value
        && parsed.username === ""
        && parsed.password === ""
        && parsed.pathname === "/"
        && parsed.search === ""
        && parsed.hash === "";
    } catch {
      return false;
    }
  }

  function inspectTrustedResult(value) {
    try {
      if (!isPlainRecord(value)) return Object.freeze({ outcome: "rejected" });
      const outcomeDescriptor = Object.getOwnPropertyDescriptor(value, "outcome");
      if (!outcomeDescriptor
          || !Object.hasOwn(outcomeDescriptor, "value")
          || outcomeDescriptor.get !== undefined
          || outcomeDescriptor.set !== undefined
          || !LOGIN_OUTCOMES.includes(outcomeDescriptor.value)) {
        return Object.freeze({ outcome: "rejected" });
      }

      const outcome = outcomeDescriptor.value;
      if (outcome === "committed") {
        const snapshot = exactSnapshot(value, ["outcome", "sessionId"]);
        if (!snapshot || typeof snapshot.sessionId !== "string" || !SESSION_ID.test(snapshot.sessionId)) {
          return Object.freeze({ outcome: "rejected" });
        }
        return Object.freeze({ outcome, sessionId: snapshot.sessionId });
      }

      const snapshot = exactSnapshot(value, ["outcome"]);
      if (!snapshot) return Object.freeze({ outcome: "rejected" });
      return Object.freeze({ outcome });
    } catch {
      return Object.freeze({ outcome: "rejected" });
    }
  }

  function result(outcome) {
    return Object.freeze({ outcome });
  }

  /*
   * completeTrustedLogin is an integration port, not a guessed HTTP endpoint.
   * It must perform the approved invitation/WebAuthn ceremony and bind its
   * trusted response to expectedApiOrigin. Its only accepted success value is
   * the source-backed in-process result from createInviteAuthBinding:
   * { outcome: "committed", sessionId }. Replays intentionally have no
   * sessionId and cannot install a session here.
   *
   * The current repository does not define a browser wire endpoint or a client
   * WebAuthn/assertion provider for that ceremony. This factory handles only
   * the independently valid receipt-to-SocialSession transition. Do not mount
   * it until that missing integration is separately specified and wired.
   */
  function createInvitedViewerLogin({
    expectedApiOrigin,
    completeTrustedLogin,
    socialSession = root.Game && root.Game.SocialSession,
  } = {}) {
    if (!validHttpsOrigin(expectedApiOrigin)) {
      throw new TypeError("A canonical HTTPS API origin is required");
    }
    if (typeof completeTrustedLogin !== "function") {
      throw new TypeError("The trusted invited-login integration is required");
    }
    if (!isPlainRecord(socialSession) || typeof socialSession.setSession !== "function") {
      throw new TypeError("The existing SocialSession.setSession API is required");
    }

    let generation = 0;
    let installTail = Promise.resolve();
    const loginContext = Object.freeze({ expectedApiOrigin });

    async function login() {
      const current = ++generation;
      let rawResult;
      try {
        rawResult = await completeTrustedLogin(loginContext);
      } catch {
        return result(current === generation ? "unavailable" : "superseded");
      }
      if (current !== generation) return result("superseded");

      const trustedResult = inspectTrustedResult(rawResult);
      if (trustedResult.outcome !== "committed") {
        return result(trustedResult.outcome);
      }

      const install = installTail.then(async () => {
        if (current !== generation) return result("superseded");
        try {
          await socialSession.setSession(trustedResult.sessionId, expectedApiOrigin);
        } catch {
          return result(current === generation ? "unavailable" : "superseded");
        }
        return result(current === generation ? "authenticated" : "superseded");
      });
      installTail = install.then(() => undefined, () => undefined);
      return install;
    }

    function cancel() {
      generation++;
      return result("cancelled");
    }

    return Object.freeze({ login, cancel });
  }

  root.Game = root.Game || {};
  root.Game.InvitedViewerLogin = Object.freeze({
    create: createInvitedViewerLogin,
  });
})(typeof window === "object" ? window : globalThis);
