import { createConfiguredGameplayWorker } from "../src/worker.js";
import { createInvitedEntrySessionServerComposition } from "./invited-entry-session-server-composition.mjs";

/**
 * Register the existing invited entry on the same configured worker that
 * reads and records votes. The owner capability is never a public HTTP route.
 */
export function createInvitedEntryGameplayWorker(options, { signedVoteSettings = null } = {}) {
  const identityDb = options.identityDb;
  const now = options.now ?? (() => Date.now());
  const { handleRequest, issueOwnerInvite } = createInvitedEntrySessionServerComposition(options);
  const configured = createConfiguredGameplayWorker(now, handleRequest);
  function configuredEnv(env) {
    if (env?.DB !== identityDb) return null;
    if (signedVoteSettings === null) return { ...env, SIGNED_SPECTATOR_VOTES: "" };
    return { ...env, SIGNED_SPECTATOR_VOTES: "enabled",
      SIGNED_VOTE_API_ORIGIN: options.expectedDestinationOrigin,
      SIGNED_VOTE_MAX_CLOCK_SKEW_MS: signedVoteSettings.maxClockSkewMs,
      SIGNED_VOTE_MAX_BODY_BYTES: signedVoteSettings.maxBodyBytes };
  }
  return Object.freeze({
    issueOwnerInvite,
    worker: {
      fetch(request, env) {
        const localEnv = configuredEnv(env);
        return localEnv ? configured.fetch(request, localEnv)
          : new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
      },
      async scheduled(event, env) {
        const localEnv = configuredEnv(env);
        if (localEnv) await configured.scheduled(event, localEnv);
      },
    },
  });
}
