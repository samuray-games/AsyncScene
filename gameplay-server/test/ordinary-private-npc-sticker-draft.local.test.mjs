import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {createOrdinaryNpcPrivateStickerDraft} from '../src/ordinary-progress/ordinary-npc-private-sticker-draft.mjs';

const dir=mkdtempSync(join(tmpdir(),'fictional-npc-sticker-')),file=join(dir,'fixture.sqlite');
const fixture=n=>readFileSync(new URL('./fixtures/ordinary-progress/'+n,import.meta.url),'utf8');
const owner='ordinary-network-fiction-alpha',person='fiction-alpha',source='11111111-1111-4111-8111-111111111111';
const stamp='2026-12-28T00:00:00.000Z',roster=[{id:'npc_weak',npc:true,role:'crowd'}];
const op={type:'npc-private-sticker.create',clientOperationId:'fixture_npc_sticker_0001',npcId:'npc_weak',content:{stickerId:'046-0001'}};
let sql=new DatabaseSync(file);
function adapter(){const bind=(s,args=[])=>({bind(...v){return bind(s,v)},first(){return sql.prepare(s).get(...args)??null},all(){return{results:sql.prepare(s).all(...args)}},run(){return sql.prepare(s).run(...args)}});return{prepare:s=>bind(s)}}
const make=()=>createOrdinaryNpcPrivateStickerDraft({db:adapter(),ordinaryNpcRoster:roster});
const record=table=>sql.prepare('SELECT * FROM '+table).all();
const snapshot=()=>['ordinary_draft_private_npc_reply','ordinary_draft_progress','ordinary_draft_public_messages'].map(record);
try{
 sql.exec('PRAGMA foreign_keys=ON; CREATE TABLE ordinary_draft_profile_admission(person_id TEXT PRIMARY KEY,actor_id TEXT UNIQUE); CREATE TABLE ordinary_draft_public_messages(message_id TEXT PRIMARY KEY,author_actor_id TEXT,text TEXT,sticker_id TEXT,trophy_battle_id TEXT); CREATE TABLE ordinary_draft_progress(actor_id TEXT PRIMARY KEY,role TEXT,points INTEGER,rep INTEGER);');
 sql.exec(fixture('ordinary-message-operation-draft.sql'));sql.exec(fixture('ordinary-private-npc-reply-draft.sql'));
 sql.prepare('INSERT INTO ordinary_draft_profile_admission VALUES (?,?)').run(person,owner);
 sql.prepare("INSERT INTO ordinary_draft_progress VALUES (?,'citizen',10,0),(?,'crowd',20,0)").run(owner,'npc_weak');
 sql.prepare('INSERT INTO ordinary_draft_public_messages VALUES (?,?,?,NULL,NULL)').run(source,owner,'Фикстура');
 sql.prepare("INSERT INTO ordinary_draft_private_npc_reply VALUES (?,?,'reply',?,?,?,?)").run(owner,source,'22222222-2222-4222-8222-222222222222','npc_weak','Реплика до стикера',stamp);
 const original=snapshot(),seam=make(),parsed=seam.parse(op);
 assert.ok(parsed);seam.prepare(person,parsed,'33333333-3333-4333-8333-333333333333',stamp).run();
 const saved=await seam.readOne(person,parsed);
 assert.deepEqual(saved,{messageId:'33333333-3333-4333-8333-333333333333',kind:'npc-private-sticker',npcId:'npc_weak',npcDisplayName:'Слабак',content:{stickerId:'046-0001'},createdAtServer:stamp});
 assert.deepEqual(await seam.readOwn(person),[saved]);assert.deepEqual(snapshot(),original);
 sql.close();sql=new DatabaseSync(file);sql.exec('PRAGMA foreign_keys=ON');
 const reopened=make();assert.deepEqual(await reopened.readOwn(person),[saved]);
 reopened.prepare(person,reopened.parse(op),'44444444-4444-4444-8444-444444444444','2026-12-28T00:01:00.000Z').run();
 assert.deepEqual(await reopened.readOne(person,parsed),saved);
 assert.deepEqual(await reopened.readOwn(person),[saved]);
 assert.deepEqual(snapshot(),original);assert.equal(record('ordinary_draft_message_operation').length,1);
 console.log('ORDINARY_NPC_PRIVATE_STICKER_STORAGE_RESTART_PASS');
}finally{sql.close();rmSync(dir,{recursive:true,force:true});}
