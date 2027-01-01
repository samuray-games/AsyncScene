import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {insertFictionalProfileSession,signedProfileFixtureRequest} from './fixtures/ordinary-progress/ordinary-profile-signing-fixture.mjs';
import vm from 'node:vm';
import {readOrdinaryProgressSnapshot} from '../src/ordinary-progress/ordinary-progress-store.mjs';
import {createOrdinaryStagingCompositionDraft} from '../src/ordinary-progress/ordinary-staging-composition-draft.mjs';

const origin='https://ordinary-admission.example';
const entrypointFixture=process.env.ORDINARY_COMBINED_ENTRYPOINT==='1';
const dailyRepUtcDraft=process.env.ORDINARY_DAILY_REP_UTC==='1';
if(dailyRepUtcDraft&&entrypointFixture)throw Error('Daily REP local config only');
const chatFixtureFiles=['ordinary-message-operation-draft.sql','ordinary-public-chat-draft.sql','ordinary-private-chat-draft.sql','ordinary-message-revision-draft.sql','ordinary-message-move-draft.sql','ordinary-private-npc-reply-draft.sql','ordinary-private-npc-pending-draft.sql'];
function fixtureScript(file){
 const source=readFileSync(file,'utf8');
 if(!String(file).endsWith('/ordinary-private-npc-pending-draft.sql'))return source;
 // Controlled fixture seed, original random capture separately tested.
 const token='(random() & 9007199254740991)';assert.equal(source.split(token).length-1,2);
 return source.replace(token,'4503599627370496').replace(token,'0');
}

