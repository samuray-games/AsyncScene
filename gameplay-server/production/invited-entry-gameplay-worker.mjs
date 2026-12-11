import { createConfiguredGameplayWorker } from "../src/worker.js";
import { createVerifiedRegistrationGameKeyMatcher } from "./invited-game-device-key-binding.mjs";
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

function readDuration(env, name) {
  const raw = env[name];
  if (typeof raw !== "string" || !/^[1-9][0-9]{0,10}$/u.test(raw)) {
    throw new TypeError("Missing invited entry limit: " + name);
  }
  return Number(raw);
}

/** Server-only configuration for the existing Cloudflare Worker and D1. */
export function createProductionInvitedEntry(env) {
  if (env?.INVITED_ENTRY_ENABLED !== "enabled") return null;
  const expectedOrigin = env.INVITED_ENTRY_PAGE_ORIGIN;
  if (expectedOrigin !== "https://samuray-games.github.io") return null;
  const apiOrigin = env.INVITED_ENTRY_API_ORIGIN;
  if (apiOrigin !== "https://polemia-gameplay-prod.raykhalit.workers.dev") return null;
  const context = env.INVITED_ENTRY_CONTEXT;
  const gameKey = env.INVITED_ENTRY_GAME_KEY;
  if (typeof gameKey !== "string" || !/^[A-Za-z0-9_-]{43}$/u.test(gameKey)) return null;
  return createInvitedEntryGameplayWorker({
    identityDb: env.DB,
    issuer: env.INVITED_ENTRY_ISSUER,
    context,
    audience: env.INVITED_ENTRY_AUDIENCE,
    expectedOrigin,
    expectedRPID: new URL(expectedOrigin).hostname,
    apiOrigin,
    expectedDestinationOrigin: apiOrigin,
    allowedPageOrigins: [expectedOrigin],
    rpName: "Асинхрония",
    maxInviteLifetimeMs: readDuration(env, "INVITED_ENTRY_MAX_INVITE_MS"),
    registrationLifetimeMs: readDuration(env, "INVITED_ENTRY_REGISTRATION_MS"),
    webauthnTimeoutMs: readDuration(env, "INVITED_ENTRY_WEBAUTHN_MS"),
    proofLifetimeMs: readDuration(env, "INVITED_ENTRY_PROOF_MS"),
    maxProofLifetimeMs: readDuration(env, "INVITED_ENTRY_MAX_PROOF_MS"),
    maxAssertionBytes: readDuration(env, "INVITED_ENTRY_MAX_ASSERTION_BYTES"),
    maxClockSkewMs: readDuration(env, "INVITED_ENTRY_MAX_CLOCK_SKEW_MS"),
    sessionLifetimeMs: readDuration(env, "INVITED_ENTRY_SESSION_MS"),
    gameKey,
    // Public viewer entry must never grant invitation issuance.
    // Only the separate named owner service can call the canonical issuer.
    authorizeOwnerIssuance: async () => false,
    matchGameKey: createVerifiedRegistrationGameKeyMatcher({ serverGameKey: gameKey, context }),
    allocateId: () => crypto.randomUUID(),
    allocateSessionId: () => crypto.randomUUID(),
    now: () => Date.now(),
  });
}
