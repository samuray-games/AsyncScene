import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,readdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createOrdinaryFictionalEntrypoint} from '../staging/ordinary-fictional-entrypoint-draft.mjs';
import {NPC_REHEARSAL_IDS} from '../staging/ordinary-fictional-npc-rehearsal-draft.mjs';
import {readOrdinaryProgressSnapshot} from '../src/ordinary-progress/ordinary-progress-store.mjs';
const useD1=process.env.ORDINARY_NPC_REHEARSAL_D1==='1';
const dir=mkdtempSync(join(tmpdir(),'npc-rehearsal-')),path=join(dir,'world.sqlite');
let sqlite=useD1?null:new DatabaseSync(path),platform=null,openD1=null;
if(useD1){
 const {getPlatformProxy}=await import('wrangler');
 const cfg=join(dir,'wrangler.json');
 writeFileSync(join(dir,'fixture.mjs'),'export default {fetch(){return new Response("fixture")}};');
 writeFileSync(cfg,JSON.stringify({name:'ordinary-fictional-rehearsal',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-npc-rehearsal',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
 openD1=()=>getPlatformProxy({configPath:cfg,persist:{path:join(dir,'d1')}});
 platform=await openD1();
}
function bind(sql,args=[]){return {sql,args,bind(...v){return bind(sql,v)},run(){const r=sqlite.prepare(sql).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},all(){return {success:true,results:sqlite.prepare(sql).all(...args).map(r=>({...r}))}},first(){const r=sqlite.prepare(sql).get(...args);return r?{...r}:null}}}
const db={prepare(sql){return useD1?platform.env.DB.prepare(sql):bind(sql)},async batch(stmts){if(useD1)return platform.env.DB.batch(stmts);sqlite.exec('BEGIN IMMEDIATE');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.sql)?s.all():s.run());sqlite.exec('COMMIT');return out}catch(e){sqlite.exec('ROLLBACK');throw e}}};
const start=1798000030000,closeAt=start+180000;
let now=start-1000;
const diagnostics=[];
const make=()=>createOrdinaryFictionalEntrypoint({now:()=>now,diagnostic:code=>diagnostics.push(code)});
const origin='https://fictional.example';
const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ORDINARY_STAGING_DATASET:'disposable-fictional-npc-v2',
 ORDINARY_STAGING_NPC_REHEARSAL:'fictional-one-rehearsal-v2',ORDINARY_STAGING_NPC_DIAGNOSTICS:'fictional-npc-diagnostics-v1',ORDINARY_STAGING_NPC_START_MS:String(start),ORDINARY_STAGING_NPC_CLOSE_MS:String(closeAt),
 ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'300000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',
 ADMIN_CONTROL_TOKEN:'fixture-only-unused-control-token'.padEnd(40,'_'),COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
