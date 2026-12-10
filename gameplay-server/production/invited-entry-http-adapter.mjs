import { createTrustedInvitedEntryComposition } from "./invited-trusted-entry-composition.mjs";

const REGISTRATION_PATH = "/v1/invited/registration";
const LOGIN_PATH = "/v1/invited/login";
const PREFLIGHT_HEADERS = new Set(["content-type"]);
const MAX_BODY_BYTES = 262_144;
const MAX_ASSERTION_BYTES = 65_536;
const BASE64URL = /^[A-Za-z0-9_-]+$/u;
const OPAQUE_ID = /^[A-Za-z0-9_-]{16,128}$/u;
const SHA256_HEX = /^[0-9a-f]{64}$/u;
const REGISTRATION_FIELDS = Object.freeze(["proofEnvelope", "credentialEnrollmentEnvelope"]);
const LOGIN_FIELDS = Object.freeze([
  "ceremonyId", "ceremonyDigest", "devicePublicKeySha256", "assertionBytesBase64url",
]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function jsonResponse(value, status = 200, pageOrigin = null) {
  const headers = {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  };
  if (pageOrigin !== null) {
    headers["Access-Control-Allow-Origin"] = pageOrigin;
    headers.Vary = "Origin";
  }
  return new Response(JSON.stringify(value), {
    status,
    headers,
  });
}

function preflightResponse(pageOrigin) {
  return new Response(null, {
    status: 204,
    headers: {
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": pageOrigin,
      "Access-Control-Allow-Methods": "POST",
      "Access-Control-Allow-Headers": "Content-Type",
      Vary: "Origin, Access-Control-Request-Method, Access-Control-Request-Headers",
    },
  });
}

function outcomeResponse(result, kind, pageOrigin = null, includeFirstLoginCeremony = false) {
  if (!isRecord(result) || typeof result.outcome !== "string") {
    return jsonResponse({ outcome: "unavailable" }, 503, pageOrigin);
  }
  if (kind === "registration") {
    if (result.outcome === "registered") {
      if (exactFields(result, ["outcome"], ["outcome"])) {
        return jsonResponse({ outcome: "registered" }, 200, pageOrigin);
      }
      if (!exactFields(result, ["outcome", "loginCeremony"], ["outcome", "loginCeremony"])
          || !validFirstLoginCeremony(result.loginCeremony)) {
        return jsonResponse({ outcome: "unavailable" }, 503, pageOrigin);
      }
      if (!includeFirstLoginCeremony) return jsonResponse({ outcome: "registered" }, 200, pageOrigin);
      const ceremony = result.loginCeremony;
      return jsonResponse({ outcome: "registered", loginCeremony: {
        ceremonyId: ceremony.ceremonyId,
        challenge: ceremony.challenge,
        ceremonyDigest: ceremony.ceremonyDigest,
        expiresAtMs: ceremony.expiresAtMs,
      } }, 200, pageOrigin);
    }
    if (result.outcome === "already_registered") {
      return exactFields(result, ["outcome"], ["outcome"])
        ? jsonResponse({ outcome: "already_registered" }, 200, pageOrigin)
        : jsonResponse({ outcome: "unavailable" }, 503, pageOrigin);
    }
    if (result.outcome === "rejected") return jsonResponse({ outcome: "rejected" }, 400, pageOrigin);
    return jsonResponse({ outcome: "unavailable" }, 503, pageOrigin);
  }
  if (result.outcome === "committed" && typeof result.sessionId === "string") {
    return jsonResponse({ outcome: "committed", sessionId: result.sessionId }, 200, pageOrigin);
  }
  if (result.outcome === "already_committed") {
    return jsonResponse({ outcome: "already_committed" }, 409, pageOrigin);
  }
  if (result.outcome === "rejected") return jsonResponse({ outcome: "rejected" }, 401, pageOrigin);
  return jsonResponse({ outcome: "unavailable" }, 503, pageOrigin);
}

function exactFields(value, allowed, required) {
  if (!isRecord(value)) return false;
  const keys = Object.keys(value);
  return keys.every(key => allowed.includes(key)) && required.every(key => Object.hasOwn(value, key));
}

function validFirstLoginCeremony(value) {
  const fields = ["ceremonyId", "challenge", "ceremonyDigest", "expiresAtMs"];
  return exactFields(value, fields, fields)
    && typeof value.ceremonyId === "string" && OPAQUE_ID.test(value.ceremonyId)
    && typeof value.challenge === "string" && /^[A-Za-z0-9_-]{16,1024}$/u.test(value.challenge)
    && typeof value.ceremonyDigest === "string" && SHA256_HEX.test(value.ceremonyDigest)
    && Number.isSafeInteger(value.expiresAtMs) && value.expiresAtMs > 0;
}

function canonicalBytes(value) {
  if (typeof value !== "string" || value.length === 0 || !BASE64URL.test(value)
      || value.length % 4 === 1) return null;
  try {
    const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/")
      + "=".repeat((4 - value.length % 4) % 4));
    if (binary.length === 0 || binary.length > MAX_ASSERTION_BYTES) return null;
    let encoded = "";
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      const byte = binary.charCodeAt(i);
      bytes[i] = byte;
      encoded += String.fromCharCode(byte);
    }
    const roundTrip = btoa(encoded).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
    return roundTrip === value ? bytes : null;
  } catch {
    return null;
  }
}

async function readJson(request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return null;
  }
  const length = request.headers.get("content-length");
  if (length !== null) {
    if (!/^(0|[1-9][0-9]*)$/u.test(length)) return null;
    const declared = Number(length);
    if (!Number.isSafeInteger(declared) || declared > MAX_BODY_BYTES) return null;
  }
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array) || value.byteLength > MAX_BODY_BYTES - total) {
        void reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } catch {
    return null;
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  if (total === 0) return null;
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
}

