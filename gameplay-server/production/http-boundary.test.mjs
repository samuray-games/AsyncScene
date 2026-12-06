import assert from "node:assert/strict";
import { createHttpBoundary, APPLICATION_ORIGIN } from "./http-boundary.mjs";

const signedHeaders = {
  Origin: APPLICATION_ORIGIN,
  "Session-Id": "session-test",
  "Signature-Nonce": "nonce-test",
  "Signature-Timestamp": "1733500000",
  Signature: "signature-test",
};

function preflight({ method = "POST", headers = "content-type, session-id, signature-nonce, signature-timestamp, signature" } = {}) {
  return new Request("https://worker.example/v1/battles/b-1/commit", {
    method: "OPTIONS",
    headers: {
      Origin: APPLICATION_ORIGIN,
      "Access-Control-Request-Method": method,
      ...(headers ? { "Access-Control-Request-Headers": headers } : {}),
    },
  });
}

const cases = [];
async function check(name, fn) {
  await fn();
  cases.push(name);
}

await check("exact origin and K1 preflight", async () => {
  const boundary = createHttpBoundary({ handler: () => new Response("unused") });
  const response = await boundary(preflight(), {}, {});
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), APPLICATION_ORIGIN);
  assert.equal(response.headers.get("Access-Control-Allow-Methods"), "GET, POST");
  assert.match(response.headers.get("Access-Control-Allow-Headers"), /session-id/);
  assert.equal(response.headers.get("Access-Control-Allow-Credentials"), null);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
});

await check("unexpected origin, cookies, method and headers fail closed", async () => {
  let calls = 0;
  const boundary = createHttpBoundary({ handler: () => { calls += 1; return new Response("ok"); } });
  const foreign = await boundary(new Request("https://worker.example/", {
    headers: { Origin: "https://evil.example" },
  }), {}, {});
  assert.equal(foreign.status, 403);
  assert.equal(foreign.headers.get("Access-Control-Allow-Origin"), null);

  const cookie = await boundary(new Request("https://worker.example/", {
    headers: { Origin: APPLICATION_ORIGIN, Cookie: "sid=unexpected" },
  }), {}, {});
  assert.equal(cookie.status, 403);

  const put = await boundary(new Request("https://worker.example/", {
    method: "PUT", headers: { Origin: APPLICATION_ORIGIN },
  }), {}, {});
  assert.equal(put.status, 405);

  const badMethod = await boundary(preflight({ method: "DELETE" }), {}, {});
  assert.equal(badMethod.status, 403);
  const badHeader = await boundary(preflight({ headers: "content-type, authorization" }), {}, {});
  assert.equal(badHeader.status, 403);
  assert.equal(calls, 0);
});

await check("original signed request and raw body reach injected handler unchanged", async () => {
  const raw = '{"vote":"A","space":"  keep exact  ","n":1}\n';
  let seenRequest;
  const boundary = createHttpBoundary({
    handler: async (request) => {
      seenRequest = request;
      assert.equal(request.bodyUsed, false);
      const bytes = new Uint8Array(await request.arrayBuffer());
      assert.equal(new TextDecoder().decode(bytes), raw);
      return new Response("accepted", { status: 202 });
    },
  });
  const request = new Request("https://worker.example/v1/battles/b-1/commit", {
    method: "POST",
    headers: { ...signedHeaders, "Content-Type": "application/json" },
    body: raw,
  });
  const response = await boundary(request, { trusted: true }, {});
  assert.equal(seenRequest, request);
  assert.equal(response.status, 202);
  assert.equal(await response.text(), "accepted");
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), APPLICATION_ORIGIN);
});

await check("origin alone does not authenticate", async () => {
  const boundary = createHttpBoundary({
    handler: (request) => request.headers.has("Signature")
      ? new Response("accepted", { status: 200 })
      : new Response(JSON.stringify({ error: "UNAUTHENTICATED" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
  });
  const response = await boundary(new Request("https://worker.example/v1/me", {
    headers: { Origin: APPLICATION_ORIGIN },
  }), {}, {});
  assert.equal(response.status, 401);
  assert.equal(await response.text(), JSON.stringify({ error: "UNAUTHENTICATED" }));
});

await check("handler errors are generic, private and never set cookies", async () => {
  const broken = createHttpBoundary({
    handler: () => { throw new Error("secret binding and request data"); },
  });
  const error = await broken(new Request("https://worker.example/v1/me", {
    headers: { Origin: APPLICATION_ORIGIN },
  }), {}, {});
  assert.equal(error.status, 500);
  assert.equal(await error.text(), JSON.stringify({ error: "INTERNAL_ERROR" }));
  assert.equal(error.headers.get("Cache-Control"), "private, no-store");
  assert.equal(error.headers.get("Set-Cookie"), null);
  assert.equal(error.headers.get("Access-Control-Allow-Credentials"), null);

  const serverError = createHttpBoundary({
    handler: () => new Response("secret internal detail", { status: 503 }),
  });
  const sanitized = await serverError(new Request("https://worker.example/v1/me", {
    headers: { Origin: APPLICATION_ORIGIN },
  }), {}, {});
  assert.equal(sanitized.status, 500);
  assert.equal(await sanitized.text(), JSON.stringify({ error: "INTERNAL_ERROR" }));

  const cookies = createHttpBoundary({
    handler: () => new Response("ok", { headers: { "Set-Cookie": "sid=secret; Secure" } }),
  });
  const response = await cookies(new Request("https://worker.example/v1/me", {
    headers: { Origin: APPLICATION_ORIGIN },
  }), {}, {});
  assert.equal(response.headers.get("Set-Cookie"), null);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
});

await check("missing handler and non-approved origin configuration are rejected", async () => {
  assert.throws(() => createHttpBoundary({}), /handler is required/);
  assert.throws(
    () => createHttpBoundary({ origin: "https://*.github.io", handler: () => new Response() }),
    /origin configuration is invalid/,
  );
});

console.log(`http-boundary: ${cases.length}/${cases.length} checks passed`);
for (const name of cases) console.log(`PASS ${name}`);
