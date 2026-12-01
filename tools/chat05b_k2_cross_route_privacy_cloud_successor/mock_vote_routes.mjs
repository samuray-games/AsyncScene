// HTTP-only adapter for the pure cross-route decision model.
// The existing transport suite uses this harness; deterministic logic lives in
// cross_route_vote_model.mjs and is directly exercised by in-process tests.
// This harness binds only to 127.0.0.1 and is pending transport verification
// wherever the execution environment denies listener creation.

import http from "node:http";
import { createCrossRouteVoteModel } from "./cross_route_vote_model.mjs";

function sendJson(res, status, headers, body) {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
}

function bearerToken(request) {
  const value = request.headers.authorization ?? "";
  return value.startsWith("Bearer ") ? value.slice(7) : null;
}

export async function startMockVoteServer({ port = 0, model = createCrossRouteVoteModel() } = {}) {
  async function router(req, res) {
    const url = new URL(req.url, "http://localhost");
    const body = req.method === "POST" ? await readBody(req) : {};
    const result = model.route({
      method: req.method,
      path: url.pathname,
      token: bearerToken(req),
      body,
    });
    sendJson(res, result.status, result.headers, result.body);
  }

  const server = http.createServer((req, res) => {
    router(req, res).catch((error) => {
      console.error("mock error:", error);
      if (!res.headersSent) res.writeHead(500).end(JSON.stringify({ error: "INTERNAL" }));
    });
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  const { port: actualPort } = server.address();
  const base = `http://127.0.0.1:${actualPort}`;
  const go = (path, options = {}) => fetch(`${base}${path}`, options);

  const seed = async (action, body) => {
    const response = await go(`/__seed__/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`seed /${action} failed: ${response.status} ${await response.text()}`);
    return response.json();
  };

  return {
    base,
    go,
    seed,
    model,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