const roster=[['npc_weak',1],['npc_sad',2],['npc_meme',3],['npc_rin',4],['npc_troll',5],['npc_hot',7],['npc_veteran',15],['npc_yuna',9],['npc_queen',12]];
const q=()=>db.prepare('SELECT COUNT(*) AS n FROM gameplay_battles').first();
try{
 const files=[...readdirSync(new URL('../migrations/',import.meta.url)).sort().map(f=>new URL('../migrations/'+f,import.meta.url)),
 ...['identity-session-schema.sql','owner-battle-pair-schema.sql','chat-battle-create-effect.sql','chat-battle-commit-effect.sql'].map(f=>new URL('../production/'+f,import.meta.url)),
 ...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-named-judge-fixture.sql','ordinary-profile-admission-draft.sql','ordinary-challenge-draft.sql','ordinary-signed-move-draft.sql','ordinary-authored-draw-recognition-draft.sql','ordinary-viewer-vote-charge-draft.sql','ordinary-message-operation-draft.sql','ordinary-public-chat-draft.sql','ordinary-private-chat-draft.sql','ordinary-message-revision-draft.sql','ordinary-message-move-draft.sql'].map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url))];
 for(const file of files){
  const sql=readFileSync(file,'utf8');if(!useD1){sqlite.exec(sql);continue;}
  const statements=JSON.parse(execFileSync('python3',['-c',`import sys,sqlite3,json
buffer='';out=[]
for line in sys.stdin:
 for char in line:
  buffer+=char
  if char==';' and sqlite3.complete_statement(buffer):
   out.append(buffer);buffer=''
if buffer.strip() and not all(x.strip().startswith('--') or not x.strip() for x in buffer.splitlines()):raise ValueError("incomplete SQL")
print(json.dumps(out))`],{input:sql,encoding:'utf8'}));
  for(const st of statements){const effective=st.replace(/^\s*(?:--[^\n]*\n\s*)*/,'').trim();if(/^PRAGMA foreign_keys\s*=\s*ON\s*;$/i.test(effective))continue;await db.prepare(st).run();}
 }
 const seed=async([id,inf])=>db.prepare('INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,?,?,?,?,?)').bind(id,'crowd',10,0,0,inf).run();
 for(const p of roster.slice(0,7))await seed(p);
 for(const id of ['worldBank','sink','crowd_pool'])await db.prepare('INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,?,?,?,?,?)').bind(id,'fixture-pool',0,0,0,0).run();
 let app=make();
 // Seven old personal judges cannot start the two-NPC/seven-judge v2 run.
 assert.equal((await app.fetch(new Request(origin+'/v1/me'),env)).status,503);
 await app.scheduled({scheduledTime:start},env);
 assert.deepEqual(diagnostics.splice(0),['scheduled_received','guard_roster','composition_rejected']);
 assert.equal((await q()).n,0);
 for(const p of roster.slice(7))await seed(p);
 const baseline=await readOrdinaryProgressSnapshot(db);
 assert.equal((await app.scheduled({scheduledTime:start},env)).kind,'outside_fixture_window');
 assert.deepEqual(diagnostics.splice(0),['scheduled_received','composition_ready','outside_fixture_window']);
 now=start;
 assert.equal((await app.scheduled({scheduledTime:start+1},env)).kind,'not_fixture_slot');
 assert.deepEqual(diagnostics.splice(0),['scheduled_received','composition_ready','not_fixture_slot']);
 await app.scheduled({scheduledTime:start},{...env,ORDINARY_STAGING_DATASET:'disposable-fictional-v1'});
 assert.deepEqual(diagnostics,[]);
 await app.scheduled({scheduledTime:start+1},{...env,ORDINARY_STAGING_NPC_DIAGNOSTICS:undefined});assert.deepEqual(diagnostics,[]);
 assert.equal((await q()).n,0);
 assert.deepEqual(await readOrdinaryProgressSnapshot(db),baseline);
 const began=await app.scheduled({scheduledTime:start},env);
 assert.equal(began.kind,'start');assert.equal(began.direct.kind,'saved');assert.equal(began.direct.state.recognizedOutcome,'A_WIN');
 assert.equal(began.draw.kind,'vote_pending');assert.equal(began.draw.state.mechanicalOutcome,'DRAW');
 assert.deepEqual(diagnostics.splice(0),['scheduled_received','composition_ready','start_direct_saved','start_draw_pending']);
 assert.equal((await q()).n,2);
 const onStart=await readOrdinaryProgressSnapshot(db);assert.equal(onStart.revision,baseline.revision+1);
 const again=await app.scheduled({scheduledTime:start},env);
 assert.equal(again.direct.kind,'already_saved');assert.equal(again.draw.kind,'vote_pending');
 assert.deepEqual(diagnostics.splice(0),['scheduled_received','composition_ready','start_direct_saved','start_draw_pending']);
 assert.deepEqual(await readOrdinaryProgressSnapshot(db),onStart);
 if(useD1){await platform.dispose();platform=await openD1();}else{sqlite.close();sqlite=new DatabaseSync(path);}
 app=make();now=closeAt;
 const end=await app.scheduled({scheduledTime:closeAt},env);
 assert.equal(end.kind,'close');assert.equal(end.draw.kind,'saved');assert.equal(end.draw.votes.length,7);
 assert.deepEqual(diagnostics.splice(0),['scheduled_received','composition_ready','close_saved']);
 assert.equal(new Set(end.draw.votes.map(v=>v.npcId)).size,7);
 const after=await readOrdinaryProgressSnapshot(db);
 assert.equal(after.revision,baseline.revision+2);
 assert.deepEqual(after.snapshot.settled,[NPC_REHEARSAL_IDS.direct,NPC_REHEARSAL_IDS.draw]);
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gameplay_persons').first()).n,0);
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gameplay_social_votes').first()).n,0);
 const endAgain=await app.scheduled({scheduledTime:closeAt},env);
 assert.equal(endAgain.draw.kind,'already_saved');assert.deepEqual(endAgain.draw.votes,end.draw.votes);
 assert.deepEqual(diagnostics.splice(0),['scheduled_received','composition_ready','close_saved']);
 now=closeAt+180000;
 assert.equal((await app.scheduled({scheduledTime:start},env)).kind,'outside_fixture_window');
 assert.deepEqual(diagnostics.splice(0),['scheduled_received','composition_ready','outside_fixture_window']);
 assert.deepEqual(await readOrdinaryProgressSnapshot(db),after);
 assert.equal((await app.fetch(new Request(origin+'/v1/npc-rehearsal',{method:'POST'}),env)).status,404);
 // A fresh dataset containing a non-fixture person fails closed, with no additional writes.
 await db.prepare('INSERT INTO gameplay_persons(person_id,created_at_ms) VALUES (?,?)').bind('a9000000-0000-4000-8000-000000000001',now).run();
 assert.equal((await app.fetch(new Request(origin+'/v1/me'),env)).status,503);
 assert.equal(await app.scheduled({scheduledTime:closeAt},env),undefined);
 assert.deepEqual(diagnostics.splice(0),['scheduled_received','guard_foreign_fixture','composition_rejected']);
 assert.equal((await q()).n,2);
 // A native creation and its ordinary scope are one transaction. Two
 // simultaneous admissions sharing one ordinary NPC cannot both persist;
 // native expiry releases the actor, without rewriting a lock or balance.
 const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
 const startAt=now+1000,deadlineAt=startAt+60000;
 const makePending=(battleId,a,b)=>{
  const created=lc.createBattle({battleId,createdAt:startAt,deadlineAt,participants:{A:{id:a,role:'crowd'},B:{id:b,role:'crowd'}}});
  assert.ok(created.ok);return created.state;
 };
 const first=makePending('b2000000-0000-4000-8000-000000000003','npc_hot','npc_meme');
 const second=makePending('b2000000-0000-4000-8000-000000000004','npc_sad','npc_hot');
 const insert=state=>db.batch([db.prepare('INSERT INTO gameplay_create_battle VALUES (?,?,?,?)').bind(state.battleId,JSON.stringify(state),JSON.stringify(state.events[0]),startAt),
  db.prepare('INSERT INTO ordinary_draft_battle_scope(battle_id) VALUES (?)').bind(state.battleId)]);
 const concurrent=await Promise.allSettled([insert(first),insert(second)]);
 assert.equal(concurrent.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(concurrent.filter(x=>x.status==='rejected').length,1);
 assert.match(String(concurrent.find(x=>x.status==='rejected').reason),/ORDINARY_PARTICIPANT_BUSY/);
 const winner=concurrent[0].status==='fulfilled'?first:second,loser=winner===first?second:first;
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_battles WHERE battle_id=?').bind(loser.battleId).first()).n,0);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_battle_scope WHERE battle_id=?').bind(loser.battleId).first()).n,0);
 const expireAt=deadlineAt+1,cmd={commandId:winner.battleId+':expire',expectedVersion:winner.version,type:'expire',actorId:'system'};
 const expired=lc.execute(winner,cmd,expireAt);assert.ok(expired.ok);assert.equal(expired.state.phase,'expired');
 const ev=expired.state.events.filter(e=>expired.eventIds.includes(e.eventId));
 await db.prepare('INSERT INTO gameplay_apply_transition VALUES (?,?,?,?,?,?,?,?,?)').bind(winner.battleId,winner.version,cmd.commandId,expired.state.commandReceipts[cmd.commandId].fingerprint,expired.code,JSON.stringify(expired.eventIds),JSON.stringify(expired.state),JSON.stringify(ev),expireAt).run();
 await insert(loser);
 assert.equal((await db.prepare("SELECT COUNT(*) n FROM gameplay_battles WHERE battle_id=? AND phase='created'").bind(loser.battleId).first()).n,1);
 assert.deepEqual(await readOrdinaryProgressSnapshot(db),after);
 console.log(useD1?'ORDINARY_NPC_OCCUPANCY_ATOMIC_D1_PASS':'ORDINARY_NPC_OCCUPANCY_ATOMIC_SQLITE_PASS');
 console.log(useD1?'ORDINARY_FICTIONAL_NPC_REHEARSAL_D1_PASS':'ORDINARY_FICTIONAL_NPC_REHEARSAL_SQLITE_PASS');
}finally{if(platform)await platform.dispose();if(sqlite)sqlite.close();rmSync(dir,{recursive:true,force:true});}
