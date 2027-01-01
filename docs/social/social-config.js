// Social battles (K1 contract, contracts/social-battle-api-v1.md): feature flag and API origin.
// Default OFF. When disabled the social modules render nothing and make no network requests.
(function (root) {
  "use strict";

  const STORAGE_KEY = "asynchronia.socialBattles.v1";
  const LOCAL_PLAY_KEY = "asynchronia.localPlay.v1";
  const GAME_ORIGIN = "https://samuray-games.github.io";
  const GAME_PATH = "/AsyncScene/";
  const GAME_API = "https://polemia-gameplay-prod.raykhalit.workers.dev";
  let invitedEntryConfirmed = false;
  let localPlaySelected = false;

  function isPublishedGame() {
    return root.location?.origin === GAME_ORIGIN && root.location?.pathname === GAME_PATH;
  }

  function confirmInvitedEntry(apiOrigin) {
    if (!isPublishedGame() || apiOrigin !== GAME_API) return;
    invitedEntryConfirmed = true;
    localPlaySelected = false;
    try { root.localStorage.removeItem(LOCAL_PLAY_KEY); } catch (_) {}
    try { root.localStorage.setItem(STORAGE_KEY, JSON.stringify({ enabled: true, apiOrigin: GAME_API })); } catch (_) {}
  }
  const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

  function parseOrigin(value) {
    if (typeof value !== "string" || !value) return null;
    try {
      const url = new URL(value);
      if (url.protocol !== "http:" && url.protocol !== "https:") return null;
      if (url.origin !== value.replace(/\/+$/, "")) return null;
      return url;
    } catch (_) {
      return null;
    }
  }

  function isLoopback(url) {
    return !!url && LOOPBACK_HOSTS.has(url.hostname);
  }

  function pageIsLoopback() {
    try { return LOOPBACK_HOSTS.has(root.location.hostname); } catch (_) { return false; }
  }

  function hasInvite() {
    return isPublishedGame() && /^#invite=[A-Za-z0-9_-]{43}$/u.test(root.location.hash);
  }

  function canOpenLocalPlay() {
    return (isPublishedGame() || pageIsLoopback()) && !root.location?.hash;
  }

  // This preference is presentation/game-mode only. Never clear the old
  // session, device key, local-world save, or original invitation flag.
  function rememberLocalPlay() {
    localPlaySelected = true;
    try { root.localStorage.setItem(LOCAL_PLAY_KEY, "1"); } catch (_) {}
  }

  function openLocalPlay() {
    if (!canOpenLocalPlay()) return;
    rememberLocalPlay();
    const url = root.location.origin + root.location.pathname + "?play=local&v=safari-local-20261225";
    root.location.assign(url);
  }

  // An explicit URL also works if Safari refuses localStorage. It must not
  // override a real new invitation or auto-switch a user without a choice.
  if (canOpenLocalPlay() && /(?:^|[?&])play=local(?:&|$)/.test(root.location.search || "")) rememberLocalPlay();

  // Only the user's explicit forget link in the local game can identify
  // the old configured endpoint. This does not enable network access.
  function legacyApiForLocalForget() {
    if (!canOpenLocalPlay() || !/(?:^|[?&])forgetPilot=1(?:&|$)/.test(root.location.search || "") ||
        read().reason !== "FLAG_OFF") return null;
    let raw = null;
    try { raw = JSON.parse(root.localStorage.getItem(STORAGE_KEY) || "null"); } catch (_) { return null; }
    if (isPublishedGame() && raw?.apiOrigin === GAME_API) return GAME_API;
    const api = parseOrigin(raw?.apiOrigin);
    return isLoopback(api) && pageIsLoopback() ? api.origin : null;
  }

  function read() {
    if (!invitedEntryConfirmed && !hasInvite()) {
      let savedLocal = false;
      try { savedLocal = root.localStorage.getItem(LOCAL_PLAY_KEY) === "1"; } catch (_) {}
      if (localPlaySelected || savedLocal) return { enabled: false, reason: "FLAG_OFF" };
    }
    let raw = null;
    try { raw = JSON.parse(root.localStorage.getItem(STORAGE_KEY) || "null"); } catch (_) { raw = null; }
    if (isPublishedGame() && (invitedEntryConfirmed || /^#invite=[A-Za-z0-9_-]{43}$/u.test(root.location.hash)
      || (raw?.enabled === true && raw.apiOrigin === GAME_API))) {
      return { enabled: true, apiOrigin: GAME_API };
    }
    if (!raw || raw.enabled !== true) return { enabled: false, reason: "FLAG_OFF" };
    const api = parseOrigin(raw.apiOrigin);
    if (!api) return { enabled: false, reason: "API_ORIGIN_INVALID" };
    // A loopback API is allowed only from a loopback page (local development and tests).
    const loopbackPair = isLoopback(api) && pageIsLoopback();
    if (!loopbackPair) return { enabled: false, reason: "API_ORIGIN_NOT_APPROVED" };
    return { enabled: true, apiOrigin: api.origin };
  }

  // Isolated ordinary-mode stand only. It is never a production entry
  // or an exception to published-game invitation/session authority.
  function ordinaryDraftConfig() {
    let raw = null;
    try { raw = JSON.parse(root.localStorage.getItem(STORAGE_KEY) || "null"); } catch (_) {}
    const api = parseOrigin(raw?.apiOrigin);
    if (raw?.enabled === true && pageIsLoopback() && isLoopback(api) &&
        api.protocol === "https:" && api.origin === root.location.origin)
      return {enabled:true, apiOrigin:api.origin, ...(raw.ordinaryPublicChat===true?{publicChat:true}:{}) ,...(raw.ordinaryPrivateChat===true?{privateChat:true}:{}) ,...(raw.ordinaryRevisionChat===true?{revisionChat:true}:{}),...(raw.ordinaryMoveChat===true?{moveChat:true}:{}),...(raw.ordinaryStickerChat===true?{stickerChat:true}:{}),...(raw.ordinaryNpcPrivateStickers===true&&raw.ordinaryPrivateChat===true?{npcPrivateStickers:true}:{}),...(raw.ordinaryNetworkPanels===true&&raw.ordinaryPublicChat===true?{networkPanels:true}:{}),...(raw.ordinaryNpcInitiative===true?{npcInitiative:true}:{}),...(raw.ordinaryTrophyChat===true&&raw.ordinaryPublicChat===true&&raw.ordinaryPrivateChat===true?{trophyChat:true}:{})};
    return {enabled:false, reason:"ORDINARY_DRAFT_UNBOUND"};
  }

  root.Game = root.Game || {};
  root.Game.SocialConfig = Object.freeze({ STORAGE_KEY, read, confirmInvitedEntry, isPublishedGame, canOpenLocalPlay, openLocalPlay, legacyApiForLocalForget, ordinaryDraftConfig });
})(typeof window === "object" ? window : globalThis);
