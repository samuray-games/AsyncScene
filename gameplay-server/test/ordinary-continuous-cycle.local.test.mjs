import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {insertFictionalProfileSession,signedProfileFixtureRequest} from './fixtures/ordinary-progress/ordinary-profile-signing-fixture.mjs';
import vm from 'node:vm';
import {readOrdinaryProgressSnapshot} from '../src/ordinary-progress/ordinary-progress-store.mjs';
import {createOrdinaryStagingCompositionDraft} from '../src/ordinary-progress/ordinary-staging-composition-draft.mjs';

const origin='https://ordinary-admission.example';
function open(){
 const sql=new DatabaseSync(':memory:');
 sql.exec('PRAGMA foreign_keys=ON');
 const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
 for(const name of readdirSync(new URL('../migrations/',import.meta.url)).sort())sql.exec(read('../migrations/'+name));
 sql.exec(read('../production/identity-session-schema.sql'));
 for(const name of ['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql','ordinary-human-pair-cooldown-draft.sql','ordinary-entry-pricing-draft.sql','ordinary-named-judge-fixture.sql','ordinary-authored-draw-recognition-draft.sql'])sql.exec(read('./fixtures/ordinary-progress/'+name));
 const bind=(s,args=[])=>({s,args,bind(...v){return bind(s,v)},run(){const r=sql.prepare(s).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},first(){return sql.prepare(s).get(...args)??null},all(){return {success:true,results:sql.prepare(s).all(...args)}}});
 const db={prepare(s){return bind(s)},async batch(stmts){sql.exec('BEGIN IMMEDIATE');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.s)?s.all():s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
 return {db,sql};
}
async function openContinuousFixture(){
 if(process.env.ORDINARY_CONTINUOUS_CYCLE_D1!=='1'){
  const {db,sql}=open();
  for(const f of ['../production/owner-battle-pair-schema.sql','../production/chat-battle-create-effect.sql','../production/chat-battle-commit-effect.sql','./fixtures/ordinary-progress/ordinary-signed-move-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-ready-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-vote-draft.sql'])sql.exec(readFileSync(new URL(f,import.meta.url),'utf8'));
  return {db,dispose:()=>sql.close()};
 }
 const {getPlatformProxy}=await import('wrangler');
 const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {execFileSync}=await import('node:child_process');
 const dir=mkdtempSync(join(tmpdir(),'ordinary-continuous-cycle-')),cfg=join(dir,'wrangler.json');
 writeFileSync(join(dir,'fixture.mjs'),'export default {fetch(){return new Response("fixture")}};');
 writeFileSync(cfg,JSON.stringify({name:'ordinary-continuous-cycle-local',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-continuous-cycle',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
 let proxy;
 try{
  proxy=await getPlatformProxy({configPath:cfg,persist:false,remoteBindings:false});const db=proxy.env.DB;
  const files=[...readdirSync(new URL('../migrations/',import.meta.url)).sort().map(f=>new URL('../migrations/'+f,import.meta.url)),
   new URL('../production/identity-session-schema.sql',import.meta.url),
   ...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql','ordinary-human-pair-cooldown-draft.sql','ordinary-entry-pricing-draft.sql','ordinary-named-judge-fixture.sql','ordinary-authored-draw-recognition-draft.sql'].map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url)),
   ...['../production/owner-battle-pair-schema.sql','../production/chat-battle-create-effect.sql','../production/chat-battle-commit-effect.sql','./fixtures/ordinary-progress/ordinary-signed-move-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-ready-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-vote-draft.sql'].map(f=>new URL(f,import.meta.url))];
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

test('same fictional ordinary world: personal fight then incoming NPC and re-entry',async()=>{
 const {db,dispose}=await openContinuousFixture();
 const realNow=Date.now,realRandom=Math.random;
 try{
  await import('../../docs/conflict/tactical-resolver.js');await import('../../docs/conflict/tactical-lifecycle.js');
  const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
  const box={Game:{}};box.window=box;vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  const {npcNames}=await import('../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs');
  let clock=realNow(),n=1;Date.now=()=>clock;Math.random=()=>0.1;
  const people=[];
  for(const tag of ['alpha','bravo'])people.push(await insertFictionalProfileSession(db,{personId:'fictional_cycle_'+tag,tag:'cycle_'+tag,now:clock,origin}));
  const [a,b]=people;
  for(const id of Object.keys(npcNames))await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,1)").bind(id).run();
  for(const id of ['worldBank','sink','crowd_pool'])await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id).run();
  const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
  const {config}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
  const opts={env,fixturePeople:people.map(p=>({personId:p.personId,role:'citizen',displayName:'Fictional '+p.personId})),now:()=>clock,checkPair:box.Game.OrdinaryTerritory.checkPair,isOrdinaryPairAvailable:()=>true,buildGenesis({participants,createdAt}){const r=lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+600000});return r.ok?r.state:null;},namedJudgeRoster:Object.keys(npcNames).map(id=>({id,role:'crowd',npc:true})),config,humanPairCooldown:true,playerNpcDraft:true,playerNpcReadyDraft:true,playerNpcVoteDraft:true,playerNpcIncomingDraft:true,pickNpcReady:values=>values.includes('N')?'N':'C'};
  let app=createOrdinaryStagingCompositionDraft(opts);
  const call=async(p,method,path,body)=>app.fetch(await signedProfileFixtureRequest(p,{n:n++,now:clock,origin,method,path,body}));
  const enter=async p=>{const r=await call(p,'POST','/v1/ordinary-profile','{"action":"enter"}');assert.equal(r.status,200,await r.clone().text());return r.json();};
  const read=async(p,path)=>{const r=await call(p,'GET',path);assert.equal(r.status,200,await r.clone().text());return r.json();};
  const row=(q,...v)=>db.prepare(q).bind(...v).first();
  const commit=(p,id,op,attackType,defenseType,finalText)=>call(p,'POST','/v1/battles/'+id+'/commit',JSON.stringify({commandId:op,selection:{attackColor:'y',defenseColor:'y',attackType,defenseType,role:'citizen'},textIntent:{attack:{offerId:'attack_'+attackType,...(finalText?{finalText}:{})},defense:{offerId:'defense_'+defenseType}}}));
  const p0=await enter(a),q0=await enter(b);assert.equal(p0.ordinaryProgress.progress.points,10);assert.equal(q0.ordinaryProgress.progress.points,10);
  const firstResponse=await call(a,'POST','/v1/battles',JSON.stringify({opponentActorId:b.personId,clientOperationId:'cycle-human-first'}));assert.equal(firstResponse.status,201,await firstResponse.clone().text());const first=(await firstResponse.json()).battleId;
  assert.equal((await read(a,'/v1/me')).ordinaryProgress.progress.points,9);
  for(const [p,t] of [[a,'N'],[b,'T']]){const r=await commit(p,first,'cycle-human-'+t,t,'C');assert.equal(r.status,200,await r.clone().text());}
  await app.scheduled({});const firstA=await read(a,'/v1/battles/'+first),firstB=await read(b,'/v1/battles/'+first);assert.equal(firstA.phase,'final');assert.equal(firstA.recognizedOutcome,'A_WIN');assert.equal(firstB.recognizedOutcome,'A_WIN');
  const savedA=await read(a,'/v1/me'),savedB=await read(b,'/v1/me');assert.equal(savedA.ordinaryProgress.progress.points,11);assert.equal(savedB.ordinaryProgress.progress.points,8);
  clock+=26000;
  const secondResponse=await call(a,'POST','/v1/ordinary/npc-initiative',JSON.stringify({clientOperationId:'cycle-incoming-next'}));assert.equal(secondResponse.status,201,await secondResponse.clone().text());const {battleId:second}=await secondResponse.json();assert.notEqual(first,second);
  const incoming=await row('SELECT npc_incoming,npc_opponent_id FROM ordinary_draft_chat_battle_creates WHERE battle_id=?',second);assert.equal(incoming.npc_incoming,1);assert.ok(npcNames[incoming.npc_opponent_id]);
  assert.deepEqual((await read(a,'/v1/me')).ordinaryProgress.progress,savedA.ordinaryProgress.progress);
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_battle_text_commits WHERE battle_id=? AND side=\'A\'',second)).n,0);
  const r=await commit(a,second,'cycle-npc-authored','N','S','Я готов обсудить факты и ответить за свои слова.');assert.equal(r.status,200,await r.clone().text());
  const vote=await row('SELECT v.vote_id,d.deadline_at_ms FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?',second);assert.ok(vote);
  clock=vote.deadline_at_ms+1;await app.scheduled({});
  const secondA=await read(a,'/v1/battles/'+second);assert.equal(secondA.phase,'final');const tally=await row('SELECT status,final_choice,count_a,count_b,npc_count,human_count FROM gameplay_social_vote_deadlines WHERE vote_id=?',vote.vote_id);
  assert.equal(tally.status,'closed');assert.equal(tally.npc_count,7);assert.equal(tally.human_count,0);assert.equal(tally.count_a+tally.count_b,7);assert.equal(secondA.recognizedOutcome,(tally.count_a>=4?'A':'B')+'_WIN');
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_social_npc_ballots WHERE vote_id=?',vote.vote_id)).n,7);
  const finalA=await read(a,'/v1/me'),finalB=await read(b,'/v1/me');assert.deepEqual(finalB.ordinaryProgress.progress,savedB.ordinaryProgress.progress);
  assert.deepEqual({...await row('SELECT source_id,target_id,amount,reason FROM ordinary_draft_ledger WHERE entry_id=?',second+':entry-debit:fee')},{source_id:incoming.npc_opponent_id,target_id:'sink',amount:1,reason:'battle_entry_npc'});
  const current=await readOrdinaryProgressSnapshot(db);assert.deepEqual(new Set(current.snapshot.settled),new Set([first,second]));
  const actorId='ordinary-network-'+a.personId,canonical=current.snapshot.players.find(x=>x.actorId===actorId);
  const delta=field=>current.snapshot.ledger.filter(x=>x.relatedEvent===second&&x.field===field).reduce((sum,x)=>sum+(x.receiver===actorId?x.amount:0)-(x.source===actorId?x.amount:0),0);
  assert.equal(finalA.ordinaryProgress.progress.points,savedA.ordinaryProgress.progress.points+delta('points'));
  assert.equal(finalA.ordinaryProgress.progress.rep,savedA.ordinaryProgress.progress.rep+delta('rep'));
  assert.equal(finalA.ordinaryProgress.progress.wins,savedA.ordinaryProgress.progress.wins+(secondA.recognizedOutcome==='A_WIN'?1:0));
  assert.deepEqual(finalA.ordinaryProgress.progress,{points:canonical.points,rep:canonical.rep,wins:canonical.wins,influence:canonical.influence,weekly:{gained:current.snapshot.localWeekly[actorId]??0,startAt:current.snapshot.localWeekStart[actorId]??0}});
  app=createOrdinaryStagingCompositionDraft(opts); // new reader, same already established world and profiles
  const returned=await enter(a);assert.deepEqual(returned.ordinaryProgress.progress,finalA.ordinaryProgress.progress);
  const mine=await read(a,'/v1/battles?scope=mine');assert.deepEqual(new Set(mine.battles.map(x=>x.battleId)),new Set([first,second]));assert.ok(mine.battles.every(x=>x.phase==='final'));
  assert.equal((await read(a,'/v1/battles/'+first)).recognizedOutcome,firstA.recognizedOutcome);assert.equal((await read(a,'/v1/battles/'+second)).recognizedOutcome,secondA.recognizedOutcome);
  const priorEvents=await read(a,'/v1/battles?scope=public');assert.deepEqual(new Set(priorEvents.ordinaryHistory.map(x=>x.battleId)),new Set([first,second]));
  await app.scheduled({});assert.deepEqual(await readOrdinaryProgressSnapshot(db),current);
  console.log(process.env.ORDINARY_CONTINUOUS_CYCLE_D1==='1'?'ORDINARY_CONTINUOUS_CYCLE_D1_PASS':'ORDINARY_CONTINUOUS_CYCLE_SQLITE_PASS');
 }finally{Date.now=realNow;Math.random=realRandom;await dispose();}
});

