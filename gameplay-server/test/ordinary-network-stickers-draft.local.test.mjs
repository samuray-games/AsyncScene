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

const origin='https://ordinary-stickers.example',now=Date.now(),settings={maxClockSkewMs:60000,maxBodyBytes:16384};
const useD1=process.env.ORDINARY_NETWORK_STICKERS_WORKERD==='1';
const sql=useD1?null:new DatabaseSync(':memory:');
let platform=null,tmp=null,db;
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const files=[...readdirSync(new URL('../migrations/',import.meta.url)).sort().map(name=>'../migrations/'+name),'../production/identity-session-schema.sql',...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-message-operation-draft.sql','ordinary-public-chat-draft.sql','ordinary-private-chat-draft.sql','ordinary-message-revision-draft.sql','ordinary-message-move-draft.sql'].map(name=>'./fixtures/ordinary-progress/'+name)];
if(useD1){
 const {getPlatformProxy}=await import('wrangler');
 tmp=mkdtempSync(join(tmpdir(),'ordinary-stickers-d1-'));
 const configPath=join(tmp,'wrangler.json');
 writeFileSync(join(tmp,'fixture.mjs'),'export default {fetch(){return new Response("disposable ordinary public chat")}};');
 writeFileSync(configPath,JSON.stringify({name:'ordinary-stickers-fixture',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-move',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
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
 const publicSticker={type:'message.create',clientOperationId:'sticker_public_create_0001',content:{stickerId:'046-0001'}};
 const privateSticker={type:'message.create',clientOperationId:'sticker_private_create_0001',recipientActorId:actor(b),content:{stickerId:'046-0012'}};
 const create=(handler,i,n,path,body)=>request(i,n,'POST',path,body).then(handler);
 const list=(handler,i,n,path)=>request(i,n,'GET',path+'?after=0&revisionAfter=0').then(handler);
 const ack=await create(pub,a,4,pubPath,publicSticker);assert.equal(ack.status,200);const p=(await ack.json()).message;
 assert.equal(p.kind,'sticker');assert.deepEqual(p.content,{stickerId:'046-0001'});assert.equal(p.revision,1);
 assert.equal((await (await create(pub,a,5,pubPath,publicSticker)).json()).message.messageId,p.messageId);
 for(const [i,n] of [[a,6],[b,7],[c,8]])assert.deepEqual((await (await list(pub,i,n,pubPath)).json()).messages,[p]);
 assert.notEqual((await create(pub,a,9,pubPath,{...publicSticker,content:{stickerId:'046-0002'}})).status,200);
 assert.equal((await create(pub,a,10,pubPath,{...publicSticker,clientOperationId:'sticker_public_invalid_0001',content:{stickerId:'046-0013'}})).status,400);
 assert.equal((await create(pub,a,11,pubPath,{...publicSticker,clientOperationId:'sticker_public_invalid_0002',content:{stickerId:'046-0001',url:'https://example.invalid/image'}})).status,400);
 assert.notEqual((await create(pub,pilot,12,pubPath,{...publicSticker,clientOperationId:'sticker_public_pilot_0001'})).status,200);
 const dmAck=await create(dm,a,13,dmPath,privateSticker);assert.equal(dmAck.status,200);const q=(await dmAck.json()).message;
 assert.notEqual(q.messageId,p.messageId);assert.equal(q.kind,'sticker');assert.deepEqual(q.content,{stickerId:'046-0012'});
 assert.equal((await (await create(dm,a,14,dmPath,privateSticker)).json()).message.messageId,q.messageId);
 for(const [i,n] of [[a,15],[b,16]])assert.deepEqual((await (await list(dm,i,n,dmPath)).json()).messages,[q]);
 assert.deepEqual((await (await list(dm,c,17,dmPath)).json()).messages,[]);
 assert.deepEqual((await (await list(pub,c,18,pubPath)).json()).messages,[p]);
 await db.prepare('INSERT INTO ordinary_draft_dm_blocks VALUES (?,?)').bind(actor(b),actor(a)).run();
 assert.notEqual((await create(dm,a,19,dmPath,{...privateSticker,clientOperationId:'sticker_private_block_0001'})).status,200);
 assert.notEqual((await create(dm,a,20,dmPath,{...privateSticker,clientOperationId:'sticker_private_pilot_0001',recipientActorId:actor(pilot)})).status,200);
 assert.notEqual((await create(dm,a,21,dmPath,{...privateSticker,clientOperationId:publicSticker.clientOperationId})).status,200);
 const pPath='/v1/ordinary/messages/'+p.messageId,qPath='/v1/ordinary/messages/'+q.messageId;
 assert.equal((await rev(await request(a,22,'PATCH',pPath,{clientOperationId:'sticker_edit_denied_0001',expectedRevision:1,content:{text:'not a text message'}}))).status,404);
 assert.equal((await rev(await request(a,23,'DELETE',qPath,{clientOperationId:'sticker_delete_denied_0001',expectedRevision:1}))).status,404);
 assert.equal((await rev(await request(c,24,'GET',qPath+'/history'))).status,404);
 assert.equal((await move(await request(a,25,'POST',pPath+'/move-to-dm',{clientOperationId:'sticker_move_denied_0001',expectedRevision:1,recipientActorId:actor(b)}))).status,404);
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_message_operation').first()).n,2);
 assert.equal((await db.prepare('SELECT text,sticker_id FROM ordinary_draft_public_messages').first()).text,null);
 assert.equal((await db.prepare('SELECT text,sticker_id FROM ordinary_draft_private_messages').first()).text,null);
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_message_revision').first()).n,0);
 console.log(useD1?'ORDINARY_NETWORK_STICKERS_SIGNED_D1_PASS':'ORDINARY_NETWORK_STICKERS_SIGNED_SQLITE_PASS');
}finally{try{if(platform)await platform.dispose();}finally{if(tmp)rmSync(tmp,{recursive:true,force:true});if(sql)sql.close();}}
