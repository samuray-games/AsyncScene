(function (root) {
  "use strict";

  const PORT_KEYS = Object.freeze(["trustedTransport", "getActiveContext"]);
  const ACCEPTED_REGISTRATION_PORT_KEYS = Object.freeze([
    "trustedTransport", "getActiveContext", "getAcceptedRegistrationResult"
  ]);
  let activeRegistration = null;

  function readPortBundle(value) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return null;
    const keys = Reflect.ownKeys(value);
    const expectedKeys = keys.length === PORT_KEYS.length
      ? PORT_KEYS
      : keys.length === ACCEPTED_REGISTRATION_PORT_KEYS.length
        ? ACCEPTED_REGISTRATION_PORT_KEYS
        : null;
    if (!expectedKeys || keys.some(key => typeof key !== "string" || !expectedKeys.includes(key))) return null;

    const ports = Object.create(null);
    for (const key of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !Object.hasOwn(descriptor, "value")
          || descriptor.get !== undefined || descriptor.set !== undefined
          || descriptor.enumerable !== true || typeof descriptor.value !== "function") return null;
      Object.defineProperty(ports, key, { value: descriptor.value, enumerable: true });
    }
    return ports;
  }

  function isAcceptedFirstRegistrationResult(value) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return false;
    const outcome = Object.getOwnPropertyDescriptor(value, "outcome");
    return Boolean(outcome && Object.hasOwn(outcome, "value")
      && outcome.get === undefined && outcome.set === undefined
      && outcome.enumerable === true && outcome.value === "registered");
  }

  /**
   * Trusted bootstrap only. The caller must inject the existing trusted
   * invitation transport and active invocation context; neither is discovered
   * from page content, URLs, requests, or test fixtures. An explicit opt-in adds
   * getAcceptedRegistrationResult(context); only its successful "registered"
   * result is passed to the existing trustedTransport(context, result) port.
   * Legacy two-port callers still invoke trustedTransport(context) unchanged.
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

    const hasAcceptedRegistrationPort = Object.hasOwn(ports, "getAcceptedRegistrationResult");
    const transport = context => {
      if (!isActive() || getCurrentContext() !== context) {
        throw new Error("INVITED_SESSION_HOST_CONTEXT_STALE");
      }
      if (!hasAcceptedRegistrationPort) return ports.trustedTransport(context);

      return (async () => {
        const registrationResult = await ports.getAcceptedRegistrationResult(context);
        if (!isActive() || getCurrentContext() !== context
            || !isAcceptedFirstRegistrationResult(registrationResult)) {
          throw new Error("INVITED_SESSION_HOST_REGISTRATION_NOT_ACCEPTED");
        }
        const committedResult = await ports.trustedTransport(context, registrationResult);
        if (!isActive() || getCurrentContext() !== context) {
          throw new Error("INVITED_SESSION_HOST_CONTEXT_STALE");
        }
        return committedResult;
      })();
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
