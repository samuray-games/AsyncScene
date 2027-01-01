import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {createOrdinaryProfileAdmissionDraft} from '../src/ordinary-progress/ordinary-profile-admission-draft.mjs';
import {createOrdinaryPublicChatDraft} from '../src/ordinary-progress/ordinary-public-chat-draft.mjs';
import {insertFictionalProfileSession,signedProfileFixtureRequest} from './fixtures/ordinary-progress/ordinary-profile-signing-fixture.mjs';
import {validateMessageAcknowledgement} from '../../messaging-server/src/message-contract.mjs';

const origin='https://ordinary-chat.example',now=Date.now(),settings={maxClockSkewMs:60000,maxBodyBytes:16384};
const useD1=process.env.ORDINARY_PUBLIC_CHAT_WORKERD==='1';
const revokeReopen=process.env.ORDINARY_PUBLIC_REVOKE_REOPEN==='1';if(revokeReopen)assert.ok(useD1);
const sql=useD1?null:new DatabaseSync(':memory:');
let platform=null,tmp=null,db,reopenPlatform=null;
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const files=[...readdirSync(new URL('../migrations/',import.meta.url)).sort().map(name=>'../migrations/'+name),'../production/identity-session-schema.sql',...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-message-operation-draft.sql','ordinary-public-chat-draft.sql'].map(name=>'./fixtures/ordinary-progress/'+name)];
if(useD1){
 const {getPlatformProxy}=await import('wrangler');
 tmp=mkdtempSync(join(tmpdir(),'ordinary-public-chat-d1-'));
 const configPath=join(tmp,'wrangler.json');
 writeFileSync(join(tmp,'fixture.mjs'),'export default {fetch(){return new Response("disposable ordinary public chat")}};');
 writeFileSync(configPath,JSON.stringify({name:'ordinary-public-chat-fixture',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-public-chat',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
 reopenPlatform=()=>getPlatformProxy({configPath,persist:revokeReopen?{path:join(tmp,'persisted-d1')}:false,remoteBindings:false});
 platform=await reopenPlatform();db=platform.env.DB;
 for(const file of files){
  const statements=JSON.parse(execFileSync('python3',['-c',`import sys,sqlite3,json
buffer=''; out=[]
for line in sys.stdin:
 for char in line:
  buffer+=char
  if char==';' and sqlite3.complete_statement(buffer):
   out.append(buffer);buffer=''
if buffer.strip() and not all(x.strip().startswith('--') or not x.strip() for x in buffer.splitlines()):raise ValueError("incomplete SQL")
print(json.dumps(out))
`],{input:read(file),encoding:'utf8'}));
  for(const statement of statements){
   const effective=statement.replace(/^\s*(?:--[^\n]*\n\s*)*/,'').trim();
   if(/^PRAGMA foreign_keys\s*=\s*ON\s*;$/i.test(effective))continue;
   await db.prepare(statement).run();
  }
 }
}else{
 sql.exec('PRAGMA foreign_keys=ON');
 for(const file of files)sql.exec(read(file));
 const bind=(s,args=[])=>({s,args,bind(...v){return bind(s,v)},run(){const r=sql.prepare(s).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},first(){return sql.prepare(s).get(...args)??null},all(){return {success:true,results:sql.prepare(s).all(...args)}}});
 db={prepare(s){return bind(s)},async batch(stmts){sql.exec('BEGIN IMMEDIATE');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.s)?s.all():s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
}
try{
 const identity=tag=>insertFictionalProfileSession(db,{personId:'fictional_chat_'+tag,tag:'chat_'+tag,now,origin});
 const a=await identity('alpha'),b=await identity('bravo'),pilot=await identity('pilot'),unadmitted=await identity('unadmitted');
 const owners=new Map([a,b,unadmitted].map((i,n)=>[i.personId,{personId:i.personId,role:'citizen',displayName:['Альфа','Браво','Третий'][n]}]));
 const args={db,expectedDestinationOrigin:origin,approvedSettings:settings,now:()=>now,resolveOrdinaryAdmission:id=>owners.get(id)};
 const admission=createOrdinaryProfileAdmissionDraft(args);let chat=createOrdinaryPublicChatDraft(args);
 for(const [i,n] of [[a,1],[b,2]])assert.equal((await admission.enter(await signedProfileFixtureRequest(i,{n,now,origin}))).status,200);
 const path='/v1/ordinary/public-messages',operation='ordinary_public_alpha_0001';
 const content=(text,key=operation)=>({type:'message.create',clientOperationId:key,content:{text}});
 const send=async(i,n,body)=>chat(await signedProfileFixtureRequest(i,{n,now,origin,path,body:JSON.stringify(body)}));
 const list=async(i,n,after=0)=>chat(await signedProfileFixtureRequest(i,{n,now,origin,method:'GET',path:path+'?after='+after}));
 const count=async()=>(await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_public_messages').first()).n;
 assert.equal((await send(pilot,3,content('Не должно быть в чате'))).status,403);
 assert.equal((await send(unadmitted,3,content('Не допущен'))).status,403);
 assert.equal((await list(pilot,4)).status,401);assert.equal((await list(unadmitted,4)).status,401);
 assert.equal((await send(a,5,{...content('Подделка'),authorActorId:b.personId})).status,400);
 assert.equal(await count(),0);
 const msg='Привет, площадь!';
 const firstEnvelope=await signedProfileFixtureRequest(a,{n:6,now,origin,path,body:JSON.stringify(content(msg))});
 const first=await chat(firstEnvelope.clone());assert.equal(first.status,200,await first.clone().text());const ack=await first.json();
 assert.ok(validateMessageAcknowledgement(ack).ok);
 assert.equal(ack.message.authorActorId,'ordinary-network-'+a.personId);assert.equal(ack.message.authorDisplayName,'Альфа');
 assert.equal(ack.message.conversationId,'public-main');assert.equal(ack.message.content.text,msg);
 // Replay the exact accepted signature, body and nonce, not a fresh envelope.
 const readRows=async(statement)=>(await db.prepare(statement).all()).results.map(row=>({...row}));
 const publicEntities=async()=>({messages:await readRows('SELECT * FROM ordinary_draft_public_messages ORDER BY sequence'),operations:await readRows('SELECT * FROM ordinary_draft_message_operation ORDER BY author_actor_id,client_operation_id')});
 const consumedRows=()=>readRows('SELECT * FROM gameplay_identity_consumed_nonces ORDER BY session_id,nonce');
 const guardRows=()=>readRows('SELECT * FROM gameplay_identity_effect_batch_guards ORDER BY session_id,nonce');
 const acceptedEntities=await publicEntities(),acceptedNonces=await consumedRows(),acceptedGuards=await guardRows();
 assert.equal(acceptedEntities.messages.length,1);assert.equal(acceptedEntities.messages[0].message_id,ack.message.messageId);
 assert.equal(acceptedEntities.operations.length,1);assert.equal(acceptedEntities.operations[0].entity_id,ack.message.messageId);assert.equal(acceptedEntities.operations[0].kind,'public.create');
 assert.equal(acceptedNonces.filter(row=>row.session_id===firstEnvelope.headers.get('Session-Id')&&row.nonce===firstEnvelope.headers.get('Signature-Nonce')).length,1);
 const sameEnvelope=await chat(firstEnvelope);assert.equal(sameEnvelope.status,403,await sameEnvelope.clone().text());assert.deepEqual(await sameEnvelope.json(),{error:'MESSAGE_REJECTED'});
 assert.deepEqual(await publicEntities(),acceptedEntities);assert.deepEqual(await consumedRows(),acceptedNonces);assert.deepEqual(await guardRows(),acceptedGuards);
 const repeated=await send(a,7,content(msg));assert.equal(repeated.status,200);assert.deepEqual(await repeated.json(),ack);
 assert.deepEqual(await publicEntities(),acceptedEntities);assert.equal((await consumedRows()).length,acceptedNonces.length+1);assert.deepEqual(await guardRows(),acceptedGuards);
 assert.notEqual((await send(a,7,content(msg))).status,200);
 assert.equal((await send(a,8,content('Иное содержимое'))).status,403);assert.equal(await count(),1);
 const both=await Promise.all([list(a,9),list(b,10)]);
 for(const r of both){assert.equal(r.status,200);const v=await r.json();assert.deepEqual(v.messages,[ack.message]);assert.ok(v.nextAfter>0);assert.equal(v.hasMore,false);}
 const c2=await send(b,11,content('Всем привет!'));assert.equal(c2.status,200);const ack2=await c2.json();assert.notEqual(ack2.message.messageId,ack.message.messageId);assert.equal(ack2.message.authorDisplayName,'Браво');
 const cursor=(await (await list(a,12)).json()).nextAfter;
 const freshHandler=createOrdinaryPublicChatDraft(args);const again=await freshHandler(await signedProfileFixtureRequest(a,{n:13,now,origin,method:'GET',path:path+'?after=0'}));assert.equal(again.status,200);assert.deepEqual((await again.json()).messages,[ack.message,ack2.message]);
 const later=await list(b,14,cursor);assert.equal(later.status,200);assert.deepEqual((await later.json()).messages,[]);
 for(let i=0;i<50;i++){
  const sent=await send(a,100+i,content('Сообщение '+i,'ordinary_public_page_'+String(i).padStart(4,'0')));
  assert.equal(sent.status,200);
 }
 const page1=await (await list(b,200)).json();assert.equal(page1.messages.length,50);assert.equal(page1.hasMore,true);
 const page2=await (await list(b,201,page1.nextAfter)).json();assert.equal(page2.messages.length,2);assert.equal(page2.hasMore,false);
 assert.equal(new Set([...page1.messages,...page2.messages].map(x=>x.messageId)).size,52);
 if(revokeReopen){
  // One current admitted session is revoked in the native disposable store;
  // after an actual platform close/reopen the same still-unexpired signed
  // protected write must fail, not merely be rejected by a removed mock owner.
  const session=async()=>db.prepare('SELECT * FROM gameplay_identity_sessions WHERE session_id=?').bind(a.sessionId).first();
  const active=await session();assert.ok(active.expires_at_ms>now&&active.revoked_at_ms===null);assert.ok(owners.has(a.personId));
  const positive=await list(a,202);assert.equal(positive.status,200);
  const attempted=await signedProfileFixtureRequest(a,{n:203,now,origin,path,body:JSON.stringify(content('Fictional revoked write','ordinary_public_revoked_reopen_1'))});
  const image=async()=>{const names=(await db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND substr(name,1,7)<>'sqlite_' AND substr(name,1,4)<>'_cf_' ORDER BY name").all()).results;const out=[];for(const {name} of names){assert.match(name,/^[a-zA-Z0-9_]+$/);out.push([name,(await db.prepare('SELECT * FROM "'+name+'"').all()).results.map(x=>JSON.stringify(x)).sort()]);}return out;};
  const beforeRevoke=await image();
  const revoked=await db.prepare('UPDATE gameplay_identity_sessions SET revoked_at_ms=? WHERE session_id=? AND revoked_at_ms IS NULL').bind(now,a.sessionId).run();assert.equal(revoked.meta.changes,1);
  const revokedSession=await session();assert.deepEqual(revokedSession,{...active,revoked_at_ms:now});
  const afterRevoke=await image();assert.deepEqual(afterRevoke.filter((x,i)=>JSON.stringify(x)!==JSON.stringify(beforeRevoke[i])).map(x=>x[0]),['gameplay_identity_sessions']);
  await platform.dispose();platform=null;platform=await reopenPlatform();db=platform.env.DB;
  chat=createOrdinaryPublicChatDraft({...args,db});
  assert.deepEqual(await session(),revokedSession);assert.ok(revokedSession.expires_at_ms>now&&owners.has(a.personId));assert.deepEqual(await image(),afterRevoke);
  const refused=await chat(attempted.clone());assert.equal(refused.status,403);assert.deepEqual(await refused.json(),{error:'MESSAGE_REJECTED'});
  assert.deepEqual(await image(),afterRevoke);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_message_operation WHERE client_operation_id=?').bind('ordinary_public_revoked_reopen_1').first()).n,0);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_identity_consumed_nonces WHERE session_id=? AND nonce=?').bind(a.sessionId,attempted.headers.get('signature-nonce')).first()).n,0);
  const other=await list(b,204);assert.equal(other.status,200);assert.deepEqual((await other.json()).messages,page1.messages);assert.deepEqual(await image(),afterRevoke);
  assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
  console.log('ORDINARY_UNEXPIRED_REVOKE_REOPEN_WRITE_D1_PASS');
 }
 owners.delete(b.personId);assert.equal((await list(b,15)).status,401);assert.equal((await send(b,16,content('Не должно дойти','ordinary_public_revoked_1'))).status,403);
 assert.equal(await count(),52);
 console.log(useD1?'ORDINARY_PUBLIC_CHAT_SAME_ENVELOPE_D1_PASS':'ORDINARY_PUBLIC_CHAT_SAME_ENVELOPE_SQLITE_PASS');
 console.log(useD1?'ORDINARY_PUBLIC_CHAT_SIGNED_D1_PASS':'ORDINARY_PUBLIC_CHAT_SIGNED_SQLITE_PASS');
}finally{try{if(platform)await platform.dispose();}finally{if(tmp)rmSync(tmp,{recursive:true,force:true});if(sql)sql.close();}}
