import { timingSafeEqual } from "node:crypto";
import { createInvitedOwnerLinkIssuer } from "./invited-registration-link-authority.mjs";

import { allowReplaySpectator, readReplaySpectatorOptions } from "./owner-replay-spectator.mjs";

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

// Existing neutral and ordinary role IDs; the current mafia gate is unchanged.
const PAIR_ROLES = Object.freeze([
  Object.freeze({ id: "citizen", label: "Житель" }),
  Object.freeze({ id: "neutral", label: "Нейтральный" }),
  Object.freeze({ id: "crowd", label: "Толпа" }),
  Object.freeze({ id: "toxic", label: "Токсик" }),
  Object.freeze({ id: "bandit", label: "Бандит" }),
  Object.freeze({ id: "cop", label: "Полицейский" }),
]);
const validRole = id => PAIR_ROLES.some(role => role.id === id);
function ownerCredentialMatches(env, credential) {
  const expected = serviceProof(env?.INVITED_OWNER_SERVICE_SECRET);
  const supplied = serviceProof(credential);
  return Boolean(expected && supplied && timingSafeEqual(expected, supplied));
}

export function listBattlePairRolesFromOwnerPanel(env, credential) {
  return ownerCredentialMatches(env, credential) ? { outcome: "ok", roles: PAIR_ROLES } : REJECTED;
}
export async function replaySpectatorFromOwnerPanel(env, credential, issuedAtMs, now = Date.now) {
  if (!ownerCredentialMatches(env, credential)) return REJECTED;
  try {
    return issuedAtMs === undefined
      ? await readReplaySpectatorOptions(env.DB, now())
      : await allowReplaySpectator(env.DB, issuedAtMs, now());
  } catch { return UNAVAILABLE; }
}

const PERSON = /^[A-Za-z0-9_-]{1,64}$/u;

// This does not override the rules for roles or the existing mafia gate.
function pairEntry(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === 3
    && typeof value.displayName === "string" && value.displayName.length >= 1 && value.displayName.length <= 48
    && value.displayName === value.displayName.trim() && !/[\p{Cc}\p{Cf}]/u.test(value.displayName)
    && typeof value.personId === "string" && PERSON.test(value.personId)
    && validRole(value.role);
}

export async function bindBattlePairFromOwnerPanel(env, credential, pair) {
  const expected = serviceProof(env?.INVITED_OWNER_SERVICE_SECRET);
  const supplied = serviceProof(credential);
  if (!expected) return UNAVAILABLE;
  if (!supplied || !timingSafeEqual(expected, supplied)) return REJECTED;
  if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(pairEntry)
    || pair[0].personId === pair[1].personId) return { outcome: "invalid" };
  const [a, b] = pair[0].personId < pair[1].personId ? pair : [pair[1], pair[0]];
  try {
    await env.DB.prepare(`
      INSERT INTO gameplay_owner_battle_pair (singleton, a_person, a_role, a_epoch, b_person, b_role, b_epoch, a_session_epoch, b_session_epoch, a_display_name, b_display_name)
      SELECT 1, sa.person_id, ?, sa.actor_epoch, sb.person_id, ?, sb.actor_epoch, sa.session_epoch, sb.session_epoch, ?, ?
      FROM gameplay_identity_actor_security sa CROSS JOIN gameplay_identity_actor_security sb
      WHERE sa.person_id = ? AND sb.person_id = ?
        AND sa.revoked_at_ms IS NULL AND sb.revoked_at_ms IS NULL
      ON CONFLICT (singleton) DO UPDATE SET a_epoch = excluded.a_epoch, b_epoch = excluded.b_epoch,
        a_session_epoch = excluded.a_session_epoch, b_session_epoch = excluded.b_session_epoch
      WHERE gameplay_owner_battle_pair.a_person = excluded.a_person
        AND gameplay_owner_battle_pair.b_person = excluded.b_person
        AND gameplay_owner_battle_pair.a_role = excluded.a_role
        AND gameplay_owner_battle_pair.b_role = excluded.b_role
        AND gameplay_owner_battle_pair.a_display_name = excluded.a_display_name
        AND gameplay_owner_battle_pair.b_display_name = excluded.b_display_name
        AND (gameplay_owner_battle_pair.a_epoch <> excluded.a_epoch
          OR gameplay_owner_battle_pair.b_epoch <> excluded.b_epoch
          OR gameplay_owner_battle_pair.a_session_epoch <> excluded.a_session_epoch
          OR gameplay_owner_battle_pair.b_session_epoch <> excluded.b_session_epoch)
    `).bind(a.role, b.role, a.displayName, b.displayName, a.personId, b.personId).run();
    const confirmed = await readFirstBattlePair(env.DB, a.personId);
    return confirmed?.selfRole === a.role && confirmed?.opponentRole === b.role
      && confirmed.selfName === a.displayName && confirmed.opponentName === b.displayName
      && confirmed.opponentId === b.personId
      ? { outcome: "bound" } : { outcome: "not_bound" };
  } catch { return UNAVAILABLE; }
}

// Internal reader for the existing signed battle path. No public role mutation.
export async function readBoundBattleRoles(db, first, second) {
  if (typeof first !== "string" || typeof second !== "string"
    || !PERSON.test(first) || !PERSON.test(second) || first === second) return null;
  const ascending = first < second;
  const row = await db.prepare(`
    SELECT p.a_role, p.b_role FROM gameplay_owner_battle_pair p
      JOIN gameplay_identity_actor_security a ON a.person_id = p.a_person
      JOIN gameplay_identity_actor_security b ON b.person_id = p.b_person
    WHERE p.singleton = 1 AND p.a_person = ? AND p.b_person = ?
      AND a.revoked_at_ms IS NULL AND b.revoked_at_ms IS NULL
      AND a.actor_epoch = p.a_epoch AND b.actor_epoch = p.b_epoch
      AND a.session_epoch = p.a_session_epoch AND b.session_epoch = p.b_session_epoch
  `).bind(ascending ? first : second, ascending ? second : first).first();
  return row && validRole(row.a_role) && validRole(row.b_role) ? (ascending ? [row.a_role, row.b_role] : [row.b_role, row.a_role]) : null;
}


// The only pilot directory is the owner's already-confirmed pair. It is never
// a rank, an economy balance, or an enumeration of accounts.
export async function readFirstBattlePair(db, personId) {
  if (typeof personId !== "string" || !PERSON.test(personId)) return null;
  return await db.prepare(`
    SELECT CASE WHEN p.a_person=?1 THEN p.a_role ELSE p.b_role END AS selfRole,
      CASE WHEN p.a_person=?1 THEN p.b_role ELSE p.a_role END AS opponentRole,
      CASE WHEN p.a_person=?1 THEN p.a_display_name ELSE p.b_display_name END AS selfName,
      CASE WHEN p.a_person=?1 THEN p.b_display_name ELSE p.a_display_name END AS opponentName,
      CASE WHEN p.a_person=?1 THEN p.b_person ELSE p.a_person END AS opponentId
    FROM gameplay_owner_battle_pair p
    JOIN gameplay_identity_actor_security a ON a.person_id=p.a_person
    JOIN gameplay_identity_actor_security b ON b.person_id=p.b_person
    WHERE ?1 IN (p.a_person,p.b_person)
      AND a.revoked_at_ms IS NULL AND b.revoked_at_ms IS NULL
      AND a.actor_epoch=p.a_epoch AND b.actor_epoch=p.b_epoch
      AND a.session_epoch=p.a_session_epoch AND b.session_epoch=p.b_session_epoch
  `).bind(personId).first() ?? null;
}
