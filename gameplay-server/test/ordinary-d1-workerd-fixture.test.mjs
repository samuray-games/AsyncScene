import {completeSqlStatements} from './fixtures/ordinary-progress/complete-sql-statements.local.mjs';
// Explicit temporary local workerd D1 fixture; no production database name,
// account ID, credentials, remote bindings, route or deployment.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {getPlatformProxy} from 'wrangler';
import {planOrdinaryD1Batch,applyOrdinaryD1Batch} from '../src/ordinary-progress/ordinary-d1-batch-plan.mjs';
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
const plan=(c,readback)=>planOrdinaryD1Batch(c.state,c.recorded??null,readback.snapshot,readback.revision,config);
function exact(actual,expected){
 for(const key of ['players','ledger','settled','localWeekly','localWinAwards','localRecognizedWins'])assert.deepEqual(actual[key],expected[key]??{});
}
test('local workerd D1: ordinary consecutive results and old product plan recalculation',async t=>{
 const [a,b]=cases.filter(c=>c.kind==='direct'),db=await open(t,a.previous);
 const before=await read(db),first=plan(a,before),olderSecond=plan(b,before);
 assert.equal(await applyOrdinaryD1Batch(db,first),'saved');const after=await read(db);
 exact(after.snapshot,a.after);
 await assert.rejects(applyOrdinaryD1Batch(db,olderSecond));assert.deepEqual(await read(db),after);
 assert.equal(await applyOrdinaryD1Batch(db,plan(b,after)),'saved');
 const last=await read(db);exact(last.snapshot,b.after);
 assert.equal(await applyOrdinaryD1Batch(db,plan(b,last)),'replayed');assert.deepEqual(await read(db),last);
});
test('local workerd D1: saved fictional vote and ordinary win milestone',async t=>{
 const c=cases.find(x=>x.kind==='vote'),db=await open(t,c.previous);
 assert.equal(await applyOrdinaryD1Batch(db,plan(c,await read(db))),'saved');
 const final=await read(db);exact(final.snapshot,c.after);
});
