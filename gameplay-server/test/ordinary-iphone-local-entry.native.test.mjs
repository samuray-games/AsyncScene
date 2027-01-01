// Local cryptographic fixture, not actual browser/physical device acceptance.
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomBytes,sign,webcrypto} from 'node:crypto';
import {createRequire} from 'node:module';
import '../../docs/conflict/tactical-resolver.js';
import '../../docs/conflict/tactical-lifecycle.js';
import {createOrdinaryIphoneLocalEntryDraft,IPHONE_FIXTURE_PERSON} from '../staging/ordinary-iphone-local-entry-draft.mjs';
import {openIphoneLocalFixture} from './ordinary-iphone-local-fixture.mjs';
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

const {sql,db,row}=await openIphoneLocalFixture();
try{
 const now=Date.now();
 const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ORDINARY_STAGING_DATASET:'disposable-fictional-equal-cycle-v4',ORDINARY_STAGING_IPHONE_ENTRY:'fictional-iphone-local-v1',ALLOWED_ORIGIN:ORIGIN,SIGNED_VOTE_API_ORIGIN:ORIGIN,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'300000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
 const options={env,gameKey:randomBytes(32).toString('base64url'),authorizeOwnerIssuance:async()=>true,now:()=>now};
 assert.throws(()=>createOrdinaryIphoneLocalEntryDraft({...options,env:{...env,ORDINARY_STAGING_IPHONE_ENTRY:'other'}}));
 assert.throws(()=>createOrdinaryIphoneLocalEntryDraft({...options,env:{...env,ALLOWED_ORIGIN:'https://example.invalid',SIGNED_VOTE_API_ORIGIN:'https://example.invalid'}}));
 const app=createOrdinaryIphoneLocalEntryDraft(options);
 const request=(path,body,origin=ORIGIN)=>new Request(ORIGIN+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
 const post=async(path,body,origin)=>{const r=await app.fetch(request(path,body,origin),env);return {status:r.status,body:await r.json()};};
 assert.equal((await app.fetch(new Request(ORIGIN+'/v1/me'),{...env})).status,503);
 assert.equal((await app.fetch(new Request(ORIGIN+'/v1/me'),env)).status,401);
 assert.equal((await app.fetch(new Request(ORIGIN+'/v1/owner/invite'),env)).status,404);
 assert.equal(row('SELECT COUNT(*) AS n FROM gameplay_persons').n,0);
 assert.equal(row('SELECT COUNT(*) AS n FROM gameplay_identity_sessions').n,0);
 sql.exec('BEGIN');
 try{sql.prepare('INSERT INTO gameplay_persons(person_id,created_at_ms) VALUES (?,?)').run(IPHONE_FIXTURE_PERSON,now);
  assert.equal((await app.fetch(new Request(ORIGIN+'/v1/me'),env)).status,503);
  assert.equal((await app.issueOwnerInvite({expiresInMs:600000})).outcome,'rejected');
 }finally{sql.exec('ROLLBACK');}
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
 assert.equal(row('SELECT person_id FROM gameplay_persons').person_id,IPHONE_FIXTURE_PERSON);
 assert.equal(row('SELECT COUNT(*) AS n FROM ordinary_draft_profile_admission').n,0);
 assert.equal(row('SELECT COUNT(*) AS n FROM gameplay_identity_sessions').n,0);
 const login={ceremonyId,ceremonyDigest,devicePublicKeySha256:begun.body.devicePublicKeySha256,assertionBytesBase64url:signedAssertion(fixture,challenge)};
 const committed=await post('/v1/invited/login',login);assert.equal(committed.status,200,JSON.stringify(committed));assert.equal(committed.body.outcome,'committed');
 assert.equal((await post('/v1/invited/login',login)).status,409);
 assert.equal(row('SELECT COUNT(*) AS n FROM gameplay_identity_sessions').n,1);
 const id={personId:IPHONE_FIXTURE_PERSON,sessionId:committed.body.sessionId,key};
 const signed=(n,method,path)=>signedProfileFixtureRequest(id,{n,method,path,now,origin:ORIGIN});
 const entered=await app.fetch(await signed(1,'POST','/v1/ordinary-profile'),env);assert.equal(entered.status,200,await entered.clone().text());
 const profile=await entered.json();assert.equal(profile.actorId,IPHONE_FIXTURE_PERSON);assert.equal(profile.ordinaryProgress.progress.points,10);assert.notEqual(profile.ranklessFirstBattle,true);assert.equal(profile.ordinaryProgressMode,'server-owned');
 const own=await app.fetch(await signed(2,'GET','/v1/me'),env);assert.equal(own.status,200,await own.clone().text());assert.equal((await own.json()).actorId,IPHONE_FIXTURE_PERSON);
 assert.equal(row('SELECT COUNT(*) AS n FROM ordinary_draft_profile_admission').n,1);
 assert.equal(row('SELECT COUNT(*) AS n FROM gameplay_persons').n,1);
 assert.equal(row('SELECT COUNT(*) AS n FROM gameplay_identity_sessions').n,1);
 console.log('ORDINARY_IPHONE_LOCAL_NATIVE_REGISTRATION_PROFILE_PASS');
}finally{sql.close();}
