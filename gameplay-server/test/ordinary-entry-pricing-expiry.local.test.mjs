import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {insertFictionalProfileSession,signedProfileFixtureRequest} from './fixtures/ordinary-progress/ordinary-profile-signing-fixture.mjs';
import vm from 'node:vm';
import {createOrdinaryChallengeDraft} from '../src/ordinary-progress/ordinary-challenge-draft.mjs';
import {createOrdinaryProfileAdmissionDraft} from '../src/ordinary-progress/ordinary-profile-admission-draft.mjs';
import {readOrdinaryProgressSnapshot} from '../src/ordinary-progress/ordinary-progress-store.mjs';

const origin='https://ordinary-admission.example';
const now=Date.now(),settings={maxClockSkewMs:60000,maxBodyBytes:1024};
function open(){
 const sql=new DatabaseSync(':memory:');
 sql.exec('PRAGMA foreign_keys=ON');
 const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
 for(const name of readdirSync(new URL('../migrations/',import.meta.url)).sort())sql.exec(read('../migrations/'+name));
 sql.exec(read('../production/identity-session-schema.sql'));
 for(const name of ['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql','ordinary-entry-pricing-draft.sql'])sql.exec(read('./fixtures/ordinary-progress/'+name));
 const bind=(s,args=[])=>({s,args,bind(...v){return bind(s,v)},run(){const r=sql.prepare(s).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},first(){return sql.prepare(s).get(...args)??null},all(){return {success:true,results:sql.prepare(s).all(...args)}}});
 const db={prepare(s){return bind(s)},async batch(stmts){sql.exec('BEGIN IMMEDIATE');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.s)?s.all():s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
 return {db,sql};
}
async function openNpcEntryFixture(ready=false,vote=false){
 if(process.env.ORDINARY_PLAYER_NPC_ENTRY_D1!=='1'){
  const {db,sql}=open();
  if(ready)for(const f of ['../production/owner-battle-pair-schema.sql','../production/chat-battle-create-effect.sql','../production/chat-battle-commit-effect.sql','./fixtures/ordinary-progress/ordinary-signed-move-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-ready-draft.sql'])sql.exec(readFileSync(new URL(f,import.meta.url),'utf8'));
  if(vote)for(const f of ['ordinary-named-judge-fixture.sql','ordinary-authored-draw-recognition-draft.sql','ordinary-player-npc-vote-draft.sql'])sql.exec(readFileSync(new URL('./fixtures/ordinary-progress/'+f,import.meta.url),'utf8'));
  return {db,dispose:()=>sql.close()};
 }
 const {getPlatformProxy}=await import('wrangler');
 const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {execFileSync}=await import('node:child_process');
 const dir=mkdtempSync(join(tmpdir(),'ordinary-player-npc-entry-')),cfg=join(dir,'wrangler.json');
 writeFileSync(join(dir,'fixture.mjs'),'export default {fetch(){return new Response("fixture")}};');
 writeFileSync(cfg,JSON.stringify({name:'ordinary-player-npc-entry-local',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-npc-entry',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
 let proxy;
 try{
  proxy=await getPlatformProxy({configPath:cfg,persist:false,remoteBindings:false});const db=proxy.env.DB;
  const files=[...readdirSync(new URL('../migrations/',import.meta.url)).sort().map(f=>new URL('../migrations/'+f,import.meta.url)),
   new URL('../production/identity-session-schema.sql',import.meta.url),
   ...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql','ordinary-entry-pricing-draft.sql'].map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url)),
   ...(ready?['../production/owner-battle-pair-schema.sql','../production/chat-battle-create-effect.sql','../production/chat-battle-commit-effect.sql','./fixtures/ordinary-progress/ordinary-signed-move-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-ready-draft.sql'].map(f=>new URL(f,import.meta.url)):[]),
   ...(vote?['ordinary-named-judge-fixture.sql','ordinary-authored-draw-recognition-draft.sql','ordinary-player-npc-vote-draft.sql'].map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url)):[])];
  for(const file of files){
   const script=readFileSync(file,'utf8');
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

test('priced personal create: rich payer charged once, expiry retains ledger, zero payer can finish',async()=>{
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
  await db.prepare("UPDATE ordinary_draft_progress SET points=20 WHERE actor_id=?").bind('ordinary-network-'+a.personId).run();
  await db.prepare("UPDATE ordinary_draft_progress SET points=0 WHERE actor_id=?").bind('ordinary-network-'+b.personId).run();
  const before=await readOrdinaryProgressSnapshot(db);
  assert.ok((await list(b,3)).some(p=>p.actorId==='npc_weak'));
  const created=await challenge(a,4,'personal-expiry-one');assert.equal(created.status,201);const {battleId}=await created.json(),path='/v1/battles/'+battleId;
  const priced=await readOrdinaryProgressSnapshot(db);
  const money=(snap,id)=>snap.snapshot.players.find(p=>p.actorId===id).points;
  assert.equal(money(priced,'ordinary-network-'+a.personId),18);assert.equal(money(priced,'ordinary-network-'+b.personId),0);assert.equal(money(priced,'sink'),2);
  assert.equal(priced.snapshot.ledger.length,1);assert.equal(priced.snapshot.ledger[0].reason,'battle_entry_rich');assert.equal(priced.snapshot.ledger[0].relatedEvent,battleId);assert.deepEqual(priced.snapshot.settled,[]);
  const replay=await challenge(a,19,'personal-expiry-one');assert.ok(replay.status===200||replay.status===201);assert.equal((await replay.json()).battleId,battleId);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),priced);
  const state=async()=>JSON.parse((await db.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').bind(battleId).first()).state_json);
  const waiting=await state();assert.equal(waiting.phase,'waiting');assert.ok(waiting.commits.B);assert.equal(waiting.commits.A,undefined);
  assert.ok(!(await list(b,5)).some(p=>p.actorId==='npc_weak'));
  const busy=await challenge(b,6,'personal-expiry-busy');assert.equal(busy.status,409,await busy.clone().text());
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),priced);
  // The fake clock applies to this local process only. Test the actual existing
  // scheduler just before and exactly after its unchanged native deadline.
  clock=waiting.deadlineAt-1;Date.now=()=>clock;await app.scheduled({},env);
  assert.equal((await state()).phase,'waiting');assert.ok(!(await list(b,7)).some(p=>p.actorId==='npc_weak'));
  clock=waiting.deadlineAt+1;await app.scheduled({},env);
  const expired=await state();assert.equal(expired.phase,'expired');assert.equal(expired.version,waiting.version+1);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),priced);
  const own=await (await request(a,8,'GET','/v1/battles?scope=mine')).json();
  const old=own.battles.find(x=>x.battleId===battleId);assert.equal(old?.phase,'expired');assert.equal(old.awaitingMyAction,false);
  assert.equal((await (await request(a,9,'GET','/v1/battles?scope=public')).json()).ordinaryHistory.length,0);
  const late=await request(a,10,'POST',path+'/commit',JSON.stringify({commandId:'personal-expiry-late',selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'citizen'},textIntent:{attack:{offerId:'attack_N'},defense:{offerId:'defense_S'}}}));
  assert.ok(late.status>=400);await app.scheduled({},env);assert.deepEqual(await state(),expired);assert.deepEqual(await readOrdinaryProgressSnapshot(db),priced);
  assert.ok((await list(a,11)).some(p=>p.actorId==='npc_weak'));assert.ok((await list(b,12)).some(p=>p.actorId==='npc_weak'));
  const next=await challenge(b,13,'personal-expiry-two');assert.equal(next.status,201,await next.clone().text());assert.notEqual((await next.json()).battleId,battleId);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_battles').first()).n,2);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_result').first()).n,0);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_social_votes').first()).n,0);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),priced);
  const second=(await db.prepare("SELECT battle_id FROM gameplay_battles WHERE battle_id<>?").bind(battleId).first()).battle_id, secondPath='/v1/battles/'+second;
  const ownText='Я готов обсудить факты и ответить за свои слова.';
  const committed=await request(b,14,'POST',secondPath+'/commit',JSON.stringify({commandId:'personal-second-commit',selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'citizen'},textIntent:{attack:{offerId:'attack_N',finalText:ownText},defense:{offerId:'defense_S'}}}));
  assert.equal(committed.status,200,await committed.clone().text());
  const pending=await db.prepare('SELECT d.vote_id,d.deadline_at_ms FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?').bind(second).first();assert.ok(pending);
  assert.ok(!(await list(a,15)).some(p=>p.actorId==='npc_weak'));
  clock=pending.deadline_at_ms+1;await app.scheduled({},env);
  const final=await (await request(b,16,'GET',secondPath)).json();assert.equal(final.phase,'final');
  const saved=await readOrdinaryProgressSnapshot(db);assert.deepEqual(saved.snapshot.settled,[second]);
  assert.equal(saved.snapshot.ledger.filter(e=>e.entryId===battleId+':entry-debit:fee').length,1);
  assert.equal(saved.snapshot.ledger.filter(e=>e.relatedEvent===second&&e.reason.startsWith('battle_entry')).length,0);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_ledger WHERE battle_id=? AND result_ref IS NULL').bind(second).first()).n,0);
  assert.equal((await db.prepare('SELECT entry_price_processed FROM ordinary_draft_chat_battle_creates WHERE battle_id=?').bind(second).first()).entry_price_processed,1);
  // Even after a later points gain, the zero-price receipt is complete; no
  // stray fee can appear as an extra ledger line. This is a disposable fixture.
  const payer='ordinary-network-'+b.personId;
  await db.prepare('UPDATE ordinary_draft_progress SET points=5 WHERE actor_id=?').bind(payer).run();
  const lateBefore=await readOrdinaryProgressSnapshot(db);
  await assert.rejects(async()=>await db.prepare("INSERT INTO ordinary_draft_ledger(entry_id,battle_id,sequence,source_id,target_id,amount,reason,currency) VALUES (?,?,(SELECT COALESCE(MAX(sequence),0)+1 FROM ordinary_draft_ledger),?,'sink',1,'battle_entry','points')").bind(second+':entry-debit:fee',second,payer).run());
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),lateBefore);
  await assert.rejects(async()=>await db.prepare('UPDATE ordinary_draft_ledger SET amount=4 WHERE entry_id=?').bind(battleId+':entry-debit:fee').run());
  await assert.rejects(async()=>await db.prepare('DELETE FROM ordinary_draft_ledger WHERE entry_id=?').bind(battleId+':entry-debit:fee').run());
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),lateBefore);
  await db.prepare('UPDATE ordinary_draft_progress SET points=? WHERE actor_id=?').bind(saved.snapshot.players.find(p=>p.actorId===payer).points,payer).run();await app.scheduled({},env);assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
  assert.deepEqual(await state(),expired);
  assert.ok((await list(a,17)).some(p=>p.actorId==='npc_weak'));assert.ok((await list(b,18)).some(p=>p.actorId==='npc_weak'));
  console.log(process.env.ORDINARY_PLAYER_NPC_ENTRY_D1==='1'?'ORDINARY_ENTRY_PRICING_EXPIRY_D1_PASS':'ORDINARY_ENTRY_PRICING_EXPIRY_SQLITE_PASS');
  console.log(process.env.ORDINARY_PLAYER_NPC_ENTRY_D1==='1'?'ORDINARY_ENTRY_PRICING_TERMINAL_D1_PASS':'ORDINARY_ENTRY_PRICING_TERMINAL_SQLITE_PASS');
 }finally{Date.now=realNow;await dispose();}
});

