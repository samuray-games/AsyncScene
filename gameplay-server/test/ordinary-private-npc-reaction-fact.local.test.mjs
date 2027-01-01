import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {createOrdinaryPlayerNpcHistoryDraft,createOrdinaryPlayerNpcPrivateReactionFactDraft} from '../src/ordinary-progress/ordinary-player-npc-history-draft.mjs';
const db=new DatabaseSync(':memory:');
db.exec(`
CREATE TABLE ordinary_draft_result(battle_id TEXT,battle_version INTEGER,sequence INTEGER,recognized_outcome TEXT);
CREATE TABLE ordinary_draft_battle_scope(battle_id TEXT,territory_id TEXT);
CREATE TABLE gameplay_battles(battle_id TEXT,version INTEGER,state_json TEXT,phase TEXT);
CREATE TABLE ordinary_draft_chat_battle_creates(battle_id TEXT,opponent_id TEXT,actor_id TEXT,npc_opponent_id TEXT,created_at_ms INTEGER,genesis_json TEXT);
CREATE TABLE gameplay_battle_persons(battle_id TEXT,side TEXT,person_id TEXT);
CREATE TABLE ordinary_draft_profile_admission(person_id TEXT,display_name TEXT);
CREATE TABLE ordinary_draft_progress(actor_id TEXT,role TEXT);
CREATE TABLE gameplay_battle_text_commits(battle_id TEXT,side TEXT,ordinary_npc_id TEXT,signed_session_id TEXT,signed_nonce TEXT);
CREATE TABLE gameplay_closed_draw_recognition(battle_id TEXT,battle_version INTEGER,recognized_outcome TEXT,vote_id TEXT,social_outcome TEXT);
CREATE TABLE gameplay_social_vote_deadlines(vote_id TEXT,status TEXT,closed_at_ms INTEGER);
CREATE TABLE gameplay_event_outbox(battle_id TEXT,event_id TEXT,version INTEGER,event_type TEXT,created_at_ms INTEGER);
`);
const ins=(table,values)=>db.prepare('INSERT INTO '+table+' VALUES ('+values.map(()=>'?').join(',')+')').run(...values);
for(const person of ['fiction-alpha','fiction-beta','fiction-viewer'])ins('ordinary_draft_profile_admission',[person,person]);
for(const npc of ['npc_hot','npc_veteran','npc_rin','npc_weak','npc_meme','npc_troll'])ins('ordinary_draft_progress',[npc,'crowd']);
let seq=0;
function battle(id,person,npc,outcome,{mechanical=outcome,social='NONE',phase='final',final=true,recognition=false,closed=true,humanB=false,npcCommit=true,createdAt=null}={}){
 seq++;const stamp=1000+seq;
 ins('ordinary_draft_result',[id,1,seq,outcome]);ins('ordinary_draft_battle_scope',[id,'pond']);
 ins('gameplay_battles',[id,1,JSON.stringify({participants:{A:{id:person,role:'citizen'},B:{id:npc,role:'crowd'}},mechanicalOutcome:mechanical,socialOutcome:social,recognizedOutcome:outcome}),phase]);
 ins('ordinary_draft_chat_battle_creates',[id,null,person,npc,createdAt??stamp-1,JSON.stringify({battleId:id,participants:{A:{id:person,role:'citizen'},B:{id:npc,role:'crowd'}}})]);ins('gameplay_battle_persons',[id,'A',person]);
 if(humanB)ins('gameplay_battle_persons',[id,'B','fiction-beta']);
 if(npcCommit)ins('gameplay_battle_text_commits',[id,'B',npc,null,null]);
 if(final)ins('gameplay_event_outbox',[id,id+':final',1,'battle.finalized',stamp]);
 if(recognition){ins('gameplay_closed_draw_recognition',[id,1,outcome,id+':vote',social]);ins('gameplay_social_vote_deadlines',[id+':vote',closed?'closed':'open',stamp]);}
 return stamp;
}
const hot=battle('hot-battle','fiction-alpha','npc_hot','A_WIN');
const veteran=battle('veteran-battle','fiction-alpha','npc_veteran','B_WIN');
const rin=battle('rin-battle','fiction-alpha','npc_rin','DRAW');
const weak=battle('weak-battle','fiction-alpha','npc_weak','A_WIN',{mechanical:'DRAW',social:'A_SUPPORT',phase:'revealed',final:false,recognition:true});
const beta=battle('beta-battle','fiction-beta','npc_hot','B_WIN');
const unfinishedHot=battle('unfinished-hot','fiction-alpha','npc_hot','B_WIN',{phase:'revealed',final:false});
battle('unclosed-meme','fiction-alpha','npc_meme','A_WIN',{mechanical:'DRAW',phase:'revealed',final:false,recognition:true,closed:false});
battle('human-b-troll','fiction-alpha','npc_troll','A_WIN',{humanB:true});
battle('no-npc-commit','fiction-alpha','npc_meme','B_WIN',{npcCommit:false});
const wrap={prepare(sql){return {bind(...args){return {all:async()=>({results:db.prepare(sql).all(...args)})}}}}};
const read=createOrdinaryPlayerNpcPrivateReactionFactDraft(wrap);
const before=db.prepare('SELECT total_changes() AS n').get().n;
for(const [person,npc,block,id,completedAt] of [
 ['fiction-alpha','npc_veteran','victory','veteran-battle',veteran],
 ['fiction-alpha','npc_rin','neutral','rin-battle',rin],
 ['fiction-alpha','npc_weak','defeat','weak-battle',weak],
 ['fiction-beta','npc_hot','victory','beta-battle',beta],
]){
 const fact=await read(person,npc);assert.deepEqual(fact,{npcId:npc,block,battleId:id,completedAt});
 assert.ok(Object.isFrozen(fact));
}
// The latest same pair is unfinished now; only the earlier as-of source
// before that encounter existed may see the old completed result.
assert.equal(await read('fiction-alpha','npc_hot'),null);
assert.deepEqual(await read('fiction-alpha','npc_hot',hot+1),{npcId:'npc_hot',block:'defeat',battleId:'hot-battle',completedAt:hot});
assert.equal(await read('fiction-alpha','npc_hot',unfinishedHot-1),null); // equal creation boundary
assert.equal(await read('fiction-alpha','npc_hot',unfinishedHot),null);
assert.equal(await read('fiction-viewer','npc_hot'),null);
assert.equal(await read('fiction-alpha','npc_meme'),null);
assert.equal(await read('fiction-alpha','npc_troll'),null);
assert.equal(await read('fiction-alpha','unknown-npc'),null);
assert.equal(await read(null,'npc_hot'),null);
const ownHistory=await createOrdinaryPlayerNpcHistoryDraft(wrap)('fiction-alpha');
assert.equal(ownHistory.length,4);assert.ok(ownHistory.every(x=>!Object.hasOwn(x,'block')&&!Object.hasOwn(x,'npcId')));
assert.equal(db.prepare('SELECT total_changes() AS n').get().n,before);
// A completion arriving after the immutable source does not resurrect the old
// result or expose the new one to that source.
db.prepare("UPDATE gameplay_battles SET phase='final' WHERE battle_id='unfinished-hot'").run();
ins('gameplay_event_outbox',['unfinished-hot','unfinished-hot:final',1,'battle.finalized',2000]);
assert.equal(await read('fiction-alpha','npc_hot',unfinishedHot),null);
assert.equal(await read('fiction-alpha','npc_hot',2000),null);
assert.deepEqual(await read('fiction-alpha','npc_hot',2001),{npcId:'npc_hot',block:'victory',battleId:'unfinished-hot',completedAt:2000});
// Equal-time competing receipts are intentionally not resolved by arbitrary ID.
battle('equal-hot','fiction-alpha','npc_hot','A_WIN',{createdAt:unfinishedHot-1});
assert.equal(await read('fiction-alpha','npc_hot',2001),null);
console.log('ORDINARY_PRIVATE_NPC_FACT_SQLITE_PASS');
db.close();
