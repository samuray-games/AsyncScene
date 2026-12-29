import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {createOrdinaryPrivateNpcReplyProducerDraft} from '../src/ordinary-progress/ordinary-private-npc-reply-producer-draft.mjs';
import {createOwnOrdinaryPrivateNpcRepliesDraft} from '../src/ordinary-progress/ordinary-private-npc-reply-draft.mjs';
import {createOrdinaryPrivateNpcPendingDraft} from '../src/ordinary-progress/ordinary-private-npc-pending-draft.mjs';
const root=mkdtempSync(join(tmpdir(),'fictional-npc-private-producer-'));
const read=f=>readFileSync(new URL('./fixtures/ordinary-progress/'+f,import.meta.url),'utf8');
const source='11111111-1111-4111-8111-111111111111',owner='ordinary-network-fiction-alpha',person='fiction-alpha';
const repertoire=[['npc_weak',1],['npc_sad',2],['npc_meme',3],['npc_rin',4],['npc_troll',5],['npc_hot',7],['npc_yuna',9],['npc_queen',12],['npc_veteran',15]];
const DENOM=9007199254740992;
const ins=(db,table,values)=>db.prepare('INSERT INTO '+table+' VALUES ('+values.map(()=>'?').join(',')+')').run(...values);
function adapter(sql){const bind=(s,args=[])=>({bind(...v){return bind(s,v)},first(){return sql.prepare(s).get(...args)??null},all(){return {results:sql.prepare(s).all(...args)}},run(){const r=sql.prepare(s).run(...args);return {success:true,meta:{changes:Number(r.changes)}}}});return {prepare(s){return bind(s)}}}
function terminal(db,id,outcome,stamp,sequence,npc="npc_hot"){
 ins(db,'ordinary_draft_result',[id,1,sequence,outcome]);ins(db,'ordinary_draft_battle_scope',[id,'pond']);
 ins(db,'gameplay_battles',[id,1,JSON.stringify({participants:{A:{id:person,role:'citizen'},B:{id:npc,role:'crowd'}},mechanicalOutcome:outcome,socialOutcome:'NONE',recognizedOutcome:outcome}),'final']);
 ins(db,'ordinary_draft_chat_battle_creates',[id,null,person,npc,stamp-1,JSON.stringify({battleId:id,participants:{A:{id:person,role:'citizen'},B:{id:npc,role:'crowd'}}})]);ins(db,'gameplay_battle_persons',[id,'A',person]);ins(db,'gameplay_battle_text_commits',[id,'B',npc,null,null]);
 ins(db,'gameplay_event_outbox',[id,id+':final',1,'battle.finalized',stamp]);
}
function create(file,roll,{unknown=false,unfinished=false}={}){
 const db=new DatabaseSync(file);db.exec('PRAGMA foreign_keys=ON');
 db.exec(`
 CREATE TABLE ordinary_draft_result(battle_id TEXT,battle_version INTEGER,sequence INTEGER,recognized_outcome TEXT);
 CREATE TABLE ordinary_draft_battle_scope(battle_id TEXT,territory_id TEXT);
 CREATE TABLE gameplay_battles(battle_id TEXT,version INTEGER,state_json TEXT,phase TEXT);
 CREATE TABLE ordinary_draft_chat_battle_creates(battle_id TEXT,opponent_id TEXT,actor_id TEXT,npc_opponent_id TEXT,created_at_ms INTEGER,genesis_json TEXT);
 CREATE TABLE gameplay_battle_persons(battle_id TEXT,side TEXT,person_id TEXT);
 CREATE TABLE ordinary_draft_profile_admission(person_id TEXT PRIMARY KEY,actor_id TEXT UNIQUE,display_name TEXT);
 CREATE TABLE ordinary_draft_progress(actor_id TEXT PRIMARY KEY,role TEXT,influence INTEGER);
 CREATE TABLE gameplay_battle_text_commits(battle_id TEXT,side TEXT,ordinary_npc_id TEXT,signed_session_id TEXT,signed_nonce TEXT);
 CREATE TABLE gameplay_closed_draw_recognition(battle_id TEXT,battle_version INTEGER,recognized_outcome TEXT,vote_id TEXT,social_outcome TEXT);
 CREATE TABLE gameplay_social_vote_deadlines(vote_id TEXT,status TEXT,closed_at_ms INTEGER);
 CREATE TABLE gameplay_event_outbox(battle_id TEXT,event_id TEXT,version INTEGER,event_type TEXT,created_at_ms INTEGER);
 CREATE TABLE ordinary_draft_public_messages(message_id TEXT PRIMARY KEY,author_actor_id TEXT,created_at_server TEXT,text TEXT,sticker_id TEXT,trophy_battle_id TEXT);
 `);
 db.exec(read('ordinary-private-npc-reply-draft.sql'));db.exec(read('ordinary-private-npc-pending-draft.sql'));
 ins(db,'ordinary_draft_profile_admission',[person,owner,'Альфа']);ins(db,'ordinary_draft_profile_admission',['fiction-beta','ordinary-network-fiction-beta','Бета']);
 for(const [id,influence] of repertoire){if(unknown&&id==='npc_rin')continue;ins(db,'ordinary_draft_progress',[id,'crowd',influence]);}
 terminal(db,'prior-fight','A_WIN',1000,1);
 if(unfinished){
  const id='unfinished-at-source';
  const genesis={battleId:id,participants:{A:{id:person,role:'citizen'},B:{id:'npc_hot',role:'crowd'}}};
  ins(db,'ordinary_draft_chat_battle_creates',[id,null,person,'npc_hot',1500,JSON.stringify(genesis)]);
  ins(db,'ordinary_draft_battle_scope',[id,'pond']);
  ins(db,'gameplay_battles',[id,1,JSON.stringify({...genesis,mechanicalOutcome:'B_WIN',socialOutcome:'NONE',recognizedOutcome:'B_WIN'}),'revealed']);
  ins(db,'gameplay_battle_persons',[id,'A',person]);ins(db,'gameplay_battle_text_commits',[id,'B','npc_hot',null,null]);
 }else if(!unknown)terminal(db,'unrelated-before-source','B_WIN',1700,2,'npc_rin');
 const samples=[Math.floor(roll*DENOM),Math.floor(0.75*DENOM)];
 db.function('random',()=>{assert.ok(samples.length);return samples.shift()});
 ins(db,'ordinary_draft_public_messages',[source,owner,new Date(2000).toISOString(),'ФИКСТУРА ТЕКСТА',null,null,1]);
 assert.equal(samples.length,0);
 // Later producer must never use the mutable RNG again.
 db.function('random',()=>{throw Error('unexpected reroll')});
 return db;
}
const owners=new Map([[person,{personId:person,role:'citizen'}],['fiction-beta',{personId:'fiction-beta',role:'citizen'}]]);
const producer=db=>createOrdinaryPrivateNpcReplyProducerDraft({db:adapter(db),resolveOrdinaryAdmission:id=>owners.get(id)});
const mailbox=db=>createOwnOrdinaryPrivateNpcRepliesDraft(adapter(db));
const pending=db=>createOrdinaryPrivateNpcPendingDraft(adapter(db));
const count=db=>db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_private_npc_reply').get().n;
try{
 const chosen=10.5/21,control=create(join(root,'control.sqlite'),chosen);
 assert.deepEqual(await mailbox(control)(person),[]);assert.equal(count(control),0);
 assert.ok(await pending(control)(source));assert.deepEqual(await producer(control)(source),{kind:'committed'});
 const expected=(await mailbox(control)(person))[0];
 assert.equal(expected.npcId,'npc_hot');assert.equal(expected.text,'спор: шум упал');assert.equal(count(control),1);assert.equal(await pending(control)(source),null);control.close();
 const file=join(root,'restart.sqlite');let crash=create(file,chosen);
 assert.deepEqual(await mailbox(crash)(person),[]);assert.ok(await pending(crash)(source));crash.close();
 crash=new DatabaseSync(file);crash.exec('PRAGMA foreign_keys=ON');crash.function('random',()=>{throw Error('unexpected reroll after restart')});
 crash.prepare('UPDATE ordinary_draft_progress SET influence=15 WHERE actor_id=?').run('npc_hot');
 terminal(crash,'future-fight','B_WIN',3000,3);
 const result=await Promise.all([producer(crash)(source),producer(crash)(source)]);
 assert.ok(result.some(x=>x.kind==='committed'));assert.equal(count(crash),1);
 assert.deepEqual(await mailbox(crash)(person),[expected]);assert.deepEqual(await mailbox(crash)('fiction-beta'),[]);
 assert.deepEqual(await producer(crash)(source),{kind:'no-pending'});assert.equal(await pending(crash)(source),null);assert.equal(count(crash),1);crash.close();
 const unfinished=create(join(root,'unfinished.sqlite'),chosen,{unfinished:true});
 // The source has already captured its deterministic choice. The newer pair
 // encounter completes only afterwards, before the deferred producer runs.
 unfinished.prepare("UPDATE gameplay_battles SET phase='final' WHERE battle_id='unfinished-at-source'").run();
 ins(unfinished,'ordinary_draft_result',['unfinished-at-source',1,2,'B_WIN']);
 ins(unfinished,'gameplay_event_outbox',['unfinished-at-source','unfinished-at-source:final',1,'battle.finalized',3000]);
 assert.deepEqual(await producer(unfinished)(source),{kind:'committed'});
 assert.deepEqual(await mailbox(unfinished)(person),[]);
 assert.equal(unfinished.prepare('SELECT decision FROM ordinary_draft_private_npc_reply').get().decision,'none');
 assert.equal(await pending(unfinished)(source),null);
 assert.deepEqual(await producer(unfinished)(source),{kind:'no-pending'});unfinished.close();
 const none=create(join(root,'none.sqlite'),20.5/21);assert.deepEqual(await producer(none)(source),{kind:'committed'});
 assert.deepEqual(await mailbox(none)(person),[]);assert.equal(none.prepare('SELECT decision FROM ordinary_draft_private_npc_reply').get().decision,'none');
 assert.deepEqual(await producer(none)(source),{kind:'no-pending'});none.close();
 const unknown=create(join(root,'unknown.sqlite'),chosen,{unknown:true});assert.deepEqual(await producer(unknown)(source),{kind:'uncomputed'});
 assert.equal(count(unknown),0);assert.ok(await pending(unknown)(source));unknown.close();
 const revoked=create(join(root,'revoked.sqlite'),chosen);owners.delete(person);
 assert.deepEqual(await producer(revoked)(source),{kind:'uncomputed'});assert.equal(count(revoked),0);assert.ok(await pending(revoked)(source));revoked.close();
 console.log('ORDINARY_PRIVATE_NPC_PRODUCER_RESTART_SQLITE_PASS');
}finally{rmSync(root,{recursive:true,force:true});}
