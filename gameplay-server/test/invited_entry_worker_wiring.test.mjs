import assert from "node:assert/strict";
import test from "node:test";
import worker, { createGameplayWorker } from "../src/worker.js";

const PAGE_ORIGIN = "https://game.example.test";
const API_ORIGIN = "https://api.example.test";
const GAME_KEY = "synthetic-server-game-key";
const REGISTRATION_PATH = "/v1/invited/registration";

function env() {
  return {
    DB: {},
    ADMIN_CONTROL_TOKEN: "synthetic-admin-control-token-0001",
    COMMIT_WINDOW_MS: "60000",
    ALLOWED_ORIGIN: PAGE_ORIGIN,
  };
}

function registrationRequest(origin = PAGE_ORIGIN) {
  return new Request(API_ORIGIN + REGISTRATION_PATH, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
    },
    body: JSON.stringify({ proofEnvelope: { synthetic: true } }),
  });
}

function invitedEntryOptions(register) {
  return {
    registrationAuthority: Object.freeze({ register }),
    loginComposition: Object.freeze({
      finishInvitedLoginV1: async () => Object.freeze({ outcome: "rejected" }),
    }),
    gameKey: GAME_KEY,
    expectedDestinationOrigin: API_ORIGIN,
    allowedPageOrigins: [PAGE_ORIGIN],
  };
}

test("default Worker keeps invited registration unmounted", async () => {
  const response = await worker.fetch(registrationRequest(), env());
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "NOT_FOUND" });
});

test("explicit trusted construction routes synthetic acceptance through the existing adapter", async () => {
  let registrationCalls = 0;
  let receivedGameKey;
  const register = async input => {
    registrationCalls += 1;
    receivedGameKey = input.gameKey;
    // Synthetic acceptance fixture only; no invite proof is verified here.
    return Object.freeze({ outcome: "registered" });
  };
  const configuredWorker = createGameplayWorker({
    invitedEntryOptions: invitedEntryOptions(register),
  });

  const response = await configuredWorker.fetch(registrationRequest(), env());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { outcome: "registered" });
  assert.equal(registrationCalls, 1);
  assert.equal(receivedGameKey, GAME_KEY);
});

test("existing Worker origin restriction rejects before the invited authority runs", async () => {
  let registrationCalls = 0;
  const configuredWorker = createGameplayWorker({
    invitedEntryOptions: invitedEntryOptions(async () => {
      registrationCalls += 1;
      return Object.freeze({ outcome: "registered" });
    }),
  });

  const response = await configuredWorker.fetch(
    registrationRequest("https://unlisted.example.test"),
    env(),
  );
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "ORIGIN_FORBIDDEN" });
  assert.equal(registrationCalls, 0);
});
