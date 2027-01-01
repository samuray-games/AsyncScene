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
assert.equal(useD1,true,'native D1 only');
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
 platform=await getPlatformProxy({configPath,persist:false,remoteBindings:false});db=platform.env.DB;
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
 const identity=tag=>insertFictionalProfileSession(db,{personId:'fictional_move_race_'+tag,tag:'move_race_'+tag,now,origin});
 const a=await identity('alpha'),b=await identity('bravo'),c=await identity('charlie');
 const owners=new Map([a,b,c].map((i,n)=>[i.personId,{personId:i.personId,role:'citizen',displayName:['Альфа','Браво','Чарли'][n]}]));
 const args={db,expectedDestinationOrigin:origin,approvedSettings:settings,now:()=>now,resolveOrdinaryAdmission:id=>owners.get(id)};
 const admission=createOrdinaryProfileAdmissionDraft(args),rev=createOrdinaryMessageRevisionDraft(args),pub=createOrdinaryPublicChatDraft({...args,revisionReads:true}),dm=createOrdinaryPrivateChatDraft({...args,revisionReads:true});
 for(const [i,n] of [[a,1],[b,2],[c,3]])assert.equal((await admission.enter(await signedProfileFixtureRequest(i,{n,now,origin}))).status,200);
 const request=(i,n,method,path,body)=>signedProfileFixtureRequest(i,{n,now,origin,method,path,body:body===undefined?'':JSON.stringify(body)});
 const pubPath='/v1/ordinary/public-messages',dmPath='/v1/ordinary/private-messages',actor=i=>'ordinary-network-'+i.personId;
 const initial='Первый вымышленный текст',text='Изменённый вымышленный текст для конкурентного переноса';
 const ack=await pub(await request(a,4,'POST',pubPath,{type:'message.create',clientOperationId:'ordinary_race_create_0001',content:{text:initial}}));assert.equal(ack.status,200);
 const original=(await ack.json()).message,path='/v1/ordinary/messages/'+original.messageId;
 assert.equal((await rev(await request(a,5,'PATCH',path,{clientOperationId:'ordinary_race_edit_0001',expectedRevision:1,content:{text}}))).status,200);
 const originalRow=await db.prepare('SELECT message_id,state,revision,text FROM ordinary_draft_message_current WHERE message_id=?').bind(original.messageId).first();
 assert.equal(originalRow.state,'active');assert.equal(originalRow.revision,2);assert.equal(originalRow.text,text);
 const operationsBefore=(await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_message_operation').first()).n;
 // Intercept *only* the canonical own public read and the prepared native
 // move INSERT. Native D1 receives the actual unaltered prepared statements.
 const observed=[],boundMoves=new WeakMap(),candidates=new Map(),arrived=[];
 let release,deadline,timedOut=false,nativeStarts=0;const gate=new Promise(resolve=>release=resolve);
 const markedDb={prepare(sql){
  const statement=db.prepare(sql);
  if(sql.startsWith("SELECT m.* FROM ordinary_draft_message_current m JOIN ordinary_draft_profile_admission")&&sql.includes("m.channel='public'")){
   return {bind(...values){const bound=statement.bind(...values);return {async first(){const row=await bound.first();observed.push({revision:row?.revision,state:row?.state,messageId:row?.message_id,text:row?.text});return row;}}}};
  }
  if(/^\s*INSERT INTO ordinary_draft_message_move\(/.test(sql)){
   return {bind(...values){const bound=statement.bind(...values);const entry={op:values[0],expected:values[2],privateId:values[3],conversationId:values[4],privateOp:values[5],revisionOp:values[6]};boundMoves.set(bound,entry);candidates.set(entry.op,entry);return bound;}};
  }
  return statement;
 },async batch(stmts){
  const writes=stmts.map(x=>boundMoves.get(x)).filter(Boolean);
  if(!writes.length)return db.batch(stmts);
  assert.equal(writes.length,1);assert.equal(stmts.length,4,'native signed nonce/effect/guard/cleanup batch');
  arrived.push(writes[0]);if(arrived.length===2){clearTimeout(deadline);release();}
  await gate;assert.equal(timedOut,false,'must not write after barrier timeout');assert.equal(arrived.length,2);assert.equal(observed.length,2);nativeStarts++;return db.batch(stmts);
 }};
 const moveRace=createOrdinaryMessageMoveDraft({...args,db:markedDb}),move=createOrdinaryMessageMoveDraft(args);
 const keys=['ordinary_race_move_to_b_0001','ordinary_race_move_to_c_0001'],targets=[b,c];
 const requestMove=(handler,recipient,key,n)=>request(a,n,'POST',path+'/move-to-dm',{clientOperationId:key,expectedRevision:2,recipientActorId:actor(recipient)}).then(handler);
 // Both original reads must have returned active revision2 before either
 // genuine prepared 4-statement signed native batch reaches the real D1 write.
 deadline=setTimeout(()=>{timedOut=true;release();},10000);
 const responses=await Promise.all(targets.map((person,i)=>requestMove(moveRace,person,keys[i],10+i)));clearTimeout(deadline);
 assert.equal(observed.length,2);for(const row of observed)assert.deepEqual(row,{revision:2,state:'active',messageId:original.messageId,text});
 assert.equal(timedOut,false);assert.equal(nativeStarts,2);assert.equal(arrived.length,2);assert.equal(candidates.size,2);assert.ok(arrived.every(x=>x.expected===2));assert.notEqual(arrived[0].privateId,arrived[1].privateId);
 const statuses=responses.map(r=>r.status);assert.equal(statuses.filter(x=>x===200).length,1);assert.equal(statuses.filter(x=>x===403).length,1);
 const winnerIndex=statuses.indexOf(200),loserIndex=1-winnerIndex,winner=targets[winnerIndex],loser=targets[loserIndex],won=await responses[winnerIndex].json(),denied=await responses[loserIndex].json();
 assert.deepEqual(denied,{error:'MOVE_REJECTED'});assert.equal(won.clientOperationId,keys[winnerIndex]);assert.equal(won.privateMessageId,candidates.get(keys[winnerIndex]).privateId);assert.equal(won.messageId,original.messageId);assert.equal(won.revision,3);assert.equal(won.state,'deleted');
 const abandoned=candidates.get(keys[loserIndex]);
 const forbidden=[abandoned.privateId,abandoned.conversationId,abandoned.privateOp,abandoned.revisionOp,keys[loserIndex]];
 const count=async(table)=>(await db.prepare('SELECT COUNT(*) n FROM '+table).first()).n;
 assert.equal(await count('ordinary_draft_message_move'),1);assert.equal(await count('ordinary_draft_private_messages'),1);assert.equal(await count('ordinary_draft_message_revision'),2);assert.equal(await count('ordinary_draft_message_operation'),operationsBefore+3);
 const receipt=await db.prepare('SELECT recipient_actor_id,client_operation_id,private_message_id FROM ordinary_draft_message_move WHERE original_message_id=?').bind(original.messageId).first();
 assert.equal(receipt.recipient_actor_id,actor(winner));assert.equal(receipt.client_operation_id,keys[winnerIndex]);assert.equal(receipt.private_message_id,won.privateMessageId);
 // No loser candidate ID, private text/operation, move receipt, or consumed
 // signed write nonce survives the actual rejected transaction.
 for(const table of ['ordinary_draft_message_move','ordinary_draft_private_messages','ordinary_draft_message_revision','ordinary_draft_message_operation','gameplay_identity_consumed_nonces','gameplay_identity_effect_batch_guards']){
  const rows=(await db.prepare('SELECT * FROM '+table).all()).results;const serialized=JSON.stringify(rows);
  for(const value of forbidden)assert.ok(!serialized.includes(value),table);
 }
 const nonceFor=n=>'fictional_nonce_'+String(n).padStart(4,'0');
 const nonceCount=async n=>(await db.prepare('SELECT COUNT(*) n FROM gameplay_identity_consumed_nonces WHERE nonce=?').bind(nonceFor(n)).first()).n;
 assert.equal(await nonceCount(10+winnerIndex),1);assert.equal(await nonceCount(10+loserIndex),0);assert.equal(await count('gameplay_identity_effect_batch_guards'),0);
 const publicList=(i,n)=>request(i,n,'GET',pubPath+'?after=0').then(pub);
 const privateList=(i,n)=>request(i,n,'GET',dmPath+'?after=0').then(dm);
 for(const [person,n] of [[a,20],[b,21],[c,22]]){
  const body=await (await publicList(person,n)).json();assert.equal(body.messages.length,1);const message=body.messages[0];
  assert.equal(message.messageId,original.messageId);assert.equal(message.revision,3);assert.equal(message.state,'deleted');assert.equal(message.content,null);
  for(const value of [text,won.privateMessageId,actor(winner),...forbidden])assert.ok(!JSON.stringify(body).includes(value));
 }
 for(const [person,n] of [[a,23],[winner,24]]){
  const messages=(await (await privateList(person,n)).json()).messages;assert.equal(messages.length,1);const message=messages[0];
  assert.equal(message.messageId,won.privateMessageId);assert.equal(message.content.text,text);assert.equal(message.authorActorId,actor(a));assert.equal(message.recipientActorId,actor(winner));
 }
 const loserMailbox=await (await privateList(loser,25)).json();assert.deepEqual(loserMailbox.messages,[]);assert.ok(!JSON.stringify(loserMailbox).includes(text));assert.ok(!JSON.stringify(loserMailbox).includes(won.privateMessageId));
 const history=await rev(await request(loser,26,'GET',path+'/history'));assert.deepEqual(await history.json(),{messageId:original.messageId,revision:3,state:'deleted',versions:[]});
 const repeatWinner=await requestMove(move,winner,keys[winnerIndex],30);assert.equal(repeatWinner.status,200);assert.deepEqual(await repeatWinner.json(),won);
 const repeatLoser=await requestMove(move,loser,keys[loserIndex],31);assert.equal(repeatLoser.status,409);assert.deepEqual(await repeatLoser.json(),{error:'REVISION_CONFLICT'});
 assert.equal(await nonceCount(31),0);
 assert.equal(await count('ordinary_draft_message_move'),1);assert.equal(await count('ordinary_draft_private_messages'),1);assert.equal(await count('ordinary_draft_message_revision'),2);assert.equal(await count('ordinary_draft_message_operation'),operationsBefore+3);
 assert.equal((await db.prepare('SELECT text FROM ordinary_draft_public_messages WHERE message_id=?').bind(original.messageId).first()).text,initial);
 assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
 console.log(JSON.stringify({nativeD1:true,sameRevisionReads:observed.length,preparedWrites:arrived.length,bothArrivedBeforeNativeWrite:!timedOut&&nativeStarts===2,oneWinner:true,oneDenied:true,loserNonce:0,tombstoneRevision:3,privateRows:1,winnerReplay200:true,loserReplay409:true}));
 console.log('ORDINARY_MESSAGE_CONCURRENT_MOVE_NATIVE_D1_PASS');
}finally{try{if(platform)await platform.dispose();}finally{if(tmp)rmSync(tmp,{recursive:true,force:true});if(sql)sql.close();}}
