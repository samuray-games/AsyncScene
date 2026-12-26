// Actual native battle lifecycle + SQL transitions and canonical ordinary
// settlement on disposable SQLite; no HTTP, real identities or new owner.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,readdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
import {createOrdinaryScopedBattlePersistence} from '../src/ordinary-progress/ordinary-scoped-battle-persistence.mjs';
import {createOrdinaryNpcPairMemoryDraft,createOrdinaryNpcRelationshipDraft} from '../src/ordinary-progress/ordinary-npc-relationship-draft.mjs';
import {createOrdinaryStagingCompositionDraft} from '../src/ordinary-progress/ordinary-staging-composition-draft.mjs';
import {readOrdinaryProgressSnapshot} from '../src/ordinary-progress/ordinary-progress-store.mjs';
await import('../../docs/conflict/tactical-resolver.js');
await import('../../docs/conflict/tactical-lifecycle.js');
const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const {config}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
const dir=mkdtempSync(join(tmpdir(),'npc-pair-memory-')),path=join(dir,'world.sqlite');
const useD1=process.env.ORDINARY_NPC_PAIR_D1==='1';
let sqlite=useD1?null:new DatabaseSync(path),now=1798000000000,platform=null,openD1=null;
if(useD1){
 const {getPlatformProxy}=await import('wrangler');
 const cfg=join(dir,'wrangler.json');
 writeFileSync(join(dir,'fixture.mjs'),'export default {fetch(){return new Response("fixture")}};');
 writeFileSync(cfg,JSON.stringify({name:'ordinary-npc-pair-fixture',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-pair-memory',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
 openD1=()=>getPlatformProxy({configPath:cfg,persist:{path:join(dir,'d1')}});
 platform=await openD1();
}
function bind(sql,args=[]){return {sql,args,bind(...v){return bind(sql,v)},run(){const r=sqlite.prepare(sql).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},all(){return {success:true,results:sqlite.prepare(sql).all(...args).map(r=>({...r}))}},first(){const r=sqlite.prepare(sql).get(...args);return r?{...r}:null}}}
const db={prepare(sql){return useD1?platform.env.DB.prepare(sql):bind(sql)},async batch(stmts){if(useD1)return platform.env.DB.batch(stmts);sqlite.exec('BEGIN IMMEDIATE');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.sql)?s.all():s.run());sqlite.exec('COMMIT');return out}catch(e){sqlite.exec('ROLLBACK');throw e}}};
const ids=['npc_hot','npc_weak','npc_veteran'];
const persistence=createOrdinaryScopedBattlePersistence(db,config);
const own=createOrdinaryNpcPairMemoryDraft(db),rel=createOrdinaryNpcRelationshipDraft(db);
const win={attackColor:'r',defenseColor:'o',attackType:'N',defenseType:'S',role:'crowd'};
const lose={attackColor:'o',defenseColor:'y',attackType:'N',defenseType:'S',role:'crowd'};
const phase=async(state,cmd)=>{
 const result=lc.execute(state,cmd,now);assert.ok(result.ok,JSON.stringify(result));
 const events=result.state.events.filter(e=>result.eventIds.includes(e.eventId));
 const st=db.prepare('INSERT INTO gameplay_apply_transition VALUES (?,?,?,?,?,?,?,?,?)').bind(state.battleId,state.version,cmd.commandId,JSON.stringify(cmd),result.code,JSON.stringify(result.eventIds),JSON.stringify(result.state),JSON.stringify(events),now);
 await persistence.runNativeTransition(st,result.state,now);
 return result.state;
};
let counter=0;
async function battle(a,b,{pending=false,scope=true}={}){
 now+=1000;counter++;
 const id='a1000000-0000-4000-8000-'+String(counter).padStart(12,'0');
 let s=lc.createBattle({battleId:id,createdAt:now,deadlineAt:now+60000,participants:{A:{id:a,role:'crowd'},B:{id:b,role:'crowd'}}}).state;
 const create=db.prepare('INSERT INTO gameplay_create_battle VALUES (?,?,?,?)').bind(id,JSON.stringify(s),JSON.stringify(s.events[0]),now);
 if(scope)await persistence.runOrdinaryCreation([create],s);else await db.batch([create]);
 if(pending)return s;
 for(const [type,actor,selection] of [['commit',a,win],['commit',b,lose],['reveal','system',null],['finalize','system',null]]){
  const c={type,actorId:actor,participantId:actor==='system'?null:actor,commandId:id+':'+type+':'+actor,expectedVersion:s.version};
  if(selection)c.selection=selection;
  if(type==='finalize'){assert.equal(s.mechanicalOutcome,'A_WIN');c.recognizedOutcome=s.mechanicalOutcome;}
  s=await phase(s,c);
 }
 return s;
}
try{
 const files=[...readdirSync(new URL('../migrations/',import.meta.url)).sort().map(f=>new URL('../migrations/'+f,import.meta.url)),
  ...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-named-judge-fixture.sql','ordinary-profile-admission-draft.sql'].map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url))];
 for(const file of files){
  const sql=readFileSync(file,'utf8');
  if(!useD1){sqlite.exec(sql);continue;}
  const statements=JSON.parse(execFileSync('python3',['-c',`import sys,sqlite3,json
buffer='';out=[]
for line in sys.stdin:
 for char in line:
  buffer+=char
  if char==';' and sqlite3.complete_statement(buffer):
   out.append(buffer);buffer=''
if buffer.strip() and not all(x.strip().startswith('--') or not x.strip() for x in buffer.splitlines()):raise ValueError("incomplete SQL")
print(json.dumps(out))`],{input:sql,encoding:'utf8'}));
  for(const st of statements){
   const effective=st.replace(/^\s*(?:--[^\n]*\n\s*)*/,'').trim();
   if(/^PRAGMA foreign_keys\s*=\s*ON\s*;$/i.test(effective))continue;
   await db.prepare(st).run();
  }
 }
 for(const id of [...ids,'worldBank','crowd_pool'])await db.prepare('INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,?,?,?,?,?)').bind(id,ids.includes(id)?'crowd':'pool',30,3,0,0).run();
 assert.equal(await own(ids[0],ids[1]),null);
 const legacy=await battle('npc_hot','npc_weak',{scope:false});
 assert.equal(await own('npc_hot','npc_weak'),null);assert.equal(legacy.phase,'final');
 const first=await battle('npc_veteran','npc_hot');
 const old=await own('npc_hot','npc_veteran');
 assert.deepEqual(old,{eventId:'ordinary-result:'+first.battleId,createdAt:first.createdAt,opponentId:'npc_veteran',block:'defeat',messageId:'ordinary-result:'+first.battleId+':own-reaction:npc_hot'});
 assert.equal((await own('npc_veteran','npc_hot')).block,'victory');
 assert.equal(await rel('npc_veteran','npc_hot'),null);
 const second=await battle('npc_veteran','npc_weak');
 const hotFact=await rel('npc_hot','npc_veteran'),weakFact=await rel('npc_weak','npc_veteran');
 assert.equal(weakFact.eventId,'ordinary-result:'+second.battleId);
 assert.equal(hotFact.eventId,old.eventId);
 const third=await battle('npc_hot','npc_veteran');
 const vetFact=await rel('npc_veteran','npc_hot');
 assert.equal(vetFact.eventId,'ordinary-result:'+third.battleId);
 // Both product mirrors define the same existing phrases. No new language.
 for(const tree of ['docs','AsyncScene/Web']){
  const source=readFileSync(new URL('../../'+tree+'/npcs.js',import.meta.url),'utf8');
  const begin=source.indexOf('  const directRelationProfiles=Object.freeze('),end=source.indexOf('  NPC.ordinaryPairMemory=',begin);
  assert.ok(begin>=0&&end>begin);
  const profiles=JSON.parse(JSON.stringify(vm.runInNewContext(source.slice(begin,end)+'\ndirectRelationProfiles;')));
  for(const [id,fact] of [['npc_hot',hotFact],['npc_weak',weakFact],['npc_veteran',vetFact]])assert.deepEqual(fact.lines,profiles[id].defeat);
 }
 assert.equal(await own('npc_intruder','npc_veteran'),null);
 assert.equal(await own('npc_hot','npc_hot'),null);
 const before=await readOrdinaryProgressSnapshot(db);
 if(useD1){await platform.dispose();platform=await openD1();}else{sqlite.close();sqlite=new DatabaseSync(path);}
 assert.deepEqual(await rel('npc_veteran','npc_hot'),vetFact);
 assert.deepEqual(await rel('npc_weak','npc_veteran'),weakFact);
 assert.deepEqual(await readOrdinaryProgressSnapshot(db),before);
 // The actual same ordinary exchange, now initiated by the fictional
 // composition instead of a test constructing its native states by hand.
 const fresh=['npc_rin','npc_yuna','npc_queen','npc_sad','npc_meme','npc_troll'];
 for(const [i,id] of fresh.entries())await db.prepare('INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,?,?,?,?,?)').bind(id,'crowd',30,3,0,[0,7,15,0,0,0][i]).run();
 const origin='https://fictional-staging.example';
 const makeApp=()=>createOrdinaryStagingCompositionDraft({env:{DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096'},
  fixturePeople:[{personId:'fixture-a',role:'citizen',displayName:'Fictional A'},{personId:'fixture-b',role:'citizen',displayName:'Fictional B'}],now:()=>now,checkPair:()=>({ok:false}),buildGenesis:()=>null,isOrdinaryPairAvailable:()=>false,
  namedJudgeRoster:[...ids,...fresh,'npc_toxic'].map(id=>({id,npc:true,role:id==='npc_toxic'?'toxic':'crowd'})),config});
 let app=makeApp();
 // First an old loss; the latest encounter must not force an immediate rematch.
 await battle('npc_veteran','npc_hot');
 assert.equal(await app.selectOrdinaryNpcOpponent('npc_hot','npc_rin'),'npc_rin');
 assert.equal(await app.selectOrdinaryNpcOpponent('npc_weak','npc_veteran'),'npc_hot');
 await battle('npc_hot','npc_weak');
 // The intervening encounter activates Hot's older loss; Weak now avoids both
 // previously lost opponents if another ordinary NPC is actually available.
 assert.equal(await app.selectOrdinaryNpcOpponent('npc_hot','npc_rin'),'npc_veteran');
 assert.equal(await app.selectOrdinaryNpcOpponent('npc_weak','npc_veteran'),'npc_rin');
 assert.equal(await app.selectOrdinaryNpcOpponent('npc_rin','npc_yuna'),'npc_yuna');
 assert.equal(await app.selectOrdinaryNpcOpponent('npc_hot','npc_toxic'),null);
 if(useD1){await platform.dispose();platform=await openD1();}else{sqlite.close();sqlite=new DatabaseSync(path);}
 app=makeApp();
 const beforeChoice=await readOrdinaryProgressSnapshot(db);
 const selected=await app.selectOrdinaryNpcOpponent('npc_hot','npc_rin');
 assert.equal(selected,'npc_veteran');
 assert.deepEqual(await readOrdinaryProgressSnapshot(db),beforeChoice);
 now+=1000;
 let choiceIndex=0,pairIndex=0;
 const cycleId='b1000000-0000-4000-8000-000000000000';
 const selectionRound=await app.runOrdinaryNpcCycleOnce({battleId:cycleId,pickPair:available=>{
  const preferred=['npc_hot','npc_rin'][pairIndex++];assert.ok(available.includes(preferred));
  assert.ok(!available.includes('npc_toxic'));return preferred;
 },pickMove:()=>[0,2,2,0][choiceIndex++]});
 assert.equal(selectionRound.kind,'saved');
 assert.equal(selectionRound.state.participants.A.id,'npc_hot');
 assert.equal(selectionRound.state.participants.B.id,selected);
 assert.equal(selectionRound.state.participants.B.id,'npc_veteran');
 const afterCycle=await readOrdinaryProgressSnapshot(db);
 assert.equal(afterCycle.revision,beforeChoice.revision+1);
 assert.equal((await app.runOrdinaryNpcCycleOnce({battleId:cycleId,pickPair:()=>{throw Error('no new pair')},pickMove:()=>{throw Error('no reroll')}})).kind,'already_saved');
 assert.deepEqual(await readOrdinaryProgressSnapshot(db),afterCycle);
 console.log(useD1?'ORDINARY_NPC_CYCLE_ONCE_D1_PASS':'ORDINARY_NPC_CYCLE_ONCE_SQLITE_PASS');
 assert.equal(await app.selectOrdinaryNpcOpponent('npc_hot','npc_rin'),'npc_rin');
 const beforePending=await readOrdinaryProgressSnapshot(db);
 await battle('npc_veteran','npc_hot',{pending:true});
 assert.equal(await own('npc_hot','npc_veteran'),null);
 assert.equal(await rel('npc_veteran','npc_hot'),null);
 assert.deepEqual(await rel('npc_weak','npc_veteran'),weakFact);
 assert.deepEqual(await readOrdinaryProgressSnapshot(db),beforePending);
 assert.equal(await app.selectOrdinaryNpcOpponent('npc_hot','npc_rin'),null);
 console.log(useD1?'ORDINARY_NPC_MEMORY_TARGET_D1_PASS':'ORDINARY_NPC_MEMORY_TARGET_SQLITE_PASS');

 const directId='b1000000-0000-4000-8000-000000000001',drawId='b1000000-0000-4000-8000-000000000002',nextId='b1000000-0000-4000-8000-000000000003',equalId='b1000000-0000-4000-8000-000000000004';
 const pick=arr=>()=>arr.shift();
 const initial=await readOrdinaryProgressSnapshot(db);
 assert.equal((await app.runOrdinaryNpcDirectRound({battleId:directId,a:'npc_toxic',b:'npc_rin'})).kind,'ordinary_pair_required');
 assert.equal((await app.runOrdinaryNpcDirectRound({battleId:directId,a:'npc_rin',b:'npc_rin'})).kind,'ordinary_pair_required');
 assert.equal((await app.runOrdinaryNpcDirectRound({battleId:directId,a:'npc_hot',b:'npc_rin'})).kind,'npc_busy');
 assert.equal((await app.runOrdinaryNpcDirectRound({battleId:drawId,a:'npc_rin',b:'npc_sad',pick:()=>5})).kind,'choice_not_in_catalog');
 assert.equal(await db.prepare('SELECT battle_id FROM gameplay_battles WHERE battle_id=?').bind(drawId).first(),null);
 assert.deepEqual(await readOrdinaryProgressSnapshot(db),initial);
 now+=1000;
 const firstDirect=await app.runOrdinaryNpcDirectRound({battleId:directId,a:'npc_queen',b:'npc_rin',pick:pick([0,0,0,0])});
 assert.equal(firstDirect.kind,'saved');assert.equal(firstDirect.state.recognizedOutcome,'A_WIN');
 assert.equal(firstDirect.state.commits.A.selection.attackColor,'r');assert.equal(firstDirect.state.commits.B.selection.attackColor,'y');
 assert.deepEqual(firstDirect.lines.map(l=>l.actorId),['npc_queen','npc_rin','npc_rin','npc_queen']);
 assert.ok(firstDirect.lines.every(l=>l.text));
 assert.equal((await app.readOwnNpcPairMemory('npc_rin','npc_queen')).block,'defeat');
 const afterDirect=await readOrdinaryProgressSnapshot(db);
 assert.equal(afterDirect.revision,initial.revision+1);assert.equal(afterDirect.snapshot.settled.filter(id=>id===directId).length,1);
 assert.ok(afterDirect.snapshot.ledger.some(e=>e.relatedEvent===directId));
 // The same battle cannot pay again, even with a different draw of choices.
 assert.equal((await app.runOrdinaryNpcDirectRound({battleId:directId,a:'npc_queen',b:'npc_rin',pick:()=>{throw Error('must not reroll')}})).kind,'already_saved');
 assert.equal((await app.runOrdinaryNpcDirectRound({battleId:directId,a:'npc_rin',b:'npc_queen'})).kind,'battle_id_unavailable');
 assert.deepEqual(await readOrdinaryProgressSnapshot(db),afterDirect);
 if(useD1){await platform.dispose();platform=await openD1();}else{sqlite.close();sqlite=new DatabaseSync(path);}
 app=makeApp();
 const replay=await app.runOrdinaryNpcDirectRound({battleId:directId,a:'npc_queen',b:'npc_rin'});
 assert.equal(replay.kind,'already_saved');assert.deepEqual(replay.lines,firstDirect.lines);
 assert.deepEqual(await readOrdinaryProgressSnapshot(db),afterDirect);
 now+=1000;
 const next=await app.runOrdinaryNpcDirectRound({battleId:nextId,a:'npc_yuna',b:'npc_sad',pick:pick([0,0,1,1])});
 assert.equal(next.kind,'saved');assert.equal(next.state.commits.A.selection.attackColor,'o');
 assert.equal(next.state.commits.B.selection.attackColor,'y');assert.equal(next.state.recognizedOutcome,'A_WIN');
 // Both same-color and different-color native rounds use the ready catalogue.
 now+=1000;
 const equal=await app.runOrdinaryNpcDirectRound({battleId:equalId,a:'npc_rin',b:'npc_sad',pick:pick([0,2,2,0])});
 assert.equal(equal.kind,'saved');assert.equal(equal.state.recognizedOutcome,'B_WIN');
 assert.equal(equal.state.commits.A.selection.attackColor,'y');assert.equal(equal.state.commits.B.selection.attackColor,'y');
 // Same ordinary encounter now opens its actual NPC-only vote, with no
 // human person binding, and waits for the original 60-second deadline.
 now+=1000;
 const beforeDraw=await readOrdinaryProgressSnapshot(db);
 let drawPair=0;
 const draw=await app.runOrdinaryNpcCycleOnce({battleId:drawId,pickPair:available=>{
  assert.ok(!available.includes('npc_hot')&&!available.includes('npc_veteran'));
  return ['npc_rin','npc_sad'][drawPair++];
 },pickMove:pick([0,0,0,0])});
 assert.equal(draw.kind,'vote_pending');assert.equal(draw.state.mechanicalOutcome,'DRAW');
 assert.equal(draw.deadlineAt,now+60000);
 assert.deepEqual(await readOrdinaryProgressSnapshot(db),beforeDraw);
 assert.equal((await app.closeOrdinaryNpcEvent(drawId)).kind,'vote_not_due');
 assert.equal(await app.readOwnNpcPairMemory('npc_rin','npc_sad'),null);
 assert.equal(await app.readOwnNpcWitnessFact('npc_meme'),null);
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gameplay_battle_persons WHERE battle_id=?').bind(drawId).first()).n,0);
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gameplay_social_votes WHERE battle_id=?').bind(drawId).first()).n,0);
 if(useD1){await platform.dispose();platform=await openD1();}else{sqlite.close();sqlite=new DatabaseSync(path);}
 app=makeApp();
 const pendingVote=await app.runOrdinaryNpcCycleOnce({battleId:drawId,pickPair:()=>{throw Error('no new pair')},pickMove:()=>{throw Error('no reroll')}});
 assert.equal(pendingVote.kind,'vote_pending');assert.deepEqual(pendingVote.lines,draw.lines);
 now=draw.deadlineAt;
 let voteIndex=0;
 const closed=await app.closeOrdinaryNpcEvent(drawId,{random:()=>voteIndex++<4?0.1:0.9});
 assert.equal(closed.kind,'saved');assert.equal(closed.votes.length,7);
 assert.equal(new Set(closed.votes.map(v=>v.npcId)).size,7);
 assert.ok(closed.votes.every(v=>![draw.state.participants.A.id,draw.state.participants.B.id].includes(v.npcId)&&v.gross===v.tax+v.net));
 assert.equal(closed.recognizedOutcome,'A_WIN');
 const winningMemory=await app.readOwnNpcPairMemory('npc_rin','npc_sad'),losingMemory=await app.readOwnNpcPairMemory('npc_sad','npc_rin');
 assert.equal(winningMemory.block,'victory');assert.equal(losingMemory.block,'defeat');
 assert.equal(losingMemory.eventId,'ordinary-result:'+drawId);
 const witnesses=new Map();
 for(const v of closed.votes){
  const fact=await app.readOwnNpcWitnessFact(v.npcId);
  assert.equal(fact.eventId,'ordinary-result:'+drawId);
  assert.equal(fact.statement,'мой голос был за @'+(v.choice==='A'?'Рин':'Грустный')+', итог — победа @Рин');
  assert.equal(fact.speakerId,v.npcId);witnesses.set(v.npcId,fact);
 }
 assert.equal(await app.readOwnNpcWitnessFact('npc_rin'),null);
 assert.equal(await app.readOwnNpcWitnessFact('npc_sad'),null);
 const cards=await app.readOrdinaryNpcCardHistory();
 const drawnCard=cards.find(c=>c.battleId===drawId),directCard=cards.find(c=>c.battleId===directId);
 assert.equal(drawnCard.recognizedOutcome,'A_WIN');assert.equal(drawnCard.voteId,null);assert.equal(drawnCard.territoryId,'common');
 assert.equal(drawnCard.provenance,'ordinary-npc-event-ballots');
 assert.deepEqual(drawnCard.npcDialogue.map(l=>l.speaker),['Рин','Грустный','Грустный','Рин']);
 assert.equal(directCard.provenance,'ordinary-npc-direct-result');assert.equal(directCard.npcDialogue.length,4);
 assert.equal(directCard.npcReaction,undefined);assert.equal(drawnCard.npcReaction,undefined);
 assert.ok(!cards.some(c=>c.battleId===legacy.battleId));
 const afterDraw=await readOrdinaryProgressSnapshot(db);
 assert.equal(afterDraw.revision,beforeDraw.revision+1);
 assert.equal(afterDraw.snapshot.settled.filter(id=>id===drawId).length,1);
 const ledger=afterDraw.snapshot.ledger.filter(e=>e.relatedEvent===drawId);
 assert.equal(ledger.filter(e=>e.reason==='rep_crowd_vote_participation').length,7);
 assert.equal(ledger.filter(e=>e.reason==='rep_crowd_vote_majority').length,4);
 assert.equal(ledger.filter(e=>e.reason==='rep_crowd_vote_minority').length,3);
 assert.equal(ledger.filter(e=>e.reason==='battle_win_take').length,1);
 assert.equal(afterDraw.snapshot.players.find(p=>p.actorId==='crowd:'+drawId).points,0);
 if(useD1){await platform.dispose();platform=await openD1();}else{sqlite.close();sqlite=new DatabaseSync(path);}
 app=makeApp();
 const closedAgain=await app.closeOrdinaryNpcEvent(drawId,{random:()=>{throw Error('must not vote twice')}});
 assert.equal(closedAgain.kind,'already_saved');assert.deepEqual(closedAgain.votes,closed.votes);
 assert.equal((await app.runOrdinaryNpcDirectRound({battleId:drawId,a:'npc_rin',b:'npc_sad'})).recognizedOutcome,closed.recognizedOutcome);
 assert.deepEqual(await readOrdinaryProgressSnapshot(db),afterDraw);
 assert.deepEqual(await app.readOrdinaryNpcCardHistory(),cards);
 assert.deepEqual(await app.readOwnNpcPairMemory('npc_sad','npc_rin'),losingMemory);
 for(const [id,fact] of witnesses)assert.deepEqual(await app.readOwnNpcWitnessFact(id),fact);
 const incompleteId='b1000000-0000-4000-8000-000000000005';
 await db.prepare("UPDATE ordinary_draft_progress SET points=0 WHERE actor_id='npc_meme'").run();
 now+=1000;
 const incomplete=await app.runOrdinaryNpcDirectRound({battleId:incompleteId,a:'npc_rin',b:'npc_sad',pick:pick([0,0,0,0])});
 assert.equal(incomplete.kind,'vote_pending');
 now=incomplete.deadlineAt;
 const beforeIncomplete=await readOrdinaryProgressSnapshot(db);
 assert.equal((await app.closeOrdinaryNpcEvent(incompleteId)).kind,'seven_funded_npcs_required');
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_npc_event_ballot WHERE battle_id=?').bind(incompleteId).first()).n,0);
 assert.deepEqual(await readOrdinaryProgressSnapshot(db),beforeIncomplete);
 assert.ok(!(await app.readOrdinaryNpcCardHistory()).some(c=>c.battleId===incompleteId));
 console.log(useD1?'ORDINARY_NPC_EVENT_CARD_D1_PASS':'ORDINARY_NPC_EVENT_CARD_SQLITE_PASS');
 assert.equal((await app.fetch(new Request(origin+'/v1/ordinary/npc-event-close',{method:'POST'}))).status,404);
 assert.equal(await app.readOwnNpcPairMemory('npc_sad','npc_rin'),null);
 assert.deepEqual(await app.readOwnNpcWitnessFact('npc_meme'),witnesses.get('npc_meme'));
 console.log(useD1?'ORDINARY_NPC_EVENT_MEMORY_D1_PASS':'ORDINARY_NPC_EVENT_MEMORY_SQLITE_PASS');
 console.log(useD1?'ORDINARY_NPC_EVENT_VOTE_D1_PASS':'ORDINARY_NPC_EVENT_VOTE_SQLITE_PASS');
 assert.equal((await app.fetch(new Request(origin+'/v1/ordinary/npc-direct-round',{method:'POST'}))).status,404);
 console.log(useD1?'ORDINARY_NPC_DIRECT_ROUND_D1_PASS':'ORDINARY_NPC_DIRECT_ROUND_SQLITE_PASS');
 console.log(useD1?'ORDINARY_NPC_OWN_RELATIONSHIP_D1_PASS':'ORDINARY_NPC_OWN_RELATIONSHIP_SQLITE_PASS');
 const reactionId='b1000000-0000-4000-8000-000000000006';now+=1000;
 const publicRound=await app.runOrdinaryNpcDirectRound({battleId:reactionId,a:'npc_queen',b:'npc_weak',pick:pick([0,0,0,0])});
 assert.equal(publicRound.kind,'saved');assert.equal(publicRound.recognizedOutcome??publicRound.state.recognizedOutcome,'A_WIN');
 const reactionCard=(await app.readOrdinaryNpcCardHistory()).find(c=>c.battleId===reactionId);
 assert.deepEqual(reactionCard.npcReaction,{id:'ordinary-result:'+reactionId+':relationship:B',speaker:'Слабак',text:'@Королева, не хочу снова с тобой спорить'});
 const afterReaction=await readOrdinaryProgressSnapshot(db);
 if(useD1){await platform.dispose();platform=await openD1();}else{sqlite.close();sqlite=new DatabaseSync(path);}
 app=makeApp();assert.deepEqual((await app.readOrdinaryNpcCardHistory()).find(c=>c.battleId===reactionId),reactionCard);
 assert.deepEqual(await readOrdinaryProgressSnapshot(db),afterReaction);
 console.log(useD1?'ORDINARY_PUBLIC_NPC_REACTION_D1_PASS':'ORDINARY_PUBLIC_NPC_REACTION_SQLITE_PASS');
}finally{if(platform)await platform.dispose();if(sqlite)sqlite.close();rmSync(dir,{recursive:true,force:true});}
