const PATH = "/v1/invited/login/begin";
const MAX_BODY_BYTES = 262_144;
const PREFLIGHT_HEADERS = new Set(["content-type"]);
const OPAQUE_ID = /^[A-Za-z0-9_-]{16,128}$/u;
const BASE64URL = /^[A-Za-z0-9_-]{16,1024}$/u;
const SHA256 = /^[0-9a-f]{64}$/u;

function record(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    && [Object.prototype, null].includes(Object.getPrototypeOf(v));
}
function exact(v, fields) {
  if (!record(v)) return false;
  const keys = Reflect.ownKeys(v);
  if (!keys.every(k => typeof k === "string" && fields.includes(k))
      || !fields.every(k => keys.includes(k))) return false;
  return fields.every(k => {
    const d = Object.getOwnPropertyDescriptor(v, k);
    return d && Object.hasOwn(d, "value") && d.get === undefined && d.set === undefined;
  });
}
function origin(v) {
  if (typeof v !== "string") return false;
  try { const u = new URL(v); return u.protocol === "https:" && u.origin === v && !u.username && !u.password; }
  catch { return false; }
}
function response(body, status, pageOrigin = null) {
  const headers = { "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff" };
  if (pageOrigin) { headers["Access-Control-Allow-Origin"] = pageOrigin; headers.Vary = "Origin"; }
  return new Response(JSON.stringify(body), { status, headers });
}
function preflight(pageOrigin) {
  return new Response(null, { status: 204, headers: {
    "Cache-Control": "no-store", "Access-Control-Allow-Origin": pageOrigin,
    "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type",
    Vary: "Origin, Access-Control-Request-Method, Access-Control-Request-Headers",
  } });
}
async function json(request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return null;
  const length = request.headers.get("content-length");
  if (length !== null && (!/^(0|[1-9][0-9]*)$/u.test(length)
      || !Number.isSafeInteger(Number(length)) || Number(length) > MAX_BODY_BYTES)) return null;
  if (!request.body) return null;
  const reader = request.body.getReader(), chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array) || value.byteLength > MAX_BODY_BYTES - size) {
        void reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value); size += value.byteLength;
    }
  } catch { return null; }
  finally { try { reader.releaseLock(); } catch {} }
  if (!size) return null;
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { return null; }
}

/** Unmounted route adapter. Identity resolution and durable writes stay server-side. */
export function createInvitedLoginBeginHttpRoute({
  beginAuthority, expectedDestinationOrigin, allowedPageOrigins,
} = {}) {
  if (!beginAuthority || typeof beginAuthority.beginInvitedLoginV1 !== "function") {
    throw new TypeError("The trusted invited-login begin authority is required");
  }
  if (!origin(expectedDestinationOrigin)) throw new TypeError("A canonical HTTPS destination origin is required");
  if (!Array.isArray(allowedPageOrigins) || !allowedPageOrigins.every(origin)) {
    throw new TypeError("An explicit array of canonical HTTPS page origins is required");
  }
  const allowed = new Set(allowedPageOrigins);
  return async function handle(request) {
    if (!request || typeof request.url !== "string" || !request.headers) return response({ outcome: "rejected" }, 404);
    let url;
    try { url = new URL(request.url); } catch { return response({ outcome: "rejected" }, 404); }
    if (url.pathname !== PATH) return null;
    const suppliedOrigin = request.headers.get("Origin");
    const pageOrigin = suppliedOrigin !== null && allowed.has(suppliedOrigin) ? suppliedOrigin : null;
    if (suppliedOrigin !== null && pageOrigin === null) return response({ outcome: "rejected" }, 403);
    if (url.origin !== expectedDestinationOrigin || url.search) return response({ outcome: "rejected" }, 404, pageOrigin);
    if (request.method === "OPTIONS") {
      if (pageOrigin === null || request.headers.get("Access-Control-Request-Method") !== "POST") {
        return response({ outcome: "rejected" }, 403, pageOrigin);
      }
      const text = request.headers.get("Access-Control-Request-Headers");
      const requested = text === null ? [] : text.split(",").map(h => h.trim().toLowerCase());
      if (requested.some(h => !h || !PREFLIGHT_HEADERS.has(h))) return response({ outcome: "rejected" }, 403, pageOrigin);
      return preflight(pageOrigin);
    }
    if (request.method !== "POST") return response({ outcome: "rejected" }, 405, pageOrigin);
    if (request.headers.has("Cookie")) return response({ outcome: "rejected" }, 401, pageOrigin);
    const body = await json(request);
    if (!exact(body, ["proofEnvelope"]) || !record(body.proofEnvelope)) return response({ outcome: "rejected" }, 400, pageOrigin);
    let result;
    try { result = await beginAuthority.beginInvitedLoginV1({ proofEnvelope: body.proofEnvelope }); }
    catch { result = null; }
    if (!record(result)) return response({ outcome: "unavailable" }, 503, pageOrigin);
    if (result.outcome === "rejected" && Reflect.ownKeys(result).length === 1) {
      return response({ outcome: "rejected" }, 401, pageOrigin);
    }
    if (result.outcome !== "begun" || !exact(result.ceremony,
      ["ceremonyId", "challenge", "ceremonyDigest", "expiresAtMs"])
        || !OPAQUE_ID.test(result.ceremony.ceremonyId)
        || !BASE64URL.test(result.ceremony.challenge)
        || !SHA256.test(result.ceremony.ceremonyDigest)
        || !Number.isSafeInteger(result.ceremony.expiresAtMs)) {
      return response({ outcome: "unavailable" }, 503, pageOrigin);
    }
    return response({ outcome: "begun", ceremony: result.ceremony }, 200, pageOrigin);
  };
}
