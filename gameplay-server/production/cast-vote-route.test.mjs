import assert from "node:assert/strict";
import test from "node:test";
import { webcrypto } from "node:crypto";
import { createCastVoteRoute } from "./cast-vote-route.mjs";

const DESTINATION = "https://vote.example";
const BATTLE_ID = "a12b34cd-1234-4abc-8def-0123456789ab";
const ROUTE_PATH = `/v1/battles/${BATTLE_ID}/votes`;
const TRUSTED_FACTS = Object.freeze({
  scheme: "K1-SIG-V1",
  sessionId: "synthetic_session_id_01",
  actorId: "trusted_fixture_actor",
  sessionEpoch: 4,
  actorEpoch: 7,
  deviceKeyEpoch: 2,
  method: "POST",
  path: ROUTE_PATH,
  destinationOrigin: DESTINATION,
  nonce: "synthetic_nonce_0001",
  timestampMs: 1_800_000_000_000,
  bodySha256: "",
});

async function digest(bytes) {
  const value = new Uint8Array(await webcrypto.subtle.digest("SHA-256", bytes));
  return Array.from(value, byte => byte.toString(16).padStart(2, "0")).join("");
}

function request(body = '{"choice":"A"}', {
  path = ROUTE_PATH,
  method = "POST",
  headers = {},
} = {}) {
  return new Request(DESTINATION + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
    ...(method === "GET" || method === "HEAD" ? {} : { body }),
  });
}

function makeRoute({
  verifyProof,
  castVote = async () => ({ outcome: "committed", choice: "A" }),
  origin = DESTINATION,
} = {}) {
  const verifier = verifyProof || (async (req, expected) => {
    assert.equal(req.bodyUsed, false);
    const raw = new Uint8Array(await req.clone().arrayBuffer());
    return {
      ok: true,
      verifiedRequest: {
        ...TRUSTED_FACTS,
        path: expected.expectedPath,
        destinationOrigin: expected.expectedDestinationOrigin,
        bodySha256: await digest(raw),
      },
    };
  });
  return createCastVoteRoute({
    expectedDestinationOrigin: origin,
    verifyProof: verifier,
    voteTransaction: { castVote },
    cryptoProvider: webcrypto,
  });
}

test("matches only canonical vote route and rejects noncanonical IDs, query, method, and cookies", async () => {
  let proofCalls = 0;
  const handler = makeRoute({
    verifyProof: async () => { proofCalls++; return { ok: false, reason: "unauthorized" }; },
  });

  assert.equal(await handler(request(undefined, { path: "/v1/me" })), null);

  const invalidId = await handler(request(undefined, {
    path: "/v1/battles/A12b34cd-1234-4abc-8def-0123456789ab/votes",
  }));
  assert.equal(invalidId.status, 404);
  assert.equal(await invalidId.json().then(body => body.error), "NOT_FOUND");

  const query = await handler(request(undefined, { path: ROUTE_PATH + "?debug=1" }));
  assert.equal(query.status, 404);

  const get = await handler(request(undefined, { method: "GET" }));
  assert.equal(get.status, 405);
  assert.equal(await get.json().then(body => body.error), "METHOD_NOT_ALLOWED");

  const cookie = await handler(request('{"choice":"A"}', {
    headers: { Cookie: "session=untrusted" },
  }));
  assert.equal(cookie.status, 401);
  assert.equal(await cookie.json().then(body => body.error), "UNAUTHORIZED");
  assert.equal(proofCalls, 0);
});

test("authenticates the untouched Request and exact body before parsing and one transaction call", async () => {
  const events = [];
  let captured;
  let originalRequest;
  let verifiedRaw;
  let transactionCalls = 0;
  const handler = makeRoute({
    verifyProof: async (req, expected) => {
      events.push("proof");
      assert.notEqual(req, originalRequest);
      assert.equal(req.bodyUsed, false);
      assert.deepEqual(expected, {
        expectedMethod: "POST",
        expectedPath: ROUTE_PATH,
        expectedDestinationOrigin: DESTINATION,
      });
      verifiedRaw = new Uint8Array(await req.clone().arrayBuffer());
      return {
        ok: true,
        verifiedRequest: {
          ...TRUSTED_FACTS,
          path: expected.expectedPath,
          destinationOrigin: expected.expectedDestinationOrigin,
          bodySha256: await digest(verifiedRaw),
        },
      };
    },
    castVote: async input => {
      events.push("transaction");
      transactionCalls++;
      captured = input;
      assert.equal(input.request, originalRequest);
      assert.equal(input.request.bodyUsed, false);
      const serviceRaw = new Uint8Array(await input.request.clone().arrayBuffer());
      assert.deepEqual(serviceRaw, verifiedRaw);
      assert.equal(input.request.bodyUsed, false);
      return { outcome: "committed", choice: "A", voteId: "must-not-leak" };
    },
  });
  const raw = ' { "choice" : "A" }\n';
  originalRequest = request(raw);
  const response = await handler(originalRequest);

  assert.deepEqual(events, ["proof", "transaction"]);
  assert.equal(transactionCalls, 1);
  assert.equal(captured.battleId, BATTLE_ID);
  assert.equal(captured.choice, "A");
  assert.equal(captured.verifiedRequest.actorId, TRUSTED_FACTS.actorId);
  assert.equal(captured.verifiedRequest.nonce, TRUSTED_FACTS.nonce);
  assert.equal(originalRequest.bodyUsed, false);
  assert.deepEqual(await response.json(), { choice: "A", replayed: false });
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("Set-Cookie"), null);
});

