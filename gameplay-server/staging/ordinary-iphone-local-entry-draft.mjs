// Local-only composition for the approved single fictional iPhone rehearsal.
// No deploy export, owner HTTP endpoint, actual access policy, or timer.
import {createOrdinaryFictionalEntrypoint,validateEqualV4} from './ordinary-fictional-entrypoint-draft.mjs';
import {createInvitedEntrySessionServerComposition} from '../production/invited-entry-session-server-composition.mjs';
import {createVerifiedRegistrationGameKeyMatcher} from '../production/invited-game-device-key-binding.mjs';

export const IPHONE_FIXTURE_PERSON='a2000000-0000-4000-8000-000000000001';
const identityPaths=new Set(['/v1/invited/registration/start','/v1/invited/registration','/v1/invited/login','/v1/invited/login/start']);
const unavailable=()=>new Response(null,{status:503,headers:{'Cache-Control':'no-store'}});
const rejected=()=>Object.freeze({outcome:'rejected'});

export function createOrdinaryIphoneLocalEntryDraft({env,gameKey,authorizeOwnerIssuance,now=Date.now}={}){
 const db=env?.DB,origin=env?.ALLOWED_ORIGIN;
 const url=new URL(origin??'https://invalid.invalid');
 if(!db||env.ORDINARY_STAGING_ONLY!=='fictional-ordinary-staging'||
    env.ORDINARY_STAGING_DATASET!=='disposable-fictional-equal-cycle-v4'||
    env.ORDINARY_STAGING_IPHONE_ENTRY!=='fictional-iphone-local-v1'||
    url.protocol!=='https:'||url.hostname!=='localhost'||url.origin!==origin||
    env.SIGNED_VOTE_API_ORIGIN!==origin||typeof now!=='function'||typeof authorizeOwnerIssuance!=='function'||
    typeof gameKey!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(gameKey)) throw TypeError('Explicit local iPhone fixture required');
 const base=createOrdinaryFictionalEntrypoint({now});
 const context='ordinary-iphone-fictional-local-v1',issuer='ordinary-iphone-fixture-v1';
 const identity=createInvitedEntrySessionServerComposition({identityDb:db,issuer,context,audience:'ordinary-iphone-local',
  expectedOrigin:origin,expectedRPID:'localhost',apiOrigin:origin,expectedDestinationOrigin:origin,allowedPageOrigins:[origin],rpName:'ПолЕмия — тест',
  maxInviteLifetimeMs:600000,registrationLifetimeMs:300000,webauthnTimeoutMs:120000,proofLifetimeMs:120000,maxProofLifetimeMs:120000,
  maxAssertionBytes:65536,maxClockSkewMs:300000,sessionLifetimeMs:900000,gameKey,authorizeOwnerIssuance,
  matchGameKey:createVerifiedRegistrationGameKeyMatcher({serverGameKey:gameKey,context}),
  allocateId:kind=>kind==='person'?IPHONE_FIXTURE_PERSON:crypto.randomUUID(),allocateSessionId:()=>crypto.randomUUID(),now});
 async function valid(current){
  if(current!==env||current.DB!==db||current.ALLOWED_ORIGIN!==origin||current.SIGNED_VOTE_API_ORIGIN!==origin||
     current.ORDINARY_STAGING_IPHONE_ENTRY!=='fictional-iphone-local-v1'||current.ORDINARY_STAGING_ONLY!=='fictional-ordinary-staging'||current.ORDINARY_STAGING_DATASET!=='disposable-fictional-equal-cycle-v4')return false;
  try{
   if(!await validateEqualV4(db))return false;
   const p=await db.prepare('SELECT COUNT(*) AS n FROM gameplay_persons WHERE person_id<>?').bind(IPHONE_FIXTURE_PERSON).first();
   const a=await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_profile_admission WHERE person_id<>?').bind(IPHONE_FIXTURE_PERSON).first();
   if(p?.n!==0||a?.n!==0)return false;
   const persons=await db.prepare('SELECT COUNT(*) AS n FROM gameplay_persons').first();
   const receipts=await db.prepare('SELECT COUNT(*) AS n FROM gameplay_identity_credential_enrollment_receipts').first();
   const sessions=await db.prepare('SELECT COUNT(*) AS n FROM gameplay_identity_sessions').first();
   if(persons?.n===0)return receipts?.n===0&&sessions?.n===0;
   if(persons?.n!==1||receipts?.n!==1)return false;
   // Never accept a previously pre-provisioned fixture person/session as an
   // actual registered iPhone identity. The native enrollment receipt must
   // belong to this exact fixture, and all sessions to its verified device.
   const r=await db.prepare(`SELECT r.device_id FROM gameplay_identity_credential_enrollment_receipts r
     JOIN gameplay_identity_registration_invites i ON i.invite_digest_sha256=r.invite_digest_sha256
     WHERE r.person_id=? AND r.issuer=? AND i.consumed_person_id=r.person_id AND i.consumed_device_id=r.device_id`).bind(IPHONE_FIXTURE_PERSON,issuer).first();
   if(!r)return false;
   const foreignSessions=await db.prepare('SELECT COUNT(*) AS n FROM gameplay_identity_sessions WHERE person_id<>? OR device_id<>?').bind(IPHONE_FIXTURE_PERSON,r.device_id).first();
   return foreignSessions?.n===0;
  }catch{return false;}
 }
 let issuing=false;
 return Object.freeze({
  // Trusted local caller only. One fresh invitation per disposable dataset.
  async issueOwnerInvite(input){
   if(issuing)return rejected(); issuing=true;
   try{
    if(!await valid(env))return rejected();
    const p=await db.prepare('SELECT COUNT(*) AS n FROM gameplay_persons').first();
    const i=await db.prepare('SELECT COUNT(*) AS n FROM gameplay_identity_registration_invites').first();
    if(p?.n!==0||i?.n!==0)return rejected();
    return await identity.issueOwnerInvite(input);
   }finally{issuing=false;}
  },
  async fetch(request,current){
   if(!await valid(current)||new URL(request.url).origin!==origin)return unavailable();
   const path=new URL(request.url).pathname;
   if(identityPaths.has(path))return identity.handleRequest(request);
   return base.fetch(request,env);
  }
 });
}
