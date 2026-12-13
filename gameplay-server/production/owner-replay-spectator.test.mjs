import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { replaySpectatorFromOwnerPanel } from "./invited-owner-service.mjs";
import { patchControlRoomWorker, patchControlRoomAssets } from "./control-room-replay-spectator-patch.mjs";

function fixture() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(`
    CREATE TABLE gameplay_rankless_replay_ready(completed_battle_id,actor_id,opponent_id);
    CREATE TABLE gameplay_chat_battle_creates(battle_id,actor_id,opponent_id);
    CREATE TABLE gameplay_battles(battle_id,phase,state_json);
    CREATE TABLE gameplay_battle_text_commits(battle_id);
    CREATE TABLE gameplay_identity_registration_invites(issued_at_ms,consumed_person_id,revoked_at_ms);
    CREATE TABLE gameplay_identity_actor_security(person_id, revoked_at_ms, actor_epoch, session_epoch);
    CREATE TABLE gameplay_owner_battle_pair(a_person,b_person);
    CREATE TABLE gameplay_identity_sessions(person_id,device_id,revoked_at_ms,issued_at_ms,expires_at_ms,session_epoch,actor_epoch,device_key_epoch);
    CREATE TABLE gameplay_identity_devices(device_id,person_id,revoked_at_ms,device_key_epoch);
    CREATE TABLE gameplay_battle_persons(battle_id,person_id);
    CREATE TABLE gameplay_battle_spectator_capabilities(battle_id,person_id,token_sha256,created_at_ms,status,generation,PRIMARY KEY(battle_id,person_id));
    INSERT INTO gameplay_rankless_replay_ready VALUES ('original','fighter-a','fighter-b');
    INSERT INTO gameplay_chat_battle_creates VALUES ('original','fighter-a','fighter-b'),('repeat','fighter-b','fighter-a'),('unrelated','fighter-a','unrelated');
    INSERT INTO gameplay_battles VALUES ('original','revealed','{"deadlineAt":300}'),('repeat','created','{"deadlineAt":300}'),('unrelated','created','{"deadlineAt":300}');
    INSERT INTO gameplay_identity_registration_invites VALUES (10,'fighter-a',null),(20,'viewer',null),(21,'viewer2',null),(22,'expired',null);
    INSERT INTO gameplay_identity_actor_security VALUES ('fighter-a',null,0,0),('viewer',null,1,0),('viewer2',null,0,0),('expired',null,0,0);
    INSERT INTO gameplay_owner_battle_pair VALUES ('fighter-a','fighter-b');
    INSERT INTO gameplay_identity_devices VALUES ('da','fighter-a',null,0),('dv','viewer',null,0),('dw','viewer2',null,0),('de','expired',null,0);
    INSERT INTO gameplay_identity_sessions VALUES ('fighter-a','da',null,31,300,0,0,0),('viewer','dv',null,31,300,0,1,0),('viewer2','dw',null,31,300,0,0,0),('expired','de',null,31,50,0,0,0);
    INSERT INTO gameplay_battle_persons VALUES ('repeat','fighter-a'),('repeat','fighter-b');
  `);
  const secret = Buffer.alloc(32, 1).toString("base64url");
  const db = { prepare(query) {
    return {bind(...args) {
      const params = Object.fromEntries(args.map((val, i) => [String(i + 1), val]));
      return { first: async () => sql.prepare(query).get(params), all: async () => ({results:sql.prepare(query).all(params)}) };
    }};
  }};
  return {sql, call:(issued, proof=secret)=>replaySpectatorFromOwnerPanel(
    { DB:db,INVITED_OWNER_SERVICE_SECRET:secret },proof,issued,()=>100)};
}

test("owner chooses exactly one eligible invited spectator for the existing replay", async () => {
  const {sql,call}=fixture();
  assert.deepEqual(await call(20,"bad"),{outcome:"rejected"});
  assert.deepEqual(await call(),{outcome:"ready",invitations:[21,20]});
  assert.deepEqual(await call(10),{outcome:"not_ready"});
  assert.deepEqual(await call(22),{outcome:"not_ready"});
  assert.deepEqual(await call(20),{outcome:"allowed"});
  assert.deepEqual(await call(),{outcome:"already_allowed"});
  assert.deepEqual(await call(20),{outcome:"not_ready"});
  assert.deepEqual(await call(21),{outcome:"not_ready"});
  const rows=sql.prepare("SELECT * FROM gameplay_battle_spectator_capabilities").all();
  assert.equal(rows.length,1);
  assert.equal(rows[0].battle_id,"repeat");
  assert.equal(rows[0].person_id,"viewer");
  assert.equal(rows[0].generation,1);
  assert.match(rows[0].token_sha256,/^[a-f0-9]{64}$/u);
});

test("no grant without replay, after a move, for a stale session, or when invitation time is ambiguous", async () => {
  for (const change of [
    "DELETE FROM gameplay_rankless_replay_ready",
    "INSERT INTO gameplay_battle_text_commits VALUES ('repeat')",
    "UPDATE gameplay_battles SET phase='revealed' WHERE battle_id='repeat'",
    "UPDATE gameplay_identity_actor_security SET actor_epoch=2 WHERE person_id='viewer'",
    "UPDATE gameplay_identity_devices SET device_key_epoch=1 WHERE person_id='viewer'",
    "INSERT INTO gameplay_identity_registration_invites VALUES (20,'viewer2',null)",
  ]) {
    const {sql,call}=fixture();
    sql.exec(change);
    assert.deepEqual(await call(20),{outcome:"not_ready"},change);
    assert.equal(sql.prepare("SELECT count(*) as n FROM gameplay_battle_spectator_capabilities").get().n,0);
  }
});

test("the bridge reuses the existing authenticated panel block and preserves the invitation script", () => {
  const stub = "const rolePairRoute = url.pathname === '/api/first-battle-pair';\n        const credential = env.INVITED_OWNER_SERVICE_SECRET;\n        if (method === 'GET') {";
  const worker = patchControlRoomWorker(stub);
  assert.match(worker,/first-battle-pair' \|\| replaySpectatorRoute/u);
  assert.match(worker,/service\.replaySpectator\(credential, input\.issuedAtMs\)/u);
  assert.throws(()=>patchControlRoomWorker(worker));
  const assets = 'routes.set("/viewer-invite.js",["let x=1;","text/javascript; charset=utf-8"]);';
  const patched = patchControlRoomAssets(assets);
  assert.match(patched,/let x=1;/u);
  assert.match(patched,/Разрешить один голос/u);
  assert.throws(()=>patchControlRoomAssets(""));
});
