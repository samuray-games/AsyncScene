import { WorkerEntrypoint } from "cloudflare:workers";
import { bindBattlePairFromOwnerPanel, issueInviteFromOwnerPanel, listBattlePairRolesFromOwnerPanel, replaySpectatorFromOwnerPanel } from "./invited-owner-service.mjs";

import gameplayWorker, { prepareRanklessFirstBattleWorker } from "../src/worker.js";
import { selectRanklessBattleWorker } from "./rankless-worker-selector.mjs";
import { playerLine as existingBattleLine } from "./first-battle-existing-lines.mjs";

function activeGameplayWorker(env) {
  return selectRanklessBattleWorker(env,gameplayWorker,prepareRanklessFirstBattleWorker,existingBattleLine);
}

const INVITED_PATHS = new Set([
  "/v1/invited/registration/start",
  "/v1/invited/registration",
  "/v1/invited/login",
  "/v1/invited/login/start",
]);

export default {
  async fetch(request, env, ctx) {
    if (env?.INVITED_ENTRY_ENABLED !== "enabled" || !INVITED_PATHS.has(new URL(request.url).pathname)) {
      let worker;
      try { worker = activeGameplayWorker(env); }
      catch { return new Response(null,{status:503,headers:{"Cache-Control":"no-store"}}); }
      return worker.fetch(request, env, ctx);
    }
    try {
      const { createProductionInvitedEntry } = await import("./invited-entry-gameplay-worker.mjs");
      const configured = createProductionInvitedEntry(env);
      if (configured) {
        return await configured.worker.fetch(request, { ...env, ALLOWED_ORIGIN: env.INVITED_ENTRY_PAGE_ORIGIN });
      }
    } catch { /* A missing or invalid production configuration must fail closed. */ }
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  },
  scheduled(event, env, ctx) {
    let worker;
    try { worker = activeGameplayWorker(env); }
    catch { worker = gameplayWorker; } // Keep existing recovery when an optional config fails.
    return worker.scheduled(event, env, ctx);
  },
};

// Named RPC entrypoint: reachable only through a service binding, never from fetch.

export class OwnerInviteEntrypoint extends WorkerEntrypoint {
  bindBattlePair(serviceCredential, pair) {
    return bindBattlePairFromOwnerPanel(this.env, serviceCredential, pair);
  }
  listBattlePairRoles(serviceCredential) {
    return listBattlePairRolesFromOwnerPanel(this.env, serviceCredential);
  }
  replaySpectator(serviceCredential, issuedAtMs) {
    return replaySpectatorFromOwnerPanel(this.env, serviceCredential, issuedAtMs);
  }
  issueOwnerInvite(serviceCredential, expiresInMs) {
    return issueInviteFromOwnerPanel(this.env, serviceCredential, expiresInMs);
  }
}