test('R182 same fictional ordinary profile: distinct simultaneous NPC initiative keys and two readers',async()=>{
 const {db,dispose}=await openContinuousFixture();
 const realNow=Date.now,realRandom=Math.random;
 try{
  await import('../../docs/conflict/tactical-resolver.js');await import('../../docs/conflict/tactical-lifecycle.js');
  const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
  const box={Game:{}};box.window=box;vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  const {npcNames}=await import('../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs');
  let clock=realNow(),n=1;Date.now=()=>clock;Math.random=()=>0.1;
  const people=[];
  for(const tag of ['alpha','bravo'])people.push(await insertFictionalProfileSession(db,{personId:'fictional_cycle_'+tag,tag:'cycle_'+tag,now:clock,origin}));
  const [a,b]=people;
  for(const id of Object.keys(npcNames))await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,1)").bind(id).run();
  for(const id of ['worldBank','sink','crowd_pool'])await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id).run();
  const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
  const {config}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
  const opts={env,fixturePeople:people.map(p=>({personId:p.personId,role:'citizen',displayName:'Fictional '+p.personId})),now:()=>clock,checkPair:box.Game.OrdinaryTerritory.checkPair,isOrdinaryPairAvailable:()=>true,buildGenesis({participants,createdAt}){const r=lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+600000});return r.ok?r.state:null;},namedJudgeRoster:Object.keys(npcNames).map(id=>({id,role:'crowd',npc:true})),config,humanPairCooldown:true,playerNpcDraft:true,playerNpcReadyDraft:true,playerNpcVoteDraft:true,playerNpcIncomingDraft:true,pickNpcReady:values=>values.includes('N')?'N':'C'};
  let app=createOrdinaryStagingCompositionDraft(opts);
  const call=async(p,method,path,body)=>app.fetch(await signedProfileFixtureRequest(p,{n:n++,now:clock,origin,method,path,body}));
  const enter=async p=>{const r=await call(p,'POST','/v1/ordinary-profile','{"action":"enter"}');assert.equal(r.status,200,await r.clone().text());return r.json();};
  const read=async(p,path)=>{const r=await call(p,'GET',path);assert.equal(r.status,200,await r.clone().text());return r.json();};
  const row=(q,...v)=>db.prepare(q).bind(...v).first();
  const commit=(p,id,op,attackType,defenseType,finalText)=>call(p,'POST','/v1/battles/'+id+'/commit',JSON.stringify({commandId:op,selection:{attackColor:'y',defenseColor:'y',attackType,defenseType,role:'citizen'},textIntent:{attack:{offerId:'attack_'+attackType,...(finalText?{finalText}:{})},defense:{offerId:'defense_'+defenseType}}}));
  const p0=await enter(a),q0=await enter(b);assert.equal(p0.ordinaryProgress.progress.points,10);assert.equal(q0.ordinaryProgress.progress.points,10);
  const savedA=await read(a,'/v1/me'),savedB=await read(b,'/v1/me');
  const appForTab=()=>createOrdinaryStagingCompositionDraft(opts);let app2=appForTab();
  const call2=async(p,method,path,body)=>app2.fetch(await signedProfileFixtureRequest(p,{n:n++,now:clock,origin,method,path,body}));
  const read2=async(p,path)=>{const r=await call2(p,'GET',path);assert.equal(r.status,200,await r.clone().text());return r.json();};
  clock+=26000;
  const [left,right]=await Promise.all([call(a,'POST','/v1/ordinary/npc-initiative',JSON.stringify({clientOperationId:'r182-tab-left'})),call2(a,'POST','/v1/ordinary/npc-initiative',JSON.stringify({clientOperationId:'r182-tab-right'}))]);
  const replies=await Promise.all([left.json(),right.json()]);const created=replies.filter(x=>x?.kind==='created'&&typeof x.battleId==='string');
  console.log('R182_DISTINCT_RESPONSES',JSON.stringify([left.status,right.status]),JSON.stringify(replies.map(x=>({kind:x.kind??null,error:x.error??null,hasBattleId:typeof x.battleId==='string'}))));
  assert.ok(created.length>=1,'at least one real incoming battle must be created');
  assert.equal(new Set(created.map(x=>x.battleId)).size,1);
  const second=created[0].battleId;
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_battles')).n,1);
  const initiativeRows=async()=> (await db.prepare("SELECT operation_id,kind,battle_id FROM ordinary_draft_npc_initiative_receipt WHERE actor_id=? AND operation_id IN ('npc-incoming/r182-tab-left','npc-incoming/r182-tab-right') ORDER BY operation_id").bind(a.personId).all()).results.map(x=>({...x}));
  const createdReceipts=(await initiativeRows()).filter(x=>x.kind==='created');
  assert.equal(createdReceipts.length,1);assert.equal(createdReceipts[0].battle_id,second);
  const receiptSnapshot=await initiativeRows();
  console.log('R182_INITIATIVE_RECEIPT_KINDS',JSON.stringify(receiptSnapshot.map(x=>({kind:x.kind,hasBattleId:x.battle_id!==null}))));
  const mine1=await read(a,'/v1/battles?scope=mine'),mine2=await read2(a,'/v1/battles?scope=mine');
  assert.deepEqual(mine1,mine2);assert.equal(mine1.battles.length,1);assert.equal(mine1.battles[0].battleId,second);
  assert.equal(mine1.battles[0].npcInitiated,true);
  assert.deepEqual(await read(a,'/v1/battles/'+second),await read2(a,'/v1/battles/'+second));
  const incoming=await row('SELECT npc_incoming,npc_opponent_id FROM ordinary_draft_chat_battle_creates WHERE battle_id=?',second);assert.equal(incoming.npc_incoming,1);assert.ok(npcNames[incoming.npc_opponent_id]);
  assert.deepEqual((await read(a,'/v1/me')).ordinaryProgress.progress,savedA.ordinaryProgress.progress);
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_battle_text_commits WHERE battle_id=? AND side=\'A\'',second)).n,0);
  const r=await commit(a,second,'cycle-npc-authored','N','S','Я готов обсудить факты и ответить за свои слова.');assert.equal(r.status,200,await r.clone().text());
  const vote=await row('SELECT v.vote_id,d.deadline_at_ms FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?',second);assert.ok(vote);
  clock=vote.deadline_at_ms+1;await app.scheduled({});
  const secondA=await read(a,'/v1/battles/'+second);assert.equal(secondA.phase,'final');const tally=await row('SELECT status,final_choice,count_a,count_b,npc_count,human_count FROM gameplay_social_vote_deadlines WHERE vote_id=?',vote.vote_id);
  assert.equal(tally.status,'closed');assert.equal(tally.npc_count,7);assert.equal(tally.human_count,0);assert.equal(tally.count_a+tally.count_b,7);assert.equal(secondA.recognizedOutcome,(tally.count_a>=4?'A':'B')+'_WIN');
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_social_npc_ballots WHERE vote_id=?',vote.vote_id)).n,7);
  const finalA=await read(a,'/v1/me'),finalB=await read(b,'/v1/me');assert.deepEqual(finalB.ordinaryProgress.progress,savedB.ordinaryProgress.progress);
  assert.deepEqual({...await row('SELECT source_id,target_id,amount,reason FROM ordinary_draft_ledger WHERE entry_id=?',second+':entry-debit:fee')},{source_id:incoming.npc_opponent_id,target_id:'sink',amount:1,reason:'battle_entry_npc'});
  const current=await readOrdinaryProgressSnapshot(db);assert.deepEqual(new Set(current.snapshot.settled),new Set([second]));
  const actorId='ordinary-network-'+a.personId,canonical=current.snapshot.players.find(x=>x.actorId===actorId);
  const delta=field=>current.snapshot.ledger.filter(x=>x.relatedEvent===second&&x.field===field).reduce((sum,x)=>sum+(x.receiver===actorId?x.amount:0)-(x.source===actorId?x.amount:0),0);
  assert.equal(finalA.ordinaryProgress.progress.points,savedA.ordinaryProgress.progress.points+delta('points'));
  assert.equal(finalA.ordinaryProgress.progress.rep,savedA.ordinaryProgress.progress.rep+delta('rep'));
  assert.equal(finalA.ordinaryProgress.progress.wins,savedA.ordinaryProgress.progress.wins+(secondA.recognizedOutcome==='A_WIN'?1:0));
  assert.deepEqual(finalA.ordinaryProgress.progress,{points:canonical.points,rep:canonical.rep,wins:canonical.wins,influence:canonical.influence,weekly:{gained:current.snapshot.localWeekly[actorId]??0,startAt:current.snapshot.localWeekStart[actorId]??0}});
  app=appForTab();app2=appForTab(); // independent reconstructed readers, same database
  const returned=await enter(a);assert.deepEqual(returned.ordinaryProgress.progress,finalA.ordinaryProgress.progress);
  const lastMine=await read(a,'/v1/battles?scope=mine'),lastMine2=await read2(a,'/v1/battles?scope=mine');
  assert.deepEqual(lastMine,lastMine2);assert.deepEqual(new Set(lastMine.battles.map(x=>x.battleId)),new Set([second]));assert.ok(lastMine.battles.every(x=>x.phase==='final'));
  assert.deepEqual((await read2(a,'/v1/me')).ordinaryProgress.progress,finalA.ordinaryProgress.progress);
  assert.equal((await read(a,'/v1/battles/'+second)).recognizedOutcome,secondA.recognizedOutcome);
  assert.equal((await read2(a,'/v1/battles/'+second)).recognizedOutcome,secondA.recognizedOutcome);
  const priorEvents=await read(a,'/v1/battles?scope=public'),priorEvents2=await read2(a,'/v1/battles?scope=public');assert.deepEqual(priorEvents.ordinaryHistory,priorEvents2.ordinaryHistory);assert.deepEqual(new Set(priorEvents.ordinaryHistory.map(x=>x.battleId)),new Set([second]));
  await app.scheduled({});assert.deepEqual(await readOrdinaryProgressSnapshot(db),current);
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_battles')).n,1);
  assert.deepEqual(await initiativeRows(),receiptSnapshot);
  assert.equal(current.snapshot.settled.length,1);
  console.log(process.env.ORDINARY_CONTINUOUS_CYCLE_D1==='1'?'R182_DISTINCT_NPC_INITIATIVE_D1_PASS':'R182_DISTINCT_NPC_INITIATIVE_SQLITE_PASS');
 }finally{Date.now=realNow;Math.random=realRandom;await dispose();}
});
