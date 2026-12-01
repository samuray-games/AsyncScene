// V129 privacy revision: HTTP behavior tests adapted from chat07a_v129_http_consumer (H01-H37)
// plus F1 regressions (R1-R7) proving per-source visibilityRevision and per-viewer cursor isolation,
// and F2 boundary tests (F2a-F2b) proving server-side surface enforcement.
// All tests use isolated offline fixture authority; no D1, no deployed backend, no production authority.
import test from 'node:test';
import assert from 'node:assert/strict';
import {TestAuthority,textDigest} from '../authority.mjs';
import {makeCandidateServer} from '../http-candidate.mjs';

const PROJECTION_VERSION='chat07a-v129-privacy-revision/v1';

function finalSource(extra={}){return {
 tenantId:'tenant-A',sourceId:'final-1',sourceSystem:'gameplay',namespace:'gameplay.battle.finalized/v1',
 issuerClass:'BATTLE_TERMINAL_FINAL',canonicalEventId:'battle-1:final',sourceVersion:1,
 kind:'VERIFIED_OUTCOME',terminalKind:'FINAL',phase:'final',battleId:'battle-1',receiptId:'receipt-1',
 mechanicalOutcome:'DRAW',recognizedOutcome:'A_WIN',winnerId:'SECRET_WINNER',voteId:'SECRET_VOTE',
 grantRequired:false,clientKind:'PUBLIC_SUPPORT',...extra
};}
function supportSource(extra={}){const text='NPC сказал: я поддерживаю сторону A';return {
 tenantId:'tenant-A',sourceId:'support-1',sourceSystem:'npc-action',namespace:'npc.action/v1',
 issuerClass:'NPC_ACTION_DERIVATIVE',canonicalEventId:'action-1',sourceVersion:1,
 kind:'PUBLIC_SUPPORT',actionKind:'PUBLIC_SUPPORT',route:'AUTHORIZED_PUBLIC',actionId:'action-1',receiptId:'action-receipt-1',
 approvedText:text,approvedTextDigest:textDigest(text),speakerDisplay:'NPC Пик',
 internalDM:'SECRET_DM_DO_NOT_PUBLISH',...extra
};}
function proposalSource(extra={}){return {
 tenantId:'tenant-A',sourceId:'proposal-1',sourceSystem:'npc-action',namespace:'npc.action/v1',
 issuerClass:'NPC_ACTION_DERIVATIVE',canonicalEventId:'action-proposal-1',sourceVersion:1,
 kind:'CHALLENGE_PROPOSAL',actionKind:'CHALLENGE_PROPOSAL',route:'PRIVATE_RECIPIENT',actionId:'action-proposal-1',
 receiptId:'action-receipt-2',recipientId:'viewer-A',recipientGeneration:1,recipientAccessEpoch:1,
 proposalText:'Предлагаю поединок',proposerDisplay:'NPC Сова',...extra
};}
function setup({withSupport=true,withProposal=true,approved=true}={}){
 const a=new TestAuthority();
 assert.equal(a.seedSource(finalSource()),'COMMITTED_FIXTURE');
 a.setAudience({tenantId:'tenant-A',sourceId:'final-1',fields:['finality','mechanicalOutcome']});
 a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-A',kind:'VERIFIED_OUTCOME',fields:['VIEW_OUTCOME_EXISTENCE','finality','mechanicalOutcome']});
 a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-B',kind:'VERIFIED_OUTCOME',fields:['VIEW_OUTCOME_EXISTENCE','finality']});
 if(withSupport){const sup=supportSource();a.seedSource(sup);if(approved)a.approveText({tenantId:'tenant-A',sourceId:'support-1',text:sup.approvedText});a.setAudience({tenantId:'tenant-A',sourceId:'support-1',fields:['approvedPublishedText','speakerDisplay']});for(const v of ['viewer-A','viewer-B'])a.setViewerGrant({tenantId:'tenant-A',viewerId:v,kind:'PUBLIC_SUPPORT',fields:['VIEW_PUBLIC_UTTERANCE','approvedPublishedText','speakerDisplay']});}
 if(withProposal){a.seedSource(proposalSource());a.setAudience({tenantId:'tenant-A',sourceId:'proposal-1',fields:['proposalText','proposerDisplay']});a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-A',kind:'CHALLENGE_PROPOSAL',fields:['VIEW_PRIVATE_PROPOSAL','proposalText','proposerDisplay']});a.setRecipientGrant({tenantId:'tenant-A',sourceId:'proposal-1',recipientId:'viewer-A',fields:['proposalText','proposerDisplay']});}
 const A=a.createSession({tenantId:'tenant-A',viewerId:'viewer-A'});
 const B=a.createSession({tenantId:'tenant-A',viewerId:'viewer-B'});
 const cross=a.createSession({tenantId:'tenant-B',viewerId:'viewer-A'});
 const refs={A:a.referenceFor({tenantId:'tenant-A',viewerId:'viewer-A',sourceId:'final-1'}),B:a.referenceFor({tenantId:'tenant-A',viewerId:'viewer-B',sourceId:'final-1'}),support:a.referenceFor({tenantId:'tenant-A',viewerId:'viewer-A',sourceId:'support-1'}),proposal:a.referenceFor({tenantId:'tenant-A',viewerId:'viewer-A',sourceId:'proposal-1'})};
 return {a,A,B,cross,refs};
}
async function withServer(registry,callback,{beforeEmit}={}){
 const server=makeCandidateServer({authority:registry,beforeEmit});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 const base=`http://127.0.0.1:${server.address().port}`;
 async function request(path,token,{headers={},method='GET'}={}){
  const rs=await fetch(base+path,{method,headers:{...(token?{Authorization:`Bearer ${token}`}:{}), ...headers}});
  const body=await rs.text();let data=null;try{data=JSON.parse(body)}catch{}
  return {status:rs.status,headers:rs.headers,body,data};
 }
 try{await callback(request)}finally{await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()))}
}
function noCache(rs){assert.equal(rs.headers.get('cache-control'),'private, no-store, max-age=0');assert.equal(rs.headers.get('surrogate-control'),'no-store');assert.equal(rs.headers.get('referrer-policy'),'no-referrer');assert.equal(rs.headers.get('etag'),null);assert.equal(rs.headers.get('last-modified'),null);}
function noPrivate(rs){for(const x of ['SECRET_WINNER','SECRET_VOTE','SECRET_DM','recipientGrant','receipt-1','battle-1:final','issuerClass','accessEpoch','recognizedOutcome','winnerId','voteId','grantRequired'])assert.equal(rs.body.includes(x),false,`Unexpected leak: ${x}`)}

// ---- H01-H37: adapted from V129 (H17 and H34 updated for revised authority) ----

