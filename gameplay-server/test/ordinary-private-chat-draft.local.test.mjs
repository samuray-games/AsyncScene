import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {createOrdinaryProfileAdmissionDraft} from '../src/ordinary-progress/ordinary-profile-admission-draft.mjs';
import {createOrdinaryPublicChatDraft} from '../src/ordinary-progress/ordinary-public-chat-draft.mjs';
import {createOrdinaryPrivateChatDraft} from '../src/ordinary-progress/ordinary-private-chat-draft.mjs';
import {createOrdinaryPrivateNpcPendingDraft} from '../src/ordinary-progress/ordinary-private-npc-pending-draft.mjs';
import {insertFictionalProfileSession,signedProfileFixtureRequest} from './fixtures/ordinary-progress/ordinary-profile-signing-fixture.mjs';
import {validateMessageAcknowledgement} from '../../messaging-server/src/message-contract.mjs';

const origin='https://ordinary-dm.example',now=Date.now(),settings={maxClockSkewMs:60000,maxBodyBytes:16384};
const useD1=process.env.ORDINARY_PRIVATE_CHAT_WORKERD==='1';
const sql=useD1?null:new DatabaseSync(':memory:');
let platform=null,tmp=null,db;
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const files=[...readdirSync(new URL('../migrations/',import.meta.url)).sort().map(name=>'../migrations/'+name),'../production/identity-session-schema.sql','../production/owner-battle-pair-schema.sql','../production/chat-battle-create-effect.sql','../production/chat-battle-commit-effect.sql',...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql','ordinary-player-npc-ready-draft.sql','ordinary-message-operation-draft.sql','ordinary-public-chat-draft.sql','ordinary-private-chat-draft.sql','ordinary-private-npc-reply-draft.sql','ordinary-private-npc-pending-draft.sql'].map(name=>'./fixtures/ordinary-progress/'+name)];
if(useD1){
 const {getPlatformProxy}=await import('wrangler');
 tmp=mkdtempSync(join(tmpdir(),'ordinary-private-chat-d1-'));
 const configPath=join(tmp,'wrangler.json');
 writeFileSync(join(tmp,'fixture.mjs'),'export default {fetch(){return new Response("disposable ordinary public chat")}};');
 writeFileSync(configPath,JSON.stringify({name:'ordinary-private-chat-fixture',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-private-chat',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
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
 const identity=tag=>insertFictionalProfileSession(db,{personId:'fictional_dm_'+tag,tag:'dm_'+tag,now,origin});
 const a=await identity('alpha'),b=await identity('bravo'),c=await identity('charlie'),pilot=await identity('pilot');
 const owners=new Map([a,b,c].map((i,n)=>[i.personId,{personId:i.personId,role:'citizen',displayName:['Альфа','Браво','Чарли'][n]}]));
 const args={db,expectedDestinationOrigin:origin,approvedSettings:settings,now:()=>now,resolveOrdinaryAdmission:id=>owners.get(id)};
 const admission=createOrdinaryProfileAdmissionDraft(args),make=()=>createOrdinaryPrivateChatDraft(args),chat=make(),publicChat=createOrdinaryPublicChatDraft({...args,npcPrivateReplyCapture:true});
 for(const [i,n] of [[a,1],[b,2],[c,3]])assert.equal((await admission.enter(await signedProfileFixtureRequest(i,{n,now,origin}))).status,200);
 const roster=[['npc_weak',1],['npc_sad',2],['npc_meme',3],['npc_rin',4],['npc_troll',5],['npc_hot',7],['npc_yuna',9],['npc_queen',12],['npc_veteran',15]];
 await db.batch(roster.map(([id,influence])=>db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,?)").bind(id,influence)));
 const pendingCount=async()=>(await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_private_npc_pending').first()).n;
 const readPending=createOrdinaryPrivateNpcPendingDraft(db);

 const path='/v1/ordinary/private-messages',operation='ordinary_dm_alpha_0001',actor=i=>'ordinary-network-'+i.personId;
 const content=(recipient,text,key=operation)=>({type:'message.create',clientOperationId:key,recipientActorId:actor(recipient),content:{text}});
 const send=async(i,n,body)=>chat(await signedProfileFixtureRequest(i,{n,now,origin,path,body:JSON.stringify(body)}));
 const list=async(i,n,conversation=null,after=0,handler=chat)=>handler(await signedProfileFixtureRequest(i,{n,now,origin,method:'GET',path:path+'?'+(conversation?'conversation='+conversation+'&':'')+'after='+after}));
 const count=async()=>(await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_private_messages').first()).n;
 const sentinel='ЛИЧНОЕ_AB_НЕ_ДЛЯ_ЧАРЛИ';
 assert.equal((await send(pilot,4,content(a,'Старый профиль'))).status,403);
 assert.equal((await send(a,5,content(pilot,'Не допущен'))).status,403);
 assert.equal((await send(a,6,{...content(b,sentinel),authorActorId:actor(b)})).status,400);
 assert.equal(await count(),0);
 // Preserve the original signed envelope. A byte-identical transport replay
 // is distinct from the fresh-signature operation retry below.
 const originalEnvelope=await signedProfileFixtureRequest(a,{n:7,now,origin,path,body:JSON.stringify(content(b,sentinel))});
 const first=await chat(originalEnvelope.clone());assert.equal(first.status,200,await first.clone().text());
 const ack=await first.json(),m=ack.message;
 assert.equal(ack.ok,true);assert.equal(ack.clientOperationId,operation);assert.ok(typeof m.messageId==='string'&&m.messageId);
 assert.equal(m.authorActorId,actor(a));assert.equal(m.recipientActorId,actor(b));assert.equal(m.channel,'private');assert.equal(m.content.text,sentinel);
 const replayNonce=originalEnvelope.headers.get('Signature-Nonce');assert.ok(replayNonce);
 const nonceCount=async()=>(await db.prepare('SELECT COUNT(*) AS n FROM gameplay_identity_consumed_nonces WHERE session_id=? AND nonce=?').bind(a.sessionId,replayNonce).first()).n;
 const operationRows=async()=>(await db.prepare('SELECT kind,entity_id FROM ordinary_draft_message_operation WHERE author_actor_id=? AND client_operation_id=?').bind(actor(a),operation).all()).results.map(row=>({...row}));
 const envelopeState=async()=>{
  const tables=['ordinary_draft_private_messages','ordinary_draft_message_operation','gameplay_identity_consumed_nonces','gameplay_identity_effect_batch_guards','ordinary_draft_public_messages','ordinary_draft_private_npc_pending','ordinary_draft_private_npc_reply','ordinary_draft_private_npc_sticker','ordinary_draft_progress','ordinary_draft_ledger','ordinary_draft_revision'];
  const image=[];for(const table of tables)image.push((await db.prepare('SELECT * FROM '+table).all()).results.map(row=>JSON.stringify(row)).sort());
  return image;
 };
 assert.equal(await count(),1);assert.equal(await nonceCount(),1);
 assert.deepEqual(await operationRows(),[{kind:'private.create',entity_id:m.messageId}]);
 const beforeEnvelopeReplay=await envelopeState();
 const envelopeReplay=await chat(originalEnvelope.clone());assert.equal(envelopeReplay.status,403);
 assert.deepEqual(await envelopeReplay.json(),{error:'MESSAGE_REJECTED'});
 assert.equal(await count(),1);assert.equal(await nonceCount(),1);
 assert.deepEqual(await operationRows(),[{kind:'private.create',entity_id:m.messageId}]);
 assert.deepEqual(await envelopeState(),beforeEnvelopeReplay);
 for(const [i,n] of [[a,8],[b,9]]){const r=await list(i,n);assert.equal(r.status,200);assert.deepEqual((await r.json()).messages,[m]);}
 console.log(useD1?'ORDINARY_PRIVATE_CHAT_SAME_ENVELOPE_D1_PASS':'ORDINARY_PRIVATE_CHAT_SAME_ENVELOPE_SQLITE_PASS');
 const outsider=await list(c,10);assert.equal(outsider.status,200);assert.deepEqual((await outsider.json()).messages,[]);
 const probe=await list(c,11,m.conversationId),missing=await list(c,12,crypto.randomUUID());
 assert.equal(probe.status,404);assert.equal(missing.status,404);assert.deepEqual(await probe.json(),await missing.json());
 const probeDirect=await chat(await signedProfileFixtureRequest(c,{n:13,now,origin,method:'GET',path:path+'/'+m.messageId}));
 assert.notEqual(probeDirect.status,200);assert.ok(!(await probeDirect.text()).includes(sentinel));
 const publicFeed=await publicChat(await signedProfileFixtureRequest(c,{n:14,now,origin,method:'GET',path:'/v1/ordinary/public-messages?after=0'}));
 assert.equal(publicFeed.status,200);assert.deepEqual((await publicFeed.json()).messages,[]);
 const retry=await send(a,15,content(b,sentinel));assert.equal(retry.status,200);assert.deepEqual(await retry.json(),ack);
 assert.equal((await send(a,16,content(c,sentinel))).status,403);
 assert.equal((await send(a,17,content(b,'Иной текст'))).status,403);assert.equal(await count(),1);
 const reply=await send(b,18,content(a,'Ответ Браво','ordinary_dm_bravo_0001'));assert.equal(reply.status,200);const other=(await reply.json()).message;
 assert.equal(other.conversationId,m.conversationId);assert.notEqual(other.messageId,m.messageId);
 for(const [i,n] of [[a,19],[b,20]]){const r=await list(i,n,m.conversationId,0,make());assert.equal(r.status,200);assert.deepEqual((await r.json()).messages,[m,other]);}
 await db.prepare('INSERT INTO ordinary_draft_dm_blocks VALUES (?,?)').bind(actor(b),actor(a)).run();
 assert.equal((await send(a,21,content(b,'После блокировки','ordinary_dm_after_block_1'))).status,403);
 const oldRetry=await send(a,22,content(b,sentinel));assert.equal(oldRetry.status,200);assert.deepEqual(await oldRetry.json(),ack);
 assert.equal(await count(),2);
 assert.deepEqual((await (await list(a,23,m.conversationId)).json()).messages,[m,other]);
 assert.deepEqual((await (await list(c,24)).json()).messages,[]);
 const own=await send(c,25,content(b,'Чужой ключ — своя запись',operation));assert.equal(own.status,200);const ownMessage=(await own.json()).message;assert.notEqual(ownMessage.messageId,m.messageId);
 const mailboxC=await (await list(c,26)).json();assert.deepEqual(mailboxC.messages,[ownMessage]);assert.equal(mailboxC.nextAfter,1);
 const mailboxA=await (await list(a,29)).json();assert.equal(mailboxA.nextAfter,2);assert.deepEqual(mailboxA.messages,[m,other]);
 const mailboxB=await (await list(b,30)).json();assert.equal(mailboxB.nextAfter,3);assert.equal(mailboxB.messages.length,3);
 const conversationB=await (await list(b,31,m.conversationId)).json();assert.equal(conversationB.nextAfter,2);assert.deepEqual(conversationB.messages,[m,other]);
 const foreignCursor=await (await list(c,32,null,mailboxA.nextAfter)).json();assert.deepEqual(foreignCursor.messages,[]);
 assert.equal(await count(),3);
 // Same author cannot redirect one operation between public and private.
 // The public feed is still empty of all prior DM content.
 const sendPublic=async(i,n,key,text)=>publicChat(await signedProfileFixtureRequest(i,{n,now,origin,path:'/v1/ordinary/public-messages',body:JSON.stringify({type:'message.create',clientOperationId:key,content:{text}})}));
 assert.equal((await sendPublic(a,33,operation,sentinel)).status,403);
 assert.equal(await pendingCount(),0);
 const publicKey='ordinary_public_shared_key_1';
 const pub=await sendPublic(a,34,publicKey,'Обычная фраза');assert.equal(pub.status,200);const publicAck=await pub.json();
 assert.notEqual(publicAck.message.messageId,m.messageId);
 const pending=await readPending(publicAck.message.messageId);
 assert.equal(await pendingCount(),1);
 assert.equal(pending.personId,a.personId);assert.equal(pending.ownerActorId,actor(a));assert.equal(pending.sourceMessageId,publicAck.message.messageId);
 assert.equal(pending.sourceCreatedAtServer,publicAck.message.createdAtServer);
 assert.deepEqual(pending.roster,Object.fromEntries(roster));
 assert.ok(Number.isSafeInteger(pending.choiceSample)&&pending.choiceSample>=0&&Number.isSafeInteger(pending.phraseSample)&&pending.phraseSample>=0);
 assert.equal(pending.choiceVersion,'ordinary-default-choice-v1');assert.equal(pending.phraseVersion,'ordinary-battle-reply-ru-v1');
 assert.ok(Object.isFrozen(pending)&&Object.isFrozen(pending.roster));
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_private_npc_reply').first()).n,0);
 await db.prepare('UPDATE ordinary_draft_progress SET influence=6 WHERE actor_id=?').bind('npc_rin').run();
 assert.deepEqual(await createOrdinaryPrivateNpcPendingDraft(db)(publicAck.message.messageId),pending);
 await assert.rejects(async()=>db.prepare('UPDATE ordinary_draft_private_npc_pending SET choice_sample=0 WHERE source_message_id=?').bind(publicAck.message.messageId).run());
 await assert.rejects(async()=>db.prepare('DELETE FROM ordinary_draft_private_npc_pending WHERE source_message_id=?').bind(publicAck.message.messageId).run());

 assert.equal((await send(a,35,content(c,'Смена канала',publicKey))).status,403);
 const publicRepeat=await sendPublic(a,36,publicKey,'Обычная фраза');assert.equal(publicRepeat.status,200);assert.deepEqual(await publicRepeat.json(),publicAck);
 assert.equal(await count(),3);
 assert.equal(await pendingCount(),1);assert.deepEqual(await readPending(publicAck.message.messageId),pending);
 const receipts=(await db.prepare('SELECT kind,entity_id FROM ordinary_draft_message_operation ORDER BY kind,entity_id').all()).results;
 assert.equal(receipts.length,4);assert.equal(new Set(receipts.map(r=>r.entity_id)).size,4);
 // Own-only NPC system fact fixture: no selection, speech generator or NPC identity.
 const makeNpc=()=>createOrdinaryPrivateChatDraft({...args,npcPrivateReplies:true,ordinaryNpcRoster:roster.map(([id])=>({id,npc:true,role:'crowd'}))});
 let privateNpc=makeNpc();
 const beforeNpcA=await (await list(a,40,null,0,privateNpc)).json();
 const beforeNpcB=await (await list(b,41,null,0,privateNpc)).json();
 const beforeNpcC=await (await list(c,42,null,0,privateNpc)).json();
 assert.equal(Object.hasOwn(beforeNpcA,'npcReplies'),false);
 assert.deepEqual(beforeNpcA.npcContacts,[]);assert.deepEqual(beforeNpcB.npcContacts,[]);assert.deepEqual(beforeNpcC.npcContacts,[]);
 const noneAck=await sendPublic(a,43,'ordinary_npc_no_reply_fixture_1','Обычная реплика без реакции');
 assert.equal(noneAck.status,200);const noneSource=(await noneAck.json()).message.messageId;
 const secondPending=await readPending(noneSource);assert.equal(secondPending.roster.npc_rin,6);assert.equal(await pendingCount(),2);
 const publicBefore=await (await publicChat(await signedProfileFixtureRequest(c,{n:44,now,origin,method:'GET',path:'/v1/ordinary/public-messages?after=0'}))).json();
 const progressBefore=(await db.prepare('SELECT actor_id,points,rep,wins,influence FROM ordinary_draft_progress ORDER BY actor_id').all()).results;
 const reactionId=crypto.randomUUID(),created=new Date(now).toISOString(),replyText='ФИКСТУРА: ЛИЧНАЯ РЕАКЦИЯ NPC';
 const source=publicAck.message.messageId;
 const insertNpc=(owner,sourceId,decision,id,npc,text)=>db.prepare('INSERT INTO ordinary_draft_private_npc_reply VALUES (?,?,?,?,?,?,?)').bind(owner,sourceId,decision,id,npc,text,created).run();
 await insertNpc(actor(a),source,'reply',reactionId,'npc_rin',replyText);
 await insertNpc(actor(a),noneSource,'none',null,null,null);
 assert.equal(await readPending(source),null);assert.equal(await readPending(noneSource),null);assert.equal(await pendingCount(),2);
 for(const sourceId of [source,noneSource])await assert.rejects(async()=>db.prepare('DELETE FROM ordinary_draft_private_npc_reply WHERE owner_actor_id=? AND source_message_id=?').bind(actor(a),sourceId).run());
 // Duplicate and source ownership are relational invariants, not a new NPC session.
 await assert.rejects(async()=>insertNpc(actor(a),source,'reply',crypto.randomUUID(),'npc_hot','Другая реплика'));
 await assert.rejects(async()=>insertNpc(actor(b),source,'reply',crypto.randomUUID(),'npc_hot','Не своя реплика'));
 const expected={messageId:reactionId,kind:'npc-private-reaction',npcId:'npc_rin',npcDisplayName:'Рин',text:replyText,createdAtServer:created};
 const afterNpcA=await (await list(a,45,null,0,privateNpc)).json();
 assert.deepEqual(afterNpcA,{...beforeNpcA,npcReplies:[expected],npcContacts:[{npcId:'npc_rin',npcDisplayName:'Рин'}]});
 privateNpc=makeNpc();
 assert.deepEqual(await (await list(a,46,null,0,privateNpc)).json(),afterNpcA);
 assert.deepEqual(await (await list(b,47,null,0,privateNpc)).json(),beforeNpcB);
 assert.deepEqual(await (await list(c,48,null,0,privateNpc)).json(),beforeNpcC);
 const humanThread=await (await list(a,49,m.conversationId,0,privateNpc)).json();
 assert.equal(Object.hasOwn(humanThread,'npcReplies'),false);assert.equal(Object.hasOwn(humanThread,'npcContacts'),false);
 assert.deepEqual(humanThread.messages,[m,other]);
 const {npcContacts:emptyContacts,...beforeNpcAOff}=beforeNpcA;assert.deepEqual(emptyContacts,[]);
 assert.deepEqual(await (await list(a,50,null,0,make())).json(),beforeNpcAOff);
 const withoutSession=await privateNpc(new Request(origin+path+'?after=0'));
 assert.equal(withoutSession.status,401);
 assert.equal((await withoutSession.text()).includes(replyText),false);
 const publicAfter=await (await publicChat(await signedProfileFixtureRequest(c,{n:51,now,origin,method:'GET',path:'/v1/ordinary/public-messages?after=0'}))).json();
 assert.deepEqual(publicAfter,publicBefore);
 assert.deepEqual((await db.prepare('SELECT actor_id,points,rep,wins,influence FROM ordinary_draft_progress ORDER BY actor_id').all()).results,progressBefore);
 assert.equal(await count(),3);
 // Explicit draft-only public handler invocation. With no qualifying prior
 // battle, the existing text must receive its unchanged ACK and exactly one
 // terminal no-reply decision before an identical retry.
 const publicWithNpc=createOrdinaryPublicChatDraft({...args,npcPrivateReplies:true});
 const body=JSON.stringify({type:'message.create',clientOperationId:'ordinary_producer_fixture_0001',content:{text:'Обычная реплика до первого спора'}});
 const submitDraft=async n=>publicWithNpc(await signedProfileFixtureRequest(a,{n,now,origin,path:'/v1/ordinary/public-messages',body}));
 if(sql){const samples=[Math.floor((10.5/21)*9007199254740992),4503599627370496];sql.function('random',()=>samples.shift()??0);}
 const generated=await submitDraft(53);assert.equal(generated.status,200,await generated.clone().text());const generatedAck=await generated.json();
 assert.deepEqual(Object.keys(generatedAck).sort(),['clientOperationId','message','ok']);
 const generatedId=generatedAck.message.messageId;
 assert.equal((await db.prepare('SELECT decision FROM ordinary_draft_private_npc_reply WHERE owner_actor_id=? AND source_message_id=?').bind(actor(a),generatedId).first()).decision,'none');
 assert.equal(await readPending(generatedId),null);
 assert.equal(await pendingCount(),3);
 const generatedRetry=await submitDraft(54);assert.equal(generatedRetry.status,200);assert.deepEqual(await generatedRetry.json(),generatedAck);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_npc_reply WHERE source_message_id=?').bind(generatedId).first()).n,1);
 assert.deepEqual((await (await list(a,55,null,0,privateNpc)).json()).npcReplies,[expected]);
 assert.deepEqual((await db.prepare('SELECT actor_id,points,rep,wins,influence FROM ordinary_draft_progress ORDER BY actor_id').all()).results,progressBefore);
 // Interrupt the internal producer after the real signed public text was
 // committed; only its decision insert fails, not the public transaction.
 let interrupted=0;
 const interruptedDb={prepare(statement){
   if(!interrupted&&/^INSERT INTO ordinary_draft_private_npc_reply\b/.test(statement.trim())){interrupted++;throw Error('fixture: decision not yet written');}
   return db.prepare(statement);
 },batch(statements){return db.batch(statements);}};
 const faultedHandler=createOrdinaryPublicChatDraft({...args,db:interruptedDb,npcPrivateReplies:true});
 const faultedBody=JSON.stringify({type:'message.create',clientOperationId:'ordinary_producer_interruption_1',content:{text:'Подтверждённая реплика при остановке обработчика'}});
 const submitInterrupted=async(n,handler)=>handler(await signedProfileFixtureRequest(a,{n,now,origin,path:'/v1/ordinary/public-messages',body:faultedBody}));
 const interruptedResponse=await submitInterrupted(56,faultedHandler);assert.equal(interruptedResponse.status,200);
 const interruptedAck=await interruptedResponse.json(),interruptedId=interruptedAck.message.messageId;
 assert.equal(interrupted,1);assert.ok(await readPending(interruptedId));assert.equal(await pendingCount(),4);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_npc_reply WHERE source_message_id=?').bind(interruptedId).first()).n,0);
 const recoveredResponse=await submitInterrupted(57,publicWithNpc);assert.equal(recoveredResponse.status,200);assert.deepEqual(await recoveredResponse.json(),interruptedAck);
 assert.equal(await readPending(interruptedId),null);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_npc_reply WHERE source_message_id=?').bind(interruptedId).first()).n,1);
 assert.deepEqual((await (await list(a,58,null,0,privateNpc)).json()).npcReplies,[expected]);
 assert.deepEqual((await db.prepare('SELECT actor_id,points,rep,wins,influence FROM ordinary_draft_progress ORDER BY actor_id').all()).results,progressBefore);
 // Post-ACK recovery helper is called explicitly in this disposable test.
 // No live timer and no read-side generation; old work uses its old snapshot.
 const {createOrdinaryPrivateNpcFollowupDraft}=await import('../src/ordinary-progress/ordinary-private-npc-followup-draft.mjs');
 const {createOrdinaryPrivateNpcReplyProducerDraft}=await import('../src/ordinary-progress/ordinary-private-npc-reply-producer-draft.mjs');
 const actualProducer=createOrdinaryPrivateNpcReplyProducerDraft(args);
 const acceptedOld=async(person,n,key,text)=>{const r=await sendPublic(person,n,key,text);assert.equal(r.status,200);return (await r.json()).message.messageId;};
 const stuckA=await acceptedOld(a,61,'ordinary_followup_old_1','Старый ожидающий один');
 const readyA=await acceptedOld(a,62,'ordinary_followup_old_2','Старый ожидающий два');
 const foreignB=await acceptedOld(b,61,'ordinary_followup_foreign_1','Другая личность — ожидает');
 const oldSnapshots=[await readPending(stuckA),await readPending(readyA),await readPending(foreignB)];
 assert.ok(oldSnapshots.every(Boolean));
 let failOld=true,attempts=[];
 const followup=createOrdinaryPrivateNpcFollowupDraft({...args,processConfirmedMessage:async sourceId=>{
  attempts.push(sourceId);if(sourceId===stuckA&&failOld)throw Error('fixture: old producer failure');return actualProducer(sourceId);
 }});
 const newAck=async(n,key)=>{const body=JSON.stringify({type:'message.create',clientOperationId:key,content:{text:'Новая обычная фраза '+n}});
 const r=await publicWithNpc(await signedProfileFixtureRequest(a,{n,now,origin,path:'/v1/ordinary/public-messages',body}));assert.equal(r.status,200);return r.json();};
 const newOne=await newAck(63,'ordinary_followup_new_1');
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_npc_reply WHERE source_message_id=?').bind(newOne.message.messageId).first()).n,1);
 assert.deepEqual(await followup(a.personId,newOne.message.messageId),{kind:'deferred'});
 assert.deepEqual(attempts,[stuckA]);assert.deepEqual(await readPending(stuckA),oldSnapshots[0]);
 assert.deepEqual(await followup(a.personId,newOne.message.messageId),{kind:'no-new-prior'});assert.equal(attempts.length,1);
 const newTwo=await newAck(64,'ordinary_followup_new_2');
 assert.deepEqual(await followup(a.personId,newTwo.message.messageId),{kind:'attempted',result:{kind:'committed'}});
 assert.deepEqual(attempts,[stuckA,readyA]);assert.equal(await readPending(readyA),null);
 assert.deepEqual(await readPending(stuckA),oldSnapshots[0]);assert.deepEqual(await readPending(foreignB),oldSnapshots[2]);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_npc_reply WHERE source_message_id=?').bind(newTwo.message.messageId).first()).n,1);
 failOld=false;
 const newThree=await newAck(65,'ordinary_followup_new_3');
 assert.deepEqual(await followup(a.personId,newThree.message.messageId),{kind:'attempted',result:{kind:'committed'}});
 assert.deepEqual(attempts,[stuckA,readyA,stuckA]);assert.equal(await readPending(stuckA),null);
 assert.deepEqual(await readPending(foreignB),oldSnapshots[2]);
 for(const id of [stuckA,readyA,newOne.message.messageId,newTwo.message.messageId,newThree.message.messageId])assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_npc_reply WHERE source_message_id=?').bind(id).first()).n,1);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_npc_followup').first()).n,3);
 assert.deepEqual((await (await list(a,66,null,0,privateNpc)).json()).npcReplies,[expected]);
 assert.deepEqual((await db.prepare('SELECT actor_id,points,rep,wins,influence FROM ordinary_draft_progress ORDER BY actor_id').all()).results,progressBefore);
 // Explicit request-bound closure registration: never start old work in the
 // ordinary ACK path. Test adapter runs exactly the returned closure after ACK.
 const hookOld=await acceptedOld(a,67,'ordinary_followup_hook_old_1','Старый pending для адаптера');
 const hookBody=JSON.stringify({type:'message.create',clientOperationId:'ordinary_followup_hook_new_1',content:{text:'Новый текст для адаптера'}});
 const hookRequest=n=>signedProfileFixtureRequest(a,{n,now,origin,path:'/v1/ordinary/public-messages',body:hookBody});
 let deferred=[];
 const hookResponse=await publicWithNpc(await hookRequest(68),{afterAck:task=>deferred.push(task)});
 assert.equal(hookResponse.status,200);const hookAck=await hookResponse.json();
 assert.equal(deferred.length,1);assert.ok(await readPending(hookOld));
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_npc_reply WHERE source_message_id=?').bind(hookAck.message.messageId).first()).n,1);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_npc_followup WHERE trigger_source_message_id=?').bind(hookAck.message.messageId).first()).n,0);
 assert.deepEqual(await deferred[0](),{kind:'attempted',result:{kind:'committed'}});
 assert.equal(await readPending(hookOld),null);
 const repeatHook=await publicWithNpc(await hookRequest(69),{afterAck:task=>deferred.push(task)});
 assert.equal(repeatHook.status,200);assert.deepEqual(await repeatHook.json(),hookAck);assert.equal(deferred.length,1);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_npc_followup WHERE trigger_source_message_id=?').bind(hookAck.message.messageId).first()).n,1);
 assert.deepEqual((await db.prepare('SELECT actor_id,points,rep,wins,influence FROM ordinary_draft_progress ORDER BY actor_id').all()).results,progressBefore);
 console.log(useD1?'ORDINARY_PRIVATE_NPC_POST_ACK_ADAPTER_D1_PASS':'ORDINARY_PRIVATE_NPC_POST_ACK_ADAPTER_SQLITE_PASS');
 console.log(useD1?'ORDINARY_PRIVATE_NPC_POST_ACK_FOLLOWUP_D1_PASS':'ORDINARY_PRIVATE_NPC_POST_ACK_FOLLOWUP_SQLITE_PASS');
 // Capture schema can be present while private NPC replies remain disabled.
 // Old signed ordinary text and its ACK do not gain an internal pending row.
 const nBeforeOff=await pendingCount();
 const offBody=JSON.stringify({type:'message.create',clientOperationId:'ordinary_capture_off_fixture_1',content:{text:'Обычная реплика при выключенном ответе NPC'}});
 const offRequest=n=>signedProfileFixtureRequest(a,{n,now,origin,path:'/v1/ordinary/public-messages',body:offBody});
 const offHandler=createOrdinaryPublicChatDraft(args);
 const offResponse=await offHandler(await offRequest(70));assert.equal(offResponse.status,200);const offAck=await offResponse.json();
 assert.equal(await pendingCount(),nBeforeOff);
 assert.equal((await db.prepare('SELECT npc_reply_capture FROM ordinary_draft_public_messages WHERE message_id=?').bind(offAck.message.messageId).first()).npc_reply_capture,0);
 assert.equal(await readPending(offAck.message.messageId),null);
 const offRetry=await publicWithNpc(await offRequest(71));assert.equal(offRetry.status,200);assert.deepEqual(await offRetry.json(),offAck);assert.equal(await pendingCount(),nBeforeOff);
 const wrong=createOrdinaryPublicChatDraft({...args,npcPrivateReplies:'true'});
 const wrongBody=JSON.stringify({type:'message.create',clientOperationId:'ordinary_capture_off_fixture_2',content:{text:'Включить может только точный внутренний параметр'}});
 const wrongResponse=await wrong(await signedProfileFixtureRequest(a,{n:72,now,origin,path:'/v1/ordinary/public-messages',body:wrongBody}));assert.equal(wrongResponse.status,200);assert.equal(await pendingCount(),nBeforeOff);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_npc_reply WHERE source_message_id=?').bind(offAck.message.messageId).first()).n,0);
 assert.deepEqual((await db.prepare('SELECT actor_id,points,rep,wins,influence FROM ordinary_draft_progress ORDER BY actor_id').all()).results,progressBefore);
 // Historical contact directory is independent of the recent 50 reply rows.
 // Existing genuine signed public source + native immutable fact fixture.
 const addHistoricalReply=async(i,n,offset,npc,id,text,dateOverride=null)=>{
  const handler=createOrdinaryPublicChatDraft({...args,now:()=>now+offset,npcPrivateReplyCapture:true});
  const op={type:'message.create',clientOperationId:'ordinary_contact_history_fixture_'+n,content:{text:'Обычная реплика для истории контакта'}};
  const r=await handler(await signedProfileFixtureRequest(i,{n,now,origin,path:'/v1/ordinary/public-messages',body:JSON.stringify(op)}));
  assert.equal(r.status,200);const ack=await r.json(),stamp=dateOverride??ack.message.createdAtServer;
  await db.prepare('INSERT INTO ordinary_draft_private_npc_reply VALUES (?,?,?,?,?,?,?)').bind(actor(i),ack.message.messageId,'reply',id,npc,text,stamp).run();
  return {messageId:id,kind:'npc-private-reaction',npcId:npc,npcDisplayName:'Горячий',text,createdAtServer:stamp};
 };
 // No ghost from valid-looking source with invalid reply UUID or date.
 await addHistoricalReply(a,100,1,'npc_weak','invalid-id','Некорректный ID');
 await addHistoricalReply(a,101,2,'npc_sad',crypto.randomUUID(),'Некорректная дата','0000-invalid-date');
 // Roster contact with invalid first candidate must find a later valid one.
 await addHistoricalReply(a,102,3,'npc_hot','invalid-hot-id','Некорректный первый ID');
 const newReplies=[];
 for(let j=0;j<50;j++)newReplies.push(await addHistoricalReply(a,103+j,4+j,'npc_hot',crypto.randomUUID(),'ФИКСТУРА: свежая реплика '+j));
 newReplies.reverse();
 const expectedContacts=[{npcId:'npc_hot',npcDisplayName:'Горячий'},{npcId:'npc_rin',npcDisplayName:'Рин'}];
 const beforeDirectory=await envelopeState();
 let directoryQueries=0;
 const countedDb={prepare(statement){if(statement.includes('WITH requested(npc_id,after_pos,max_pos)'))directoryQueries++;return db.prepare(statement);},batch:statements=>db.batch(statements)};
 const countedNpc=createOrdinaryPrivateChatDraft({...args,db:countedDb,npcPrivateReplies:true,ordinaryNpcRoster:roster.map(([id])=>({id,npc:true,role:'crowd'}))});
 const directory=await (await list(a,160,null,0,countedNpc)).json();assert.equal(directoryQueries,2);
 directoryQueries=0;
 const simpleNpc=createOrdinaryPrivateChatDraft({...args,db:countedDb,npcPrivateReplies:true,ordinaryNpcRoster:[{id:'npc_rin',npc:true,role:'crowd'}]});
 assert.deepEqual((await (await list(a,168,null,0,simpleNpc)).json()).npcContacts,[expectedContacts[1]]);assert.equal(directoryQueries,1);
 assert.deepEqual(directory.npcReplies,newReplies);assert.deepEqual(directory.npcContacts,expectedContacts);
 assert.equal(directory.npcReplies.some(x=>x.npcId==='npc_rin'),false);
 assert.deepEqual(await (await list(a,161,null,0,makeNpc())).json(),directory);
 assert.deepEqual((await (await list(b,162,null,0,makeNpc())).json()).npcContacts,[]);
 assert.deepEqual((await (await list(c,163,null,0,makeNpc())).json()).npcContacts,[]);
 assert.equal(Object.hasOwn(await (await list(a,164,m.conversationId,0,makeNpc())).json(),'npcContacts'),false);
 assert.equal(Object.hasOwn(await (await list(a,165,null,0,make())).json(),'npcContacts'),false);
 const withoutRin=createOrdinaryPrivateChatDraft({...args,npcPrivateReplies:true,ordinaryNpcRoster:roster.filter(([id])=>id!=='npc_rin').map(([id])=>({id,npc:true,role:'crowd'}))});
 assert.deepEqual((await (await list(a,166,null,0,withoutRin)).json()).npcContacts,[expectedContacts[0]]);
 const noRoster=createOrdinaryPrivateChatDraft({...args,npcPrivateReplies:true});
 const noRosterMail=await (await list(a,167,null,0,noRoster)).json();assert.deepEqual(noRosterMail.npcContacts,[]);assert.deepEqual(noRosterMail.npcReplies,newReplies);
 assert.deepEqual(await envelopeState(),beforeDirectory);
 console.log(useD1?'ORDINARY_PRIVATE_NPC_HISTORICAL_CONTACTS_D1_PASS':'ORDINARY_PRIVATE_NPC_HISTORICAL_CONTACTS_SQLITE_PASS');
 console.log(useD1?'ORDINARY_PRIVATE_NPC_CAPTURE_OFF_D1_PASS':'ORDINARY_PRIVATE_NPC_CAPTURE_OFF_SQLITE_PASS');
 console.log(useD1?'ORDINARY_PRIVATE_NPC_PRODUCER_ACK_RECOVERY_D1_PASS':'ORDINARY_PRIVATE_NPC_PRODUCER_ACK_RECOVERY_SQLITE_PASS');
 console.log(useD1?'ORDINARY_PRIVATE_NPC_PRODUCER_CONFIRMED_TEXT_D1_PASS':'ORDINARY_PRIVATE_NPC_PRODUCER_CONFIRMED_TEXT_SQLITE_PASS');
 console.log(useD1?'ORDINARY_PRIVATE_NPC_PENDING_CAPTURE_D1_PASS':'ORDINARY_PRIVATE_NPC_PENDING_CAPTURE_SQLITE_PASS');
 console.log(useD1?'ORDINARY_PRIVATE_NPC_REPLY_OWN_D1_PASS':'ORDINARY_PRIVATE_NPC_REPLY_OWN_SQLITE_PASS');
 owners.delete(a.personId);assert.equal((await list(a,27)).status,401);assert.equal((await list(a,52,null,0,privateNpc)).status,401);assert.equal((await send(a,28,content(c,'Отозван','ordinary_dm_revoked_0001'))).status,403);
 assert.equal(await count(),3);
 {
  // R302: pause the real private SEND effect batch after signature verification.
  const delta=await identity('delta');
  owners.set(delta.personId,{personId:delta.personId,role:'citizen',displayName:'Дельта'});
  assert.equal((await admission.enter(await signedProfileFixtureRequest(delta,{n:200,now,origin}))).status,200);
  const deltaSecondSessionId='fictional_session_dm_delta_second',deltaSecondDeviceId='fictional_device_dm_delta_second';
  const deltaSecondKey=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const deltaSecondJwk=await crypto.subtle.exportKey('jwk',deltaSecondKey.publicKey);
  await db.batch([
   db.prepare('INSERT INTO gameplay_identity_devices VALUES (?,?,1,?,NULL,?)').bind(deltaSecondDeviceId,delta.personId,JSON.stringify(deltaSecondJwk),now),
   db.prepare('INSERT INTO gameplay_identity_sessions VALUES (?,?,?,?,1,1,1,?,?,NULL)').bind(deltaSecondSessionId,delta.personId,deltaSecondDeviceId,origin,now,now+900000)
  ]);
  const deltaSecond={personId:delta.personId,sessionId:deltaSecondSessionId,key:deltaSecondKey};
  const prior=await send(delta,201,content(c,'До отзыва','ordinary_dm_delta_prior_0001'));
  assert.equal(prior.status,200);
  const priorMessage=(await prior.json()).message;
  const revokeOperation='ordinary_dm_delta_precommit_0001',revokeText='Отправка до отзыва';
  const beforeRevokeState=await envelopeState(),beforeRevokeCount=await count();
  let enteredResolve,releaseResolve;
  const entered=new Promise(resolve=>{enteredResolve=resolve;});
  const gate=new Promise(resolve=>{releaseResolve=resolve;});
  const sqlByStatement=new WeakMap(),heldBatches=[];
  const heldDb={
   prepare(sqlText){
    const prepared=db.prepare(sqlText);
    return {bind(...values){const statement=prepared.bind(...values);sqlByStatement.set(statement,sqlText);return statement;}};
   },
   async batch(statements){
    heldBatches.push(statements.map(statement=>sqlByStatement.get(statement)));
    enteredResolve();
    await gate;
    return db.batch(statements);
   }
  };
  const heldChat=createOrdinaryPrivateChatDraft({...args,db:heldDb});
  const pending=heldChat(await signedProfileFixtureRequest(delta,{n:202,now,origin,path,body:JSON.stringify(content(c,revokeText,revokeOperation))}));
  await Promise.race([entered,pending.then(async response=>{throw Error('private batch did not start: '+response.status+' '+await response.clone().text());})]);
  let revoked;
  try{
   revoked=await db.prepare('UPDATE gameplay_identity_sessions SET revoked_at_ms=? WHERE session_id=? AND person_id=? AND revoked_at_ms IS NULL').bind(now+1,delta.sessionId,delta.personId).run();
  }finally{releaseResolve();}
  const denied=await pending;
  assert.equal(revoked.meta.changes,1);
  assert.equal(heldBatches.length,1);
  assert.equal(heldBatches[0].length,4);
  assert.match(heldBatches[0][0],/INSERT INTO gameplay_identity_consumed_nonces/);
  assert.match(heldBatches[0][1],/INSERT INTO ordinary_draft_private_messages/);
  assert.match(heldBatches[0][2],/INSERT INTO gameplay_identity_effect_batch_guards/);
  assert.match(heldBatches[0][3],/DELETE FROM gameplay_identity_effect_batch_guards/);
  assert.equal(denied.status,403);assert.deepEqual(await denied.json(),{error:'MESSAGE_REJECTED'});
  assert.deepEqual(await envelopeState(),beforeRevokeState);assert.equal(await count(),beforeRevokeCount);
  const stale=await send(delta,203,content(c,revokeText,revokeOperation));
  assert.equal(stale.status,403);assert.deepEqual(await stale.json(),{error:'MESSAGE_REJECTED'});
  assert.deepEqual(await envelopeState(),beforeRevokeState);assert.equal(await count(),beforeRevokeCount);
  const recipientRows=await (await list(c,204)).json();
  assert.ok(recipientRows.messages.some(row=>row.messageId===priorMessage.messageId));
  const accepted=await send(deltaSecond,205,content(c,revokeText,revokeOperation));
  assert.equal(accepted.status,200);
  const acceptedAck=await accepted.json();
  const committed=(await db.prepare('SELECT kind,entity_id FROM ordinary_draft_message_operation WHERE author_actor_id=? AND client_operation_id=?').bind(actor(delta),revokeOperation).all()).results.map(row=>({...row}));
  assert.deepEqual(committed,[{kind:'private.create',entity_id:acceptedAck.message.messageId}]);
  assert.equal(await count(),beforeRevokeCount+1);
  const freshRetry=await send(deltaSecond,206,content(c,revokeText,revokeOperation));
  assert.equal(freshRetry.status,200);assert.deepEqual(await freshRetry.json(),acceptedAck);
  assert.equal(await count(),beforeRevokeCount+1);
  assert.deepEqual((await db.prepare('SELECT kind,entity_id FROM ordinary_draft_message_operation WHERE author_actor_id=? AND client_operation_id=?').bind(actor(delta),revokeOperation).all()).results.map(row=>({...row})),committed);
  console.log(useD1?'ORDINARY_PRIVATE_CHAT_REVOKE_PRECOMMIT_D1_PASS':'ORDINARY_PRIVATE_CHAT_REVOKE_PRECOMMIT_SQLITE_PASS');
 }
 console.log(useD1?'ORDINARY_PRIVATE_CHAT_SIGNED_D1_PASS':'ORDINARY_PRIVATE_CHAT_SIGNED_SQLITE_PASS');
}finally{try{if(platform)await platform.dispose();}finally{if(tmp)rmSync(tmp,{recursive:true,force:true});if(sql)sql.close();}}
