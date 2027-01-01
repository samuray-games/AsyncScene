import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {createSignedChatStart} from '../production/signed-chat-start.mjs';
import {bindBattlePairFromOwnerPanel,issueInviteFromOwnerPanel,listBattlePairRolesFromOwnerPanel} from '../production/invited-owner-service.mjs';
import {playerLine} from '../production/first-battle-existing-lines.mjs';
import {createGameplayWorker,prepareRanklessFirstBattleWorker} from '../src/worker.js';
const browserOrigin='https://chat.example', api='https://game.example';
const path='/v1/battles', session='synthetic-session-0001', device='synthetic-device-0001';

for (const scenario of ['turn-created','turn-waiting']) test(scenario,async(t)=>{
  let timestamp=1700000000000;
  const originalNow=Date.now; Date.now=()=>timestamp; t.after(()=>{Date.now=originalNow;});
  const replayPilot=false;
  let failReveal=false; let failFinal=scenario==='recover-finalize'; let injectedFinalFailures=0;
  const engine=new DatabaseSync(':memory:');
  const migrations=new URL('../migrations/',import.meta.url);
  for(const file of readdirSync(migrations).filter(f=>/^00(0[1-9]|1[0-3])_/.test(f)).sort()) engine.exec(readFileSync(new URL(file,migrations),'utf8'));
  for(const file of ['identity-session-schema.sql','owner-battle-pair-schema.sql',
     'chat-battle-create-effect.sql','chat-battle-active-guard.sql','chat-battle-commit-effect.sql'])
    engine.exec(readFileSync(new URL('../production/'+file,import.meta.url),'utf8'));
  if(replayPilot) engine.exec(readFileSync(new URL('../production/rankless-one-time-replay.sql',import.meta.url),'utf8'));
  if(replayPilot==='expired-retry') engine.exec(readFileSync(new URL('../production/rankless-expired-vote-retry.sql',import.meta.url),'utf8'));
  if(scenario==='final-repeat') {
    engine.exec(readFileSync(new URL('../production/rankless-final-one-time-repeat.sql',import.meta.url),'utf8'));
    engine.exec(readFileSync(new URL('../production/rankless-vote-confirmation-one-shot.sql',import.meta.url),'utf8'));
  }
  const db={
    prepare(sql) {
      const stmt=engine.prepare(sql);
      function bind(...args){
        return {bind,sql,
          run:()=>{
            if(failFinal && sql.includes('INSERT INTO gameplay_apply_transition') && String(args[2]).startsWith('system:finalize:')) { failFinal=false; injectedFinalFailures++; throw Error('synthetic finalize write failure'); }
            const before=engine.prepare('SELECT total_changes() n').get().n;
            stmt.run(...args);
            return {success:true,meta:{changes:engine.prepare('SELECT total_changes() n').get().n-before}};
          },
          first:()=>stmt.get(...args)??null,
          all:()=>({results:stmt.all(...args)}),
        };
      }
      return bind();
    },
    async batch(statements) {
      if(failReveal && statements.some(s=>s.sql.includes('INSERT INTO gameplay_social_votes'))) {
        failReveal=false;
        throw Error('synthetic temporary write failure');
      }
      engine.exec('BEGIN');
      try {
        const rows=statements.map(s=>s.run());
        engine.exec('COMMIT'); return rows;
      } catch(e) {engine.exec('ROLLBACK'); throw e;}
    },
  };
  const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  for(const actor of ['fighter-one','fighter-two']) {
    engine.prepare('INSERT INTO gameplay_persons VALUES (?,?)').run(actor,timestamp-10);
    engine.prepare('INSERT INTO gameplay_identity_actor_security VALUES (?,0,0,NULL,?)').run(actor,timestamp-10);
  }
  engine.prepare('INSERT INTO gameplay_identity_devices VALUES (?,?,0,?,NULL,?)')
    .run(device,'fighter-one',JSON.stringify(await crypto.subtle.exportKey('jwk',keys.publicKey)),timestamp-10);
  engine.prepare('INSERT INTO gameplay_identity_sessions VALUES (?,?,?,?,0,0,0,?,?,NULL)')
    .run(session,'fighter-one',device,api,timestamp-10,timestamp+3600000);
  const otherKeys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const otherDevice='synthetic-device-0002', otherSession='synthetic-session-0002';
  engine.prepare('INSERT INTO gameplay_identity_devices VALUES (?,?,0,?,NULL,?)')
    .run(otherDevice,'fighter-two',JSON.stringify(await crypto.subtle.exportKey('jwk',otherKeys.publicKey)),timestamp-10);
  engine.prepare('INSERT INTO gameplay_identity_sessions VALUES (?,?,?,?,0,0,0,?,?,NULL)')
    .run(otherSession,'fighter-two',otherDevice,api,timestamp-10,timestamp+3600000);
  // Test the exact named RPC without importing the Cloudflare runtime.
  const rpcSource=readFileSync(new URL('../production/gameplay-worker-owner-entrypoint.mjs',import.meta.url),'utf8');
  const rpcClass=rpcSource.indexOf('export class OwnerInviteEntrypoint ');
  assert.ok(rpcClass>=0);
  const EntryPoint=vm.runInNewContext(rpcSource.slice(rpcClass).replace(/^export /,'')+
    '\nOwnerInviteEntrypoint;',{
      WorkerEntrypoint:class {constructor(env){this.env=env;}},
      bindBattlePairFromOwnerPanel,issueInviteFromOwnerPanel,listBattlePairRolesFromOwnerPanel,
    });
  const ownerServiceProof=randomBytes(32).toString('base64url');
  const panel=new EntryPoint({DB:db,INVITED_OWNER_SERVICE_SECRET:ownerServiceProof});
  const pair=[{personId:'fighter-one',role:'cop',displayName:'Player A'},
    {personId:'fighter-two',role:'neutral',displayName:'Player B'}];
  const before=await panel.bindBattlePair(randomBytes(32).toString('base64url'),pair);
  assert.equal(before.outcome,'rejected');
  assert.equal(engine.prepare('SELECT COUNT(*) AS n FROM gameplay_owner_battle_pair').get().n,0);
  const roles=await panel.listBattlePairRoles(ownerServiceProof);
  assert.equal(roles.outcome,'ok');
  assert.ok(roles.roles.some(role=>role.id==='cop'));
  assert.equal((await panel.bindBattlePair(ownerServiceProof,pair)).outcome,'bound');
  const env={DB:db,ALLOWED_ORIGIN:browserOrigin,SIGNED_VOTE_API_ORIGIN:api,
    SIGNED_VOTE_MAX_CLOCK_SKEW_MS:60000,SIGNED_VOTE_MAX_BODY_BYTES:512,COMMIT_WINDOW_MS:1800000,SOCIAL_VOTE_QUORUM:7,SOCIAL_VOTE_DURATION_MS:60000};
  const server=prepareRanklessFirstBattleWorker(env,playerLine,()=>timestamp);
  const preflight=await server.fetch(new Request(api+path,{method:'OPTIONS',headers:{
    origin:browserOrigin,'access-control-request-method':'POST',
    'access-control-request-headers':'content-type,session-id,signature,signature-nonce,signature-timestamp',
  }}),env);
  assert.equal(preflight.status,204);
  async function signedRequest(method, route, body='', signer=keys, sessionId=session, fetcher=server.fetch.bind(server)){
    const nonce=randomBytes(20).toString('base64url');
    const signed=['K1-SIG-V1',method,route,createHash('sha256').update(body).digest('hex'),
      nonce,timestamp,sessionId].join('\n');
    const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},signer.privateKey,new TextEncoder().encode(signed));
    return fetcher(new Request(api+route,{method,...(body?{body}:{}),headers:{
      'content-type':'application/json',origin:browserOrigin,'session-id':sessionId,
      signature:Buffer.from(signature).toString('base64url'),'signature-nonce':nonce,
      'signature-timestamp':String(timestamp),
    }}),env);
  }
  const normalClick=()=>signedRequest('POST',path,JSON.stringify({opponentActorId:'fighter-two',clientOperationId:'one-click'}));
  let verified;
  const keptClosed=createSignedChatStart({db,expectedDestinationOrigin:api,
    approvedSettings:{maxClockSkewMs:60000,maxBodyBytes:512},now:()=>timestamp,
    readOwnChatStartup:async v=>{verified=v;return null;}});
  const absentProfile=await signedRequest('GET','/v1/me','',keys,session,keptClosed);
  assert.equal(absentProfile.status,503);
  assert.equal(verified.identity.actorId,'fighter-one');
  assert.equal(verified.scope,'me');
  assert.equal((await absentProfile.json()).error,'PLAYER_PROFILE_UNAVAILABLE');
  const me=await (await signedRequest('GET','/v1/me','')).json();
  assert.deepEqual(me,{actorId:'fighter-one',displayName:'Player A',role:'cop',allowedColors:['y'],ranklessFirstBattle:true});
  const candidates=await (await signedRequest('GET','/v1/players?scope=challengeable','')).json();
  assert.deepEqual(candidates.players,[{actorId:'fighter-two',displayName:'Player B'}]);
  const first=await normalClick();
  assert.equal(first.status,201,await first.clone().text());
  assert.equal(first.headers.get('access-control-allow-origin'),browserOrigin);
  const created=await first.json();
  assert.equal(created.replayed,false);
  const listing=await (await signedRequest('GET','/v1/battles?scope=mine','')).json();
  assert.equal(listing.battles[0].opponentName,'Player B');
  assert.equal(listing.battles[0].battleId,created.battleId);
  const recovered=await normalClick();
  assert.deepEqual(await recovered.json(),{battleId:created.battleId,replayed:true});
  assert.equal(engine.prepare('SELECT count(*) AS n FROM gameplay_battles').get().n,1);
  assert.equal(engine.prepare('SELECT count(*) AS n FROM gameplay_battle_persons').get().n,2);
  assert.equal(engine.prepare('SELECT count(*) AS n FROM gameplay_identity_consumed_nonces').get().n,2);
  for (const [self,signer,sessionId] of [['fighter-one',keys,session],['fighter-two',otherKeys,otherSession]]) {
    const res=await signedRequest('GET',path+'/'+created.battleId,'',signer,sessionId);
    assert.equal(res.status,200,await res.clone().text());
    const lookup=await res.json();
    assert.equal(lookup.battleId,created.battleId);
    assert.equal(lookup.participants.self,self);
    assert.equal(lookup.participantNames.self,self==='fighter-one'?'Player A':'Player B');
    assert.equal(lookup.readyTextOffers.offers.length,6);
    const attack=lookup.readyTextOffers.offers.find(o=>o.offerId==='attack_N');
    assert.deepEqual(attack,{channel:'attack',offerId:'attack_N',text:playerLine('attack',0,self==='fighter-two'),tacticType:'N'});
  }
  if (scenario==='turn-created'||scenario==='turn-waiting') {
    // Do not exercise vote submission or alter a real account. One ordinary valid
    // local move in waiting scenario; existing local fixture owns the actors.
    if(scenario==='turn-waiting'){
      const chosen={commandId:'ordinary-local-one-move',selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'cop'},
        textIntent:{attack:{offerId:'attack_N'},defense:{offerId:'defense_S'}}};
      const moved=await signedRequest('POST',path+'/'+created.battleId+'/commit',JSON.stringify(chosen),keys,session);
      assert.equal(moved.status,200);
    }
    const read=()=>engine.prepare('SELECT phase,state_json,version FROM gameplay_battles WHERE battle_id=?').get(created.battleId);
    const before=read(),stored=JSON.parse(before.state_json);
    assert.equal(before.phase,scenario==='turn-created'?'created':'waiting');
    timestamp=stored.deadlineAt-1;
    await server.scheduled({},env);assert.deepEqual(read(),before);
    timestamp=stored.deadlineAt;
    await server.scheduled({},env);
    const after=read();
    assert.equal(after.phase,'expired');assert.equal(after.version,before.version+1);
    assert.equal(engine.prepare('SELECT count(*) AS n FROM gameplay_social_votes WHERE battle_id=?').get(created.battleId).n,0);
    await server.scheduled({},env);assert.deepEqual(read(),after);
    const participantPhases=[];
    for(const [signer,sessionId] of [[keys,session],[otherKeys,otherSession]]){
      const response=await signedRequest('GET',path+'/'+created.battleId,'',signer,sessionId);
      assert.equal(response.status,200);
      const view=await response.json();
      assert.equal(view.battleId,created.battleId);
      assert.equal(view.phase,'expired');
      assert.ok(!['A_WIN','B_WIN'].includes(view.recognizedOutcome));
      participantPhases.push(view.phase);
    }
    console.log(JSON.stringify({scenario,before:before.phase,after:after.phase,version:after.version,voteRows:0,participantPhases}));
    return;
  }
});