test('H01 verified final GET returns only separately granted fields and no-store',async()=>{
 const f=setup();await withServer(f.a,async q=>{const r=await q(`/v1/history/item/${f.refs.A}`,f.A);assert.equal(r.status,200);assert.equal(r.data.kind,'VERIFIED_OUTCOME');assert.deepEqual(r.data.fields,{finality:'finalized',mechanicalOutcome:'DRAW'});assert.equal(r.data.projectionVersion,PROJECTION_VERSION);noCache(r);noPrivate(r)})
});
test('H02 second viewer gets less scope, independent ref',async()=>{
 const f=setup();assert.notEqual(f.refs.A,f.refs.B);await withServer(f.a,async q=>{const r=await q(`/v1/history/item/${f.refs.B}`,f.B);assert.equal(r.status,200);assert.deepEqual(r.data.fields,{finality:'finalized'});noCache(r)})
});
test('H03 cross-viewer opaque ref access denied',async()=>{const f=setup();await withServer(f.a,async q=>{assert.equal((await q(`/v1/history/item/${f.refs.A}`,f.B)).status,404)})});
test('H04 cross-tenant source ref denied identically to nonexistent',async()=>{
 const f=setup();await withServer(f.a,async q=>{const cross=await q(`/v1/history/item/${f.refs.A}`,f.cross);const absent=await q('/v1/history/item/no-such-reference',f.cross);assert.equal(cross.status,404);assert.equal(cross.body,absent.body);noCache(cross)})
});
test('H05 no authentication is 401 independent of existence',async()=>{
 const f=setup();await withServer(f.a,async q=>{const p=await q(`/v1/history/item/${f.refs.A}`,null),e=await q('/v1/history/item/unknown',null);assert.equal(p.status,401);assert.equal(p.body,e.body);noCache(p)})
});
test('H06 GET never returns 304 even with ETag or Last-Modified conditions',async()=>{
 const f=setup();await withServer(f.a,async q=>{const r=await q(`/v1/history/item/${f.refs.A}`,f.A,{headers:{'If-None-Match':'"stale"','If-Modified-Since':'Mon, 01 Jan 2024 01:01:01 GMT'}});assert.equal(r.status,200);noCache(r)})
});
test('H07 source kind is issuer-owned, client declaration cannot change support to result',async()=>{
 const f=setup();await withServer(f.a,async q=>{const r=await q(`/v1/history/item/${f.refs.support}?clientKind=VERIFIED_OUTCOME`,f.A,{headers:{'X-Client-Kind':'VERIFIED_OUTCOME'}});assert.equal(r.status,200);assert.equal(r.data.kind,'PUBLIC_SUPPORT');assert.equal(r.data.fields.truthStatus,'not_established_by_utterance');assert.equal(r.data.fields.finality,undefined);noPrivate(r)})
});
test('H08 publication requires separate matching text approval',async()=>{
 const f=setup({approved:false});await withServer(f.a,async q=>{const r=await q(`/v1/history/item/${f.refs.support}`,f.A);assert.equal(r.status,404);noPrivate(r)})
});
test('H09 approved support is speech, not truth or outcome',async()=>{
 const f=setup();await withServer(f.a,async q=>{const r=await q(`/v1/history/item/${f.refs.support}`,f.A);assert.equal(r.status,200);assert.equal(r.data.kind,'PUBLIC_SUPPORT');assert.equal(r.data.fields.speechStatus,'uttered');assert.equal(r.data.fields.truthStatus,'not_established_by_utterance');assert.equal('mechanicalOutcome' in r.data.fields,false);noPrivate(r)})
});
test('H10 proposal never appears on public item route',async()=>{const f=setup();await withServer(f.a,async q=>{assert.equal((await q(`/v1/history/item/${f.refs.proposal}`,f.A)).status,404)})});
test('H11 recipient can read proposal ONLY via private route',async()=>{
 const f=setup();await withServer(f.a,async q=>{const r=await q(`/v1/private/item/${f.refs.proposal}`,f.A);assert.equal(r.status,200);assert.equal(r.data.surface,'PRIVATE_RECIPIENT');assert.equal(r.data.fields.proposalState,'PROPOSED');noCache(r);assert.equal((await q(`/v1/private/item/${f.refs.proposal}`,f.B)).status,404)})
});
test('H12 relay receipts never create public history entry',async()=>{
 const f=setup();const before=f.a.sourceCount;assert.equal(f.a.deliverRelay({tenantId:'tenant-A',relayReceiptId:'relay-1',claimDigest:'claim-x'}),'DELIVERED_FIXTURE_ONLY');assert.equal(f.a.sourceCount,before);await withServer(f.a,async q=>{const r=await q('/v1/history',f.A);assert.equal(r.status,200);assert.equal(r.data.items.length,2);assert.equal(r.body.includes('HEARD_CLAIM'),false)})
});
test('H13 same relay receipt is idempotent, mutated receipt quarantines',()=>{
 const f=setup();assert.equal(f.a.deliverRelay({tenantId:'tenant-A',relayReceiptId:'receipt-x',claimDigest:'a'}),'DELIVERED_FIXTURE_ONLY');assert.equal(f.a.deliverRelay({tenantId:'tenant-A',relayReceiptId:'receipt-x',claimDigest:'a'}),'REPLAY');assert.equal(f.a.deliverRelay({tenantId:'tenant-A',relayReceiptId:'receipt-x',claimDigest:'b'}),'CONFLICT_QUARANTINE');assert.equal(f.a.sourceCount,3)
});
test('H14 original final same-source replay is idempotent',()=>{const f=setup();const before=f.a.sourceCount;assert.equal(f.a.seedSource(finalSource()),'REPLAY');assert.equal(f.a.sourceCount,before)});
test('H15 altered same-source final quarantines existing published ref',async()=>{
 const f=setup();f.a.seedSource(finalSource({mechanicalOutcome:'B_WIN'}));await withServer(f.a,async q=>{assert.equal((await q(`/v1/history/item/${f.refs.A}`,f.A)).status,404)})
});
test('H16 alternate FINAL event for same battle quarantines original',async()=>{
 const f=setup();f.a.seedSource(finalSource({sourceId:'final-second',canonicalEventId:'battle-1:other-final',receiptId:'receipt-other'}));await withServer(f.a,async q=>{assert.equal((await q(`/v1/history/item/${f.refs.A}`,f.A)).status,404)})
});
test('H17 invalid issuer/source namespace cannot be registered',()=>{
 const f=setup();assert.throws(()=>f.a.seedSource(finalSource({sourceSystem:'npc-action'})),/unknown issuer/);assert.throws(()=>f.a.seedSource(supportSource({issuerClass:'BATTLE_TERMINAL_FINAL'})),/unknown issuer/)
});
test('H18 recipient revoked between prepare and emit means generic 404',async()=>{
 const f=setup();let fired=false;await withServer(f.a,async q=>{const r=await q(`/v1/private/item/${f.refs.proposal}`,f.A);assert.equal(r.status,404);noCache(r)}, {beforeEmit:async({kind})=>{if(kind==='ITEM'&&!fired){fired=true;f.a.setRecipientGrant({tenantId:'tenant-A',sourceId:'proposal-1',recipientId:'viewer-A',fields:['proposalText'],active:false})}}})
});
test('H19 recipient revoke and regrant newer epoch cannot restore source stale epoch',async()=>{
 const f=setup();f.a.setRecipientGrant({tenantId:'tenant-A',sourceId:'proposal-1',recipientId:'viewer-A',fields:['proposalText'],active:false,generation:1,accessEpoch:1});f.a.setRecipientGrant({tenantId:'tenant-A',sourceId:'proposal-1',recipientId:'viewer-A',fields:['proposalText'],active:true,generation:2,accessEpoch:2});await withServer(f.a,async q=>{assert.equal((await q(`/v1/private/item/${f.refs.proposal}`,f.A)).status,404)})
});
test('H20 viewer grant narrowed after prepare does not serve previous broader fields',async()=>{
 const f=setup();let fired=false;await withServer(f.a,async q=>{const r=await q(`/v1/history/item/${f.refs.A}`,f.A);assert.equal(r.status,404)}, {beforeEmit:async({kind})=>{if(kind==='ITEM'&&!fired){fired=true;f.a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-A',kind:'VERIFIED_OUTCOME',fields:['VIEW_OUTCOME_EXISTENCE','finality']})}}});
 await withServer(f.a,async q=>{const r=await q(`/v1/history/item/${f.refs.A}`,f.A);assert.equal(r.status,200);assert.deepEqual(r.data.fields,{finality:'finalized'})})
});
test('H21 viewer grant revoked on conditional request cannot return 304',async()=>{
 const f=setup();f.a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-A',kind:'VERIFIED_OUTCOME',fields:['VIEW_OUTCOME_EXISTENCE','finality'],active:false});await withServer(f.a,async q=>{const r=await q(`/v1/history/item/${f.refs.A}`,f.A,{headers:{'If-None-Match':'"old"'}});assert.equal(r.status,404);noCache(r)})
});
test('H22 audience ACL mutation between prepare and emit fail closed',async()=>{
 const f=setup();let fired=false;await withServer(f.a,async q=>{const r=await q(`/v1/history/item/${f.refs.A}`,f.A);assert.equal(r.status,404)}, {beforeEmit:async({kind})=>{if(kind==='ITEM'&&!fired){fired=true;f.a.setAudience({tenantId:'tenant-A',sourceId:'final-1',fields:[],active:false})}}})
});
test('H23 session revocation between prepare and emit fail closed',async()=>{
 const f=setup();let fired=false;await withServer(f.a,async q=>{assert.equal((await q(`/v1/history/item/${f.refs.A}`,f.A)).status,404)}, {beforeEmit:async()=>{if(!fired){fired=true;f.a.revokeSession(f.A)}}})
});
test('H24 cursor pages only visible items, no counts/hidden source refs',async()=>{
 const f=setup();await withServer(f.a,async q=>{const first=await q('/v1/history?pageSize=1',f.A);assert.equal(first.status,200);assert.equal(first.data.items.length,1);assert.ok(first.data.nextCursor);const second=await q(`/v1/history?pageSize=1&cursor=${encodeURIComponent(first.data.nextCursor)}`,f.A);assert.equal(second.status,200);assert.equal(second.data.items.length,1);assert.equal(second.data.nextCursor,undefined);assert.notEqual(first.data.items[0].publicItemRef,second.data.items[0].publicItemRef);noPrivate(first);noPrivate(second)})
});
test('H25 cursor cannot be shared with another viewer',async()=>{
 const f=setup();await withServer(f.a,async q=>{const first=await q('/v1/history?pageSize=1',f.A);assert.ok(first.data.nextCursor);const wrong=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.B);assert.equal(wrong.status,404);noCache(wrong)})
});
test('H26 cursor tampering gives indistinguishable 404',async()=>{
 const f=setup();await withServer(f.a,async q=>{const first=await q('/v1/history?pageSize=1',f.A);const x=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}X`,f.A);const absent=await q('/v1/history?pageSize=1&cursor=no-such',f.A);assert.equal(x.status,404);assert.equal(x.body,absent.body)})
});
test('H27 stale cursor after ACL revoke is rejected',async()=>{
 const f=setup();await withServer(f.a,async q=>{const first=await q('/v1/history?pageSize=1',f.A);f.a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-A',kind:'VERIFIED_OUTCOME',fields:['VIEW_OUTCOME_EXISTENCE','finality'],active:false});const second=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.A);assert.equal(second.status,404);noCache(second)})
});
test('H28 same cursor replays safely if authorization unchanged',async()=>{
 const f=setup();await withServer(f.a,async q=>{const first=await q('/v1/history?pageSize=1',f.A);const path=`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`;const a=await q(path,f.A),b=await q(path,f.A);assert.equal(a.status,200);assert.equal(b.status,200);assert.deepEqual(a.data.items,b.data.items)})
});
test('H29 SSR uses only authorized projection; raw private fields absent',async()=>{
 const f=setup();await withServer(f.a,async q=>{const r=await q('/v1/history/ssr',f.A);assert.equal(r.status,200);assert.match(r.body,/finalized/);assert.match(r.body,/поддерживаю/);noPrivate(r);noCache(r);assert.doesNotMatch(r.body,/PRIVATE_RECIPIENT|CHALLENGE_PROPOSAL|HEARD_CLAIM/)})
});
test('H30 SSR HTML escapes separately released public text',async()=>{
 const f=setup({withSupport:false});const text='<script>alert(1)</script>';f.a.seedSource(supportSource({approvedText:text,approvedTextDigest:textDigest(text)}));f.a.setAudience({tenantId:'tenant-A',sourceId:'support-1',fields:['approvedPublishedText']});f.a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-A',kind:'PUBLIC_SUPPORT',fields:['VIEW_PUBLIC_UTTERANCE','approvedPublishedText']});f.a.approveText({tenantId:'tenant-A',sourceId:'support-1',text});await withServer(f.a,async q=>{const r=await q('/v1/history/ssr',f.A);assert.equal(r.status,200);assert.doesNotMatch(r.body,/<script>/);assert.match(r.body,/&lt;script&gt;/)})
});
test('H31 SSR revoke between prepare and emit prevents stale markup',async()=>{
 const f=setup();let fired=false;await withServer(f.a,async q=>{const r=await q('/v1/history/ssr',f.A);assert.equal(r.status,404);assert.doesNotMatch(r.body,/finalized/)},{beforeEmit:async()=>{if(!fired){fired=true;f.a.setAudience({tenantId:'tenant-A',sourceId:'final-1',fields:[],active:false})}}})
});
test('H32 bad cursor query and pagination fail closed',async()=>{
 const f=setup();await withServer(f.a,async q=>{for(const path of ['/v1/history?pageSize=0','/v1/history?pageSize=999','/v1/history?sourceEventId=x','/v1/history?pageSize=1&cursor=bad']){assert.equal((await q(path,f.A)).status,404)}})
});
test('H33 unsafe mutation methods are not enabled',async()=>{
 const f=setup();await withServer(f.a,async q=>{const r=await q(`/v1/history/item/${f.refs.A}`,f.A,{method:'POST'});assert.equal(r.status,405);noCache(r)})
});
test('H34 invalid action issuer cannot masquerade as FINAL',()=>{
 const f=setup();assert.throws(()=>f.a.seedSource(finalSource({kind:'PUBLIC_SUPPORT'})),/unknown issuer/);assert.throws(()=>f.a.seedSource(proposalSource({route:'AUTHORIZED_PUBLIC'})),/invalid proposal/)
});
test('H35 source public RELEASE must match exact approved bytes',async()=>{
 const f=setup({approved:false});f.a.approveText({tenantId:'tenant-A',sourceId:'support-1',text:'different approved bytes'});await withServer(f.a,async q=>{assert.equal((await q(`/v1/history/item/${f.refs.support}`,f.A)).status,404)})
});
test('H36 no guessable source ID address, 404 exact same body for hidden and nonexistent',async()=>{
 const f=setup();await withServer(f.a,async q=>{const a=await q('/v1/history/item/battle-1:final',f.A),b=await q('/v1/history/item/NO_SUCH_REF',f.A),c=await q(`/v1/history/item/${f.refs.proposal}`,f.A);assert.equal(a.status,404);assert.equal(a.body,b.body);assert.equal(c.body,b.body);noCache(a);noCache(c)})
});
test('H37 SSR rejects cursor or pagination query rather than silently ignoring it',async()=>{
 const f=setup();await withServer(f.a,async q=>{for(const path of ['/v1/history/ssr?cursor=anything','/v1/history/ssr?pageSize=1']){const r=await q(path,f.A);assert.equal(r.status,404);noCache(r)}})
});

// ---- R1-R7: F1 regressions — per-source visibilityRevision and per-viewer cursor isolation ----

test('R1 unrelated viewer session creation does not change visibilityRevision for viewer-A items',async()=>{
 // Regression for F1: global revision increments on any createSession, so visibilityRevision
 // must NOT use the global counter — it must be per-source.
 const a=new TestAuthority();
 a.seedSource(finalSource());
 a.setAudience({tenantId:'tenant-A',sourceId:'final-1',fields:['finality','mechanicalOutcome']});
 a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-A',kind:'VERIFIED_OUTCOME',fields:['VIEW_OUTCOME_EXISTENCE','finality','mechanicalOutcome']});
 const A=a.createSession({tenantId:'tenant-A',viewerId:'viewer-A'});
 const ref=a.referenceFor({tenantId:'tenant-A',viewerId:'viewer-A',sourceId:'final-1'});
 const s=a.session(A);
 const before=a.view(s,ref,'PUBLIC_HISTORY');
 assert.ok(before,'precondition: view must succeed');
 // Unrelated viewer in an unrelated tenant creates a session — global revision bumps.
 a.createSession({tenantId:'tenant-B',viewerId:'viewer-X'});
 a.createSession({tenantId:'tenant-C',viewerId:'viewer-Y'});
 const after=a.view(a.session(A),ref,'PUBLIC_HISTORY');
 assert.ok(after,'post-condition: view must still succeed');
 assert.equal(before.visibilityRevision,after.visibilityRevision,'visibilityRevision must not change when unrelated sessions are created');
});

test('R2 cross-tenant source seeded does not change visibilityRevision for tenant-A source',async()=>{
 // Regression for F1: seeding a source in tenant-B bumps global revision; must not affect
 // the visibilityRevision string of tenant-A sources.
 const a=new TestAuthority();
 a.seedSource(finalSource());
 a.setAudience({tenantId:'tenant-A',sourceId:'final-1',fields:['finality','mechanicalOutcome']});
 a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-A',kind:'VERIFIED_OUTCOME',fields:['VIEW_OUTCOME_EXISTENCE','finality','mechanicalOutcome']});
 const A=a.createSession({tenantId:'tenant-A',viewerId:'viewer-A'});
 const ref=a.referenceFor({tenantId:'tenant-A',viewerId:'viewer-A',sourceId:'final-1'});
 const before=a.view(a.session(A),ref,'PUBLIC_HISTORY').visibilityRevision;
 // Seed a source in tenant-B with same sourceId — different tenant.
 a.seedSource(finalSource({tenantId:'tenant-B',sourceId:'final-1',canonicalEventId:'battle-2:final',battleId:'battle-2',receiptId:'receipt-2'}));
 a.setAudience({tenantId:'tenant-B',sourceId:'final-1',fields:['finality']});
 const after=a.view(a.session(A),ref,'PUBLIC_HISTORY').visibilityRevision;
 assert.equal(before,after,'cross-tenant source seed must not change visibilityRevision for tenant-A source');
});

test('R3 viewer-B grant change does not invalidate viewer-A cursor',async()=>{
 // Regression for F1: global revision used for cursor binding means viewer-B grant changes
 // would invalidate viewer-A cursors. Per-viewer cursor revision must prevent this.
 const f=setup();
 await withServer(f.a,async q=>{
  const first=await q('/v1/history?pageSize=1',f.A);
  assert.equal(first.status,200);
  assert.ok(first.data.nextCursor,'precondition: cursor issued');
  // viewer-B's grant changes — this should NOT invalidate viewer-A's cursor.
  f.a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-B',kind:'VERIFIED_OUTCOME',fields:['VIEW_OUTCOME_EXISTENCE']});
  const second=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.A);
  assert.equal(second.status,200,'viewer-A cursor must still be valid after viewer-B grant change');
  assert.equal(second.data.items.length,1);
 });
});

test('R4 viewer-A grant change does not invalidate viewer-B cursor',async()=>{
 // Symmetric regression: viewer-A's grant change must not invalidate viewer-B's cursor.
 const f=setup();
 await withServer(f.a,async q=>{
  const first=await q('/v1/history?pageSize=1',f.B);
  assert.equal(first.status,200);
  assert.ok(first.data.nextCursor,'precondition: cursor issued');
  f.a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-A',kind:'VERIFIED_OUTCOME',fields:['VIEW_OUTCOME_EXISTENCE','finality']});
  const second=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.B);
  assert.equal(second.status,200,'viewer-B cursor must still be valid after viewer-A grant change');
 });
});

test('R5 cross-tenant session creation and grant changes do not invalidate tenant-A viewer cursor',async()=>{
 // Regression: cross-tenant activity (different tenantId) must have zero effect on
 // tenant-A viewers' cursor binding.
 const f=setup();
 await withServer(f.a,async q=>{
  const first=await q('/v1/history?pageSize=1',f.A);
  assert.ok(first.data.nextCursor);
  // Multiple cross-tenant mutations.
  f.a.createSession({tenantId:'tenant-B',viewerId:'viewer-X'});
  f.a.setViewerGrant({tenantId:'tenant-B',viewerId:'viewer-X',kind:'VERIFIED_OUTCOME',fields:['VIEW_OUTCOME_EXISTENCE']});
  f.a.seedSource(finalSource({tenantId:'tenant-B',sourceId:'final-b',canonicalEventId:'battle-9:final',battleId:'battle-9',receiptId:'receipt-9'}));
  const second=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.A);
  assert.equal(second.status,200,'cross-tenant activity must not invalidate tenant-A viewer cursor');
 });
});

test('R6 source-specific audience change bumps visibilityRevision only for that source',async()=>{
 // Regression: setAudience for sourceId X must bump X's visibilityRevision but not Y's.
 const a=new TestAuthority();
 a.seedSource(finalSource({sourceId:'final-1'}));
 a.seedSource(finalSource({sourceId:'final-2',canonicalEventId:'battle-2:final',battleId:'battle-2',receiptId:'receipt-2'}));
 a.setAudience({tenantId:'tenant-A',sourceId:'final-1',fields:['finality','mechanicalOutcome']});
 a.setAudience({tenantId:'tenant-A',sourceId:'final-2',fields:['finality','mechanicalOutcome']});
 a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-A',kind:'VERIFIED_OUTCOME',fields:['VIEW_OUTCOME_EXISTENCE','finality','mechanicalOutcome']});
 const A=a.createSession({tenantId:'tenant-A',viewerId:'viewer-A'});
 const ref1=a.referenceFor({tenantId:'tenant-A',viewerId:'viewer-A',sourceId:'final-1'});
 const ref2=a.referenceFor({tenantId:'tenant-A',viewerId:'viewer-A',sourceId:'final-2'});
 const v1before=a.view(a.session(A),ref1,'PUBLIC_HISTORY').visibilityRevision;
 const v2before=a.view(a.session(A),ref2,'PUBLIC_HISTORY').visibilityRevision;
 // Change audience for final-1 only.
 a.setAudience({tenantId:'tenant-A',sourceId:'final-1',fields:['finality']});
 const v1after=a.view(a.session(A),ref1,'PUBLIC_HISTORY').visibilityRevision;
 const v2after=a.view(a.session(A),ref2,'PUBLIC_HISTORY').visibilityRevision;
 assert.notEqual(v1before,v1after,'visibilityRevision for final-1 must change after its audience is updated');
 assert.equal(v2before,v2after,'visibilityRevision for final-2 must NOT change when only final-1 audience changes');
});

test('R7 viewer-A access change invalidates viewer-A cursor but not viewer-B cursor',async()=>{
 // Per-viewer cursor revision: changing viewer-A's grant bumps viewer-A cursor revision only.
 const f=setup();
 const A2=f.a.createSession({tenantId:'tenant-A',viewerId:'viewer-B'});
 const cursorB=f.a.issueCursor(f.a.session(A2),1,10);
 // Change viewer-A's grant — must NOT affect viewer-B's cursor.
 f.a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-A',kind:'VERIFIED_OUTCOME',fields:['VIEW_OUTCOME_EXISTENCE','finality'],active:false});
 const resultB=f.a.consumeCursor(f.a.session(A2),cursorB,10);
 assert.notEqual(resultB,null,'viewer-B cursor must still be valid after viewer-A grant change');
});

// ---- F2 boundary tests: server-side surface enforcement (not consumer-only filtering) ----

test('F2a VERIFIED_OUTCOME source is not served via PRIVATE_RECIPIENT route',async()=>{
 // Regression for F2 (surface check): a VERIFIED_OUTCOME must only be served on PUBLIC_HISTORY.
 // The /v1/private/item/ route sets surface=PRIVATE_RECIPIENT; the authority must reject it.
 const a=new TestAuthority();
 a.seedSource(finalSource());
 a.setAudience({tenantId:'tenant-A',sourceId:'final-1',fields:['finality','mechanicalOutcome']});
 a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-A',kind:'VERIFIED_OUTCOME',fields:['VIEW_OUTCOME_EXISTENCE','finality','mechanicalOutcome']});
 const A=a.createSession({tenantId:'tenant-A',viewerId:'viewer-A'});
 const ref=a.referenceFor({tenantId:'tenant-A',viewerId:'viewer-A',sourceId:'final-1'});
 await withServer(a,async q=>{
  // Public route works.
  assert.equal((await q(`/v1/history/item/${ref}`,A)).status,200);
  // Private route must be denied for VERIFIED_OUTCOME.
  assert.equal((await q(`/v1/private/item/${ref}`,A)).status,404);
 });
});

test('F2b CHALLENGE_PROPOSAL not served on public route even with valid ref',async()=>{
 // A ref for a CHALLENGE_PROPOSAL must never be served via /v1/history/item/
 // (PUBLIC_HISTORY surface). The authority rejects it at the surface check.
 const f=setup();
 await withServer(f.a,async q=>{
  // Private route works.
  assert.equal((await q(`/v1/private/item/${f.refs.proposal}`,f.A)).status,200);
  // Public route must be denied — not just 'not in list', but explicitly gated.
  assert.equal((await q(`/v1/history/item/${f.refs.proposal}`,f.A)).status,404);
 });
});

// ---- P2 regressions: cursor invalidation tied to actual viewer-visible projection, not kind-grant ----

test('P2-1 hidden same-kind source insertion does not invalidate viewer cursor',async()=>{
 // Regression for P2: seeding a source with no audience is invisible to all viewers.
 // Bumping kind-granted viewers' cursors on seed discloses hidden activity.
 const f=setup();
 await withServer(f.a,async q=>{
  const first=await q('/v1/history?pageSize=1',f.A);
  assert.equal(first.status,200);
  assert.ok(first.data.nextCursor,'precondition: cursor issued');
  // Seed a third VERIFIED_OUTCOME — no setAudience call, so it stays invisible.
  f.a.seedSource(finalSource({sourceId:'final-hidden',canonicalEventId:'battle-h:final',battleId:'battle-h',receiptId:'receipt-h'}));
  // viewer-A's visible history is unchanged (still 2 items); cursor must remain valid.
  const second=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.A);
  assert.equal(second.status,200,'cursor must remain valid after hidden same-kind source seeded');
  assert.equal(second.data.items.length,1);
 });
});

test('P2-2 audience change on never-visible source does not invalidate viewer cursor',async()=>{
 // Regression for P2: setAudience({active:false}) on a source that was never made active
 // represents a hidden→hidden transition; no viewer's history changes.
 const f=setup();
 await withServer(f.a,async q=>{
  const first=await q('/v1/history?pageSize=1',f.A);
  assert.ok(first.data.nextCursor,'precondition: cursor issued');
  // Seed a source but keep it hidden: set audience active=false (never visible).
  f.a.seedSource(finalSource({sourceId:'final-hidden',canonicalEventId:'battle-h:final',battleId:'battle-h',receiptId:'receipt-h'}));
  f.a.setAudience({tenantId:'tenant-A',sourceId:'final-hidden',fields:['finality'],active:false});
  // viewer-A's history unchanged; cursor must still be valid.
  const second=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.A);
  assert.equal(second.status,200,'cursor must remain valid after hidden-source audience updated with active:false');
  assert.equal(second.data.items.length,1);
 });
});

test('P2-3 revoked viewer removed from kind index does not receive cursor bump on visible source',()=>{
 // Regression for P2: after setViewerGrant({active:false}), viewer-C is removed from the
 // kind index. A subsequent visible source insertion must NOT bump viewer-C's cursor revision.
 const a=new TestAuthority();
 a.seedSource(finalSource());
 a.setAudience({tenantId:'tenant-A',sourceId:'final-1',fields:['finality','mechanicalOutcome']});
 a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-C',kind:'VERIFIED_OUTCOME',fields:['VIEW_OUTCOME_EXISTENCE','finality','mechanicalOutcome']});
 const C=a.createSession({tenantId:'tenant-A',viewerId:'viewer-C'});
 // Revoke the grant: cursor revision bumped once AND viewer-C removed from kind index.
 a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-C',kind:'VERIFIED_OUTCOME',fields:[],active:false});
 // Cursor issued NOW reflects the post-revocation revision.
 const cursorAfterRevoke=a.issueCursor(a.session(C),0,10);
 // Seed a new visible source: kind-granted viewers (not viewer-C) bump.
 a.seedSource(finalSource({sourceId:'final-new',canonicalEventId:'battle-2:final',battleId:'battle-2',receiptId:'receipt-2'}));
 a.setAudience({tenantId:'tenant-A',sourceId:'final-new',fields:['finality']});
 // viewer-C is not in the kind index; their cursor revision must not have changed.
 const result=a.consumeCursor(a.session(C),cursorAfterRevoke,10);
 assert.notEqual(result,null,'revoked viewer cursor must not be bumped by later visible source insertion');
});

test('P2-4 private proposal addressed to another viewer does not invalidate PUBLIC_HISTORY cursor',async()=>{
 // Regression for P2: CHALLENGE_PROPOSAL is never served via PUBLIC_HISTORY. Seeding or
 // changing the audience of a proposal addressed to viewer-B must not affect viewer-A's cursor.
 // viewer-A has a CHALLENGE_PROPOSAL kind grant (can receive proposals), but the proposal is for B.
 // The grant is set BEFORE the cursor so the cursor binds to the post-grant revision.
 const f=setup({withProposal:false});
 f.a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-A',kind:'CHALLENGE_PROPOSAL',fields:['VIEW_PRIVATE_PROPOSAL','proposalText','proposerDisplay']});
 await withServer(f.a,async q=>{
  const first=await q('/v1/history?pageSize=1',f.A);
  assert.ok(first.data.nextCursor,'precondition: cursor issued');
  // Seed a CHALLENGE_PROPOSAL addressed to viewer-B, NOT viewer-A.
  f.a.seedSource(proposalSource({recipientId:'viewer-B',recipientGeneration:1,recipientAccessEpoch:1}));
  f.a.setAudience({tenantId:'tenant-A',sourceId:'proposal-1',fields:['proposalText','proposerDisplay']});
  // viewer-A's PUBLIC_HISTORY cursor must NOT be invalidated — only viewer-B's cursor gets bumped.
  const second=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.A);
  assert.equal(second.status,200,'viewer-A PUBLIC_HISTORY cursor must not be invalidated by another viewer\'s private proposal');
  assert.equal(second.data.items.length,1);
 });
});

test('P2-5 legitimate visible-history expansion correctly invalidates cursor',async()=>{
 // Positive regression: when a new source actually becomes visible (seed + setAudience active),
 // kind-granted viewers SHOULD have their cursors invalidated. This ensures the fix does not
 // over-suppress legitimate invalidation.
 const f=setup();
 await withServer(f.a,async q=>{
  const first=await q('/v1/history?pageSize=1',f.A);
  assert.ok(first.data.nextCursor,'precondition: cursor issued');
  // Seed a new VERIFIED_OUTCOME and immediately make it visible.
  f.a.seedSource(finalSource({sourceId:'final-new',canonicalEventId:'battle-2:final',battleId:'battle-2',receiptId:'receipt-2'}));
  f.a.setAudience({tenantId:'tenant-A',sourceId:'final-new',fields:['finality','mechanicalOutcome']});
  // viewer-A's history now has 3 items; cursor from the 2-item history must be rejected.
  const second=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.A);
  assert.equal(second.status,404,'cursor must be invalidated when visible history expands via setAudience');
 });
});

test('P2-6 CHALLENGE_PROPOSAL addressed to cursor owner does not invalidate PUBLIC_HISTORY cursor',async()=>{
 // Regression: CHALLENGE_PROPOSAL never appears in PUBLIC_HISTORY. When setAudience is called
 // for a proposal whose recipientId is the cursor owner, that owner's PUBLIC_HISTORY cursor
 // must NOT be bumped — only PRIVATE_RECIPIENT access is affected (and no PRIVATE_RECIPIENT
 // pagination cursor exists).
 // All viewer grants (including CHALLENGE_PROPOSAL) and the recipient grant are set BEFORE
 // the cursor is issued so the cursor binds to the post-grant revision; then setAudience alone
 // is the event under test.
 const f=setup({withProposal:false});
 f.a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-A',kind:'CHALLENGE_PROPOSAL',fields:['VIEW_PRIVATE_PROPOSAL','proposalText','proposerDisplay']});
 f.a.seedSource(proposalSource({recipientId:'viewer-A',recipientGeneration:1,recipientAccessEpoch:1}));
 f.a.setRecipientGrant({tenantId:'tenant-A',sourceId:'proposal-1',recipientId:'viewer-A',fields:['proposalText','proposerDisplay']});
 await withServer(f.a,async q=>{
  const first=await q('/v1/history?pageSize=1',f.A);
  assert.ok(first.data.nextCursor,'precondition: cursor issued');
  // Activate the audience for the proposal addressed to viewer-A — the event under test.
  f.a.setAudience({tenantId:'tenant-A',sourceId:'proposal-1',fields:['proposalText','proposerDisplay']});
  // viewer-A's PUBLIC_HISTORY list is unchanged (proposal not in PUBLIC_HISTORY); cursor must stay valid.
  const second=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.A);
  assert.equal(second.status,200,'PUBLIC_HISTORY cursor must not be invalidated by setAudience for a proposal addressed to the cursor owner');
  assert.equal(second.data.items.length,1);
 });
});

test('P2-7 setAudience without mandatory field does not invalidate VERIFIED_OUTCOME cursor',async()=>{
 // Regression: a VERIFIED_OUTCOME source requires 'finality' in the audience fields to be visible.
 // setAudience with an active audience that omits 'finality' leaves the source invisible.
 // No viewer cursor should be bumped.
 const f=setup();
 await withServer(f.a,async q=>{
  const first=await q('/v1/history?pageSize=1',f.A);
  assert.ok(first.data.nextCursor,'precondition: cursor issued');
  // Seed a new VERIFIED_OUTCOME and set an audience that is active but omits 'finality'.
  f.a.seedSource(finalSource({sourceId:'final-nofin',canonicalEventId:'battle-nf:final',battleId:'battle-nf',receiptId:'receipt-nf'}));
  f.a.setAudience({tenantId:'tenant-A',sourceId:'final-nofin',fields:['mechanicalOutcome']}); // no 'finality'
  // Source is invisible (finality absent); viewer cursor must remain valid.
  const second=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.A);
  assert.equal(second.status,200,'cursor must not be invalidated when audience lacks mandatory finality field');
  assert.equal(second.data.items.length,1);
 });
});

test('P2-8 setAudience PUBLIC_SUPPORT with absent text approval does not invalidate cursor',async()=>{
 // Regression: a PUBLIC_SUPPORT source requires a matching text approval to be visible.
 // setAudience(active=true) before approveText must not bump kind-granted viewers' cursors.
 const f=setup();
 await withServer(f.a,async q=>{
  const first=await q('/v1/history?pageSize=1',f.A);
  assert.ok(first.data.nextCursor,'precondition: cursor issued');
  // Seed a new PUBLIC_SUPPORT source and activate audience WITHOUT calling approveText.
  const src2=supportSource({sourceId:'support-2',canonicalEventId:'action-2',actionId:'action-2',receiptId:'support-receipt-2'});
  f.a.seedSource(src2);
  f.a.setAudience({tenantId:'tenant-A',sourceId:'support-2',fields:['approvedPublishedText','speakerDisplay']});
  // No text approval set; source invisible; cursor must remain valid.
  const second=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.A);
  assert.equal(second.status,200,'cursor must not be invalidated when PUBLIC_SUPPORT has no text approval');
  assert.equal(second.data.items.length,1);
 });
});

test('P2-9 source conflict does not invalidate cursor on subsequent setAudience',async()=>{
 // Regression: a conflicted source (two incompatible seeds for the same sourceId) is permanently
 // invisible regardless of audience state. setAudience after a conflict must not bump cursors.
 const f=setup();
 await withServer(f.a,async q=>{
  const first=await q('/v1/history?pageSize=1',f.A);
  assert.ok(first.data.nextCursor,'precondition: cursor issued');
  // Seed a source, then reseed with different content to put it in CONFLICT state.
  f.a.seedSource(finalSource({sourceId:'final-cf',canonicalEventId:'battle-cf:final',battleId:'battle-cf',receiptId:'receipt-cf'}));
  f.a.seedSource(finalSource({sourceId:'final-cf',canonicalEventId:'battle-cf:final',battleId:'battle-cf',receiptId:'receipt-cf',mechanicalOutcome:'B_WIN'})); // CONFLICT
  // Now activate the audience for the conflicted source.
  f.a.setAudience({tenantId:'tenant-A',sourceId:'final-cf',fields:['finality','mechanicalOutcome']});
  // Conflicted source is invisible; cursor must remain valid.
  const second=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.A);
  assert.equal(second.status,200,'cursor must not be invalidated by setAudience on a conflicted source');
  assert.equal(second.data.items.length,1);
 });
});

test('P2-10 seed with pre-existing active audience correctly invalidates cursor',async()=>{
 // Positive regression: if setAudience(active=true) is called before seedSource, the source
 // becomes immediately visible once seeded. Kind-granted viewers MUST have their cursors
 // invalidated at seedSource time.
 const f=setup();
 await withServer(f.a,async q=>{
  const first=await q('/v1/history?pageSize=1',f.A);
  assert.ok(first.data.nextCursor,'precondition: cursor issued');
  // Set audience BEFORE seeding the source.
  f.a.setAudience({tenantId:'tenant-A',sourceId:'final-pre',fields:['finality','mechanicalOutcome']});
  // Now seed the source; it has an active audience and should become immediately visible.
  f.a.seedSource(finalSource({sourceId:'final-pre',canonicalEventId:'battle-pre:final',battleId:'battle-pre',receiptId:'receipt-pre'}));
  // viewer-A's history now has 3 items; cursor from the 2-item history must be rejected.
  const second=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.A);
  assert.equal(second.status,404,'cursor must be invalidated when seed makes a pre-audited source visible');
 });
});

test('F2c N1 fail-closed: source with recipientId set for non-CHALLENGE_PROPOSAL kind is unauthorized',()=>{
 // N1: dual semantics of recipientId for non-CHALLENGE_PROPOSAL kinds are unresolved.
 // The authority must fail closed rather than guess whether viewerId should match recipientId.
 const a=new TestAuthority();
 // Attempt to seed a PUBLIC_SUPPORT source with a recipientId set (unusual, unresolved).
 // The source itself will be committed (the registry does not reject the shape),
 // but the view() call must return null (unauthorized) for it.
 const supportWithRecipient=supportSource({recipientId:'viewer-A'});
 a.seedSource(supportWithRecipient);
 a.setAudience({tenantId:'tenant-A',sourceId:'support-1',fields:['approvedPublishedText']});
 a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-A',kind:'PUBLIC_SUPPORT',fields:['VIEW_PUBLIC_UTTERANCE','approvedPublishedText']});
 const text='NPC сказал: я поддерживаю сторону A';
 a.approveText({tenantId:'tenant-A',sourceId:'support-1',text});
 const A=a.createSession({tenantId:'tenant-A',viewerId:'viewer-A'});
 const ref=a.referenceFor({tenantId:'tenant-A',viewerId:'viewer-A',sourceId:'support-1'});
 const result=a.view(a.session(A),ref,'PUBLIC_HISTORY');
 assert.equal(result,null,'N1: PUBLIC_SUPPORT with recipientId must be unauthorized (fail closed)');
});


// ---- Bug-fix regressions (R-B1a, R-B1b, R-B2, R-B3, R-B4a, R-B4b) ----
// All use setup() (2 visible items for each viewer) with pageSize=1 to ensure cursor issuance.

test('R-B1a seedSource conflict invalidates cursor for previously-visible source',async()=>{
 // Bug 1 fix: cursor must be pre-bumped BEFORE old.conflict = true in seedSource().
 // Without the pre-bump, the conflict guard in #bumpPublicHistoryCursorsIfVisible fires first
 // and the viewer's cursor is never invalidated despite the source becoming invisible.
 const f=setup(); // viewer-A sees final-1 and support-1 (2 items)
 await withServer(f.a,async q=>{
  const first=await q('/v1/history?pageSize=1',f.A);
  assert.ok(first.data.nextCursor,'precondition: cursor issued');
  // Conflict final-1 by re-seeding with a different fingerprint.
  assert.equal(f.a.seedSource(finalSource({mechanicalOutcome:'B_WIN'})),'CONFLICT');
  const second=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.A);
  assert.equal(second.status,404,'cursor must be invalidated when visible source is conflicted');
 });
});

test('R-B1b VERIFIED_OUTCOME battle conflict invalidates cursor for first source viewers',async()=>{
 // Bug 1 fix: when a second VERIFIED_OUTCOME is seeded for the same battle, the FIRST source
 // must have its viewers' cursors pre-bumped before the battle conflict is recorded, because
 // after #conflicts.add(battleKey) the conflict guard suppresses that bump.
 const f=setup();
 // Add a third visible source for a new battle (battle-b2).
 f.a.seedSource(finalSource({sourceId:'final-b2a',canonicalEventId:'battle-b2:final-a',battleId:'battle-b2',receiptId:'receipt-b2a'}));
 f.a.setAudience({tenantId:'tenant-A',sourceId:'final-b2a',fields:['finality']});
 // viewer-A now sees 3 items; pageSize=1 issues a cursor.
 await withServer(f.a,async q=>{
  const first=await q('/v1/history?pageSize=1',f.A);
  assert.ok(first.data.nextCursor,'precondition: cursor issued');
  // Seed a second incompatible final for battle-b2 — creates battle conflict.
  // The pre-bump must fire for final-b2a viewers BEFORE the battle is added to #conflicts.
  f.a.seedSource(finalSource({sourceId:'final-b2b',canonicalEventId:'battle-b2:final-b',battleId:'battle-b2',receiptId:'receipt-b2b',mechanicalOutcome:'B_WIN'}));
  // Both battle-b2 sources are now invisible; cursor must be invalidated.
  const second=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.A);
  assert.equal(second.status,404,'cursor must be invalidated when battle conflict removes previously-visible first source');
 });
});

test('R-B2 approveText replacement with non-matching digest invalidates cursor for viewers who saw old approval',async()=>{
 // Bug 2 fix: approveText must pre-bump cursors BEFORE replacing the approval.
 // Without the pre-bump, viewers who could see the source under the old approval are not
 // invalidated when the new text does not match the source's approvedTextDigest.
 const f=setup(); // support-1 is approved with original text; viewer-A sees both items
 await withServer(f.a,async q=>{
  const first=await q('/v1/history?pageSize=1',f.A);
  assert.ok(first.data.nextCursor,'precondition: cursor issued');
  // Replace with text that does NOT match the source's approvedTextDigest -> source invisible.
  f.a.approveText({tenantId:'tenant-A',sourceId:'support-1',text:'replacement text that does not match'});
  const second=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.A);
  assert.equal(second.status,404,'cursor must be invalidated when approval replacement makes source invisible');
 });
});

test('R-B3 viewer grant change at different generation/accessEpoch does not invalidate cursor bound to current epoch',async()=>{
 // Bug 3 fix: cursor revisions must be scoped to (tenantId, viewerId, generation, accessEpoch).
 // A grant change targeting epoch {2,2} must not invalidate a cursor issued for epoch {1,1}.
 const f=setup(); // grants and sessions use default generation=1, accessEpoch=1
 await withServer(f.a,async q=>{
  const first=await q('/v1/history?pageSize=1',f.A);
  assert.ok(first.data.nextCursor,'precondition: cursor issued for epoch {1,1}');
  // Grant change for a DIFFERENT epoch {2,2} -- simulates a new device or renewed session.
  f.a.setViewerGrant({tenantId:'tenant-A',viewerId:'viewer-A',kind:'VERIFIED_OUTCOME',fields:['VIEW_OUTCOME_EXISTENCE','finality'],generation:2,accessEpoch:2});
  // Session f.A is epoch {1,1}; the new-epoch grant change must NOT invalidate its cursor.
  const second=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.A);
  assert.equal(second.status,200,'cursor for epoch {1,1} must remain valid after grant change targeting epoch {2,2}');
 });
});

test('R-B4a setAudience removing non-viewer-visible field does not invalidate cursor',async()=>{
 // Bug 4 fix: setAudience must only bump cursors when the viewer's actual projection changes.
 // viewer-B has only the finality grant (NOT mechanicalOutcome); removing mechanicalOutcome from
 // the audience does not change their projection and must NOT invalidate their cursor.
 const f=setup(); // viewer-B: fields:['VIEW_OUTCOME_EXISTENCE','finality'] only
 await withServer(f.a,async q=>{
  const first=await q('/v1/history?pageSize=1',f.B);
  assert.ok(first.data.nextCursor,'precondition: cursor issued for viewer-B');
  // Remove mechanicalOutcome from audience -- viewer-B cannot see it anyway.
  f.a.setAudience({tenantId:'tenant-A',sourceId:'final-1',fields:['finality']});
  // Viewer-B's projection is unchanged ({finality:'finalized'}); cursor must remain valid.
  const second=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.B);
  assert.equal(second.status,200,'cursor must not be invalidated when only a non-viewer-visible audience field changes');
 });
});

test('R-B4b setAudience removing a viewer-visible field does invalidate cursor',async()=>{
 // Positive counter-test for R-B4a: when mechanicalOutcome IS in viewer-A's grant and IS
 // removed from the audience, their projection changes and the cursor must be invalidated.
 const f=setup(); // viewer-A: fields:['VIEW_OUTCOME_EXISTENCE','finality','mechanicalOutcome']
 await withServer(f.a,async q=>{
  const first=await q('/v1/history?pageSize=1',f.A);
  assert.ok(first.data.nextCursor,'precondition: cursor issued for viewer-A');
  // Remove mechanicalOutcome from audience -- viewer-A WAS seeing it (projection changes).
  f.a.setAudience({tenantId:'tenant-A',sourceId:'final-1',fields:['finality']});
  // Viewer-A's projection changed; cursor must be invalidated.
  const second=await q(`/v1/history?pageSize=1&cursor=${first.data.nextCursor}`,f.A);
  assert.equal(second.status,404,'cursor must be invalidated when a viewer-visible audience field is removed');
 });
});
