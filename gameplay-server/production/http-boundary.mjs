const APPLICATION_ORIGIN = "https://samuray-games.github.io";
const ALLOWED_METHODS = new Set(["GET", "POST"]);
const ALLOWED_HEADERS = new Set([
  "content-type",
  "session-id",
  "signature-nonce",
  "signature-timestamp",
  "signature",
]);
const ALLOW_HEADERS_VALUE = [...ALLOWED_HEADERS].sort().join(", ");

function jsonError(status, code, origin) {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "Content-Type": "application/json; charset=utf-8",
    Vary: "Origin",
  });
  if (origin === APPLICATION_ORIGIN) {
    headers.set("Access-Control-Allow-Origin", APPLICATION_ORIGIN);
  }
  return new Response(JSON.stringify({ error: code }), { status, headers });
}

function withBoundaryHeaders(response, origin) {
  const headers = new Headers(response.headers);
  headers.delete("Set-Cookie");
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Cache-Control", "private, no-store");
  headers.set("Vary", appendVary(headers.get("Vary"), "Origin"));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function appendVary(current, value) {
  const values = (current || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (!values.some((item) => item.toLowerCase() === value.toLowerCase())) {
    values.push(value);
  }
  return values.join(", ");
}

function requestedHeadersAllowed(value) {
  if (!value) return true;
  return value
    .split(",")
    .map((header) => header.trim().toLowerCase())
    .filter(Boolean)
    .every((header) => ALLOWED_HEADERS.has(header));
}

function preflight(request, origin) {
  const method = request.headers.get("Access-Control-Request-Method");
  const headers = request.headers.get("Access-Control-Request-Headers");
  if (!method || !ALLOWED_METHODS.has(method.toUpperCase()) ||
      !requestedHeadersAllowed(headers)) {
    return jsonError(403, "CORS_PREFLIGHT_REJECTED", origin);
  }
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST",
      "Access-Control-Allow-Headers": ALLOW_HEADERS_VALUE,
      "Cache-Control": "private, no-store",
      Vary: "Origin",
    },
  });
}

/**
 * Creates a production HTTP boundary around the already-authenticated social
 * operation handler. Authentication and operation routing remain the handler's
 * responsibility; Origin is only a browser response-isolation control.
 */
export function createHttpBoundary({ origin = APPLICATION_ORIGIN, handler } = {}) {
  if (origin !== APPLICATION_ORIGIN) {
    throw new TypeError("HTTP boundary origin configuration is invalid");
  }
  if (typeof handler !== "function") {
    throw new TypeError("HTTP boundary handler is required");
  }

  return async function fetch(request, env, ctx) {
    const requestOrigin = request.headers.get("Origin");
    if (requestOrigin !== origin) {
      return jsonError(403, "ORIGIN_NOT_ALLOWED");
    }
    if (request.headers.has("Cookie")) {
      return jsonError(403, "CREDENTIALS_NOT_ALLOWED", requestOrigin);
    }
    if (request.method === "OPTIONS") {
      return preflight(request, requestOrigin);
    }
    if (!ALLOWED_METHODS.has(request.method)) {
      return jsonError(405, "METHOD_NOT_ALLOWED", requestOrigin);
    }

    try {
      const response = await handler(request, env, ctx);
      if (!(response instanceof Response) || response.status >= 500) {
        return jsonError(500, "INTERNAL_ERROR", requestOrigin);
      }
      return withBoundaryHeaders(response, requestOrigin);
    } catch {
      return jsonError(500, "INTERNAL_ERROR", requestOrigin);
    }
  };
}

export { APPLICATION_ORIGIN };
