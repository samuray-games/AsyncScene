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
const useD1=true;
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
 const identity=tag=>insertFictionalProfileSession(db,{personId:'fictional_r53_'+tag,tag:'r53_'+tag,now,origin});
 const a=await identity('alpha'),b=await identity('bravo'),c=await identity('charlie');
 const owners=new Map([a,b,c].map((i,n)=>[i.personId,{personId:i.personId,role:'citizen',displayName:['Альфа','Браво','Чарли'][n]}]));
 const args={db,expectedDestinationOrigin:origin,approvedSettings:settings,now:()=>now,resolveOrdinaryAdmission:id=>owners.get(id)};
 const admission=createOrdinaryProfileAdmissionDraft(args),rev=createOrdinaryMessageRevisionDraft(args),move=createOrdinaryMessageMoveDraft(args),pub=createOrdinaryPublicChatDraft({...args,revisionReads:true}),dm=createOrdinaryPrivateChatDraft({...args,revisionReads:true});
 let nonce=500;
 for(const i of [a,b,c])assert.equal((await admission.enter(await signedProfileFixtureRequest(i,{n:nonce++,now,origin}))).status,200);
 const request=(i,method,path,body)=>signedProfileFixtureRequest(i,{n:nonce++,now,origin,method,path,body:body===undefined?'':JSON.stringify(body)});
 const pubPath='/v1/ordinary/public-messages',dmPath='/v1/ordinary/private-messages',actor=i=>'ordinary-network-'+i.personId;
 const count=async table=>(await db.prepare('SELECT COUNT(*) AS n FROM '+table).first()).n;
 const businessImage=async()=>{const names=(await db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name LIKE 'ordinary_draft_%' ORDER BY name").all()).results;const o=[];for(const {name} of names){assert.match(name,/^[a-zA-Z0-9_]+$/);const rows=(await db.prepare('SELECT * FROM "'+name+'"').all()).results;o.push([name,rows.map(r=>JSON.stringify(r)).sort()]);}return o;};
 // Observe and hold the actual effect batch, not the handler entry. Both
 // independent handlers have already verified, read the same current version,
 // and composed their native transaction by the time both gates fire.
 function gated(kind){
  let release,arrive,hit=0;const waiting=new Promise(r=>release=r),reached=new Promise(r=>arrive=r),meta=new WeakMap();
  function wrap(st,sql){const proxy={bind(...a){return wrap(st.bind(...a),sql)},first:(...a)=>st.first(...a),all:(...a)=>st.all(...a),run:(...a)=>st.run(...a)};meta.set(proxy,{st,sql});return proxy;}
  const binding={prepare(s){return wrap(db.prepare(s),s)},async batch(stmts){const list=stmts.map(s=>meta.get(s));assert.ok(list.every(Boolean));const effect=list.some(x=>x.sql.includes(kind));if(effect){hit++;arrive();await waiting;}return db.batch(list.map(x=>x.st));}};
  return {binding,reached,release,hit:()=>hit};
 }
 const cases=[];
 for(const [label,first] of [['edit_wins','edit'],['move_wins','move']]){
  const originalText='Исходный '+label,editedText='Изменение '+label;
  const created=await pub(await request(a,'POST',pubPath,{type:'message.create',clientOperationId:'r53_create_'+label,content:{text:originalText}}));assert.equal(created.status,200);const m=(await created.json()).message;
  const path='/v1/ordinary/messages/'+m.messageId;
  const editOp='r53_edit_'+label,moveOp='r53_move_'+label;
  const editRequest=()=>request(a,'PATCH',path,{clientOperationId:editOp,expectedRevision:1,content:{text:editedText}});
  const moveRequest=()=>request(a,'POST',path+'/move-to-dm',{clientOperationId:moveOp,expectedRevision:1,recipientActorId:actor(b)});
  const editGate=gated('INSERT INTO ordinary_draft_message_revision'),moveGate=gated('INSERT INTO ordinary_draft_message_move');
  const editHandler=createOrdinaryMessageRevisionDraft({...args,db:editGate.binding}),moveHandler=createOrdinaryMessageMoveDraft({...args,db:moveGate.binding});
  const preDM=await count('ordinary_draft_private_messages'),preMoves=await count('ordinary_draft_message_move'),preRev=await count('ordinary_draft_message_revision'),preOps=await count('ordinary_draft_message_operation');
  const [er,mr]=await Promise.all([editRequest(),moveRequest()]);
  const ep=editHandler(er),mp=moveHandler(mr);
  let timeout;
  try{await Promise.race([Promise.all([editGate.reached,moveGate.reached]),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('BARRIER_NOT_REACHED')),15000)})]);}
  catch(err){editGate.release();moveGate.release();await Promise.allSettled([ep,mp]);throw err;}finally{clearTimeout(timeout);}
  assert.equal(editGate.hit(),1);assert.equal(moveGate.hit(),1);
  let e,mv;
  if(first==='edit'){editGate.release();e=await ep;moveGate.release();mv=await mp;}
  else{moveGate.release();mv=await mp;editGate.release();e=await ep;}
  assert.equal(first==='edit'?e.status:mv.status,200);const loser=first==='edit'?mv:e;
  assert.ok([403,409].includes(loser.status));const loserBody=await loser.json();assert.ok(['MOVE_REJECTED','REVISION_CONFLICT'].includes(loserBody.error));
  const winner=await (first==='edit'?e:mv).json();
  assert.equal(await count('ordinary_draft_message_revision'),preRev+1);
  assert.equal(await count('ordinary_draft_message_move'),preMoves+(first==='move'?1:0));
  assert.equal(await count('ordinary_draft_private_messages'),preDM+(first==='move'?1:0));
  assert.equal(await count('ordinary_draft_message_operation'),preOps+(first==='move'?3:1));
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_message_operation WHERE client_operation_id=?').bind(first==='edit'?moveOp:editOp).first()).n,0);
  for(const i of [a,b,c]){
   const rs=await pub(await request(i,'GET',pubPath+'?after=0'));assert.equal(rs.status,200);const data=await rs.json();const msg=data.messages.find(x=>x.messageId===m.messageId);assert.ok(msg);assert.equal(msg.revision,2);assert.equal(msg.state,first==='edit'?'active':'deleted');
   if(first==='edit')assert.equal(msg.content.text,editedText);else{assert.equal(msg.content,null);assert.ok(!JSON.stringify(data).includes(winner.privateMessageId));}
   const ds=await dm(await request(i,'GET',dmPath+'?after=0'));assert.equal(ds.status,200);const privateRows=(await ds.json()).messages;
   if(first==='move'&&(i===a||i===b)){const found=privateRows.filter(x=>x.messageId===winner.privateMessageId);assert.equal(found.length,1);assert.equal(found[0].content.text,originalText);}
   else{assert.ok(!privateRows.some(x=>x.content?.text===originalText||x.content?.text===editedText));}
  }
  const history=await rev(await request(c,'GET',path+'/history'));assert.equal(history.status,200);const historyBody=await history.json();
  assert.equal(historyBody.revision,2);assert.equal(historyBody.state,first==='edit'?'active':'deleted');
  if(first==='edit')assert.deepEqual(historyBody.versions.map(x=>x.text),[originalText,editedText]);else assert.deepEqual(historyBody.versions,[]);
  const snapshot=await businessImage();
  const replayWinner=await (first==='edit'?rev(await editRequest()):move(await moveRequest()));assert.equal(replayWinner.status,200);assert.deepEqual(await replayWinner.json(),winner);
  const replayLoser=await (first==='edit'?move(await moveRequest()):rev(await editRequest()));assert.equal(replayLoser.status,409);
  assert.deepEqual(await businessImage(),snapshot);
  cases.push({label,editStatus:e.status,moveStatus:mv.status,loserCode:loserBody.error,replayLoser:replayLoser.status,barrierBoth:true,canonicalSingleRevision:true,privacy:true,noLoserReceipt:true,replayNoGameWrites:true});
 }
 assert.equal((await db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
 console.log(JSON.stringify({marker:'R53_SIGNED_EDIT_MOVE_NATIVE_D1_BARRIER_PASS',cases,localGeneratedOnly:true,hosted:false}));
}finally{try{if(platform)await platform.dispose();}finally{if(tmp)rmSync(tmp,{recursive:true,force:true});if(sql)sql.close();}}
