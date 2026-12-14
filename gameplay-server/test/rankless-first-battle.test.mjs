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

test('the server uses exactly the battle lines already shipped in the game',()=>{
  const src=readFileSync(new URL('../../AsyncScene/Web/conflict/local-draft-duel.js',import.meta.url),'utf8');
  const module={exports:{}};
  vm.runInNewContext(src,{module});
  const fromGame=module.exports.playerLine;
  assert.equal(typeof fromGame,'function');
  for(const channel of ['attack','defense']) for(const incoming of [false,true])
    for(const i of [0,1,2]) assert.equal(playerLine(channel,i,incoming),fromGame(channel,i,incoming));
});

for (const scenario of [false,true,'expired-retry','final-repeat','recovery']) test(scenario==='recovery'
  ? 'scheduled recovery reveals an already accepted second move exactly once'
  : scenario==='final-repeat'
  ? 'one finalized-draw repeat is owner-gated and preserves all previous battles'
  : scenario==='expired-retry'
  ? 'one owner-authorized retry of an expired zero-ballot pilot retains both earlier battles'
  : scenario
  ? 'one explicitly permitted replay preserves the old battle and cannot create a third'
  : 'normal signed call creates the real game record and retry returns it',async(t)=>{
  let timestamp=Date.now();
  const replayPilot=scenario==='recovery'?false:scenario==='final-repeat'?'expired-retry':scenario;
  let failReveal=false;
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
    SIGNED_VOTE_MAX_CLOCK_SKEW_MS:60000,SIGNED_VOTE_MAX_BODY_BYTES:512,COMMIT_WINDOW_MS:3600000,SOCIAL_VOTE_QUORUM:7,SOCIAL_VOTE_DURATION_MS:60000};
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
  for (const [role,signer,sessionId] of [['cop',keys,session],['neutral',otherKeys,otherSession]]) {
    const defenseType=replayPilot&&role==='neutral'?'C':'S';
    const chosen={commandId:'same-local-command',selection:{attackColor:'y',defenseColor:'y',
      attackType:'N',defenseType,role},textIntent:{attack:{offerId:'attack_N'},defense:{offerId:'defense_'+defenseType}}};
    if(role==='cop'){
      const notBase={...chosen,selection:{...chosen.selection,attackColor:'o'}};
      const declined=await signedRequest('POST',path+'/'+created.battleId+'/commit',JSON.stringify(notBase),signer,sessionId);
      assert.equal(declined.status,409);
      assert.equal(engine.prepare('SELECT count(*) AS n FROM gameplay_battle_text_commits').get().n,0);
    }
    if(scenario==='recovery'&&role==='neutral') failReveal=true;
    const move=await signedRequest('POST',path+'/'+created.battleId+'/commit',JSON.stringify(chosen),signer,sessionId);
    assert.equal(move.status,200,await move.clone().text());
    if(role==='cop'){
      const state=engine.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').get(created.battleId);
      const proposed=JSON.parse(state.state_json);
      proposed.commits.A.selection.defenseColor='o';
      assert.throws(()=>engine.prepare('UPDATE gameplay_battles SET state_json=? WHERE battle_id=?')
        .run(JSON.stringify(proposed),created.battleId),/RANKLESS_FIRST_BATTLE_BASE_COLOR_REQUIRED/);
      assert.equal(engine.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?')
        .get(created.battleId).state_json,state.state_json);
    }
    const receipt=await move.json();
    assert.equal(receipt.replayed,false);
    const readback=await signedRequest('GET',path+'/'+created.battleId,'',signer,sessionId);
    const view=await readback.json();
    if(role==='cop'){
      assert.equal(view.committedTexts,undefined);
      if(replayPilot) {
        engine.prepare('INSERT INTO gameplay_rankless_replay_permit VALUES (1,?)').run(created.battleId);
        assert.deepEqual((await (await signedRequest('GET','/v1/players?scope=challengeable','')).json()).players,[]);
        const attempt=await signedRequest('POST',path,JSON.stringify({opponentActorId:'fighter-two',clientOperationId:'too-early'}));
        assert.ok(attempt.status>=400);
      }
    } else if(scenario==='recovery') {
      assert.equal(view.committedTexts,undefined);
      assert.equal(engine.prepare('SELECT phase FROM gameplay_battles').get().phase,'committed');
      await server.scheduled({},env);
      await server.scheduled({},env);
      assert.equal(engine.prepare('SELECT phase FROM gameplay_battles').get().phase,'revealed');
      assert.equal(engine.prepare('SELECT COUNT(*) n FROM gameplay_social_votes').get().n,1);
    } else assert.ok(view.committedTexts);
  }
  assert.deepEqual(engine.prepare('SELECT side,attack_offer_id FROM gameplay_battle_text_commits ORDER BY side').all()
    .map(r=>[r.side,r.attack_offer_id]),[['A','attack_N'],['B','attack_N']]);
  assert.equal(engine.prepare('SELECT count(*) AS n FROM gameplay_chat_commit_effect').get().n,0);
  if(replayPilot){
    const old=engine.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').get(created.battleId).state_json;
    assert.equal(JSON.parse(old).mechanicalOutcome,'A_WIN');
    assert.deepEqual((await (await signedRequest('GET','/v1/battles?scope=mine','')).json()).battles,[]);
    assert.deepEqual((await (await signedRequest('GET','/v1/players?scope=challengeable','')).json()).players,[{actorId:'fighter-two',displayName:'Player B'}]);
    timestamp+=100;
    const retryBody=JSON.stringify({opponentActorId:'fighter-two',clientOperationId:'one-pilot-replay'});
    const replay=await signedRequest('POST',path,retryBody);
    assert.equal(replay.status,201,await replay.clone().text());
    const next=(await replay.json()).battleId;
    assert.notEqual(next,created.battleId);
    assert.deepEqual(await (await signedRequest('POST',path,retryBody)).json(),{battleId:next,replayed:true});
    assert.equal(engine.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').get(created.battleId).state_json,old);
    assert.deepEqual((await (await signedRequest('GET','/v1/players?scope=challengeable','')).json()).players,[]);
    assert.equal((await (await signedRequest('GET','/v1/battles?scope=mine','')).json()).battles[0].battleId,next);
    const third=await signedRequest('POST',path,JSON.stringify({opponentActorId:'fighter-one',clientOperationId:'third-attempt'}),otherKeys,otherSession);
    assert.ok(third.status>=400);
    assert.equal(engine.prepare('SELECT COUNT(*) AS n FROM gameplay_battles').get().n,2);
    if(replayPilot==='expired-retry'){
      for(const [role,signer,sessionId] of [['cop',keys,session],['neutral',otherKeys,otherSession]]){
        const body=JSON.stringify({commandId:'repeat-draw',selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role},
          textIntent:{attack:{offerId:'attack_N'},defense:{offerId:'defense_S'}}});
        const move=await signedRequest('POST',path+'/'+next+'/commit',body,signer,sessionId);
        assert.equal(move.status,200,await move.clone().text());
      }
      const previous=engine.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').get(next).state_json;
      assert.equal(JSON.parse(previous).mechanicalOutcome,'DRAW');
      const voteWindow=engine.prepare('SELECT d.deadline_at_ms,d.status FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d USING(vote_id) WHERE v.battle_id=?').get(next);
      assert.equal(voteWindow.status,'open');
      const challenge=async()=> (await (await signedRequest('GET','/v1/players?scope=challengeable','')).json()).players;
      engine.prepare('INSERT INTO gameplay_rankless_vote_retry_permit VALUES (1,?)').run(next);
      timestamp=voteWindow.deadline_at_ms-1;
      assert.deepEqual(await challenge(),[]);
      const early=await signedRequest('POST',path,JSON.stringify({opponentActorId:'fighter-two',clientOperationId:'too-early-third'}));
      assert.ok(early.status>=400);
      assert.equal(engine.prepare('SELECT count(*) n FROM gameplay_battles').get().n,2);
      timestamp=voteWindow.deadline_at_ms+1;
      assert.deepEqual(await challenge(),[{actorId:'fighter-two',displayName:'Player B'}]);
      const finalBody=JSON.stringify({opponentActorId:'fighter-two',clientOperationId:'one-authorized-third'});
      const retry=await signedRequest('POST',path,finalBody);
      assert.equal(retry.status,201,await retry.clone().text());
      const thirdId=(await retry.json()).battleId;
      await server.scheduled({},env);
      assert.notEqual(thirdId,next);
      assert.equal(engine.prepare('SELECT sealed FROM gameplay_battle_text_catalogs WHERE battle_id=?').get(thirdId).sealed,1);
      assert.equal(engine.prepare('SELECT count(*) n FROM gameplay_battle_text_offers WHERE battle_id=?').get(thirdId).n,12);
      assert.deepEqual(await (await signedRequest('POST',path,finalBody)).json(),{battleId:thirdId,replayed:true});
      assert.equal(engine.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').get(created.battleId).state_json,old);
      assert.equal(engine.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').get(next).state_json,previous);
      assert.equal(engine.prepare('SELECT d.status FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d USING(vote_id) WHERE v.battle_id=?').get(next).status,'open');
      assert.deepEqual(await challenge(),[]);
      const fourth=await signedRequest('POST',path,JSON.stringify({opponentActorId:'fighter-one',clientOperationId:'no-fourth'}),otherKeys,otherSession);
      assert.ok(fourth.status>=400);
      assert.equal(engine.prepare('SELECT count(*) n FROM gameplay_battles').get().n,3);
      if(scenario==='final-repeat'){
        const permit=engine.prepare('INSERT INTO gameplay_rankless_final_repeat_permit VALUES (1,?)');
        assert.throws(()=>permit.run(thirdId),/RANKLESS_FINAL_REPEAT_NOT_READY/);
        timestamp+=10;
        for(const [role,signer,sessionId] of [['cop',keys,session],['neutral',otherKeys,otherSession]]){
          const body=JSON.stringify({commandId:'third-draw',selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role},
            textIntent:{attack:{offerId:'attack_N'},defense:{offerId:'defense_S'}}});
          const move=await signedRequest('POST',path+'/'+thirdId+'/commit',body,signer,sessionId);
          assert.equal(move.status,200,await move.clone().text());
        }
        const viewer='synthetic-fourth-viewer', vs='fourth-viewer-session', vd='fourth-viewer-device';
        const vk=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
        engine.prepare('INSERT INTO gameplay_persons VALUES (?,?)').run(viewer,timestamp-20);
        engine.prepare('INSERT INTO gameplay_identity_actor_security VALUES (?,0,0,NULL,?)').run(viewer,timestamp-20);
        engine.prepare('INSERT INTO gameplay_identity_devices VALUES (?,?,0,?,NULL,?)')
          .run(vd,viewer,JSON.stringify(await crypto.subtle.exportKey('jwk',vk.publicKey)),timestamp-20);
        engine.prepare('INSERT INTO gameplay_identity_sessions VALUES (?,?,?,?,0,0,0,?,?,NULL)')
          .run(vs,viewer,vd,api,timestamp-20,timestamp+3600000);
        engine.prepare("INSERT INTO gameplay_battle_spectator_capabilities VALUES (?,?,?,?,'active',1)")
          .run(thirdId,viewer,randomBytes(32).toString('hex'),timestamp);
        assert.equal((await signedRequest('POST',path+'/'+thirdId+'/votes',JSON.stringify({choice:'A'}),vk,vs)).status,200);
        timestamp+=60001;
        await server.scheduled({},env);
        const prior=()=>engine.prepare('SELECT * FROM gameplay_closed_draw_recognition WHERE battle_id=?').get(thirdId);
        const saved=prior();
        assert.ok(saved);
        assert.throws(()=>permit.run(next),/RANKLESS_FINAL_REPEAT_NOT_READY/);
        assert.deepEqual(await challenge(),[]);
        permit.run(thirdId);
        assert.deepEqual(await challenge(),[{actorId:'fighter-two',displayName:'Player B'}]);
        const b={opponentActorId:'fighter-two',clientOperationId:'one-authorized-fourth'};
        const accepted=await signedRequest('POST',path,JSON.stringify(b));
        assert.equal(accepted.status,201,await accepted.clone().text());
        const nextId=(await accepted.json()).battleId;
        assert.equal(engine.prepare('SELECT sealed FROM gameplay_battle_text_catalogs WHERE battle_id=?').get(nextId).sealed,1);
        assert.equal(engine.prepare('SELECT count(*) n FROM gameplay_battle_text_offers WHERE battle_id=?').get(nextId).n,12);
        assert.deepEqual(await (await signedRequest('POST',path,JSON.stringify(b))).json(),{battleId:nextId,replayed:true});
        assert.deepEqual(await challenge(),[]);
        assert.ok((await signedRequest('POST',path,JSON.stringify({...b,clientOperationId:'no-fifth'}))).status>=400);
        assert.equal(engine.prepare('SELECT count(*) n FROM gameplay_battles').get().n,4);
        assert.deepEqual(prior(),saved);
        const fifthPermit=engine.prepare('INSERT INTO gameplay_rankless_vote_confirmation_permit VALUES (1,?)');
        assert.throws(()=>fifthPermit.run(nextId),/RANKLESS_VOTE_CONFIRMATION_NOT_READY/);
        for(const [role,signer,sessionId] of [['cop',keys,session],['neutral',otherKeys,otherSession]]){
          const body=JSON.stringify({commandId:'fourth-draw',selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role},
            textIntent:{attack:{offerId:'attack_N'},defense:{offerId:'defense_S'}}});
          const move=await signedRequest('POST',path+'/'+nextId+'/commit',body,signer,sessionId);
          assert.equal(move.status,200,await move.clone().text());
        }
        timestamp+=60001;
        await server.scheduled({},env);
        const history=()=>engine.prepare('SELECT * FROM gameplay_closed_draw_recognition WHERE battle_id IN (?,?) ORDER BY battle_id').all(thirdId,nextId);
        const closedBefore=history();
        assert.equal(closedBefore.length,2);
        assert.throws(()=>fifthPermit.run(thirdId),/RANKLESS_VOTE_CONFIRMATION_NOT_READY/);
        assert.deepEqual(await challenge(),[]);
        fifthPermit.run(nextId);
        assert.throws(()=>engine.prepare('UPDATE gameplay_rankless_vote_confirmation_permit SET prior_battle_id=?').run(thirdId),/IMMUTABLE/);
        assert.throws(()=>engine.prepare('DELETE FROM gameplay_rankless_vote_confirmation_permit').run(),/IMMUTABLE/);
        assert.deepEqual(await challenge(),[{actorId:'fighter-two',displayName:'Player B'}]);
        const body=JSON.stringify({opponentActorId:'fighter-two',clientOperationId:'single-vote-confirmation-fifth'});
        const fifth=await signedRequest('POST',path,body);
        assert.equal(fifth.status,201,await fifth.clone().text());
        const fifthId=(await fifth.json()).battleId;
        assert.equal(engine.prepare('SELECT count(*) n FROM gameplay_battle_text_offers WHERE battle_id=?').get(fifthId).n,12);
        assert.equal(engine.prepare('SELECT sealed FROM gameplay_battle_text_catalogs WHERE battle_id=?').get(fifthId).sealed,1);
        assert.deepEqual(await (await signedRequest('POST',path,body)).json(),{battleId:fifthId,replayed:true});
        assert.deepEqual(await challenge(),[]);
        const noSixth=await signedRequest('POST',path,JSON.stringify({opponentActorId:'fighter-one',clientOperationId:'no-sixth'}),otherKeys,otherSession);
        assert.ok(noSixth.status>=400);
        assert.equal(engine.prepare('SELECT count(*) n FROM gameplay_battles').get().n,5);
        assert.deepEqual(history(),closedBefore);
        // Synchronize the runtime's vote-opening clock with the synthetic request clock.
        const voteClock=t.mock.method(Date,'now',()=>timestamp);
        try {
          for(const [role,signer,sessionId] of [['cop',keys,session],['neutral',otherKeys,otherSession]]){
            const body=JSON.stringify({commandId:'fifth-draw',selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role},
              textIntent:{attack:{offerId:'attack_N'},defense:{offerId:'defense_S'}}});
            const move=await signedRequest('POST',path+'/'+fifthId+'/commit',body,signer,sessionId);
            assert.equal(move.status,200,await move.clone().text());
          }
        } finally {
          voteClock.mock.restore();
        }
        const lookup=path+'/'+fifthId+'/votes';
        const newWindow=engine.prepare('SELECT d.* FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d USING(vote_id) WHERE v.battle_id=?').get(fifthId);
        assert.equal(newWindow.quorum,7);
        assert.equal(newWindow.deadline_at_ms-newWindow.opened_at_ms,60000);
        timestamp=newWindow.opened_at_ms+10;
        // The fifth viewer starts from an ordinary signed session without a manual permit.
        const fifthViewer='synthetic-confirmation-viewer', fs='fifth-viewer-session', fd='fifth-viewer-device';
        const fk=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
        engine.prepare('INSERT INTO gameplay_persons VALUES (?,?)').run(fifthViewer,timestamp-20);
        engine.prepare('INSERT INTO gameplay_identity_actor_security VALUES (?,0,0,NULL,?)').run(fifthViewer,timestamp-20);
        engine.prepare('INSERT INTO gameplay_identity_devices VALUES (?,?,0,?,NULL,?)')
          .run(fd,fifthViewer,JSON.stringify(await crypto.subtle.exportKey('jwk',fk.publicKey)),timestamp-20);
        engine.prepare('INSERT INTO gameplay_identity_sessions VALUES (?,?,?,?,0,0,0,?,?,NULL)')
          .run(fs,fifthViewer,fd,api,timestamp-20,timestamp+3600000);
        assert.equal(engine.prepare('SELECT count(*) n FROM gameplay_battle_spectator_capabilities WHERE battle_id=?').get(fifthId).n,0);
        assert.equal((await (await signedRequest('GET',lookup,'',fk,fs)).json()).eligible,true);
        assert.equal((await signedRequest('POST',lookup,JSON.stringify({choice:'B'}),fk,fs)).status,200);
        assert.ok((await signedRequest('POST',lookup,JSON.stringify({choice:'B'}),fk,fs)).status>=400);
        timestamp=newWindow.deadline_at_ms+1;
        await server.scheduled({},env);
        const ballot=engine.prepare('SELECT human_count,npc_count FROM gameplay_social_vote_deadlines WHERE vote_id=?').get(newWindow.vote_id);
        assert.equal(ballot.human_count,1);
        assert.equal(ballot.npc_count,6);
        const finalCards=[];
        for(const [signer,sid] of [[keys,session],[otherKeys,otherSession],[fk,fs]]){
          const reply=await signedRequest('GET',path+'?scope=public','',signer,sid);
          assert.equal(reply.status,200);
          finalCards.push((await reply.json()).chatResult);
        }
        assert.equal(finalCards[0].battleId,fifthId);
        assert.equal(finalCards[0].winnerVotes+finalCards[0].otherVotes,7);
        assert.deepEqual(finalCards[0],finalCards[1]);
        assert.deepEqual(finalCards[0],finalCards[2]);
        assert.deepEqual(history(),closedBefore);
      }
    }
    engine.close();
    return;
  }
  assert.equal(JSON.parse(engine.prepare('SELECT state_json FROM gameplay_battles').get().state_json).mechanicalOutcome,'DRAW');
  const window=engine.prepare('SELECT opened_at_ms,deadline_at_ms,quorum FROM gameplay_social_vote_deadlines').get();
  assert.equal(window.quorum,7);
  assert.equal(window.deadline_at_ms-window.opened_at_ms,60000);
  timestamp=window.opened_at_ms+10;
  const viewer='viewer-three', viewerDevice='synthetic-device-0003', viewerSession='synthetic-session-0003';
  const viewerKeys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  engine.prepare('INSERT INTO gameplay_persons VALUES (?,?)').run(viewer,timestamp-20);
  engine.prepare('INSERT INTO gameplay_identity_actor_security VALUES (?,0,0,NULL,?)').run(viewer,timestamp-20);
  engine.prepare('INSERT INTO gameplay_identity_devices VALUES (?,?,0,?,NULL,?)')
    .run(viewerDevice,viewer,JSON.stringify(await crypto.subtle.exportKey('jwk',viewerKeys.publicKey)),timestamp-20);
  engine.prepare('INSERT INTO gameplay_identity_sessions VALUES (?,?,?,?,0,0,0,?,?,NULL)')
    .run(viewerSession,viewer,viewerDevice,api,timestamp-20,timestamp+3600000);
  const votes=path+'/'+created.battleId+'/votes';
  const viewersMe=await signedRequest('GET','/v1/me','',viewerKeys,viewerSession);
  assert.equal(viewersMe.status,503);
  assert.equal((await viewersMe.json()).error,'PLAYER_PROFILE_UNAVAILABLE');
  assert.equal(engine.prepare('SELECT count(*) AS n FROM gameplay_battle_spectator_capabilities WHERE battle_id=? AND person_id=?').get(created.battleId,viewer).n,0);
  const viewBefore=await signedRequest('GET',votes,'',viewerKeys,viewerSession);
  assert.equal((await viewBefore.json()).eligible,true);
  const vote=await signedRequest('POST',votes,JSON.stringify({choice:'A'}),viewerKeys,viewerSession);
  assert.equal(vote.status,200,await vote.clone().text());
  const repeat=await signedRequest('POST',votes,JSON.stringify({choice:'B'}),viewerKeys,viewerSession);
  assert.ok(repeat.status>=400);
  assert.deepEqual(engine.prepare('SELECT person_id,choice FROM gameplay_social_ballots').all()
    .map(r=>[r.person_id,r.choice]),[[viewer,'A']]);
  const another=()=>signedRequest('POST',path,JSON.stringify({opponentActorId:'fighter-two',clientOperationId:'new-click'}));
  const blocked=await another();
  assert.ok(blocked.status>=400);
  assert.equal(engine.prepare('SELECT count(*) AS n FROM gameplay_battles').get().n,1);
  timestamp=window.deadline_at_ms-1;
  await server.scheduled({},env);
  assert.equal(engine.prepare('SELECT status FROM gameplay_social_vote_deadlines').get().status,'open');
  timestamp=window.deadline_at_ms+1;
  await server.scheduled({},env);
  await server.scheduled({},env);
  assert.equal(engine.prepare('SELECT COUNT(*) n FROM gameplay_closed_draw_recognition').get().n,1);
  const one=await (await signedRequest('GET',path+'/'+created.battleId,'',keys,session)).json();
  const two=await (await signedRequest('GET',path+'/'+created.battleId,'',otherKeys,otherSession)).json();
  assert.equal(one.phase,'final');
  assert.equal(two.phase,'final');
  const publicPath=path+'?scope=public';
  const outcomes=[];
  for(const [signer,sid] of [[keys,session],[otherKeys,otherSession],[viewerKeys,viewerSession]]){
    const res=await signedRequest('GET',publicPath,'',signer,sid);
    assert.equal(res.status,200,await res.clone().text());
    const received=await res.json();
    assert.deepEqual(received.battles,[]);
    assert.deepEqual(Object.keys(received.chatResult).sort(),['battleId','otherVotes','winnerName','winnerVotes']);
    assert.equal(received.chatResult.battleId,created.battleId);
    assert.equal(received.chatResult.winnerVotes+received.chatResult.otherVotes,7);
    assert.equal(received.chatResult.winnerName,one.recognizedOutcome==='A_WIN'?'Player A':'Player B');
    outcomes.push(received.chatResult);
  }
  assert.deepEqual(outcomes[0],outcomes[1]);
  assert.deepEqual(outcomes[0],outcomes[2]);
  const outside='outside-viewer', outsideDevice='outside-device-key', outsideSession='outside-session-key';
  const outsideKeys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  engine.prepare('INSERT INTO gameplay_persons VALUES (?,?)').run(outside,timestamp-20);
  engine.prepare('INSERT INTO gameplay_identity_actor_security VALUES (?,0,0,NULL,?)').run(outside,timestamp-20);
  engine.prepare('INSERT INTO gameplay_identity_devices VALUES (?,?,0,?,NULL,?)')
    .run(outsideDevice,outside,JSON.stringify(await crypto.subtle.exportKey('jwk',outsideKeys.publicKey)),timestamp-20);
  engine.prepare('INSERT INTO gameplay_identity_sessions VALUES (?,?,?,?,0,0,0,?,?,NULL)')
    .run(outsideSession,outside,outsideDevice,api,timestamp-20,timestamp+3600000);
  const outsideRead=await signedRequest('GET',publicPath,'',outsideKeys,outsideSession);
  assert.equal(outsideRead.status,200);
  assert.deepEqual(await outsideRead.json(),{battles:[]});
  assert.equal(one.recognizedOutcome,two.recognizedOutcome);
  assert.notEqual(one.socialOutcome,'PENDING');
  assert.equal(one.socialOutcome,two.socialOutcome);
  const ui=readFileSync(new URL('../../docs/social/social-battles-ui.js',import.meta.url),'utf8');
  const from=ui.indexOf('  const isRecord ='), to=ui.indexOf('  const uuid =',from);
  assert.ok(from>=0 && to>from);
  const accepts=vm.runInNewContext(ui.slice(from,to)+'\nisCompleteFinalProjection;');
  assert.ok(accepts(one,created.battleId));
  assert.ok(accepts(two,created.battleId));

  const fresh=await another();
  assert.ok(fresh.status>=400);
  assert.equal(engine.prepare('SELECT count(*) AS n FROM gameplay_battles').get().n,1);
  engine.close();
});

test('ordinary create never enters the legacy administration route',async()=>{
  const server=createGameplayWorker({signedChatBattle:()=>{throw Error('not the admin route');}});
  const request=new Request(api+'/v1/admin/battles',{method:'POST'});
  const res=await server.fetch(request,{DB:{},ADMIN_CONTROL_TOKEN:'x'.repeat(40),COMMIT_WINDOW_MS:3600000});
  assert.equal(res.status,401);
});