function open(){
 const sql=new DatabaseSync(':memory:');
 sql.exec('PRAGMA foreign_keys=ON');
 const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
 for(const name of readdirSync(new URL('../migrations/',import.meta.url)).sort())sql.exec(read('../migrations/'+name));
 sql.exec(read('../production/identity-session-schema.sql'));
 for(const name of ['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql','ordinary-human-pair-cooldown-draft.sql','ordinary-entry-pricing-draft.sql','ordinary-viewer-vote-charge-draft.sql','ordinary-named-judge-fixture.sql','ordinary-authored-draw-recognition-draft.sql',...(dailyRepUtcDraft?['ordinary-daily-rep-utc-draft.sql']:[])])sql.exec(read('./fixtures/ordinary-progress/'+name));
 const bind=(s,args=[])=>({s,args,bind(...v){return bind(s,v)},run(){const r=sql.prepare(s).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},first(){return sql.prepare(s).get(...args)??null},all(){return {success:true,results:sql.prepare(s).all(...args)}}});
 const db={prepare(s){return bind(s)},async batch(stmts){sql.exec('BEGIN IMMEDIATE');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.s)?s.all():s.run());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};
 return {db,sql};
}
async function openCombinedFixture(){
 if(process.env.ORDINARY_COMBINED_EQUAL_VOTES_D1!=='1'){
  const {db,sql}=open();
  for(const f of ['../production/owner-battle-pair-schema.sql','../production/chat-battle-create-effect.sql','../production/chat-battle-commit-effect.sql','./fixtures/ordinary-progress/ordinary-signed-move-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-ready-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-vote-draft.sql'])sql.exec(readFileSync(new URL(f,import.meta.url),'utf8'));
  if(entrypointFixture)for(const f of chatFixtureFiles)sql.exec(fixtureScript(new URL('./fixtures/ordinary-progress/'+f,import.meta.url)));
  return {db,dispose:()=>sql.close()};
 }
 const {getPlatformProxy}=await import('wrangler');
 const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {execFileSync}=await import('node:child_process');
 const dir=mkdtempSync(join(tmpdir(),'ordinary-combined-equal-votes-')),cfg=join(dir,'wrangler.json');
 writeFileSync(join(dir,'fixture.mjs'),'export default {fetch(){return new Response("fixture")}};');
 writeFileSync(cfg,JSON.stringify({name:'ordinary-combined-equal-votes-local',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-combined-equal-votes',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
 let proxy;
 try{
  proxy=await getPlatformProxy({configPath:cfg,persist:false,remoteBindings:false});const db=proxy.env.DB;
  const files=[...readdirSync(new URL('../migrations/',import.meta.url)).sort().map(f=>new URL('../migrations/'+f,import.meta.url)),
   new URL('../production/identity-session-schema.sql',import.meta.url),
   ...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-profile-admission-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-challenge-draft.sql','ordinary-human-pair-cooldown-draft.sql','ordinary-entry-pricing-draft.sql','ordinary-viewer-vote-charge-draft.sql','ordinary-named-judge-fixture.sql','ordinary-authored-draw-recognition-draft.sql',...(dailyRepUtcDraft?['ordinary-daily-rep-utc-draft.sql']:[])].map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url)),
   ...(entrypointFixture?chatFixtureFiles.map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url)):[]),
   ...['../production/owner-battle-pair-schema.sql','../production/chat-battle-create-effect.sql','../production/chat-battle-commit-effect.sql','./fixtures/ordinary-progress/ordinary-signed-move-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-ready-draft.sql','./fixtures/ordinary-progress/ordinary-player-npc-vote-draft.sql'].map(f=>new URL(f,import.meta.url))];
  for(const file of files){
   const script=fixtureScript(file);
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

test('same equal-rank fictional world: mixed human vote then seven NPC personal vote',async()=>{
 const {db,dispose}=await openCombinedFixture();
 const realNow=Date.now,realRandom=Math.random;
 try{
  await import('../../docs/conflict/tactical-resolver.js');await import('../../docs/conflict/tactical-lifecycle.js');
  const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
  const box={Game:{}};box.window=box;vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  const {npcNames}=await import('../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs');
  let clock=realNow(),n=1;Date.now=()=>clock;Math.random=()=>0.1;
  const entrypoint=process.env.ORDINARY_COMBINED_ENTRYPOINT==='1';
  const people=[];
  for(const [i,tag] of ['alpha','bravo','viewer'].entries())people.push(await insertFictionalProfileSession(db,{personId:entrypoint?'a2000000-0000-4000-8000-00000000000'+(i+1):'fictional_cycle_'+tag,tag:'cycle_'+tag,now:clock,origin}));
  const [a,b,viewer]=people;
  for(const id of Object.keys(npcNames))await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,1)").bind(id).run();
  for(const id of ['worldBank','sink','crowd_pool'])await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id).run();
  if(dailyRepUtcDraft)await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES ('daily_pool','pool',0,3,0,0)").run();
  const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
  const {config}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
  const opts={env,fixturePeople:people.map(p=>({personId:p.personId,role:'citizen',displayName:'Fictional '+p.personId})),now:()=>clock,checkPair:box.Game.OrdinaryTerritory.checkPair,isOrdinaryPairAvailable:()=>true,buildGenesis({participants,createdAt}){const r=lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+600000});return r.ok?r.state:null;},namedJudgeRoster:Object.keys(npcNames).map(id=>({id,role:'crowd',npc:true})),config:{...config,dailyRepUtcDraft},humanPairCooldown:true,mixed:true,combinedPaidVotes:true,playerNpcDraft:true,playerNpcReadyDraft:true,playerNpcVoteDraft:true,playerNpcIncomingDraft:true,pickNpcReady:values=>values.includes('N')?'N':'C'};
  const {createOrdinaryFictionalEntrypoint}=await import('../staging/ordinary-fictional-entrypoint-draft.mjs');
  const stageEnv={...env,ORDINARY_STAGING_DATASET:'disposable-fictional-equal-cycle-v4'};
  const createApp=()=>entrypoint?createOrdinaryFictionalEntrypoint({now:()=>clock}):createOrdinaryStagingCompositionDraft(opts);
  let app=createApp();
  const call=async(p,method,path,body)=>app.fetch(await signedProfileFixtureRequest(p,{n:n++,now:clock,origin,method,path,body}),stageEnv);
  const enter=async p=>{const r=await call(p,'POST','/v1/ordinary-profile','{"action":"enter"}');assert.equal(r.status,200,await r.clone().text());return r.json();};
  const read=async(p,path)=>{const r=await call(p,'GET',path);assert.equal(r.status,200,await r.clone().text());return r.json();};
  const row=(q,...v)=>db.prepare(q).bind(...v).first();
  const commit=(p,id,op,attackType,defenseType,finalText)=>call(p,'POST','/v1/battles/'+id+'/commit',JSON.stringify({commandId:op,selection:{attackColor:'y',defenseColor:'y',attackType,defenseType,role:'citizen'},textIntent:{attack:{offerId:'attack_'+attackType,...(finalText?{finalText}:{})},defense:{offerId:'defense_'+defenseType}}}));
  if(entrypoint){
   // This is a correctly seeded personal-v3-shaped fixture, but without the
   // planned repeat viewer overlay it must reject v4 before admitting anyone.
   const rejected=await call(a,'POST','/v1/ordinary-profile','{"action":"enter"}');assert.equal(rejected.status,503);
   assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_profile_admission')).n,0);
   const {installOrdinaryRepeatViewerEffect}=await import('../src/ordinary-progress/ordinary-repeat-viewer-effect-draft.mjs');await installOrdinaryRepeatViewerEffect(db);
  }
  const p0=await enter(a),q0=await enter(b),v0=await enter(viewer);assert.equal(p0.ordinaryProgress.progress.points,10);assert.equal(q0.ordinaryProgress.progress.points,10);assert.equal(v0.ordinaryProgress.progress.points,10);
  const firstResponse=await call(a,'POST','/v1/battles',JSON.stringify({opponentActorId:b.personId,clientOperationId:'cycle-human-first'}));assert.equal(firstResponse.status,201,await firstResponse.clone().text());const first=(await firstResponse.json()).battleId;
  assert.equal((await read(a,'/v1/me')).ordinaryProgress.progress.points,9);
  for(const [p,t,d] of [[a,'N','C'],[b,'T','S']]){const r=await commit(p,first,'cycle-human-'+t,t,d);assert.equal(r.status,200,await r.clone().text());}
  const firstVote=await row('SELECT v.vote_id,d.deadline_at_ms FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?',first);assert.ok(firstVote);
  const publicDirectory=await read(viewer,'/v1/battles?scope=public');assert.ok(publicDirectory.battles.some(x=>x.battleId===first));
  const eligibility=await read(viewer,'/v1/battles/'+first+'/votes');assert.equal(eligibility.eligible,true);
  const cast=await call(viewer,'POST','/v1/battles/'+first+'/votes',JSON.stringify({choice:'B'}));assert.equal(cast.status,200,await cast.clone().text());
  const v1=await read(viewer,'/v1/me');assert.deepEqual([v1.ordinaryProgress.progress.points,v1.ordinaryProgress.progress.rep],[9,1]);
  clock=firstVote.deadline_at_ms+1;await app.scheduled({},stageEnv);
  const firstA=await read(a,'/v1/battles/'+first),firstB=await read(b,'/v1/battles/'+first);assert.equal(firstA.phase,'final');assert.equal(firstB.recognizedOutcome,firstA.recognizedOutcome);
  const firstTally=await row('SELECT status,final_choice,count_a,count_b,npc_count,human_count FROM gameplay_social_vote_deadlines WHERE vote_id=?',firstVote.vote_id);
  assert.equal(firstTally.status,'closed');assert.equal(firstTally.count_a+firstTally.count_b,7);assert.equal(firstTally.npc_count,6);assert.equal(firstTally.human_count,1);assert.equal(firstA.recognizedOutcome,(firstTally.count_a>=4?'A':'B')+'_WIN');
  const savedA=await read(a,'/v1/me'),savedB=await read(b,'/v1/me'),savedV=await read(viewer,'/v1/me');
  const winnerIsB=firstA.recognizedOutcome==='B_WIN';assert.deepEqual([savedV.ordinaryProgress.progress.points,savedV.ordinaryProgress.progress.rep],winnerIsB?[10,3]:[9,0]);
  assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_viewer_vote_charge WHERE vote_id=?',firstVote.vote_id)).n,1);
  clock+=26000;
  const secondResponse=await call(a,'POST','/v1/ordinary/npc-initiative',JSON.stringify({clientOperationId:'cycle-incoming-next'}));assert.equal(secondResponse.status,201,await secondResponse.clone().text());const {battleId:second}=await secondResponse.json();assert.notEqual(first,second);
  const incoming=await row('SELECT npc_incoming,npc_opponent_id FROM ordinary_draft_chat_battle_creates WHERE battle_id=?',second);assert.equal(incoming.npc_incoming,1);assert.ok(npcNames[incoming.npc_opponent_id]);
  assert.deepEqual((await read(a,'/v1/me')).ordinaryProgress.progress,savedA.ordinaryProgress.progress);
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_battle_text_commits WHERE battle_id=? AND side=\'A\'',second)).n,0);
  const r=await commit(a,second,'cycle-npc-authored','N','S','Я готов обсудить факты и ответить за свои слова.');assert.equal(r.status,200,await r.clone().text());
  const vote=await row('SELECT v.vote_id,d.deadline_at_ms FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?',second);assert.ok(vote);
  // Both possible public recognized directions, using the same ready native
  // battle and real current fictional wallet snapshot; no mutation or forced vote.
  const {planOrdinaryPersonalPaidVote}=await import('../src/ordinary-progress/ordinary-personal-paid-vote.local.mjs');
  const raw=JSON.parse((await row('SELECT state_json FROM gameplay_battles WHERE battle_id=?',second)).state_json);
  const playerId='ordinary-network-'+a.personId,npcId=incoming.npc_opponent_id;
  const accounting={...raw,participants:{...raw.participants,A:{...raw.participants.A,id:playerId}},ordinaryIncomingNpc:true};
  const preVote=await readOrdinaryProgressSnapshot(db),judges=Object.keys(npcNames).filter(id=>id!==npcId).slice(0,7);
  const expectedRemainder=(winner,remainder)=>remainder===0?[]:winner==='B'?[{targetId:npcId,amount:remainder,reason:'crowd_vote_remainder_win'}]:[
   {targetId:playerId,amount:Math.ceil(remainder/2),reason:'crowd_vote_remainder_split_defender'},
   {targetId:npcId,amount:Math.floor(remainder/2),reason:'crowd_vote_remainder_split_attacker'}].filter(x=>x.amount>0);
  for(const winner of ['A','B']){
   const ballots=judges.map((npcId,i)=>({npcId,choice:i<4?winner:winner==='A'?'B':'A'}));
   const p=planOrdinaryPersonalPaidVote(accounting,{phase:'final',battleId:second,version:raw.version,recognizedOutcome:winner+'_WIN'},preVote.snapshot,{...config,nowMs:clock},ballots);
   assert.equal(p.kind,'planned');assert.deepEqual(p.result.nativeLog.filter(x=>x.reason.startsWith('crowd_vote_remainder_')).map(({targetId,amount,reason})=>({targetId,amount,reason})),expectedRemainder(winner,3));
  }
  clock=vote.deadline_at_ms+1;await app.scheduled({},stageEnv);
  const secondA=await read(a,'/v1/battles/'+second);assert.equal(secondA.phase,'final');const tally=await row('SELECT status,final_choice,count_a,count_b,npc_count,human_count FROM gameplay_social_vote_deadlines WHERE vote_id=?',vote.vote_id);
  assert.equal(tally.status,'closed');assert.equal(tally.npc_count,7);assert.equal(tally.human_count,0);assert.equal(tally.count_a+tally.count_b,7);assert.equal(secondA.recognizedOutcome,(tally.count_a>=4?'A':'B')+'_WIN');
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_social_npc_ballots WHERE vote_id=?',vote.vote_id)).n,7);
  if(dailyRepUtcDraft){const attempt=await row('SELECT * FROM ordinary_draft_daily_rep_attempt');assert.equal(attempt.actor_id,playerId);assert.equal(attempt.battle_id,second);assert.equal(attempt.completed_at_ms,clock);assert.equal(attempt.day_key,new Date(clock).toISOString().slice(0,10));assert.equal(attempt.gross_rep,1);assert.equal((await row("SELECT rep FROM ordinary_draft_progress WHERE actor_id='daily_pool'")).rep,2);assert.equal((await row("SELECT COUNT(*) n FROM ordinary_draft_ledger WHERE reason='rep_daily_bonus'")).n,1);console.log('DAILY_REP_NATIVE_VOTE_UTC',JSON.stringify(attempt));}
  const finalA=await read(a,'/v1/me'),finalB=await read(b,'/v1/me'),finalV=await read(viewer,'/v1/me');assert.deepEqual(finalB.ordinaryProgress.progress,savedB.ordinaryProgress.progress);assert.deepEqual(finalV.ordinaryProgress.progress,savedV.ordinaryProgress.progress);
  assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_viewer_vote_charge WHERE vote_id=?',vote.vote_id)).n,0);
  assert.deepEqual({...await row('SELECT source_id,target_id,amount,reason FROM ordinary_draft_ledger WHERE entry_id=?',second+':entry-debit:fee')},{source_id:incoming.npc_opponent_id,target_id:'sink',amount:1,reason:'battle_entry_npc'});
  const current=await readOrdinaryProgressSnapshot(db);assert.deepEqual(new Set(current.snapshot.settled),new Set([first,second]));
  const left=7-Math.max(tally.count_a,tally.count_b);
  assert.deepEqual(current.snapshot.ledger.filter(x=>x.relatedEvent===second&&x.reason.startsWith('crowd_vote_remainder_')).map(x=>({targetId:x.receiver,amount:x.amount,reason:x.reason})),expectedRemainder(tally.final_choice,left));
  const actorId='ordinary-network-'+a.personId,canonical=current.snapshot.players.find(x=>x.actorId===actorId);
  const delta=field=>current.snapshot.ledger.filter(x=>x.relatedEvent===second&&x.field===field).reduce((sum,x)=>sum+(x.receiver===actorId?x.amount:0)-(x.source===actorId?x.amount:0),0);
  assert.equal(finalA.ordinaryProgress.progress.points,savedA.ordinaryProgress.progress.points+delta('points'));
  assert.equal(finalA.ordinaryProgress.progress.rep,savedA.ordinaryProgress.progress.rep+delta('rep'));
  assert.equal(finalA.ordinaryProgress.progress.wins,savedA.ordinaryProgress.progress.wins+(secondA.recognizedOutcome==='A_WIN'?1:0));
  assert.deepEqual(finalA.ordinaryProgress.progress,{points:canonical.points,rep:canonical.rep,wins:canonical.wins,influence:canonical.influence,weekly:{gained:current.snapshot.localWeekly[actorId]??0,startAt:current.snapshot.localWeekStart[actorId]??0}});
  app=createApp(); // new reader, same already established world and profiles
  const returned=await enter(a);assert.deepEqual(returned.ordinaryProgress.progress,finalA.ordinaryProgress.progress);
  const mine=await read(a,'/v1/battles?scope=mine');assert.deepEqual(new Set(mine.battles.map(x=>x.battleId)),new Set([first,second]));assert.ok(mine.battles.every(x=>x.phase==='final'));
  assert.equal((await read(a,'/v1/battles/'+first)).recognizedOutcome,firstA.recognizedOutcome);assert.equal((await read(a,'/v1/battles/'+second)).recognizedOutcome,secondA.recognizedOutcome);
  const priorEvents=await read(a,'/v1/battles?scope=public');assert.deepEqual(new Set(priorEvents.ordinaryHistory.map(x=>x.battleId)),new Set([first,second]));
  await app.scheduled({},stageEnv);assert.deepEqual(await readOrdinaryProgressSnapshot(db),current);
  // Same ordinary world when no human chooses to watch: the existing
  // seven-NPC path fills the whole quorum, no new voter rule.
  clock+=180000;
  const thirdResponse=await call(a,'POST','/v1/battles',JSON.stringify({opponentActorId:b.personId,clientOperationId:'cycle-human-no-viewer'}));assert.equal(thirdResponse.status,201,await thirdResponse.clone().text());const third=(await thirdResponse.json()).battleId;
  for(const [p,t,d] of [[a,'N','C'],[b,'T','S']]){const r=await commit(p,third,'cycle-third-'+t,t,d);assert.equal(r.status,200,await r.clone().text());}
  const thirdVote=await row('SELECT v.vote_id,d.deadline_at_ms FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?',third);assert.ok(thirdVote);
  clock=thirdVote.deadline_at_ms+1;await app.scheduled({},stageEnv);const thirdTally=await row('SELECT status,count_a,count_b,npc_count,human_count FROM gameplay_social_vote_deadlines WHERE vote_id=?',thirdVote.vote_id);
  assert.deepEqual([thirdTally.status,thirdTally.npc_count,thirdTally.human_count,thirdTally.count_a+thirdTally.count_b],['closed',7,0,7]);
  assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_viewer_vote_charge WHERE vote_id=?',thirdVote.vote_id)).n,0);
  assert.deepEqual((await read(viewer,'/v1/me')).ordinaryProgress.progress,savedV.ordinaryProgress.progress);
  const thirdSaved=await readOrdinaryProgressSnapshot(db);assert.deepEqual(new Set(thirdSaved.snapshot.settled),new Set([first,second,third]));await app.scheduled({},stageEnv);assert.deepEqual(await readOrdinaryProgressSnapshot(db),thirdSaved);
  if(entrypoint){
   // Existing strictly fictional equal-v4 native entrypoint, unchanged default.
   // This flag is exercised only by the locally disposable fixture.
   const field='ORDINARY_STAGING_PRIVATE_NPC_REPLIES',exact='fictional-private-npc-replies-v1';
   const postPath='/v1/ordinary/public-messages',dmPath='/v1/ordinary/private-messages?after=0';
   const textRequest=(p,key,text)=>signedProfileFixtureRequest(p,{n:n++,now:clock,origin,method:'POST',path:postPath,body:JSON.stringify({type:'message.create',clientOperationId:key,content:{text}})});
   const mailbox=async(p,envOverride)=>{const response=await app.fetch(await signedProfileFixtureRequest(p,{n:n++,now:clock,origin,method:'GET',path:dmPath}),envOverride);assert.equal(response.status,200);return response.json();};
   const count=async table=>(await row('SELECT COUNT(*) n FROM '+table)).n;
   const exactEnv={...stageEnv,[field]:exact};
   const hooks=[];const context={waitUntil(task){assert.equal(typeof task.then,'function');hooks.push(task);}};
   const plain=await mailbox(a,stageEnv);assert.equal(Object.hasOwn(plain,'npcReplies'),false);
   for(const [i,variant] of [stageEnv,{...stageEnv,[field]:false},{...stageEnv,[field]:true},{...stageEnv,[field]:'fictional-private-npc-replies-vl'}].entries()){
    const rr=await app.fetch(await textRequest(a,'cycle-feature-off-'+i,'Обычный текст при выключенной личке '+i),variant,context);
    assert.equal(rr.status,200,await rr.clone().text());const ack=await rr.json();
    assert.equal((await row('SELECT npc_reply_capture FROM ordinary_draft_public_messages WHERE message_id=?',ack.message.messageId)).npc_reply_capture,0);
   }
   assert.equal(await count('ordinary_draft_private_npc_pending'),0);assert.equal(await count('ordinary_draft_private_npc_reply'),0);assert.equal(hooks.length,0);
   const wrongDataset={...stageEnv,ORDINARY_STAGING_DATASET:'disposable-fictional-personal-npc-v3',[field]:exact};
   const wrong=await app.fetch(await textRequest(a,'cycle-feature-wrong-dataset','Не тот вымышленный набор'),wrongDataset,context);
   assert.equal(wrong.status,404);assert.equal(await count('ordinary_draft_private_npc_pending'),0);assert.equal(hooks.length,0);
   // A disposable test changes one required trigger, then restores its exact SQL.
   const guard=await row("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='ordinary_draft_private_npc_followup_immutable'");
   assert.ok(guard?.sql);await db.prepare('DROP TRIGGER ordinary_draft_private_npc_followup_immutable').run();
   try{
    const incomplete=await app.fetch(await textRequest(a,'cycle-feature-incomplete-schema','Обычный текст, схема неполна'),exactEnv,context);
    assert.equal(incomplete.status,200,await incomplete.clone().text());
    assert.equal(await count('ordinary_draft_private_npc_pending'),0);assert.equal(hooks.length,0);
   }finally{await db.prepare(guard.sql).run();}
   assert.equal(incoming.npc_opponent_id,'npc_hot');
   clock++;
   // Force only the existing decision write to fail after signed ordinary
   // commit. No live credentials, access or storage overrides.
   let failed=0;
   const failDb={prepare(statement){
     if(!failed&&/^INSERT INTO ordinary_draft_private_npc_reply\b/.test(statement.trim())){failed++;throw Error('fixture: decision interrupted');}
     return db.prepare(statement);
    },batch(statements){return db.batch(statements);}};
   const oldEnv={...exactEnv,DB:failDb};
   const oldRes=await app.fetch(await textRequest(a,'cycle-private-pending-old','Старая подтверждённая реплика'),oldEnv);
   assert.equal(oldRes.status,200,await oldRes.clone().text());const oldAck=await oldRes.json(),oldSource=oldAck.message.messageId;
   assert.equal(failed,1);assert.equal(await count('ordinary_draft_private_npc_pending'),1);assert.equal(await count('ordinary_draft_private_npc_reply'),0);
   // Correct flag without execution context: current response exists, prior
   // remains pending, and no guarantee of deferred execution is claimed.
   clock++;
   const noCtx=await app.fetch(await textRequest(a,'cycle-private-no-context','Новая реплика без контекста'),exactEnv);
   assert.equal(noCtx.status,200,await noCtx.clone().text());const noCtxAck=await noCtx.json();
   assert.equal(await count('ordinary_draft_private_npc_pending'),2);
   assert.equal(await count('ordinary_draft_private_npc_reply'),1);
   assert.equal(await row('SELECT reply_id FROM ordinary_draft_private_npc_reply WHERE source_message_id=?',oldSource),null);
   assert.equal(await count('ordinary_draft_private_npc_followup'),0);
   clock++;
   let rejectedContextCalls=0;
   const rejectedContext={waitUntil(){rejectedContextCalls++;throw Error('fixture: no continuation lease');}};
   const rejectedContinuation=await app.fetch(await textRequest(a,'cycle-private-rejected-context','Новая реплика, контекст отклонён'),exactEnv,rejectedContext);
   assert.equal(rejectedContinuation.status,200);assert.equal(rejectedContextCalls,1);
   // Do not start untracked old work merely because the context rejected it.
   await rejectedContinuation.json();
   assert.equal(await count('ordinary_draft_private_npc_pending'),3);
   assert.equal(await count('ordinary_draft_private_npc_reply'),2);
   assert.equal(await count('ordinary_draft_private_npc_followup'),0);
   // Hold only the older-work receipt in the supplied context. The new ACK
   // returns while the old operation is still unresolved.
   let release,arrive;const held=new Promise(r=>{release=r;}),arrived=new Promise(r=>{arrive=r;});
   const heldDb={prepare(statement){
    if(/^INSERT INTO ordinary_draft_private_npc_followup\b/.test(statement.trim()))return {bind(...args){const original=db.prepare(statement).bind(...args);return {async run(){arrive();await held;return original.run();}}}};
    return db.prepare(statement);
   },batch(statements){return db.batch(statements);}};
   const bgEnv={...exactEnv,DB:heldDb};
   clock++;
   let response;
   try{
    response=await app.fetch(await textRequest(a,'cycle-private-enabled-new','Новая реплика с контекстом'),bgEnv,context);
    assert.equal(response.status,200,await response.clone().text());assert.equal(hooks.length,1);
    await arrived;
    const ack=await response.json();assert.equal((await row('SELECT npc_reply_capture FROM ordinary_draft_public_messages WHERE message_id=?',ack.message.messageId)).npc_reply_capture,1);
    assert.equal(await count('ordinary_draft_private_npc_pending'),4);
    assert.equal(await count('ordinary_draft_private_npc_reply'),3);
    assert.equal(await row('SELECT reply_id FROM ordinary_draft_private_npc_reply WHERE source_message_id=?',oldSource),null);
   }finally{release();}
   await Promise.all(hooks);
   const own=await mailbox(a,exactEnv);assert.equal(own.npcReplies.length,4);assert.ok(own.npcReplies.every(m=>m.npcId===incoming.npc_opponent_id));
   assert.equal(new Set(own.npcReplies.map(m=>m.messageId)).size,4);
   assert.deepEqual(own.npcContacts,[{npcId:incoming.npc_opponent_id,npcDisplayName:own.npcReplies[0].npcDisplayName}]);
   const bMailbox=await mailbox(b,exactEnv),viewerMailbox=await mailbox(viewer,exactEnv),ordinaryMailbox=await mailbox(a,stageEnv);
   assert.equal(Object.hasOwn(bMailbox,'npcReplies'),false);assert.equal(Object.hasOwn(viewerMailbox,'npcReplies'),false);
   assert.deepEqual(bMailbox.npcContacts,[]);assert.deepEqual(viewerMailbox.npcContacts,[]);
   assert.equal(Object.hasOwn(ordinaryMailbox,'npcReplies'),false);assert.equal(Object.hasOwn(ordinaryMailbox,'npcContacts'),false);
   assert.equal(await count('ordinary_draft_private_npc_followup'),1);
   const duplicate=await app.fetch(await textRequest(a,'cycle-private-enabled-new','Новая реплика с контекстом'),exactEnv,context);
   assert.equal(duplicate.status,200);assert.equal(hooks.length,1);
   assert.equal(await count('ordinary_draft_private_npc_reply'),4);
   assert.deepEqual(await readOrdinaryProgressSnapshot(db),thirdSaved);
   console.log(process.env.ORDINARY_COMBINED_EQUAL_VOTES_D1==='1'?'ORDINARY_PRIVATE_NPC_ENTRYPOINT_OPT_IN_D1_PASS':'ORDINARY_PRIVATE_NPC_ENTRYPOINT_OPT_IN_SQLITE_PASS');
  }
  if(entrypoint)console.log(process.env.ORDINARY_COMBINED_EQUAL_VOTES_D1==='1'?'ORDINARY_COMBINED_ENTRYPOINT_D1_PASS':'ORDINARY_COMBINED_ENTRYPOINT_SQLITE_PASS');
  else console.log(process.env.ORDINARY_COMBINED_EQUAL_VOTES_D1==='1'?'ORDINARY_COMBINED_EQUAL_VOTES_D1_PASS':'ORDINARY_COMBINED_EQUAL_VOTES_SQLITE_PASS');
 }finally{Date.now=realNow;Math.random=realRandom;await dispose();}
});

