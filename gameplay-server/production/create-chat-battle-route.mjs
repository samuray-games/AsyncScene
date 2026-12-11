// Ordinary chat contract; never falls back to the administrative route.
const id = /^[A-Za-z0-9_-]{1,64}$/u;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const maxBytes = 512;
const errors = {
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  IDEMPOTENCY_CONFLICT: 409,
  PARTICIPANT_BUSY: 409,
  COMMIT_REJECTED: 503,
};

function response(payload, status) {
  return Response.json(payload, {status, headers: {
    "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
  }});
}

async function readCommand(request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()
    !== "application/json") return null;
  const reader = request.clone().body?.getReader();
  if (!reader) return null;
  try {
    const bytes = new Uint8Array(maxBytes);
    let offset = 0;
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      if (offset + value.byteLength > maxBytes) {
        void reader.cancel().catch(() => {});
        return null;
      }
      bytes.set(value, offset);
      offset += value.byteLength;
    }
    const body = JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(bytes.subarray(0, offset)));
    if (!body || Object.keys(body).length !== 2 ||
      !Object.hasOwn(body, "opponentActorId") || !Object.hasOwn(body, "clientOperationId") ||
      typeof body.opponentActorId !== "string" || !id.test(body.opponentActorId) ||
      typeof body.clientOperationId !== "string" || !id.test(body.clientOperationId)) return null;
    return Object.freeze({opponentActorId:body.opponentActorId, clientOperationId:body.clientOperationId});
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

// The single writer verifies the original signed request and commits the
// authenticated nonce, confirmed roles, both reservations and receipt together.
export function createChatBattleRoute(createSignedBattle) {
  if (typeof createSignedBattle !== "function") throw new TypeError("Battle writer required");
  return async request => {
    const url = new URL(request.url);
    if (request.method !== "POST" || url.pathname !== "/v1/battles" || url.search) {
      return response({error:"NOT_FOUND"}, 404);
    }
    const command = await readCommand(request);
    if (!command) return response({error:"INVALID_INPUT"}, 400);
    try {
      const result = await createSignedBattle(request, command);
      if (result && Object.hasOwn(errors, result.error)) {
        return response({error:result.error}, errors[result.error]);
      }
      if (!result || typeof result.battleId !== "string" || !uuid.test(result.battleId) ||
          typeof result.replayed !== "boolean") return response({error:"COMMIT_REJECTED"}, 503);
      return response({battleId:result.battleId, replayed:result.replayed}, result.replayed ? 200 : 201);
    } catch {
      return response({error:"COMMIT_REJECTED"}, 503);
    }
  };
}
