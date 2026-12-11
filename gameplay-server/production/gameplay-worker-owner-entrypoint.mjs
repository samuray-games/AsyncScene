import { WorkerEntrypoint } from "cloudflare:workers";
import { issueInviteFromOwnerPanel } from "./invited-owner-service.mjs";

import gameplayWorker from "../src/worker.js";

const INVITED_PATHS = new Set([
  "/v1/invited/registration/start",
  "/v1/invited/registration",
  "/v1/invited/login",
]);

export default {
  async fetch(request, env, ctx) {
    if (env?.INVITED_ENTRY_ENABLED !== "enabled" || !INVITED_PATHS.has(new URL(request.url).pathname)) {
      return gameplayWorker.fetch(request, env, ctx);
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
    return gameplayWorker.scheduled(event, env, ctx);
  },
};

// Named RPC entrypoint: reachable only through a service binding, never from fetch.

export class OwnerInviteEntrypoint extends WorkerEntrypoint {
  issueOwnerInvite(serviceCredential, expiresInMs) {
    return issueInviteFromOwnerPanel(this.env, serviceCredential, expiresInMs);
  }
}