test('daily UTC REP shared across native direct and seven-NPC personal recognition',{skip:!dailyRepUtcDraft},async()=>{
 const {db,dispose}=await openCombinedFixture();
 const realNow=Date.now,realRandom=Math.random;
 try{
  await import('../../docs/conflict/tactical-resolver.js');await import('../../docs/conflict/tactical-lifecycle.js');
  const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
  const box={Game:{}};box.window=box;vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  const {npcNames}=await import('../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs');
  // Noon avoids an accidental UTC day rollover during the actual vote window.
  let clock=Math.floor(realNow()/86400000)*86400000+43200000,n=1;Date.now=()=>clock;Math.random=()=>0.1;
  const a=await insertFictionalProfileSession(db,{personId:'fictional_daily_crosspath',tag:'daily_crosspath',now:clock,origin});
  // The existing composition constructor requires two roster entries. Only
  // A has a person, device, session or admission; the unused roster entry
  // never participates in anything.
  const fixturePeople=[{personId:a.personId,role:'citizen',displayName:'Fictional Daily'},{personId:'fictional_daily_unused',role:'citizen',displayName:'Fictional Unused'}];
  for(const id of Object.keys(npcNames))await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,1)").bind(id).run();
  for(const id of ['worldBank','sink','crowd_pool'])await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id).run();
  await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES ('daily_pool','pool',0,3,0,0)").run();
  const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
  const {config}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
  const opts={env,fixturePeople,now:()=>clock,checkPair:box.Game.OrdinaryTerritory.checkPair,isOrdinaryPairAvailable:()=>true,buildGenesis({participants,createdAt}){const r=lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+600000});return r.ok?r.state:null;},namedJudgeRoster:Object.keys(npcNames).map(id=>({id,role:'crowd',npc:true})),config:{...config,dailyRepUtcDraft},playerNpcDraft:true,playerNpcReadyDraft:true,playerNpcVoteDraft:true,pickNpcReady:values=>values.includes('N')?'N':'C'};
  let app=createOrdinaryStagingCompositionDraft(opts);
  const request=(method,path,body)=>signedProfileFixtureRequest(a,{n:n++,now:clock,origin,method,path,body});
  const call=async(method,path,body,status=200)=>{const r=await app.fetch(await request(method,path,body));assert.equal(r.status,status,await r.clone().text());return r.json();};
  const row=(q,...v)=>db.prepare(q).bind(...v).first();
  const actorId='ordinary-network-'+a.personId,dayKey=new Date(clock).toISOString().slice(0,10);
  const attempts=async()=>(await db.prepare('SELECT * FROM ordinary_draft_daily_rep_attempt ORDER BY actor_id,day_key').all()).results.map(x=>({...x}));
  const bonus=async()=>(await db.prepare("SELECT * FROM ordinary_draft_ledger WHERE reason='rep_daily_bonus' ORDER BY entry_id").all()).results.map(x=>({...x}));
  const pool=()=>row("SELECT rep FROM ordinary_draft_progress WHERE actor_id='daily_pool'");
  const own=()=>call('GET','/v1/me');
  const raw=async id=>JSON.parse((await row('SELECT state_json FROM gameplay_battles WHERE battle_id=?',id)).state_json);
  const challenge=async(npc,key)=>{
   const eligible=await call('GET','/v1/players?scope=challengeable');assert.ok(eligible.players.some(p=>p.actorId===npc));
   const {battleId}=await call('POST','/v1/battles',JSON.stringify({opponentActorId:npc,clientOperationId:key}),201);
   const created=await row('SELECT npc_opponent_id FROM ordinary_draft_chat_battle_creates WHERE battle_id=?',battleId);assert.equal(created.npc_opponent_id,npc);
   return battleId;
  };
  const commit=(id,op,finalText)=>call('POST','/v1/battles/'+id+'/commit',JSON.stringify({commandId:op,selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'citizen'},textIntent:{attack:{offerId:'attack_N',...(finalText?{finalText}:{})},defense:{offerId:'defense_S'}}}));
  assert.equal((await call('POST','/v1/ordinary-profile','{"action":"enter"}')).ordinaryProgress.progress.points,10);
  assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_profile_admission')).n,1);
  assert.deepEqual(await attempts(),[]);assert.deepEqual(await bonus(),[]);assert.equal((await pool()).rep,3);
  const first=await challenge('npc_weak','daily-crosspath-direct');
  await commit(first,'daily-crosspath-direct-commit');await app.scheduled({});
  const direct=await raw(first);assert.equal(direct.phase,'final');assert.equal(direct.mechanicalOutcome,'A_WIN');assert.equal(direct.recognizedOutcome,'A_WIN');assert.equal(direct.socialVoteTrigger,'NONE');
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_social_votes WHERE battle_id=?',first)).n,0);
  assert.equal((await row('SELECT recognized_outcome FROM ordinary_draft_result WHERE battle_id=?',first)).recognized_outcome,'A_WIN');
  const firstAttempt=await attempts(),firstBonus=await bonus();
  assert.deepEqual(firstAttempt,[{actor_id:actorId,day_key:dayKey,battle_id:first,completed_at_ms:clock,gross_rep:1}]);
  assert.equal(firstBonus.length,1);assert.deepEqual([firstBonus[0].battle_id,firstBonus[0].source_id,firstBonus[0].target_id,firstBonus[0].amount],[first,'daily_pool',actorId,1]);assert.equal((await pool()).rep,2);
  const afterFirst=(await own()).ordinaryProgress.progress;
  clock+=26000;
  const second=await challenge('npc_sad','daily-crosspath-vote');assert.notEqual(second,first);
  await commit(second,'daily-crosspath-authored','Я готов обсудить факты и ответить за свои слова.');
  const vote=await row('SELECT v.vote_id,d.deadline_at_ms FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?',second);assert.ok(vote);
  assert.equal((await raw(second)).socialVoteTrigger,'AUTHORED_TEXT');
  clock=vote.deadline_at_ms+1;assert.equal(new Date(clock).toISOString().slice(0,10),dayKey);
  await app.scheduled({});
  const nativeRevealed=await raw(second);assert.equal(nativeRevealed.phase,'revealed');assert.equal(nativeRevealed.recognizedOutcome,'PENDING');
  const recognized=await call('GET','/v1/battles/'+second);assert.equal(recognized.phase,'final');
  const persistedRecognition=await row('SELECT recognized_outcome FROM gameplay_closed_draw_recognition WHERE battle_id=? AND battle_version=?',second,nativeRevealed.version);
  assert.equal(persistedRecognition.recognized_outcome,recognized.recognizedOutcome);
  const tally=await row('SELECT status,final_choice,count_a,count_b,npc_count,human_count FROM gameplay_social_vote_deadlines WHERE vote_id=?',vote.vote_id);
  assert.deepEqual([tally.status,tally.npc_count,tally.human_count,tally.count_a+tally.count_b],['closed',7,0,7]);
  assert.equal(recognized.recognizedOutcome,(tally.count_a>=4?'A':'B')+'_WIN');
  const ballots=(await db.prepare('SELECT ordinary_npc_id FROM gameplay_social_npc_ballots WHERE vote_id=?').bind(vote.vote_id).all()).results;
  assert.equal(ballots.length,7);assert.equal(new Set(ballots.map(x=>x.ordinary_npc_id)).size,7);assert.ok(ballots.every(x=>Object.hasOwn(npcNames,x.ordinary_npc_id)&&x.ordinary_npc_id!=='npc_sad'));
  assert.equal((await row('SELECT recognized_outcome FROM ordinary_draft_result WHERE battle_id=?',second)).recognized_outcome,recognized.recognizedOutcome);
  assert.deepEqual(await attempts(),firstAttempt);assert.deepEqual(await bonus(),firstBonus);assert.equal((await pool()).rep,2);
  assert.equal((await row("SELECT COUNT(*) n FROM ordinary_draft_ledger WHERE battle_id=? AND source_id='daily_pool'",second)).n,0);
  const snapshot=await readOrdinaryProgressSnapshot(db,{dailyRepUtcDraft:true});
  assert.deepEqual(new Set(snapshot.snapshot.settled),new Set([first,second]));
  const entries=snapshot.snapshot.ledger.filter(x=>x.relatedEvent===second);assert.ok(entries.length>1);assert.ok(entries.some(x=>x.field==='points'));assert.ok(entries.every(x=>x.reason!=='rep_daily_bonus'));
  const delta=field=>entries.filter(x=>x.field===field).reduce((sum,x)=>sum+(x.receiver===actorId?x.amount:0)-(x.source===actorId?x.amount:0),0);
  const afterSecond=(await own()).ordinaryProgress.progress;
  assert.equal(afterSecond.points,afterFirst.points+delta('points'));assert.equal(afterSecond.rep,afterFirst.rep+delta('rep'));assert.equal(afterSecond.wins,afterFirst.wins+(recognized.recognizedOutcome==='A_WIN'?1:0));
  assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_profile_admission')).n,1);
  app=createOrdinaryStagingCompositionDraft(opts); // fresh composition, same native binding, not a DB reopen
  assert.deepEqual((await own()).ordinaryProgress.progress,afterSecond);
  const mine=await call('GET','/v1/battles?scope=mine');assert.deepEqual(new Set(mine.battles.map(x=>x.battleId)),new Set([first,second]));assert.ok(mine.battles.every(x=>x.phase==='final'));
  await app.scheduled({});assert.deepEqual(await readOrdinaryProgressSnapshot(db,{dailyRepUtcDraft:true}),snapshot);
  assert.deepEqual(await attempts(),firstAttempt);assert.deepEqual(await bonus(),firstBonus);assert.equal((await pool()).rep,2);
  console.log(process.env.ORDINARY_COMBINED_EQUAL_VOTES_D1==='1'?'DAILY_REP_DIRECT_THEN_SEVEN_NPC_UTC_D1_PASS':'DAILY_REP_DIRECT_THEN_SEVEN_NPC_UTC_SQLITE_PASS');
 }finally{Date.now=realNow;Math.random=realRandom;await dispose();}
});