function canonicalHttpsOrigin(value) {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.origin === value
      && url.username === "" && url.password === "";
  } catch {
    return false;
  }
}

/**
 * Creates a standalone Request/Response adapter over the already trusted
 * registration and private-login authorities. This module owns no route mount,
 * verifier, identity derivation, session store, or database.
 *
 * gameKey and expectedDestinationOrigin must come from server-owned configuration.
 * The browser receives a first-commit sessionId only so the existing
 * InvitedSessionHandoff can store it through SocialSession's origin/generation
 * guard; this adapter does not set cookies or define client-side persistence.
 */
export function createInvitedEntryHttpAdapter({
  registrationAuthority,
  loginComposition,
  gameKey,
  expectedDestinationOrigin,
  allowedPageOrigins,
  includeFirstLoginCeremony = false,
} = {}) {
  if (typeof includeFirstLoginCeremony !== "boolean") {
    throw new TypeError("The first-login ceremony response must be explicitly enabled or disabled");
  }
  if (!canonicalHttpsOrigin(expectedDestinationOrigin)) {
    throw new TypeError("A canonical HTTPS destination origin is required");
  }
  if (!Array.isArray(allowedPageOrigins)
      || !allowedPageOrigins.every(canonicalHttpsOrigin)) {
    throw new TypeError("An explicit array of canonical HTTPS page origins is required");
  }
  if (gameKey === undefined || gameKey === null) {
    throw new TypeError("The server-owned game key is required");
  }
  const trustedEntry = createTrustedInvitedEntryComposition({
    registrationAuthority,
    loginComposition,
  });
  const allowedOrigins = new Set(allowedPageOrigins);

  return async function handleInvitedEntry(request) {
    if (!request || typeof request.url !== "string" || !request.headers) {
      return jsonResponse({ outcome: "rejected" }, 404);
    }
    let url;
    try { url = new URL(request.url); } catch {
      return jsonResponse({ outcome: "rejected" }, 404);
    }
    const isRegistration = url.pathname === REGISTRATION_PATH;
    const isLogin = url.pathname === LOGIN_PATH;
    if (!isRegistration && !isLogin) return null;
    const requestOrigin = request.headers.get("Origin");
    const pageOrigin = requestOrigin !== null && allowedOrigins.has(requestOrigin)
      ? requestOrigin : null;
    if (requestOrigin !== null && pageOrigin === null) {
      return jsonResponse({ outcome: "rejected" }, 403);
    }
    if (url.origin !== expectedDestinationOrigin || url.search !== "") {
      return jsonResponse({ outcome: "rejected" }, 404, pageOrigin);
    }
    if (request.method === "OPTIONS") {
      if (pageOrigin === null
          || request.headers.get("Access-Control-Request-Method") !== "POST") {
        return jsonResponse({ outcome: "rejected" }, 403, pageOrigin);
      }
      const requestedHeadersText = request.headers.get("Access-Control-Request-Headers");
      const requestedHeaders = requestedHeadersText === null ? []
        : requestedHeadersText.split(",").map(header => header.trim().toLowerCase());
      if (requestedHeaders.some(header => header.length === 0 || !PREFLIGHT_HEADERS.has(header))) {
        return jsonResponse({ outcome: "rejected" }, 403, pageOrigin);
      }
      return preflightResponse(pageOrigin);
    }
    if (request.method !== "POST") {
      return jsonResponse({ outcome: "rejected" }, 405, pageOrigin);
    }
    if (request.headers.has("Cookie")) return jsonResponse({ outcome: "rejected" }, 401, pageOrigin);

    const body = await readJson(request);
    if (!body) return jsonResponse({ outcome: "rejected" }, 400, pageOrigin);

    if (isRegistration) {
      const required = ["proofEnvelope"];
      if (!exactFields(body, REGISTRATION_FIELDS, required)
          || !isRecord(body.proofEnvelope)
          || Object.hasOwn(body, "credentialEnrollmentEnvelope")
            && !isRecord(body.credentialEnrollmentEnvelope)) {
        return jsonResponse({ outcome: "rejected" }, 400, pageOrigin);
      }
      let result;
      try {
        result = await trustedEntry.registerInvitedViewer({
          ...body,
          gameKey,
        });
      } catch {
        result = { outcome: "unavailable" };
      }
      return outcomeResponse(result, "registration", pageOrigin, includeFirstLoginCeremony);
    }

    if (!exactFields(body, LOGIN_FIELDS, LOGIN_FIELDS)) {
      return jsonResponse({ outcome: "rejected" }, 400, pageOrigin);
    }
    if (typeof body.ceremonyId !== "string" || !OPAQUE_ID.test(body.ceremonyId)
        || typeof body.ceremonyDigest !== "string" || !SHA256_HEX.test(body.ceremonyDigest)
        || typeof body.devicePublicKeySha256 !== "string" || !SHA256_HEX.test(body.devicePublicKeySha256)) {
      return jsonResponse({ outcome: "rejected" }, 400, pageOrigin);
    }
    const assertionBytes = canonicalBytes(body.assertionBytesBase64url);
    if (!assertionBytes) return jsonResponse({ outcome: "rejected" }, 400, pageOrigin);
    let result;
    try {
      result = await trustedEntry.finishInvitedViewerLoginV1({
        ceremonyId: body.ceremonyId,
        ceremonyDigest: body.ceremonyDigest,
        devicePublicKeySha256: body.devicePublicKeySha256,
        assertionBytes,
      });
    } catch {
      result = { outcome: "unavailable" };
    }
    return outcomeResponse(result, "login", pageOrigin);
  };
}
