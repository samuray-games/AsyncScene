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
import {createOrdinaryMessageMoveDraft} from '../src/ordinary-progress/ordinary-message-move-draft.mjs';
import {insertFictionalProfileSession,signedProfileFixtureRequest} from './fixtures/ordinary-progress/ordinary-profile-signing-fixture.mjs';
import {validateMessageAcknowledgement} from '../../messaging-server/src/message-contract.mjs';

const origin='https://ordinary-move.example',now=Date.now(),settings={maxClockSkewMs:60000,maxBodyBytes:16384};
const useD1=process.env.ORDINARY_MESSAGE_MOVE_WORKERD==='1';
const sql=useD1?null:new DatabaseSync(':memory:');
let platform=null,tmp=null,db;
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const files=[...readdirSync(new URL('../migrations/',import.meta.url)).sort().map(name=>'../migrations/'+name),'../production/identity-session-schema.sql',...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-message-operation-draft.sql','ordinary-public-chat-draft.sql','ordinary-private-chat-draft.sql','ordinary-message-revision-draft.sql','ordinary-message-move-draft.sql'].map(name=>'./fixtures/ordinary-progress/'+name)];
if(useD1){
 const {getPlatformProxy}=await import('wrangler');
 tmp=mkdtempSync(join(tmpdir(),'ordinary-move-d1-'));
 const configPath=join(tmp,'wrangler.json');
 writeFileSync(join(tmp,'fixture.mjs'),'export default {fetch(){return new Response("disposable ordinary public chat")}};');
 writeFileSync(configPath,JSON.stringify({name:'ordinary-move-fixture',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-move',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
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
 const identity=tag=>insertFictionalProfileSession(db,{personId:'fictional_move_'+tag,tag:'move_'+tag,now,origin});
 const a=await identity('alpha'),b=await identity('bravo'),c=await identity('charlie'),pilot=await identity('pilot');
 const owners=new Map([a,b,c].map((i,n)=>[i.personId,{personId:i.personId,role:'citizen',displayName:['Альфа','Браво','Чарли'][n]}]));
 const args={db,expectedDestinationOrigin:origin,approvedSettings:settings,now:()=>now,resolveOrdinaryAdmission:id=>owners.get(id)};
 const admission=createOrdinaryProfileAdmissionDraft(args),rev=createOrdinaryMessageRevisionDraft(args),move=createOrdinaryMessageMoveDraft(args),pub=createOrdinaryPublicChatDraft({...args,revisionReads:true}),dm=createOrdinaryPrivateChatDraft({...args,revisionReads:true});
 for(const [i,n] of [[a,1],[b,2],[c,3]])assert.equal((await admission.enter(await signedProfileFixtureRequest(i,{n,now,origin}))).status,200);
 const request=(i,n,method,path,body)=>signedProfileFixtureRequest(i,{n,now,origin,method,path,body:body===undefined?'':JSON.stringify(body)});
 const pubPath='/v1/ordinary/public-messages',dmPath='/v1/ordinary/private-messages',actor=i=>'ordinary-network-'+i.personId;
 const initialPublic='Первый текст',currentText='Изменённый текст для переноса';
 const publicAck=await pub(await request(a,4,'POST',pubPath,{type:'message.create',clientOperationId:'ordinary_move_create_0001',content:{text:initialPublic}}));assert.equal(publicAck.status,200);const original=(await publicAck.json()).message;
 const path='/v1/ordinary/messages/'+original.messageId;
 assert.equal((await rev(await request(a,5,'PATCH',path,{clientOperationId:'ordinary_move_edit_0001',expectedRevision:1,content:{text:currentText}}))).status,200);
 const doMove=(i,n,recipient,key='ordinary_move_actual_0001',expectedRevision=2)=>request(i,n,'POST',path+'/move-to-dm',{clientOperationId:key,expectedRevision,recipientActorId:actor(recipient)}).then(move);
 const publicList=(i,n)=>request(i,n,'GET',pubPath+'?after=0').then(pub);
 const privateList=(i,n)=>request(i,n,'GET',dmPath+'?after=0').then(dm);
 const count=async table=>(await db.prepare('SELECT COUNT(*) AS n FROM '+table).first()).n;
 assert.equal((await doMove(b,6,a,'ordinary_move_other_0001')).status,404);
 assert.equal((await doMove(a,7,pilot,'ordinary_move_pilot_0001')).status,403);
 assert.equal((await doMove(a,8,b,'ordinary_move_stale_0001',1)).status,409);
 await db.prepare('INSERT INTO ordinary_draft_dm_blocks VALUES (?,?)').bind(actor(b),actor(a)).run();
 assert.equal((await doMove(a,9,b,'ordinary_move_block_0001')).status,403);
 assert.equal(await count('ordinary_draft_private_messages'),0);assert.equal(await count('ordinary_draft_message_move'),0);
 assert.equal((await (await publicList(c,10)).json()).messages[0].content.text,currentText);
 await db.prepare('DELETE FROM ordinary_draft_dm_blocks WHERE blocker_actor_id=? AND blocked_actor_id=?').bind(actor(b),actor(a)).run();
 // Test-only failure after the private insert and before the public tombstone.
 const operationsBefore=await count('ordinary_draft_message_operation');
 await db.prepare(`CREATE TRIGGER fixture_move_fail_after_private BEFORE INSERT ON ordinary_draft_message_revision
 WHEN NEW.action='delete' AND EXISTS(SELECT 1 FROM ordinary_draft_private_messages)
 BEGIN SELECT RAISE(ABORT,'FIXTURE_SECOND_EFFECT_FAILURE'); END;`).run();
 const failedMove=await doMove(a,100,b);assert.equal(failedMove.status,403);
 assert.equal(await count('ordinary_draft_private_messages'),0);
 assert.equal(await count('ordinary_draft_message_move'),0);
 assert.equal(await count('ordinary_draft_message_operation'),operationsBefore);
 assert.equal(await count('ordinary_draft_message_revision'),1);
 const afterFailure=(await (await publicList(c,101)).json()).messages[0];
 assert.equal(afterFailure.state,'active');assert.equal(afterFailure.revision,2);assert.equal(afterFailure.content.text,currentText);
 await db.prepare('DROP TRIGGER fixture_move_fail_after_private').run();
 const receipt=await doMove(a,11,b);assert.equal(receipt.status,200,await receipt.clone().text());const ack=await receipt.json();
 assert.equal(ack.messageId,original.messageId);assert.equal(ack.revision,3);assert.equal(ack.state,'deleted');assert.notEqual(ack.privateMessageId,original.messageId);
 for(const [i,n] of [[a,12],[b,13],[c,14]]){
  const result=await (await publicList(i,n)).json();
  assert.equal(result.messages.length,1);const m=result.messages[0];
  assert.equal(m.messageId,original.messageId);assert.equal(m.state,'deleted');assert.equal(m.content,null);
  assert.ok(!JSON.stringify(result).includes(ack.privateMessageId));assert.ok(!JSON.stringify(result).includes(actor(b)));
 }
 for(const [i,n] of [[a,15],[b,16]]){
  const result=await (await privateList(i,n)).json();
  assert.equal(result.messages.length,1);const m=result.messages[0];assert.equal(m.messageId,ack.privateMessageId);assert.equal(m.content.text,currentText);assert.equal(m.authorActorId,actor(a));assert.equal(m.recipientActorId,actor(b));
 }
 assert.deepEqual((await (await privateList(c,17)).json()).messages,[]);
 const again=await doMove(a,18,b);assert.equal(again.status,200);assert.deepEqual(await again.json(),ack);
 assert.equal((await doMove(a,19,c)).status,409);
 assert.equal((await doMove(a,20,b,'ordinary_move_second_0001')).status,409);
 assert.equal(await count('ordinary_draft_message_move'),1);assert.equal(await count('ordinary_draft_private_messages'),1);
 assert.equal(await count('ordinary_draft_message_revision'),2);
 assert.equal(await count('ordinary_draft_message_operation'),5);
 const published=await db.prepare('SELECT text FROM ordinary_draft_public_messages WHERE message_id=?').bind(original.messageId).first();
 assert.equal(published.text,initialPublic);
 const delta=await (await pub(await request(c,21,'GET',pubPath+'?after=1&revisionAfter=1'))).json();
 assert.equal(delta.changes.length,1);assert.equal(delta.changes[0].state,'deleted');assert.equal(delta.changes[0].content,null);assert.ok(!JSON.stringify(delta).includes(ack.privateMessageId));
 const history=await rev(await request(c,22,'GET',path+'/history'));assert.deepEqual(await history.json(),{messageId:original.messageId,revision:3,state:'deleted',versions:[]});
 console.log(useD1?'ORDINARY_MESSAGE_MOVE_SIGNED_D1_PASS':'ORDINARY_MESSAGE_MOVE_SIGNED_SQLITE_PASS');
}finally{try{if(platform)await platform.dispose();}finally{if(tmp)rmSync(tmp,{recursive:true,force:true});if(sql)sql.close();}}
