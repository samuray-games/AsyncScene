import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdtempSync,rmSync,readdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {completeSqlStatements} from './fixtures/ordinary-progress/complete-sql-statements.local.mjs';
import {registerScopedOrdinaryFixture,runJointFixtureTransition,runJointFixtureVoteClose} from '../src/ordinary-progress/ordinary-joint-draft.local.mjs';
import {createOrdinaryBattlePersistence} from '../src/ordinary-progress/ordinary-battle-persistence.mjs';
import {readOrdinaryProgressSnapshot} from '../src/ordinary-progress/ordinary-progress-store.mjs';
await import('../../docs/conflict/tactical-resolver.js');
await import('../../docs/conflict/tactical-lifecycle.js');
const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const config=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8')).config;
const A='fictional_daily_actor',B='npc_daily_opponent',T=Date.parse('2026-12-28T00:00:00Z'),DAY=86400000;
const migrations=new URL('../migrations/',import.meta.url);
const files=[...readdirSync(migrations).sort().map(f=>new URL(f,migrations)),...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-daily-rep-utc-draft.sql'].map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url))];
const row=(db,q,...v)=>db.prepare(q).bind(...v).first();
async function seed(db){
 for(const f of files)for(const s of completeSqlStatements(readFileSync(f,'utf8'))){if(/^PRAGMA foreign_keys\s*=\s*ON/i.test(s.trim()))continue;await db.prepare(s).run();}
 for(const [id,role,points,rep,inf] of [[A,'citizen',100,14,0],[B,'crowd',100,10,1],['worldBank','pool',0,0,0],['crowd_pool','pool',0,1000,0],['daily_pool','pool',0,1,0]])
  await db.prepare('INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence,weekly,awards_known,week_start) VALUES (?,?,?,?,0,?,0,1,0)').bind(id,role,points,rep,inf).run();
}
function connect(path){
 const sq=new DatabaseSync(path);sq.exec('PRAGMA foreign_keys=ON');
 const bind=(sql,args=[])=>({sql,args,bind(...a){return bind(sql,a)},run(){const r=sq.prepare(sql).run(...args);return {success:true,meta:{changes:Number(r.changes)}};},all(){return {results:sq.prepare(sql).all(...args)}},first(){return sq.prepare(sql).get(...args)??null}});
 return {db:{prepare:s=>bind(s),async batch(stmts){sq.exec('BEGIN IMMEDIATE');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.sql)?s.all():s.run());sq.exec('COMMIT');return out}catch(e){sq.exec('ROLLBACK');throw e}}},close:()=>sq.close()};
}
async function prepareBattle(db,id,at,win){
 const created=at-10;
 let r=lc.createBattle({battleId:id,createdAt:created,deadlineAt:at+60000,participants:{A:{id:A,role:'citizen'},B:{id:B,role:'crowd'}}});assert.ok(r.ok);let state=r.state;
 await db.prepare('INSERT INTO gameplay_create_battle(battle_id,initial_state_json,creation_event_json,trusted_now_ms) VALUES (?,?,?,?)').bind(id,JSON.stringify(state),JSON.stringify(state.events[0]),created).run();
 const transition=(cmd,result,when)=>db.prepare('INSERT INTO gameplay_apply_transition(battle_id,expected_version,command_id,fingerprint,receipt_code,receipt_event_ids_json,next_state_json,events_json,trusted_now_ms) VALUES (?,?,?,?,?,?,?,?,?)').bind(id,state.version,cmd.commandId,'fixture-'+cmd.commandId,result.code,JSON.stringify(result.eventIds),JSON.stringify(result.state),JSON.stringify(result.state.events.filter(x=>result.eventIds.includes(x.eventId))),when);
 for(const [type,actor,selection] of [['commit',A,{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:win?'S':'C',role:'citizen'}],['commit',B,{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:win?'C':'S',role:'crowd'}],['reveal','system',null]]){
  const cmd={type,actorId:actor,participantId:actor==='system'?null:actor,commandId:type+':'+actor,expectedVersion:state.version,...(selection?{selection}:{})};
  r=lc.execute(state,cmd,at-1);assert.ok(r.ok,JSON.stringify(r));await transition(cmd,r,at-1).run();state=r.state;
 }
 assert.equal(state.mechanicalOutcome,win?'A_WIN':'B_WIN');
 const cmd={type:'finalize',actorId:'system',participantId:null,commandId:'finalize',expectedVersion:state.version,recognizedOutcome:state.mechanicalOutcome};r=lc.execute(state,cmd,at);assert.ok(r.ok);
 return {state:r.state,stmt:transition(cmd,r,at)};
}
async function scenario(t,db,reopen=async()=>db){
 await seed(db);
 const snap=()=>readOrdinaryProgressSnapshot(db,{dailyRepUtcDraft:true});
 const daily=()=>db.prepare('SELECT * FROM ordinary_draft_daily_rep_attempt ORDER BY day_key').all();
 const pool=()=>row(db,"SELECT rep FROM ordinary_draft_progress WHERE actor_id='daily_pool'");
 const actor=()=>row(db,'SELECT rep,influence FROM ordinary_draft_progress WHERE actor_id=?',A);
 const finish=async(id,at,win,enabled=true,clock=at)=>{const b=await prepareBattle(db,id,at,win);registerScopedOrdinaryFixture(db,{dailyRepUtcDraft:enabled,runNativeTransition(stmt,state,nowMs){return createOrdinaryBattlePersistence(db,{...config,nowMs,dailyRepUtcDraft:enabled}).runNativeTransition(stmt,state);}},()=>clock+(enabled?DAY:0));await runJointFixtureTransition(db,b.stmt,b.state,at);return b;};
 const before=await snap();
 const first=await finish('utc-first',T-1,true);
 assert.deepEqual({...await actor()},{rep:0,influence:1});
 assert.equal((await pool()).rep,0);assert.equal((await daily()).results[0].day_key,'2026-12-27');
 assert.equal((await daily()).results[0].gross_rep,1);
 assert.equal((await snap()).snapshot.ledger.filter(x=>x.reason==='rep_daily_bonus').length,1);
 const second=await finish('utc-empty',T,false);
 assert.equal((await daily()).results[1].day_key,'2026-12-28');assert.equal((await daily()).results[1].gross_rep,0);
 db=await reopen(db);
 await db.prepare("UPDATE ordinary_draft_progress SET rep=2 WHERE actor_id='daily_pool'").run();
 await finish('utc-same-day',T+1000,true);
 assert.equal((await pool()).rep,2);assert.equal((await daily()).results.length,2);
 const mismatch=await prepareBattle(db,'utc-clock-mismatch',T+DAY,true);
 const prior=await snap();
 await assert.rejects(createOrdinaryBattlePersistence(db,{...config,nowMs:T+DAY+1,dailyRepUtcDraft:true}).runNativeTransition(mismatch.stmt,mismatch.state));
 assert.deepEqual(await snap(),prior);assert.equal((await row(db,"SELECT phase FROM gameplay_battles WHERE battle_id='utc-clock-mismatch'")).phase,'revealed');
 await createOrdinaryBattlePersistence(db,{...config,nowMs:T+DAY,dailyRepUtcDraft:true}).runNativeTransition(mismatch.stmt,mismatch.state);
 assert.equal((await daily()).results.length,3);assert.equal((await pool()).rep,1);
 const after=await snap();
 await assert.rejects(async()=>db.prepare('UPDATE ordinary_draft_daily_rep_attempt SET gross_rep=0 WHERE battle_id=?').bind('utc-first').run());
 await assert.rejects(async()=>db.prepare('DELETE FROM ordinary_draft_daily_rep_attempt WHERE battle_id=?').bind('utc-first').run());
 assert.deepEqual(await snap(),after);
 await assert.rejects(createOrdinaryBattlePersistence(db,{...config,nowMs:T+2*DAY,dailyRepUtcDraft:true}).runNativeTransition(first.stmt,first.state));
 assert.deepEqual(await snap(),after);
 await finish('utc-off',T+2*DAY,true,false);
 assert.equal((await daily()).results.length,3);assert.equal((await pool()).rep,1);
 assert.equal((await snap()).snapshot.settled.length,before.snapshot.settled.length+5);
 t.diagnostic('DAILY_UTC_NATIVE_DIRECT '+JSON.stringify({attempts:(await daily()).results,rep:await actor(),pool:await pool(),replayUnchanged:true,wrongClockRollback:true,driftingFixtureClockIgnored:true,flagOff:true}));
}
test('SQLite native final transitions, UTC boundary, funded/empty, restart, replay and exact clock',async t=>{
 const d=mkdtempSync(join(tmpdir(),'ordinary-daily-utc-')),path=join(d,'fictional.sqlite');let h=connect(path);
 try{await scenario(t,h.db,async()=>{h.close();h=connect(path);return h.db;});}finally{h.close();rmSync(d,{recursive:true,force:true});}
});
test('local workerd D1 same native final transitions',async t=>{
 const {getPlatformProxy}=await import('wrangler');
 const d=mkdtempSync(join(tmpdir(),'ordinary-daily-utc-d1-')),cfg=join(d,'wrangler.json');
 writeFileSync(join(d,'fixture.mjs'),'export default {fetch(){return new Response("fixture")}};');
 writeFileSync(cfg,JSON.stringify({name:'ordinary-daily-utc-fictional',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-daily-utc',database_id:'00000000-0000-4000-8000-000000000015',remote:false}]}));
 const proxy=await getPlatformProxy({configPath:cfg,persist:false,remoteBindings:false});
 try{await scenario(t,proxy.env.DB);}finally{await proxy.dispose();rmSync(d,{recursive:true,force:true});}
});

test('local registered composition uses native captured clock rather than sampling later fixture clock',async()=>{
 const db={},calls=[];
 const fake={dailyRepUtcDraft:true,runNativeTransition(_stmt,_s,ms){calls.push(ms);},runNativeVoteClose(_stmts,_id,_winner,ms){calls.push(ms);}};
 let samples=0;
 registerScopedOrdinaryFixture(db,fake,()=>{samples++;return T+DAY;});
 await runJointFixtureTransition(db,{}, {},T-1);
 await runJointFixtureVoteClose(db,[],'fixture-vote','A',null,T);
 assert.deepEqual(calls,[T-1,T]);assert.equal(samples,0);
 // Off mode preserves the original injected-clock convention.
 registerScopedOrdinaryFixture(db,{...fake,dailyRepUtcDraft:false},()=>{samples++;return T+DAY;});
 await runJointFixtureTransition(db,{}, {},T-1);
 await runJointFixtureVoteClose(db,[],'fixture-vote','A',null,T);
 assert.deepEqual(calls,[T-1,T,T+DAY,T+DAY]);assert.equal(samples,2);
});
