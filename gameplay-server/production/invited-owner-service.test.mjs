import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { issueInviteFromOwnerPanel } from "./invited-owner-service.mjs";

test("the private owner service writes only the canonical invitation digest", async () => {
  const writes = [];
  const secret = Buffer.alloc(32, 172).toString("base64url");
  const fakeDb = {
    prepare(sql) { return { bind(...args) { return { sql, args }; } }; },
    async batch(statements) {
      writes.push(...statements);
      return [{ success: true, meta: { changes: 1 } }];
    },
  };
  const env = {
    DB: fakeDb, INVITED_OWNER_SERVICE_SECRET: secret, INVITED_ENTRY_ISSUER: "asynchronia",
    INVITED_ENTRY_PAGE_ORIGIN: "https://samuray-games.github.io", INVITED_ENTRY_MAX_INVITE_MS: "60000",
  };
  assert.equal((await issueInviteFromOwnerPanel({ ...env, INVITED_OWNER_SERVICE_SECRET: undefined }, secret, 1000)).outcome, "unavailable");
  assert.equal((await issueInviteFromOwnerPanel(env, { owner: true }, 1000)).outcome, "rejected");
  assert.equal((await issueInviteFromOwnerPanel(env, Buffer.alloc(32, 173).toString("base64url"), 1000)).outcome, "rejected");
  assert.equal((await issueInviteFromOwnerPanel(env, secret, 60001)).outcome, "rejected");
  assert.equal(writes.length, 0);
  const result = await issueInviteFromOwnerPanel(env, secret, 1000, () => 2000);
  assert.equal(result.outcome, "issued");
  assert.equal(result.expiresAtMs, 3000);
  const url = new URL(result.href);
  assert.equal(url.origin + url.pathname, "https://samuray-games.github.io/AsyncScene/");
  const token = url.hash.slice("#invite=".length);
  assert.match(token, /^[A-Za-z0-9_-]{43}$/u);
  assert.equal(writes.length, 1);
  assert.match(writes[0].sql, /INSERT INTO gameplay_identity_registration_invites/);
  assert.deepEqual(writes[0].args, [createHash("sha256").update(token).digest("hex"), 2000, 3000]);
});
