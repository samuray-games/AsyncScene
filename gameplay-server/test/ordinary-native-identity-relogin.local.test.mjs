// Local cryptographic fixture, not actual browser/physical device acceptance.
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomBytes,sign,webcrypto} from 'node:crypto';
import {createRequire} from 'node:module';
import '../../docs/conflict/tactical-resolver.js';
import '../../docs/conflict/tactical-lifecycle.js';
import {createOrdinaryIphoneLocalEntryDraft,IPHONE_FIXTURE_PERSON} from '../staging/ordinary-iphone-local-entry-draft.mjs';
import {readFileSync,readdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {getPlatformProxy} from 'wrangler';
import {createOrdinaryFictionalEntrypoint} from '../staging/ordinary-fictional-entrypoint-draft.mjs';
import {installOrdinaryRepeatViewerEffect} from '../src/ordinary-progress/ordinary-repeat-viewer-effect-draft.mjs';
import {npcNames} from '../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs';
import {signedProfileFixtureRequest} from './fixtures/ordinary-progress/ordinary-profile-signing-fixture.mjs';
const cbor=createRequire(new URL('../production/package.json',import.meta.url))('cbor');
const ORIGIN='https://localhost', RP_ID='localhost', b64url=value=>Buffer.from(value).toString('base64url');
function registrationFixture({ challengeBytes, origin = ORIGIN, rpId = RP_ID } = {}) {
  const challenge = challengeBytes ?? randomBytes(32);
  const credentialId = randomBytes(20);
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  const cosePublicKey = cbor.encode(new Map([
    [1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, "base64url")],
    [-3, Buffer.from(jwk.y, "base64url")],
  ]));
  const authData = Buffer.alloc(37 + 16 + 2 + credentialId.byteLength + cosePublicKey.byteLength);
  createHash("sha256").update(rpId).digest().copy(authData, 0);
  authData[32] = 0x45; // user present, user verified, and attested credential data
  authData.writeUInt32BE(0, 33);
  let offset = 37 + 16;
  authData.writeUInt16BE(credentialId.byteLength, offset);
  offset += 2;
  credentialId.copy(authData, offset);
  offset += credentialId.byteLength;
  cosePublicKey.copy(authData, offset);
  const clientDataJSON = Buffer.from(JSON.stringify({
    type: "webauthn.create", challenge: b64url(challenge), origin,
  }));
  const attestationObject = cbor.encode(new Map([
    ["fmt", "none"], ["attStmt", new Map()], ["authData", authData],
  ]));
  const credentialIdBase64url = b64url(credentialId);
  return {
    challenge,
    privateKey,
    response: {
      id: credentialIdBase64url,
      rawId: credentialIdBase64url,
      type: "public-key",
      response: { clientDataJSON: b64url(clientDataJSON), attestationObject: b64url(attestationObject), transports: [] },
      clientExtensionResults: {},
    },
  };
}

function signedAssertion(fixture, challenge, counter = 1) {
  const authData = Buffer.alloc(37);
  createHash("sha256").update(RP_ID).digest().copy(authData);
  authData[32] = 0x05; // user present and verified
  authData.writeUInt32BE(counter, 33);
  const clientDataJSON = Buffer.from(JSON.stringify({
    type: "webauthn.get", challenge, origin: ORIGIN,
  }));
  const signature = sign("sha256", Buffer.concat([
    authData, createHash("sha256").update(clientDataJSON).digest(),
  ]), fixture.privateKey);
  const { id } = fixture.response;
  return b64url(Buffer.from(JSON.stringify({
    id, rawId: id, type: "public-key", clientExtensionResults: {},
    response: { authenticatorData: b64url(authData), clientDataJSON: b64url(clientDataJSON),
      signature: b64url(signature) },
  })));
}

