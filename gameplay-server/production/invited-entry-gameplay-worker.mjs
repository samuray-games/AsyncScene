import { createGameplayWorker } from "../src/worker.js";
import { createInvitedEntrySessionServerComposition } from "./invited-entry-session-server-composition.mjs";

/**
 * Opt-in server wiring. The caller retains the owner capability privately and
 * supplies the same canonical identity binding used by the gameplay Worker.
 */
export function createInvitedEntryGameplayWorker(options) {
  const { handleRequest, issueOwnerInvite } = createInvitedEntrySessionServerComposition(options);
  const identityDb = options.identityDb;
  const worker = createGameplayWorker({
    invitedEntry(request, env) {
      if (env?.DB !== identityDb) {
        return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
      }
      return handleRequest(request);
    },
  });
  return Object.freeze({ worker, issueOwnerInvite });
}
