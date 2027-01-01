// Positive NPC-only test of existing native Worker scheduler on an ephemeral
// SQLite fixture. No network requests, auth changes, real data or live deploy.
// Participants' moves are prepared by the actual game lifecycle in the fixture.
import { DatabaseSync } from 'node:sqlite';
import {readdirSync,readFileSync,writeFileSync,mkdtempSync,rmSync,cpSync,statSync,chmodSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {ordinaryCharacterJudgeIds,ordinaryNpcStyleChoice} from '../src/ordinary-progress/ordinary-npc-style-judges.local.mjs';
import { createGameplayWorker,prepareSignedChatCommitForWorker,prepareSignedChatBattleReadForWorker,prepareNativeChatCatalogForWorker } from '../src/worker.js';
import { registerScopedOrdinaryFixture } from '../src/ordinary-progress/ordinary-joint-draft.local.mjs';
import { createOrdinaryNetworkEntry } from '../src/ordinary-progress/ordinary-network-entry.mjs';
import { readOrdinaryProgressSnapshot } from '../src/ordinary-progress/ordinary-progress-store.mjs';
import { createOrdinaryScopedBattlePersistence } from '../src/ordinary-progress/ordinary-scoped-battle-persistence.mjs';
const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const {config}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
import {createOrdinarySignedStartupDraft} from '../src/ordinary-progress/ordinary-signed-startup-draft.mjs';
import {ordinarySignedBattleLoader} from '../src/ordinary-progress/ordinary-signed-move-draft.mjs';
import {createOrdinaryChallengeDraft} from '../src/ordinary-progress/ordinary-challenge-draft.mjs';
import {createOrdinaryProfileAdmissionDraft} from '../src/ordinary-progress/ordinary-profile-admission-draft.mjs';
import {insertFictionalProfileSession,signedProfileFixtureRequest} from './fixtures/ordinary-progress/ordinary-profile-signing-fixture.mjs';
import {buildOrdinaryBattleCatalog} from '../production/ordinary-battle-catalog.mjs';
import {playerLine} from '../production/first-battle-existing-lines.mjs';
import {createSignedSpectatorVoteHandler} from '../production/signed-spectator-ballot-store.mjs';
import {createOrdinarySpectatorResultDraft,createOrdinarySpectatorNamesDraft} from '../src/ordinary-progress/ordinary-spectator-result-draft.mjs';
import {installOrdinaryRepeatViewerEffect,createOrdinaryRepeatViewerEffect} from '../src/ordinary-progress/ordinary-repeat-viewer-effect-draft.mjs';
const authoredFixture=process.env.ORDINARY_AUTHORED_FIXTURE==='1';
const authoredBaseline=process.env.ORDINARY_AUTHORED_BASELINE==='1';
const authoredOverlay=process.env.ORDINARY_AUTHORED_OVERLAY==='1';
const authoredDecisive=process.env.ORDINARY_AUTHORED_DECISIVE==='1';
const signedAdmission=process.env.ORDINARY_SIGNED_ADMISSION==='1';
const signedChallenge=process.env.ORDINARY_SIGNED_CHALLENGE==='1';
const signedMove=process.env.ORDINARY_SIGNED_MOVE==='1';
const signedStartup=process.env.ORDINARY_SIGNED_STARTUP==='1';
const equalRank=process.env.ORDINARY_EQUAL_RANK_FIXTURE||'y';
assert.ok(['y','o','r'].includes(equalRank));

const rankZone={y:'pond',o:'yard',r:'district'}[equalRank];
const rankInfluence={y:0,o:6,r:15}[equalRank];

const useD1=process.env.ORDINARY_NAMED_WORKERD==='1';
const restartD1=process.env.ORDINARY_RESTART_D1==='1';
const expiryD1=process.env.ORDINARY_TURN_EXPIRY_D1||'';
assert.ok(['','created','waiting'].includes(expiryD1));
const noVoteD1=process.env.ORDINARY_NO_VOTE_D1||'';
assert.ok(['','immediate','recovery'].includes(noVoteD1));
const insufficient=process.env.ORDINARY_NAMED_INSUFFICIENT==='1';
const paidPersonal=process.env.ORDINARY_PAID_PERSONAL==='1';
if(equalRank!=='y')assert.ok(signedAdmission&&signedChallenge&&signedMove&&signedStartup&&authoredFixture&&paidPersonal);
const paidFault=process.env.ORDINARY_PAID_PERSONAL_FAULT==='1';
const mixed=process.env.ORDINARY_MIXED_VOTE_FIXTURE==='1';
const paidViewerCast=process.env.ORDINARY_PAID_VIEWER_CAST==='1';
if(paidViewerCast)assert.ok(mixed);
const paidViewerClose=process.env.ORDINARY_PAID_VIEWER_CLOSE==='1';
const repeatProgress=process.env.ORDINARY_REPEAT_VIEWER_D1==='1';if(repeatProgress)assert.ok(paidViewerClose);
const witnessFixture=process.env.ORDINARY_WITNESS_DRAFT_FIXTURE==='1';
if(witnessFixture)assert.ok(mixed&&repeatProgress);
const witnessRestartD1=useD1&&witnessFixture;
if(paidViewerClose)assert.ok(paidViewerCast);
const paidMode=paidPersonal||paidViewerClose;
const viewerMinority=process.env.ORDINARY_VIEWER_MINORITY==='1';
if(viewerMinority)assert.ok(paidViewerClose);
const viewerChoice=viewerMinority?'A':'B';
if(mixed)assert.ok(signedAdmission&&!paidPersonal&&!authoredFixture&&!signedMove&&!insufficient&&!paidFault);
if(restartD1||expiryD1||noVoteD1)assert.ok(useD1&&signedAdmission&&signedChallenge&&signedMove&&signedStartup&&authoredFixture&&paidPersonal&&!mixed&&!insufficient&&!paidFault&&!authoredBaseline&&!authoredDecisive);
if(expiryD1)assert.equal(restartD1,false);
if(noVoteD1)assert.ok(!expiryD1&&!restartD1);
const witnessSqliteDir=witnessFixture&&!useD1?mkdtempSync(join(tmpdir(),'ordinary-npc-memory-')):null;
const witnessSqlitePath=witnessSqliteDir?join(witnessSqliteDir,'world.sqlite'):null;
let sqlite=useD1?null:new DatabaseSync(witnessSqlitePath??':memory:');
let platform=null,tmp=null,reopenPlatform=null;
let backupEvidence=null;
function directoryManifest(dir,prefix=''){
 const rows=[];
 for(const item of readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
  const relative=prefix+item.name,entry=join(dir,item.name);
  if(item.isDirectory())rows.push(...directoryManifest(entry,relative+'/'));
  else{assert.ok(item.isFile(),'fixture backup must contain only regular files');const bytes=readFileSync(entry);rows.push({path:relative,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});}
 }
 return rows;
}
let clock=Date.now();const initialNow=clock;
const migrations=new URL('../migrations/',import.meta.url);
try{
 const files=[...readdirSync(migrations).sort().map(f=>new URL(f,migrations)),
 ...['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-named-judge-fixture.sql'].map(f=>new URL('./fixtures/ordinary-progress/'+f,import.meta.url))];
 if(signedAdmission)files.push(new URL('../production/identity-session-schema.sql',import.meta.url),new URL('./fixtures/ordinary-progress/ordinary-profile-admission-draft.sql',import.meta.url));
 if(paidViewerCast)files.push(new URL('./fixtures/ordinary-progress/ordinary-viewer-vote-charge-draft.sql',import.meta.url));
 if(signedChallenge)files.push(new URL('./fixtures/ordinary-progress/ordinary-challenge-draft.sql',import.meta.url));
 if(signedMove)files.push(...['owner-battle-pair-schema.sql','chat-battle-create-effect.sql','chat-battle-commit-effect.sql'].map(f=>new URL('../production/'+f,import.meta.url)),new URL('./fixtures/ordinary-progress/ordinary-signed-move-draft.sql',import.meta.url));
 if((authoredFixture&&!authoredBaseline)||authoredOverlay)files.push(new URL('./fixtures/ordinary-progress/ordinary-authored-draw-recognition-draft.sql',import.meta.url));
 function bind(sql,args=[]){return {sql,args,bind(...v){return bind(sql,v)},run(){const r=sqlite.prepare(sql).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},all(){return {success:true,results:sqlite.prepare(sql).all(...args).map(row=>({...row}))}},first(){const r=sqlite.prepare(sql).get(...args);return r?{...r}:null}}}
 let db;
 if(useD1){
  const {getPlatformProxy}=await import('wrangler');
  tmp=mkdtempSync(join(tmpdir(),'ordinary-named-d1-'));
  const configPath=join(tmp,'wrangler.json');
  writeFileSync(join(tmp,'fixture.mjs'),'export default {fetch(){return new Response("disposable ordinary named fixture")}};');
  writeFileSync(configPath,JSON.stringify({name:'ordinary-named-judge-fixture',main:'fixture.mjs',compatibility_date:'2026-12-24',workers_dev:false,d1_databases:[{binding:'DB',database_name:'fictional-named-judges',database_id:'00000000-0000-4000-8000-000000000001',remote:false}]}));
  reopenPlatform=(path=join(tmp,'persisted-d1'))=>getPlatformProxy({configPath,persist:restartD1||witnessRestartD1?{path}:false});
  platform=await reopenPlatform();
  db=platform.env.DB;
  // Use sqlite's parser only to split complete statements (including trigger bodies).
  // D1 executes every unchanged migration statement on a disposable local instance.
  for(const file of files){
   const sql=readFileSync(file,'utf8');
   const statements=JSON.parse(execFileSync('python3',['-c',`import sys,sqlite3,json
buffer=''; out=[]
for line in sys.stdin:
 for char in line:
  buffer+=char
  if char==';' and sqlite3.complete_statement(buffer):
   out.append(buffer);buffer=''
if buffer.strip() and not all(x.strip().startswith('--') or not x.strip() for x in buffer.splitlines()):raise ValueError("incomplete SQL")
print(json.dumps(out))
`],{input:sql,encoding:'utf8'}));
   for(const statement of statements){
    const effective=statement.replace(/^\s*(?:--[^\n]*\n\s*)*/,'').trim();
    // D1 has foreign key checks enabled by default; no change to this constraint.
    if(/^PRAGMA foreign_keys\s*=\s*ON\s*;$/i.test(effective))continue;
    await db.prepare(statement).run();
   }
  }
 }else{
  for(const file of files)sqlite.exec(readFileSync(file,'utf8'));
  db={prepare(sql){return bind(sql)},async batch(stmts){sqlite.exec('BEGIN');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.sql)?s.all():s.run());sqlite.exec('COMMIT');return out}catch(e){sqlite.exec('ROLLBACK');throw e}}};
 }
 if(repeatProgress)await installOrdinaryRepeatViewerEffect(db);
 const personA='a2000000-0000-4000-8000-000000000001',personB='a2000000-0000-4000-8000-000000000002';
 let a=createOrdinaryNetworkEntry(db,{personId:personA}),b=createOrdinaryNetworkEntry(db,{personId:personB});
 let signedOwner=null,sessions=null,sign=null,challengeArgs=null,signedEligible=null,startupSign=null;
 let A,B;
 if(signedAdmission){
  assert.equal(process.env.ORDINARY_NATIVE_PERSON_STATE,'1');
  const origin='https://ordinary-admission.example';
  sessions=await Promise.all([personA,personB].map((personId,i)=>insertFictionalProfileSession(db,{personId,tag:'battle_'+i,now:clock,origin})));
  const eligible=new Map([personA,personB].map((personId,i)=>[personId,{personId,role:'citizen',displayName:'Fictional '+i}]));
  signedEligible=eligible;
  challengeArgs={db,expectedDestinationOrigin:origin,approvedSettings:{maxClockSkewMs:60000,maxBodyBytes:1024},now:()=>clock,resolveOrdinaryAdmission:id=>eligible.get(id)};
  if(signedStartup){
   assert.ok(signedChallenge&&signedMove);
   const box={Game:{}};box.window=box;vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
   const startup=createOrdinarySignedStartupDraft({...challengeArgs,isOrdinaryPairAvailable:(a,b)=>a===personA&&b===personB,checkPair:box.Game.OrdinaryTerritory.checkPair});
   challengeArgs.readOrdinaryStartup=startup.read;
   startupSign=(i,n,path)=>signedProfileFixtureRequest(sessions[i],{n,method:'GET',path,now:clock,origin});
  }
  signedOwner=createOrdinaryProfileAdmissionDraft(challengeArgs);
  sign=(i,n,method)=>signedProfileFixtureRequest(sessions[i],{n,method,now:clock,origin});
  for(const i of [0,1]){
   assert.equal((await signedOwner.readOwn(await sign(i,1,'GET'))).status,503);
   const response=await signedOwner.enter(await sign(i,2));
   assert.equal(response.status,200);
   assert.equal((await response.json()).ordinaryProgress.progress.points,10);
  }
  A=(await a.readOwnOrdinaryProfile()).actorId;B=(await b.readOwnOrdinaryProfile()).actorId;
  if(equalRank!=='y'){
   for(const [i,actor] of [A,B].entries()){
    await db.prepare('UPDATE ordinary_draft_progress SET influence=? WHERE actor_id=?').bind(rankInfluence,actor).run();
    const moved=await signedOwner.enter(await signedProfileFixtureRequest(sessions[i],{n:5,now:clock,origin:challengeArgs.expectedDestinationOrigin,body:JSON.stringify({action:'move-territory',territoryId:rankZone})}));
    assert.equal(moved.status,200,await moved.clone().text());
    const view=await moved.json();assert.equal(view.ordinaryTerritoryId,rankZone);assert.deepEqual(view.allowedColors,[equalRank]);
   }
  }

  if(signedStartup){
   const available=await signedOwner.readOwn(await startupSign(0,40,'/v1/players?scope=challengeable'));
   assert.equal(available.status,200);assert.deepEqual(await available.json(),{players:[{actorId:personB,displayName:'Fictional 1'}]});
   const empty=await signedOwner.readOwn(await startupSign(0,41,'/v1/battles?scope=mine'));assert.equal(empty.status,200);assert.deepEqual(await empty.json(),{battles:[],awaitingMyAction:0});
  }
 }else{
  A=(await a.enterNewOrdinaryProfile()).profile.actorId;B=(await b.enterNewOrdinaryProfile()).profile.actorId;
 }
 const rawPersonState=process.env.ORDINARY_NATIVE_PERSON_STATE==='1';
 const nativeA=rawPersonState?personA:A,nativeB=rawPersonState?personB:B;
 const persistence=createOrdinaryScopedBattlePersistence(db,config);
 const ctx={Game:{__S:{players:{}},Data:{}},setTimeout:()=>0,console};ctx.window=ctx;vm.createContext(ctx);
 vm.runInContext(readFileSync(new URL('../../AsyncScene/Web/npcs.js',import.meta.url),'utf8'),ctx);
 ctx.Game.NPC.seedPlayers(ctx.Game.__S);const fullRoster=ctx.Game.NPC.getAll();
 const namedJudgeRoster=insufficient&&!paidPersonal?fullRoster.filter(p=>p.role==='crowd').slice(0,6):fullRoster;
 if(paidMode){
  const unfunded=new Set(insufficient?fullRoster.filter(p=>p.role==='crowd').slice(0,3).map(p=>p.id):[]);
  const seed=fullRoster.map(p=>db.prepare('INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,?,?,?,?,?)').bind(p.id,p.role,unfunded.has(p.id)?0:p.points,p.rep??0,p.wins??0,p.influence));
  for(const id of paidFault?['worldBank']:['sink','worldBank'])seed.push(db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id));
  await db.batch(seed);
 }
 registerScopedOrdinaryFixture(db,persistence,()=>clock,{namedJudgeRoster,paidPersonal:paidMode,paidViewerMixed:paidViewerClose});
 const battleId='a1000000-0000-4000-8000-000000000003';
 let state=lc.createBattle({battleId,createdAt:clock,deadlineAt:clock+600000,participants:{A:{id:nativeA,role:'citizen'},B:{id:nativeB,role:'citizen'}}}).state;
 // Existing native creation statement + both fictional person rows in
 // the same ordinary genesis batch; no HTTP or remote account operation.
 if(!signedAdmission)for(const id of [personA,personB]) await db.prepare('INSERT INTO gameplay_persons(person_id,created_at_ms) VALUES (?,?)').bind(id,clock).run();
 const capTokens=new Map();
 const capWrites=[];
 if(authoredFixture){
  assert.ok(signedAdmission&&paidPersonal&&!insufficient&&!paidFault&&rawPersonState);
  // Fixture-issued per-battle capabilities only, consumed by the existing
  // native writer. The separate ordinary signed commit route is NOT assumed.
  if(!signedMove)for(const [side,id] of [['A',nativeA],['B',nativeB]]){
   const token=Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
   const digest=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex');
   capTokens.set(side,token);
   capWrites.push(db.prepare("INSERT INTO gameplay_battle_capabilities(battle_id,side,participant_id,token_sha256,created_at_ms,status,generation) VALUES(?,?,?,?,?,'active',1)").bind(battleId,side,id,digest,clock));
  }
 }
 if(signedChallenge){
  assert.ok(signedAdmission&&rawPersonState&&authoredFixture);
  const box={Game:{}};box.window=box;
  vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  assert.equal(box.Game.OrdinaryTerritory.defaultZone('y'),'pond');
  const challenge=createOrdinaryChallengeDraft({...challengeArgs,
   isOrdinaryPairAvailable:(a,b)=>a===personA&&b===personB,
   checkPair:box.Game.OrdinaryTerritory.checkPair,ensureCatalog:prepareNativeChatCatalogForWorker({DB:db},playerLine),
   buildGenesis:({createdAt,participants})=>lc.createBattle({battleId,createdAt,deadlineAt:createdAt+600000,participants}).state});
  const invite=async n=>challenge(await signedProfileFixtureRequest(sessions[0],{n,path:'/v1/battles',body:JSON.stringify({opponentActorId:personB,clientOperationId:'ordinary-fixture-challenge'}),now:clock,origin:challengeArgs.expectedDestinationOrigin}));
  const first=await invite(20);assert.equal(first.status,201,await first.clone().text());assert.deepEqual(await first.json(),{battleId,replayed:false});
  const repeat=await invite(21);assert.equal(repeat.status,200);assert.deepEqual(await repeat.json(),{battleId,replayed:true});
  state=JSON.parse((await db.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').bind(battleId).first()).state_json);
  // Only the disposable writer test uses these synthetic per-battle capabilities.
  // The signed ordinary create operation itself grants none.
  if(capWrites.length)await db.batch(capWrites);
 }else{
  const creation=[
   db.prepare('INSERT INTO gameplay_create_battle (battle_id,initial_state_json,creation_event_json,trusted_now_ms) VALUES (?,?,?,?)').bind(battleId,JSON.stringify(state),JSON.stringify(state.events[0]),clock),
   db.prepare('INSERT INTO gameplay_battle_persons (battle_id,side,person_id) VALUES (?,?,?)').bind(battleId,'A',personA),
   db.prepare('INSERT INTO gameplay_battle_persons (battle_id,side,person_id) VALUES (?,?,?)').bind(battleId,'B',personB), ...capWrites
  ];
  // Opt-in disposable fixture creates the same immutable territorial scope
  // at birth as the ordinary challenge; not a legacy NULL-scope migration.
  if(witnessFixture)await db.batch([...creation,db.prepare('INSERT INTO ordinary_draft_battle_scope(battle_id,territory_id) VALUES (?,?)').bind(battleId,'pond')]);
  else await persistence.runOrdinaryCreation(creation,state);
 }
 const genesis=await db.prepare('SELECT version,phase FROM gameplay_battles WHERE battle_id=?').bind(battleId).first();assert.deepEqual(genesis,{version:0,phase:'created'});
 const scope=await db.prepare('SELECT battle_id FROM ordinary_draft_battle_scope WHERE battle_id=?').bind(battleId).first();assert.equal(scope.battle_id,battleId);
 const persons=await db.prepare('SELECT COUNT(*) AS n FROM gameplay_battle_persons WHERE battle_id=?').bind(battleId).first();assert.equal(persons.n,2);
 const people=await db.prepare('SELECT side,person_id FROM gameplay_battle_persons WHERE battle_id=? ORDER BY side').bind(battleId).all();assert.deepEqual(people.results,[{side:'A',person_id:personA},{side:'B',person_id:personB}]);
 const env={DB:db,ALLOWED_ORIGIN:'https://fictional.example',ADMIN_CONTROL_TOKEN:'fictional-test-only'.padEnd(32,'_'),COMMIT_WINDOW_MS:'60000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
 const adapters={voteClosure:{db,now:()=>clock}};
 let signedBattleRequest=null;
 if(signedMove){
  assert.ok(signedChallenge&&signedAdmission&&authoredFixture);
  Object.assign(env,{SIGNED_VOTE_API_ORIGIN:challengeArgs.expectedDestinationOrigin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'4096'});
  const load=ordinarySignedBattleLoader(challengeArgs.resolveOrdinaryAdmission);
  if(signedStartup)adapters.signedChatStart=signedOwner.readOwn;
  adapters.signedChatCommit=prepareSignedChatCommitForWorker(env,()=>clock,()=>({quorum:7,durationMs:60000}),null,load);
  adapters.readSignedChatBattle=prepareSignedChatBattleReadForWorker(env,()=>clock,load);
  signedBattleRequest=(side,n,method,body)=>signedProfileFixtureRequest(sessions[side==='A'?0:1],
   {n,method,body:body===undefined?'':JSON.stringify(body),now:clock,origin:env.SIGNED_VOTE_API_ORIGIN,
    path:'/v1/battles/'+battleId+(method==='POST'?'/commit':'')});
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gameplay_battle_capabilities WHERE battle_id=?').bind(battleId).first()).n,0);
 }
 let viewer=null,poorViewer=null,establishedViewer=null,secondViewer=null,unadmittedViewer=null;
 const legacyBattleId='a1000000-0000-4000-8000-000000000004';
 if(mixed){
  Object.assign(env,{SIGNED_VOTE_API_ORIGIN:challengeArgs.expectedDestinationOrigin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'60000',SIGNED_VOTE_MAX_BODY_BYTES:'1024'});
  adapters.signedVote=createSignedSpectatorVoteHandler({...challengeArgs,requireVoteWindow:true,ordinaryOnly:true,readOrdinaryViewerResult:createOrdinarySpectatorResultDraft(db),readOrdinaryViewerNames:createOrdinarySpectatorNamesDraft(db),...(repeatProgress?{prepareOrdinaryViewerEffect:createOrdinaryRepeatViewerEffect(db,config)}:{})});
  viewer=await insertFictionalProfileSession(db,{personId:'a2000000-0000-4000-8000-000000000009',tag:'mixed_viewer',now:clock,origin:env.SIGNED_VOTE_API_ORIGIN});
  unadmittedViewer=await insertFictionalProfileSession(db,{personId:'a2000000-0000-4000-8000-000000000013',tag:'unadmitted_viewer',now:clock,origin:env.SIGNED_VOTE_API_ORIGIN});
  // An unrelated native draw without an ordinary scope. Its legacy audience
  // remains separately functional and is not automatically imported.
  const oldA='a2000000-0000-4000-8000-000000000014',oldB='a2000000-0000-4000-8000-000000000015';
  for(const id of [oldA,oldB])await db.prepare('INSERT INTO gameplay_persons(person_id,created_at_ms) VALUES (?,?)').bind(id,clock).run();
  let old=lc.createBattle({battleId:legacyBattleId,createdAt:clock,deadlineAt:clock+600000,participants:{A:{id:oldA,role:'citizen'},B:{id:oldB,role:'citizen'}}}).state;
  await db.batch([
    db.prepare('INSERT INTO gameplay_create_battle (battle_id,initial_state_json,creation_event_json,trusted_now_ms) VALUES (?,?,?,?)').bind(legacyBattleId,JSON.stringify(old),JSON.stringify(old.events[0]),clock),
    db.prepare('INSERT INTO gameplay_battle_persons (battle_id,side,person_id) VALUES (?,?,?)').bind(legacyBattleId,'A',oldA),
    db.prepare('INSERT INTO gameplay_battle_persons (battle_id,side,person_id) VALUES (?,?,?)').bind(legacyBattleId,'B',oldB)
  ]);
  for(const id of [oldA,oldB]){
   const next=lc.execute(old,{type:'commit',commandId:id+'-move',actorId:id,participantId:id,selection:{attackColor:'y',defenseColor:'y',attackType:id===oldA?'N':'T',defenseType:id===oldA?'C':'S',role:'citizen'},expectedVersion:old.version},clock+1);
   assert.ok(next.ok);old=next.state;
  }
  await db.prepare('UPDATE gameplay_battles SET version=?,phase=?,state_json=?,updated_at_ms=? WHERE battle_id=?').bind(old.version,old.phase,JSON.stringify(old),clock,legacyBattleId).run();
  signedEligible.set(viewer.personId,{personId:viewer.personId,role:'citizen',displayName:'Fictional viewer'});
  assert.equal((await signedOwner.enter(await signedProfileFixtureRequest(viewer,{n:1,now:clock,origin:env.SIGNED_VOTE_API_ORIGIN}))).status,200);
  if(repeatProgress)await db.prepare('UPDATE ordinary_draft_progress SET rep=15 WHERE actor_id=?').bind('ordinary-network-'+viewer.personId).run();
  if(paidViewerCast){
   if(!paidViewerClose)await db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES ('sink','fixture-pool',0,0,0,0)").run();
   poorViewer=await insertFictionalProfileSession(db,{personId:'a2000000-0000-4000-8000-000000000010',tag:'mixed_poor_viewer',now:clock,origin:env.SIGNED_VOTE_API_ORIGIN});
   signedEligible.set(poorViewer.personId,{personId:poorViewer.personId,role:'citizen',displayName:'Fictional unfunded viewer'});
   assert.equal((await signedOwner.enter(await signedProfileFixtureRequest(poorViewer,{n:1,now:clock,origin:env.SIGNED_VOTE_API_ORIGIN}))).status,200);
   // Fictional starting condition only; no live or admitted real wallet edited.
   await db.prepare('UPDATE ordinary_draft_progress SET points=0 WHERE actor_id=?').bind('ordinary-network-'+poorViewer.personId).run();
   establishedViewer=await insertFictionalProfileSession(db,{personId:'a2000000-0000-4000-8000-000000000011',tag:'mixed_established_viewer',now:clock,origin:env.SIGNED_VOTE_API_ORIGIN});
   signedEligible.set(establishedViewer.personId,{personId:establishedViewer.personId,role:'citizen',displayName:'Fictional established viewer'});
   assert.equal((await signedOwner.enter(await signedProfileFixtureRequest(establishedViewer,{n:1,now:clock,origin:env.SIGNED_VOTE_API_ORIGIN}))).status,200);
   await db.prepare('UPDATE ordinary_draft_progress SET rep=15 WHERE actor_id=?').bind('ordinary-network-'+establishedViewer.personId).run();
   secondViewer=await insertFictionalProfileSession(db,{personId:'a2000000-0000-4000-8000-000000000012',tag:'mixed_second_viewer',now:clock,origin:env.SIGNED_VOTE_API_ORIGIN});
   signedEligible.set(secondViewer.personId,{personId:secondViewer.personId,role:'citizen',displayName:'Fictional second viewer'});
   assert.equal((await signedOwner.enter(await signedProfileFixtureRequest(secondViewer,{n:1,now:clock,origin:env.SIGNED_VOTE_API_ORIGIN}))).status,200);
  }
 }
 let worker=createGameplayWorker(adapters);
 async function restartOrdinaryFixture({restoreBackup=false}={}){
  // Reopen actual local workerd D1 after closing the source writer. The optional
  // copy/restore tests a separate closed fictional database, never production.
  await platform.dispose();platform=null;
  let storage;
  if(restoreBackup){
   assert.ok(restartD1&&tmp&&(statSync(tmp).mode&0o077)===0,'private disposable fixture directory required');
   const source=join(tmp,'persisted-d1'),backup=join(tmp,'backup-d1');storage=join(tmp,'restored-d1');
   const sourceManifest=directoryManifest(source);assert.ok(sourceManifest.length>0&&sourceManifest.some(row=>row.size>0));
   cpSync(source,backup,{recursive:true,errorOnExist:true,force:false});chmodSync(backup,0o700);
   assert.deepEqual(directoryManifest(backup),sourceManifest);assert.equal(statSync(backup).mode&0o077,0);
   cpSync(backup,storage,{recursive:true,errorOnExist:true,force:false});chmodSync(storage,0o700);
   assert.deepEqual(directoryManifest(storage),sourceManifest);backupEvidence={source,backup,manifest:sourceManifest};
  }
  platform=await reopenPlatform(storage);db=platform.env.DB;env.DB=db;
  a=createOrdinaryNetworkEntry(db,{personId:personA});b=createOrdinaryNetworkEntry(db,{personId:personB});
  const box={Game:{}};box.window=box;
  vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  const stagedEnv={...env,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ALLOWED_ORIGIN:env.SIGNED_VOTE_API_ORIGIN};
  const {createOrdinaryStagingCompositionDraft}=await import('../src/ordinary-progress/ordinary-staging-composition-draft.mjs');
  worker=createOrdinaryStagingCompositionDraft({env:stagedEnv,fixturePeople:[...signedEligible.values()],now:()=>clock,
   checkPair:box.Game.OrdinaryTerritory.checkPair,isOrdinaryPairAvailable:(a,b)=>a===personA&&b===personB,
   buildGenesis:({createdAt,participants})=>lc.createBattle({battleId,createdAt,deadlineAt:createdAt+600000,participants}).state,
   namedJudgeRoster,config});
  signedOwner={readOwn:req=>worker.fetch(req),enter:req=>worker.fetch(req)};
 }
 const mine=async(i,n)=>{const res=await worker.fetch(await startupSign(i,n,'/v1/battles?scope=mine'),env);assert.equal(res.status,200);return res.json()};
 if(signedStartup){
  for(const i of [0,1]){
   const data=await mine(i,42);assert.equal(data.battles.length,1);assert.equal(data.battles[0].battleId,battleId);
   assert.equal(data.battles[0].opponentName,'Fictional '+(1-i));assert.equal(data.awaitingMyAction,1);
  }
  const busy=await worker.fetch(await startupSign(0,43,'/v1/players?scope=challengeable'),env);assert.equal(busy.status,200);assert.deepEqual(await busy.json(),{players:[]});
 }
 if(noVoteD1){
  const before=await readOrdinaryProgressSnapshot(db);
  const realNow=Date.now;
  try{
   // Same fixture clock for immediate normal reveal/finalize. In the recovery
   // variant leave native reveal later than the fixture owner time briefly.
   Date.now=()=>noVoteD1==='immediate'?clock:clock+1000;
   for(const [side,attackType] of (noVoteD1==='immediate'?[['A','N'],['B','T']]:[['A','T'],['B','N']])){
    const response=await worker.fetch(await signedBattleRequest(side,side==='A'?60:61,'POST',
     {commandId:'fixture-no-vote-'+side,selection:{attackColor:equalRank,defenseColor:equalRank,attackType,defenseType:'C',role:'citizen'},
      textIntent:{attack:{offerId:'attack_'+attackType},defense:{offerId:'defense_C'}}}),env);
    assert.equal(response.status,200,await response.clone().text());
   }
  }finally{Date.now=realNow;}
  const reveal=await db.prepare('SELECT phase,state_json FROM gameplay_battles WHERE battle_id=?').bind(battleId).first();
  assert.equal(reveal.phase,noVoteD1==='immediate'?'final':'revealed');
  clock=Math.max(clock+1001,Date.now()+1);await worker.scheduled({},env);await worker.scheduled({},env);
  const ended=await db.prepare('SELECT phase,state_json FROM gameplay_battles WHERE battle_id=?').bind(battleId).first();
  const final=JSON.parse(ended.state_json);
  const expectedWinner=noVoteD1==='immediate'?'A_WIN':'B_WIN';
  assert.equal(final.mechanicalOutcome,expectedWinner);assert.equal(final.socialVoteTrigger,'NONE');assert.equal(ended.phase,'final');assert.equal(final.recognizedOutcome,expectedWinner);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gameplay_social_votes WHERE battle_id=?').bind(battleId).first()).n,0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_result WHERE battle_id=?').bind(battleId).first()).n,1);
  const saved=await readOrdinaryProgressSnapshot(db);assert.equal(saved.snapshot.settled.length,before.snapshot.settled.length+1);
  const {createOrdinaryEventHistoryDraft}=await import('../src/ordinary-progress/ordinary-event-history-draft.mjs');
  const history=createOrdinaryEventHistoryDraft(db),events=await history(personA);
  assert.equal(events.length,1);assert.deepEqual(events,await history(personB));
  assert.equal(events[0].battleId,battleId);assert.equal(events[0].voteId,null);assert.equal(events[0].provenance,'native-final-event');assert.equal(events[0].recognizedOutcome,expectedWinner);
  // Human-only fixture deliberately does not install typed personal NPC schema.
  const {createOwnOrdinaryTrophySummaryReader}=await import('../src/ordinary-progress/ordinary-trophy-summary.local.mjs');
  const ownTrophy=createOwnOrdinaryTrophySummaryReader(db);
  assert.deepEqual(await ownTrophy(personA,battleId),{id:battleId,me:events[0].participants.A,opponent:events[0].participants.B,result:expectedWinner==='A_WIN'?'win':'lose'});
  const wallets=saved.snapshot.players.filter(p=>p.actorId==='ordinary-network-'+personA||p.actorId==='ordinary-network-'+personB);
  const win=wallets.find(p=>p.actorId==='ordinary-network-'+(expectedWinner==='A_WIN'?personA:personB)),lose=wallets.find(p=>p!==win);
  assert.deepEqual([win.points,win.rep,win.wins,lose.points,lose.rep,lose.wins],[12,1,1,8,0,0]);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_result WHERE battle_id=?').bind(battleId).first()).n,1);

  await worker.scheduled({},env);assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
  for(const i of [0,1]){
   const read=await worker.fetch(await signedBattleRequest(i===0?'A':'B',62,'GET'),env);assert.equal(read.status,200);const view=await read.json();assert.equal(view.phase,'final');assert.equal(view.recognizedOutcome,expectedWinner);
   const list=await mine(i,63);assert.equal(list.battles[0].phase,'final');assert.equal(list.awaitingMyAction,0);
  }
  const available=await worker.fetch(await startupSign(0,64,'/v1/players?scope=challengeable'),env);
  assert.equal(available.status,200);assert.deepEqual(await available.json(),{players:[{actorId:personB,displayName:'Fictional 1'}]});
  console.log('ORDINARY_D1_NO_VOTE_FINAL_PASS',noVoteD1,expectedWinner);
 }else if(expiryD1){
  const before=await readOrdinaryProgressSnapshot(db);
  if(expiryD1==='waiting'){
   const move={commandId:'fixture-expiry-first-turn',selection:{attackColor:equalRank,defenseColor:equalRank,attackType:'N',defenseType:'C',role:'citizen'},
    textIntent:{attack:{offerId:'attack_N'},defense:{offerId:'defense_C'}}};
   const response=await worker.fetch(await signedBattleRequest('A',55,'POST',move),env);assert.equal(response.status,200,await response.clone().text());
  }
  const open=await db.prepare('SELECT phase,state_json FROM gameplay_battles WHERE battle_id=?').bind(battleId).first();
  assert.equal(open.phase,expiryD1);
  clock=JSON.parse(open.state_json).deadlineAt+1;
  const now=Date.now;
  try{Date.now=()=>clock;await worker.scheduled({},env);await worker.scheduled({},env);}finally{Date.now=now;}
  const ended=await db.prepare('SELECT phase,state_json FROM gameplay_battles WHERE battle_id=?').bind(battleId).first();
  assert.equal(ended.phase,'expired');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gameplay_social_votes WHERE battle_id=?').bind(battleId).first()).n,0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_result WHERE battle_id=?').bind(battleId).first()).n,0);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),before);
  for(const i of [0,1]){
   const list=await mine(i,56);assert.equal(list.awaitingMyAction,0);assert.equal(list.battles[0].phase,'expired');
   const read=await worker.fetch(await signedBattleRequest(i===0?'A':'B',57,'GET'),env);assert.equal(read.status,200);assert.equal((await read.json()).phase,'expired');
  }
  const available=await worker.fetch(await startupSign(0,58,'/v1/players?scope=challengeable'),env);
  assert.equal(available.status,200);assert.deepEqual(await available.json(),{players:[{actorId:personB,displayName:'Fictional 1'}]});
  const nextId='a1000000-0000-4000-8000-000000000091';
  const box={Game:{}};box.window=box;vm.runInNewContext(readFileSync(new URL('../../docs/ordinary-territory.js',import.meta.url),'utf8'),box);
  const {createOrdinaryStagingCompositionDraft}=await import('../src/ordinary-progress/ordinary-staging-composition-draft.mjs');
  const app=createOrdinaryStagingCompositionDraft({env:{...env,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ALLOWED_ORIGIN:env.SIGNED_VOTE_API_ORIGIN},
   fixturePeople:[...signedEligible.values()],now:()=>clock,checkPair:box.Game.OrdinaryTerritory.checkPair,isOrdinaryPairAvailable:(a,b)=>a===personA&&b===personB,
   buildGenesis:({createdAt,participants})=>lc.createBattle({battleId:nextId,createdAt,deadlineAt:createdAt+600000,participants}).state,namedJudgeRoster,config});
  const next=await app.fetch(await signedProfileFixtureRequest(sessions[0],{n:59,path:'/v1/battles',body:JSON.stringify({opponentActorId:personB,clientOperationId:'ordinary-fixture-next-after-expiry'}),now:clock,origin:env.SIGNED_VOTE_API_ORIGIN}));
  assert.equal(next.status,201,await next.clone().text());assert.deepEqual(await next.json(),{battleId:nextId,replayed:false});
  assert.equal((await db.prepare('SELECT phase FROM gameplay_battles WHERE battle_id=?').bind(nextId).first()).phase,'created');
  console.log('ORDINARY_D1_TURN_EXPIRY_RELEASE_PASS',expiryD1);
 }else{
 if(authoredFixture){
  const post=(path,token,body)=>worker.fetch(new Request('https://fictional.example'+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)}),env);
  const catalog=buildOrdinaryBattleCatalog(playerLine);
  if(signedChallenge){
   const pinned=await db.prepare('SELECT catalog_version,sealed FROM gameplay_battle_text_catalogs WHERE battle_id=?').bind(battleId).first();
   assert.deepEqual(pinned,{catalog_version:catalog.catalogVersion,sealed:1});
  }else{
   const pinned=await post('/v1/admin/battles/'+battleId+'/text-offers',env.ADMIN_CONTROL_TOKEN,catalog);
   assert.equal(pinned.status,201,await pinned.clone().text());
  }
  const authored='Я готов обсудить факты и ответить за свои слова.';
  const commit=async(side,n,body)=>signedMove?worker.fetch(await signedBattleRequest(side,n,'POST',body),env):post('/v1/battles/'+battleId+'/commit',capTokens.get(side),body);
  const read=async(side,n)=>signedMove?worker.fetch(await signedBattleRequest(side,n,'GET'),env):worker.fetch(new Request('https://fictional.example/v1/battles/'+battleId,{headers:{Authorization:'Bearer '+capTokens.get(side)}}),env);
  if(signedMove){
   const outsider=await insertFictionalProfileSession(db,{personId:'a2000000-0000-4000-8000-000000000007',tag:'outsider',now:clock,origin:env.SIGNED_VOTE_API_ORIGIN});
   // A legitimate separately admitted ordinary person is still not a fighter.
   signedEligible.set(outsider.personId,{personId:outsider.personId,role:'citizen',displayName:'Fictional observer'});
   assert.equal((await signedOwner.enter(await signedProfileFixtureRequest(outsider,{n:30,now:clock,origin:env.SIGNED_VOTE_API_ORIGIN}))).status,200);
   const out=await worker.fetch(await signedProfileFixtureRequest(outsider,{n:31,method:'GET',now:clock,origin:env.SIGNED_VOTE_API_ORIGIN,path:'/v1/battles/'+battleId}),env);
   assert.equal(out.status,401);
   const outMove=await worker.fetch(await signedProfileFixtureRequest(outsider,{n:38,method:'POST',body:JSON.stringify({commandId:'fixture-observer',selection:{attackColor:'y',defenseColor:'y',attackType:'N',defenseType:'C',role:'citizen'},textIntent:{attack:{offerId:'attack_N'},defense:{offerId:'defense_C'}}}),now:clock,origin:env.SIGNED_VOTE_API_ORIGIN,path:'/v1/battles/'+battleId+'/commit'}),env);
   assert.equal(outMove.status,404);
   if(signedStartup){
    for(const path of ['/v1/battles?scope=mine','/v1/players?scope=challengeable']){
     const res=await worker.fetch(await signedProfileFixtureRequest(outsider,{n:path.includes('mine')?39:46,method:'GET',path,now:clock,origin:env.SIGNED_VOTE_API_ORIGIN}),env);
     assert.equal(res.status,200);
     assert.deepEqual(await res.json(),path.includes('mine')?{battles:[],awaitingMyAction:0}:{players:[]});
    }
   }
   const bad=await commit('A',32,{commandId:'fixture-invalid-color',selection:{attackColor:equalRank==='y'?'o':'y',defenseColor:equalRank==='y'?'o':'y',attackType:'N',defenseType:'C',role:'citizen'},textIntent:{attack:{offerId:'attack_N'},defense:{offerId:'defense_C'}}});
   assert.equal(bad.status,409);
   assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gameplay_battle_text_commits WHERE battle_id=?').bind(battleId).first()).n,0);
  }
  for(const [side,attackType,defenseType] of [['A','N','C'],['B','T',authoredDecisive?'C':'S']]){
   const body={commandId:'fixture-authored-'+side,selection:{attackColor:equalRank,defenseColor:equalRank,attackType,defenseType,role:'citizen'},
    textIntent:{attack:{offerId:'attack_'+attackType,...(side==='A'?{finalText:authored}:{})},defense:{offerId:'defense_'+defenseType}}};
   const response=await commit(side,side==='A'?33:34,body);
   assert.equal(response.status,200,await response.clone().text());
   const accepted=await response.json();
   assert.equal(accepted.replayed,false);
   if(side==='A'){
    const repeat=await commit(side,35,body);
    assert.equal(repeat.status,200);assert.equal((await repeat.json()).replayed,true);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gameplay_battle_text_commits WHERE battle_id=?').bind(battleId).first()).n,1);
    const otherBefore=await read('B',36);
    assert.equal(otherBefore.status,200);
    assert.ok(!(await otherBefore.text()).includes(authored));
    if(signedStartup){assert.equal((await mine(0,44)).awaitingMyAction,0);assert.equal((await mine(1,44)).awaitingMyAction,1);}


   }
  }
  const rows=(await db.prepare('SELECT side,attack_text,attack_words_edited,defense_text FROM gameplay_battle_text_commits WHERE battle_id=? ORDER BY side').bind(battleId).all()).results;
  assert.equal(rows.length,2);assert.equal(rows[0].attack_text,authored);assert.equal(rows[0].attack_words_edited,1);assert.equal(rows[1].attack_words_edited,0);
  if(signedMove){
   const provenance=(await db.prepare('SELECT side,signed_session_id,signed_nonce FROM gameplay_battle_text_commits WHERE battle_id=? ORDER BY side').bind(battleId).all()).results;
   assert.equal(provenance.length,2);
   for(const [i,row] of provenance.entries()){assert.equal(row.signed_session_id,sessions[i].sessionId);assert.ok(row.signed_nonce);}
  }
  const savedState=JSON.parse((await db.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').bind(battleId).first()).state_json);
  assert.equal(savedState.socialVoteTrigger,authoredDecisive?'AUTHORED_TEXT':'BOTH');
  assert.equal(savedState.mechanicalOutcome,authoredDecisive?'A_WIN':'DRAW');
 }else{
  for(const id of [nativeA,nativeB]){
   const result=lc.execute(state,{type:'commit',commandId:id+'-move',actorId:id,participantId:id,selection:{attackColor:'y',defenseColor:'y',attackType:id===nativeA?'N':'T',defenseType:id===nativeA?'C':'S',role:'citizen'},expectedVersion:state.version},clock+1);
   assert.ok(result.ok);state=result.state;
  }
  assert.equal(state.phase,'committed');
  await db.prepare('UPDATE gameplay_battles SET version=?,phase=?,state_json=?,updated_at_ms=? WHERE battle_id=?').bind(state.version,state.phase,JSON.stringify(state),clock,battleId).run();
 }
 await worker.scheduled({},env);
 const vote=await db.prepare('SELECT v.vote_id,v.status,d.deadline_at_ms,d.quorum FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?').bind(battleId).first();
 assert.ok(vote,'existing scheduler must open actual native vote');
 assert.equal(vote.status,'open');assert.equal(vote.quorum,7);
 if(mixed){
  // Same existing signed native spectator route and actual server-generated
  // scoped viewer grant. No manual capability insert or production changes.
  const request=(actor,n,method,path,body)=>signedProfileFixtureRequest(actor,{n,method,path,body,now:clock,origin:env.SIGNED_VOTE_API_ORIGIN});
  const get=async(actor,n,path)=>worker.fetch(await request(actor,n,'GET',path),env);
  const cast=async(actor,n,choice)=>worker.fetch(await request(actor,n,'POST','/v1/battles/'+battleId+'/votes',JSON.stringify({choice})),env);
  // Existing legacy handler can grant its own unrelated draw, but the
  // explicitly ordinary signed handler will not read or vote on that grant.
  const legacy=createSignedSpectatorVoteHandler({...challengeArgs,requireVoteWindow:true});
  const oldGrant=await legacy(await request(viewer,60,'GET','/v1/battles/'+legacyBattleId+'/votes'));
  assert.equal(oldGrant.status,200);assert.equal((await oldGrant.json()).eligible,true);
  const oldRead=await get(viewer,61,'/v1/battles/'+legacyBattleId+'/votes');assert.equal(oldRead.status,200);assert.equal((await oldRead.json()).eligible,false);
  const oldWrite=await worker.fetch(await request(viewer,62,'POST','/v1/battles/'+legacyBattleId+'/votes',JSON.stringify({choice:'A'})),env);
  assert.notEqual(oldWrite.status,200);
  const hasOldGrant=await db.prepare('SELECT COUNT(*) AS n FROM gameplay_battle_spectator_capabilities WHERE battle_id=? AND person_id=?').bind(legacyBattleId,viewer.personId).first();assert.equal(hasOldGrant.n,1);
  const unadmitted=await get(unadmittedViewer,1,'/v1/battles?scope=public');
  assert.equal(unadmitted.status,200);assert.deepEqual(await unadmitted.json(),{battles:[]});
  const noGrant=await db.prepare('SELECT COUNT(*) AS n FROM gameplay_battle_spectator_capabilities WHERE battle_id=? AND person_id=?').bind(battleId,unadmittedViewer.personId).first();assert.equal(noGrant.n,0);
  assert.notEqual((await cast(unadmittedViewer,2,'A')).status,200);
  const d=await get(viewer,2,'/v1/battles?scope=public');
  assert.equal(d.status,200);assert.deepEqual((await d.json()).battles,[{battleId,phase:'revealed'}]);
  const eligibility=await get(viewer,3,'/v1/battles/'+battleId+'/votes');assert.equal(eligibility.status,200);assert.equal((await eligibility.json()).eligible,true);
  const openView=await get(viewer,8,'/v1/battles/'+battleId);
  assert.equal(openView.status,200);assert.deepEqual(await openView.json(),{battleId,phase:'revealed',participantNames:{A:'Fictional 0',B:'Fictional 1'},vote:{status:'open',eligible:true}});
  const self=await get(sessions[0],47,'/v1/battles/'+battleId+'/votes');assert.equal(self.status,200);assert.equal((await self.json()).eligible,false);
  assert.notEqual((await cast(sessions[0],48,'A')).status,200);
  const beforeCast=paidViewerCast?await readOrdinaryProgressSnapshot(db):null;
  if(paidViewerCast){
   const poorEligibility=await get(poorViewer,2,'/v1/battles/'+battleId+'/votes');
   assert.equal(poorEligibility.status,200);assert.equal((await poorEligibility.json()).eligible,true);
   assert.notEqual((await cast(poorViewer,3,'A')).status,200);
   const establishedEligibility=await get(establishedViewer,2,'/v1/battles/'+battleId+'/votes');
   assert.equal(establishedEligibility.status,200);assert.equal((await establishedEligibility.json()).eligible,true);
   if(!repeatProgress)assert.notEqual((await cast(establishedViewer,3,'A')).status,200);
   if(witnessFixture){
    const abstainerGrant=await db.prepare('SELECT status FROM gameplay_battle_spectator_capabilities WHERE battle_id=? AND person_id=?').bind(battleId,establishedViewer.personId).first();
    assert.equal(abstainerGrant?.status,'active');
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gameplay_social_ballots WHERE vote_id=? AND person_id=?').bind(vote.vote_id,establishedViewer.personId).first()).n,0);
   }
   assert.deepEqual(await readOrdinaryProgressSnapshot(db),beforeCast);
   assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_viewer_vote_charge').first()).n,0);
  }
  if(repeatProgress){
   // Force failure only after native ballot and receipt were inserted,
   // at the account effect; the entire signed batch must roll back.
   await db.prepare(`CREATE TRIGGER fixture_repeat_viewer_account_failure BEFORE UPDATE ON ordinary_draft_progress
    WHEN OLD.actor_id='ordinary-network-${viewer.personId}' AND NEW.points=OLD.points-1
    BEGIN SELECT RAISE(ABORT,'FIXTURE_VIEWER_ACCOUNT_FAILURE'); END;`).run();
   const failed=await cast(viewer,90,viewerChoice);assert.notEqual(failed.status,200);
   assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gameplay_social_ballots WHERE vote_id=?').bind(vote.vote_id).first()).n,0);
   assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_viewer_vote_charge').first()).n,0);
   assert.deepEqual(await readOrdinaryProgressSnapshot(db),beforeCast);
   await db.prepare('DROP TRIGGER fixture_repeat_viewer_account_failure').run();
  }
  const acceptedEnvelope=await request(viewer,4,'POST','/v1/battles/'+battleId+'/votes',JSON.stringify({choice:viewerChoice}));
  const acceptedNonce=acceptedEnvelope.headers.get('signature-nonce');assert.ok(acceptedNonce);
  const ballot=await worker.fetch(acceptedEnvelope.clone(),env);assert.equal(ballot.status,200,await ballot.clone().text());
  const afterCast=paidViewerCast?await readOrdinaryProgressSnapshot(db):null;
  if(witnessFixture){
   // An exact copy of the successfully applied signed vote is refused.
   // Snapshot all application tables, including nonce/economic receipts.
   const image=async()=>{const names=(await db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND substr(name,1,7)<>'sqlite_' AND substr(name,1,4)<>'_cf_' ORDER BY name").all()).results;const out=[];for(const {name} of names){assert.match(name,/^[a-zA-Z0-9_]+$/);out.push([name,(await db.prepare('SELECT * FROM "'+name+'"').all()).results.map(x=>JSON.stringify(x)).sort()]);}return out;};
   const consumed=await db.prepare('SELECT * FROM gameplay_identity_consumed_nonces WHERE session_id=? AND nonce=?').bind(viewer.sessionId,acceptedNonce).all();
   assert.equal(consumed.results.length,1);assert.equal(consumed.results[0].request_path,'/v1/battles/'+battleId+'/votes');
   const beforeReplay=await image();
   const identical=await worker.fetch(acceptedEnvelope.clone(),env);assert.equal(identical.status,503);assert.deepEqual(await identical.json(),{error:'COMMIT_REJECTED'});
   assert.deepEqual(await image(),beforeReplay);assert.deepEqual(await readOrdinaryProgressSnapshot(db),afterCast);
   assert.deepEqual((await db.prepare('SELECT person_id,choice FROM gameplay_social_ballots WHERE vote_id=?').bind(vote.vote_id).all()).results,[{person_id:viewer.personId,choice:viewerChoice}]);
   assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_viewer_vote_charge WHERE vote_id=? AND person_id=?').bind(vote.vote_id,viewer.personId).first()).n,1);
   console.log(useD1?'ORDINARY_PAID_VOTE_IDENTICAL_ENVELOPE_D1_PASS':'ORDINARY_PAID_VOTE_IDENTICAL_ENVELOPE_SQLITE_PASS');
  }
  const again=await cast(viewer,5,viewerChoice==='A'?'B':'A');assert.notEqual(again.status,200);
  if(paidViewerCast){
   const account=afterCast.snapshot.players.find(p=>p.actorId==='ordinary-network-'+viewer.personId);
   assert.equal(account.points,9);assert.equal(account.rep,repeatProgress?0:1);if(repeatProgress)assert.equal(account.influence,1);
   assert.equal(afterCast.snapshot.players.find(p=>p.actorId==='sink').points,1);
   assert.equal(afterCast.revision,beforeCast.revision+1);
   assert.deepEqual(await readOrdinaryProgressSnapshot(db),afterCast);
   const receipt=await db.prepare('SELECT person_id,actor_id,choice,gross,participation_rep FROM ordinary_draft_viewer_vote_charge WHERE vote_id=?').bind(vote.vote_id).all();
   assert.deepEqual(receipt.results,[{person_id:viewer.personId,actor_id:'ordinary-network-'+viewer.personId,choice:viewerChoice,gross:1,participation_rep:1}]);
   const secondEligibility=await get(secondViewer,2,'/v1/battles/'+battleId+'/votes');
   assert.equal(secondEligibility.status,200);assert.equal((await secondEligibility.json()).eligible,true);
   assert.notEqual((await cast(secondViewer,3,'A')).status,200);
   assert.deepEqual(await readOrdinaryProgressSnapshot(db),afterCast);
   assert.deepEqual((await db.prepare('SELECT person_id,actor_id,choice,gross,participation_rep FROM ordinary_draft_viewer_vote_charge WHERE vote_id=?').bind(vote.vote_id).all()).results,receipt.results);
  }
  const stored=await db.prepare('SELECT person_id,choice FROM gameplay_social_ballots WHERE vote_id=?').bind(vote.vote_id).all();
  assert.deepEqual(stored.results,[{person_id:viewer.personId,choice:viewerChoice}]);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gameplay_social_npc_ballots WHERE vote_id=?').bind(vote.vote_id).first()).n,0);
 }
 if(paidViewerCast&&!paidViewerClose){
  const progress=await readOrdinaryProgressSnapshot(db);assert.equal(progress.snapshot.settled.length,0);
  console.log(useD1?'ORDINARY_PAID_VIEWER_CAST_D1_PASS':'ORDINARY_PAID_VIEWER_CAST_SQLITE_PASS');
 }else{
 const preClose=await readOrdinaryProgressSnapshot(db);
 if(restartD1){
  await restartOrdinaryFixture();
  const restoredVote=await db.prepare('SELECT v.vote_id,v.status,d.deadline_at_ms,d.quorum FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?').bind(battleId).first();
  assert.deepEqual(restoredVote,vote);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),preClose);
  console.log('ORDINARY_D1_OPEN_VOTE_RESTART_PASS');
  // Advance past the deadline, then restart the fictional D1 fixture,
  // without invoking the ordinary scheduler until its existing path below.
  clock=vote.deadline_at_ms+1;
  assert.equal((await db.prepare('SELECT status FROM gameplay_social_vote_deadlines WHERE vote_id=?').bind(vote.vote_id).first()).status,'open');
  await restartOrdinaryFixture();
  const restoredOverdue=await db.prepare('SELECT v.vote_id,v.status,d.deadline_at_ms,d.quorum FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?').bind(battleId).first();
  assert.deepEqual(restoredOverdue,vote);
  assert.equal((await db.prepare('SELECT status FROM gameplay_social_vote_deadlines WHERE vote_id=?').bind(vote.vote_id).first()).status,'open');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gameplay_social_ballots WHERE vote_id=?').bind(vote.vote_id).first()).n,0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gameplay_social_npc_ballots WHERE vote_id=?').bind(vote.vote_id).first()).n,0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_result WHERE battle_id=?').bind(battleId).first()).n,0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gameplay_closed_draw_recognition WHERE battle_id=?').bind(battleId).first()).n,0);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),preClose);
  console.log('ORDINARY_D1_OVERDUE_VOTE_RESTART_PENDING_PASS');
 }
 if(witnessFixture){
  const {createOrdinaryNpcWitnessFactDraft}=await import('../src/ordinary-progress/ordinary-npc-memory-draft.mjs');
  const readFact=createOrdinaryNpcWitnessFactDraft(db);
  for(const id of ordinaryCharacterJudgeIds)assert.equal(await readFact(id),null);
 }
 clock=vote.deadline_at_ms+1;
 await worker.scheduled({},env);
 const close=await db.prepare('SELECT status,human_count,npc_count,count_a,count_b,final_choice FROM gameplay_social_vote_deadlines WHERE vote_id=?').bind(vote.vote_id).first();
 if(insufficient||paidFault||authoredBaseline){
  assert.equal(close.status,'open');assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM gameplay_social_npc_ballots WHERE vote_id=?').bind(vote.vote_id).first()).n,0);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),preClose);
  if(authoredBaseline)console.log(useD1?'ORDINARY_AUTHORED_BASELINE_D1_PASS':'ORDINARY_AUTHORED_BASELINE_SQLITE_PASS');
  else if(paidPersonal)console.log(paidFault?(useD1?'ORDINARY_PAID_PERSONAL_D1_FAULT_PASS':'ORDINARY_PAID_PERSONAL_SQLITE_FAULT_PASS'):(useD1?'ORDINARY_PAID_PERSONAL_D1_INSUFFICIENT_PASS':'ORDINARY_PAID_PERSONAL_SQLITE_INSUFFICIENT_PASS'));
  if(!authoredBaseline){
   if(rawPersonState)console.log(useD1?'ORDINARY_NATIVE_PERSON_WORKERD_INSUFFICIENT_PASS':'ORDINARY_NATIVE_PERSON_SQLITE_INSUFFICIENT_PASS');
   console.log(useD1?'ORDINARY_NAMED_WORKERD_INSUFFICIENT_PASS':'ORDINARY_NAMED_SQLITE_INSUFFICIENT_PASS');
  }
 }else{
 assert.equal(close.status,'closed');assert.equal(close.human_count,mixed?1:0);assert.equal(close.npc_count,mixed?6:7);assert.equal(close.count_a+close.count_b,7);
 const named=await db.prepare('SELECT ordinary_npc_id,ordinary_judge_version,choice FROM gameplay_social_npc_ballots WHERE vote_id=? ORDER BY fixture_slot').bind(vote.vote_id).all();
 assert.equal(named.results.length,mixed?6:7);if(mixed){assert.equal(new Set(named.results.map(r=>r.ordinary_npc_id)).size,6);assert.ok(named.results.every(r=>ordinaryCharacterJudgeIds.includes(r.ordinary_npc_id)));}else assert.deepEqual(new Set(named.results.map(r=>r.ordinary_npc_id)),new Set(ordinaryCharacterJudgeIds));
 assert.ok(named.results.every(r=>r.ordinary_judge_version==='ordinary_style_v1'));
 if(!mixed){assert.equal(named.results.find(r=>r.ordinary_npc_id==='npc_rin').choice,'A');assert.equal(named.results.find(r=>r.ordinary_npc_id==='npc_meme').choice,'B');}
 const saved=await readOrdinaryProgressSnapshot(db);
 const recognized=await db.prepare('SELECT recognized_outcome FROM gameplay_closed_draw_recognition WHERE battle_id=?').bind(battleId).first();
 assert.equal(recognized?.recognized_outcome,close.final_choice+"_WIN");
 const winner=close.final_choice==='A'?a:b,loser=close.final_choice==='A'?b:a;
 const expectedWinner=paidMode?(authoredDecisive||paidViewerClose?14+Math.ceil((7-close.count_b)/2):15):12,expectedLoser=paidMode?(authoredDecisive||paidViewerClose?6+Math.floor((7-close.count_b)/2):7):8;
 assert.equal((await winner.readOwnOrdinaryProfile()).ordinaryProgress.progress.points,expectedWinner);
 assert.equal((await loser.readOwnOrdinaryProfile()).ordinaryProgress.progress.points,expectedLoser);
 assert.equal(saved.snapshot.settled.length,1);assert.equal(saved.snapshot.settled[0],battleId);
 assert.equal(saved.revision,mixed?preClose.revision+1:signedMove?4:3);
 if(paidMode){
  assert.equal(close.final_choice,'B');
  const byId=new Map(saved.snapshot.players.map(p=>[p.actorId,p]));
  for(const row of named.results)assert.equal(byId.get(row.ordinary_npc_id).points,row.choice==='B'?10:9);
  assert.equal(byId.get('crowd:'+battleId).points,0);assert.equal(byId.get('sink').points,0);
  assert.equal(saved.snapshot.players.reduce((n,p)=>n+p.points,0),preClose.snapshot.players.reduce((n,p)=>n+p.points,0));
  const ledger=saved.snapshot.ledger;
  assert.equal(ledger.filter(x=>x.reason==='crowd_vote_cost').length,7);
  assert.equal(ledger.filter(x=>x.reason==='crowd_vote_refund_majority').length,authoredDecisive||paidViewerClose?close.count_b:5);
  assert.equal(ledger.filter(x=>x.reason==='crowd_vote_loser_penalty').length,1);
  if(paidViewerClose){
   const account=byId.get('ordinary-network-'+viewer.personId);
   assert.equal(account.points,viewerMinority?9:10);assert.equal(account.rep,viewerMinority?0:repeatProgress?2:3);if(repeatProgress){assert.equal(account.influence,1);console.log(useD1?'ORDINARY_VIEWER_CONVERSION_D1_PASS':'ORDINARY_VIEWER_CONVERSION_SQLITE_PASS');}
   const voterLedger=ledger.filter(e=>e.source==='ordinary-network-'+viewer.personId||e.receiver==='ordinary-network-'+viewer.personId);
   assert.deepEqual(voterLedger.map(e=>[e.reason,e.amount,e.field]),viewerMinority?[['crowd_vote_cost',1,'points'],['rep_crowd_vote_participation',1,'rep'],['rep_crowd_vote_minority',-2,'rep']]:[['crowd_vote_cost',1,'points'],['rep_crowd_vote_participation',1,'rep'],['crowd_vote_refund_majority',1,'points'],['rep_crowd_vote_majority',2,'rep']]);
   console.log(viewerMinority?(useD1?'ORDINARY_PAID_MIXED_MINORITY_D1_PASS':'ORDINARY_PAID_MIXED_MINORITY_SQLITE_PASS'):(useD1?'ORDINARY_PAID_MIXED_CLOSE_D1_PASS':'ORDINARY_PAID_MIXED_CLOSE_SQLITE_PASS'));
  }else console.log(useD1?'ORDINARY_PAID_PERSONAL_D1_PASS':'ORDINARY_PAID_PERSONAL_SQLITE_PASS');
 }
 const nativeSaved=JSON.parse((await db.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').bind(battleId).first()).state_json);
 // Explain three distinct existing style preferences from the actual saved
 // move pair. The v1 schema stores judge identity/version/choice, not prose.
 // This independent fixture oracle fixes the expected per-profile numbers:
 // A=N/C (pressure 2, humor 0), B=T/S (pressure -2, humor 2).
 async function readThreeJudgeReasons(){
  const actual=JSON.parse((await db.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').bind(battleId).first()).state_json);
  const moveA=actual.commits.A.selection,moveB=actual.commits.B.selection;
  assert.deepEqual([moveA.attackType,moveA.defenseType,moveB.attackType,moveB.defenseType],['N','C','T','S']);
  const rows=(await db.prepare('SELECT ordinary_npc_id,ordinary_judge_version,choice FROM gameplay_social_npc_ballots WHERE vote_id=? ORDER BY fixture_slot').bind(vote.vote_id).all()).results;
  const oracle=[
   {id:'npc_hot',preference:'pressure and seriousness',scoreA:4,scoreB:-6,choice:'A',pressureOnly:'A',humorOnly:'A'},
   {id:'npc_meme',preference:'humor',scoreA:0,scoreB:4,choice:'B',pressureOnly:null,humorOnly:'B'},
   {id:'npc_weak',preference:'calm',scoreA:-4,scoreB:4,choice:'B',pressureOnly:'B',humorOnly:null}
  ];
  for(const expected of oracle){
   const npc=namedJudgeRoster.find(x=>x.id===expected.id);
   assert.ok(npc?.npc===true&&npc.role==='crowd');
   const direct=ordinaryNpcStyleChoice(npc,moveA,moveB);
   assert.equal(direct,expected.choice,'not a fallback or tied preference');
   // Independent controls change pressure and humor separately, leaving the
   // other style dimension neutral. These are pure probes, not new ballots.
   assert.equal(ordinaryNpcStyleChoice(npc,{attackType:'N',defenseType:'C'},{attackType:'P',defenseType:'C'}),expected.pressureOnly);
   assert.equal(ordinaryNpcStyleChoice(npc,{attackType:'P',defenseType:'C'},{attackType:'T',defenseType:'C'}),expected.humorOnly);
   assert.deepEqual(rows.filter(x=>x.ordinary_npc_id===expected.id),[{ordinary_npc_id:expected.id,ordinary_judge_version:'ordinary_style_v1',choice:expected.choice}]);
   assert.equal(expected.scoreA>expected.scoreB?'A':'B',expected.choice);
  }
  return oracle;
 }
 const threeJudgeReasons=restartD1?await readThreeJudgeReasons():null;
 assert.equal(nativeSaved.participants.A.id,nativeA);assert.equal(nativeSaved.participants.B.id,nativeB);
 if(equalRank!=='y'){
  assert.equal(nativeSaved.participants.A.ordinaryColor,equalRank);
  assert.equal(nativeSaved.participants.B.ordinaryColor,equalRank);
  assert.equal((await db.prepare('SELECT territory_id FROM ordinary_draft_battle_scope WHERE battle_id=?').bind(battleId).first()).territory_id,rankZone);
 }

 assert.equal((await db.prepare('SELECT winner_id FROM ordinary_draft_result WHERE battle_id=?').bind(battleId).first()).winner_id,close.final_choice==='A'?A:B);
 assert.ok(saved.snapshot.players.every(p=>![personA,personB].includes(p.actorId)));
 await worker.scheduled({},env);assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
 if(restartD1){
  await restartOrdinaryFixture();
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
  await worker.scheduled({},env);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
  assert.deepEqual(await db.prepare('SELECT status,human_count,npc_count,count_a,count_b,final_choice FROM gameplay_social_vote_deadlines WHERE vote_id=?').bind(vote.vote_id).first(),close);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_result WHERE battle_id=?').bind(battleId).first()).n,1);
  assert.deepEqual(await readThreeJudgeReasons(),threeJudgeReasons);
  console.log('ORDINARY_D1_FINAL_RESTART_PASS');
  console.log('ORDINARY_D1_MISSED_VOTE_RESTART_PASS');
  // After the old same-directory restart has passed, restore a separate copy
  // and run the actual native scheduler again. Existing signed reads below
  // also run on this restored instance, with no migrations or reseeding.
  await restartOrdinaryFixture({restoreBackup:true});
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
  assert.deepEqual(JSON.parse((await db.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').bind(battleId).first()).state_json),nativeSaved);
  await worker.scheduled({},env);assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
  assert.deepEqual(await db.prepare('SELECT status,human_count,npc_count,count_a,count_b,final_choice FROM gameplay_social_vote_deadlines WHERE vote_id=?').bind(vote.vote_id).first(),close);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_result WHERE battle_id=?').bind(battleId).first()).n,1);
 }
 if(signedAdmission){
  for(const i of [0,1]){
   const expected=([personA,personB][i]=== (close.final_choice==='A'?personA:personB))?expectedWinner:expectedLoser;
   const profileResponse=await signedOwner.readOwn(await sign(i,3,'GET'));
   assert.equal(profileResponse.status,200);const profile=await profileResponse.json();
   assert.equal(profile.actorId,[personA,personB][i]);assert.equal(profile.ordinaryProgress.progress.points,expected);if(equalRank!=='y')assert.deepEqual(profile.allowedColors,[equalRank]);
   const reentered=await signedOwner.enter(await sign(i,4));assert.equal(reentered.status,200);
   assert.deepEqual(await reentered.json(),profile);
  }
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
  console.log(useD1?'ORDINARY_SIGNED_ADMISSION_D1_PASS':'ORDINARY_SIGNED_ADMISSION_SQLITE_PASS');
  if(authoredFixture){
   const rows=(await db.prepare('SELECT side,attack_text,attack_words_edited FROM gameplay_battle_text_commits WHERE battle_id=? ORDER BY side').bind(battleId).all()).results;
   assert.equal(rows.length,2);assert.equal(rows[0].attack_words_edited,1);
   const views=[];
   for(const side of ['A','B']){
    const read=signedMove?await worker.fetch(await signedBattleRequest(side,37,'GET'),env):await worker.fetch(new Request('https://fictional.example/v1/battles/'+battleId,{headers:{Authorization:'Bearer '+capTokens.get(side)}}),env);
    assert.equal(read.status,200);const view=await read.json();
    assert.equal(view.recognizedOutcome,'B_WIN');
    assert.equal(view.committedTexts.A.attack.text,rows[0].attack_text);
    if(signedStartup){
     assert.equal(view.participantNames.self,side==='A'?'Fictional 0':'Fictional 1');
     assert.equal(view.participantNames.opponent,side==='A'?'Fictional 1':'Fictional 0');
     const ui=readFileSync(new URL('../../docs/social/social-battles-ui.js',import.meta.url),'utf8');
     const from=ui.indexOf('  const ATTACK_TYPES ='),to=ui.indexOf('  const uuid =',from);
     assert.ok(from>=0&&to>from);
     assert.ok(vm.runInNewContext(ui.slice(from,to)+'\nisCompleteReveal;')(view,battleId));
    }
    views.push(view.committedTexts);
   }
   assert.deepEqual(views[0],views[1]);
   if(signedStartup){
    for(const i of [0,1]){const data=await mine(i,45);assert.equal(data.awaitingMyAction,0);assert.equal(data.battles.length,1);assert.equal(data.battles[0].phase,'final');}
    console.log(useD1?'ORDINARY_SIGNED_STARTUP_D1_PASS':'ORDINARY_SIGNED_STARTUP_SQLITE_PASS');
   }
   if(signedMove)console.log(useD1?'ORDINARY_SIGNED_MOVE_D1_PASS':'ORDINARY_SIGNED_MOVE_SQLITE_PASS');
   if(signedChallenge)console.log(useD1?'ORDINARY_SIGNED_CHALLENGE_D1_PASS':'ORDINARY_SIGNED_CHALLENGE_SQLITE_PASS');
   console.log(authoredDecisive?(useD1?'ORDINARY_AUTHORED_DECISIVE_D1_PASS':'ORDINARY_AUTHORED_DECISIVE_SQLITE_PASS'):(useD1?'ORDINARY_AUTHORED_NATIVE_D1_PASS':'ORDINARY_AUTHORED_NATIVE_SQLITE_PASS'));
  }
 }
 assert.deepEqual((await db.prepare('SELECT ordinary_npc_id,ordinary_judge_version,choice FROM gameplay_social_npc_ballots WHERE vote_id=? ORDER BY fixture_slot').bind(vote.vote_id).all()).results,named.results);
 if(mixed){
  const stored=await db.prepare('SELECT person_id,choice FROM gameplay_social_ballots WHERE vote_id=?').bind(vote.vote_id).all();
  assert.deepEqual(stored.results,[{person_id:viewer.personId,choice:viewerChoice}]);
  const directory=async(actor,n)=>worker.fetch(await signedProfileFixtureRequest(actor,{n,method:'GET',path:'/v1/battles?scope=public',now:clock,origin:env.SIGNED_VOTE_API_ORIGIN}),env);
  const res=await directory(viewer,6);assert.equal(res.status,200);
  const expected={battles:[],chatResult:{battleId,winnerName:close.final_choice==='A'?'Fictional 0':'Fictional 1',winnerVotes:Math.max(close.count_a,close.count_b),otherVotes:Math.min(close.count_a,close.count_b)}};
  assert.deepEqual(await res.json(),expected);
  const again=await directory(viewer,7);assert.equal(again.status,200);assert.deepEqual(await again.json(),expected);
  for(const actor of [sessions[0],sessions[1],poorViewer,establishedViewer,secondViewer,unadmittedViewer].filter(Boolean)){
   const noView=await directory(actor,49);assert.equal(noView.status,200);assert.deepEqual(await noView.json(),{battles:[]});
  }
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
  if(witnessFixture){
   // The funded, admitted established viewer had a real signed active grant
   // before this vote closed, deliberately abstained, and still has no ballot.
   const grant=await db.prepare('SELECT status FROM gameplay_battle_spectator_capabilities WHERE battle_id=? AND person_id=?').bind(battleId,establishedViewer.personId).first();
   assert.equal(grant?.status,'active');
   const abstained=()=>db.prepare('SELECT COUNT(*) AS n FROM gameplay_social_ballots WHERE vote_id=? AND person_id=?').bind(vote.vote_id,establishedViewer.personId).first();
   assert.equal((await abstained()).n,0);
   const {createOrdinaryEventHistoryDraft}=await import('../src/ordinary-progress/ordinary-event-history-draft.mjs');
   const readHistory=createOrdinaryEventHistoryDraft(db);
   const historyWorker=createGameplayWorker({...adapters,signedVote:createSignedSpectatorVoteHandler({...challengeArgs,db,requireVoteWindow:true,ordinaryOnly:true,readOrdinaryViewerResult:createOrdinarySpectatorResultDraft(db),readOrdinaryViewerNames:createOrdinarySpectatorNamesDraft(db),readOrdinaryEventHistory:readHistory})});
   const signedHistory=async(actor,n)=>{const response=await historyWorker.fetch(await signedProfileFixtureRequest(actor,{n,method:'GET',path:'/v1/battles?scope=public',now:clock,origin:env.SIGNED_VOTE_API_ORIGIN}),env);assert.equal(response.status,200);return response.json();};
   const positive=await readHistory(personA);assert.equal(positive.length,1);assert.equal(positive[0].eventId,'ordinary-result:'+battleId);assert.equal(positive[0].voteId,vote.vote_id);
   for(const actor of [sessions[0],sessions[1],viewer])assert.deepEqual((await signedHistory(actor,96)).ordinaryHistory,positive);
   assert.deepEqual(await signedHistory(establishedViewer,96),{battles:[],ordinaryHistory:[]});
   assert.deepEqual(await signedHistory(establishedViewer,97),{battles:[],ordinaryHistory:[]});
   assert.equal((await abstained()).n,0);
   assert.deepEqual(await db.prepare('SELECT status FROM gameplay_battle_spectator_capabilities WHERE battle_id=? AND person_id=?').bind(battleId,establishedViewer.personId).first(),grant);
   assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
   console.log(useD1?'ORDINARY_HISTORY_ACTIVE_NONVOTER_D1_PASS':'ORDINARY_HISTORY_ACTIVE_NONVOTER_SQLITE_PASS');
  }
  console.log(useD1?'ORDINARY_VIEWER_SAVED_RESULT_D1_PASS':'ORDINARY_VIEWER_SAVED_RESULT_SQLITE_PASS');
  console.log(useD1?'ORDINARY_VIEWER_SEPARATE_SCOPE_D1_PASS':'ORDINARY_VIEWER_SEPARATE_SCOPE_SQLITE_PASS');
  console.log(useD1?'ORDINARY_MIXED_QUORUM_D1_PASS':'ORDINARY_MIXED_QUORUM_SQLITE_PASS');
  if(repeatProgress){
   const {createOrdinaryNpcWitnessFactDraft}=await import('../src/ordinary-progress/ordinary-npc-memory-draft.mjs');
   const factReader=createOrdinaryNpcWitnessFactDraft(db),firstFacts=new Map();
   if(witnessFixture){
    for(const id of ordinaryCharacterJudgeIds){
     const ballot=named.results.find(r=>r.ordinary_npc_id===id),fact=await factReader(id);
     if(!ballot){assert.equal(fact,null);continue;}
     assert.equal(fact.eventId,'ordinary-result:'+battleId);
     assert.equal(fact.messageId,fact.eventId+':witness-reaction:'+id);
     assert.equal(fact.speakerId,id);
     assert.equal(fact.statement,'мой голос был за @Fictional '+(ballot.choice==='A'?0:1)+', итог — победа @Fictional '+(close.final_choice==='A'?0:1));
     assert.deepEqual(await factReader(id),fact);firstFacts.set(id,fact);
    }
    assert.equal(await factReader('npc_unrecognized_fixture'),null);
    assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
    console.log(useD1?'ORDINARY_NPC_WITNESS_FACT_D1_PASS':'ORDINARY_NPC_WITNESS_FACT_SQLITE_PASS');
   }
   const repeatId='a1000000-0000-4000-8000-000000000005';
   let second=lc.createBattle({battleId:repeatId,createdAt:clock,deadlineAt:clock+600000,participants:{A:{id:nativeA,role:'citizen'},B:{id:nativeB,role:'citizen'}}}).state;
   const creation=[
    db.prepare('INSERT INTO gameplay_create_battle(battle_id,initial_state_json,creation_event_json,trusted_now_ms) VALUES (?,?,?,?)').bind(repeatId,JSON.stringify(second),JSON.stringify(second.events[0]),clock),
    db.prepare('INSERT INTO gameplay_battle_persons(battle_id,side,person_id) VALUES (?,?,?)').bind(repeatId,'A',personA),
    db.prepare('INSERT INTO gameplay_battle_persons(battle_id,side,person_id) VALUES (?,?,?)').bind(repeatId,'B',personB)
   ];
   if(witnessFixture)await db.batch([...creation,db.prepare('INSERT INTO ordinary_draft_battle_scope(battle_id,territory_id) VALUES (?,?)').bind(repeatId,'pond')]);
   else await persistence.runOrdinaryCreation(creation,second);
   for(const actor of [nativeA,nativeB]){
    const step=lc.execute(second,{type:'commit',commandId:actor+'-repeat',actorId:actor,participantId:actor,selection:{attackColor:'y',defenseColor:'y',attackType:actor===nativeA?'N':'T',defenseType:actor===nativeA?'C':'S',role:'citizen'},expectedVersion:second.version},clock+1);
    assert.ok(step.ok);second=step.state;
   }
   await db.prepare('UPDATE gameplay_battles SET version=?,phase=?,state_json=?,updated_at_ms=? WHERE battle_id=?').bind(second.version,second.phase,JSON.stringify(second),clock,repeatId).run();
   await worker.scheduled({},env);
   const next=await db.prepare('SELECT d.vote_id,d.deadline_at_ms FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?').bind(repeatId).first();
   const request2=(n,method,path,body)=>signedProfileFixtureRequest(viewer,{n,method,path,body,now:clock,origin:env.SIGNED_VOTE_API_ORIGIN});
   const eligible2=await worker.fetch(await request2(80,'GET','/v1/battles/'+repeatId+'/votes'),env);assert.equal((await eligible2.json()).eligible,true);
   const before2=await readOrdinaryProgressSnapshot(db),actorId='ordinary-network-'+viewer.personId;
   const oldAccount=before2.snapshot.players.find(p=>p.actorId===actorId);
   if(witnessFixture){
    // Different currently eligible vote, new valid signature/time/body/path,
    // but a nonce already consumed by the same session's first paid ballot.
    const reused=await request2(4,'POST','/v1/battles/'+repeatId+'/votes',JSON.stringify({choice:'B'}));
    const nonce=reused.headers.get('signature-nonce');assert.ok(nonce);
    const consumed=await db.prepare('SELECT * FROM gameplay_identity_consumed_nonces WHERE session_id=? AND nonce=?').bind(viewer.sessionId,nonce).all();
    assert.equal(consumed.results.length,1);assert.equal(consumed.results[0].request_path,'/v1/battles/'+battleId+'/votes');
    const image=async()=>{const names=(await db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND substr(name,1,7)<>'sqlite_' AND substr(name,1,4)<>'_cf_' ORDER BY name").all()).results;const out=[];for(const {name} of names){assert.match(name,/^[a-zA-Z0-9_]+$/);out.push([name,(await db.prepare('SELECT * FROM "'+name+'"').all()).results.map(x=>JSON.stringify(x)).sort()]);}return out;};
    const beforeReused=await image();
    const refused=await worker.fetch(reused,env);assert.equal(refused.status,503);assert.deepEqual(await refused.json(),{error:'COMMIT_REJECTED'});
    assert.deepEqual(await image(),beforeReused);assert.deepEqual(await readOrdinaryProgressSnapshot(db),before2);
    assert.equal((await db.prepare('SELECT COUNT(*) n FROM gameplay_social_ballots WHERE vote_id=?').bind(next.vote_id).first()).n,0);
    assert.equal((await db.prepare('SELECT COUNT(*) n FROM ordinary_draft_viewer_vote_charge WHERE vote_id=?').bind(next.vote_id).first()).n,0);
   }
   const cast2=await worker.fetch(await request2(81,'POST','/v1/battles/'+repeatId+'/votes',JSON.stringify({choice:'B'})),env);assert.equal(cast2.status,200,await cast2.clone().text());
   const castSnapshot=await readOrdinaryProgressSnapshot(db),castAccount=castSnapshot.snapshot.players.find(p=>p.actorId===actorId);
   assert.equal(castAccount.points,oldAccount.points-1);assert.equal(castAccount.rep,oldAccount.rep+1);assert.equal(castAccount.influence,1);
   if(witnessFixture)console.log(useD1?'ORDINARY_PAID_VOTE_REUSED_NONCE_NEW_VOTE_D1_PASS':'ORDINARY_PAID_VOTE_REUSED_NONCE_NEW_VOTE_SQLITE_PASS');
   const duplicate2=await worker.fetch(await request2(82,'POST','/v1/battles/'+repeatId+'/votes',JSON.stringify({choice:'B'})),env);assert.notEqual(duplicate2.status,200);
   assert.deepEqual(await readOrdinaryProgressSnapshot(db),castSnapshot);
   clock=next.deadline_at_ms+1;await worker.scheduled({},env);
   const finished=await db.prepare('SELECT final_choice,status FROM gameplay_social_vote_deadlines WHERE vote_id=?').bind(next.vote_id).first();assert.equal(finished.status,'closed');
   const finalSnapshot=await readOrdinaryProgressSnapshot(db),finalAccount=finalSnapshot.snapshot.players.find(p=>p.actorId===actorId);
   assert.equal(finalAccount.points,castAccount.points+(finished.final_choice==='B'?1:0));assert.equal(finalAccount.rep,Math.max(0,castAccount.rep+(finished.final_choice==='B'?2:-2)));assert.equal(finalAccount.influence,1);
   assert.equal(finalSnapshot.snapshot.settled.length,2);
   assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM ordinary_draft_viewer_vote_charge WHERE person_id=? AND plan_version='rep-v1'").bind(viewer.personId).first()).n,2);
   await worker.scheduled({},env);assert.deepEqual(await readOrdinaryProgressSnapshot(db),finalSnapshot);
   if(witnessFixture){
    const secondJudges=(await db.prepare('SELECT ordinary_npc_id,choice FROM gameplay_social_npc_ballots WHERE vote_id=?').bind(next.vote_id).all()).results;
    const latest=new Map();
    for(const id of ordinaryCharacterJudgeIds){
     const ballot=secondJudges.find(r=>r.ordinary_npc_id===id),fact=await factReader(id);
     if(ballot){
      assert.equal(fact.eventId,'ordinary-result:'+repeatId);
      assert.equal(fact.statement,'мой голос был за @Fictional '+(ballot.choice==='A'?0:1)+', итог — победа @Fictional '+(finished.final_choice==='A'?0:1));
     }else assert.deepEqual(fact,firstFacts.get(id)??null);
     latest.set(id,fact);
    }
    if(witnessRestartD1||witnessSqlitePath){
     if(witnessRestartD1){await platform.dispose();platform=await reopenPlatform();db=platform.env.DB;}
     else {sqlite.close();sqlite=new DatabaseSync(witnessSqlitePath);}
     const restored=createOrdinaryNpcWitnessFactDraft(db);
     for(const [id,fact] of latest)assert.deepEqual(await restored(id),fact);
     assert.deepEqual(await readOrdinaryProgressSnapshot(db),finalSnapshot);
     console.log(useD1?'ORDINARY_NPC_WITNESS_FACT_D1_RESTART_PASS':'ORDINARY_NPC_WITNESS_FACT_SQLITE_RESTART_PASS');
    }
   }
   console.log(useD1?'ORDINARY_REPEAT_VIEWER_D1_PASS':'ORDINARY_REPEAT_VIEWER_SQLITE_PASS');
  }
 }
 if(backupEvidence){
  assert.deepEqual(directoryManifest(backupEvidence.source),backupEvidence.manifest);
  assert.deepEqual(directoryManifest(backupEvidence.backup),backupEvidence.manifest);
  assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
  assert.deepEqual(await readThreeJudgeReasons(),threeJudgeReasons);
  console.log('ORDINARY_THREE_NPC_STYLE_REASON_REOPEN_D1_PASS');
  console.log('ORDINARY_THREE_NPC_STYLE_REASON_ROWS',JSON.stringify(threeJudgeReasons));
  console.log('ORDINARY_D1_PRIVATE_BACKUP_RESTORE_PASS');
 }
 console.log('ORDINARY_NAMED_FIXTURE_ROWS',JSON.stringify(named.results));
 if(authoredOverlay&&!authoredFixture)console.log(useD1?'ORDINARY_AUTHORED_LEGACY_DRAW_D1_PASS':'ORDINARY_AUTHORED_LEGACY_DRAW_SQLITE_PASS');
 console.log(useD1?'ORDINARY_NAMED_WORKERD_D1_PASS':'ORDINARY_NAMED_SQLITE_PASS');if(equalRank!=='y')console.log('ORDINARY_EQUAL_RANK_FULL_CYCLE_PASS',equalRank,rankZone);
 if(rawPersonState)console.log(useD1?'ORDINARY_NATIVE_PERSON_WORKERD_PASS':'ORDINARY_NATIVE_PERSON_SQLITE_PASS');
 console.log('ORDINARY_SCOPED_NATIVE_NPC_VOTE',JSON.stringify({nativeGenesis:true,separateOrdinaryProgress:true,nativePersonState:rawPersonState,distinctGameActorsAndPersons:!rawPersonState,nativeVote:close,recognized,revision:saved.revision,receiptCount:saved.snapshot.settled.length,initialNow,clock}));
 }
 }
 }
}finally{
 try{if(platform)await platform.dispose();}finally{if(tmp)rmSync(tmp,{recursive:true,force:true});if(sqlite)sqlite.close();if(witnessSqliteDir)rmSync(witnessSqliteDir,{recursive:true,force:true});}
}
