(function (root) {
  "use strict";

  const SESSION_ID = /^[A-Za-z0-9_-]{16,128}$/u;
  const COMMIT_RESULT_FIELDS = Object.freeze(["outcome", "sessionId"]);
  const SESSION_CONTEXT_FIELDS = Object.freeze(["generation", "hasSession", "matchesApiOrigin", "validSession"]);

  function isPlainRecord(value) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  }

  function exactDataValues(value, fields) {
    if (!isPlainRecord(value)) return null;
    const keys = Reflect.ownKeys(value);
    if (keys.length !== fields.length
        || keys.some(key => typeof key !== "string" || !fields.includes(key))) return null;

    const result = Object.create(null);
    for (const field of fields) {
      const descriptor = Object.getOwnPropertyDescriptor(value, field);
      if (!descriptor || !Object.hasOwn(descriptor, "value")
          || descriptor.get !== undefined || descriptor.set !== undefined
          || descriptor.enumerable !== true) return null;
      Object.defineProperty(result, field, { value: descriptor.value, enumerable: true });
    }
    return result;
  }

  function readApprovedApiOrigin() {
    try {
      const config = root.Game && root.Game.SocialConfig;
      if (!config || typeof config.read !== "function") return null;
      const current = config.read();
      if (!isPlainRecord(current) || current.enabled !== true
          || typeof current.apiOrigin !== "string") return null;
      const parsed = new URL(current.apiOrigin);
      if ((parsed.protocol !== "https:" && parsed.protocol !== "http:")
          || parsed.origin !== current.apiOrigin) return null;
      return current.apiOrigin;
    } catch (_) {
      return null;
    }
  }

  function isCommittedResult(value) {
    const result = exactDataValues(value, COMMIT_RESULT_FIELDS);
    return result !== null
      && result.outcome === "committed"
      && typeof result.sessionId === "string"
      && SESSION_ID.test(result.sessionId);
  }

  function readSessionContext(value) {
    const context = exactDataValues(value, SESSION_CONTEXT_FIELDS);
    if (!context || !Number.isSafeInteger(context.generation) || context.generation < 0
        || typeof context.hasSession !== "boolean"
        || typeof context.matchesApiOrigin !== "boolean"
        || typeof context.validSession !== "boolean") return null;
    return context;
  }

  /**
   * Build an isolated handoff around the existing SocialConfig/SocialSession APIs.
   * transport must be a trusted in-process closure over the existing invite auth
   * binding and return its exact first-commit result. getCurrentContext must return
   * an opaque object that is unique to the current trusted invocation and selected
   * session context; it must change when either changes, or return null when none.
   * SocialSession's persisted generation atomically rejects intervening session
   * writes and clears. The same opaque context test is forwarded as a synchronous
   * storage-write fence; the trusted caller must replace its token immediately
   * when the normal player or invitation context changes.
   * Neither dependency may be backed by DOM, URL, or untrusted request input.
   */
  function createInvitedSessionHandoff({ transport, getCurrentContext } = {}) {
    const game = root.Game;
    const socialSession = game && game.SocialSession;
    if (typeof transport !== "function"
        || typeof getCurrentContext !== "function"
        || !socialSession
        || typeof socialSession.getSessionContext !== "function"
        || typeof socialSession.setSessionIfGenerationAndContext !== "function"
        || !game.SocialConfig
        || typeof game.SocialConfig.read !== "function") {
      throw new TypeError("Trusted transport, invocation context, and existing social session/config are required");
    }

    let running = false;

    return async function handoffCommittedInviteSession() {
      if (running) return false;
      running = true;
      try {
        const context = getCurrentContext();
        if (!context || (typeof context !== "object" && typeof context !== "function")) return false;
        const isCurrent = () => {
          try { return getCurrentContext() === context; } catch (_) { return false; }
        };

        const origin = readApprovedApiOrigin();
        if (!origin || !isCurrent()) return false;

        let beforeValue;
        try { beforeValue = await socialSession.getSessionContext(origin); } catch (_) { return false; }
        const before = readSessionContext(beforeValue);
        if (!before || (before.hasSession && (!before.matchesApiOrigin || !before.validSession))
            || !isCurrent() || readApprovedApiOrigin() !== origin) return false;

        let result;
        try { result = await transport(context); } catch (_) { return false; }
        if (!isCommittedResult(result) || !isCurrent() || readApprovedApiOrigin() !== origin) return false;

        if (!isCurrent() || readApprovedApiOrigin() !== origin) return false;
        return await socialSession.setSessionIfGenerationAndContext(result.sessionId, origin, before.generation, isCurrent);
      } catch (_) {
        return false;
      } finally {
        running = false;
      }
    };
  }

  root.Game = root.Game || {};
  root.Game.InvitedSessionHandoff = Object.freeze({ createInvitedSessionHandoff });
})(typeof window === "object" ? window : globalThis);