const root=mkdtempSync(join(tmpdir(),'ordinary-native-identity-relogin-')),persist=join(root,'state'),configPath=join(root,'wrangler.json');
writeFileSync(join(root,'fixture.mjs'),'export default {fetch(){return new Response("fixture only")}};');
writeFileSync(configPath,JSON.stringify({name:'ordinary-native-identity-relogin-local',main:'fixture.mjs',compatibility_date:'2026-12-24',compatibility_flags:['nodejs_compat'],workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-relogin',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
let mf=null,db,env,app;
const row=(q,...v)=>db.prepare(q).bind(...v).first();
const start=async()=>{const oldClock=Date.now;Date.now=realNow;try{mf=await getPlatformProxy({configPath,persist:{path:persist},remoteBindings:false});db=mf.env.DB;assert.ok(db);assert.equal((await row('PRAGMA foreign_keys')).foreign_keys,1);}finally{Date.now=oldClock;}};
const stop=async()=>{const oldClock=Date.now;Date.now=realNow;try{if(mf)await mf.dispose();mf=null;}finally{Date.now=oldClock;}};
const setup=async()=>{
 const ddl=[...readdirSync(new URL('../migrations/',import.meta.url)).sort().map(f=>new URL('../migrations/'+f,import.meta.url)),
  ...['identity-session-schema.sql','invited-identity-enrollment-schema.sql','invited-credential-canonical-schema.sql','invited-login-canonical-state-schema.sql','invited-login-proof-receipt-schema.sql','owner-battle-pair-schema.sql','chat-battle-create-effect.sql','chat-battle-commit-effect.sql'].map(f=>new URL('../production/'+f,import.meta.url)),
  ...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql','ordinary-human-pair-cooldown-draft.sql','ordinary-entry-pricing-draft.sql','ordinary-viewer-vote-charge-draft.sql','ordinary-named-judge-fixture.sql','ordinary-authored-draw-recognition-draft.sql','ordinary-signed-move-draft.sql','ordinary-player-npc-ready-draft.sql','ordinary-player-npc-vote-draft.sql','ordinary-message-operation-draft.sql','ordinary-public-chat-draft.sql','ordinary-private-chat-draft.sql','ordinary-message-revision-draft.sql','ordinary-message-move-draft.sql'].map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url))];
 for(const file of ddl){const sql=readFileSync(file,'utf8');const statements=JSON.parse(execFileSync('python3',['-c',`import sys,sqlite3,json
b='';r=[]
for c in sys.stdin.read():
 b+=c
 if c==';' and sqlite3.complete_statement(b):r.append(b);b=''
if b.strip() and not all(x.strip().startswith('--') or not x.strip() for x in b.splitlines()):raise ValueError('incomplete SQL')
print(json.dumps(r))
`],{input:sql,encoding:'utf8'}));for(const statement of statements){const effective=statement.replace(/^\s*(?:--[^\n]*\n\s*)*/,'').trim();if(/^PRAGMA foreign_keys\s*=\s*ON\s*;$/i.test(effective))continue;await db.prepare(statement).run();}}
 for(const id of Object.keys(npcNames))await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,1)").bind(id).run();
 for(const id of ['worldBank','sink','crowd_pool'])await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id).run();
 await installOrdinaryRepeatViewerEffect(db);
};
const realNow=Date.now;let now=realNow();Date.now=()=>now;
try{
 await start();await setup();
 const gameKey=randomBytes(32).toString('base64url');
 const makeEnv=()=>({DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ORDINARY_STAGING_DATASET:'disposable-fictional-equal-cycle-v4',ORDINARY_STAGING_IPHONE_ENTRY:'fictional-iphone-local-v1',ALLOWED_ORIGIN:ORIGIN,SIGNED_VOTE_API_ORIGIN:ORIGIN,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'300000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'});
 const makeApp=()=>createOrdinaryIphoneLocalEntryDraft({env,gameKey,authorizeOwnerIssuance:async()=>true,now:()=>now});
 env=makeEnv();app=makeApp();
 const request=(path,body,origin=ORIGIN)=>new Request(ORIGIN+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
 const post=async(path,body,origin)=>{const r=await app.fetch(request(path,body,origin),env);return {status:r.status,body:await r.json()};};
 assert.equal((await app.fetch(new Request(ORIGIN+'/v1/me'),{...env})).status,503);
 assert.equal((await app.fetch(new Request(ORIGIN+'/v1/me'),env)).status,401);
 assert.equal((await app.fetch(new Request(ORIGIN+'/v1/owner/invite'),env)).status,404);
 assert.equal((await row('SELECT COUNT(*) AS n FROM gameplay_persons')).n,0);
 assert.equal((await row('SELECT COUNT(*) AS n FROM gameplay_identity_sessions')).n,0);

 const issued=await app.issueOwnerInvite({expiresInMs:600000});assert.equal(issued.outcome,'issued');
 assert.equal((await app.issueOwnerInvite({expiresInMs:600000})).outcome,'rejected');
 const inviteToken=new URLSearchParams(new URL(issued.href).hash.slice(1)).get('invite');
 const key=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const {kty,crv,x,y}=await webcrypto.subtle.exportKey('jwk',key.publicKey);const devicePublicJwk={kty,crv,x,y};
 const reg={version:'INVITED-REGISTRATION-BEGIN-V1',inviteToken,devicePublicJwk};
 assert.equal((await post('/v1/invited/registration/start',reg,'https://other.invalid')).status,403);
 const begun=await post('/v1/invited/registration/start',reg);assert.equal(begun.status,200,JSON.stringify(begun));
 const fixture=registrationFixture({challengeBytes:Buffer.from(begun.body.publicKey.challenge,'base64url')});
 const deviceProofSignatureBase64url=b64url(await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key.privateKey,Buffer.from(begun.body.deviceKeyChallenge,'base64url')));
 const registered=await post('/v1/invited/registration',{version:'INVITED-PASSKEY-ENROLLMENT-V1',inviteToken,ceremonyId:begun.body.ceremonyId,devicePublicJwk,deviceProofSignatureBase64url,credentialEnvelope:fixture.response});
 assert.equal(registered.status,200,JSON.stringify(registered));assert.equal(registered.body.outcome,'registered');
 const {ceremonyId,ceremonyDigest,challenge}=registered.body.loginCeremony;
 assert.equal((await row('SELECT person_id FROM gameplay_persons')).person_id,IPHONE_FIXTURE_PERSON);
 assert.equal((await row('SELECT COUNT(*) AS n FROM ordinary_draft_profile_admission')).n,0);
 assert.equal((await row('SELECT COUNT(*) AS n FROM gameplay_identity_sessions')).n,0);
 const login={ceremonyId,ceremonyDigest,devicePublicKeySha256:begun.body.devicePublicKeySha256,assertionBytesBase64url:signedAssertion(fixture,challenge)};
 const committed=await post('/v1/invited/login',login);assert.equal(committed.status,200,JSON.stringify(committed));assert.equal(committed.body.outcome,'committed');
 assert.equal((await post('/v1/invited/login',login)).status,409);
 assert.equal((await row('SELECT COUNT(*) AS n FROM gameplay_identity_sessions')).n,1);
 let id={personId:IPHONE_FIXTURE_PERSON,sessionId:committed.body.sessionId,key};
 const signed=(n,method,path,body)=>signedProfileFixtureRequest(id,{n,method,path,body,now,origin:ORIGIN});
 const entered=await app.fetch(await signed(1,'POST','/v1/ordinary-profile'),env);assert.equal(entered.status,200,await entered.clone().text());
 const profile=await entered.json();assert.equal(profile.actorId,IPHONE_FIXTURE_PERSON);assert.equal(profile.ordinaryProgress.progress.points,10);assert.notEqual(profile.ranklessFirstBattle,true);assert.equal(profile.ordinaryProgressMode,'server-owned');
 const own=await app.fetch(await signed(2,'GET','/v1/me'),env);assert.equal(own.status,200,await own.clone().text());assert.equal((await own.json()).actorId,IPHONE_FIXTURE_PERSON);
 assert.equal((await row('SELECT COUNT(*) AS n FROM ordinary_draft_profile_admission')).n,1);
 assert.equal((await row('SELECT COUNT(*) AS n FROM gameplay_persons')).n,1);
 assert.equal((await row('SELECT COUNT(*) AS n FROM gameplay_identity_sessions')).n,1);
 // Same real generated login enters an authored ordinary NPC dispute.
 const call=async(n,method,path,body,status=200)=>{const r=await app.fetch(await signed(n,method,path,body),env);assert.equal(r.status,status,await r.clone().text());return r.json()};
 const eligible=await call(3,'GET','/v1/players?scope=challengeable');assert.ok(eligible.players.some(p=>p.actorId==='npc_weak'));
 const created=await call(4,'POST','/v1/battles',JSON.stringify({opponentActorId:'npc_weak',clientOperationId:'r199-own-npc-one'}),201);
 const battleId=created.battleId;assert.equal((await row('SELECT npc_opponent_id FROM ordinary_draft_chat_battle_creates WHERE battle_id=?',battleId)).npc_opponent_id,'npc_weak');
 await call(5,'POST','/v1/battles/'+battleId+'/commit',JSON.stringify({commandId:'r199-own-npc-authored',selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'citizen'},textIntent:{attack:{offerId:'attack_N',finalText:'Я готов обсудить факты и ответить за свои слова.'},defense:{offerId:'defense_S'}}}));
 const vote=await row('SELECT v.vote_id,d.deadline_at_ms FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?',battleId);
 assert.ok(vote);now=vote.deadline_at_ms+1;
 await createOrdinaryFictionalEntrypoint({now:()=>now}).scheduled({},env);
 const settled=await call(6,'GET','/v1/battles/'+battleId);
 assert.equal(settled.phase,'final');
 const tally=await row('SELECT status,count_a,count_b,npc_count,human_count FROM gameplay_social_vote_deadlines WHERE vote_id=?',vote.vote_id);
 assert.deepEqual([tally.status,tally.npc_count,tally.human_count,tally.count_a+tally.count_b],['closed',7,0,7]);assert.equal(settled.recognizedOutcome,(tally.count_a>=4?'A':'B')+'_WIN');
 const ballots=(await db.prepare('SELECT ordinary_npc_id FROM gameplay_social_npc_ballots WHERE vote_id=?').bind(vote.vote_id).all()).results;
 assert.equal(ballots.length,7);assert.equal(new Set(ballots.map(x=>x.ordinary_npc_id)).size,7);assert.ok(ballots.every(x=>Object.hasOwn(npcNames,x.ordinary_npc_id)&&x.ordinary_npc_id!=='npc_weak'));
 assert.equal((await row('SELECT COUNT(*) n FROM gameplay_battles')).n,1);assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_result')).n,1);
 assert.equal((await row('SELECT recognized_outcome FROM ordinary_draft_result WHERE battle_id=?',battleId)).recognized_outcome,settled.recognizedOutcome);
 const ledger=(await row('SELECT COUNT(*) n FROM ordinary_draft_ledger WHERE battle_id=?',battleId)).n;assert.ok(ledger>0);
 const beforeMe=await call(7,'GET','/v1/me');const beforeProgress=beforeMe.ordinaryProgress.progress;
 assert.notDeepEqual(beforeProgress,profile.ordinaryProgress.progress);
 const image=async()=>{
  const names=(await db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND (name GLOB 'ordinary_draft_*' OR name GLOB 'gameplay_battle*' OR name GLOB 'gameplay_social*' OR name IN ('gameplay_event_outbox','gameplay_closed_draw_recognition','gameplay_persons','gameplay_identity_registration_invites','gameplay_identity_credential_enrollment_receipts')) ORDER BY name").all()).results;
  const ret=[];for(const {name} of names){assert.match(name,/^[a-zA-Z0-9_]+$/);ret.push([name,(await db.prepare('SELECT * FROM "'+name+'"').all()).results.map(r=>JSON.stringify(r)).sort()]);}return ret;
 };
 const beforeImage=await image();
 const credential=async()=>{const rows=(await db.prepare("SELECT credential_id,issuer,actor_id,person_id,device_id,hex(public_key_cose) AS public_key_cose,device_public_key_sha256,counter,transports_json,active,session_epoch,actor_epoch,device_key_epoch,invite_digest_sha256,registration_ceremony_id,registration_webauthn_challenge_sha256,registration_device_challenge_sha256,created_at_ms FROM gameplay_identity_login_credentials").all()).results;assert.equal(rows.length,1);return rows[0]};
 const fixedIdentity=async()=>{const ret=[];for(const name of ['gameplay_identity_actor_security','gameplay_identity_devices','gameplay_identity_auth_actor_bindings','gameplay_identity_registration_ceremonies','gameplay_identity_credential_enrollment_write_guards'])ret.push([name,(await db.prepare('SELECT * FROM '+name).all()).results.map(r=>JSON.stringify(r)).sort()]);return ret};
 const authCounts=async()=>{const names=(await db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name GLOB 'gameplay_identity_*' ORDER BY name").all()).results;const result={};for(const {name} of names){assert.match(name,/^[a-zA-Z0-9_]+$/);result[name]=(await row('SELECT COUNT(*) AS n FROM '+name)).n;}return result};
 const originalCredential=await credential(),originalIdentity=await fixedIdentity(),beforeAuth=await authCounts();
 assert.equal(originalCredential.credential_id,fixture.response.id);assert.equal(originalCredential.person_id,IPHONE_FIXTURE_PERSON);assert.equal(originalCredential.counter,1);assert.equal(originalCredential.active,1);
 const oldSession=await row('SELECT session_id,person_id,device_id,expires_at_ms,revoked_at_ms FROM gameplay_identity_sessions WHERE session_id=?',id.sessionId);
 assert.equal(oldSession.device_id,originalCredential.device_id);
 assert.ok(oldSession&&oldSession.person_id===IPHONE_FIXTURE_PERSON&&Number.isSafeInteger(oldSession.expires_at_ms)&&oldSession.expires_at_ms>now&&oldSession.revoked_at_ms===null);
 await stop();await start();env=makeEnv();app=makeApp();assert.deepEqual(await image(),beforeImage);assert.deepEqual(await credential(),originalCredential);assert.deepEqual(await fixedIdentity(),originalIdentity);assert.deepEqual(await authCounts(),beforeAuth);
 // Returning ceremony is allowed only after the prior session's actual expiry.
 now=oldSession.expires_at_ms+1;
 const previousSessionId=oldSession.session_id,issuedAtMs=now;
 const input=['INVITED-RETURNING-START-V1',ORIGIN,previousSessionId,String(issuedAtMs)].join('\n');
 const deviceSignature=b64url(await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key.privateKey,new TextEncoder().encode(input)));
 const returning=await post('/v1/invited/login/start',{previousSessionId,issuedAtMs,deviceSignature});
 assert.equal(returning.status,200,JSON.stringify(returning));assert.equal(returning.body.outcome,'pending');
 assert.equal(returning.body.devicePublicKeySha256,begun.body.devicePublicKeySha256);
 assert.notEqual(returning.body.ceremonyId,ceremonyId);assert.notEqual(returning.body.challenge,challenge);
 const again=await post('/v1/invited/login',{ceremonyId:returning.body.ceremonyId,ceremonyDigest:returning.body.ceremonyDigest,devicePublicKeySha256:returning.body.devicePublicKeySha256,assertionBytesBase64url:signedAssertion(fixture,returning.body.challenge,2)});
 assert.equal(again.status,200,JSON.stringify(again));assert.equal(again.body.outcome,'committed');assert.notEqual(again.body.sessionId,previousSessionId);
 const fresh=await row('SELECT session_id,person_id,device_id,expires_at_ms FROM gameplay_identity_sessions WHERE session_id=?',again.body.sessionId);
 assert.equal(fresh.person_id,oldSession.person_id);assert.equal(fresh.device_id,oldSession.device_id);assert.ok(fresh.expires_at_ms>now);
 assert.equal((await row('SELECT COUNT(*) AS n FROM gameplay_identity_sessions')).n,2);
 assert.equal((await row('SELECT COUNT(*) AS n FROM gameplay_identity_registration_invites')).n,1);
 assert.equal((await row('SELECT COUNT(*) AS n FROM gameplay_identity_credential_enrollment_receipts')).n,1);
 assert.equal((await row('SELECT COUNT(*) AS n FROM ordinary_draft_profile_admission')).n,1);
 assert.equal((await row('SELECT COUNT(*) AS n FROM gameplay_persons')).n,1);
 assert.deepEqual(await image(),beforeImage);assert.deepEqual(await fixedIdentity(),originalIdentity);
 const newCredential=await credential();assert.deepEqual(newCredential,{...originalCredential,counter:2});
 const expectedAuth={...beforeAuth};for(const name of ['gameplay_identity_login_ceremonies','gameplay_identity_login_proof_issuances','gameplay_identity_login_proof_receipts','gameplay_identity_sessions'])expectedAuth[name]++;
 assert.deepEqual(await authCounts(),expectedAuth);
 id={personId:IPHONE_FIXTURE_PERSON,sessionId:again.body.sessionId,key};
 const afterMe=await call(20,'GET','/v1/me');assert.equal(afterMe.actorId,beforeMe.actorId);assert.deepEqual(afterMe.ordinaryProgress.progress,beforeProgress);
 const afterBattle=await call(21,'GET','/v1/battles/'+battleId);assert.equal(afterBattle.phase,'final');assert.equal(afterBattle.battleId,settled.battleId);assert.equal(afterBattle.recognizedOutcome,settled.recognizedOutcome);
 const reentered=await call(22,'POST','/v1/ordinary-profile',JSON.stringify({action:'enter'}));assert.equal(reentered.actorId,beforeMe.actorId);assert.deepEqual(reentered.ordinaryProgress.progress,beforeProgress);
 assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_profile_admission')).n,1);
 assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_result')).n,1);
 assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_ledger WHERE battle_id=?',battleId)).n,ledger);
 assert.deepEqual(await image(),beforeImage);assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
 console.log(JSON.stringify({marker:'R199_NATIVE_GENERATED_IDENTITY_RELOGIN_SETTLEMENT_PASS',actualGeneratedPasskey:true,actualGeneratedDevice:true,nativeD1:true,reopened:true,distinctSessions:2,persons:1,invites:1,admissions:1,battles:1,results:1,votes:7,ledgerRows:ledger,businessImageUnchanged:true,scope:'synthetic local native only; no old session revocation claim, no physical or hosted acceptance'}));
}finally{Date.now=realNow;try{await stop();}finally{rmSync(root,{recursive:true,force:true});}}
