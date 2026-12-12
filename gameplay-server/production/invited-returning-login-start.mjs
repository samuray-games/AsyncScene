import { createHash, randomBytes } from "node:crypto";

const CONTRACT = "INVITED-RETURNING-START-V1";
const ID = /^[A-Za-z0-9_-]{16,128}$/u;
const SIG = /^[A-Za-z0-9_-]{86}$/u;
const TTL = 120000;
const REJECT = Object.freeze({ outcome: "rejected" });

// An old session is an opaque selector, never an authorization credential.
// Its still-current device must sign the request. Only the existing
// WebAuthn finish path can obtain a fresh, independently verified session.
const SNAPSHOT = `
  SELECT w.issuer,w.actor_id,w.device_id,w.credential_id,w.device_public_key_sha256,
    s.session_epoch,s.actor_epoch,s.device_key_epoch,d.public_key_jwk_json
  FROM gameplay_identity_sessions s
  JOIN gameplay_identity_actor_security a ON a.person_id=s.person_id
    AND a.session_epoch=s.session_epoch AND a.actor_epoch=s.actor_epoch
  JOIN gameplay_identity_devices d ON d.device_id=s.device_id AND d.person_id=s.person_id
    AND d.device_key_epoch=s.device_key_epoch
  JOIN gameplay_identity_login_credentials w ON w.person_id=s.person_id AND w.device_id=s.device_id
    AND w.session_epoch=s.session_epoch AND w.actor_epoch=s.actor_epoch AND w.device_key_epoch=s.device_key_epoch
  JOIN gameplay_identity_auth_actor_bindings b ON b.issuer=w.issuer AND b.actor_id=w.actor_id AND b.person_id=s.person_id
  WHERE s.session_id=? AND s.api_origin=? AND w.issuer=? AND s.expires_at_ms<=?
    AND s.revoked_at_ms IS NULL AND a.revoked_at_ms IS NULL AND d.revoked_at_ms IS NULL AND w.active=1
    AND NOT EXISTS (
      SELECT 1 FROM gameplay_identity_sessions current
      WHERE current.person_id=s.person_id AND current.device_id=s.device_id
        AND current.api_origin=s.api_origin AND current.session_epoch=s.session_epoch
        AND current.actor_epoch=s.actor_epoch AND current.device_key_epoch=s.device_key_epoch
        AND current.revoked_at_ms IS NULL AND current.expires_at_ms>?
    )
  LIMIT 2`;

const OPEN = `SELECT ceremony_id,challenge,ceremony_digest,expires_at_ms
  FROM gameplay_identity_login_ceremonies
  WHERE issuer=? AND actor_id=? AND device_id=? AND credential_id=?
    AND session_epoch=? AND actor_epoch=? AND device_key_epoch=?
    AND consumed_at_ms IS NULL AND expires_at_ms>?
  ORDER BY expires_at_ms DESC,ceremony_id LIMIT 1`;

const all = async (db, sql, params) => {
  const result = await db.prepare(sql).bind(...params).all();
  return result?.success === true && Array.isArray(result.results) ? result.results : null;
};
const same = (a,b) => !!a && !!b && Object.keys(a).every(k=>a[k]===b[k]);
const pending = (row, deviceDigest, rpId) => Object.freeze({
  outcome: "pending", ceremonyId: row.ceremony_id, challenge: row.challenge,
  ceremonyDigest: row.ceremony_digest, expiresAtMs: row.expires_at_ms,
  devicePublicKeySha256: deviceDigest, rpId,
});

export function createReturningInvitedLoginStart({ db, issuer, apiOrigin, rpId, maxClockSkewMs, now }) {
  const allowedSkew = Math.min(maxClockSkewMs, 60000);
  return async ({ previousSessionId, issuedAtMs, deviceSignature }) => {
    const at = now();
    if (!ID.test(previousSessionId) || !SIG.test(deviceSignature)
        || !Number.isSafeInteger(issuedAtMs) || !Number.isSafeInteger(at)
        || issuedAtMs <= 0 || Math.abs(at-issuedAtMs)>allowedSkew) return REJECT;
    const lookup = [previousSessionId,apiOrigin,issuer,at,at];
    const rows = await all(db, SNAPSHOT, lookup);
    if (rows?.length!==1) return REJECT;
    const row=rows[0];
    try {
      const bytes=Buffer.from(deviceSignature,"base64url");
      if (bytes.length!==64 || bytes.toString("base64url")!==deviceSignature) return REJECT;
      const pub=await globalThis.crypto.subtle.importKey(
        "jwk",JSON.parse(row.public_key_jwk_json),{name:"ECDSA",namedCurve:"P-256"},false,["verify"],
      );
      const input=[CONTRACT,apiOrigin,previousSessionId,String(issuedAtMs)].join("\n");
      if (!await globalThis.crypto.subtle.verify(
        {name:"ECDSA",hash:"SHA-256"},pub,bytes,new TextEncoder().encode(input),
      )) return REJECT;
    } catch { return REJECT; }
    const args=[row.issuer,row.actor_id,row.device_id,row.credential_id,
      row.session_epoch,row.actor_epoch,row.device_key_epoch,at];
    const previous=(await all(db,OPEN,args))?.[0];
    if(previous) {
      const fresh=await all(db,SNAPSHOT,lookup);
      return fresh?.length===1&&same(row,fresh[0])
        ? pending(previous,row.device_public_key_sha256,rpId) : REJECT;
    }
    const ceremonyId=randomBytes(24).toString("base64url"), challenge=randomBytes(32).toString("base64url");
    const expires=at+TTL;
    if (!Number.isSafeInteger(expires)) return REJECT;
    const digest=createHash("sha256").update(ceremonyId).update("\n")
      .update(challenge).update("\n").update(String(expires)).digest("hex");
    // Bind issuance to the same live session/device snapshot in the write
    // statement. A second concurrent issuance reuses the pending challenge.
    await all(db,`
      INSERT INTO gameplay_identity_login_ceremonies
        (ceremony_id,issuer,actor_id,device_id,credential_id,challenge,ceremony_digest,
         expires_at_ms,consumed_at_ms,session_epoch,actor_epoch,device_key_epoch)
      SELECT ?,fresh.issuer,fresh.actor_id,fresh.device_id,fresh.credential_id,?,?,?,NULL,
        fresh.session_epoch,fresh.actor_epoch,fresh.device_key_epoch
      FROM (${SNAPSHOT}) fresh
      WHERE fresh.credential_id=? AND fresh.device_public_key_sha256=? AND fresh.public_key_jwk_json=?
        AND NOT EXISTS (${OPEN})
      RETURNING ceremony_id`,
      [ceremonyId,challenge,digest,expires,...lookup,row.credential_id,row.device_public_key_sha256,row.public_key_jwk_json,...args]);
    const latest=await all(db,SNAPSHOT,lookup), issued=(await all(db,OPEN,args))?.[0];
    return latest?.length===1&&same(row,latest[0])&&issued
      ? pending(issued,row.device_public_key_sha256,rpId) : REJECT;
  };
}
