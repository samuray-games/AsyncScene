(function (root) {
  "use strict";

  const PORT_KEYS = Object.freeze(["trustedTransport", "getActiveContext"]);
  let activeRegistration = null;

  function readPortBundle(value) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return null;
    const keys = Reflect.ownKeys(value);
    if (keys.length !== PORT_KEYS.length
        || keys.some(key => typeof key !== "string" || !PORT_KEYS.includes(key))) return null;

    const ports = Object.create(null);
    for (const key of PORT_KEYS) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !Object.hasOwn(descriptor, "value")
          || descriptor.get !== undefined || descriptor.set !== undefined
          || descriptor.enumerable !== true || typeof descriptor.value !== "function") return null;
      Object.defineProperty(ports, key, { value: descriptor.value, enumerable: true });
    }
    return ports;
  }

  /**
   * Trusted bootstrap only. The caller must inject the existing trusted
   * invitation transport and active invocation context; neither is discovered
   * from page content, URLs, requests, or test fixtures.
   */
  function bindTrustedHost(portsValue) {
    const game = root.Game;
    const spectator = game && game.SocialSpectator;
    const setHandoff = spectator && spectator.setInviteSessionHandoff;
    const handoffApi = game && game.InvitedSessionHandoff;
    const createHandoff = handoffApi && handoffApi.createInvitedSessionHandoff;

    // Invalidate any previous asynchronous call before replacing or disabling it.
    const previous = activeRegistration;
    activeRegistration = null;
    if (previous && typeof previous.setHandoff === "function") {
      try { previous.setHandoff(null); } catch (_) {}
    }

    if (typeof setHandoff !== "function" || typeof createHandoff !== "function") return null;
    const ports = readPortBundle(portsValue);
    if (!ports) {
      try { setHandoff(null); } catch (_) {}
      return null;
    }

    const registration = { setHandoff };
    activeRegistration = registration;
    const isActive = () => activeRegistration === registration;
    const getCurrentContext = () => {
      if (!isActive()) return null;
      try {
        const context = ports.getActiveContext();
        return context && (typeof context === "object" || typeof context === "function")
          ? context
          : null;
      } catch (_) {
        return null;
      }
    };

    // No live invocation means no enabled CTA. The trusted caller can bind again
    // when it has an active invitation context.
    if (!getCurrentContext()) {
      activeRegistration = null;
      try { setHandoff(null); } catch (_) {}
      return null;
    }

    const transport = context => {
      if (!isActive() || getCurrentContext() !== context) {
        throw new Error("INVITED_SESSION_HOST_CONTEXT_STALE");
      }
      return ports.trustedTransport(context);
    };

    let handoff;
    try {
      handoff = createHandoff({ transport, getCurrentContext });
    } catch (_) {
      if (isActive()) activeRegistration = null;
      try { setHandoff(null); } catch (_) {}
      return null;
    }

    try {
      setHandoff(handoff);
    } catch (_) {
      if (isActive()) activeRegistration = null;
      try { setHandoff(null); } catch (_) {}
      return null;
    }

    return function cleanup() {
      if (!isActive()) return false;
      activeRegistration = null;
      try {
        setHandoff(null);
        return true;
      } catch (_) {
        return false;
      }
    };
  }

  root.Game = root.Game || {};
  root.Game.InvitedSessionHostWiring = Object.freeze({ bindTrustedHost });
})(typeof window === "object" ? window : globalThis);