test('paid same-pair expiry preserves prior native personal completion',async()=>{
 const {db,dispose}=await openNpcEntryFixture(true,true);
 const realNow=Date.now;
 try{
  const {createOrdinaryFictionalEntrypoint}=await import('../staging/ordinary-fictional-entrypoint-draft.mjs');
  const {npcNames}=await import('../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs');
  let clock=realNow(),n=1;Date.now=()=>clock;
  const app=createOrdinaryFictionalEntrypoint({now:()=>clock});
  const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ORDINARY_STAGING_DATASET:'disposable-fictional-personal-npc-v3',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
  for(const id of Object.keys(npcNames))await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,1)").bind(id).run();
  for(const id of ['worldBank','sink','crowd_pool'])await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id).run();
  // The existing personal-v3 fixture permits this one fictional profile.
  // No other person, session, admission or human ballot is created.
  const a=await insertFictionalProfileSession(db,{personId:'a2000000-0000-4000-8000-000000000001',tag:'expiry_preserves_prior',now:clock,origin});
  const call=async(method,path,body,status=200)=>{const r=await app.fetch(await signedProfileFixtureRequest(a,{n:n++,now:clock,origin,method,path,body}),env);assert.equal(r.status,status,await r.clone().text());return r.json();};
  const row=(q,...v)=>db.prepare(q).bind(...v).first();
  const rows=async(q,...v)=>(await db.prepare(q).bind(...v).all()).results.map(x=>({...x}));
  const actorId='ordinary-network-'+a.personId,npc='npc_weak';
  const profile=()=>call('GET','/v1/me'),history=async()=>(await call('GET','/v1/battles?scope=public')).ordinaryHistory;
  const raw=async id=>JSON.parse((await row('SELECT state_json FROM gameplay_battles WHERE battle_id=?',id)).state_json);
  const create=async key=>{
   assert.ok((await call('GET','/v1/players?scope=challengeable')).players.some(p=>p.actorId===npc));
   return (await call('POST','/v1/battles',JSON.stringify({opponentActorId:npc,clientOperationId:key}),201)).battleId;
  };
  const receipt=async id=>({...await row('SELECT * FROM ordinary_draft_chat_battle_creates WHERE battle_id=?',id)});
  const commands=id=>rows('SELECT * FROM gameplay_command_receipts WHERE battle_id=? ORDER BY command_id',id);
  assert.equal((await call('POST','/v1/ordinary-profile','{"action":"enter"}')).ordinaryProgress.progress.points,10);
  assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_profile_admission')).n,1);
  const first=await create('expiry-preservation-prior');
  await call('POST','/v1/battles/'+first+'/commit',JSON.stringify({commandId:'expiry-preservation-prior-commit',selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'citizen'},textIntent:{attack:{offerId:'attack_N',finalText:'Я готов обсудить факты и ответить за свои слова.'},defense:{offerId:'defense_S'}}}));
  const openVote=await row('SELECT d.vote_id,d.deadline_at_ms FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?',first);assert.ok(openVote);
  clock=openVote.deadline_at_ms+1;await app.scheduled({},env);
  const final=await call('GET','/v1/battles/'+first);assert.equal(final.phase,'final');assert.ok(['A_WIN','B_WIN'].includes(final.recognizedOutcome));
  const vote=await row('SELECT status,npc_count,human_count,count_a,count_b FROM gameplay_social_vote_deadlines WHERE vote_id=?',openVote.vote_id);
  assert.deepEqual([vote.status,vote.npc_count,vote.human_count,vote.count_a+vote.count_b],['closed',7,0,7]);
  const priorBallots=await rows('SELECT * FROM gameplay_social_npc_ballots WHERE vote_id=? ORDER BY fixture_slot',openVote.vote_id);
  assert.equal(priorBallots.length,7);assert.equal(new Set(priorBallots.map(x=>x.ordinary_npc_id)).size,7);
  assert.ok(priorBallots.every(x=>typeof x.ordinary_npc_id==='string'&&Object.hasOwn(npcNames,x.ordinary_npc_id)&&x.ordinary_npc_id!==npc));
  const priorState=await raw(first),priorResult=await row('SELECT * FROM ordinary_draft_result WHERE battle_id=?',first);
  assert.equal(priorResult.recognized_outcome,final.recognizedOutcome);
  const priorReceipt=await receipt(first),priorCommands=await commands(first),priorHistory=await history();
  assert.equal(priorHistory.length,1);assert.equal(priorHistory[0].battleId,first);assert.ok(priorCommands.length>0);
  const priorProgress=await readOrdinaryProgressSnapshot(db),priorOwn=(await profile()).ordinaryProgress.progress;
  assert.deepEqual(priorProgress.snapshot.settled,[first]);assert.ok(priorOwn.points>0&&priorOwn.points<20);
  assert.ok(priorProgress.snapshot.ledger.some(e=>e.relatedEvent===first&&e.field==='rep'));
  // Existing outgoing eligibility, not a new timeout/cooldown policy. The
  // successful ordinary list and create must admit this same saved pair.
  clock++;
  const second=await create('expiry-preservation-next');assert.notEqual(first,second);
  const waiting=await raw(second);assert.equal(waiting.phase,'waiting');assert.equal(waiting.participants.B.id,npc);assert.ok(waiting.commits.B);assert.equal(waiting.commits.A,undefined);
  const secondReceipt=await receipt(second),waitingCommands=await commands(second);
  assert.equal(secondReceipt.actor_id,a.personId);assert.equal(secondReceipt.npc_opponent_id,npc);assert.equal(secondReceipt.entry_price_processed,1);
  const fee=await row('SELECT source_id,target_id,amount,reason FROM ordinary_draft_ledger WHERE entry_id=?',second+':entry-debit:fee');
  assert.deepEqual({...fee},{source_id:actorId,target_id:'sink',amount:1,reason:'battle_entry'});
  const priced=await readOrdinaryProgressSnapshot(db),pricedOwn=(await profile()).ordinaryProgress.progress;
  assert.deepEqual(pricedOwn,{...priorOwn,points:priorOwn.points-1});assert.deepEqual(priced.snapshot.settled,[first]);
  assert.deepEqual(priced.snapshot.ledger.filter(e=>e.relatedEvent!==second),priorProgress.snapshot.ledger);
  assert.equal(priced.snapshot.ledger.filter(e=>e.relatedEvent===second).length,1);
  const assertPreserved=async()=>{
   assert.deepEqual(await readOrdinaryProgressSnapshot(db),priced);assert.deepEqual((await profile()).ordinaryProgress.progress,pricedOwn);
   assert.deepEqual(await history(),priorHistory);assert.deepEqual(await raw(first),priorState);assert.deepEqual(await row('SELECT * FROM ordinary_draft_result WHERE battle_id=?',first),priorResult);
   assert.deepEqual(await receipt(first),priorReceipt);assert.deepEqual(await receipt(second),secondReceipt);assert.deepEqual(await commands(first),priorCommands);
   assert.deepEqual(await rows('SELECT * FROM gameplay_social_npc_ballots WHERE vote_id=? ORDER BY fixture_slot',openVote.vote_id),priorBallots);
   const nowCommands=await commands(second);assert.deepEqual(nowCommands.filter(x=>waitingCommands.some(y=>y.command_id===x.command_id)),waitingCommands);
   assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_result WHERE battle_id=?',second)).n,0);assert.equal((await row('SELECT COUNT(*) n FROM gameplay_social_votes WHERE battle_id=?',second)).n,0);
   assert.equal((await row("SELECT COUNT(*) n FROM gameplay_battle_text_commits WHERE battle_id=? AND side='A'",second)).n,0);
  };
  clock=waiting.deadlineAt-1;await app.scheduled({},env);assert.deepEqual(await raw(second),waiting);await assertPreserved();
  clock=waiting.deadlineAt+1;await app.scheduled({},env);
  const expired=await raw(second);assert.equal(expired.phase,'expired');assert.equal(expired.version,waiting.version+1);assert.equal(expired.recognizedOutcome,null);
  const own=await call('GET','/v1/battles?scope=mine');assert.deepEqual(new Set(own.battles.map(x=>x.battleId)),new Set([first,second]));
  const expiredSummary=own.battles.find(x=>x.battleId===second);assert.equal(expiredSummary.phase,'expired');assert.equal(expiredSummary.awaitingMyAction,false);
  assert.equal((await call('GET','/v1/battles/'+second)).phase,'expired');await assertPreserved();
  const expiredCommands=await commands(second);
  await app.scheduled({},env);assert.deepEqual(await raw(second),expired);assert.deepEqual(await commands(second),expiredCommands);await assertPreserved();
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_battles')).n,2);assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_profile_admission')).n,1);
  console.log(process.env.ORDINARY_PLAYER_NPC_ENTRY_D1==='1'?'ORDINARY_ENTRY_PRICING_PRIOR_COMPLETION_EXPIRY_D1_PASS':'ORDINARY_ENTRY_PRICING_PRIOR_COMPLETION_EXPIRY_SQLITE_PASS');
 }finally{Date.now=realNow;await dispose();}
});