test("rejects oversized or already-used request bodies without calling the transaction", async () => {
  let transactions = 0;
  const handler = makeRoute({
    castVote: async () => { transactions++; return { outcome: "committed", choice: "A" }; },
  });

  const oversized = await handler(request(`${" ".repeat(1025)}{\"choice\":\"A\"}`));
  assert.equal(oversized.status, 400);
  assert.deepEqual(await oversized.json(), { error: "INVALID_INPUT" });

  const used = request('{"choice":"A"}');
  await used.text();
  const usedResponse = await handler(used);
  assert.equal(usedResponse.status, 503);
  assert.deepEqual(await usedResponse.json(), { error: "COMMIT_REJECTED" });
  assert.equal(transactions, 0);
});

test("rejects invalid JSON and every non-exact A/B body without a transaction", async () => {
  let transactions = 0;
  const handler = makeRoute({ castVote: async () => { transactions++; return { outcome: "committed", choice: "A" }; } });
  for (const body of [
    "{",
    '{"choice":"C"}',
    '{"choice":"A","actorId":"spoof"}',
    '{"choice":"A","choice":"B"}',
    '{"choice":"\\u0041"}',
    "[]",
  ]) {
    const response = await handler(request(body));
    assert.ok([400].includes(response.status));
    const result = await response.json();
    assert.ok(["INVALID_JSON", "INVALID_INPUT"].includes(result.error));
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  }
  const wrongType = await handler(request('{"choice":"A"}', {
    headers: { "Content-Type": "text/plain" },
  }));
  assert.equal(wrongType.status, 400);
  assert.equal((await wrongType.json()).error, "INVALID_INPUT");
  assert.equal(transactions, 0);
});

test("body hash mismatch fails closed before JSON or transaction processing", async () => {
  let transactions = 0;
  const handler = makeRoute({
    verifyProof: async (_req, expected) => ({
      ok: true,
      verifiedRequest: {
        ...TRUSTED_FACTS,
        path: expected.expectedPath,
        destinationOrigin: expected.expectedDestinationOrigin,
        bodySha256: "0".repeat(64),
      },
    }),
    castVote: async () => { transactions++; return { outcome: "committed", choice: "A" }; },
  });
  const response = await handler(request('{"choice":"A"}'));
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error, "UNAUTHORIZED");
  assert.equal(transactions, 0);
});

test("verifier rejection and verifier failure return generic uncached errors", async () => {
  const denied = makeRoute({
    verifyProof: async req => {
      assert.equal(req.bodyUsed, false);
      return { ok: false, reason: "unauthorized" };
    },
  });
  const deniedResponse = await denied(request('{"choice":"A"}'));
  assert.equal(deniedResponse.status, 401);
  assert.deepEqual(await deniedResponse.json(), { error: "UNAUTHORIZED" });

  const unavailable = makeRoute({ verifyProof: async () => ({ ok: false, reason: "unavailable" }) });
  const unavailableResponse = await unavailable(request('{"choice":"A"}'));
  assert.equal(unavailableResponse.status, 503);
  assert.deepEqual(await unavailableResponse.json(), { error: "COMMIT_REJECTED" });
  assert.equal(unavailableResponse.headers.get("Cache-Control"), "no-store");
});

test("only authoritative commit and replay outcomes return the public ballot receipt", async () => {
  for (const outcome of ["committed", "replayed"]) {
    const handler = makeRoute({ castVote: async () => ({
      outcome, choice: "A", voteId: "private-vote-id", internalActorId: "private-actor-id",
    }) });
    const response = await handler(request('{"choice":"A"}'));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { choice: "A", replayed: outcome === "replayed" });
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  }

  const wrongChoice = makeRoute({ castVote: async () => ({ outcome: "committed", choice: "B" }) });
  const rejected = await wrongChoice(request('{"choice":"A"}'));
  assert.equal(rejected.status, 503);
  assert.deepEqual(await rejected.json(), { error: "COMMIT_REJECTED" });

  const unconfirmed = makeRoute({ castVote: async () => ({ ok: true, choice: "A" }) });
  const unconfirmedResponse = await unconfirmed(request('{"choice":"A"}'));
  assert.equal(unconfirmedResponse.status, 503);
  assert.deepEqual(await unconfirmedResponse.json(), { error: "COMMIT_REJECTED" });
});

test("authoritative safe rejections are projected without private identifiers", async () => {
  for (const [code, status] of [["NOT_FOUND", 404], ["BALLOT_IMMUTABLE", 409], ["VOTE_CLOSED", 409]]) {
    const handler = makeRoute({ castVote: async () => ({
      outcome: "rejected", code, battleId: "private-battle-id", voteId: "private-vote-id",
    }) });
    const response = await handler(request('{"choice":"A"}'));
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { error: code });
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  }
});

test("missing dependencies and transaction exceptions fail closed", async () => {
  assert.throws(() => createCastVoteRoute({ expectedDestinationOrigin: DESTINATION }), /K1 proof verifier/);
  assert.throws(() => createCastVoteRoute({
    expectedDestinationOrigin: DESTINATION,
    verifyProof: async () => ({ ok: false, reason: "unavailable" }),
  }), /vote transaction service/);
  assert.throws(() => createCastVoteRoute({
    expectedDestinationOrigin: "https://vote.example/path",
    verifyProof: async () => ({}),
    voteTransaction: { castVote() {} },
  }), /canonical HTTPS destination origin/);

  const handler = makeRoute({ castVote: async () => { throw new Error("private SQL error, IDs, and payload"); } });
  const response = await handler(request('{"choice":"A"}'));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "COMMIT_REJECTED" });
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});
