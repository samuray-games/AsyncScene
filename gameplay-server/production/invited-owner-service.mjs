import { timingSafeEqual } from "node:crypto";
import { createInvitedOwnerLinkIssuer } from "./invited-registration-link-authority.mjs";

const REJECTED = Object.freeze({ outcome: "rejected" });
const UNAVAILABLE = Object.freeze({ outcome: "unavailable" });
const SERVICE_PROOF = /^[A-Za-z0-9_-]{43}$/u;

function serviceProof(value) {
  if (typeof value !== "string" || !SERVICE_PROOF.test(value)) return null;
  const decoded = Buffer.from(value, "base64url");
  return decoded.byteLength === 32 && decoded.toString("base64url") === value ? decoded : null;
}

/**
 * Internal adapter only, never a public fetch route. The existing Control Room
 * must verify its Cloudflare Access owner before supplying this dedicated
 * service secret. Do not forward it from a browser or reuse another token.
 */
export async function issueInviteFromOwnerPanel(env, credential, expiresInMs, now = Date.now) {
  const expected = serviceProof(env?.INVITED_OWNER_SERVICE_SECRET);
  if (!expected) return UNAVAILABLE;
  const supplied = serviceProof(credential);
  if (!supplied) return REJECTED;
  const max = env?.INVITED_ENTRY_MAX_INVITE_MS;
  if (typeof max !== "string" || !/^[1-9][0-9]{0,10}$/u.test(max)) return UNAVAILABLE;
  try {
    const issue = createInvitedOwnerLinkIssuer({
      db: env.DB,
      expectedIssuer: env.INVITED_ENTRY_ISSUER,
      expectedOrigin: env.INVITED_ENTRY_PAGE_ORIGIN,
      maxInviteLifetimeMs: Number(max),
      authorizeOwnerIssuance: async () => timingSafeEqual(expected, supplied),
      now,
    });
    return await issue({ expiresInMs });
  } catch {
    return UNAVAILABLE;
  }
}
