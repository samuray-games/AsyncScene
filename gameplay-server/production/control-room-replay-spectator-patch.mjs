// Source delta for the existing, separately deployed owner Control Room modules.
// Apply only to a read-back baseline. Stop if the known anchors have changed.
function replaceOne(source, from, to) {
  const at = source.indexOf(from);
  if (at < 0 || source.indexOf(from, at + from.length) >= 0)
    throw new Error("Unexpected Control Room baseline");
  return source.slice(0, at) + to + source.slice(at + from.length);
}

const route = "/api/replay-spectator";
const panelRoute = `
        if (replaySpectatorRoute) {
            if (!service || !credential) return fail(503, 'spectator_not_configured');
            try {
                if (method === 'GET') {
                    const result = await service.replaySpectator(credential);
                    if (result?.outcome === 'ready' && Array.isArray(result.invitations))
                        return json({ state: 'ready', invitations: result.invitations.filter(Number.isSafeInteger) });
                    if (result?.outcome === 'not_ready' || result?.outcome === 'already_allowed')
                        return json({ state: result.outcome });
                    return fail(503, 'spectator_unavailable');
                }
                if (method !== 'POST') return fail(405, 'method_not_allowed');
                const input = await readJson(request, 128);
                if (!input || Object.keys(input).length !== 1 || !Number.isSafeInteger(input.issuedAtMs))
                    return fail(400, 'invalid_spectator_invitation');
                const result = await service.replaySpectator(credential, input.issuedAtMs);
                if (result?.outcome === 'allowed') return json({ allowed: true });
                if (result?.outcome === 'not_ready') return fail(409, 'spectator_not_ready');
                if (result?.outcome === 'invalid') return fail(400, 'invalid_spectator_invitation');
                return fail(503, 'spectator_unavailable');
            } catch { return fail(503, 'spectator_unavailable'); }
        }`;

export function patchControlRoomWorker(source) {
  source = replaceOne(source, "const rolePairRoute = url.pathname === '/api/first-battle-pair';",
    `const replaySpectatorRoute = url.pathname === '${route}';\n    const rolePairRoute = url.pathname === '/api/first-battle-pair' || replaySpectatorRoute;`);
  const anchor = "        const credential = env.INVITED_OWNER_SERVICE_SECRET;\n        if (method === 'GET') {";
  return replaceOne(source, anchor,
    "        const credential = env.INVITED_OWNER_SERVICE_SECRET;\n" + panelRoute + "\n        if (method === 'GET') {");
}

const client = `
function addReplaySpectatorButton() {
  const add = () => {
    const head = document.querySelector(".headerActions");
    if (!head || head.querySelector("[data-replay-spectator]") || !head.querySelector("[data-first-battle-pair]")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.replaySpectator = "";
    button.textContent = "Допустить зрителя к повтору";
    head.append(button);
    button.addEventListener("click", async () => {
      button.disabled = true;
      const dialog = document.createElement("dialog"), message = document.createElement("p");
      const close = document.createElement("button");
      close.type = "button"; close.textContent = "Закрыть";
      close.addEventListener("click", () => dialog.close());
      dialog.addEventListener("close", () => { dialog.remove(); button.disabled = false; });
      dialog.append(message, close); document.body.append(dialog); dialog.showModal();
      message.textContent = "Загружаю вошедших зрителей…";
      try {
        const raw = await fetch("${route}", opts);
        if (!raw.ok) throw new Error();
        const data = await raw.json();
        if (data.state === "already_allowed") { message.textContent = "Зритель уже допущен."; return; }
        if (data.state !== "ready") { message.textContent = "Сначала открой повторный бой, но не делай ходов."; return; }
        if (!Array.isArray(data.invitations) || !data.invitations.length) {
          message.textContent = "Нет зрителей с активным входом."; return;
        }
        message.textContent = "Выбери зрителя по времени выдачи его приглашения.";
        const select = document.createElement("select"), placeholder = document.createElement("option");
        placeholder.value = ""; placeholder.textContent = "Выбрать приглашение";
        select.setAttribute("aria-label", "Время выдачи приглашения");
        select.append(placeholder);
        for (const issued of data.invitations) {
          const opt = document.createElement("option");
          opt.value = String(issued);
          opt.textContent = new Intl.DateTimeFormat("ru-RU",
            { dateStyle: "short", timeStyle: "medium", timeZone: "Asia/Tokyo" }).format(issued) + " (Токио)";
          select.append(opt);
        }
        const allow = document.createElement("button");
        allow.type = "button"; allow.textContent = "Разрешить один голос"; allow.disabled = true;
        select.addEventListener("change", () => { allow.disabled = !select.value; });
        allow.addEventListener("click", async () => {
          const issuedAtMs = Number(select.value);
          allow.disabled = select.disabled = true;
          try {
            const response = await fetch("${route}", { ...opts, method: "POST",
              headers: { "Content-Type": "application/json", "x-control-room-request": "1" },
              body: JSON.stringify({ issuedAtMs }) });
            if (!response.ok || (await response.json()).allowed !== true) throw new Error();
            message.textContent = "Зритель допущен к этому бою.";
          } catch { message.textContent = "Допуск не подтверждён. Закрой окно и посмотри статус снова."; }
        }, { once: true });
        dialog.insertBefore(select, close); dialog.insertBefore(allow, close);
      } catch { message.textContent = "Панель допуска недоступна."; }
    });
  };
  add();
  new MutationObserver(add).observe(document.body, { childList: true, subtree: true });
}
addReplaySpectatorButton();
`;

export function patchControlRoomAssets(source) {
  const pattern = /routes\.set\("\/viewer-invite\.js",\[("(?:[^"\\]|\\[\s\S])*"),\s*(['"])(?:application|text)\/javascript[^'"]*\2\s*\]\);/g;
  const matches = [...source.matchAll(pattern)];
  if (matches.length !== 1) throw new Error("Unexpected invitation script baseline");
  const [statement, literal] = matches[0];
  const updated = JSON.stringify(JSON.parse(literal) + "\n" + client);
  return replaceOne(source, statement, statement.replace(literal, () => updated));
}