test('first personal expiry preserves daily UTC REP for next recognized completion',{skip:!dailyRepUtcDraft},async()=>{
 const {db,dispose}=await openCombinedFixture();
 const realNow=Date.now,realRandom=Math.random;
 try{
  await import('../../docs/conflict/tactical-resolver.js');await import('../../docs/conflict/tactical-lifecycle.js');
  const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
  const box={Game:{}};box.window=box;vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  const {npcNames}=await import('../src/ordinary-progress/ordinary-npc-event-fact-draft.mjs');
  // Use the same existing local UTC fixture clock and signed composition as
  // the cross-path test; the native ten-minute expiry stays within one day.
  let clock=Math.floor(realNow()/86400000)*86400000+43200000,n=1;Date.now=()=>clock;Math.random=()=>0.1;
  const a=await insertFictionalProfileSession(db,{personId:'fictional_daily_expiry',tag:'daily_expiry',now:clock,origin});
  const fixturePeople=[{personId:a.personId,role:'citizen',displayName:'Fictional Daily'},{personId:'fictional_daily_unused',role:'citizen',displayName:'Fictional Unused'}];
  for(const id of Object.keys(npcNames))await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'crowd',10,0,0,1)").bind(id).run();
  for(const id of ['worldBank','sink','crowd_pool'])await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id).run();
  await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES ('daily_pool','pool',0,3,0,0)").run();
  const env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
  const {config}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
  const opts={env,fixturePeople,now:()=>clock,checkPair:box.Game.OrdinaryTerritory.checkPair,isOrdinaryPairAvailable:()=>true,buildGenesis({participants,createdAt}){const r=lc.createBattle({battleId:crypto.randomUUID(),participants,createdAt,deadlineAt:createdAt+600000});return r.ok?r.state:null;},namedJudgeRoster:Object.keys(npcNames).map(id=>({id,role:'crowd',npc:true})),config:{...config,dailyRepUtcDraft},playerNpcDraft:true,playerNpcReadyDraft:true,playerNpcVoteDraft:true,pickNpcReady:values=>values.includes('N')?'N':'C'};
  let app=createOrdinaryStagingCompositionDraft(opts);
  const call=async(method,path,body,status=200)=>{const r=await app.fetch(await signedProfileFixtureRequest(a,{n:n++,now:clock,origin,method,path,body}));assert.equal(r.status,status,await r.clone().text());return r.json();};
  const row=(q,...v)=>db.prepare(q).bind(...v).first(),rows=async(q,...v)=>(await db.prepare(q).bind(...v).all()).results.map(x=>({...x}));
  const actorId='ordinary-network-'+a.personId,dayKey=new Date(clock).toISOString().slice(0,10),snap=()=>readOrdinaryProgressSnapshot(db,{dailyRepUtcDraft:true});
  const attempts=()=>rows('SELECT * FROM ordinary_draft_daily_rep_attempt ORDER BY actor_id,day_key');
  const bonus=()=>rows("SELECT * FROM ordinary_draft_ledger WHERE reason='rep_daily_bonus' ORDER BY entry_id");
  const pool=()=>row("SELECT rep FROM ordinary_draft_progress WHERE actor_id='daily_pool'");
  const own=()=>call('GET','/v1/me'),history=async()=>(await call('GET','/v1/battles?scope=public')).ordinaryHistory;
  const raw=async id=>JSON.parse((await row('SELECT state_json FROM gameplay_battles WHERE battle_id=?',id)).state_json);
  const create=async(npc,key)=>{
   assert.ok((await call('GET','/v1/players?scope=challengeable')).players.some(p=>p.actorId===npc));
   const {battleId}=await call('POST','/v1/battles',JSON.stringify({opponentActorId:npc,clientOperationId:key}),201);
   assert.equal((await row('SELECT npc_opponent_id FROM ordinary_draft_chat_battle_creates WHERE battle_id=?',battleId)).npc_opponent_id,npc);return battleId;
  };
  const noDaily=async()=>{assert.deepEqual(await attempts(),[]);assert.deepEqual(await bonus(),[]);assert.equal((await pool()).rep,3);assert.equal((await row("SELECT COUNT(*) n FROM ordinary_draft_ledger WHERE source_id='daily_pool'")).n,0);};
  assert.equal((await call('POST','/v1/ordinary-profile','{"action":"enter"}')).ordinaryProgress.progress.points,10);
  assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_profile_admission')).n,1);
  assert.deepEqual((await snap()).snapshot.settled,[]);await noDaily();
  const first=await create('npc_weak','daily-expiry-first');
  const waiting=await raw(first);assert.equal(waiting.phase,'waiting');assert.ok(waiting.commits.B);assert.equal(waiting.commits.A,undefined);
  const fee=await row('SELECT source_id,target_id,amount,reason FROM ordinary_draft_ledger WHERE entry_id=?',first+':entry-debit:fee');
  assert.deepEqual({...fee},{source_id:actorId,target_id:'sink',amount:1,reason:'battle_entry'});
  const priced=await snap(),pricedOwn=(await own()).ordinaryProgress.progress;
  assert.equal(pricedOwn.points,9);assert.deepEqual(priced.snapshot.settled,[]);assert.equal(priced.snapshot.ledger.length,1);await noDaily();
  clock=waiting.deadlineAt-1;await app.scheduled({});assert.deepEqual(await raw(first),waiting);
  clock=waiting.deadlineAt+1;assert.equal(new Date(clock).toISOString().slice(0,10),dayKey);await app.scheduled({});
  const expired=await raw(first);assert.equal(expired.phase,'expired');assert.equal(expired.version,waiting.version+1);assert.equal(expired.recognizedOutcome,null);
  assert.equal((await call('GET','/v1/battles/'+first)).phase,'expired');
  const expiredOwn=(await call('GET','/v1/battles?scope=mine')).battles.find(x=>x.battleId===first);assert.equal(expiredOwn?.phase,'expired');assert.equal(expiredOwn.awaitingMyAction,false);
  const firstCommands=()=>rows('SELECT * FROM gameplay_command_receipts WHERE battle_id=? ORDER BY command_id',first);
  const firstReceipt=await row('SELECT * FROM ordinary_draft_chat_battle_creates WHERE battle_id=?',first),expiredCommands=await firstCommands();
  const firstLedger=()=>rows('SELECT * FROM ordinary_draft_ledger WHERE battle_id=? ORDER BY sequence',first),expiredLedger=await firstLedger();
  const assertExpired=async()=>{
   assert.deepEqual(await raw(first),expired);assert.deepEqual(await firstCommands(),expiredCommands);assert.deepEqual(await firstLedger(),expiredLedger);
   assert.deepEqual(await row('SELECT * FROM ordinary_draft_chat_battle_creates WHERE battle_id=?',first),firstReceipt);
   assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_result WHERE battle_id=?',first)).n,0);assert.equal((await row('SELECT COUNT(*) n FROM gameplay_social_votes WHERE battle_id=?',first)).n,0);
   assert.equal((await row("SELECT COUNT(*) n FROM gameplay_battle_text_commits WHERE battle_id=? AND side='A'",first)).n,0);
  };
  await assertExpired();assert.deepEqual(await history(),[]);assert.deepEqual(await snap(),priced);assert.deepEqual((await own()).ordinaryProgress.progress,pricedOwn);await noDaily();
  await app.scheduled({});await assertExpired();assert.deepEqual(await snap(),priced);await noDaily();
  // Distinct eligible ordinary opponent, same genuine admitted citizen.
  clock++;const second=await create('npc_sad','daily-expiry-next');assert.notEqual(first,second);
  assert.equal(new Date(clock).toISOString().slice(0,10),dayKey);await noDaily();
  await call('POST','/v1/battles/'+second+'/commit',JSON.stringify({commandId:'daily-expiry-next-commit',selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'S',role:'citizen'},textIntent:{attack:{offerId:'attack_N'},defense:{offerId:'defense_S'}}}));
  await app.scheduled({});
  const final=await raw(second);assert.equal(final.phase,'final');assert.equal(final.socialVoteTrigger,'NONE');assert.equal(final.recognizedOutcome,'A_WIN');
  assert.equal((await call('GET','/v1/battles/'+second)).recognizedOutcome,'A_WIN');
  assert.equal((await row('SELECT recognized_outcome FROM ordinary_draft_result WHERE battle_id=?',second)).recognized_outcome,'A_WIN');
  const savedAttempts=await attempts(),savedBonus=await bonus();
  assert.deepEqual(savedAttempts,[{actor_id:actorId,day_key:dayKey,battle_id:second,completed_at_ms:clock,gross_rep:1}]);
  assert.equal(savedBonus.length,1);assert.deepEqual([savedBonus[0].battle_id,savedBonus[0].source_id,savedBonus[0].target_id,savedBonus[0].amount],[second,'daily_pool',actorId,1]);
  assert.equal((await pool()).rep,2);assert.equal((await row("SELECT COUNT(*) n FROM ordinary_draft_ledger WHERE source_id='daily_pool'")).n,1);
  const saved=await snap(),savedOwn=(await own()).ordinaryProgress.progress,savedHistory=await history();
  assert.deepEqual(saved.snapshot.settled,[second]);assert.equal(savedHistory.length,1);assert.equal(savedHistory[0].battleId,second);await assertExpired();
  app=createOrdinaryStagingCompositionDraft(opts); // fresh app, same native binding, not physical DB reopen
  await app.scheduled({});assert.deepEqual(await snap(),saved);assert.deepEqual((await own()).ordinaryProgress.progress,savedOwn);assert.deepEqual(await history(),savedHistory);
  assert.deepEqual(await attempts(),savedAttempts);assert.deepEqual(await bonus(),savedBonus);assert.equal((await pool()).rep,2);await assertExpired();
  assert.equal((await row('SELECT COUNT(*) n FROM gameplay_battles')).n,2);assert.equal((await row('SELECT COUNT(*) n FROM ordinary_draft_profile_admission')).n,1);
  console.log(process.env.ORDINARY_COMBINED_EQUAL_VOTES_D1==='1'?'DAILY_REP_FIRST_EXPIRY_THEN_COMPLETION_UTC_D1_PASS':'DAILY_REP_FIRST_EXPIRY_THEN_COMPLETION_UTC_SQLITE_PASS');
 }finally{Date.now=realNow;Math.random=realRandom;await dispose();}
});
