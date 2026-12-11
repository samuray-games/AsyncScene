import { createGameplayWorker } from "../src/worker.js";
import { createSignedSpectatorVoteHandler } from "./signed-spectator-ballot-store.mjs";
import { createInvitedEntrySessionServerComposition } from "./invited-entry-session-server-composition.mjs";

/**
 * Opt-in server wiring. The caller retains the owner capability privately and
 * supplies the same canonical identity binding used by the gameplay Worker.
 */
export function createInvitedEntryGameplayWorker(options, { signedVoteSettings = null } = {}) {
  const { handleRequest, issueOwnerInvite } = createInvitedEntrySessionServerComposition(options);
  const identityDb = options.identityDb;
  const handleSignedVote = signedVoteSettings === null ? null : createSignedSpectatorVoteHandler({
    db: identityDb, expectedDestinationOrigin: options.expectedDestinationOrigin,
    approvedSettings: signedVoteSettings, now: options.now,
  });
  const worker = createGameplayWorker({
    signedVote: handleSignedVote === null ? null : (request, env) => env?.DB === identityDb
      ? handleSignedVote(request)
      : new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } }),
    invitedEntry(request, env) {
      if (env?.DB !== identityDb) {
        return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
      }
      return handleRequest(request);
    },
  });
  return Object.freeze({ worker, issueOwnerInvite });
}
