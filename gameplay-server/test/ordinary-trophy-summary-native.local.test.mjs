import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {insertFictionalProfileSession,signedProfileFixtureRequest} from './fixtures/ordinary-progress/ordinary-profile-signing-fixture.mjs';
import {readOrdinaryProgressSnapshot} from '../src/ordinary-progress/ordinary-progress-store.mjs';

const origin='https://ordinary-admission.example';
const now=Date.now(),settings={maxClockSkewMs:60000,maxBodyBytes:1024};
function open(){
 const sql=new DatabaseSync(':memory:');
 sql.exec('PRAGMA foreign_keys=ON');
 const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
 for(const name of readdirSync(new URL('../migrations/',import.meta.url)).sort())sql.exec(read('../migrations/'+name));
 sql.exec(read('../production/identity-session-schema.sql'));
 for(const name of ['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql','ordinary-message-operation-draft.sql','ordinary-public-chat-draft.sql','ordinary-private-chat-draft.sql','ordinary-message-revision-draft.sql','ordinary-message-move-draft.sql'])sql.exec(read('./fixtures/ordinary-progress/'+name));
 const bind=(s,args=[])=>({s,args,bind(...v){return bind(s,v)},run(){const r=sql.prepare(s).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},first(){return sql.prepare(s).get(...args)??null},all(){return {success:true,results:sql.prepare(s).all(...args)}}});
 const db={prepare(s){return bind(s)},async batch(stmts){sql.exec('BEGIN IMMEDIATE');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.s)?s.all():s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
 return {db,sql};
}
// Private NPC native-chain test controls only the two fixture seed values.
// The unmodified random capture itself is exercised by the signed private-chat
// SQLite/D1 suite. All history, message receipt and reply writes below are native.
function fixtureScript(file){
 const source=readFileSync(file,'utf8');
 if(!String(file).endsWith('/ordinary-private-npc-pending-draft.sql'))return source;
 const token='(random() & 9007199254740991)';
 assert.equal(source.split(token).length-1,2);
 return source.replaceAll(token,'0');
}
async function openNpcEntryFixture(ready=false,vote=false){
 if(process.env.ORDINARY_PUBLIC_TROPHY_D1!=='1'){
  const {db,sql}=open();
  for(const f of ['ordinary-private-npc-reply-draft.sql','ordinary-private-npc-pending-draft.sql'])sql.exec(fixtureScript(new URL('./fixtures/ordinary-progress/'+f,import.meta.url)));
  if(ready)for(const f of ['../production/owner-battle-pair-schema.sql','../production/chat-battle-create-effect.sql','../production/chat-battle-commit-effect.sql','./fixtures/ordinary-progress/ordinary-signed-move-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-ready-draft.sql'])sql.exec(readFileSync(new URL(f,import.meta.url),'utf8'));
  if(vote)for(const f of ['ordinary-named-judge-fixture.sql','ordinary-authored-draw-recognition-draft.sql','ordinary-player-npc-vote-draft.sql'])sql.exec(readFileSync(new URL('./fixtures/ordinary-progress/'+f,import.meta.url),'utf8'));
  return {db,dispose:()=>sql.close()};
 }
 const {getPlatformProxy}=await import('wrangler');
 const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {execFileSync}=await import('node:child_process');
 const dir=mkdtempSync(join(tmpdir(),'ordinary-public-trophy-')),cfg=join(dir,'wrangler.json');
 writeFileSync(join(dir,'fixture.mjs'),'export default {fetch(){return new Response("fixture")}};');
 writeFileSync(cfg,JSON.stringify({name:'ordinary-public-trophy-local',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-public-trophy',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
 let proxy;
 try{
  proxy=await getPlatformProxy({configPath:cfg,persist:false,remoteBindings:false});const db=proxy.env.DB;
  const files=[...readdirSync(new URL('../migrations/',import.meta.url)).sort().map(f=>new URL('../migrations/'+f,import.meta.url)),
   new URL('../production/identity-session-schema.sql',import.meta.url),
   ...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql','ordinary-message-operation-draft.sql','ordinary-public-chat-draft.sql','ordinary-private-chat-draft.sql','ordinary-message-revision-draft.sql','ordinary-message-move-draft.sql','ordinary-private-npc-reply-draft.sql','ordinary-private-npc-pending-draft.sql'].map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url)),
   ...(ready?['../production/owner-battle-pair-schema.sql','../production/chat-battle-create-effect.sql','../production/chat-battle-commit-effect.sql','./fixtures/ordinary-progress/ordinary-signed-move-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-ready-draft.sql'].map(f=>new URL(f,import.meta.url)):[]),
   ...(vote?['ordinary-named-judge-fixture.sql','ordinary-authored-draw-recognition-draft.sql','ordinary-player-npc-vote-draft.sql'].map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url)):[])];
  for(const file of files){
   const script=fixtureScript(file);
   const statements=JSON.parse(execFileSync('python3',['-c',`import sys,sqlite3,json
buffer='';out=[]
for char in sys.stdin.read():
 buffer+=char
 if char==';' and sqlite3.complete_statement(buffer):
  out.append(buffer);buffer=''
if buffer.strip() and not all(x.strip().startswith('--') or not x.strip() for x in buffer.splitlines()):raise ValueError("incomplete SQL")
print(json.dumps(out))`],{input:script,encoding:'utf8'}));
   for(const st of statements){const effective=st.replace(/^\s*(?:--[^\n]*\n\s*)*/,'').trim();if(/^PRAGMA foreign_keys\s*=\s*ON\s*;$/i.test(effective))continue;await db.prepare(st).run();}
  }
  return {db,async dispose(){await proxy.dispose();rmSync(dir,{recursive:true,force:true});}};
 }catch(error){if(proxy)await proxy.dispose();rmSync(dir,{recursive:true,force:true});throw error;}
}

test('actual native own completed trophy summary excludes private lines and outsider',async()=>{
 const {db,dispose}=await openNpcEntryFixture(true,true);
 const realNow=Date.now;
 try{
  const {createOrdinaryFictionalEntrypoint}=await import('../staging/ordinary-fictional-entrypoint-draft.mjs');
  const {npcNames}=await import('../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs');
  let clock=realNow();const app=createOrdinaryFictionalEntrypoint({now:()=>clock});
  const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ORDINARY_STAGING_DATASET:'disposable-fictional-personal-npc-v3',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
  for(const id of Object.keys(npcNames))await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,1)").bind(id).run();
  for(const id of ['worldBank','sink','crowd_pool'])await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id).run();
  const a=await insertFictionalProfileSession(db,{personId:'a2000000-0000-4000-8000-000000000001',tag:'expiry_personal_a',now:clock,origin});
  const b=await insertFictionalProfileSession(db,{personId:'a2000000-0000-4000-8000-000000000002',tag:'expiry_personal_b',now:clock,origin});
  const request=async(person,n,method,path,body)=>app.fetch(await signedProfileFixtureRequest(person,{n,now:clock,origin,method,path,body}),env);
  const list=async(person,n)=>(await (await request(person,n,'GET','/v1/players?scope=challengeable')).json()).players;
  const challenge=(person,n,operation)=>request(person,n,'POST','/v1/battles',JSON.stringify({opponentActorId:'npc_weak',clientOperationId:operation}));
  for(const [person,n] of [[a,1],[b,2]])assert.equal((await request(person,n,'POST','/v1/ordinary-profile','{"action":"enter"}')).status,200);
  assert.ok((await list(b,3)).some(p=>p.actorId==='npc_weak'));
  const created=await challenge(a,4,'personal-expiry-one');assert.equal(created.status,201);const {battleId}=await created.json(),path='/v1/battles/'+battleId;
  const state=async()=>JSON.parse((await db.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').bind(battleId).first()).state_json);
  const waiting=await state();assert.equal(waiting.phase,'waiting');assert.ok(waiting.commits.B);assert.equal(waiting.commits.A,undefined);
  assert.ok(!(await list(b,5)).some(p=>p.actorId==='npc_weak'));
  const busy=await challenge(b,6,'personal-expiry-busy');assert.equal(busy.status,409,await busy.clone().text());
  
  // The fake clock applies to this local process only. Test the actual existing
  // scheduler just before and exactly after its unchanged native deadline.
  clock=waiting.deadlineAt-1;Date.now=()=>clock;await app.scheduled({},env);
  assert.equal((await state()).phase,'waiting');assert.ok(!(await list(b,7)).some(p=>p.actorId==='npc_weak'));
  clock=waiting.deadlineAt+1;await app.scheduled({},env);
  const expired=await state();assert.equal(expired.phase,'expired');assert.equal(expired.version,waiting.version+1);
  
  const own=await (await request(a,8,'GET','/v1/battles?scope=mine')).json();
  const old=own.battles.find(x=>x.battleId===battleId);assert.equal(old?.phase,'expired');assert.equal(old.awaitingMyAction,false);
  assert.equal((await (await request(a,9,'GET','/v1/battles?scope=public')).json()).ordinaryHistory.length,0);
  const late=await request(a,10,'POST',path+'/commit',JSON.stringify({commandId:'personal-expiry-late',selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'citizen'},textIntent:{attack:{offerId:'attack_N'},defense:{offerId:'defense_S'}}}));
  assert.ok(late.status>=400);await app.scheduled({},env);assert.deepEqual(await state(),expired);
  assert.ok((await list(a,11)).some(p=>p.actorId==='npc_weak'));assert.ok((await list(b,12)).some(p=>p.actorId==='npc_weak'));
  const next=await challenge(b,13,'personal-expiry-two');assert.equal(next.status,201,await next.clone().text());assert.notEqual((await next.json()).battleId,battleId);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_battles').first()).n,2);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_result').first()).n,0);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_social_votes').first()).n,0);
  
  const second=(await db.prepare("SELECT battle_id FROM gameplay_battles WHERE battle_id<>?").bind(battleId).first()).battle_id, secondPath='/v1/battles/'+second;
  const ownText='Я готов обсудить факты и ответить за свои слова.';
  const committed=await request(b,14,'POST',secondPath+'/commit',JSON.stringify({commandId:'personal-second-commit',selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'citizen'},textIntent:{attack:{offerId:'attack_N',finalText:ownText},defense:{offerId:'defense_S'}}}));
  assert.equal(committed.status,200,await committed.clone().text());
  const pending=await db.prepare('SELECT d.vote_id,d.deadline_at_ms FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?').bind(second).first();assert.ok(pending);
  assert.ok(!(await list(a,15)).some(p=>p.actorId==='npc_weak'));
  clock=pending.deadline_at_ms+1;await app.scheduled({},env);
  const final=await (await request(b,16,'GET',secondPath)).json();assert.equal(final.phase,'final');
  const {createOwnOrdinaryTrophySummaryReader}=await import('../src/ordinary-progress/ordinary-trophy-summary.local.mjs');
  const trophy=createOwnOrdinaryTrophySummaryReader(db,{includeTypedPlayerNpc:true}),summary=await trophy(b.personId,second);
  assert.ok(summary);assert.equal(summary.id,second);assert.equal(summary.me,final.participantNames.self);assert.equal(summary.opponent,final.participantNames.opponent);
  assert.deepEqual(Object.keys(summary),['id','me','opponent','result']);assert.doesNotMatch(JSON.stringify(summary),/Я готов обсудить/);
  assert.equal(summary.result,final.recognizedOutcome==='DRAW'?'draw':final.recognizedOutcome==='A_WIN'?'win':'lose');
  assert.equal(await trophy(a.personId,second),null);assert.equal(await trophy(a.personId,battleId),null);
  const beforeShare=await readOrdinaryProgressSnapshot(db);
  const {createOrdinaryPublicChatDraft}=await import('../src/ordinary-progress/ordinary-public-chat-draft.mjs');
  const {createOrdinaryMessageRevisionDraft}=await import('../src/ordinary-progress/ordinary-message-revision-draft.mjs');
  const {createOrdinaryMessageMoveDraft}=await import('../src/ordinary-progress/ordinary-message-move-draft.mjs');
  const allowed=new Set([a.personId,b.personId]);
  const chatArgs={db,expectedDestinationOrigin:origin,approvedSettings:{maxClockSkewMs:60000,maxBodyBytes:4096},now:()=>clock,resolveOrdinaryAdmission:id=>allowed.has(id)?{personId:id,role:'citizen'}:null,revisionReads:true};
  assert.equal(await createOwnOrdinaryTrophySummaryReader(db)(b.personId,second),null);
  const chat=createOrdinaryPublicChatDraft({...chatArgs,typedTrophies:true,includeTypedPlayerNpc:true,npcPrivateReplyCapture:true});
  const p='/v1/ordinary/public-messages',op={type:'message.create',clientOperationId:'trophy-'+second,content:{trophyBattleId:second}};
  const messageRequest=(person,n,method='GET',path=p+'?after=0&revisionAfter=0',body)=>signedProfileFixtureRequest(person,{n,now:clock,origin,method,path,body});
  const post=(person,n,v,handler=chat)=>messageRequest(person,n,'POST',p,JSON.stringify(v)).then(handler);
  const disabled=createOrdinaryPublicChatDraft(chatArgs);assert.equal((await post(b,100,op,disabled)).status,400);
  assert.equal((await post(a,100,op)).status,403);
  assert.equal((await post(a,101,{...op,clientOperationId:'trophy-'+battleId,content:{trophyBattleId:battleId}})).status,403);
  assert.equal((await post(b,101,{...op,content:{...op.content,result:'win'}})).status,400);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_public_messages').first()).n,0);
  const shared=await post(b,102,op);assert.equal(shared.status,200,await shared.clone().text());const ack=await shared.json();
  assert.equal(ack.message.kind,'trophy');assert.deepEqual(ack.message.content,summary);assert.equal(ack.message.authorDisplayName,summary.me);
  assert.deepEqual(await (await post(b,103,op)).json(),ack);
  const regular=await post(a,104,{type:'message.create',clientOperationId:'regular_label_only_0001',content:{text:'ТРОФЕЙ СПОРА'}});
  assert.equal(regular.status,200);assert.equal((await regular.json()).message.kind,'text');
  for(const [person,n] of [[a,105],[b,105]]){
   const fresh=createOrdinaryPublicChatDraft({...chatArgs,typedTrophies:true,includeTypedPlayerNpc:true});const list=await fresh(await messageRequest(person,n));assert.equal(list.status,200);const read=await list.json();
   assert.equal(read.messages.length,2);assert.deepEqual(read.messages[0],ack.message);assert.equal(read.messages[1].kind,'text');
   assert.doesNotMatch(JSON.stringify(read),/Я готов обсудить/);
  }
  const revision=createOrdinaryMessageRevisionDraft(chatArgs),move=createOrdinaryMessageMoveDraft(chatArgs),messagePath='/v1/ordinary/messages/'+ack.message.messageId;
  assert.equal((await revision(await messageRequest(b,106,'PATCH',messagePath,JSON.stringify({clientOperationId:'trophy_edit_attempt_001',expectedRevision:1,content:{text:'not a trophy'}})))).status,404);
  assert.equal((await revision(await messageRequest(b,107,'DELETE',messagePath,JSON.stringify({clientOperationId:'trophy_delete_attempt_001',expectedRevision:1})))).status,404);
  assert.equal((await move(await messageRequest(b,108,'POST',messagePath+'/move-to-dm',JSON.stringify({clientOperationId:'trophy_move_attempt_001',expectedRevision:1,recipientActorId:'ordinary-network-'+a.personId})))).status,404);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_public_messages WHERE trophy_battle_id=?').bind(second).first()).n,1);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),beforeShare);
  // A genuine native personal battle, including recognized outcome from its
  // seven-judge resolution, now drives the existing ordinary message handler.
  const {createOrdinaryStagingCompositionDraft}=await import('../src/ordinary-progress/ordinary-staging-composition-draft.mjs');
  const {config}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
  const makeReplyApp=(npcPrivateStickers=false)=>createOrdinaryStagingCompositionDraft({
   env,fixturePeople:[{personId:a.personId,role:'citizen',displayName:'Fictional Alpha'},{personId:b.personId,role:'citizen',displayName:'Fictional Bravo'}],
   now:()=>clock,checkPair:()=>({ok:false}),buildGenesis:()=>null,isOrdinaryPairAvailable:()=>false,
   namedJudgeRoster:Object.keys(npcNames).map(id=>({id,role:'crowd',npc:true})),config,
   publicChat:true,privateChat:true,revisionChat:true,playerNpcDraft:true,playerNpcReadyDraft:true,playerNpcVoteDraft:true,npcPrivateReplies:true,npcPrivateStickers
  });
  const {createOrdinaryPlayerNpcPrivateReactionFactDraft}=await import('../src/ordinary-progress/ordinary-player-npc-history-draft.mjs');
  const reactionFact=await createOrdinaryPlayerNpcPrivateReactionFactDraft(db)(b.personId,'npc_weak');
  assert.ok(reactionFact);assert.equal(reactionFact.battleId,second);
  assert.equal(reactionFact.block,{A_WIN:'defeat',B_WIN:'victory',DRAW:'neutral'}[final.recognizedOutcome]);
  const vote=await db.prepare('SELECT npc_count,human_count,status FROM gameplay_social_vote_deadlines WHERE vote_id=?').bind(pending.vote_id).first();
  assert.deepEqual({...vote},{npc_count:7,human_count:0,status:'closed'});
  clock=Math.max(clock,reactionFact.completedAt)+1;
  const reactionApp=makeReplyApp(),privateChat=req=>reactionApp.fetch(req);
  const readPrivate=(person,n,handler=privateChat)=>messageRequest(person,n,'GET','/v1/ordinary/private-messages?after=0').then(handler);
  const beforeA=await (await readPrivate(a,120)).json(),beforeB=await (await readPrivate(b,120)).json();
  assert.equal(Object.hasOwn(beforeA,'npcReplies'),false);assert.equal(Object.hasOwn(beforeB,'npcReplies'),false);
  const reactionPublic=privateChat;
  const reactionText={type:'message.create',clientOperationId:'private_reaction_after_native_01',content:{text:'Ну что, продолжаем разговор.'}};
  const sendReaction=await post(b,121,reactionText,reactionPublic);assert.equal(sendReaction.status,200,await sendReaction.clone().text());const reactionAck=await sendReaction.json();
  assert.deepEqual(Object.keys(reactionAck).sort(),['clientOperationId','message','ok']);
  const captured=await db.prepare('SELECT choice_sample,phrase_sample,roster_snapshot_json FROM ordinary_draft_private_npc_pending WHERE source_message_id=?').bind(reactionAck.message.messageId).first();
  assert.equal(captured.choice_sample,0);assert.equal(captured.phrase_sample,0);
  const influence=JSON.parse(captured.roster_snapshot_json).npc_weak;
  const prefix=influence>=12?'ответ':influence>=8?'ход':influence>=4?'спор':'раунд';
  const expected=prefix+': '+{A_WIN:'народ притих',B_WIN:'зал поднялся',DRAW:'народ ждет'}[final.recognizedOutcome];
  const ownResult=await (await readPrivate(b,122)).json();
  assert.equal(ownResult.npcReplies.length,1);const npcReply=ownResult.npcReplies[0];
  assert.equal(npcReply.npcId,'npc_weak');assert.equal(npcReply.npcDisplayName,'Слабак');assert.equal(npcReply.text,expected);
  assert.deepEqual(await (await readPrivate(a,122)).json(),beforeA);
  assert.deepEqual(await (await post(b,123,reactionText,reactionPublic)).json(),reactionAck);
  assert.deepEqual(await (await readPrivate(b,124,req=>makeReplyApp().fetch(req))).json(),ownResult);
  const publicReader=await reactionPublic(await messageRequest(a,124));assert.equal(publicReader.status,200);
  const publicBody=await publicReader.json();assert.equal(publicBody.messages.length,3);
  assert.equal(publicBody.messages.at(-1).content.text,reactionText.content.text);
  assert.ok(!JSON.stringify(publicBody).includes(npcReply.messageId));
  const decisionCount=await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_npc_reply WHERE source_message_id=?').bind(reactionAck.message.messageId).first();
  assert.equal(decisionCount.n,1);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),beforeShare);
  console.log(process.env.ORDINARY_PUBLIC_TROPHY_D1==='1'?'ORDINARY_PRIVATE_NPC_NATIVE_RECOGNIZED_D1_PASS':'ORDINARY_PRIVATE_NPC_NATIVE_RECOGNIZED_SQLITE_PASS',final.recognizedOutcome,expected);
  console.log(process.env.ORDINARY_PUBLIC_TROPHY_D1==='1'?'ORDINARY_PRIVATE_NPC_COMPOSED_D1_PASS':'ORDINARY_PRIVATE_NPC_COMPOSED_SQLITE_PASS');
  // Actual composed signed route registers the deferred older reaction but
  // does not run it until this disposable adapter has received the new ACK.
  clock++;
  const oldOp={type:'message.create',clientOperationId:'native_post_ack_old_1',content:{text:'Старая реплика: обработчик ещё не работал.'}};
  const pendingResponse=await post(b,126,oldOp,chat);
  assert.equal(pendingResponse.status,200);const oldAck=await pendingResponse.json(),oldSource=oldAck.message.messageId;
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_npc_reply WHERE source_message_id=?').bind(oldSource).first()).n,0);
  clock++;
  const newOp={type:'message.create',clientOperationId:'native_post_ack_new_1',content:{text:'Новая обычная реплика.'}};
  const requestAfterAck=n=>messageRequest(b,n,'POST',p,JSON.stringify(newOp));
  const tasks=[];
  const newResponse=await reactionApp.fetch(await requestAfterAck(127),{afterAck:task=>tasks.push(task)});
  assert.equal(newResponse.status,200);const newAck=await newResponse.json(),newSource=newAck.message.messageId;
  assert.equal(tasks.length,1);
  const rowFor=source=>db.prepare('SELECT reply_id,reply_text,npc_id FROM ordinary_draft_private_npc_reply WHERE source_message_id=?').bind(source).first();
  const freshBefore=await rowFor(newSource);assert.equal(freshBefore.reply_text,expected);
  assert.equal(await rowFor(oldSource),null);
  assert.deepEqual(await tasks[0](),{kind:'attempted',result:{kind:'committed'}});
  const recoveredOld=await rowFor(oldSource);assert.equal(recoveredOld.reply_text,expected);assert.notEqual(recoveredOld.reply_id,freshBefore.reply_id);
  const recoveredMail=await (await readPrivate(b,128)).json();
  assert.equal(recoveredMail.npcReplies.length,3);
  assert.deepEqual(new Set(recoveredMail.npcReplies.map(m=>m.messageId)),new Set([npcReply.messageId,recoveredOld.reply_id,freshBefore.reply_id]));
  assert.deepEqual(await (await readPrivate(a,128)).json(),beforeA);
  const retry=await reactionApp.fetch(await requestAfterAck(129),{afterAck:task=>tasks.push(task)});
  assert.equal(retry.status,200);assert.deepEqual(await retry.json(),newAck);assert.equal(tasks.length,1);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),beforeShare);
  console.log(process.env.ORDINARY_PUBLIC_TROPHY_D1==='1'?'ORDINARY_PRIVATE_NPC_COMPOSED_POST_ACK_D1_PASS':'ORDINARY_PRIVATE_NPC_COMPOSED_POST_ACK_SQLITE_PASS');

  console.log(process.env.ORDINARY_PUBLIC_TROPHY_D1==='1'?'ORDINARY_PUBLIC_TROPHY_TYPED_D1_PASS':'ORDINARY_PUBLIC_TROPHY_TYPED_SQLITE_PASS');
  // One explicit outgoing sticker to the already visible ordinary NPC contact.
  // Preserve the older pending text; this typed operation is not a text trigger.
  clock++;
  const stickerPendingOp={type:'message.create',clientOperationId:'native_sticker_pending_text_1',content:{text:'Старая реплика ожидает обычного текста.'}};
  const stickerPendingResponse=await post(b,130,stickerPendingOp,chat);
  assert.equal(stickerPendingResponse.status,200);const stickerPendingSource=(await stickerPendingResponse.json()).message.messageId;
  assert.equal(await rowFor(stickerPendingSource),null);
  const stickerPendingRow=await db.prepare('SELECT * FROM ordinary_draft_private_npc_pending WHERE source_message_id=?').bind(stickerPendingSource).first();
  assert.ok(stickerPendingRow);
  const stickerOff=await (await readPrivate(b,131)).json();
  assert.equal(Object.hasOwn(stickerOff,'npcStickers'),false);
  const snapshotTables=['ordinary_draft_private_npc_reply','ordinary_draft_private_npc_pending','ordinary_draft_public_messages','ordinary_draft_private_messages','gameplay_battles','ordinary_draft_result'];
  const stickerSnapshot=async()=>({progress:await readOrdinaryProgressSnapshot(db),tables:await Promise.all(snapshotTables.map(async name=>(await db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all()).results))});
  const beforeSticker=await stickerSnapshot();
  const stickerApp=makeReplyApp(true),stickerHandler=req=>stickerApp.fetch(req);
  const stickerInitial=await (await readPrivate(b,132,stickerHandler)).json();
  assert.deepEqual(stickerInitial.npcStickers,[]);assert.deepEqual(stickerInitial.npcReplies,stickerOff.npcReplies);
  const stickerOp={type:'npc-private-sticker.create',clientOperationId:'native_npc_sticker_positive_1',npcId:'npc_weak',content:{stickerId:'046-0001'}};
  const sendSticker=(application,n,callbacks)=>messageRequest(b,n,'POST','/v1/ordinary/private-messages',JSON.stringify(stickerOp)).then(req=>application.fetch(req,{afterAck:task=>callbacks.push(task)}));
  const stickerTasks=[],stickerResponse=await sendSticker(stickerApp,133,stickerTasks);
  assert.equal(stickerResponse.status,200,await stickerResponse.clone().text());
  const stickerAck=await stickerResponse.json(),sticker=stickerAck.message;
  assert.deepEqual(Object.keys(stickerAck).sort(),['clientOperationId','message','ok']);
  assert.equal(stickerAck.ok,true);assert.equal(stickerAck.clientOperationId,stickerOp.clientOperationId);
  assert.match(sticker.messageId,/^[0-9a-f-]{36}$/);assert.equal(sticker.kind,'npc-private-sticker');
  assert.equal(sticker.npcId,npcReply.npcId);assert.equal(sticker.npcDisplayName,npcReply.npcDisplayName);
  assert.deepEqual(sticker.content,{stickerId:'046-0001'});assert.equal(sticker.createdAtServer,new Date(clock).toISOString());
  assert.equal(stickerTasks.length,0);
  assert.deepEqual(await stickerSnapshot(),beforeSticker);
  const stickerMail=await (await readPrivate(b,134,stickerHandler)).json();
  assert.deepEqual(stickerMail.npcStickers,[sticker]);assert.deepEqual(stickerMail.npcReplies,stickerOff.npcReplies);
  assert.deepEqual(stickerMail.messages,stickerOff.messages);
  // Reconstruct the ordinary composed app on this same disposable database.
  // This is a fresh native read/re-entry, not a service or database restart.
  const stickerReentered=makeReplyApp(true),reenteredHandler=req=>stickerReentered.fetch(req);
  assert.deepEqual(await (await readPrivate(b,135,reenteredHandler)).json(),stickerMail);
  clock++;
  const stickerRetry=await sendSticker(stickerReentered,136,stickerTasks);
  assert.equal(stickerRetry.status,200);assert.deepEqual(await stickerRetry.json(),stickerAck);
  assert.equal(stickerTasks.length,0);
  assert.deepEqual(await (await readPrivate(b,137,reenteredHandler)).json(),stickerMail);
  assert.deepEqual(await (await readPrivate(b,138,req=>makeReplyApp().fetch(req))).json(),stickerOff);
  assert.deepEqual(await stickerSnapshot(),beforeSticker);
  assert.deepEqual(await db.prepare('SELECT * FROM ordinary_draft_private_npc_pending WHERE source_message_id=?').bind(stickerPendingSource).first(),stickerPendingRow);
  assert.equal(await rowFor(stickerPendingSource),null);
  const stickerReceipt=await db.prepare('SELECT kind,entity_id FROM ordinary_draft_message_operation WHERE author_actor_id=? AND client_operation_id=?').bind('ordinary-network-'+b.personId,stickerOp.clientOperationId).first();
  assert.deepEqual({...stickerReceipt},{kind:'npc-private-sticker.create',entity_id:sticker.messageId});
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_npc_sticker').first()).n,1);
  console.log(process.env.ORDINARY_PUBLIC_TROPHY_D1==='1'?'ORDINARY_PRIVATE_NPC_STICKER_COMPOSED_D1_PASS':'ORDINARY_PRIVATE_NPC_STICKER_COMPOSED_SQLITE_PASS');

 }finally{Date.now=realNow;await dispose();}
});
