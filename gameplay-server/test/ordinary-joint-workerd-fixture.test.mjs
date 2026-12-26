import {completeSqlStatements} from './fixtures/ordinary-progress/complete-sql-statements.local.mjs';
// Explicit temporary local workerd D1 fixture; no production database name,
// account ID, credentials, remote bindings, route or deployment.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {getPlatformProxy} from 'wrangler';
import {registerOrdinaryJointFixture,runJointFixtureTransition,runJointFixtureVoteClose} from '../src/ordinary-progress/ordinary-joint-draft.local.mjs';
import {createOrdinaryBattlePersistence} from '../src/ordinary-progress/ordinary-battle-persistence.mjs';
import {createOrdinaryProgressStore} from '../src/ordinary-progress/ordinary-progress-store.mjs';
import {createOrdinaryNetworkEntry} from '../src/ordinary-progress/ordinary-network-entry.mjs';
const schemaDir=new URL('./fixtures/ordinary-progress/',import.meta.url);
const statements=file=>completeSqlStatements(readFileSync(new URL(file,schemaDir),'utf8'));
const {config,cases}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
async function open(t,previous){
 const dir=mkdtempSync(join(tmpdir(),'ordinary-workerd-d1-'));
 const configPath=join(dir,'wrangler.json');
 writeFileSync(join(dir,'fixture.mjs'),'export default {fetch(){return new Response("fictional local fixture")}};');
 writeFileSync(configPath,JSON.stringify({name:"ordinary-progress-fictional-fixture",main:"fixture.mjs",compatibility_date:"2026-12-24",workers_dev:false,d1_databases:[{binding:"DB",database_name:"fictional-ordinary-draft",database_id:"00000000-0000-4000-8000-000000000001",remote:false}]}));
 const platform=await getPlatformProxy({configPath,persist:false});
 t.after(async()=>{await platform.dispose();rmSync(dir,{recursive:true,force:true});});
 const db=platform.env.DB;
 for(const sql of [...statements('ordinary-storage-draft.sql'),...statements('ordinary-d1-revision-draft.sql')])await db.prepare(sql).run();
 const prep=(sql,...args)=>db.prepare(sql).bind(...args);
 const seed=[];
 for(const p of previous.players){
  seed.push(prep('INSERT INTO ordinary_draft_progress VALUES (?,?,?,?,?,?,?,?,?)',p.actorId,p.role,p.points,p.rep,p.wins,p.influence,previous.localWeekly[p.actorId]??null,Object.hasOwn(previous.localWinAwards||{},p.actorId)?1:0,previous.localWeekStart?.[p.actorId]??null));
  for(const threshold of previous.localWinAwards?.[p.actorId]||[])seed.push(prep('INSERT INTO ordinary_draft_win_award VALUES (?,?)',p.actorId,threshold));
 }
 for(const [i,b] of previous.settled.entries()){
  const winner=previous.localRecognizedWins?.[b]??null;
  seed.push(prep('INSERT INTO ordinary_draft_result VALUES (?,?,?,?,?,?)',b,null,winner,winner,null,i+1));
 }
 for(const [i,e] of previous.ledger.entries())seed.push(prep('INSERT INTO ordinary_draft_ledger VALUES (?,?,?,?,?,?,?,?)',e.entryId,e.relatedEvent,i+1,e.source,e.receiver,e.amount,e.reason,e.field));
 await db.batch(seed);
 return db;
}
// One read-only batch supplies the coherent ordinary fixture snapshot plus
// its revision for the pure asynchronous plan; no separate live data reads.
async function read(db){
 const [p,l,r,a,v]=await db.batch([
  db.prepare('SELECT actor_id AS actorId,role,points,rep,wins,influence,weekly,awards_known AS awardsKnown,week_start AS weekStart FROM ordinary_draft_progress ORDER BY rowid'),
  db.prepare('SELECT entry_id AS entryId,source_id AS source,target_id AS receiver,amount,reason,battle_id AS relatedEvent,currency AS field FROM ordinary_draft_ledger ORDER BY sequence'),
  db.prepare('SELECT battle_id AS battleId,citizen_winner_id AS citizenWinnerId FROM ordinary_draft_result ORDER BY sequence'),
  db.prepare('SELECT actor_id AS actorId,threshold FROM ordinary_draft_win_award ORDER BY threshold'),
  db.prepare('SELECT revision FROM ordinary_draft_revision WHERE singleton=1')]);
 const localWeekly={},localWeekStart={},localWinAwards={},localRecognizedWins={};
 for(const row of p.results){if(row.weekly!==null)localWeekly[row.actorId]=row.weekly;if(row.weekStart!==null)localWeekStart[row.actorId]=row.weekStart;if(row.awardsKnown)localWinAwards[row.actorId]=a.results.filter(x=>x.actorId===row.actorId).map(x=>x.threshold)}
 for(const row of r.results)if(row.citizenWinnerId!==null)localRecognizedWins[row.battleId]=row.citizenWinnerId;
 return {revision:v.results[0].revision,snapshot:{players:p.results.map(({weekly,awardsKnown,weekStart,...x})=>x),ledger:l.results,settled:r.results.map(x=>x.battleId),localWeekly,localWeekStart,localWinAwards,localRecognizedWins}};
}
function exact(actual,expected){
 for(const key of ['players','ledger','settled','localWeekly','localWinAwards','localRecognizedWins'])assert.deepEqual(actual[key],expected[key]??{});
}
// This test exercises the actual shared draft wrapper on workerd D1. The
// battle table is a product-only mirror of the native persisted columns; the
// full native battle lifecycle was separately exercised on the Node fixture.
// This is not a deployed Worker or full HTTP lifecycle test.
async function openJoint(t,c){
 const db=await open(t,c.previous);
 await db.prepare('CREATE TABLE gameplay_battles (battle_id TEXT PRIMARY KEY,phase TEXT NOT NULL,state_json TEXT NOT NULL)').run();
 await db.prepare('CREATE TABLE gameplay_social_votes (vote_id TEXT PRIMARY KEY,battle_id TEXT NOT NULL)').run();
 await db.prepare('CREATE TABLE gameplay_closed_draw_recognition (battle_id TEXT NOT NULL,battle_version INTEGER NOT NULL,recognized_outcome TEXT NOT NULL,PRIMARY KEY(battle_id,battle_version))').run();
 const pending={...c.state,phase:'revealed',recognizedOutcome:'PENDING'};
 await db.prepare('INSERT INTO gameplay_battles VALUES (?,?,?)').bind(c.state.battleId,'revealed',JSON.stringify(pending)).run();
 registerOrdinaryJointFixture(db,config);
 return db;
}
const battleRow=(db,c)=>db.prepare('SELECT phase,state_json FROM gameplay_battles WHERE battle_id=?').bind(c.state.battleId).first();
const finalWrite=(db,c)=>db.prepare('UPDATE gameplay_battles SET phase=?,state_json=? WHERE battle_id=?').bind('final',JSON.stringify(c.state),c.state.battleId);
for(const c of cases.filter(x=>x.kind==='direct'))test(`local workerd joint draft: ${c.state.recognizedOutcome}`,async t=>{
 const checkPools=c.state.recognizedOutcome==='A_WIN';
 // Only the existing A_WIN case has both an outgoing virtual REP award and
 // an incoming ordinary REP penalty. Represent the two existing pools there.
 const pools=[{actorId:'crowd_pool',role:'pool',points:0,rep:1000,wins:0,influence:0},
              {actorId:'daily_pool',role:'pool',points:0,rep:1000,wins:0,influence:0}];
 const scoped=checkPools?{...c,previous:{...c.previous,players:[...c.previous.players,...pools]}}:c;
 const db=await openJoint(t,scoped);
 const ordinaryPersistence=createOrdinaryBattlePersistence(db,config);
 await (checkPools?ordinaryPersistence.runNativeTransition(finalWrite(db,c),c.state):runJointFixtureTransition(db,finalWrite(db,c),c.state));
 assert.equal((await battleRow(db,c)).phase,'final');
 const result=await read(db);
 if(checkPools){
  // The ordinary battle facts and exact ledger still match the old fixture.
  // The native source-only crowd REP emitter is not debited. Incoming
  // penalties increase that same pool; finite daily pool is untouched.
  const extra=result.snapshot.ledger.filter(e=>e.relatedEvent===c.state.battleId&&e.field==='rep');
  const emitted=extra.filter(e=>e.source==='crowd_pool');
  const penalties=extra.filter(e=>e.receiver==='crowd_pool');
  assert.equal(emitted.length,1);assert.equal(emitted[0].amount,1);
  assert.equal(penalties.length,1);assert.equal(penalties[0].amount,1);
  const expected={...c.after,players:[...c.after.players,{...pools[0],rep:pools[0].rep+penalties.reduce((n,e)=>n+e.amount,0)},pools[1]]};
  exact(result.snapshot,expected);
 }else exact(result.snapshot,c.after);
 await runJointFixtureTransition(db,finalWrite(db,c),c.state);
 assert.deepEqual(await read(db),result);
 if(checkPools){
  // On the same already-settled ordinary world, admit one explicitly new
  // fictional citizen using the current canonical draft snapshot/revision.
  // This must neither reset existing progress nor create a battle receipt.
  const personId=c.state.participants.A.id,actorId='ordinary-network-'+personId;
  const receipts=async()=> (await db.prepare('SELECT * FROM ordinary_draft_result ORDER BY sequence').all()).results;
  const beforeReceipts=await receipts(),beforeBattle=await battleRow(db,c);
  const store=createOrdinaryProgressStore(db),entry=createOrdinaryNetworkEntry(db,{personId});
  assert.deepEqual(await entry.readOwnOrdinaryProfile(),{actorId,role:'citizen',ordinaryProgressMode:'server-owned',ordinaryProgress:{kind:'unavailable'}});
  assert.deepEqual(await read(db),result);
  const entered=await entry.enterNewOrdinaryProfile();
  assert.equal(entered.profile.actorId,actorId);
  assert.equal(entered.profile.ordinaryProgressMode,'server-owned');
  const admission={kind:entered.kind,view:entered.profile.ordinaryProgress};
  assert.deepEqual(admission,{kind:'saved',view:{kind:'available',progress:{points:10,rep:0,wins:0,influence:0,weekly:{gained:0,startAt:0}}}});
  const admitted=await read(db);
  assert.deepEqual(admitted,{
   revision:result.revision+1,
   snapshot:{...result.snapshot,
    players:[...result.snapshot.players,{actorId,role:'citizen',points:10,rep:0,wins:0,influence:0}],
    localWeekly:{...result.snapshot.localWeekly,[actorId]:0},
    localWeekStart:{...result.snapshot.localWeekStart,[actorId]:0},
    localWinAwards:{...result.snapshot.localWinAwards,[actorId]:[]}}
  });
  assert.deepEqual(await receipts(),beforeReceipts);
  assert.deepEqual(await battleRow(db,c),beforeBattle);
  assert.deepEqual(await store.readExistingOrdinaryCitizen(actorId),admission.view);
  assert.deepEqual(await entry.readOwnOrdinaryProfile(),entered.profile);
  assert.deepEqual(await entry.enterNewOrdinaryProfile(),{kind:'already_present',profile:entered.profile});
  assert.deepEqual(await read(db),admitted);
  assert.deepEqual(await receipts(),beforeReceipts);
  assert.deepEqual(await battleRow(db,c),beforeBattle);
 }
});
test('local workerd joint draft: saved vote and accounting',async t=>{
 const c=cases.find(x=>x.kind==='vote'),db=await openJoint(t,c),id='fictional-vote';
 await db.prepare('INSERT INTO gameplay_social_votes VALUES (?,?)').bind(id,c.state.battleId).run();
 const write=()=>db.prepare('INSERT INTO gameplay_closed_draw_recognition VALUES (?,?,?)').bind(c.state.battleId,c.state.version,c.recorded.recognizedOutcome);
 const ordinaryPersistence=createOrdinaryBattlePersistence(db,config);
 await ordinaryPersistence.runNativeVoteClose([write()],id,'B');
 assert.equal((await db.prepare('SELECT recognized_outcome FROM gameplay_closed_draw_recognition').first()).recognized_outcome,'B_WIN');
 exact((await read(db)).snapshot,c.after);
});
