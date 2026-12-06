const SIGNATURE_SCHEME = "K1-SIG-V1";
const SESSION_ID_RE = /^[A-Za-z0-9_-]{16,128}$/;
const NONCE_RE = /^[A-Za-z0-9_-]{16,64}$/;
const TIMESTAMP_RE = /^(0|[1-9][0-9]{0,15})$/;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isSafeNonNegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function isPositiveBound(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function isIdentity(value) {
  return typeof value === "string"
    && value.length > 0
    && value.length <= 128
    && value.trim() === value
    && !/[\u0000-\u001f\u007f]/u.test(value);
}

function isExpectedPath(value) {
  return typeof value === "string"
    && value.startsWith("/")
    && !value.startsWith("//")
    && !/[#\\]/u.test(value);
}

function isHttpsOrigin(value) {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:"
      && url.origin === value
      && url.username === ""
      && url.password === "";
  } catch {
    return false;
  }
}

function bytesToBase64Url(bytes) {
  if (typeof globalThis.btoa !== "function") return null;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return globalThis.btoa(binary)
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function decodeBase64Url(value, expectedLength) {
  if (typeof value !== "string" || !BASE64URL_RE.test(value)) return null;
  if (typeof globalThis.atob !== "function") return null;

  const padded = value.replace(/-/g, "+").replace(/_/g, "/")
    + "=".repeat((4 - (value.length % 4)) % 4);
  let binary;
  try {
    binary = globalThis.atob(padded);
  } catch {
    return null;
  }

  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  if (bytesToBase64Url(bytes) !== value) return null;
  if (expectedLength !== undefined && bytes.byteLength !== expectedLength) return null;
  return bytes;
}

function canonicalSignatureText({ method, path, bodySha256, nonce, timestamp, sessionId }) {
  return [
    SIGNATURE_SCHEME,
    method,
    path,
    bodySha256,
    nonce,
    String(timestamp),
    sessionId,
  ].join("\n");
}

function isPublicP256Jwk(value) {
  return isRecord(value)
    && value.kty === "EC"
    && value.crv === "P-256"
    && typeof value.x === "string"
    && typeof value.y === "string"
    && !Object.hasOwn(value, "d");
}

function validTrustedSession(session, sessionId, expectedDestinationOrigin, nowMs) {
  if (!isRecord(session)
      || session.sessionId !== sessionId
      || session.active !== true
      || session.revokedAt !== null
      || session.apiOrigin !== expectedDestinationOrigin
      || !isIdentity(session.actorId)
      || !isSafeNonNegativeInteger(session.expiresAtMs)
      || nowMs >= session.expiresAtMs
      || !isSafeNonNegativeInteger(session.sessionEpoch)
      || !isSafeNonNegativeInteger(session.currentSessionEpoch)
      || session.sessionEpoch !== session.currentSessionEpoch
      || !isSafeNonNegativeInteger(session.actorEpoch)
      || !isSafeNonNegativeInteger(session.currentActorEpoch)
      || session.actorEpoch !== session.currentActorEpoch
      || !isSafeNonNegativeInteger(session.deviceKeyEpoch)
      || !isSafeNonNegativeInteger(session.currentDeviceKeyEpoch)
      || session.deviceKeyEpoch !== session.currentDeviceKeyEpoch
      || !isPublicP256Jwk(session.devicePublicKeyJwk)) {
    return false;
  }
  return true;
}

async function readBoundedBodyBytes(request, maxBodyBytes) {
  let clone;
  try {
    clone = request.clone();
  } catch {
    return null;
  }

  if (!clone.body) return new Uint8Array(0);
  const reader = clone.body.getReader();
  const chunks = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) return null;
      totalBytes += value.byteLength;
      if (totalBytes > maxBodyBytes) {
        // Do not await a clone-tee cancellation; the untouched request branch
        // may keep the stream's cancellation promise pending.
        void reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // A rejected or cancelled body is not reusable.
    }
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function unavailable() {
  return Object.freeze({ ok: false, reason: "unavailable" });
}

function unauthorized() {
  return Object.freeze({ ok: false, reason: "unauthorized" });
}

/**
 * Build a K1-SIG-V1 proof verifier for one server-configured destination,
 * method, and path. The caller must provide approved bounded settings and a
 * trusted session/device reader. This verifies proof of possession only:
 * it does not authorize a game operation, consume a nonce, create a session,
 * or replace the later authoritative transaction that rechecks epochs/revoke
 * state and consumes the nonce together with the operation's effect.
 */
export function createK1RequestVerifier({
  expectedDestinationOrigin,
  expectedMethod,
  expectedPath,
  approvedSettings,
  resolveTrustedSession,
  now = () => Date.now(),
  cryptoProvider = globalThis.crypto,
} = {}) {
  const configured = isHttpsOrigin(expectedDestinationOrigin)
    && typeof expectedMethod === "string"
    && /^[A-Z]{3,16}$/u.test(expectedMethod)
    && isExpectedPath(expectedPath)
    && isRecord(approvedSettings)
    && isPositiveBound(approvedSettings.maxClockSkewMs)
    && isPositiveBound(approvedSettings.maxBodyBytes)
    && typeof resolveTrustedSession === "function"
    && typeof now === "function"
    && cryptoProvider !== null
    && typeof cryptoProvider === "object"
    && cryptoProvider.subtle
    && typeof cryptoProvider.subtle.digest === "function"
    && typeof cryptoProvider.subtle.importKey === "function"
    && typeof cryptoProvider.subtle.verify === "function";

  if (!configured) return async () => unavailable();

  const maxClockSkewMs = approvedSettings.maxClockSkewMs;
  const maxBodyBytes = approvedSettings.maxBodyBytes;

  return async function verifyK1Request(request) {
    try {
      if (!request
          || typeof request.method !== "string"
          || typeof request.url !== "string"
          || !request.headers
          || typeof request.headers.get !== "function"
          || typeof request.clone !== "function"
          || request.method !== expectedMethod) {
        return unauthorized();
      }

      const url = new URL(request.url);
      if (url.origin !== expectedDestinationOrigin
          || url.pathname + url.search !== expectedPath) {
        return unauthorized();
      }

      const sessionId = request.headers.get("Session-Id");
      const nonce = request.headers.get("Signature-Nonce");
      const timestampText = request.headers.get("Signature-Timestamp");
      const signatureText = request.headers.get("Signature");

      if (typeof sessionId !== "string"
          || !SESSION_ID_RE.test(sessionId)
          || typeof nonce !== "string"
          || !NONCE_RE.test(nonce)
          || typeof timestampText !== "string"
          || !TIMESTAMP_RE.test(timestampText)
          || typeof signatureText !== "string") {
        return unauthorized();
      }

      const timestamp = Number(timestampText);
      const serverNowMs = now();
      if (!Number.isSafeInteger(timestamp)
          || !Number.isSafeInteger(serverNowMs)
          || timestamp <= 0
          || serverNowMs < 0
          || Math.abs(serverNowMs - timestamp) > maxClockSkewMs) {
        return unauthorized();
      }

      const contentLength = request.headers.get("content-length");
      if (contentLength !== null) {
        if (!/^(0|[1-9][0-9]*)$/u.test(contentLength)) return unauthorized();
        const declaredLength = Number(contentLength);
        if (!Number.isSafeInteger(declaredLength) || declaredLength > maxBodyBytes) {
          return unauthorized();
        }
      }

      let trustedSession;
      try {
        trustedSession = await resolveTrustedSession(sessionId);
      } catch {
        return unauthorized();
      }

      if (!validTrustedSession(
        trustedSession,
        sessionId,
        expectedDestinationOrigin,
        serverNowMs,
      )) {
        return unauthorized();
      }

      const bodyBytes = await readBoundedBodyBytes(request, maxBodyBytes);
      if (bodyBytes === null) return unauthorized();

      const signatureBytes = decodeBase64Url(signatureText, 64);
      if (!signatureBytes) return unauthorized();

      const bodyDigest = new Uint8Array(
        await cryptoProvider.subtle.digest("SHA-256", bodyBytes),
      );
      const bodySha256 = Array.from(
        bodyDigest,
        byte => byte.toString(16).padStart(2, "0"),
      ).join("");
      const signedText = canonicalSignatureText({
        method: expectedMethod,
        path: expectedPath,
        bodySha256,
        nonce,
        timestamp,
        sessionId,
      });

      const publicKey = await cryptoProvider.subtle.importKey(
        "jwk",
        trustedSession.devicePublicKeyJwk,
        { name: "ECDSA", namedCurve: "P-256" },
        false,
        ["verify"],
      );
      const signatureValid = await cryptoProvider.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        publicKey,
        signatureBytes,
        new TextEncoder().encode(signedText),
      );
      if (!signatureValid) return unauthorized();

      return Object.freeze({
        ok: true,
        verifiedRequest: Object.freeze({
          scheme: SIGNATURE_SCHEME,
          sessionId: trustedSession.sessionId,
          actorId: trustedSession.actorId,
          sessionEpoch: trustedSession.sessionEpoch,
          actorEpoch: trustedSession.actorEpoch,
          deviceKeyEpoch: trustedSession.deviceKeyEpoch,
          method: expectedMethod,
          path: expectedPath,
          destinationOrigin: expectedDestinationOrigin,
          nonce,
          timestampMs: timestamp,
          bodySha256,
        }),
      });
    } catch {
      return unauthorized();
    }
  };
}
