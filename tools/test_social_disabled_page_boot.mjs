// Offline feature-off smoke using the actual DOMContentLoaded listeners for both panels.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { setImmediate } from "node:timers/promises";

function loadPinned(env, blob) {
  assert.ok(process.env[env], "Set " + env + " to the exact reviewed source");
  const bytes = readFileSync(process.env[env]);
  assert.equal(createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex"), blob);
  return bytes.toString("utf8");
}

test("disabled social panels auto-boot without session, API, network, or DOM work", async () => {
  const events = new EventTarget();
  const counts = { registered: 0, dispatched: 0, config: 0, session: 0, api: 0, network: 0, create: 0, sessionListeners: 0 };
  const nodes = new Map([["battlesBlock", { id: "battlesBlock" }]]);
  const document = {
    readyState: "loading",
    addEventListener(type, callback) {
      if (type === "DOMContentLoaded") counts.registered++;
      events.addEventListener(type, (event) => {
        if (type === "DOMContentLoaded") counts.dispatched++;
        callback.call(document, event);
      });
    },
    getElementById: (id) => nodes.get(id) ?? null,
    createElement() { counts.create++; return {}; }
  };
  const window = {
    document,
    localStorage: { getItem: () => '{"enabled":true}' }, // the shared flag must win
    addEventListener() { counts.sessionListeners++; },
    fetch() { counts.network++; throw Error("offline fixture"); },
    Game: {
      SocialConfig: { read() { counts.config++; return { enabled: false }; } },
      SocialSession: { SESSION_EVENT: "session-change", async getSession() { counts.session++; return null; } },
      SocialApi: { create() { counts.api++; throw Error("disabled API creation"); } }
    }
  };
  const vm = createContext({ window });
  runInContext(loadPinned("SOCIAL_PARTICIPANT_FIXTURE", "89dbe7c765f831a2c284ba81c18d2cf80c22f4b5"), vm, { filename: "participant-ui.js" });
  runInContext(loadPinned("SOCIAL_SPECTATOR_FIXTURE", "9f9285fde5cd79d6d82476e92e127a51011022dc"), vm, { filename: "spectator-ui.js" });

  assert.equal(counts.registered, 2);
  assert.equal(counts.config, 0, "neither controller should boot while the document is loading");
  document.readyState = "interactive";
  events.dispatchEvent(new Event("DOMContentLoaded"));
  await setImmediate();
  assert.deepEqual(counts, { registered: 2, dispatched: 2, config: 2, session: 0, api: 0, network: 0, create: 0, sessionListeners: 0 });
  assert.equal(window.Game.SocialBattles.controller, null);
  assert.equal(window.Game.SocialSpectator.getActive(), null);
  assert.equal(document.getElementById("socialBattlesBlock"), null);
  assert.equal(document.getElementById("socialSpectatorBlock"), null);
  assert.deepEqual([...nodes.keys()], ["battlesBlock"]);
});
