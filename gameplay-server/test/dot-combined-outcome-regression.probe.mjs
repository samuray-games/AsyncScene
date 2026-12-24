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

for (const scenario of ['no-vote','b-win']) test(scenario,async(t)=>{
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
    const defenseType=((scenario==='no-vote'||scenario==='recover-finalize')&&role==='neutral')||(scenario==='b-win'&&role==='cop')?'C':'S';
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

  const clientSource=readFileSync(new URL('../../docs/social/social-battles-ui.js',import.meta.url),'utf8');
  const start=clientSource.indexOf('  const ATTACK_TYPES ='), stop=clientSource.indexOf('  const uuid =',start);
  assert.ok(start>=0 && stop>start);
  const accepts=vm.runInNewContext(clientSource.slice(start,stop)+'\nisParticipantView;');
  const query=async()=>{
    const dbRow=engine.prepare('SELECT phase,state_json,version FROM gameplay_battles WHERE battle_id=?').get(created.battleId);
    const saved=JSON.parse(dbRow.state_json);
    const views=[];
    for(const [signer,sid] of [[keys,session],[otherKeys,otherSession]]){
      const response=await signedRequest('GET',path+'/'+created.battleId,'',signer,sid);
      assert.equal(response.status,200);
      const v=await response.json();
      assert.ok(accepts(v,created.battleId,v.participants.self),'deployed participant projection rejects server view');
      assert.ok(v.committedTexts.A.attack.text && v.committedTexts.B.defense.text);
      assert.equal(Object.hasOwn(v,'readyTextOffers'),false);
      views.push({clientProjectionAccepted:true,battleId:v.battleId,phase:v.phase,mechanicalOutcome:v.mechanicalOutcome,recognizedOutcome:v.recognizedOutcome,socialOutcome:v.socialOutcome,socialVoteTrigger:v.socialVoteTrigger});
    }
    const voteRows=engine.prepare('SELECT COUNT(*) n FROM gameplay_social_votes WHERE battle_id=?').get(created.battleId).n;
    const events=engine.prepare('SELECT event_type,COUNT(*) n FROM gameplay_event_outbox WHERE battle_id=? GROUP BY event_type ORDER BY event_type').all(created.battleId);
    const finalizeReceipts=engine.prepare("SELECT COUNT(*) n FROM gameplay_command_receipts WHERE battle_id=? AND command_id LIKE 'system:finalize:%'").get(created.battleId).n;
    return {phase:dbRow.phase,version:dbRow.version,finalizeReceipts,mechanicalOutcome:saved.mechanicalOutcome,recognizedOutcome:saved.recognizedOutcome,socialOutcome:saved.socialOutcome,socialVoteTrigger:saved.socialVoteTrigger,voteRows,events,views};
  };
  const immediate=await query();
  // No voter action, no production requests. Scheduler before control deadline;
  // for winning no-vote battle, also advance past notional 60s vote period.
  let unrelated;
  if (scenario==='recover-finalize') {
    assert.equal(injectedFinalFailures,1);
    assert.equal(immediate.phase,'revealed'); assert.equal(immediate.recognizedOutcome,'PENDING');
    const copy=engine.prepare('SELECT * FROM gameplay_battles WHERE battle_id=?').get(created.battleId);
    const unrelatedId='unrelated-synthetic-battle';
    const cloneJson=copy.state_json.replaceAll(created.battleId,unrelatedId);
    engine.prepare('INSERT INTO gameplay_battles (battle_id,version,rules_version,phase,state_json,created_at_ms,updated_at_ms) VALUES (?,?,?,?,?,?,?)').run(unrelatedId,copy.version,copy.rules_version,copy.phase,cloneJson,copy.created_at_ms,copy.updated_at_ms);
    unrelated=engine.prepare('SELECT * FROM gameplay_battles WHERE battle_id=?').get(unrelatedId);
    timestamp-=1; await server.scheduled({},env);
    assert.deepEqual(await query(),immediate,'clock before persisted reveal must not finalize');
    timestamp+=1;
  }
  timestamp+=scenario==='draw-control'?1:61000;
  await Promise.all([server.scheduled({},env),server.scheduled({},env)]);
  const after=await query();
  await server.scheduled({},env); assert.deepEqual(await query(),after,'repeated recover is idempotent');
  if(unrelated) assert.deepEqual(engine.prepare('SELECT * FROM gameplay_battles WHERE battle_id=?').get(unrelated.battle_id),unrelated,'unrelated revealed battle unchanged');
  console.log(JSON.stringify({scenario,immediate,after}));
  if(scenario==='draw-control'){
    assert.equal(immediate.mechanicalOutcome,'DRAW');
    assert.equal(immediate.voteRows,1); assert.equal(after.voteRows,1);
    assert.equal(after.phase,'revealed'); assert.equal(after.recognizedOutcome,'PENDING'); assert.equal(after.finalizeReceipts,0); assert.deepEqual(after,immediate);
  } else {
    const winner=scenario==='b-win'?'B_WIN':'A_WIN'; assert.equal(immediate.mechanicalOutcome,winner);
    assert.equal(immediate.socialVoteTrigger,'NONE'); assert.equal(immediate.voteRows,0); assert.equal(after.voteRows,0);
    if(scenario!=='recover-finalize'){ assert.equal(immediate.phase,'final','mechanical winner with no authored edits must finalize immediately'); assert.equal(after.version,immediate.version); } else assert.equal(after.version,immediate.version+1);
    assert.equal(after.recognizedOutcome,winner); assert.equal(after.finalizeReceipts,1); assert.equal(after.socialOutcome,'NONE');
    assert.equal(after.events.find(e=>e.event_type==='battle.finalized')?.n,1); assert.equal(after.events.find(e=>e.event_type==='battle.revealed')?.n,1);
    for(const v of after.views) {assert.equal(v.battleId,created.battleId); assert.equal(v.phase,'final'); assert.equal(v.recognizedOutcome,winner);}
  }
});
