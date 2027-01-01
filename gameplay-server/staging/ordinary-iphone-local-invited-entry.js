// First entry uses a one-time invitation. Returning players use their existing keys.
// No route is called until the existing game config has an approved HTTPS API.
(function (root) {
  "use strict";
  const ID = /^[A-Za-z0-9_-]{16,128}$/u;
  const DIGEST = /^[a-f0-9]{64}$/u;
  const LOCKED = "Вход не завершён. Если приглашение уже использовано, попросите новое.";

  function inviteToken(hash) {
    const matched = /^#invite=([A-Za-z0-9_-]{43})$/u.exec(hash);
    return matched ? matched[1] : null;
  }
  function encode(value) {
    let binary = "";
    for (const byte of new Uint8Array(value)) binary += String.fromCharCode(byte);
    return root.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/u, "");
  }
  function bytes(value) {
    if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,2048}$/u.test(value)) throw Error("INVALID_CHALLENGE");
    const data = Uint8Array.from(root.atob(value.replace(/-/g, "+").replace(/_/g, "/")), ch => ch.charCodeAt(0));
    if (encode(data) !== value) throw Error("INVALID_CHALLENGE");
    return data;
  }
  function credentialJSON(credential, registering) {
    if (credential?.type !== "public-key" || !credential.response) throw Error("PASSKEY_REQUIRED");
    const data = credential.response;
    const response = { clientDataJSON: encode(data.clientDataJSON) };
    if (registering) {
      response.attestationObject = encode(data.attestationObject);
    } else {
      response.authenticatorData = encode(data.authenticatorData);
      response.signature = encode(data.signature);
      if (data.userHandle) response.userHandle = encode(data.userHandle);
    }
    return { id: credential.id, rawId: encode(credential.rawId), type: credential.type,
      clientExtensionResults: {}, response };
  }
  function currentApi() {
    const config = root.Game?.SocialConfig?.read();
    if (config?.enabled !== true || typeof config.apiOrigin !== "string") return null;
    try {
      const url = new URL(config.apiOrigin);
      return url.protocol === "https:" && config.apiOrigin === url.origin ? url.origin : null;
    } catch (_) { return null; }
  }
  async function post(origin, path, body) {
    const response = await root.fetch(origin + "/v1/invited/" + path, {
      method: "POST", mode: "cors", credentials: "omit", redirect: "error", cache: "no-store",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!response.ok) throw Error("INVITED_ENTRY_NOT_ACCEPTED");
    return response.json();
  }
  function validCeremony(value) {
    return value && typeof value.ceremonyId === "string" && ID.test(value.ceremonyId)
      && Number.isSafeInteger(value.expiresAtMs) && value.expiresAtMs > Date.now();
  }
  async function bootReturning({ session, keys, origin, hash }) {
    const doc = root.document, mount = doc.getElementById("chatHeader");
    if (!mount || typeof keys?.get !== "function" || typeof session?.returningInvitedSessionSnapshot !== "function"
        || typeof session?.storeReturningInvitedSession !== "function") return;
    const stored = await session.returningInvitedSessionSnapshot(origin);
    if (!stored || root.location.hash !== hash || currentApi() !== origin
        || doc.getElementById("returningInvitedEntry")) return;
    const panel = doc.createElement("div");
    panel.id = "returningInvitedEntry";
    // The surrounding chat header toggles the location menu on bubbling clicks.
    panel.addEventListener("click", event => event.stopPropagation());
    const message = doc.createElement("p");
    message.setAttribute("role", "status");
    message.hidden = true;
    const action = doc.createElement("button");
    action.type = "button";
    action.className = "btn";
    action.textContent = "Войти снова";
    panel.append(action, message);
    mount.append(panel);
    let active = true, busy = false, pending = null, snapshot = null;
    const isCurrent = () => active && root.location.hash === hash && currentApi() === origin;
    function stop() {
      active = false;
      panel.remove();
      root.removeEventListener("hashchange", stop);
      root.removeEventListener("pagehide", stop);
      root.removeEventListener(session.SESSION_EVENT, stop);
    }
    root.addEventListener("hashchange", stop, { once: true });
    root.addEventListener("pagehide", stop, { once: true });
    root.addEventListener(session.SESSION_EVENT, stop, { once: true });
    const show = text => { message.hidden = false; message.textContent = text; };
    action.addEventListener("click", async () => {
      if (busy || !isCurrent()) return;
      busy = true;
      action.disabled = true;
      try {
        if (!pending || !validCeremony(pending)) {
          snapshot = await session.returningInvitedSessionSnapshot(origin);
          if (!snapshot || !isCurrent()) throw Error("RETURNING_LOGIN_CHANGED");
          const issuedAtMs = Date.now();
          const input = ["INVITED-RETURNING-START-V1", origin, snapshot.previousSessionId, String(issuedAtMs)].join("\n");
          const deviceSignature = await session.signInvitedDeviceChallenge(new TextEncoder().encode(input), snapshot.publicJwk);
          if (!isCurrent()) return;
          const challenge = await post(origin, "login/start", { previousSessionId: snapshot.previousSessionId, issuedAtMs, deviceSignature });
          if (!isCurrent()) return;
          if (challenge?.outcome !== "pending" || !validCeremony(challenge)
              || !DIGEST.test(challenge.ceremonyDigest) || !DIGEST.test(challenge.devicePublicKeySha256)
              || typeof challenge.rpId !== "string" || !challenge.rpId) throw Error("INVALID_LOGIN_CEREMONY");
          pending = challenge;
          action.textContent = "Подтвердить ключом";
          show("Подтверди вход тем же ключом, который уже создавал.");
          return;
        }
        const credential = await keys.get({ publicKey: {
          challenge: bytes(pending.challenge), rpId: pending.rpId, userVerification: "required",
        } });
        if (!isCurrent()) return;
        const result = await post(origin, "login", {
          ceremonyId: pending.ceremonyId, ceremonyDigest: pending.ceremonyDigest,
          devicePublicKeySha256: pending.devicePublicKeySha256,
          assertionBytesBase64url: encode(new TextEncoder().encode(JSON.stringify(credentialJSON(credential, false)))),
        });
        if (!isCurrent()) return;
        if (result?.outcome !== "committed" || !await session.storeReturningInvitedSession({
          sessionId: result.sessionId, apiOrigin: origin, snapshot, isCurrent,
        })) throw Error("INVITED_SESSION_NOT_STORED");
        if (active) stop();
      } catch (error) {
        if (!isCurrent()) return;
        if (error?.name === "NotAllowedError" && pending && validCeremony(pending)) {
          show("Ключ не подтверждён. Можно попробовать ещё раз.");
        } else {
          pending = null;
          action.textContent = "Войти снова";
          show("Вход не обновлён. Если ты уже в игре, ничего делать не нужно.");
        }
      } finally {
        busy = false;
        if (active) action.disabled = false;
      }
    });
  }

  async function bootForgetLocalEntry(game, doc, origin) {
    const mount=doc.getElementById("chatHeader"),session=game?.SocialSession,config=game?.SocialConfig;
    if(!mount||typeof session?.forgetLocalInvitedEntry!=="function"||doc.getElementById("forgetLocalInvitedEntry"))return;
    const panel=doc.createElement("div");panel.id="forgetLocalInvitedEntry";
    panel.addEventListener("click",event=>event.stopPropagation());
    const message=doc.createElement("p");message.setAttribute("role","status");
    const action=doc.createElement("button");action.type="button";action.className="btn";
    action.textContent="Забыть старый вход";
    let snapshot;
    try{snapshot=await session.returningInvitedSessionSnapshot(origin);}catch(_){message.textContent="Не удалось прочитать старый вход.";panel.append(message);mount.append(panel);return;}
    if(config?.legacyApiForLocalForget?.()!==origin)return;
    if(!snapshot){message.textContent="Старая сессия с ключом не найдена. Ничего не удалено.";panel.append(message);mount.append(panel);return;}
    panel.append(action,message);mount.append(panel);
    const isCurrent=()=>panel.isConnected&&config.legacyApiForLocalForget()===origin;
    action.addEventListener("click",async()=>{
      if(!isCurrent()||action.disabled)return;
      if(!root.confirm("Забыть старый тестовый вход и ключ сайта на этом устройстве? Обычный игровой мир останется."))return;
      action.disabled=true;
      try{
        if(!await session.forgetLocalInvitedEntry({apiOrigin:origin,snapshot,isCurrent})){
          message.textContent="Вход изменился. Ничего не удалено.";return;
        }
        action.remove();message.textContent="Старый вход и ключ сайта удалены с этого устройства.";
        // Remove only the one-time action query; ordinary mode stays selected.
        const url=new URL(root.location.href);url.searchParams.delete("forgetPilot");root.history.replaceState(root.history.state,"",url.href);
      }catch(_){message.textContent="Не удалось забыть вход. Сохранение игры не тронуто.";}
      finally{action.disabled=false;}
    });
  }

  function boot() {
    const game = root.Game;
    const doc = root.document;
    const hash = root.location.hash;
    const token = inviteToken(hash);
    const origin = currentApi();
    const forgetOrigin=game?.SocialConfig?.legacyApiForLocalForget?.();
    if(forgetOrigin){void bootForgetLocalEntry(game,doc,forgetOrigin).catch(()=>{});return;}
    const mount = doc.getElementById("battlesBlock");
    const session = game?.SocialSession;
    const keys = root.navigator?.credentials;
    if (!token && !hash && origin && session) {
      void bootReturning({ session, keys, origin, hash }).catch(() => {});
      return;
    }
    if (!token || !origin || !mount || !session || typeof keys?.create !== "function"
        || typeof keys?.get !== "function" || doc.getElementById("invitedViewerEntry")) return;

    const panel = doc.createElement("section");
    panel.id = "invitedViewerEntry";
    const message = doc.createElement("p");
    message.setAttribute("role", "status");
    const action = doc.createElement("button");
    action.type = "button";
    panel.append(message, action);
    mount.parentNode.insertBefore(panel, mount);
    let stage = 0, busy = false, active = true;
    let revision, jwk, wireJwk, started, pending;
    const isCurrent = () => active && root.location.hash === hash && currentApi() === origin;
    const cancel = () => { active = false; panel.remove(); };
    root.addEventListener("hashchange", cancel, { once: true });
    root.addEventListener("pagehide", cancel, { once: true });
    function label(value, detail) { action.textContent = value; message.textContent = detail; }
    function finish(detail) {
      active = false;
      root.removeEventListener("hashchange", cancel);
      root.removeEventListener("pagehide", cancel);
      action.remove();
      message.textContent = detail;
    }
    label("Начать вход", "Вход в закрытый тест по приглашению");
    action.addEventListener("click", async () => {
      if (busy || !isCurrent()) return;
      busy = true;
      action.disabled = true;
      try {
        if (stage === 0) {
          revision = await session.firstInvitedSessionRevision();
          if (revision === null) {
            finish("Сессия уже открыта. Текущий вход не изменён.");
            return;
          }
          ({ publicJwk: jwk } = await session.ensureDeviceKey());
          const { kty, crv, x, y } = jwk;
          wireJwk = { kty, crv, x, y };
          if (!isCurrent()) return;
          started = await post(origin, "registration/start", {
            version: "INVITED-REGISTRATION-BEGIN-V1", inviteToken: token, devicePublicJwk: wireJwk,
          });
          if (!isCurrent()) return;
          if (started?.outcome !== "pending" || !validCeremony(started)
              || !DIGEST.test(started.devicePublicKeySha256)) throw Error("INVALID_REGISTRATION");
          stage = 1;
          label("Создать ключ входа", "Подтвердите создание ключа на этом устройстве.");
        } else if (stage === 1) {
          const options = started.publicKey;
          const credential = await keys.create({ publicKey: { ...options,
            challenge: bytes(options.challenge), user: { ...options.user, id: bytes(options.user.id) } } });
          if (!isCurrent()) return;
          const sig = await session.signInvitedDeviceChallenge(bytes(started.deviceKeyChallenge), jwk);
          if (!isCurrent()) return;
          const registration = await post(origin, "registration", {
            version: "INVITED-PASSKEY-ENROLLMENT-V1", inviteToken: token,
            ceremonyId: started.ceremonyId, devicePublicJwk: wireJwk,
            deviceProofSignatureBase64url: sig, credentialEnvelope: credentialJSON(credential, true),
          });
          if (!isCurrent()) return;
          pending = registration?.loginCeremony;
          if (registration?.outcome !== "registered" || !validCeremony(pending)
              || !DIGEST.test(pending.ceremonyDigest)) throw Error("INVALID_LOGIN_CEREMONY");
          stage = 2;
          label("Подтвердить вход", "Ключ сохранён. Подтвердите вход.");
        } else {
          if (!validCeremony(pending)) throw Error("INVITED_LOGIN_EXPIRED");
          const credential = await keys.get({ publicKey: {
            challenge: bytes(pending.challenge), rpId: started.publicKey.rp.id, userVerification: "required",
          } });
          if (!isCurrent()) return;
          const result = await post(origin, "login", {
            ceremonyId: pending.ceremonyId, ceremonyDigest: pending.ceremonyDigest,
            devicePublicKeySha256: started.devicePublicKeySha256,
            assertionBytesBase64url: encode(new TextEncoder().encode(JSON.stringify(credentialJSON(credential, false)))),
          });
          if (!isCurrent()) return;
          if (result?.outcome !== "committed" || !await session.storeFirstInvitedSession({
            sessionId: result.sessionId, apiOrigin: origin, expectedRevision: revision,
            expectedDevice: jwk, isCurrent,
          })) throw Error("INVITED_SESSION_NOT_STORED");
          if (!isCurrent()) return;
          root.Game?.SocialConfig?.confirmInvitedEntry?.(origin);
          finish("Устройство подтверждено.");
          root.history.replaceState(root.history.state, "", root.location.pathname + root.location.search);
        }
      } catch (error) {
        if (!isCurrent()) return;
        if (error?.name === "NotAllowedError" && stage > 0) {
          message.textContent = "Вход не подтверждён. Можно попробовать ещё раз.";
        } else {
          finish(LOCKED);
        }
      } finally {
        busy = false;
        if (active) action.disabled = false;
      }
    });
  }
  if (root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();
})(window);
