import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {createOrdinaryProfileAdmissionDraft} from '../src/ordinary-progress/ordinary-profile-admission-draft.mjs';
import {createOrdinaryPublicChatDraft} from '../src/ordinary-progress/ordinary-public-chat-draft.mjs';
import {createOrdinaryPrivateChatDraft} from '../src/ordinary-progress/ordinary-private-chat-draft.mjs';
import {createOrdinaryMessageRevisionDraft} from '../src/ordinary-progress/ordinary-message-revision-draft.mjs';
import {insertFictionalProfileSession,signedProfileFixtureRequest} from './fixtures/ordinary-progress/ordinary-profile-signing-fixture.mjs';
import {validateMessageAcknowledgement} from '../../messaging-server/src/message-contract.mjs';

const origin='https://ordinary-revision.example',now=Date.now(),settings={maxClockSkewMs:60000,maxBodyBytes:16384};
const useD1=process.env.ORDINARY_MESSAGE_REVISION_WORKERD==='1';
const sql=useD1?null:new DatabaseSync(':memory:');
let platform=null,tmp=null,db;
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const files=[...readdirSync(new URL('../migrations/',import.meta.url)).sort().map(name=>'../migrations/'+name),'../production/identity-session-schema.sql',...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-message-operation-draft.sql','ordinary-public-chat-draft.sql','ordinary-private-chat-draft.sql','ordinary-message-revision-draft.sql'].map(name=>'./fixtures/ordinary-progress/'+name)];
if(useD1){
 const {getPlatformProxy}=await import('wrangler');
 tmp=mkdtempSync(join(tmpdir(),'ordinary-revision-d1-'));
 const configPath=join(tmp,'wrangler.json');
 writeFileSync(join(tmp,'fixture.mjs'),'export default {fetch(){return new Response("disposable ordinary public chat")}};');
 writeFileSync(configPath,JSON.stringify({name:'ordinary-revision-fixture',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-revision',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
 platform=await getPlatformProxy({configPath,persist:false});db=platform.env.DB;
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
 const identity=tag=>insertFictionalProfileSession(db,{personId:'fictional_edit_'+tag,tag:'edit_'+tag,now,origin});
 const a=await identity('alpha'),b=await identity('bravo'),c=await identity('charlie'),pilot=await identity('pilot');
 const owners=new Map([a,b,c].map((i,n)=>[i.personId,{personId:i.personId,role:'citizen',displayName:['Альфа','Браво','Чарли'][n]}]));
 const args={db,expectedDestinationOrigin:origin,approvedSettings:settings,now:()=>now,resolveOrdinaryAdmission:id=>owners.get(id)};
 const admission=createOrdinaryProfileAdmissionDraft(args),rev=createOrdinaryMessageRevisionDraft(args),pub=createOrdinaryPublicChatDraft({...args,revisionReads:true}),dm=createOrdinaryPrivateChatDraft({...args,revisionReads:true});
 for(const [i,n] of [[a,1],[b,2],[c,3]])assert.equal((await admission.enter(await signedProfileFixtureRequest(i,{n,now,origin}))).status,200);
 const request=(i,n,method,path,body)=>signedProfileFixtureRequest(i,{n,now,origin,method,path,body:body===undefined?'':JSON.stringify(body)});
 const pubPath='/v1/ordinary/public-messages',dmPath='/v1/ordinary/private-messages';
 const initialPublic='Исходный текст',privateSentinel='ЛИЧНЫЙ_ИСХОДНИК';
 const publicAck=await pub(await request(a,4,'POST',pubPath,{type:'message.create',clientOperationId:'ordinary_edit_public_create',content:{text:initialPublic}}));assert.equal(publicAck.status,200);const pm=(await publicAck.json()).message;
 const privateAck=await dm(await request(a,5,'POST',dmPath,{type:'message.create',clientOperationId:'ordinary_edit_private_create',recipientActorId:'ordinary-network-'+b.personId,content:{text:privateSentinel}}));assert.equal(privateAck.status,200);const dm0=(await privateAck.json()).message;
 const path=id=>'/v1/ordinary/messages/'+id;
 const edit=(i,n,id,key,expectedRevision,text)=>request(i,n,'PATCH',path(id),{clientOperationId:key,expectedRevision,content:{text}}).then(rev);
 const remove=(i,n,id,key,expectedRevision)=>request(i,n,'DELETE',path(id),{clientOperationId:key,expectedRevision}).then(rev);
 const history=(i,n,id)=>request(i,n,'GET',path(id)+'/history').then(rev);
 const publicList=(i,n)=>request(i,n,'GET',pubPath+'?after=0').then(pub);
 const privateList=(i,n)=>request(i,n,'GET',dmPath+'?after=0').then(dm);
 assert.equal((await edit(b,6,pm.messageId,'ordinary_edit_other_author',1,'Подмена')).status,404);
 assert.equal((await edit(pilot,7,pm.messageId,'ordinary_edit_pilot_0001',1,'Подмена')).status,401);
 const first=await edit(a,8,pm.messageId,'ordinary_edit_public_0001',1,'Изменено публично');assert.equal(first.status,200,await first.clone().text());const receipt=await first.json();assert.equal(receipt.revision,2);
 const same=await edit(a,9,pm.messageId,'ordinary_edit_public_0001',1,'Изменено публично');assert.equal(same.status,200);assert.deepEqual(await same.json(),receipt);
 assert.equal((await edit(a,10,pm.messageId,'ordinary_edit_public_0002',1,'Устарело')).status,409);
 assert.equal((await edit(a,11,pm.messageId,'ordinary_edit_public_0001',1,'Иное')).status,409);
 const pubHistory=await (await history(b,12,pm.messageId)).json();assert.deepEqual(pubHistory.versions.map(r=>r.text),[initialPublic,'Изменено публично']);
 const revised=(await (await publicList(c,13)).json()).messages[0];assert.equal(revised.messageId,pm.messageId);assert.equal(revised.revision,2);assert.equal(revised.content.text,'Изменено публично');
 const privateEdited=await edit(a,14,dm0.messageId,'ordinary_edit_private_0001',1,'Личное исправлено');assert.equal(privateEdited.status,200);
 // Deliberately reuse only fictional server IDs across scopes, including
 // SQLite's outer conflict policies which can override a nested INSERT's
 // unique index policy. All four authoritative tables must stay unchanged.
 const identitySnapshot=async()=>Object.fromEntries(await Promise.all(['ordinary_draft_public_messages','ordinary_draft_private_messages','ordinary_draft_message_operation','ordinary_draft_message_revision'].map(async table=>[table,(await db.prepare('SELECT * FROM '+table+' ORDER BY '+(table==='ordinary_draft_message_operation'?'author_actor_id,client_operation_id':table==='ordinary_draft_message_revision'?'message_id,revision':'sequence')).all()).results])));
 const scopedBefore=await identitySnapshot();
 for(const policy of ['', 'OR IGNORE', 'OR REPLACE']){
  const suffix=policy.replaceAll(' ','_')||'plain';
  await assert.rejects(async()=>await db.prepare(`INSERT ${policy} INTO ordinary_draft_private_messages(message_id,conversation_id,pair_lo,pair_hi,author_actor_id,author_display_name,recipient_actor_id,recipient_display_name,client_operation_id,canonical_operation,text,created_at_server)
   SELECT ?,conversation_id,pair_lo,pair_hi,author_actor_id,author_display_name,recipient_actor_id,recipient_display_name,?,'{}','PRIVATE_COLLISION_SENTINEL',created_at_server FROM ordinary_draft_private_messages WHERE message_id=?`).bind(pm.messageId,'cross_scope_private_'+suffix,dm0.messageId).run(),/ORDINARY_MESSAGE_OPERATION_IDENTITY_IMMUTABLE/,'duplicate public ID must abort private insertion '+suffix);
  assert.deepEqual(await identitySnapshot(),scopedBefore);
  await assert.rejects(async()=>await db.prepare(`INSERT ${policy} INTO ordinary_draft_public_messages(message_id,author_actor_id,author_display_name,client_operation_id,canonical_operation,text,created_at_server)
   SELECT ?,author_actor_id,author_display_name,?,'{}','PUBLIC_COLLISION_SENTINEL',created_at_server FROM ordinary_draft_public_messages WHERE message_id=?`).bind(dm0.messageId,'cross_scope_public_'+suffix,pm.messageId).run(),/ORDINARY_MESSAGE_OPERATION_IDENTITY_IMMUTABLE/,'duplicate private ID must abort public insertion '+suffix);
  assert.deepEqual(await identitySnapshot(),scopedBefore);
  await assert.rejects(async()=>await db.prepare(`INSERT ${policy} INTO ordinary_draft_message_operation(author_actor_id,client_operation_id,kind,entity_id)
   SELECT author_actor_id,client_operation_id,kind,? FROM ordinary_draft_message_operation WHERE kind='public.create' AND entity_id=?`).bind(crypto.randomUUID(),pm.messageId).run(),/ORDINARY_MESSAGE_OPERATION_IDENTITY_IMMUTABLE/,'existing receipt cannot be replaced by another ID '+suffix);
  assert.deepEqual(await identitySnapshot(),scopedBefore);
 }
 const sameOriginal=await (await history(c,46,pm.messageId)).json();assert.deepEqual(sameOriginal.versions.map(r=>r.text),[initialPublic,'Изменено публично']);
 const hiddenOriginal=await history(c,47,dm0.messageId);assert.equal(hiddenOriginal.status,404);
 assert.deepEqual((await (await history(b,48,dm0.messageId)).json()).versions.map(r=>r.text),[privateSentinel,'Личное исправлено']);
 console.log(useD1?'ORDINARY_GLOBAL_MESSAGE_ID_CONFLICT_D1_PASS':'ORDINARY_GLOBAL_MESSAGE_ID_CONFLICT_SQLITE_PASS');
 const pDelta=await (await pub(await request(b,40,'GET',pubPath+'?after=1&revisionAfter=0'))).json();
 assert.deepEqual(pDelta.messages,[]);assert.equal(pDelta.changes.length,1);assert.equal(pDelta.changes[0].messageId,pm.messageId);assert.equal(pDelta.changes[0].revision,2);assert.equal(pDelta.nextRevisionAfter,1);
 const dDelta=await (await dm(await request(b,41,'GET',dmPath+'?after=1&revisionAfter=0'))).json();
 assert.deepEqual(dDelta.messages,[]);assert.equal(dDelta.changes.length,1);assert.equal(dDelta.changes[0].messageId,dm0.messageId);assert.equal(dDelta.nextRevisionAfter,1);
 const noDelta=await (await dm(await request(c,42,'GET',dmPath+'?after=0&revisionAfter=0'))).json();assert.deepEqual(noDelta.changes,[]);assert.equal(noDelta.nextRevisionAfter,0);
 const denied=await history(c,15,dm0.messageId),missing=await history(c,16,crypto.randomUUID());assert.equal(denied.status,404);assert.equal(missing.status,404);assert.deepEqual(await denied.json(),await missing.json());
 assert.deepEqual((await (await history(b,17,dm0.messageId)).json()).versions.map(r=>r.text),[privateSentinel,'Личное исправлено']);
 const updated=(await (await privateList(b,18)).json()).messages[0];assert.equal(updated.messageId,dm0.messageId);assert.equal(updated.content.text,'Личное исправлено');
 assert.deepEqual((await (await privateList(c,19)).json()).messages,[]);
 const del=await remove(a,20,pm.messageId,'ordinary_delete_public_0001',2);assert.equal(del.status,200,await del.clone().text());const d=await del.json();assert.equal(d.revision,3);assert.equal(d.state,'deleted');
 const delRetry=await remove(a,21,pm.messageId,'ordinary_delete_public_0001',2);assert.equal(delRetry.status,200);assert.deepEqual(await delRetry.json(),d);
 const tombstone=(await (await publicList(b,22)).json()).messages[0];assert.equal(tombstone.messageId,pm.messageId);assert.equal(tombstone.state,'deleted');assert.equal(tombstone.content,null);assert.equal(tombstone.revision,3);
 assert.deepEqual(await (await history(b,23,pm.messageId)).json(),{messageId:pm.messageId,revision:3,state:'deleted',versions:[]});
 const pTomb=await (await pub(await request(b,43,'GET',pubPath+'?after=1&revisionAfter=1'))).json();assert.deepEqual(pTomb.messages,[]);assert.equal(pTomb.changes[0].state,'deleted');assert.equal(pTomb.changes[0].content,null);assert.equal(pTomb.nextRevisionAfter,2);
 assert.equal((await edit(a,24,pm.messageId,'ordinary_edit_deleted_0001',3,'Воскресить')).status,409);
 assert.equal((await db.prepare('SELECT text FROM ordinary_draft_public_messages WHERE message_id=?').bind(pm.messageId).first()).text,initialPublic);
 assert.equal((await remove(b,25,dm0.messageId,'ordinary_delete_other_0001',2)).status,404);
 assert.equal((await edit(a,26,dm0.messageId,'ordinary_edit_public_create',2,'Чужой ключ')).status,409);
 const privateDeleted=await remove(a,27,dm0.messageId,'ordinary_delete_private_0001',2);assert.equal(privateDeleted.status,200);assert.equal((await privateDeleted.json()).state,'deleted');
 const privateTombstone=(await (await privateList(b,28)).json()).messages[0];assert.equal(privateTombstone.messageId,dm0.messageId);assert.equal(privateTombstone.state,'deleted');assert.equal(privateTombstone.content,null);
 assert.deepEqual(await (await history(b,29,dm0.messageId)).json(),{messageId:dm0.messageId,revision:3,state:'deleted',versions:[]});
 const dTomb=await (await dm(await request(b,44,'GET',dmPath+'?after=1&revisionAfter=1'))).json();assert.deepEqual(dTomb.messages,[]);assert.equal(dTomb.changes[0].state,'deleted');assert.equal(dTomb.changes[0].content,null);assert.equal(dTomb.nextRevisionAfter,2);
 const noTomb=await (await dm(await request(c,45,'GET',dmPath+'?after=0&revisionAfter=0'))).json();assert.deepEqual(noTomb.changes,[]);assert.equal(noTomb.nextRevisionAfter,0);
 assert.deepEqual((await (await privateList(c,30)).json()).messages,[]);
 assert.equal((await db.prepare('SELECT text FROM ordinary_draft_private_messages WHERE message_id=?').bind(dm0.messageId).first()).text,privateSentinel);
 const reuse=await pub(await request(a,31,'POST',pubPath,{type:'message.create',clientOperationId:'ordinary_edit_public_0001',content:{text:'Смена операции'}}));assert.equal(reuse.status,403);
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_message_revision').first()).n,4);
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_message_operation').first()).n,6);
 console.log(useD1?'ORDINARY_MESSAGE_REVISION_SIGNED_D1_PASS':'ORDINARY_MESSAGE_REVISION_SIGNED_SQLITE_PASS');
}finally{try{if(platform)await platform.dispose();}finally{if(tmp)rmSync(tmp,{recursive:true,force:true});if(sql)sql.close();}}
